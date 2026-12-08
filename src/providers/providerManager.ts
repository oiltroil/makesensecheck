import type {
  FallbackNotice,
  MscSettings,
  ProviderId,
  ProviderTestResult,
} from '../types';
import { PROVIDER_META } from '../core/constants';
import { callGeminiJson } from './geminiProvider';
import { callOllamaJson } from './ollamaProvider';
import { callOpenAiCompatJson } from './openaiCompatProvider';
import { type LlmJsonRequest, ProviderError } from './types';

export interface ManagedLlmResult {
  rawText: string;
  providerUsed: ProviderId;
  fallbackNotice?: FallbackNotice;
}

export async function callSingleProvider(
  provider: ProviderId,
  settings: MscSettings,
  req: LlmJsonRequest
): Promise<string> {
  switch (provider) {
    case 'zai':
      return callOpenAiCompatJson(
        {
          provider: 'zai',
          baseUrl: 'https://api.z.ai/api/paas/v4',
          apiKey: settings.providers.zai.apiKey,
          model: settings.providers.zai.model || 'glm-4.5-flash',
          requireApiKey: true,
        },
        req
      );
    case 'qwen':
      return callOpenAiCompatJson(
        {
          provider: 'qwen',
          baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
          apiKey: settings.providers.qwen.apiKey,
          model: settings.providers.qwen.model || 'qwen-plus',
          requireApiKey: true,
        },
        req
      );
    case 'github':
      return callOpenAiCompatJson(
        {
          provider: 'github',
          baseUrl: 'https://models.github.ai/inference',
          apiKey: settings.providers.github.apiKey,
          model: settings.providers.github.model || 'openai/gpt-4.1-mini',
          requireApiKey: true,
        },
        req
      );
    case 'mistral':
      return callOpenAiCompatJson(
        {
          provider: 'mistral',
          baseUrl: 'https://api.mistral.ai/v1',
          apiKey: settings.providers.mistral.apiKey,
          model: settings.providers.mistral.model || 'mistral-small-latest',
          requireApiKey: true,
        },
        req
      );
    case 'gemini':
      return callGeminiJson(settings.providers.gemini, req);
    case 'ollama':
      return callOllamaJson(settings.providers.ollama, req);
    case 'openrouter':
      return callOpenAiCompatJson(
        {
          provider: 'openrouter',
          baseUrl: 'https://openrouter.ai/api/v1',
          apiKey: settings.providers.openrouter.apiKey,
          model: settings.providers.openrouter.model || 'qwen/qwen3-14b:free',
          requireApiKey: true,
        },
        req
      );
    case 'groq':
      return callOpenAiCompatJson(
        {
          provider: 'groq',
          baseUrl: 'https://api.groq.com/openai/v1',
          apiKey: settings.providers.groq.apiKey,
          model: settings.providers.groq.model || 'openai/gpt-oss-120b',
          requireApiKey: true,
        },
        req
      );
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
    case 'NETWORK':
      return 'нет подключения';
    default:
      return 'временная ошибка ответа';
  }
}

/**
 * Executes an LLM request using the primary provider with automatic fallback
 * when primary hits rate limits (429) or becomes unavailable.
 */
export async function executeWithFallback(
  settings: MscSettings,
  req: LlmJsonRequest
): Promise<ManagedLlmResult> {
  const primary = settings.primaryProvider;
  const fallback = settings.fallbackProvider;

  try {
    const rawText = await callSingleProvider(primary, settings, req);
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
        const rawText = await callSingleProvider(fallback, settings, req);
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
    if (provider === 'zai') {
      merged.providers.zai = { ...merged.providers.zai, ...overrideConfig };
    } else if (provider === 'qwen') {
      merged.providers.qwen = { ...merged.providers.qwen, ...overrideConfig };
    } else if (provider === 'github') {
      merged.providers.github = { ...merged.providers.github, ...overrideConfig };
    } else if (provider === 'mistral') {
      merged.providers.mistral = { ...merged.providers.mistral, ...overrideConfig };
    } else if (provider === 'gemini') {
      merged.providers.gemini = { ...merged.providers.gemini, ...overrideConfig };
    } else if (provider === 'ollama') {
      merged.providers.ollama = { ...merged.providers.ollama, ...overrideConfig };
    } else if (provider === 'openrouter') {
      merged.providers.openrouter = { ...merged.providers.openrouter, ...overrideConfig };
    } else if (provider === 'groq') {
      merged.providers.groq = { ...merged.providers.groq, ...overrideConfig };
    } else if (provider === 'custom') {
      merged.providers.custom = { ...merged.providers.custom, ...overrideConfig };
    }
  }

  const startedAt = performance.now();
  try {
    const raw = await callSingleProvider(provider, merged, {
      systemPrompt: 'Ответь строго JSON-объектом {"status":"ok","lang":"ru"}.',
      userPrompt: 'Проверка подключения MakeSenseCheck.',
      temperature: 0,
      maxTokens: 128,
    });
    const latencyMs = Math.round(performance.now() - startedAt);
    return {
      ok: true,
      provider,
      latencyMs,
      message: `Подключение успешно (${latencyMs} мс).`,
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
