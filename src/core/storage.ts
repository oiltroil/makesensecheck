import type {
  FallbackProviderId,
  MscSettings,
  ProviderId,
} from '../types';
import { DEFAULT_SETTINGS, MSC_STORAGE_KEYS, PROVIDER_ORDER } from './constants';

const RETIRED_GEMINI_MODELS = new Set(['gemini-2.5-flash-lite', 'gemini-2.0-flash']);
const RETIRED_GROQ_MODELS = new Set(['llama-3.1-8b-instant']);
const VALID_PROVIDERS = new Set<string>(PROVIDER_ORDER);

type LegacyOpenAiProviderId = 'zai' | 'github' | 'openrouter' | 'groq';

interface LegacyProviderEntry {
  apiKey?: string;
  model?: string;
}

export type StoredSettingsInput = Omit<Partial<MscSettings>, 'primaryProvider' | 'fallbackProvider' | 'providers'> & {
  primaryProvider?: ProviderId | LegacyOpenAiProviderId | string;
  fallbackProvider?: FallbackProviderId | LegacyOpenAiProviderId | string;
  providers?: Partial<MscSettings['providers']> &
    Partial<Record<LegacyOpenAiProviderId, LegacyProviderEntry>>;
};

const LEGACY_OPENAI_MIGRATION: Record<
  LegacyOpenAiProviderId,
  { baseUrl: string; label: string; defaultModel: string }
> = {
  zai: { baseUrl: 'https://api.z.ai/api/paas/v4', label: 'Z.AI (GLM)', defaultModel: 'glm-4.5-flash' },
  github: { baseUrl: 'https://models.github.ai/inference', label: 'GitHub Models', defaultModel: 'openai/gpt-4.1-mini' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', label: 'OpenRouter', defaultModel: 'qwen/qwen3-14b:free' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', label: 'Groq', defaultModel: 'openai/gpt-oss-120b' },
};

function isLegacyOpenAiProvider(id: unknown): id is LegacyOpenAiProviderId {
  return id === 'zai' || id === 'github' || id === 'openrouter' || id === 'groq';
}

function normalizePrimaryProvider(raw: unknown): ProviderId {
  if (typeof raw === 'string' && VALID_PROVIDERS.has(raw)) {
    return raw as ProviderId;
  }
  return DEFAULT_SETTINGS.primaryProvider;
}

function normalizeFallbackProvider(raw: unknown): FallbackProviderId {
  if (raw === 'none') return 'none';
  if (typeof raw === 'string' && VALID_PROVIDERS.has(raw)) {
    return raw as FallbackProviderId;
  }
  return 'none';
}

export function deepMergeSettings(raw: StoredSettingsInput | undefined): MscSettings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  const rawPrimary = raw.primaryProvider;
  const rawFallback = raw.fallbackProvider;
  let primaryProvider = normalizePrimaryProvider(rawPrimary);
  let fallbackProvider = normalizeFallbackProvider(rawFallback);
  const geminiCfg = { ...DEFAULT_SETTINGS.providers.gemini, ...(raw.providers?.gemini ?? {}) };
  if (RETIRED_GEMINI_MODELS.has(geminiCfg.model)) {
    geminiCfg.model = 'gemini-3.5-flash-lite';
  }

  const providers: MscSettings['providers'] = {
    pollinations: {
      ...DEFAULT_SETTINGS.providers.pollinations,
      ...(raw.providers?.pollinations ?? {}),
    },
    gemini: geminiCfg,
    ollama: { ...DEFAULT_SETTINGS.providers.ollama, ...(raw.providers?.ollama ?? {}) },
    custom: { ...DEFAULT_SETTINGS.providers.custom, ...(raw.providers?.custom ?? {}) },
  };

  // Seamless migration for users who previously selected one of the retired OpenAI-compat tabs
  if (isLegacyOpenAiProvider(rawPrimary)) {
    const legacyCfg = raw.providers?.[rawPrimary];
    const preset = LEGACY_OPENAI_MIGRATION[rawPrimary];
    let migratedModel = legacyCfg?.model?.trim() || preset.defaultModel;
    if (rawPrimary === 'groq' && RETIRED_GROQ_MODELS.has(migratedModel)) {
      migratedModel = preset.defaultModel;
    }
    if (!providers.custom.apiKey.trim() || providers.custom.baseUrl === preset.baseUrl) {
      providers.custom = {
        baseUrl: preset.baseUrl,
        apiKey: legacyCfg?.apiKey ?? '',
        model: migratedModel,
        label: preset.label,
      };
    }
    primaryProvider = 'custom';
  }
  if (isLegacyOpenAiProvider(rawFallback)) {
    fallbackProvider = 'none';
  }

  // Preserve existing users who had already enabled cloud consent or local Ollama before v2.3.0
  const resolvedOfflineOnly =
    typeof raw.offlineOnly === 'boolean'
      ? raw.offlineOnly
      : !(raw.cloudConsentGranted === true || raw.primaryProvider === 'ollama');

  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    offlineOnly: resolvedOfflineOnly,
    primaryProvider,
    fallbackProvider,
    siteTones: {
      ...(raw.siteTones ?? {}),
    },
    preSendGuardDomains: Array.isArray(raw.preSendGuardDomains)
      ? raw.preSendGuardDomains.filter((d): d is string => typeof d === 'string')
      : [],
    categories: {
      ...DEFAULT_SETTINGS.categories,
      ...(raw.categories ?? {}),
    },
    providers,
  };
}

