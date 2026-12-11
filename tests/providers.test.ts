import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/constants';
import { parseCheckResponseJson } from '../src/providers/jsonParser';
import { callOpenAiCompatJson } from '../src/providers/openaiCompatProvider';
import { executeWithFallback } from '../src/providers/providerManager';
import { ProviderError } from '../src/providers/types';

function makeSettings(
  primary: typeof DEFAULT_SETTINGS.primaryProvider,
  fallback: typeof DEFAULT_SETTINGS.fallbackProvider
) {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.primaryProvider = primary;
  s.fallbackProvider = fallback;
  s.providers.zai.apiKey = 'test-zai-key';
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

    const settings = makeSettings('pollinations', 'zai');
    const result = await executeWithFallback(settings, {
      systemPrompt: 'sys',
      userPrompt: 'usr',
    });

    expect(calls).toBe(2);
    expect(result.providerUsed).toBe('zai');
    expect(result.fallbackNotice?.fromProvider).toBe('pollinations');
    expect(result.fallbackNotice?.toProvider).toBe('zai');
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

    // 1. Timeout on primary -> automatic fallback to Z.ai!
    const settings = makeSettings('pollinations', 'zai');
    const res = await executeWithFallback(settings, {
      systemPrompt: 'sys',
      userPrompt: 'usr',
      timeoutMs: 40,
    });
    expect(res.providerUsed).toBe('zai');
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

    const settings = makeSettings('pollinations', 'zai');
    const res = await executeWithFallback(
      settings,
      { systemPrompt: 'sys', userPrompt: 'usr' },
      (raw) => {
        parseCheckResponseJson(raw);
      }
    );

    expect(res.providerUsed).toBe('zai');
    expect(res.fallbackNotice?.toProvider).toBe('zai');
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

    const settings = makeSettings('zai', 'gemini');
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
});
