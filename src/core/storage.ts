import type {
  CheckHistoryEntry,
  FallbackProviderId,
  IssueCategory,
  MscSettings,
  ProviderId,
  WeeklyStats,
} from '../types';
import { DEFAULT_SETTINGS, MSC_STORAGE_KEYS, PROVIDER_ORDER } from './constants';

const RETIRED_GEMINI_MODELS = new Set(['gemini-2.5-flash-lite', 'gemini-2.0-flash']);
const RETIRED_GROQ_MODELS = new Set(['llama-3.1-8b-instant']);
const VALID_PROVIDERS = new Set<string>(PROVIDER_ORDER);

const LEGACY_OPENAI_MIGRATION: Record<
  'zai' | 'github' | 'openrouter' | 'groq',
  { baseUrl: string; label: string }
> = {
  zai: { baseUrl: 'https://api.z.ai/api/paas/v4', label: 'Z.AI (GLM)' },
  github: { baseUrl: 'https://models.github.ai/inference', label: 'GitHub Models' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', label: 'OpenRouter' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', label: 'Groq' },
};

export function isLegacyOpenAiProvider(
  id: ProviderId
): id is 'zai' | 'github' | 'openrouter' | 'groq' {
  return id === 'zai' || id === 'github' || id === 'openrouter' || id === 'groq';
}

function normalizePrimaryProvider(raw: unknown): ProviderId {
  if (typeof raw === 'string' && VALID_PROVIDERS.has(raw)) {
    return raw as ProviderId;
  }
  return DEFAULT_SETTINGS.primaryProvider;
}

function normalizeFallbackProvider(raw: unknown, primary: ProviderId): FallbackProviderId {
  if (raw === 'none') return 'none';
  if (typeof raw === 'string' && VALID_PROVIDERS.has(raw)) {
    return raw as FallbackProviderId;
  }
  return primary === 'zai' ? 'pollinations' : DEFAULT_SETTINGS.fallbackProvider;
}

export function deepMergeSettings(raw: Partial<MscSettings> | undefined): MscSettings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  let primaryProvider = normalizePrimaryProvider(raw.primaryProvider);
  let fallbackProvider = normalizeFallbackProvider(raw.fallbackProvider, primaryProvider);
  const geminiCfg = { ...DEFAULT_SETTINGS.providers.gemini, ...(raw.providers?.gemini ?? {}) };
  if (RETIRED_GEMINI_MODELS.has(geminiCfg.model)) {
    geminiCfg.model = 'gemini-3.5-flash-lite';
  }
  const groqCfg = { ...DEFAULT_SETTINGS.providers.groq, ...(raw.providers?.groq ?? {}) };
  if (RETIRED_GROQ_MODELS.has(groqCfg.model)) {
    groqCfg.model = 'openai/gpt-oss-120b';
  }

  const providers: MscSettings['providers'] = {
    pollinations: {
      ...DEFAULT_SETTINGS.providers.pollinations,
      ...(raw.providers?.pollinations ?? {}),
    },
    zai: { ...DEFAULT_SETTINGS.providers.zai, ...(raw.providers?.zai ?? {}) },
    github: { ...DEFAULT_SETTINGS.providers.github, ...(raw.providers?.github ?? {}) },
    gemini: geminiCfg,
    ollama: { ...DEFAULT_SETTINGS.providers.ollama, ...(raw.providers?.ollama ?? {}) },
    openrouter: { ...DEFAULT_SETTINGS.providers.openrouter, ...(raw.providers?.openrouter ?? {}) },
    groq: groqCfg,
    custom: { ...DEFAULT_SETTINGS.providers.custom, ...(raw.providers?.custom ?? {}) },
  };

  // Seamless migration for users who previously selected one of the legacy OpenAI-compat tabs
  if (isLegacyOpenAiProvider(primaryProvider)) {
    const legacyCfg = providers[primaryProvider];
    const preset = LEGACY_OPENAI_MIGRATION[primaryProvider];
    if (!providers.custom.apiKey.trim() || providers.custom.baseUrl === preset.baseUrl) {
      providers.custom = {
        baseUrl: preset.baseUrl,
        apiKey: legacyCfg.apiKey,
        model: legacyCfg.model,
        label: preset.label,
      };
    }
    primaryProvider = 'custom';
  }
  if (fallbackProvider !== 'none' && isLegacyOpenAiProvider(fallbackProvider)) {
    fallbackProvider = 'none';
  }

  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    primaryProvider,
    fallbackProvider,
    siteTones: {
      ...(raw.siteTones ?? {}),
    },
    categories: {
      ...DEFAULT_SETTINGS.categories,
      ...(raw.categories ?? {}),
    },
    providers,
  };
}

