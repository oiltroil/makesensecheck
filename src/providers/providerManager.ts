import type {
  FallbackNotice,
  MscSettings,
  ProviderId,
  ProviderTestResult,
} from '../types';
import { PROVIDER_META } from '../core/constants';
import { isLocalOnlyProvider } from '../core/urlSafety';
import { callGeminiJson } from './geminiProvider';
import { callOllamaJson } from './ollamaProvider';
import { callOpenAiCompatJson } from './openaiCompatProvider';
import { type LlmJsonRequest, ProviderError } from './types';

export interface ManagedLlmResult {
  rawText: string;
  providerUsed: ProviderId;
  fallbackNotice?: FallbackNotice;
}

interface EndpointSpeedStats {
  ewmaMs: number;
  slowUntil: number;
}

const SLOW_ENDPOINT_THRESHOLD_MS = 5_000;
const SLOW_COOLDOWN_MS = 2 * 60 * 1000;
const endpointSpeedMap = new Map<string, EndpointSpeedStats>();

function getSpeedKey(provider: ProviderId, settings: MscSettings): string {
  const model = settings.providers[provider].model.trim();
  const baseUrl =
    provider === 'custom'
      ? settings.providers.custom.baseUrl.trim()
      : provider === 'ollama'
        ? settings.providers.ollama.baseUrl.trim()
        : provider;
  return `${provider}|${baseUrl}|${model}`;
}

export function recordProviderSpeed(
  provider: ProviderId,
  settings: MscSettings,
  latencyMs: number,
  degraded = false
): void {
  const key = getSpeedKey(provider, settings);
  if (endpointSpeedMap.size >= 64 && !endpointSpeedMap.has(key)) {
    const oldest = endpointSpeedMap.keys().next().value;
    if (oldest !== undefined) endpointSpeedMap.delete(oldest);
  }
  const prev = endpointSpeedMap.get(key);
  const ewmaMs = prev ? Math.round(prev.ewmaMs * 0.4 + latencyMs * 0.6) : Math.round(latencyMs);
  const now = Date.now();
  const slowUntil = degraded
    ? now + SLOW_COOLDOWN_MS
    : ewmaMs <= 3_000
      ? 0
      : (prev?.slowUntil ?? 0);
  endpointSpeedMap.set(key, { ewmaMs, slowUntil });
}

export function isProviderEndpointSlow(provider: ProviderId, settings: MscSettings): boolean {
  const stats = endpointSpeedMap.get(getSpeedKey(provider, settings));
  if (!stats) return false;
  return stats.ewmaMs > SLOW_ENDPOINT_THRESHOLD_MS || stats.slowUntil > Date.now();
}

export function clearProviderLatencyCache(): void {
  endpointSpeedMap.clear();
}

export async function callSingleProvider(
  provider: ProviderId,
  settings: MscSettings,
  req: LlmJsonRequest
): Promise<string> {
  switch (provider) {
    case 'pollinations': {
      const apiKey = settings.providers.pollinations.apiKey.trim();
      return callOpenAiCompatJson(
        {
          provider: 'pollinations',
          baseUrl: apiKey ? 'https://gen.pollinations.ai/v1' : 'https://text.pollinations.ai/openai',
          apiKey,
          model: settings.providers.pollinations.model || (apiKey ? 'openai' : 'openai-fast'),
          requireApiKey: false,
        },
        req
      );
    }
    case 'gemini':
      return callGeminiJson(settings.providers.gemini, req);
    case 'ollama':
      return callOllamaJson(settings.providers.ollama, req);
    case 'custom':
      return callOpenAiCompatJson(
        {
          provider: 'custom',
          baseUrl: settings.providers.custom.baseUrl,
          apiKey: settings.providers.custom.apiKey,
          model: settings.providers.custom.model || 'local-model',
          requireApiKey: false,
        },
        req
      );
  }
}

function getDefaultTimeoutMs(provider: ProviderId, settings: MscSettings): number {
  if (provider === 'ollama') return 45_000;
  if (provider === 'custom') {
    if (isLocalOnlyProvider('custom', settings)) return 40_000;
    return isProviderEndpointSlow('custom', settings) ? 60_000 : 35_000;
  }
  return 35_000;
}

/**
 * Wraps a provider call with a hard timeout while preserving parent AbortSignal cancellation.
 * Distinguishes user-initiated cancel (ABORTED, non-retryable) from provider stall (TIMEOUT, retryable for fallback).
 */
async function callSingleProviderWithTimeout(
  provider: ProviderId,
  settings: MscSettings,
  req: LlmJsonRequest
): Promise<string> {
  const timeoutMs = req.timeoutMs ?? getDefaultTimeoutMs(provider, settings);
  const ctrl = new AbortController();
  let timedOut = false;

  const onParentAbort = () => ctrl.abort();
  if (req.signal) {
    if (req.signal.aborted) {
      throw new ProviderError({
        provider,
        code: 'ABORTED',
        message: 'Запрос отменён.',
        retryableForFallback: false,
      });
    }
    req.signal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);

  const startedAt = performance.now();
  try {
    const raw = await callSingleProvider(provider, settings, { ...req, signal: ctrl.signal });
    recordProviderSpeed(provider, settings, performance.now() - startedAt, false);
    return raw;
  } catch (err) {
    if (timedOut && !req.signal?.aborted) {
      recordProviderSpeed(provider, settings, performance.now() - startedAt, true);
      throw new ProviderError({
        provider,
        code: 'TIMEOUT',
        message: `${PROVIDER_META[provider].shortName} не ответил за ${Math.round(timeoutMs / 1000)} сек.`,
        retryableForFallback: true,
      });
    }
    if (err instanceof ProviderError && err.code === 'RATE_LIMIT') {
      recordProviderSpeed(provider, settings, performance.now() - startedAt, true);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onParentAbort);
  }
}

