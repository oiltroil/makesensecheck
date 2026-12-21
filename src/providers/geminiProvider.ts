import type { GeminiConfig, OllamaModelsResult } from '../types';
import { redactErrorSecrets } from '../core/urlSafety';
import { isAbortError, type LlmJsonRequest, ProviderError } from './types';

export async function callGeminiJson(
  config: GeminiConfig,
  req: LlmJsonRequest
): Promise<string> {
  const apiKey = config.apiKey.trim();
  const model = (config.model || 'gemini-3.5-flash-lite').trim().replace(/^models\//, '');

  if (!apiKey) {
    throw new ProviderError({
      provider: 'gemini',
      code: 'NO_API_KEY',
      message: 'Не указан бесплатный API-ключ Google Gemini. Добавьте его в настройках MakeSenseCheck.',
      retryableForFallback: true,
    });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const buildGenerationConfig = (includeThinking: boolean): Record<string, unknown> => {
    const cfg: Record<string, unknown> = {
      temperature: req.temperature ?? 0.15,
      maxOutputTokens: req.maxTokens ?? 2048,
      responseMimeType: 'application/json',
    };

    if (req.geminiSchema) {
      cfg.responseSchema = req.geminiSchema;
    }

    if (includeThinking) {
      if (/^gemini-3/i.test(model)) {
        cfg.thinkingConfig = { thinkingLevel: 'MINIMAL' };
      } else if (/^gemini-2\.5/i.test(model)) {
        cfg.thinkingConfig = { thinkingBudget: 0 };
      }
    }

    return cfg;
  };

  const doFetch = async (includeThinking: boolean): Promise<Response> => {
    const payload = {
      systemInstruction: {
        parts: [{ text: req.systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: req.userPrompt }],
        },
      ],
      generationConfig: buildGenerationConfig(includeThinking),
    };

    try {
      return await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
        signal: req.signal,
      });
    } catch (err) {
      if (isAbortError(err)) {
        throw new ProviderError({
          provider: 'gemini',
          code: 'ABORTED',
          message: 'Запрос к Gemini отменён.',
          retryableForFallback: false,
        });
      }
      throw new ProviderError({
        provider: 'gemini',
        code: 'NETWORK',
        message: 'Нет соединения с Google Gemini API. Проверьте доступ в интернет.',
        details: err instanceof Error ? err.message : String(err),
        retryableForFallback: true,
      });
    }
  };

  let response = await doFetch(true);
  if (response.status === 400) {
    const preview = await response.clone().text().catch(() => '');
    if (/thinking/i.test(preview)) {
      response = await doFetch(false);
    }
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    const isGeoBlocked =
      /location is not supported|user location|region|country|not available in your/i.test(errBody);
    if (isGeoBlocked || response.status === 403) {
      throw new ProviderError({
        provider: 'gemini',
        code: 'AUTH_ERROR',
        status: response.status,
        message:
          'Google Gemini недоступен из вашего региона (нужен VPN). Без VPN работают Pollinations, Z.ai (GLM-Flash) и Ollama.',
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After')?.trim();
      const retryHint =
        retryAfter && /^\d+$/.test(retryAfter) ? ` Повторите через ${retryAfter} сек.` : '';
      throw new ProviderError({
        provider: 'gemini',
        code: 'RATE_LIMIT',
        status: 429,
        message: `Превышен бесплатный лимит запросов Google Gemini (429).${retryHint} Подождите минуту или используйте экономный режим / резервный провайдер.`,
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    if (response.status === 401) {
      throw new ProviderError({
        provider: 'gemini',
        code: 'AUTH_ERROR',
        status: response.status,
        message:
          'Ошибка авторизации Google Gemini (401). Проверьте корректность API-ключа в Google AI Studio.',
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    if (response.status === 404) {
      throw new ProviderError({
        provider: 'gemini',
        code: 'MODEL_NOT_FOUND',
        status: 404,
        message: `Модель Gemini «${model}» не найдена. Выберите актуальную модель Flash в настройках.`,
        details: redactErrorSecrets(errBody),
        retryableForFallback: true,
      });
    }
    throw new ProviderError({
      provider: 'gemini',
      code: 'BAD_RESPONSE',
      status: response.status,
      message: `Ошибка Google Gemini API (HTTP ${response.status}).`,
      details: redactErrorSecrets(errBody),
      retryableForFallback: true,
    });
  }

  const rawBody = await response.text().catch(() => '');
  let data: {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }>;
  };
  try {
    data = JSON.parse(rawBody) as typeof data;
  } catch {
    throw new ProviderError({
      provider: 'gemini',
      code: 'BAD_RESPONSE',
      status: response.status,
      message: 'Google Gemini вернул некорректный ответ (не JSON). Проверьте VPN или настройки сети.',
      details: redactErrorSecrets(rawBody),
      retryableForFallback: true,
    });
  }
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const text = parts.find(
    (p) => !p.thought && typeof p.text === 'string' && p.text.trim().length > 0
  )?.text;
  if (!text) {
    throw new ProviderError({
      provider: 'gemini',
      code: 'BAD_RESPONSE',
      message: 'Google Gemini вернул пустой ответ.',
      retryableForFallback: true,
    });
  }
  return text;
}

export async function fetchGeminiModels(apiKeyInput: string): Promise<OllamaModelsResult> {
  const apiKey = apiKeyInput.trim();
  if (!apiKey) {
    return {
      ok: false,
      models: [],
      error: 'Сначала введите API-ключ Google AI Studio.',
    };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
      },
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      if (
        resp.status === 403 ||
        /location is not supported|user location|region|country/i.test(errText)
      ) {
        return {
          ok: false,
          models: [],
          error:
            'Google Gemini недоступен без VPN в вашем регионе. Включите VPN или выберите Pollinations / Z.ai (GLM-Flash) / Ollama.',
        };
      }
      return {
        ok: false,
        models: [],
        error: `Google Gemini API ответил ошибкой HTTP ${resp.status}. Проверьте ключ или включите VPN.`,
      };
    }
    const data = (await resp.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    const models = (data.models ?? [])
      .filter(
        (m) =>
          typeof m.name === 'string' &&
          m.name.includes('gemini') &&
          (m.supportedGenerationMethods ?? []).includes('generateContent')
      )
      .map((m) => (m.name as string).replace(/^models\//, ''))
      .sort((a, b) => {
        const aFlash = a.includes('flash') ? 0 : 1;
        const bFlash = b.includes('flash') ? 0 : 1;
        if (aFlash !== bFlash) return aFlash - bFlash;
        return b.localeCompare(a);
      });

    return { ok: true, models };
  } catch {
    return {
      ok: false,
      models: [],
      error: 'Не удалось связаться с Google Gemini API.',
    };
  } finally {
    clearTimeout(timer);
  }
}
