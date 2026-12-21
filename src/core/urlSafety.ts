import type { MscSettings, ProviderId } from '../types';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export interface UrlValidationResult {
  ok: boolean;
  normalized?: string;
  isLoopback?: boolean;
  error?: string;
}

export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

/**
 * Verifies that a Chrome runtime message originates from this extension's own UI pages
 * (options.html inside a browser tab, popup.html, or side panel), never from web pages or iframes.
 */
export function isExtensionUiSender(
  sender: { id?: string; url?: string },
  extensionId: string,
  extensionOrigin: string
): boolean {
  if (!extensionId || sender.id !== extensionId) return false;
  return typeof sender.url === 'string' && sender.url.startsWith(extensionOrigin);
}

/**
 * Validates custom / local provider base URLs against protocol abuse,
 * credential-in-URL leaks, and unencrypted plaintext HTTP to remote hosts.
 */
export function validateProviderBaseUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { ok: false, error: 'Не указан адрес (URL) сервера.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Некорректный формат URL. Укажите адрес вида https://... или http://localhost:11434.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      error: `Неподдерживаемый протокол «${parsed.protocol}». Разрешены только HTTPS или локальный HTTP (localhost).`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: 'Не указывайте логин или пароль внутри URL: используйте поле API-ключа.',
    };
  }

  const loopback = isLoopbackHostname(parsed.hostname);
  if (parsed.protocol === 'http:' && !loopback) {
    return {
      ok: false,
      error:
        'Для удалённых серверов требуется защищённый протокол HTTPS, чтобы API-ключ и текст не передавались открытым текстом. HTTP разрешён только для localhost / 127.0.0.1.',
    };
  }

  return { ok: true, normalized: trimmed, isLoopback: loopback };
}

/**
 * Returns true if the target provider stays strictly on the user's local machine.
 */
export function isLocalOnlyProvider(provider: ProviderId, settings: MscSettings): boolean {
  if (provider === 'ollama') {
    const check = validateProviderBaseUrl(settings.providers.ollama.baseUrl || 'http://localhost:11434');
    return Boolean(check.ok && check.isLoopback);
  }
  if (provider === 'custom') {
    const check = validateProviderBaseUrl(settings.providers.custom.baseUrl || '');
    return Boolean(check.ok && check.isLoopback);
  }
  return false;
}

/**
 * Checks whether MakeSenseCheck is allowed to send user text to the given provider.
 * Local loopback providers (Ollama / LM Studio on localhost) never leave the machine and
 * always pass; cloud providers require explicit user consent (`cloudConsentGranted === true`).
 */
export function canSendTextToProvider(provider: ProviderId, settings: MscSettings): boolean {
  if (settings.offlineOnly) return false;
  if (isLocalOnlyProvider(provider, settings)) return true;
  return settings.cloudConsentGranted === true;
}

export type PrivacyGateReason = 'OFFLINE_ONLY' | 'CONSENT_REQUIRED';

/**
 * Returns an effective copy of settings where cloud fallback is stripped to 'none'
 * when cloud consent has not been granted, preventing silent cloud leaks if a local model fails.
 */
export function applyPrivacyGateToSettings(settings: MscSettings): {
  allowed: boolean;
  reason?: PrivacyGateReason;
  effectiveSettings: MscSettings;
} {
  if (settings.offlineOnly) {
    return { allowed: false, reason: 'OFFLINE_ONLY', effectiveSettings: settings };
  }
  if (!canSendTextToProvider(settings.primaryProvider, settings)) {
    return { allowed: false, reason: 'CONSENT_REQUIRED', effectiveSettings: settings };
  }
  if (
    settings.fallbackProvider !== 'none' &&
    !canSendTextToProvider(settings.fallbackProvider, settings)
  ) {
    return {
      allowed: true,
      effectiveSettings: { ...settings, fallbackProvider: 'none' },
    };
  }
  return { allowed: true, effectiveSettings: settings };
}

/**
 * Replaces inline non-editable mention chip sentinels (U+FFFC) with a clean Russian
 * token before sending sentences to an LLM so models never report the sentinel as garbage.
 */
export function sanitizeMentionsForLlm(text: string): string {
  return text.replace(/\uFFFC/g, '@упоминание');
}

/**
 * Scrubs API keys / bearer tokens if an upstream proxy echoes request headers in HTTP error bodies.
 */
export function redactErrorSecrets(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\b(Bearer|Api-Key)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|gsk_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{16,})\b/g, '[REDACTED]')
    .slice(0, 300);
}

/**
 * Luhn check for 16-digit payment card numbers so random 16-digit IDs aren't misclassified.
 */
function passesLuhn(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

const SECRET_SNIPPET_RE =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AIza[0-9A-Za-z_-]{30,}|gsk_[A-Za-z0-9]{24,}|xox[baprs]-[A-Za-z0-9-]{20,})\b/;

const CARD_CANDIDATE_RE = /(?<!\d)(?:\d[ -]?){15}\d(?!\d)/g;

/**
 * Detects raw private keys, cloud API tokens, or Luhn-valid 16-digit payment card numbers
 * so MakeSenseCheck never leaks them to external cloud LLM APIs.
 */
export function containsSensitiveSecret(text: string): boolean {
  if (!text || text.length < 16) return false;
  if (SECRET_SNIPPET_RE.test(text)) return true;

  CARD_CANDIDATE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CARD_CANDIDATE_RE.exec(text)) !== null) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length === 16 && /^[23456]/.test(digits) && passesLuhn(digits)) {
      return true;
    }
  }
  return false;
}
