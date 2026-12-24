import type { OllamaConfig, OllamaModelsResult } from '../types';
import { redactErrorSecrets, validateProviderBaseUrl } from '../core/urlSafety';
import { ensureStripExtensionOriginRule } from './originHeaderRule';
import { isAbortError, type LlmJsonRequest, ProviderError } from './types';

function normalizeBaseUrl(url: string): string {
  return (url.trim() || 'http://localhost:11434').replace(/\/+$/, '');
}

const ollamaNoThinkFlagModels = new Set<string>();
const ollamaNoSchemaModels = new Set<string>();
const OLLAMA_THINKING_MODEL_RE = /(?:qwen3|deepseek-r1|qwq|gpt-oss|glm-4|r1[:_-])/i;

export function clearOllamaCompatCache(): void {
  ollamaNoThinkFlagModels.clear();
  ollamaNoSchemaModels.clear();
}

export async function callOllamaJson(
  config: OllamaConfig,
  req: LlmJsonRequest
): Promise<string> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const urlCheck = validateProviderBaseUrl(baseUrl);
  if (!urlCheck.ok) {
    throw new ProviderError({
      provider: 'ollama',
      code: 'NETWORK',
      message: urlCheck.error ?? 'Некорректный адрес Ollama.',
      retryableForFallback: true,
    });
  }
  const model = (config.model || 'qwen2.5:7b').trim();
  const endpoint = `${baseUrl}/api/chat`;
  const cacheKey = `${baseUrl}|${model}`;
  let useDisableThink =
    OLLAMA_THINKING_MODEL_RE.test(model) && !ollamaNoThinkFlagModels.has(cacheKey);
  let useJsonSchema = Boolean(req.jsonSchema) && !ollamaNoSchemaModels.has(cacheKey);

  await ensureStripExtensionOriginRule('ollama', baseUrl);

  const doFetch = async (): Promise<Response> => {
    try {
      return await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          format: useJsonSchema && req.jsonSchema ? req.jsonSchema : 'json',
          ...(useDisableThink ? { think: false } : {}),
          options: {
            temperature: req.temperature ?? 0.15,
            num_predict: req.maxTokens ?? 2048,
          },
          messages: [
            { role: 'system', content: req.systemPrompt },
            { role: 'user', content: req.userPrompt },
          ],
        }),
        signal: req.signal,
      });
    } catch (err) {
      if (isAbortError(err)) {
        throw new ProviderError({
          provider: 'ollama',
          code: 'ABORTED',
          message: 'Запрос к Ollama отменён.',
          retryableForFallback: false,
        });
      }
      throw new ProviderError({
        provider: 'ollama',
        code: 'OLLAMA_OFFLINE',
        message: `Локальная Ollama недоступна по адресу ${baseUrl}. Убедитесь, что Ollama запущена (команда «ollama serve»).`,
        details: err instanceof Error ? err.message : String(err),
        retryableForFallback: true,
      });
    }
  };

  let response = await doFetch();
  // Older Ollama versions or specific models may reject `think: false` or JSON Schema in `format`.
  // Degrade cleanly to `format: 'json'` / without `think` and remember per endpoint+model.
  for (
    let attempt = 0;
    attempt < 2 &&
    (response.status === 400 || response.status === 422) &&
    (useDisableThink || useJsonSchema) &&
    !req.signal?.aborted;
    attempt++
  ) {
    const preview = await response.clone().text().catch(() => '');
    const mentionsThink = /\bthink\b/i.test(preview);
    const mentionsFormat = /\bformat\b|schema|unmarshal|cannot unmarshal object/i.test(preview);
    let changed = false;

    if (useDisableThink && (mentionsThink || !useJsonSchema)) {
      ollamaNoThinkFlagModels.add(cacheKey);
      useDisableThink = false;
      changed = true;
    }
    if (useJsonSchema && (mentionsFormat || !changed)) {
      ollamaNoSchemaModels.add(cacheKey);
      useJsonSchema = false;
      changed = true;
    }

    if (!changed) break;
    response = await doFetch();
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    if (response.status === 403) {
      throw new ProviderError({
        provider: 'ollama',
        code: 'OLLAMA_CORS',
        status: 403,
        message:
          'Ollama отклонила запрос расширения (403 Forbidden / CORS). Задайте переменную окружения OLLAMA_ORIGINS="chrome-extension://*" и перезапустите Ollama.',
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    if (response.status === 404) {
      throw new ProviderError({
        provider: 'ollama',
        code: 'MODEL_NOT_FOUND',
        status: 404,
        message: `Модель «${model}» не установлена в Ollama. Выполните в терминале: ollama pull ${model}`,
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    throw new ProviderError({
      provider: 'ollama',
      code: 'BAD_RESPONSE',
      status: response.status,
      message: `Ошибка локальной Ollama (HTTP ${response.status}).`,
      details: redactErrorSecrets(errBody),
      retryableForFallback: true,
    });
  }

  const rawBody = await response.text().catch(() => '');
  let data: {
    message?: { content?: string };
    response?: string;
  };
  try {
    data = JSON.parse(rawBody) as typeof data;
  } catch {
    throw new ProviderError({
      provider: 'ollama',
      code: 'BAD_RESPONSE',
      status: response.status,
      message: 'Локальная Ollama вернула некорректный ответ (не JSON).',
      details: redactErrorSecrets(rawBody),
      retryableForFallback: true,
    });
  }
  const content = data.message?.content ?? data.response;
  if (!content) {
    throw new ProviderError({
      provider: 'ollama',
      code: 'BAD_RESPONSE',
      message: 'Ollama вернула пустой ответ.',
      retryableForFallback: true,
    });
  }
  return content;
}

export async function fetchOllamaModels(baseUrlInput: string): Promise<OllamaModelsResult> {
  const baseUrl = normalizeBaseUrl(baseUrlInput);
  const urlCheck = validateProviderBaseUrl(baseUrl);
  if (!urlCheck.ok) {
    return {
      ok: false,
      models: [],
      error: urlCheck.error ?? 'Некорректный адрес Ollama.',
    };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const resp = await fetch(`${baseUrl}/api/tags`, { method: 'GET', signal: ctrl.signal });
    if (resp.status === 403) {
      return {
        ok: false,
        models: [],
        error:
          'Ollama вернула 403 (CORS). Установите переменную окружения OLLAMA_ORIGINS="chrome-extension://*" и перезапустите Ollama.',
      };
    }
    if (!resp.ok) {
      return {
        ok: false,
        models: [],
        error: `Ollama ответила ошибкой HTTP ${resp.status}.`,
      };
    }
    const data = (await resp.json()) as {
      models?: Array<{ name?: string }>;
    };
    const models = (data.models ?? [])
      .map((m) => m.name)
      .filter((name): name is string => typeof name === 'string' && name.length > 0);
    return { ok: true, models };
  } catch {
    return {
      ok: false,
      models: [],
      error: `Не удалось подключиться к ${baseUrl} (таймаут или сервер не запущен). Проверьте, запущена ли Ollama.`,
    };
  } finally {
    clearTimeout(timer);
  }
}
