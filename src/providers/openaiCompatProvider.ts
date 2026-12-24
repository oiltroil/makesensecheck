import type { OllamaModelsResult, ProviderId } from '../types';
import { redactErrorSecrets, validateProviderBaseUrl } from '../core/urlSafety';
import { extractJsonObject } from './jsonParser';
import { ensureStripExtensionOriginRule } from './originHeaderRule';
import { isAbortError, type LlmJsonRequest, ProviderError } from './types';

function isCompleteJsonPayload(text: string): boolean {
  if (!text) return false;
  try {
    extractJsonObject(text);
    return true;
  } catch {
    return false;
  }
}

export interface OpenAiCompatConfig {
  provider: Extract<ProviderId, 'pollinations' | 'custom'>;
  baseUrl: string;
  apiKey: string;
  model: string;
  requireApiKey: boolean;
}

function getProviderDisplayName(provider: OpenAiCompatConfig['provider']): string {
  switch (provider) {
    case 'pollinations':
      return 'Pollinations';
    case 'custom':
      return 'Кастомный API';
  }
}

interface EndpointCompatHints {
  noJsonFormat?: boolean;
  noTemperature?: boolean;
  reasoningEffort?: 'low' | 'off';
  noThinking?: boolean;
  noPrivate?: boolean;
  useMaxCompletionTokens?: boolean;
  minReasoningMaxTokens?: number;
  fallbackModel?: string;
}

const endpointCompatCache = new Map<string, EndpointCompatHints>();

function getCompatHints(key: string): EndpointCompatHints {
  return endpointCompatCache.get(key) ?? {};
}

function saveCompatHints(key: string, patch: EndpointCompatHints): void {
  if (endpointCompatCache.size >= 100 && !endpointCompatCache.has(key)) {
    const oldest = endpointCompatCache.keys().next().value;
    if (oldest !== undefined) endpointCompatCache.delete(oldest);
  }
  endpointCompatCache.set(key, { ...getCompatHints(key), ...patch });
}

export function clearOpenAiCompatHintsCache(): void {
  endpointCompatCache.clear();
}

const REASONING_EFFORT_MODEL_RE =
  /(?:^|\/)(?:gpt-5|gpt-6|o1|o3|o4|grok-4|gpt-oss|gemini-2\.5|gemini-3)/i;
const ZAI_THINKING_MODEL_RE = /(?:^|\/)(?:glm-4\.[57]|glm-5)/i;

function extractSafeApiErrorMessage(rawBody: string): string {
  const scrubbed = redactErrorSecrets(rawBody).trim();
  if (!scrubbed) return '';
  try {
    const parsed = JSON.parse(scrubbed) as {
      error?: string | { message?: string };
      message?: string;
    };
    const msg =
      typeof parsed.error === 'string'
        ? parsed.error
        : typeof parsed.error?.message === 'string'
          ? parsed.error.message
          : typeof parsed.message === 'string'
            ? parsed.message
            : '';
    if (msg.trim()) return redactErrorSecrets(msg.trim()).slice(0, 180);
  } catch {
    // Plain text or HTML error body
  }
  if (/^\s*<!doctype|^\s*<html/i.test(scrubbed)) return '';
  return scrubbed.slice(0, 160);
}

async function hasChromeOriginPermission(origin: string): Promise<boolean | null> {
  try {
    const perms = (globalThis as { chrome?: typeof chrome }).chrome?.permissions;
    if (!perms?.contains) return null;
    return await perms.contains({ origins: [`${origin}/*`] });
  } catch {
    return null;
  }
}

function extractChoiceText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