export async function getSettings(): Promise<MscSettings> {
  const data = await chrome.storage.local.get(MSC_STORAGE_KEYS.SETTINGS);
  return deepMergeSettings(data[MSC_STORAGE_KEYS.SETTINGS] as Partial<MscSettings> | undefined);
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
          zai: { ...current.providers.zai, ...(patch.providers.zai ?? {}) },
          github: { ...current.providers.github, ...(patch.providers.github ?? {}) },
          gemini: { ...current.providers.gemini, ...(patch.providers.gemini ?? {}) },
          ollama: { ...current.providers.ollama, ...(patch.providers.ollama ?? {}) },
          openrouter: { ...current.providers.openrouter, ...(patch.providers.openrouter ?? {}) },
          groq: { ...current.providers.groq, ...(patch.providers.groq ?? {}) },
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

export function getCurrentIsoWeekKey(now: Date = new Date()): string {
  const utc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function createEmptyWeeklyStats(weekKey = getCurrentIsoWeekKey()): WeeklyStats {
  return {
    weekKey,
    fixesApplied: 0,
    cleanChecks: 0,
    charsChecked: 0,
    byCategory: {
      spelling: 0,
      punctuation: 0,
      logic: 0,
      style: 0,
    },
  };
}

function normalizeWeeklyStats(raw: unknown, currentWeek = getCurrentIsoWeekKey()): WeeklyStats {
  if (!raw || typeof raw !== 'object') {
    return createEmptyWeeklyStats(currentWeek);
  }
  const obj = raw as Partial<WeeklyStats>;
  if (obj.weekKey !== currentWeek) {
    return createEmptyWeeklyStats(currentWeek);
  }
  return {
    weekKey: currentWeek,
    fixesApplied: typeof obj.fixesApplied === 'number' && obj.fixesApplied >= 0 ? obj.fixesApplied : 0,
    cleanChecks: typeof obj.cleanChecks === 'number' && obj.cleanChecks >= 0 ? obj.cleanChecks : 0,
    charsChecked: typeof obj.charsChecked === 'number' && obj.charsChecked >= 0 ? obj.charsChecked : 0,
    byCategory: {
      spelling: typeof obj.byCategory?.spelling === 'number' ? obj.byCategory.spelling : 0,
      punctuation: typeof obj.byCategory?.punctuation === 'number' ? obj.byCategory.punctuation : 0,
      logic: typeof obj.byCategory?.logic === 'number' ? obj.byCategory.logic : 0,
      style: typeof obj.byCategory?.style === 'number' ? obj.byCategory.style : 0,
    },
  };
}

export async function getWeeklyStats(): Promise<WeeklyStats> {
  const data = await chrome.storage.local.get(MSC_STORAGE_KEYS.WEEKLY_STATS);
  return normalizeWeeklyStats(data[MSC_STORAGE_KEYS.WEEKLY_STATS]);
}

export async function recordWeeklyFixes(
  categories: IssueCategory[],
  becameClean = false,
  charsCheckedDelta = 0
): Promise<WeeklyStats> {
  const current = await getWeeklyStats();
  const next: WeeklyStats = {
    weekKey: current.weekKey,
    fixesApplied: current.fixesApplied + categories.length,
    cleanChecks: current.cleanChecks + (becameClean ? 1 : 0),
    charsChecked: (current.charsChecked ?? 0) + Math.max(0, charsCheckedDelta),
    byCategory: { ...current.byCategory },
  };
  for (const cat of categories) {
    next.byCategory[cat] = (next.byCategory[cat] ?? 0) + 1;
  }
  await chrome.storage.local.set({ [MSC_STORAGE_KEYS.WEEKLY_STATS]: next });
  return next;
}

const MAX_HISTORY_ITEMS = 25;

export async function getCheckHistory(): Promise<CheckHistoryEntry[]> {
  const data = await chrome.storage.local.get(MSC_STORAGE_KEYS.CHECK_HISTORY);
  const raw = data[MSC_STORAGE_KEYS.CHECK_HISTORY];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is CheckHistoryEntry =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as CheckHistoryEntry).id === 'string' &&
      typeof (item as CheckHistoryEntry).originalText === 'string'
  );
}

export async function appendCheckHistory(
  entry: Omit<CheckHistoryEntry, 'id' | 'createdAt'>
): Promise<CheckHistoryEntry[]> {
  const trimmed = entry.originalText.trim();
  if (trimmed.length < 3) return getCheckHistory();
  const list = await getCheckHistory();
  // Deduplicate immediate identical consecutive entry
  const filtered = list.filter((it) => it.originalText.trim() !== trimmed);
  const nextItem: CheckHistoryEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    originalText: trimmed.slice(0, 6000),
    fixedText: entry.fixedText?.slice(0, 6000),
    issuesCount: entry.issuesCount,
    mode: entry.mode,
  };
  const next = [nextItem, ...filtered].slice(0, MAX_HISTORY_ITEMS);
  await chrome.storage.local.set({ [MSC_STORAGE_KEYS.CHECK_HISTORY]: next });
  return next;
}

export async function removeCheckHistoryItem(id: string): Promise<CheckHistoryEntry[]> {
  const list = await getCheckHistory();
  const next = list.filter((item) => item.id !== id);
  await chrome.storage.local.set({ [MSC_STORAGE_KEYS.CHECK_HISTORY]: next });
  return next;
}

export async function clearCheckHistory(): Promise<void> {
  await chrome.storage.local.set({ [MSC_STORAGE_KEYS.CHECK_HISTORY]: [] });
}

export function subscribeStorageChanges(callbacks: {
  onSettingsChange?: (settings: MscSettings) => void;
  onDictionaryChange?: (words: string[]) => void;
  onDisabledDomainsChange?: (domains: string[]) => void;
  onWeeklyStatsChange?: (stats: WeeklyStats) => void;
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
    if (changes[MSC_STORAGE_KEYS.WEEKLY_STATS] && callbacks.onWeeklyStatsChange) {
      callbacks.onWeeklyStatsChange(
        normalizeWeeklyStats(changes[MSC_STORAGE_KEYS.WEEKLY_STATS].newValue)
      );
    }
  };

  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
