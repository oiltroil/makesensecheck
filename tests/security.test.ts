import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, PROVIDER_META, PROVIDER_ORDER } from '../src/core/constants';
import { deepMergeSettings } from '../src/core/storage';
import {
  applyPrivacyGateToSettings,
  canSendTextToProvider,
  containsSensitiveSecret,
  isExtensionUiSender,
  isLocalOnlyProvider,
  redactErrorSecrets,
  sanitizeMentionsForLlm,
  validateProviderBaseUrl,
} from '../src/core/urlSafety';

describe('Безопасность MakeSenseCheck (URL, секреты, разрешения и локальные модели)', () => {
  it('валидирует URL провайдеров: разрешает HTTPS и loopback HTTP, блокирует открытый HTTP наружу и невалидные протоколы', () => {
    expect(validateProviderBaseUrl('https://ai.api.cloud.yandex.net/v1').ok).toBe(true);
    expect(validateProviderBaseUrl('http://localhost:11434').ok).toBe(true);
    expect(validateProviderBaseUrl('http://127.0.0.1:1234/v1').ok).toBe(true);
    expect(validateProviderBaseUrl('http://[::1]:11434').ok).toBe(true);

    // Reject remote plaintext HTTP (prevents API key + user text interception)
    expect(validateProviderBaseUrl('http://api.example.com/v1').ok).toBe(false);
    // Reject non-http(s) schemes and embedded credentials
    expect(validateProviderBaseUrl('file:///etc/passwd').ok).toBe(false);
    expect(validateProviderBaseUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateProviderBaseUrl('https://user:secret@api.example.com/v1').ok).toBe(false);
  });

  it('корректно различает локальных и облачных провайдеров', () => {
    expect(isLocalOnlyProvider('ollama', DEFAULT_SETTINGS)).toBe(true);
    expect(isLocalOnlyProvider('pollinations', DEFAULT_SETTINGS)).toBe(false);
    expect(isLocalOnlyProvider('gemini', DEFAULT_SETTINGS)).toBe(false);
    expect(isLocalOnlyProvider('custom', DEFAULT_SETTINGS)).toBe(true); // default custom is localhost:1234

    const remoteCustom = structuredClone(DEFAULT_SETTINGS);
    remoteCustom.providers.custom.baseUrl = 'https://ai.api.cloud.yandex.net/v1';
    expect(isLocalOnlyProvider('custom', remoteCustom)).toBe(false);
  });

  it('маскирует API-ключи и Bearer/Api-Key токены в текстах ошибок', () => {
    const leaky =
      'HTTP 401: header Authorization: Bearer sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz123456 failed for Api-Key AQVNy_secret_key_99887766';
    const scrubbed = redactErrorSecrets(leaky);
    expect(scrubbed).not.toContain('sk-proj-AbCdEfGh');
    expect(scrubbed).not.toContain('AQVNy_secret_key');
    expect(scrubbed).toContain('[REDACTED]');
  });

  it('распознаёт приватные ключи, API-токены и номера карт (Luhn), но не блокирует обычные заказы и телефоны', () => {
    expect(containsSensitiveSecret('-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA')).toBe(true);
    expect(containsSensitiveSecret('Мой ключ: sk-proj-1234567890abcdefghij123456')).toBe(true);
    expect(containsSensitiveSecret('Токен ghp_1234567890abcdefghijklmnopqrstuv')).toBe(true);
    // Standard test Visa Luhn-valid number
    expect(containsSensitiveSecret('Переведите на карту 4111 1111 1111 1111 пожалуйста')).toBe(true);

    // Ordinary Russian text, order IDs, phone numbers, non-Luhn 16-digit tracking codes MUST pass
    expect(containsSensitiveSecret('Заказ № 4829103456789012 доставлен вовремя, тел. +7 999 123-45-67.')).toBe(false);
    expect(containsSensitiveSecret('Привет, проверь пожалуйста текст письма перед отправкой клиенту.')).toBe(false);
  });

  it('manifest.json соблюдает принцип минимальных привилегий', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(__dirname, '../public/manifest.json'), 'utf8')
    ) as {
      manifest_version: number;
      permissions: string[];
      host_permissions: string[];
      web_accessible_resources?: unknown;
    };

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).not.toContain('tabs');
    expect(manifest.permissions).not.toContain('webRequest');
    expect(manifest.permissions).not.toContain('cookies');
    expect(manifest.host_permissions).not.toContain('<all_urls>');
    expect(manifest.host_permissions).not.toContain('https://*/*');
    expect(manifest.host_permissions).not.toContain('http://*/*');
    // Only the lazily imported content UI module may be exposed; never dictionaries or extension pages
    expect(manifest.web_accessible_resources).toEqual([
      { resources: ['content-ui.js'], matches: ['<all_urls>'] },
    ]);
  });

  it('разрешает служебные команды со страницы настроек options.html (вкладка с sender.tab) и popup.html, но блокирует сайты', () => {
    const extId = 'abcdef123456';
    const extOrigin = `chrome-extension://${extId}/`;

    // options.html runs inside a Chrome tab (sender.tab IS present!)
    expect(
      isExtensionUiSender(
        { id: extId, url: `${extOrigin}options.html` },
        extId,
        extOrigin
      )
    ).toBe(true);

    // popup.html / sidePanel
    expect(
      isExtensionUiSender(
        { id: extId, url: `${extOrigin}popup.html` },
        extId,
        extOrigin
      )
    ).toBe(true);

    // Content script on an arbitrary web page or iframe MUST be blocked
    expect(
      isExtensionUiSender(
        { id: extId, url: 'https://evil.example.com/page' },
        extId,
        extOrigin
      )
    ).toBe(false);

    // Another extension ID MUST be blocked
    expect(
      isExtensionUiSender(
        { id: 'other-ext-id', url: `${extOrigin}options.html` },
        extId,
        extOrigin
      )
    ).toBe(false);
  });

  it('Privacy Gate: по умолчанию расширение работает строго офлайн, локальная Ollama работает без облачного согласия', () => {
    expect(DEFAULT_SETTINGS.offlineOnly).toBe(true);
    expect(DEFAULT_SETTINGS.fallbackProvider).toBe('none');
    expect(DEFAULT_SETTINGS.mode).toBe('manual');
    expect(DEFAULT_SETTINGS.cloudConsentGranted).toBe(false);
    expect(DEFAULT_SETTINGS.enableGlavredFilter).toBe(false);
    expect(DEFAULT_SETTINGS.enableHumanizerFilter).toBe(false);
    expect(DEFAULT_SETTINGS.enableSelectionToolbar).toBe(false);

    // Default clean install has offlineOnly=true & consent=false -> MUST be blocked with OFFLINE_ONLY
    expect(canSendTextToProvider('pollinations', DEFAULT_SETTINGS)).toBe(false);
    const defaultGate = applyPrivacyGateToSettings(DEFAULT_SETTINGS);
    expect(defaultGate.allowed).toBe(false);
    expect(defaultGate.reason).toBe('OFFLINE_ONLY');

    // Cloud provider with offlineOnly=false and consent=false -> blocked with CONSENT_REQUIRED
    const cloudNoConsent = {
      ...structuredClone(DEFAULT_SETTINGS),
      offlineOnly: false,
      primaryProvider: 'pollinations' as const,
      cloudConsentGranted: false,
    };
    const consentGate = applyPrivacyGateToSettings(cloudNoConsent);
    expect(consentGate.allowed).toBe(false);
    expect(consentGate.reason).toBe('CONSENT_REQUIRED');

    // Local Ollama works without cloud consent when offlineOnly=false AND strips cloud fallback
    const ollamaSettings = {
      ...structuredClone(DEFAULT_SETTINGS),
      offlineOnly: false,
      primaryProvider: 'ollama' as const,
      fallbackProvider: 'gemini' as const,
      cloudConsentGranted: false,
    };
    const ollamaGate = applyPrivacyGateToSettings(ollamaSettings);
    expect(ollamaGate.allowed).toBe(true);
    expect(ollamaGate.effectiveSettings.fallbackProvider).toBe('none');

    // Explicit opt-in consent + offlineOnly=false unlocks cloud provider and configured fallback
    const consented = {
      ...structuredClone(DEFAULT_SETTINGS),
      offlineOnly: false,
      fallbackProvider: 'gemini' as const,
      cloudConsentGranted: true,
    };
    const consentedGate = applyPrivacyGateToSettings(consented);
    expect(consentedGate.allowed).toBe(true);
    expect(consentedGate.effectiveSettings.fallbackProvider).toBe('gemini');

    // Backward-compatible migration: existing users with cloudConsentGranted keep offlineOnly=false,
    // while empty/legacy configs without consent or explicit ollama stay offlineOnly=true
    const legacyConsented = deepMergeSettings({ cloudConsentGranted: true });
    expect(legacyConsented.offlineOnly).toBe(false);
    expect(deepMergeSettings({}).offlineOnly).toBe(true);
    expect(deepMergeSettings({ primaryProvider: 'ollama' }).offlineOnly).toBe(false);
    expect(PROVIDER_META.pollinations.requiresKey).toBe(true);
    expect(PROVIDER_META.pollinations.name).not.toMatch(/без ключа/i);
    expect(PROVIDER_META.pollinations.russianQualityLabel).not.toMatch(/GPT-6/i);
  });

  it('санитизирует sentinel-символ U+FFFC перед отправкой в LLM', () => {
    expect(sanitizeMentionsForLlm('\uFFFC, привет! Проверь заказ.')).toBe(
      '@упоминание, привет! Проверь заказ.'
    );
  });

  it('offlineOnly полностью отключает любые запросы, а старые OpenAI-провайдеры мигрируют в custom без потери ключа', () => {
    const offline = {
      ...structuredClone(DEFAULT_SETTINGS),
      offlineOnly: true,
      primaryProvider: 'ollama' as const,
      cloudConsentGranted: true,
    };
    expect(canSendTextToProvider('ollama', offline)).toBe(false);
    expect(canSendTextToProvider('pollinations', offline)).toBe(false);
    expect(applyPrivacyGateToSettings(offline).allowed).toBe(false);

    const migrated = deepMergeSettings({
      primaryProvider: 'openrouter',
      fallbackProvider: 'groq',
      providers: {
        ...structuredClone(DEFAULT_SETTINGS.providers),
        openrouter: { apiKey: 'sk-or-test-key', model: 'openai/gpt-4.1-mini' },
      },
    });
    expect(migrated.primaryProvider).toBe('custom');
    expect(migrated.fallbackProvider).toBe('none');
    expect(migrated.providers.custom.baseUrl).toBe('https://openrouter.ai/api/v1');
    expect(migrated.providers.custom.apiKey).toBe('sk-or-test-key');
    expect(migrated.providers.custom.model).toBe('openai/gpt-4.1-mini');

    expect(PROVIDER_ORDER).toEqual(['pollinations', 'ollama', 'gemini', 'custom']);
    expect(Object.keys(DEFAULT_SETTINGS.providers).sort()).toEqual(['custom', 'gemini', 'ollama', 'pollinations']);

    const migratedGroq = deepMergeSettings({
      primaryProvider: 'groq',
      providers: {
        ...structuredClone(DEFAULT_SETTINGS.providers),
        groq: { apiKey: 'gsk-legacy-key', model: 'llama-3.1-8b-instant' },
      },
    });
    expect(migratedGroq.primaryProvider).toBe('custom');
    expect(migratedGroq.providers.custom.baseUrl).toBe('https://api.groq.com/openai/v1');
    expect(migratedGroq.providers.custom.apiKey).toBe('gsk-legacy-key');
    expect(migratedGroq.providers.custom.model).toBe('openai/gpt-oss-120b');

    // Active custom settings stay untouched by migration
    const activeCustom = deepMergeSettings({
      primaryProvider: 'custom',
      providers: {
        ...structuredClone(DEFAULT_SETTINGS.providers),
        custom: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-ds-key', model: 'deepseek-chat', label: 'DeepSeek' },
      },
    });
    expect(activeCustom.primaryProvider).toBe('custom');
    expect(activeCustom.providers.custom.baseUrl).toBe('https://api.deepseek.com/v1');
    expect(activeCustom.providers.custom.apiKey).toBe('sk-ds-key');
  });
});