export async function callOpenAiCompatJson(
  config: OpenAiCompatConfig,
  req: LlmJsonRequest
): Promise<string> {
  const rawBaseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const apiKey = config.apiKey.trim();
  const isPollinationsWithKey = config.provider === 'pollinations' && apiKey.length > 0;
  const baseUrl =
    config.provider === 'pollinations'
      ? isPollinationsWithKey
        ? 'https://gen.pollinations.ai/v1'
        : 'https://text.pollinations.ai/openai'
      : rawBaseUrl;
  const rawModel = config.model.trim();
  const model =
    isPollinationsWithKey && (!rawModel || rawModel === 'openai-fast')
      ? 'openai'
      : rawModel;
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
      ? isPollinationsWithKey
        ? 'https://gen.pollinations.ai/v1/chat/completions'
        : 'https://text.pollinations.ai/openai'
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
  if (/openrouter\.ai/i.test(baseUrl)) {
    headers['HTTP-Referer'] = 'https://makesensecheck.local';
    headers['X-Title'] = 'MakeSenseCheck';
  }

  const cacheKey = `${endpoint}|${model}`;
  const cached = getCompatHints(cacheKey);
  const supportsZaiThinking =
    config.provider === 'custom' && ZAI_THINKING_MODEL_RE.test(model);
  const supportsReasoningEffort =
    !supportsZaiThinking &&
    (isPollinationsWithKey || REASONING_EFFORT_MODEL_RE.test(model));

  let activeModel = cached.fallbackModel ?? model;
  let useJsonFormat = !cached.noJsonFormat;
  let useTemperature = !cached.noTemperature && !(isPollinationsWithKey && /^openai(?:\/gpt-5\.4-nano)?$/i.test(activeModel));
  let useDisableThinking = supportsZaiThinking && !cached.noThinking;
  let reasoningEffortMode: 'none' | 'low' | 'off' = !supportsReasoningEffort
    ? 'off'
    : cached.reasoningEffort ?? 'none';
  let usePrivate = config.provider === 'pollinations' && !isPollinationsWithKey && !cached.noPrivate;
  let useMaxCompletionTokens = Boolean(cached.useMaxCompletionTokens);
  let effectiveMaxTokens = Math.max(req.maxTokens ?? 2048, cached.minReasoningMaxTokens ?? 0);

  const buildBody = () => {
    const tokenLimit = effectiveMaxTokens;
    const payload: Record<string, unknown> = {
      model: activeModel,
      ...(useMaxCompletionTokens ? { max_completion_tokens: tokenLimit } : { max_tokens: tokenLimit }),
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt },
      ],
    };
    if (useTemperature) {
      payload.temperature = req.temperature ?? 0.15;
    }
    if (usePrivate) {
      payload.private = true;
    }
    if (useJsonFormat) {
      payload.response_format = { type: 'json_object' };
    }
    if (useDisableThinking) {
      payload.thinking = { type: 'disabled' };
    }
    if (reasoningEffortMode !== 'off') {
      payload.reasoning_effort = reasoningEffortMode;
    }
    return JSON.stringify(payload);
  };

  if (config.provider === 'custom') {
    await ensureStripExtensionOriginRule('custom', baseUrl);
  }

  const doFetch = async () => {
    try {
      return await fetch(endpoint, {
        method: 'POST',
        headers,
        body: buildBody(),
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
      let networkMsg = `Нет соединения с ${name}. Проверьте подключение к интернету.`;
      if (config.provider === 'custom') {
        if (urlCheck.isLoopback) {
          networkMsg = `Не удалось подключиться к ${baseUrl}. Проверьте, запущен ли локальный сервер (например, LM Studio) и открыт ли доступ.`;
        } else {
          let origin = baseUrl;
          try {
            origin = new URL(baseUrl).origin;
          } catch {
            // Keep baseUrl
          }
          const permitted = await hasChromeOriginPermission(origin);
          networkMsg =
            permitted === false
              ? `Нет разрешения браузера для доступа к ${origin}. Откройте настройки MakeSenseCheck и нажмите «Проверить подключение», чтобы выдать доступ.`
              : `Не удалось подключиться к ${baseUrl}. Проверьте адрес сервера, доступ к интернету или VPN.`;
        }
      }
      throw new ProviderError({
        provider: config.provider,
        code: 'NETWORK',
        message: networkMsg,
        details: err instanceof Error ? err.message : String(err),
        retryableForFallback: true,
      });
    }
  };

  let response = await doFetch();

  // Some free / custom proxies reject optional parameters (response_format, temperature,
  // reasoning_effort, thinking, max_tokens, private) with HTTP 400 or 422 ->
  // strip/adjust cleanly and remember per endpoint+model.
  for (
    let attempt = 0;
    attempt < 3 && (response.status === 400 || response.status === 422) && !req.signal?.aborted;
    attempt++
  ) {
    const preview = await response.clone().text().catch(() => '');
    const isInvalidModel = /invalid model|unknown model|model.*not found|does not exist/i.test(preview);

    // Invalid model/alias cannot be fixed by stripping optional parameters; avoid burning anonymous IP rate limits on retries.
    if (isInvalidModel) {
      break;
    }

    const patch: EndpointCompatHints = {};
    let changed = false;

    if (useJsonFormat && /response_format|json_object|structured|json/i.test(preview)) {
      useJsonFormat = false;
      patch.noJsonFormat = true;
      changed = true;
    }
    if (useTemperature && /temperature/i.test(preview)) {
      useTemperature = false;
      patch.noTemperature = true;
      changed = true;
    }
    if (reasoningEffortMode !== 'off' && /reasoning_effort|reasoning/i.test(preview)) {
      const valueOnlyRejected =
        reasoningEffortMode === 'none' &&
        /invalid|allowed|must be|one of|enum|minimal|low/i.test(preview) &&
        !/unsupported parameter|unknown parameter|unrecognized/i.test(preview);
      if (valueOnlyRejected) {
        reasoningEffortMode = 'low';
        patch.reasoningEffort = 'low';
      } else {
        reasoningEffortMode = 'off';
        patch.reasoningEffort = 'off';
      }
      changed = true;
    }
    if (useDisableThinking && /thinking/i.test(preview)) {
      useDisableThinking = false;
      patch.noThinking = true;
      changed = true;
    }
    if (usePrivate && /private/i.test(preview)) {
      usePrivate = false;
      patch.noPrivate = true;
      changed = true;
    }
    if (!useMaxCompletionTokens && /max_completion_tokens|max_tokens/i.test(preview)) {
      useMaxCompletionTokens = true;
      patch.useMaxCompletionTokens = true;
      changed = true;
    }

    // If the proxy returned a generic 400 without naming the field, fall back once to minimal body
    if (!changed && (useJsonFormat || useTemperature || reasoningEffortMode !== 'off' || useDisableThinking || usePrivate)) {
      if (useJsonFormat) { useJsonFormat = false; patch.noJsonFormat = true; }
      if (useTemperature) { useTemperature = false; patch.noTemperature = true; }
      if (reasoningEffortMode !== 'off') { reasoningEffortMode = 'off'; patch.reasoningEffort = 'off'; }
      if (useDisableThinking) { useDisableThinking = false; patch.noThinking = true; }
      if (usePrivate) { usePrivate = false; patch.noPrivate = true; }
      changed = true;
    }

    if (!changed) break;
    saveCompatHints(cacheKey, patch);
    response = await doFetch();
  }

  // Single brief retry on transient gateway blips (502/503/504)
  const shouldTransientRetry =
    !req.signal?.aborted &&
    (response.status === 502 || response.status === 503 || response.status === 504);

  if (shouldTransientRetry) {
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 900);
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
      response = await doFetch();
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
          ? `Офлайн-проверка продолжает работать. Бесплатный Pollinations без ключа делает паузу 45 сек между запросами.${retryHint} Добавьте ключ на enter.pollinations.ai или выберите другой провайдер.`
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
      const authMsg =
        config.provider === 'pollinations'
          ? 'Pollinations требует действующий API-ключ (получите на enter.pollinations.ai) или переключитесь на Ollama / свой API.'
          : `Ошибка авторизации ${name} (${response.status}). Проверьте API-ключ в настройках.`;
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
        limitMsg = `Офлайн-проверка продолжает работать. Бесплатный Pollinations без ключа делает паузу 45 сек между запросами.${waitHint} или добавьте ключ Pollinations (enter.pollinations.ai) в настройках.`;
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
    if (
      response.status === 400 &&
      config.provider === 'pollinations' &&
      !isPollinationsWithKey &&
      /invalid model|alias|classic/i.test(errBody)
    ) {
      throw new ProviderError({
        provider: config.provider,
        code: 'MODEL_NOT_FOUND',
        status: 400,
        message:
          'Бесплатный вход Pollinations без ключа сейчас возвращает ошибку модели на стороне сервера. Добавьте API-ключ Pollinations (enter.pollinations.ai) в настройках или выберите Ollama / свой OpenAI API.',
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    const safeReason = extractSafeApiErrorMessage(errBody);
    throw new ProviderError({
      provider: config.provider,
      code: 'BAD_RESPONSE',
      status: response.status,
      message: safeReason
        ? `Ошибка ${name} (HTTP ${response.status}): ${safeReason}`
        : `Ошибка ${name} (HTTP ${response.status}).`,
      details: redactErrorSecrets(errBody),
      retryableForFallback: true,
    });
  }

  type OpenAiCompletionData = {
    choices?: Array<{
      finish_reason?: string | null;
      message?: { content?: unknown; reasoning_content?: string; reasoning?: string };
    }>;
    usage?: {
      completion_tokens_details?: { reasoning_tokens?: number };
    };
  };

  const parseCompletionBody = (rawRespText: string): OpenAiCompletionData => {
    try {
      return JSON.parse(rawRespText) as OpenAiCompletionData;
    } catch {
      const looksLikeStub = /^\s*ok\s*$/i.test(rawRespText);
      throw new ProviderError({
        provider: config.provider,
        code: 'BAD_RESPONSE',
        status: response.status,
        message: looksLikeStub
          ? `${name} вернул заглушку «OK» вместо ответа API: в РФ для этого провайдера нужен VPN. Без VPN работают Ollama и совместимые прокси.`
          : `${name} вернул некорректный ответ (не JSON). Проверьте адрес API или VPN.`,
        details: rawRespText.slice(0, 200),
        retryableForFallback: true,
      });
    }
  };

  let rawRespText = await response.text().catch(() => '');
  let data = parseCompletionBody(rawRespText);
  let choice = data.choices?.[0];
  let msg = choice?.message;
  let content = extractChoiceText(msg?.content).trim();
  let reasoningTokens = data.usage?.completion_tokens_details?.reasoning_tokens ?? 0;

  // Models with hidden reasoning_tokens (e.g. gpt-5.6-luna / deepseek-flash) or verbose JSON
  // output can hit finish_reason: "length" and return either content: null or a truncated,
  // unclosed JSON object. Boost max_tokens once, cache per endpoint+model, and retry.
  const needsLengthBoost =
    (!content && (choice?.finish_reason === 'length' || reasoningTokens > 0)) ||
    (choice?.finish_reason === 'length' && !isCompleteJsonPayload(content));

  if (needsLengthBoost && !req.signal?.aborted && effectiveMaxTokens < 4096) {
    const boostedMaxTokens =
      reasoningTokens > 0
        ? Math.min(4096, Math.max(2560, effectiveMaxTokens * 4))
        : Math.min(4096, Math.max(2048, effectiveMaxTokens * 3));
    if (boostedMaxTokens > effectiveMaxTokens) {
      effectiveMaxTokens = boostedMaxTokens;
      saveCompatHints(cacheKey, { minReasoningMaxTokens: boostedMaxTokens });
      const retryResp = await doFetch();
      if (retryResp.ok) {
        response = retryResp;
        rawRespText = await response.text().catch(() => '');
        data = parseCompletionBody(rawRespText);
        choice = data.choices?.[0];
        msg = choice?.message;
        content = extractChoiceText(msg?.content).trim();
        reasoningTokens = data.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
      }
    }
  }

  // Proactively remember reasoning token overhead so shorter follow-up requests won't truncate.
  if (content && reasoningTokens >= 100) {
    const recommendedMin = Math.min(4096, Math.max(2048, reasoningTokens * 2 + 512));
    if (recommendedMin > (getCompatHints(cacheKey).minReasoningMaxTokens ?? 0)) {
      saveCompatHints(cacheKey, { minReasoningMaxTokens: recommendedMin });
    }
  }

  if (!content) {
    const fallbackReasoning = (msg?.reasoning_content || msg?.reasoning || '').trim();
    if (fallbackReasoning && fallbackReasoning.includes('{') && fallbackReasoning.includes('}')) {
      content = fallbackReasoning;
    }
  }
  if (!content) {
    throw new ProviderError({
      provider: config.provider,
      code: 'BAD_RESPONSE',
      message:
        choice?.finish_reason === 'length' || reasoningTokens > 0
          ? `${name} исчерпал лимит токенов на внутренние рассуждения модели и не успел вернуть ответ.`
          : `${name} вернул пустой ответ.`,
      retryableForFallback: true,
    });
  }
  return content;
}

const NON_CHAT_MODEL_RE = /whisper|tts|guard|safeguard|embed|moderation|audio|playai|orpheus|speech|vision-preview/i;

export async function fetchOpenAiCompatModels(
  provider: 'pollinations' | 'custom',
  baseUrlInput: string,
  apiKeyInput: string
): Promise<OllamaModelsResult> {
  const baseUrl = baseUrlInput.trim().replace(/\/+$/, '');
  const apiKey = apiKeyInput.trim();
  const name = getProviderDisplayName(provider);

  if (provider === 'pollinations' && !apiKey) {
    return {
      ok: false,
      models: [],
      error:
        'Для загрузки моделей Pollinations введите API-ключ (enter.pollinations.ai): анонимный вход без ключа сейчас нестабилен на стороне сервиса.',
    };
  }

  if (provider === 'custom') {
    const urlCheck = validateProviderBaseUrl(baseUrl);
    if (!urlCheck.ok) {
      return { ok: false, models: [], error: urlCheck.error ?? 'Некорректный URL сервера.' };
    }
    await ensureStripExtensionOriginRule('custom', baseUrl);
  }

  const endpoint =
    provider === 'pollinations'
      ? apiKey
        ? 'https://gen.pollinations.ai/v1/models'
        : 'https://text.pollinations.ai/models'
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
      return {
        ok: false,
        models: [],
        error: `${name} ответил ошибкой HTTP ${resp.status}. Проверьте ключ и доступ.`,
      };
    }

    const rawText = await resp.text().catch(() => '');
    let raw:
      | Array<{ id?: string; name?: string; active?: boolean; category?: string; community?: boolean }>
      | { data?: Array<{ id?: string; name?: string; active?: boolean; category?: string; community?: boolean }> };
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
      .filter((m) => {
        if (provider === 'pollinations' && apiKey) {
          if (m.category && m.category !== 'text') return false;
          if (m.community) return false;
        }
        return true;
      })
      .map((m) => ({ id: m.id ?? m.name, active: m.active }))
      .filter((m): m is { id: string; active: boolean | undefined } =>
        typeof m.id === 'string' && m.id.length > 0 && m.active !== false
      )
      .map((m) => m.id)
      .filter((id) => !NON_CHAT_MODEL_RE.test(id));

    models.sort((a, b) => {
      const score = (id: string) =>
        /gpt-5\.4-nano|openai-fast|glm-4\.[57]-flash|glm-4-flash|gpt-4\.1-mini|gpt-4o-mini|qwen|gpt-oss-120b|gemma-3-27b|llama-3\.3-70b/i.test(id)
          ? 0
          : /openai|glm|gpt-4|gpt-5|gpt-oss|llama-3|gemma/i.test(id)
            ? 1
            : 2;
      const diff = score(a) - score(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    if (provider === 'pollinations') {
      const pinned = apiKey ? ['openai', 'openai/gpt-5.4-nano'] : ['openai-fast', 'openai'];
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
