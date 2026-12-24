import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/constants';
import { OLLAMA_CHECK_SCHEMA } from '../src/core/prompts';
import { extractJsonObject, parseCheckResponseJson } from '../src/providers/jsonParser';
import {
  callOpenAiCompatJson,
  clearOpenAiCompatHintsCache,
  fetchOpenAiCompatModels,
} from '../src/providers/openaiCompatProvider';
import {
  clearOriginHeaderRuleCache,
  ensureStripExtensionOriginRule,
} from '../src/providers/originHeaderRule';
import { callGeminiJson } from '../src/providers/geminiProvider';
import { callOllamaJson, clearOllamaCompatCache } from '../src/providers/ollamaProvider';
import {
  clearProviderLatencyCache,
  executeWithFallback,
  isProviderEndpointSlow,
  recordProviderSpeed,
} from '../src/providers/providerManager';
import { ProviderError } from '../src/providers/types';

function makeSettings(
  primary: typeof DEFAULT_SETTINGS.primaryProvider,
  fallback: typeof DEFAULT_SETTINGS.fallbackProvider
) {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.primaryProvider = primary;
  s.fallbackProvider = fallback;
  s.providers.custom = {
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'test-custom-key',
    model: 'gpt-4.1-mini',
    label: 'Custom API',
  };
  s.providers.gemini.apiKey = 'test-gemini-key';
  return s;
}