export async function getSettings(): Promise<MscSettings> {
  const data = await chrome.storage.local.get(MSC_STORAGE_KEYS.SETTINGS);
  return deepMergeSettings(data[MSC_STORAGE_KEYS.SETTINGS] as StoredSettingsInput | undefined);
}

export async function saveSettings(settings: MscSettings): Promise<void> {
  await chrome.storage.local.set({ [MSC_STORAGE_KEYS.SETTINGS]: settings });
}

export async function updateSettings(patch: Partial<MscSettings>): Promise<MscSettings> {
  const current = await getSettings();
  const merged = deepMergeSettings({
    ...current,
    ...patch,
    categories: {
      ...current.categories,
      ...(patch.categories ?? {}),
    },
    providers: patch.providers
      ? {
          pollinations: {
            ...current.providers.pollinations,
            ...(patch.providers.pollinations ?? {}),
          },
          gemini: { ...current.providers.gemini, ...(patch.providers.gemini ?? {}) },
          ollama: { ...current.providers.ollama, ...(patch.providers.ollama ?? {}) },
          custom: { ...current.providers.custom, ...(patch.providers.custom ?? {}) },
        }
      : current.providers,
  });
  await saveSettings(merged);
  return merged;
}

export async function getCustomDictionary(): Promise<string[]> {
  const data = await chrome.storage.local.get(MSC_STORAGE_KEYS.CUSTOM_DICTIONARY);
  const raw = data[MSC_STORAGE_KEYS.CUSTOM_DICTIONARY];
  return Array.isArray(raw) ? raw.filter((w): w is string => typeof w === 'string') : [];
}

export async function addWordToCustomDictionary(word: string): Promise<string[]> {
  const normalized = word.trim().toLowerCase();
  if (!normalized) return getCustomDictionary();
  const list = await getCustomDictionary();
  if (!list.includes(normalized)) {
    const next = [...list, normalized].sort((a, b) => a.localeCompare(b, 'ru'));
    await chrome.storage.local.set({ [MSC_STORAGE_KEYS.CUSTOM_DICTIONARY]: next });
    return next;
  }
  return list;
}

export async function removeWordFromCustomDictionary(word: string): Promise<string[]> {
  const normalized = word.trim().toLowerCase();
  const list = await getCustomDictionary();
  const next = list.filter((w) => w !== normalized);
  await chrome.storage.local.set({ [MSC_STORAGE_KEYS.CUSTOM_DICTIONARY]: next });
  return next;
}

export async function getDisabledDomains(): Promise<string[]> {
  const data = await chrome.storage.local.get(MSC_STORAGE_KEYS.DISABLED_DOMAINS);
  const raw = data[MSC_STORAGE_KEYS.DISABLED_DOMAINS];
  return Array.isArray(raw) ? raw.filter((d): d is string => typeof d === 'string') : [];
}

export async function setDomainDisabled(domain: string, disabled: boolean): Promise<string[]> {
  const normalized = domain.trim().toLowerCase().replace(/^www\./, '');
  if (!normalized) return getDisabledDomains();
  const current = await getDisabledDomains();
  let next: string[];
  if (disabled) {
    next = current.includes(normalized)
      ? current
      : [...current, normalized].sort((a, b) => a.localeCompare(b));
  } else {
    next = current.filter((d) => d !== normalized);
  }
  await chrome.storage.local.set({ [MSC_STORAGE_KEYS.DISABLED_DOMAINS]: next });
  return next;
}

export function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^www\./, '');
}

export async function setSiteTone(
  hostname: string,
  tone: MscSettings['tone'] | 'default'
): Promise<MscSettings> {
  const host = normalizeHostname(hostname);
  const current = await getSettings();
  const nextSiteTones = { ...current.siteTones };
  if (tone === 'default' || !host) {
    delete nextSiteTones[host];
  } else {
    nextSiteTones[host] = tone;
  }
  const next: MscSettings = { ...current, siteTones: nextSiteTones };
  await saveSettings(next);
  return next;
}

export function resolveEffectiveTone(
  settings: MscSettings,
  hostname: string
): MscSettings['tone'] {
  const host = normalizeHostname(hostname);
  if (host && settings.siteTones[host]) {
    return settings.siteTones[host];
  }
  return settings.tone;
}

export function isDomainInList(hostname: string, disabledDomains: string[]): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return false;
  return disabledDomains.some((d) => host === d || host.endsWith(`.${d}`));
}

export function subscribeStorageChanges(callbacks: {
  onSettingsChange?: (settings: MscSettings) => void;
  onDictionaryChange?: (words: string[]) => void;
  onDisabledDomainsChange?: (domains: string[]) => void;
}): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ) => {
    if (areaName !== 'local') return;
    if (changes[MSC_STORAGE_KEYS.SETTINGS] && callbacks.onSettingsChange) {
      callbacks.onSettingsChange(
        deepMergeSettings(changes[MSC_STORAGE_KEYS.SETTINGS].newValue as Partial<MscSettings>)
      );
    }
    if (changes[MSC_STORAGE_KEYS.CUSTOM_DICTIONARY] && callbacks.onDictionaryChange) {
      const val = changes[MSC_STORAGE_KEYS.CUSTOM_DICTIONARY].newValue;
      callbacks.onDictionaryChange(Array.isArray(val) ? val : []);
    }
    if (changes[MSC_STORAGE_KEYS.DISABLED_DOMAINS] && callbacks.onDisabledDomainsChange) {
      const val = changes[MSC_STORAGE_KEYS.DISABLED_DOMAINS].newValue;
      callbacks.onDisabledDomainsChange(Array.isArray(val) ? val : []);
    }
  };

  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
