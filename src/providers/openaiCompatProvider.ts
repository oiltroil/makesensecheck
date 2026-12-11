import type { OllamaModelsResult, ProviderId } from '../types';
import { redactErrorSecrets, validateProviderBaseUrl } from '../core/urlSafety';
import { isAbortError, type LlmJsonRequest, ProviderError } from './types';

export interface OpenAiCompatConfig {
  provider: Extract<
    ProviderId,
    'pollinations' | 'zai' | 'github' | 'openrouter' | 'groq' | 'custom'
  >;
  baseUrl: string;
  apiKey: string;
  model: string;
  requireApiKey: boolean;
}

function getProviderDisplayName(provider: OpenAiCompatConfig['provider']): string {
  switch (provider) {
    case 'pollinations':
      return 'Pollinations';
    case 'zai':
      return 'Z.ai (GLM)';
    case 'github':
      return 'GitHub Models';
    case 'openrouter':
      return 'OpenRouter';
    case 'groq':
      return 'Groq';
    case 'custom':
      return 'Кастомный API';
  }
}

export async function callOpenAiCompatJson(
  config: OpenAiCompatConfig,
  req: LlmJsonRequest
): Promise<string> {
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const apiKey = config.apiKey.trim();
  const model = config.model.trim();
  const name = getProviderDisplayName(config.provider);

  const urlCheck = validateProviderBaseUrl(baseUrl);
  if (!urlCheck.ok) {
    throw new ProviderError({
      provider: config.provider,
      code: 'NETWORK',
      message: urlCheck.error ?? `Некорректный URL для ${name}. Проверьте настройки провайдера.`,
      retryableForFallback: true,
    });
  }

  if (config.requireApiKey && !apiKey) {
    throw new ProviderError({
      provider: config.provider,
      code: 'NO_API_KEY',
      message: `Не указан бесплатный API-ключ для ${name}. Добавьте ключ в настройках MakeSenseCheck.`,
      retryableForFallback: true,
    });
  }

  const endpoint =
    config.provider === 'pollinations'
      ? 'https://text.pollinations.ai/openai'
      : baseUrl.endsWith('/chat/completions')
        ? baseUrl
        : `${baseUrl}/chat/completions`;

  const isYandexCloud = /api\.cloud\.yandex\.net/i.test(baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = isYandexCloud ? `Api-Key ${apiKey}` : `Bearer ${apiKey}`;
  }
  if (isYandexCloud) {
    const folderMatch = /^gpt:\/\/([^/]+)\//i.exec(model);
    if (folderMatch?.[1]) {
      headers['OpenAI-Project'] = folderMatch[1];
    }
  }
  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://makesensecheck.local';
    headers['X-Title'] = 'MakeSenseCheck';
  }

  const buildBody = (withJsonFormat: boolean, withDisableThinking: boolean) =>
    JSON.stringify({
      model,
      temperature: req.temperature ?? 0.15,
      max_tokens: req.maxTokens ?? 2048,
      ...(config.provider === 'pollinations' ? { private: true } : {}),
      ...(withJsonFormat ? { response_format: { type: 'json_object' } } : {}),
      ...(withDisableThinking && config.provider === 'zai'
        ? { thinking: { type: 'disabled' } }
        : {}),
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt },
      ],
    });

  const doFetch = async (withJsonFormat: boolean, withDisableThinking: boolean) => {
    try {
      return await fetch(endpoint, {
        method: 'POST',
        headers,
        body: buildBody(withJsonFormat, withDisableThinking),
        signal: req.signal,
      });
    } catch (err) {
      if (isAbortError(err)) {
        throw new ProviderError({
          provider: config.provider,
          code: 'ABORTED',
          message: `Запрос к ${name} отменён.`,
          retryableForFallback: false,
        });
      }
      throw new ProviderError({
        provider: config.provider,
        code: 'NETWORK',
        message:
          config.provider === 'custom'
            ? `Не удалось подключиться к ${baseUrl}. Проверьте, запущен ли локальный сервер (например, LM Studio) и выдан ли доступ.`
            : `Нет соединения с ${name}. Проверьте подключение к интернету.`,
        details: err instanceof Error ? err.message : String(err),
        retryableForFallback: true,
      });
    }
  };

  let useJsonFormat = true;
  let useDisableThinking = config.provider === 'zai';
  let response = await doFetch(useJsonFormat, useDisableThinking);

  // Some free / custom models reject response_format or thinking -> retry seamlessly without them
  if (response.status === 400) {
    const preview = await response.clone().text().catch(() => '');
    const dropJson = /response_format|json_object|json/i.test(preview);
    const dropThinking = useDisableThinking && /thinking/i.test(preview);
    if (dropJson || dropThinking) {
      if (dropJson) useJsonFormat = false;
      if (dropThinking) useDisableThinking = false;
      response = await doFetch(useJsonFormat, useDisableThinking);
    }
  }

  // Single brief retry on transient gateway blips (502/503/504) or Z.ai 1305 high-load
  const shouldTransientRetry =
    !req.signal?.aborted &&
    (response.status === 502 ||
      response.status === 503 ||
      response.status === 504 ||
      (config.provider === 'zai' && response.status === 429));

  if (shouldTransientRetry) {
    let allowRetry = response.status !== 429;
    if (response.status === 429) {
      const preview = await response.clone().text().catch(() => '');
      allowRetry = /1305/.test(preview);
    }
    if (allowRetry) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, response.status === 429 ? 1200 : 900);
        req.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            resolve();
          },
          { once: true }
        );
      });
      if (!req.signal?.aborted) {
        response = await doFetch(useJsonFormat, useDisableThinking);
      }
    }
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After')?.trim();
      const retryHint =
        retryAfter && /^\d+$/.test(retryAfter)
          ? ` Повторите через ${retryAfter} сек.`
          : '';
      const rateMsg =
        config.provider === 'pollinations'
          ? `Офлайн-проверка продолжает работать. Бесплатный Pollinations без ключа делает паузу 45 сек между запросами.${retryHint} Подождите немного или подключите бесплатный Z.ai в настройках.`
          : `Офлайн-проверка продолжает работать. Превышен бесплатный лимит ${name} (429).${retryHint} Подождите немного или переключитесь на резервный провайдер.`;
      throw new ProviderError({
        provider: config.provider,
        code: 'RATE_LIMIT',
        status: 429,
        message: rateMsg,
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    if (response.status === 401 || response.status === 403) {
      let authMsg = `Ошибка авторизации ${name} (${response.status}). Проверьте API-ключ в настройках.`;
      if (config.provider === 'groq' && response.status === 403) {
        authMsg =
          'Groq вернул 403: в РФ сервис обычно требует VPN (либо неверный ключ). Без VPN работают Pollinations, Z.ai (GLM-Flash) и Ollama.';
      } else if (config.provider === 'openrouter' && response.status === 403) {
        authMsg =
          'OpenRouter вернул 403: для запросов из РФ обычно нужен VPN. Без VPN работают Pollinations, Z.ai (GLM-Flash) и Ollama.';
      } else if (config.provider === 'github' && response.status === 403) {
        authMsg =
          'GitHub Models вернул 403: нужен VPN (для РФ) или проверьте право models:read у токена GitHub.';
      }
      throw new ProviderError({
        provider: config.provider,
        code: 'AUTH_ERROR',
        status: response.status,
        message: authMsg,
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    if (response.status === 402) {
      let limitMsg = `${name} требует баланс для выбранной модели. Выберите бесплатную модель с суффиксом «:free».`;
      if (config.provider === 'pollinations') {
        const retryMatch = /Retry after\s+(\d+s)/i.exec(errBody);
        const waitHint = retryMatch ? ` Повторите через ${retryMatch[1]}` : ' Подождите немного';
        limitMsg = `Офлайн-проверка продолжает работать. Бесплатный Pollinations без ключа делает паузу 45 сек между запросами.${waitHint} или подключите бесплатный Z.ai в настройках.`;
      }
      throw new ProviderError({
        provider: config.provider,
        code: 'RATE_LIMIT',
        status: 402,
        message: limitMsg,
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    if (response.status === 404) {
      throw new ProviderError({
        provider: config.provider,
        code: 'MODEL_NOT_FOUND',
        status: 404,
        message: `Модель «${model}» не найдена в ${name}. Выберите другую модель в настройках.`,
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    throw new ProviderError({
      provider: config.provider,
      code: 'BAD_RESPONSE',
      status: response.status,
      message: `Ошибка ${name} (HTTP ${response.status}).`,
      details: redactErrorSecrets(errBody),
      retryableForFallback: true,
    });
  }

  const rawRespText = await response.text().catch(() => '');
  let data: {
    choices?: Array<{
      message?: { content?: string };
    }>;
  };
  try {
    data = JSON.parse(rawRespText) as typeof data;
  } catch {
    const looksLikeStub = /^\s*ok\s*$/i.test(rawRespText);
    throw new ProviderError({
      provider: config.provider,
      code: 'BAD_RESPONSE',
      status: response.status,
      message: looksLikeStub
        ? `${name} вернул заглушку «OK» вместо ответа API: в РФ для этого провайдера нужен VPN. Без VPN работают Pollinations, Z.ai (GLM-Flash) и Ollama.`
        : `${name} вернул некорректный ответ (не JSON). Проверьте адрес API или VPN.`,
      details: rawRespText.slice(0, 200),
      retryableForFallback: true,
    });
  }
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new ProviderError({
      provider: config.provider,
      code: 'BAD_RESPONSE',
      message: `${name} вернул пустой ответ.`,
      retryableForFallback: true,
    });
  }
  return content;
}

const NON_CHAT_MODEL_RE = /whisper|tts|guard|safeguard|embed|moderation|audio|playai|orpheus|speech|vision-preview/i;

export async function fetchOpenAiCompatModels(
  provider: 'pollinations' | 'zai' | 'github' | 'groq' | 'openrouter' | 'custom',
  baseUrlInput: string,
  apiKeyInput: string
): Promise<OllamaModelsResult> {
  const baseUrl = baseUrlInput.trim().replace(/\/+$/, '');
  const apiKey = apiKeyInput.trim();
  const name = getProviderDisplayName(provider);

  if ((provider === 'groq' || provider === 'zai') && !apiKey) {
    return { ok: false, models: [], error: `Сначала введите API-ключ ${name}.` };
  }

  if (provider === 'custom') {
    const urlCheck = validateProviderBaseUrl(baseUrl);
    if (!urlCheck.ok) {
      return { ok: false, models: [], error: urlCheck.error ?? 'Некорректный URL сервера.' };
    }
  }

  const endpoint =
    provider === 'pollinations'
      ? 'https://text.pollinations.ai/models'
      : provider === 'github'
        ? 'https://models.github.ai/catalog/models'
        : baseUrl.endsWith('/models')
          ? baseUrl
          : `${baseUrl}/models`;
  const isYandexCloud = /api\.cloud\.yandex\.net/i.test(baseUrl);
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = isYandexCloud ? `Api-Key ${apiKey}` : `Bearer ${apiKey}`;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const resp = await fetch(endpoint, { method: 'GET', headers, signal: ctrl.signal });
    if (!resp.ok) {
      const geoHint =
        (provider === 'groq' || provider === 'openrouter') && resp.status === 403
          ? ' В РФ для этого провайдера обычно нужен VPN.'
          : '';
      return {
        ok: false,
        models: [],
        error: `${name} ответил ошибкой HTTP ${resp.status}.${geoHint} Проверьте ключ и доступ.`,
      };
    }

    const rawText = await resp.text().catch(() => '');
    let raw:
      | Array<{ id?: string; name?: string; active?: boolean }>
      | { data?: Array<{ id?: string; name?: string; active?: boolean }> };
    try {
      raw = JSON.parse(rawText) as typeof raw;
    } catch {
      return {
        ok: false,
        models: [],
        error: /^\s*ok\s*$/i.test(rawText)
          ? `${name} вернул заглушку «OK» (для РФ нужен VPN).`
          : `${name} вернул не-JSON ответ при загрузке моделей.`,
      };
    }

    const items = Array.isArray(raw) ? raw : (raw.data ?? []);

    let models = items
      .map((m) => ({ id: m.id ?? m.name, active: m.active }))
      .filter((m): m is { id: string; active: boolean | undefined } =>
        typeof m.id === 'string' && m.id.length > 0 && m.active !== false
      )
      .map((m) => m.id)
      .filter((id) => !NON_CHAT_MODEL_RE.test(id));

    if (provider === 'openrouter') {
      const freeOnly = models.filter((id) => id.endsWith(':free'));
      if (freeOnly.length > 0) models = freeOnly;
    }

    models.sort((a, b) => {
      const score = (id: string) =>
        /openai-fast|glm-4\.[57]-flash|glm-4-flash|gpt-4\.1-mini|gpt-4o-mini|qwen|gpt-oss-120b|gemma-3-27b|llama-3\.3-70b/i.test(id)
          ? 0
          : /openai|glm|gpt-4|gpt-oss|llama-3|gemma/i.test(id)
            ? 1
            : 2;
      const diff = score(a) - score(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    // Z.ai's /models endpoint often omits its free Flash aliases -> keep them pinned at the top
    if (provider === 'zai') {
      const freeZai = ['glm-4.5-flash', 'glm-4.7-flash', 'glm-4-flash'];
      models = [...freeZai, ...models.filter((id) => !freeZai.includes(id))];
    }

    if (provider === 'pollinations') {
      const pinned = ['openai-fast', 'openai'];
      models = [...pinned, ...models.filter((id) => !pinned.includes(id))];
    }

    return { ok: true, models };
  } catch {
    return {
      ok: false,
      models: [],
      error: `Не удалось загрузить список моделей из ${name}. Проверьте подключение.`,
    };
  } finally {
    clearTimeout(timer);
  }
}