function okOpenAiResponse(content: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

afterEach(() => {
  clearOpenAiCompatHintsCache();
  clearOllamaCompatCache();
  clearOriginHeaderRuleCache();
  clearProviderLatencyCache();
  vi.unstubAllGlobals();
});

describe('ИИ-провайдеры: таймауты, лимиты 429, битый JSON, отмена и резервный фолбэк', () => {
  it('переключается на резервный провайдер при HTTP 429 и сохраняет Retry-After', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      calls++;
      if (url.includes('pollinations')) {
        return new Response('rate limited', {
          status: 429,
          headers: { 'Retry-After': '30' },
        });
      }
      return okOpenAiResponse('{"issues":[]}');
    });

    const settings = makeSettings('pollinations', 'custom');
    const result = await executeWithFallback(settings, {
      systemPrompt: 'sys',
      userPrompt: 'usr',
    });

    expect(calls).toBe(2);
    expect(result.providerUsed).toBe('custom');
    expect(result.fallbackNotice?.fromProvider).toBe('pollinations');
    expect(result.fallbackNotice?.toProvider).toBe('custom');
    expect(result.fallbackNotice?.reason).toContain('429');
  });

  it('переключается на резервный провайдер при зависании (TIMEOUT), но НЕ переключается при отмене пользователем (ABORTED)', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.includes('pollinations')) {
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      return okOpenAiResponse('{"issues":[]}');
    });

    // 1. Timeout on primary -> automatic fallback to custom API!
    const settings = makeSettings('pollinations', 'custom');
    const res = await executeWithFallback(settings, {
      systemPrompt: 'sys',
      userPrompt: 'usr',
      timeoutMs: 40,
    });
    expect(res.providerUsed).toBe('custom');
    expect(res.fallbackNotice?.reason).toContain('время ожидания');

    // 2. User-initiated abort -> must throw immediately WITHOUT hitting fallback!
    const userCtrl = new AbortController();
    userCtrl.abort();
    await expect(
      executeWithFallback(settings, {
        systemPrompt: 'sys',
        userPrompt: 'usr',
        signal: userCtrl.signal,
      })
    ).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('переключается на резервный провайдер, если основной вернул битый/обрезанный JSON', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('pollinations')) {
        return okOpenAiResponse('Извините, я не могу обработать этот запрос.');
      }
      return okOpenAiResponse('{"issues":[]}');
    });

    const settings = makeSettings('pollinations', 'custom');
    const res = await executeWithFallback(
      settings,
      { systemPrompt: 'sys', userPrompt: 'usr' },
      (raw) => {
        parseCheckResponseJson(raw);
      }
    );

    expect(res.providerUsed).toBe('custom');
    expect(res.fallbackNotice?.toProvider).toBe('custom');
  });

  it('отправляет корректные заголовки Api-Key и OpenAI-Project для Yandex AI Studio', async () => {
    let capturedHeaders: Record<string, string> = {};
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return okOpenAiResponse('{"issues":[]}');
    });

    const raw = await callOpenAiCompatJson(
      {
        provider: 'custom',
        baseUrl: 'https://ai.api.cloud.yandex.net/v1',
        apiKey: 'AQVN-test-yandex-key',
        model: 'gpt://b1gfolder123/yandexgpt-lite/latest',
        requireApiKey: true,
      },
      { systemPrompt: 'sys', userPrompt: 'usr' }
    );

    expect(raw).toBe('{"issues":[]}');
    expect(capturedHeaders.Authorization).toBe('Api-Key AQVN-test-yandex-key');
    expect(capturedHeaders['OpenAI-Project']).toBe('b1gfolder123');
  });

  it('при сбое обоих провайдеров формирует понятную объединённую ошибку без утечки ключей', async () => {
    vi.stubGlobal('fetch', async () => {
      return new Response('Unauthorized Bearer sk-proj-SECRET12345678901234567890', {
        status: 401,
      });
    });

    const settings = makeSettings('custom', 'gemini');
    try {
      await executeWithFallback(settings, { systemPrompt: 'sys', userPrompt: 'usr' });
      expect.unreachable('Expected ProviderError');
    } catch (err) {
      expect(err).toBeInstanceOf(ProviderError);
      const pErr = err as ProviderError;
      expect(pErr.message).toContain('Основной провайдер');
      expect(pErr.message).toContain('Резервный');
      expect(pErr.message).not.toContain('sk-proj-SECRET');
    }
  });

  it('направляет Pollinations с API-ключом на gen.pollinations.ai/v1 и маппит legacy openai-fast -> openai', async () => {
    let capturedUrl = '';
    let capturedBody: Record<string, unknown> = {};
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      capturedUrl = url;
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return okOpenAiResponse('{"issues":[]}');
    });

    const settings = makeSettings('pollinations', 'none');
    settings.providers.pollinations.apiKey = 'sk_test_pollinations';
    settings.providers.pollinations.model = 'openai-fast';

    const res = await executeWithFallback(settings, { systemPrompt: 'sys', userPrompt: 'usr' });
    expect(res.providerUsed).toBe('pollinations');
    expect(capturedUrl).toBe('https://gen.pollinations.ai/v1/chat/completions');
    expect(capturedBody.model).toBe('openai');
    expect(capturedBody.temperature).toBeUndefined();
    expect(capturedBody.reasoning_effort).toBe('none');
  });

  it('показывает понятное сообщение при ошибке модели Classic API Pollinations без ключа (HTTP 400) без лишнего повтора', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls++;
      return new Response(
        JSON.stringify({
          success: false,
          error: { message: 'Invalid model or alias: "openai/gpt-6-luna:classic".', code: 'BAD_REQUEST' },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const settings = makeSettings('pollinations', 'none');
    settings.providers.pollinations.apiKey = '';
    settings.providers.pollinations.model = 'openai-fast';
    await expect(
      executeWithFallback(settings, { systemPrompt: 'sys', userPrompt: 'usr' })
    ).rejects.toMatchObject({
      code: 'MODEL_NOT_FOUND',
      message: expect.stringContaining('enter.pollinations.ai'),
    });
    expect(calls).toBe(1);

    const noKeyModels = await fetchOpenAiCompatModels('pollinations', 'https://text.pollinations.ai', '');
    expect(noKeyModels.ok).toBe(false);
    expect(noKeyModels.error).toContain('enter.pollinations.ai');
  });

  it('автоматически убирает неподдерживаемые параметры на HTTP 400 и кэширует совместимость модели', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      bodies.push(parsed);
      if ('temperature' in parsed || 'reasoning_effort' in parsed) {
        return new Response(
          JSON.stringify({ error: { message: 'Unsupported parameters: temperature, reasoning_effort' } }),
          { status: 400 }
        );
      }
      return okOpenAiResponse('{"issues":[]}');
    });

    const cfg = {
      provider: 'custom' as const,
      baseUrl: 'https://proxy.example.com/v1',
      apiKey: 'sk-test-proxy',
      model: 'gpt-5-mini',
      requireApiKey: false,
    };

    const first = await callOpenAiCompatJson(cfg, { systemPrompt: 'sys', userPrompt: 'usr' });
    expect(first).toBe('{"issues":[]}');
    expect(bodies).toHaveLength(2);
    expect(bodies[1].temperature).toBeUndefined();
    expect(bodies[1].reasoning_effort).toBeUndefined();

    // Second request must reuse cached compatibility hints in a single round-trip
    const second = await callOpenAiCompatJson(cfg, { systemPrompt: 'sys', userPrompt: 'usr2' });
    expect(second).toBe('{"issues":[]}');
    expect(bodies).toHaveLength(3);
  });

  it('различает удалённый и локальный кастомный API при сетевой ошибке и подсказывает про доступ к домену', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('chrome', {
      permissions: {
        contains: async () => false,
      },
    });

    await expect(
      callOpenAiCompatJson(
        {
          provider: 'custom',
          baseUrl: 'https://ru.klinch.cloud/v1',
          apiKey: 'sk-test',
          model: 'gpt-4.1-mini',
          requireApiKey: false,
        },
        { systemPrompt: 'sys', userPrompt: 'usr' }
      )
    ).rejects.toMatchObject({
      code: 'NETWORK',
      message: expect.stringContaining('Нет разрешения браузера'),
    });
  });

  it('передаёт think: false для рассуждающих моделей Ollama и повторяет без него при HTTP 400', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      bodies.push(parsed);
      if ('think' in parsed) {
        return new Response('unknown field think', { status: 400 });
      }
      return new Response(JSON.stringify({ message: { content: '{"issues":[]}' } }), { status: 200 });
    });

    const raw = await callOllamaJson(
      { baseUrl: 'http://localhost:11434', model: 'qwen3:8b' },
      { systemPrompt: 'sys', userPrompt: 'usr' }
    );
    expect(raw).toBe('{"issues":[]}');
    expect(bodies[0].think).toBe(false);
    expect(bodies[1].think).toBeUndefined();
  });

  it('Gemini извлекает первый не-thought текстовый блок и отклоняет ответ, состоящий только из thought', async () => {
    vi.stubGlobal('fetch', async () => {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'Внутреннее рассуждение модели...', thought: true },
                  { text: '{"issues":[]}' },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const raw = await callGeminiJson(
      { apiKey: 'test-key', model: 'gemini-3.5-flash-lite' },
      { systemPrompt: 'sys', userPrompt: 'usr' }
    );
    expect(raw).toBe('{"issues":[]}');

    vi.stubGlobal('fetch', async () => {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'Только рассуждение без ответа', thought: true }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    await expect(
      callGeminiJson(
        { apiKey: 'test-key', model: 'gemini-3.5-flash-lite' },
        { systemPrompt: 'sys', userPrompt: 'usr' }
      )
    ).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });

  it('Ollama передаёт нативную JSON-схему в format и мягко откатывается на format:"json" при HTTP 400/422 с кэшированием', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      bodies.push(parsed);
      if (typeof parsed.format === 'object') {
        return new Response('cannot unmarshal object into Go struct field ChatRequest.format of type string', {
          status: 400,
        });
      }
      return new Response(JSON.stringify({ message: { content: '{"issues":[]}' } }), { status: 200 });
    });

    const first = await callOllamaJson(
      { baseUrl: 'http://localhost:11434', model: 'qwen2.5:7b' },
      { systemPrompt: 'sys', userPrompt: 'usr', jsonSchema: OLLAMA_CHECK_SCHEMA }
    );
    expect(first).toBe('{"issues":[]}');
    expect(bodies).toHaveLength(2);
    expect(bodies[0].format).toEqual(OLLAMA_CHECK_SCHEMA);
    expect(bodies[1].format).toBe('json');

    // Cached fallback avoids retrying the schema on the next call
    const second = await callOllamaJson(
      { baseUrl: 'http://localhost:11434', model: 'qwen2.5:7b' },
      { systemPrompt: 'sys', userPrompt: 'usr2', jsonSchema: OLLAMA_CHECK_SCHEMA }
    );
    expect(second).toBe('{"issues":[]}');
    expect(bodies).toHaveLength(3);
    expect(bodies[2].format).toBe('json');
  });

  it('OpenAI-совместимый custom-прокси (например deepseek-flash) остаётся на json_object и откатывает параметры при HTTP 422', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      bodies.push(parsed);
      if ('response_format' in parsed) {
        return new Response(
          JSON.stringify({ error: { message: 'Unsupported response_format on this proxy' } }),
          { status: 422 }
        );
      }
      return okOpenAiResponse('{"issues":[]}');
    });

    const cfg = {
      provider: 'custom' as const,
      baseUrl: 'https://proxy.example.com/v1',
      apiKey: 'sk-test-deepseek',
      model: 'deepseek-flash',
      requireApiKey: false,
    };

    const res = await callOpenAiCompatJson(cfg, {
      systemPrompt: 'sys',
      userPrompt: 'usr',
      jsonSchema: OLLAMA_CHECK_SCHEMA,
    });
    expect(res).toBe('{"issues":[]}');
    expect(bodies).toHaveLength(2);
    // Must stay on proven json_object, never force json_schema on custom proxies
    expect(bodies[0].response_format).toEqual({ type: 'json_object' });
    expect(bodies[1].response_format).toBeUndefined();
  });

  it('jsonParser извлекает JSON после оторванного </think> и фигурных скобок в преамбуле рассуждения', () => {
    const orphanThink = 'Проверяю текст {черновик}...</think>\n{"issues":[]}';
    expect(extractJsonObject(orphanThink)).toEqual({ issues: [] });

    const withStrayBraces = 'Анализ шаблона {a} -> {b}:\n{"issues":[],"detectedTone":{"label":"Деловой","sentiment":"formal"}}';
    const parsed = parseCheckResponseJson(withStrayBraces);
    expect(parsed.issues).toEqual([]);
    expect(parsed.detectedTone?.label).toBe('Деловой');

    // Invalid payload without issues must still throw
    expect(() => parseCheckResponseJson('Просто текст {не json} без ответа')).toThrow();
  });

  it('отслеживает медленные провайдеры (> 5 с) и восстанавливает статус при быстрых ответах', () => {
    const settings = makeSettings('custom', 'none');
    expect(isProviderEndpointSlow('custom', settings)).toBe(false);

    recordProviderSpeed('custom', settings, 6500, false);
    expect(isProviderEndpointSlow('custom', settings)).toBe(true);

    // Fast responses bring EWMA back below threshold and clear slow state
    recordProviderSpeed('custom', settings, 900, false);
    recordProviderSpeed('custom', settings, 800, false);
    expect(isProviderEndpointSlow('custom', settings)).toBe(false);

    // Rate limit / timeout puts endpoint into temporary cooldown
    recordProviderSpeed('custom', settings, 1200, true);
    expect(isProviderEndpointSlow('custom', settings)).toBe(true);
  });

  it('автоматически увеличивает max_tokens и кэширует лимит, если модель со скрытыми рассуждениями исчерпала бюджет (finish_reason=length, content=null)', async () => {
    const sentMaxTokens: number[] = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { max_tokens?: number };
      const limit = parsed.max_tokens ?? 0;
      sentMaxTokens.push(limit);
      if (limit < 1000) {
        return new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'length', message: { role: 'assistant', content: null } }],
            usage: { completion_tokens_details: { reasoning_tokens: limit } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"issues":[]}' } }],
          usage: { completion_tokens_details: { reasoning_tokens: 600 } },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const cfg = {
      provider: 'custom' as const,
      baseUrl: 'https://proxy.example.com/v1',
      apiKey: 'sk-test-reasoning',
      model: 'deepseek-flash',
      requireApiKey: false,
    };

    const first = await callOpenAiCompatJson(cfg, {
      systemPrompt: 'sys',
      userPrompt: 'usr',
      maxTokens: 350,
    });
    expect(first).toBe('{"issues":[]}');
    expect(sentMaxTokens).toEqual([350, 2560]);

    // Subsequent call starts directly with the cached reasoning-safe budget (single round-trip!)
    const second = await callOpenAiCompatJson(cfg, {
      systemPrompt: 'sys',
      userPrompt: 'usr2',
      maxTokens: 350,
    });
    expect(second).toBe('{"issues":[]}');
    expect(sentMaxTokens).toEqual([350, 2560, 2560]);
  });

  it('регистрирует session DNR-правило снятия Origin только для custom/ollama и кэширует по origin', async () => {
    const dnrCalls: unknown[] = [];
    vi.stubGlobal('chrome', {
      runtime: { id: 'test-ext-id-123' },
      declarativeNetRequest: {
        updateSessionRules: async (opts: unknown) => {
          dnrCalls.push(opts);
        },
      },
    });
    vi.stubGlobal('fetch', async () => okOpenAiResponse('{"issues":[]}'));

    await callOpenAiCompatJson(
      {
        provider: 'custom',
        baseUrl: 'https://api.gateway.example/v1',
        apiKey: 'sk-test-gateway',
        model: 'gpt-6.2-sol',
        requireApiKey: false,
      },
      { systemPrompt: 'sys', userPrompt: 'usr' }
    );
    expect(dnrCalls).toHaveLength(1);
    expect(dnrCalls[0]).toEqual({
      removeRuleIds: [9101],
      addRules: [
        {
          id: 9101,
          priority: 1,
          action: {
            type: 'modifyHeaders',
            requestHeaders: [{ header: 'Origin', operation: 'remove' }],
          },
          condition: {
            urlFilter: '|https://api.gateway.example/*',
            initiatorDomains: ['test-ext-id-123'],
            resourceTypes: ['xmlhttprequest', 'other'],
          },
        },
      ],
    });

    // Repeat call for same origin hits cache (no redundant updateSessionRules)
    await callOpenAiCompatJson(
      {
        provider: 'custom',
        baseUrl: 'https://api.gateway.example/v1',
        apiKey: 'sk-test-gateway',
        model: 'gpt-6.2-sol',
        requireApiKey: false,
      },
      { systemPrompt: 'sys', userPrompt: 'usr2' }
    );
    expect(dnrCalls).toHaveLength(1);

    // Pollinations must NOT touch custom/ollama DNR slots
    await callOpenAiCompatJson(
      {
        provider: 'pollinations',
        baseUrl: 'https://gen.pollinations.ai/v1',
        apiKey: 'sk_test_poll',
        model: 'openai',
        requireApiKey: true,
      },
      { systemPrompt: 'sys', userPrompt: 'usr3' }
    );
    expect(dnrCalls).toHaveLength(1);

    // Changing custom origin replaces the custom slot rule cleanly
    const updated = await ensureStripExtensionOriginRule('custom', 'https://other.gateway.example/v1');
    expect(updated).toBe(true);
    expect(dnrCalls).toHaveLength(2);
    expect(dnrCalls[1]).toMatchObject({
      removeRuleIds: [9101],
      addRules: [{ id: 9101, condition: { urlFilter: '|https://other.gateway.example/*' } }],
    });

    // Ollama uses an independent slot (9102) so it never overwrites custom
    const ollamaRule = await ensureStripExtensionOriginRule('ollama', 'http://localhost:11434');
    expect(ollamaRule).toBe(true);
    expect(dnrCalls).toHaveLength(3);
    expect(dnrCalls[2]).toMatchObject({
      removeRuleIds: [9102],
      addRules: [{ id: 9102, condition: { urlFilter: '|http://localhost:11434/*' } }],
    });
  });

  it('повторяет запрос с увеличенным max_tokens при обрезанном непустом JSON (finish_reason=length) и не повторяет на валидном ответе', async () => {
    const sentLimits: number[] = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { max_tokens?: number; model?: string };
      const limit = parsed.max_tokens ?? 0;
      sentLimits.push(limit);

      if (parsed.model === 'gpt-5.6-luna' && limit < 1000) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'length',
                message: {
                  role: 'assistant',
                  content: '{"issues":[{"category":"spelling","originalFragment":"чесно","contextSnippet":"Если чесно',
                },
              },
            ],
            usage: { completion_tokens_details: { reasoning_tokens: 174 } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (parsed.model === 'gpt-6.2-sol' && limit < 1000) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'length',
                message: {
                  role: 'assistant',
                  content: '{"issues":[{"category":"spelling","originalFragment":"чесно"}],"detectedTone',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"issues":[]}' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    // 1. Truncated JSON with hidden reasoning_tokens -> retries with boosted limit and caches it
    const lunaCfg = {
      provider: 'custom' as const,
      baseUrl: 'https://api.aivex.example/v1',
      apiKey: 'sk-test-truncated',
      model: 'gpt-5.6-luna',
      requireApiKey: false,
    };
    expect(await callOpenAiCompatJson(lunaCfg, { systemPrompt: 'sys', userPrompt: 'usr', maxTokens: 350 })).toBe('{"issues":[]}');
    expect(await callOpenAiCompatJson(lunaCfg, { systemPrompt: 'sys', userPrompt: 'usr2', maxTokens: 350 })).toBe('{"issues":[]}');
    expect(sentLimits).toEqual([350, 2560, 2560]);

    // 2. Truncated JSON without reasoning_tokens -> retries with boosted limit (2048)
    sentLimits.length = 0;
    const solCfg = { ...lunaCfg, model: 'gpt-6.2-sol' };
    expect(await callOpenAiCompatJson(solCfg, { systemPrompt: 'sys', userPrompt: 'usr', maxTokens: 350 })).toBe('{"issues":[]}');
    expect(sentLimits).toEqual([350, 2048]);

    // 3. Valid complete JSON on stop -> single round-trip without extra retries
    sentLimits.length = 0;
    const okCfg = { ...lunaCfg, model: 'gpt-6-luna' };
    expect(await callOpenAiCompatJson(okCfg, { systemPrompt: 'sys', userPrompt: 'usr', maxTokens: 500 })).toBe('{"issues":[]}');
    expect(sentLimits).toEqual([500]);
  });
});