function summarizeFallbackReason(err: ProviderError): string {
  switch (err.code) {
    case 'RATE_LIMIT':
      return 'достигнут бесплатный лимит (429)';
    case 'NO_API_KEY':
      return 'не задан API-ключ';
    case 'AUTH_ERROR':
      return 'ошибка авторизации';
    case 'OLLAMA_OFFLINE':
      return 'Ollama не запущена';
    case 'OLLAMA_CORS':
      return 'CORS/403 в Ollama';
    case 'MODEL_NOT_FOUND':
      return 'модель не найдена';
    case 'TIMEOUT':
      return 'превышено время ожидания';
    case 'NETWORK':
      return 'нет подключения';
    default:
      return 'временная ошибка ответа';
  }
}

/**
 * Executes an LLM request using the primary provider with automatic fallback
 * when primary hits rate limits (429), times out, returns invalid JSON, or becomes unavailable.
 */
export async function executeWithFallback(
  settings: MscSettings,
  req: LlmJsonRequest,
  validateRaw?: (rawText: string) => void
): Promise<ManagedLlmResult> {
  const primary = settings.primaryProvider;
  const fallback = settings.fallbackProvider;

  const invokeAndValidate = async (provider: ProviderId): Promise<string> => {
    const rawText = await callSingleProviderWithTimeout(provider, settings, req);
    if (validateRaw) {
      try {
        validateRaw(rawText);
      } catch (parseErr) {
        throw new ProviderError({
          provider,
          code: 'BAD_RESPONSE',
          message:
            parseErr instanceof Error
              ? parseErr.message
              : `${PROVIDER_META[provider].shortName} вернул некорректный JSON.`,
          retryableForFallback: true,
        });
      }
    }
    return rawText;
  };

  try {
    const rawText = await invokeAndValidate(primary);
    return {
      rawText,
      providerUsed: primary,
    };
  } catch (err) {
    if (req.signal?.aborted) {
      throw err;
    }

    const providerErr =
      err instanceof ProviderError
        ? err
        : new ProviderError({
            provider: primary,
            code: 'UNKNOWN',
            message: err instanceof Error ? err.message : 'Неизвестная ошибка провайдера.',
            retryableForFallback: true,
          });

    if (
      providerErr.retryableForFallback &&
      fallback !== 'none' &&
      fallback !== primary
    ) {
      try {
        const rawText = await invokeAndValidate(fallback);
        return {
          rawText,
          providerUsed: fallback,
          fallbackNotice: {
            fromProvider: primary,
            toProvider: fallback,
            reason: summarizeFallbackReason(providerErr),
          },
        };
      } catch (fallbackErr) {
        if (req.signal?.aborted) {
          throw fallbackErr;
        }
        const fbMessage =
          fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        throw new ProviderError({
          provider: primary,
          code: providerErr.code,
          status: providerErr.status,
          message: `Основной провайдер (${PROVIDER_META[primary].shortName}): ${providerErr.message} Резервный (${PROVIDER_META[fallback].shortName}) также недоступен: ${fbMessage}`,
          retryableForFallback: false,
        });
      }
    }

    throw providerErr;
  }
}

/**
 * Tests connectivity and response latency for a specific provider.
 */
export async function testProviderConnection(
  provider: ProviderId,
  settings: MscSettings,
  overrideConfig?: Record<string, string>
): Promise<ProviderTestResult> {
  const merged: MscSettings = structuredClone(settings);
  if (overrideConfig) {
    if (provider === 'pollinations') {
      merged.providers.pollinations = { ...merged.providers.pollinations, ...overrideConfig };
    } else if (provider === 'gemini') {
      merged.providers.gemini = { ...merged.providers.gemini, ...overrideConfig };
    } else if (provider === 'ollama') {
      merged.providers.ollama = { ...merged.providers.ollama, ...overrideConfig };
    } else if (provider === 'custom') {
      merged.providers.custom = { ...merged.providers.custom, ...overrideConfig };
    }
  }

  const startedAt = performance.now();
  try {
    const raw = await callSingleProviderWithTimeout(provider, merged, {
      systemPrompt: 'Ответь строго JSON-объектом {"status":"ok","lang":"ru"}.',
      userPrompt: 'Проверка подключения MakeSenseCheck.',
      temperature: 0,
      maxTokens: 128,
      timeoutMs: 15_000,
    });
    const latencyMs = Math.round(performance.now() - startedAt);
    return {
      ok: true,
      provider,
      latencyMs,
      message: 'Подключение успешно.',
      details: raw.slice(0, 120),
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - startedAt);
    const providerErr = err instanceof ProviderError ? err : null;
    return {
      ok: false,
      provider,
      latencyMs,
      message: err instanceof Error ? err.message : 'Не удалось подключиться к провайдеру.',
      details: providerErr?.details,
    };
  }
}
