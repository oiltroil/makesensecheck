import React, { useEffect, useState } from 'react';
import {
  Cpu,
  Sliders,
  BookOpen,
  Globe,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  RefreshCw,
  Trash2,
  Plus,
  ExternalLink,
  Sun,
  Moon,
  Monitor,
  Shield,
  Sparkles,
  Wifi,
  Download,
  Upload,
} from 'lucide-react';
import type {
  FallbackProviderId,
  IssueCategory,
  MscSettings,
  OllamaModelsResult,
  ProviderId,
  ProviderTestResult,
  TautologyMode,
  TextTone,
  ThemeMode,
  UpdateCheckResult,
} from '../types';
import type { MscMessage } from '../types/messages';
import {
  CATEGORY_META,
  DEFAULT_SETTINGS,
  MSC_STORAGE_KEYS,
  PROVIDER_META,
  PROVIDER_ORDER,
  TONE_LABELS,
} from '../core/constants';
import {
  addWordToCustomDictionary,
  getCustomDictionary,
  getDisabledDomains,
  getSettings,
  removeWordFromCustomDictionary,
  saveSettings,
  setDomainDisabled,
} from '../core/storage';
import { BrandLogo } from '../shared/BrandLogo';
import { useDocumentThemeSync } from '../shared/theme';

type TabId = 'providers' | 'checking' | 'dictionary' | 'domains';

function sendMsg<T>(msg: MscMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response as T);
    });
  });
}

const ALL_PROVIDERS: ProviderId[] = PROVIDER_ORDER;

export const OptionsApp: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('providers');
  const [selectedProviderTab, setSelectedProviderTab] = useState<ProviderId>('pollinations');
  const [settings, setSettings] = useState<MscSettings>(DEFAULT_SETTINGS);
  const [dictionary, setDictionary] = useState<string[]>([]);
  const [disabledDomains, setDisabledDomains] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [showKey, setShowKey] = useState<Record<string, boolean>>({});
  const [savedBanner, setSavedBanner] = useState(false);

  const [testingProvider, setTestingProvider] = useState<ProviderId | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<ProviderId, ProviderTestResult>>>({});

  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [loadingOllamaModels, setLoadingOllamaModels] = useState(false);
  const [ollamaModelsErr, setOllamaModelsErr] = useState<string | null>(null);

  const [geminiModels, setGeminiModels] = useState<string[]>([]);
  const [loadingGeminiModels, setLoadingGeminiModels] = useState(false);
  const [geminiModelsErr, setGeminiModelsErr] = useState<string | null>(null);

  const [groqModels, setGroqModels] = useState<string[]>([]);
  const [loadingGroqModels, setLoadingGroqModels] = useState(false);
  const [groqModelsErr, setGroqModelsErr] = useState<string | null>(null);

  const [openrouterModels, setOpenrouterModels] = useState<string[]>([]);
  const [loadingOpenrouterModels, setLoadingOpenrouterModels] = useState(false);
  const [openrouterModelsErr, setOpenrouterModelsErr] = useState<string | null>(null);

  const [githubModels, setGithubModels] = useState<string[]>([]);
  const [loadingGithubModels, setLoadingGithubModels] = useState(false);
  const [githubModelsErr, setGithubModelsErr] = useState<string | null>(null);

  const [pollinationsModels, setPollinationsModels] = useState<string[]>([]);
  const [loadingPollinationsModels, setLoadingPollinationsModels] = useState(false);
  const [pollinationsModelsErr, setPollinationsModelsErr] = useState<string | null>(null);

  const [zaiModels, setZaiModels] = useState<string[]>([]);
  const [loadingZaiModels, setLoadingZaiModels] = useState(false);
  const [zaiModelsErr, setZaiModelsErr] = useState<string | null>(null);

  const [customModels, setCustomModels] = useState<string[]>([]);
  const [loadingCustomModels, setLoadingCustomModels] = useState(false);
  const [customModelsErr, setCustomModelsErr] = useState<string | null>(null);

  const [newWord, setNewWord] = useState('');
  const [newStopWord, setNewStopWord] = useState('');
  const [newStopReplacement, setNewStopReplacement] = useState('');
  const [newDomain, setNewDomain] = useState('');
  const [cacheCleared, setCacheCleared] = useState(false);
  const [importStatus, setImportStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [showWelcome, setShowWelcome] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);

  const currentVersion = (() => {
    try {
      return chrome.runtime.getManifest().version || '1.2.0';
    } catch {
      return '1.2.0';
    }
  })();

  useDocumentThemeSync(settings.theme);

  useEffect(() => {
    const isWelcomeUrl = new URLSearchParams(window.location.search).get('welcome') === '1';
    Promise.all([
      getSettings(),
      getCustomDictionary(),
      getDisabledDomains(),
      chrome.storage.local.get(MSC_STORAGE_KEYS.ONBOARDING_DONE),
    ]).then(([s, dict, doms, onboardingData]) => {
      setSettings(s);
      setSelectedProviderTab(s.primaryProvider);
      setDictionary(dict);
      setDisabledDomains(doms);
      const hasAnyKey = Boolean(
        s.providers.pollinations.apiKey.trim() ||
          s.providers.zai.apiKey.trim() ||
          s.providers.github.apiKey.trim() ||
          s.providers.gemini.apiKey.trim() ||
          s.providers.groq.apiKey.trim() ||
          s.providers.openrouter.apiKey.trim()
      );
      const onboardingDone = Boolean(onboardingData[MSC_STORAGE_KEYS.ONBOARDING_DONE]);
      setShowWelcome(isWelcomeUrl || (!onboardingDone && !hasAnyKey));
      setLoaded(true);
    });

    sendMsg<UpdateCheckResult>({ type: 'msc:check-update', force: false })
      .then((info) => {
        if (info && typeof info.hasUpdate === 'boolean') {
          setUpdateInfo(info);
        }
      })
      .catch(() => {});
  }, []);

  const completeOnboarding = async (modeOverride?: 'manual') => {
    setShowWelcome(false);
    await chrome.storage.local.set({ [MSC_STORAGE_KEYS.ONBOARDING_DONE]: true }).catch(() => {});
    if (modeOverride) {
      await persist({ ...settings, mode: modeOverride });
    }
    if (window.location.search.includes('welcome=1')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleManualUpdateCheck = async () => {
    setCheckingUpdate(true);
    setUpdateNotice(null);
    try {
      const info = await sendMsg<UpdateCheckResult>({ type: 'msc:check-update', force: true });
      setUpdateInfo(info);
      if (info.error) {
        setUpdateNotice('Не удалось связаться с сервером обновлений.');
      } else if (info.hasUpdate) {
        setUpdateNotice(`Доступна новая версия v${info.latestVersion}.`);
      } else {
        setUpdateNotice(`Установлена актуальная версия v${info.currentVersion}.`);
      }
    } catch {
      setUpdateNotice('Не удалось проверить обновления.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const persist = async (next: MscSettings) => {
    setSettings(next);
    await saveSettings(next);
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 1800);
  };

  const updateProviderField = <P extends ProviderId>(
    provider: P,
    field: keyof MscSettings['providers'][P],
    value: string
  ) => {
    const next: MscSettings = {
      ...settings,
      providers: {
        ...settings.providers,
        [provider]: {
          ...settings.providers[provider],
          [field]: value,
        },
      },
    };
    persist(next);
  };

  const handleTestConnection = async (provider: ProviderId) => {
    setTestingProvider(provider);

    // If testing custom endpoint on an arbitrary origin, request optional host permission first
    if (provider === 'custom' && settings.providers.custom.baseUrl) {
      try {
        const parsed = new URL(settings.providers.custom.baseUrl);
        const originPattern = `${parsed.origin}/*`;
        await chrome.permissions
          .request({ origins: [originPattern] })
          .catch(() => false);
      } catch {
        // Invalid URL will be reported by provider test
      }
    }

    try {
      const result = await sendMsg<ProviderTestResult>({
        type: 'msc:test-provider',
        provider,
      });
      setTestResults((prev) => ({ ...prev, [provider]: result }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [provider]: {
          ok: false,
          provider,
          latencyMs: 0,
          message: err instanceof Error ? err.message : 'Ошибка проверки подключения.',
        },
      }));
    } finally {
      setTestingProvider(null);
    }
  };

  const handleFetchOllamaModels = async () => {
    setLoadingOllamaModels(true);
    setOllamaModelsErr(null);
    try {
      const res = await sendMsg<OllamaModelsResult>({
        type: 'msc:ollama-models',
        baseUrl: settings.providers.ollama.baseUrl,
      });
      if (res.ok) {
        setOllamaModels(res.models);
        if (res.models.length === 0) {
          setOllamaModelsErr(
            'Ollama отвечает, но локальных моделей пока нет. Выполните: ollama pull qwen2.5:7b'
          );
        }
      } else {
        setOllamaModelsErr(res.error ?? 'Не удалось получить список моделей.');
      }
    } catch (err) {
      setOllamaModelsErr(err instanceof Error ? err.message : 'Ошибка запроса к Ollama.');
    } finally {
      setLoadingOllamaModels(false);
    }
  };

  const handleFetchGeminiModels = async () => {
    setLoadingGeminiModels(true);
    setGeminiModelsErr(null);
    try {
      const res = await sendMsg<OllamaModelsResult>({
        type: 'msc:gemini-models',
        apiKey: settings.providers.gemini.apiKey,
      });
      if (res.ok && res.models.length > 0) {
        setGeminiModels(res.models);
        if (!res.models.includes(settings.providers.gemini.model)) {
          const preferred =
            res.models.find((m) => m.includes('3.5-flash-lite')) ??
            res.models.find((m) => m.includes('flash-lite')) ??
            res.models.find((m) => m.includes('flash')) ??
            res.models[0];
          if (preferred) {
            updateProviderField('gemini', 'model', preferred);
          }
        }
      } else {
        setGeminiModelsErr(res.error ?? 'Не удалось загрузить список моделей Gemini.');
      }
    } catch (err) {
      setGeminiModelsErr(err instanceof Error ? err.message : 'Ошибка запроса к Gemini API.');
    } finally {
      setLoadingGeminiModels(false);
    }
  };

  const handleFetchGroqModels = async () => {
    setLoadingGroqModels(true);
    setGroqModelsErr(null);
    try {
      const res = await sendMsg<OllamaModelsResult>({
        type: 'msc:openai-models',
        provider: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: settings.providers.groq.apiKey,
      });
      if (res.ok && res.models.length > 0) {
        setGroqModels(res.models);
        if (!res.models.includes(settings.providers.groq.model)) {
          updateProviderField('groq', 'model', res.models[0]);
        }
      } else {
        setGroqModelsErr(res.error ?? 'Не удалось загрузить список моделей Groq.');
      }
    } catch (err) {
      setGroqModelsErr(err instanceof Error ? err.message : 'Ошибка запроса к Groq.');
    } finally {
      setLoadingGroqModels(false);
    }
  };

  const handleFetchOpenrouterModels = async () => {
    setLoadingOpenrouterModels(true);
    setOpenrouterModelsErr(null);
    try {
      const res = await sendMsg<OllamaModelsResult>({
        type: 'msc:openai-models',
        provider: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: settings.providers.openrouter.apiKey,
      });
      if (res.ok && res.models.length > 0) {
        setOpenrouterModels(res.models);
        if (!res.models.includes(settings.providers.openrouter.model)) {
          updateProviderField('openrouter', 'model', res.models[0]);
        }
      } else {
        setOpenrouterModelsErr(res.error ?? 'Не удалось загрузить бесплатные модели OpenRouter.');
      }
    } catch (err) {
      setOpenrouterModelsErr(err instanceof Error ? err.message : 'Ошибка запроса к OpenRouter.');
    } finally {
      setLoadingOpenrouterModels(false);
    }
  };

  const handleFetchGithubModels = async () => {
    setLoadingGithubModels(true);
    setGithubModelsErr(null);
    try {
      const res = await sendMsg<OllamaModelsResult>({
        type: 'msc:openai-models',
        provider: 'github',
        baseUrl: 'https://models.github.ai/inference',
        apiKey: settings.providers.github.apiKey,
      });
      if (res.ok && res.models.length > 0) {
        setGithubModels(res.models);
        if (!res.models.includes(settings.providers.github.model)) {
          updateProviderField('github', 'model', res.models[0]);
        }
      } else {
        setGithubModelsErr(res.error ?? 'Не удалось загрузить каталог GitHub Models.');
      }
    } catch (err) {
      setGithubModelsErr(err instanceof Error ? err.message : 'Ошибка запроса к GitHub Models.');
    } finally {
      setLoadingGithubModels(false);
    }
  };

  const handleFetchPollinationsModels = async () => {
    setLoadingPollinationsModels(true);
    setPollinationsModelsErr(null);
    try {
      const res = await sendMsg<OllamaModelsResult>({
        type: 'msc:openai-models',
        provider: 'pollinations',
        baseUrl: 'https://text.pollinations.ai',
        apiKey: settings.providers.pollinations.apiKey,
      });
      if (res.ok && res.models.length > 0) {
        setPollinationsModels(res.models);
        if (!res.models.includes(settings.providers.pollinations.model)) {
          updateProviderField('pollinations', 'model', res.models[0]);
        }
      } else {
        setPollinationsModelsErr(res.error ?? 'Не удалось загрузить список моделей Pollinations.');
      }
    } catch (err) {
      setPollinationsModelsErr(
        err instanceof Error ? err.message : 'Ошибка запроса к Pollinations.'
      );
    } finally {
      setLoadingPollinationsModels(false);
    }
  };

  const handleFetchZaiModels = async () => {
    setLoadingZaiModels(true);
    setZaiModelsErr(null);
    try {
      const res = await sendMsg<OllamaModelsResult>({
        type: 'msc:openai-models',
        provider: 'zai',
        baseUrl: 'https://api.z.ai/api/paas/v4',
        apiKey: settings.providers.zai.apiKey,
      });
      if (res.ok && res.models.length > 0) {
        setZaiModels(res.models);
        if (!res.models.includes(settings.providers.zai.model)) {
          updateProviderField('zai', 'model', res.models[0]);
        }
      } else {
        setZaiModelsErr(res.error ?? 'Не удалось загрузить список моделей Z.ai.');
      }
    } catch (err) {
      setZaiModelsErr(err instanceof Error ? err.message : 'Ошибка запроса к Z.ai.');
    } finally {
      setLoadingZaiModels(false);
    }
  };

  const handleFetchCustomModels = async () => {
    const baseUrl = settings.providers.custom.baseUrl.trim();
    if (!baseUrl) {
      setCustomModelsErr('Сначала укажите Base URL.');
      return;
    }
    setLoadingCustomModels(true);
    setCustomModelsErr(null);
    try {
      try {
        const parsed = new URL(baseUrl);
        await chrome.permissions
          .request({ origins: [`${parsed.origin}/*`] })
          .catch(() => false);
      } catch {
        // Invalid URL will be handled by fetch
      }
      const res = await sendMsg<OllamaModelsResult>({
        type: 'msc:openai-models',
        provider: 'custom',
        baseUrl,
        apiKey: settings.providers.custom.apiKey,
      });
      if (res.ok && res.models.length > 0) {
        setCustomModels(res.models);
        if (!res.models.includes(settings.providers.custom.model)) {
          updateProviderField('custom', 'model', res.models[0]);
        }
      } else {
        setCustomModelsErr(res.error ?? 'Не удалось загрузить список моделей с указанного сервера.');
      }
    } catch (err) {
      setCustomModelsErr(
        err instanceof Error ? err.message : 'Ошибка запроса списка моделей.'
      );
    } finally {
      setLoadingCustomModels(false);
    }
  };

  const handleAddWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.trim()) return;
    const next = await addWordToCustomDictionary(newWord);
    setDictionary(next);
    setNewWord('');
  };

  const handleRemoveWord = async (word: string) => {
    const next = await removeWordFromCustomDictionary(word);
    setDictionary(next);
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    const cleaned = newDomain
      .trim()
      .replace(/^https?:\/\//i, '')
      .split('/')[0];
    const next = await setDomainDisabled(cleaned, true);
    setDisabledDomains(next);
    setNewDomain('');
  };

  const handleRemoveDomain = async (domain: string) => {
    const next = await setDomainDisabled(domain, false);
    setDisabledDomains(next);
  };

  const handleClearCache = async () => {
    await sendMsg({ type: 'msc:clear-cache' });
    setCacheCleared(true);
    window.setTimeout(() => setCacheCleared(false), 2000);
  };

  const handleExportProfile = () => {
    const payload = {
      app: 'MakeSenseCheck',
      version: 2,
      exportedAt: new Date().toISOString(),
      customDictionary: dictionary,
      disabledDomains,
      siteTones: settings.siteTones,
      customStyleGuide: settings.customStyleGuide ?? '',
      teamStopWords: settings.teamStopWords ?? [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `makesensecheck-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setImportStatus({
      ok: true,
      text: `Экспортировано: ${dictionary.length} слов, ${disabledDomains.length} сайтов, ${Object.keys(settings.siteTones).length} тонов (API-ключи не включаются).`,
    });
  };

  const handleImportProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as {
        customDictionary?: unknown;
        disabledDomains?: unknown;
        siteTones?: unknown;
        customStyleGuide?: unknown;
        teamStopWords?: unknown;
      };

      const importedWords = Array.isArray(parsed.customDictionary)
        ? parsed.customDictionary
            .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
            .map((w) => w.trim().toLowerCase())
        : [];
      const importedDomains = Array.isArray(parsed.disabledDomains)
        ? parsed.disabledDomains
            .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
            .map((d) => d.trim().toLowerCase().replace(/^www\./, ''))
        : [];

      const mergedDict = Array.from(new Set([...dictionary, ...importedWords])).sort((a, b) =>
        a.localeCompare(b, 'ru')
      );
      const mergedDomains = Array.from(new Set([...disabledDomains, ...importedDomains])).sort(
        (a, b) => a.localeCompare(b)
      );

      await chrome.storage.local.set({
        [MSC_STORAGE_KEYS.CUSTOM_DICTIONARY]: mergedDict,
        [MSC_STORAGE_KEYS.DISABLED_DOMAINS]: mergedDomains,
      });
      setDictionary(mergedDict);
      setDisabledDomains(mergedDomains);

      let nextSettings = settings;
      let settingsChanged = false;
      if (parsed.siteTones && typeof parsed.siteTones === 'object' && !Array.isArray(parsed.siteTones)) {
        const validTones = new Set(Object.keys(TONE_LABELS));
        const nextSiteTones = { ...nextSettings.siteTones };
        for (const [host, tone] of Object.entries(parsed.siteTones as Record<string, unknown>)) {
          if (typeof tone === 'string' && validTones.has(tone)) {
            nextSiteTones[host.toLowerCase().replace(/^www\./, '')] = tone as TextTone;
          }
        }
        nextSettings = { ...nextSettings, siteTones: nextSiteTones };
        settingsChanged = true;
      }
      if (typeof parsed.customStyleGuide === 'string') {
        nextSettings = { ...nextSettings, customStyleGuide: parsed.customStyleGuide.slice(0, 1200) };
        settingsChanged = true;
      }
      if (Array.isArray(parsed.teamStopWords)) {
        const importedStops = parsed.teamStopWords
          .filter(
            (item): item is { word: string; replacement?: string } =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as { word?: unknown }).word === 'string' &&
              (item as { word: string }).word.trim().length >= 2
          )
          .map((item) => ({
            word: item.word.trim().toLowerCase(),
            replacement: typeof item.replacement === 'string' ? item.replacement.trim() : '',
          }));
        const existingMap = new Map(
          (nextSettings.teamStopWords ?? []).map((x) => [x.word.toLowerCase(), x])
        );
        for (const st of importedStops) {
          existingMap.set(st.word, st);
        }
        nextSettings = { ...nextSettings, teamStopWords: Array.from(existingMap.values()) };
        settingsChanged = true;
      }
      if (settingsChanged) {
        await persist(nextSettings);
      }

      setImportStatus({
        ok: true,
        text: `Импорт выполнен! В словаре теперь ${mergedDict.length} слов и ${mergedDomains.length} отключённых сайтов.`,
      });
    } catch {
      setImportStatus({
        ok: false,
        text: 'Не удалось прочитать файл. Убедитесь, что это валидный JSON-экспорт MakeSenseCheck.',
      });
    }
  };

  if (!loaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
      </div>
    );
  }

  const currentTest = testResults[selectedProviderTab];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <BrandLogo size={36} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight">MakeSenseCheck</h1>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Личный режим
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Проверка орфографии, пунктуации, логики и стиля на русском языке
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {savedBanner && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Сохранено
              </span>
            )}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              {(
                [
                  { id: 'light', icon: Sun, title: 'Светлая тема' },
                  { id: 'auto', icon: Monitor, title: 'Системная тема' },
                  { id: 'dark', icon: Moon, title: 'Тёмная тема' },
                ] as Array<{ id: ThemeMode; icon: typeof Sun; title: string }>
              ).map(({ id, icon: Icon, title }) => (
                <button
                  key={id}
                  type="button"
                  title={title}
                  onClick={() => persist({ ...settings, theme: id })}
                  className={`rounded-lg p-1.5 transition-colors ${
                    settings.theme === id
                      ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-400'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="mx-auto grid max-w-5xl grid-cols-1 gap-6 px-6 py-6 md:grid-cols-[220px_1fr]">
        {/* Sidebar Navigation */}
        <nav className="space-y-1">
          {(
            [
              { id: 'providers', label: 'Провайдеры ИИ', icon: Cpu },
              { id: 'checking', label: 'Проверка и стиль', icon: Sliders },
              {
                id: 'dictionary',
                label: `Личный словарь (${dictionary.length})`,
                icon: BookOpen,
              },
              {
                id: 'domains',
                label: `Отключённые сайты (${disabledDomains.length})`,
                icon: Globe,
              },
            ] as Array<{ id: TabId; label: string; icon: typeof Cpu }>
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors ${
                activeTab === id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}

          <div className="mt-6 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
              <Shield className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              Два уровня проверки
            </div>
            <p className="leading-relaxed">
              Первый уровень (орфография) работает офлайн без сетевых запросов. Второй уровень
              кэширует проверенные предложения, чтобы экономить бесплатные лимиты API.
            </p>
          </div>

          <div className="mt-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Версия v{currentVersion}
              </span>
              {updateInfo?.hasUpdate && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  v{updateInfo.latestVersion}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={handleManualUpdateCheck}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-blue-400 hover:text-blue-600 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-blue-400"
            >
              <RefreshCw className={`h-3 w-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
              {checkingUpdate ? 'Проверяем...' : 'Проверить обновления'}
            </button>
            {updateNotice && (
              <p className="mt-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                {updateNotice}
              </p>
            )}
          </div>
        </nav>

        {/* Tab Panel */}
        <div className="space-y-5">
          {/* Update available banner */}
          {updateInfo?.hasUpdate && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <div className="flex items-center gap-2.5">
                <Download className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <div className="font-bold">
                    Вышла новая версия MakeSenseCheck v{updateInfo.latestVersion}
                    {updateInfo.sizeFormatted ? ` (${updateInfo.sizeFormatted})` : ''}
                  </div>
                  <div className="text-[11px] opacity-85">
                    Скачайте свежий ZIP, распакуйте с заменой в папку расширения и нажмите «Обновить»
                    на странице chrome://extensions.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={updateInfo.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  Скачать ZIP
                </a>
                <a
                  href={updateInfo.releaseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-300/80 bg-white/80 px-3 py-1.5 font-semibold text-emerald-800 hover:bg-white dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  Что нового
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </section>
          )}

          {/* First-run Welcome / Onboarding Card */}
          {showWelcome && (
            <section className="rounded-[10px] border border-blue-200 bg-blue-50/70 p-5 text-slate-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-slate-100">
              <div className="mb-2 flex items-center gap-3">
                <BrandLogo size={46} variant="mascot" mood="happy" className="shrink-0" />
                <div className="text-base font-bold">
                  Добро пожаловать в MakeSenseCheck
                </div>
              </div>
              <p className="mb-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                Офлайн-проверка (орфография, раскладка, базовая пунктуация) уже работает локально и не отправляет текст в сеть. Облачный ИИ включается только после вашего явного согласия, либо можно использовать локальную Ollama.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void persist({ ...settings, cloudConsentGranted: false, mode: 'manual' });
                    void completeOnboarding('manual');
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Работать только офлайн (рекомендуется)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void persist({
                      ...settings,
                      primaryProvider: 'pollinations',
                      cloudConsentGranted: true,
                    });
                    setActiveTab('providers');
                    setSelectedProviderTab('pollinations');
                    void completeOnboarding();
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-blue-300 bg-white px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:bg-slate-900 dark:text-blue-300"
                >
                  Разрешить Pollinations (без ключа и VPN)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('providers');
                    setSelectedProviderTab('ollama');
                    void completeOnboarding();
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Подключить локальную Ollama
                </button>
              </div>
            </section>
          )}

          {/* TAB 1: PROVIDERS */}
          {activeTab === 'providers' && (
            <>
              {/* Quick Russian Quality & VPN Model Guide */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">Какую модель выбрать</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Краткая градация по качеству русского языка для работы без VPN и с VPN.
                      Нажмите на строку, чтобы открыть настройки провайдера.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* Without VPN */}
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      Работают без VPN (РФ)
                    </div>
                    <div className="space-y-1.5">
                      {(
                        [
                          {
                            id: 'pollinations' as ProviderId,
                            title: 'Pollinations',
                            model: 'openai-fast',
                            rating: '5/5',
                            note: 'Работает сразу без ключа и регистрации (1 запрос / 45 сек)',
                          },
                          {
                            id: 'zai' as ProviderId,
                            title: 'Z.ai (GLM-Flash)',
                            model: 'glm-4.5-flash',
                            rating: '4/5',
                            note: 'Бесплатно без карты и телефона, удобен как резерв',
                          },
                          {
                            id: 'ollama' as ProviderId,
                            title: 'Ollama (локально)',
                            model: 'qwen2.5:7b',
                            rating: '4/5',
                            note: 'На вашем ПК, без интернета и лимитов',
                          },
                        ]
                      ).map((row) => (
                        <button
                          key={row.id}
                          type="button"
                          onClick={() => setSelectedProviderTab(row.id)}
                          className={`flex w-full items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors ${
                            selectedProviderTab === row.id
                              ? 'border-emerald-400 bg-white shadow-sm dark:border-emerald-600 dark:bg-slate-900'
                              : 'border-transparent bg-white/75 hover:border-emerald-300 dark:bg-slate-900/60 dark:hover:border-emerald-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                              {row.title}{' '}
                              <span className="font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                ({row.model})
                              </span>
                            </div>
                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                              {row.note}
                            </div>
                          </div>
                          <span className="shrink-0 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                            RU {row.rating}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* With VPN */}
                  <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                      <span className="h-2 w-2 rounded-full bg-amber-500" />
                      Бесплатные с VPN
                    </div>
                    <div className="space-y-1.5">
                      {(
                        [
                          {
                            id: 'gemini' as ProviderId,
                            title: 'Google Gemini',
                            model: 'gemini-3.5-flash-lite',
                            rating: '5/5',
                            note: 'Топ пунктуация по Розенталю, большие лимиты',
                          },
                          {
                            id: 'groq' as ProviderId,
                            title: 'Groq',
                            model: 'openai/gpt-oss-120b',
                            rating: '5/5',
                            note: 'Очень быстрый ответ; также qwen3-32b (4/5)',
                          },
                          {
                            id: 'github' as ProviderId,
                            title: 'GitHub Models',
                            model: 'openai/gpt-4.1-mini',
                            rating: '5/5',
                            note: 'Бесплатный GPT-4.1 mini по токену GitHub',
                          },
                          {
                            id: 'openrouter' as ProviderId,
                            title: 'OpenRouter (:free)',
                            model: 'qwen/qwen3-14b:free',
                            rating: '4/5',
                            note: 'Много бесплатных моделей :free',
                          },
                        ]
                      ).map((row) => (
                        <button
                          key={row.id}
                          type="button"
                          onClick={() => setSelectedProviderTab(row.id)}
                          className={`flex w-full items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors ${
                            selectedProviderTab === row.id
                              ? 'border-amber-400 bg-white shadow-sm dark:border-amber-600 dark:bg-slate-900'
                              : 'border-transparent bg-white/75 hover:border-amber-300 dark:bg-slate-900/60 dark:hover:border-amber-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                              {row.title}{' '}
                              <span className="font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                ({row.model})
                              </span>
                            </div>
                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                              {row.note}
                            </div>
                          </div>
                          <span className="shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                            RU {row.rating}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Primary & Fallback Routing */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-1 text-base font-bold">Маршрутизация и автоматический резерв</h2>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Если основной провайдер вернёт ошибку лимита (429) или окажется недоступен,
                  MakeSenseCheck автоматически повторит запрос через резервный провайдер.
                </p>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Основной провайдер
                    </label>
                    <select
                      value={settings.primaryProvider}
                      onChange={(e) => {
                        const val = e.target.value as ProviderId;
                        setSelectedProviderTab(val);
                        persist({ ...settings, primaryProvider: val });
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {ALL_PROVIDERS.map((id) => (
                        <option key={id} value={id}>
                          {PROVIDER_META[id].name} · {PROVIDER_META[id].vpnLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Резервный провайдер (Fallback)
                    </label>
                    <select
                      value={settings.fallbackProvider}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          fallbackProvider: e.target.value as FallbackProviderId,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="none">Без резерва</option>
                      {ALL_PROVIDERS.filter((id) => id !== settings.primaryProvider).map((id) => (
                        <option key={id} value={id}>
                          {PROVIDER_META[id].name} · {PROVIDER_META[id].vpnLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>

              {/* Provider Configuration Cards */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-4 flex flex-wrap gap-1.5 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                  {ALL_PROVIDERS.map((id) => {
                    const active = selectedProviderTab === id;
                    const isPrimary = settings.primaryProvider === id;
                    const meta = PROVIDER_META[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSelectedProviderTab(id)}
                        title={`${meta.name} (${meta.vpnLabel} · ${meta.russianQualityLabel})`}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            active
                              ? 'bg-white/80'
                              : meta.vpnRequired
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                        />
                        {meta.shortName}
                        {isPrimary && (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                            }`}
                          >
                            Осн.
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Selected Provider Form */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold">
                          {PROVIDER_META[selectedProviderTab].name}
                        </h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            PROVIDER_META[selectedProviderTab].vpnRequired
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          }`}
                        >
                          {PROVIDER_META[selectedProviderTab].vpnLabel}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {PROVIDER_META[selectedProviderTab].russianQualityLabel}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {PROVIDER_META[selectedProviderTab].description}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={testingProvider === selectedProviderTab}
                      onClick={() => handleTestConnection(selectedProviderTab)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
                    >
                      {testingProvider === selectedProviderTab ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wifi className="h-3.5 w-3.5" />
                      )}
                      Проверить подключение
                    </button>
                  </div>

                  {/* Connection Test Result */}
                  {currentTest && (
                    <div
                      className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                        currentTest.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
                      }`}
                    >
                      {currentTest.ok ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      )}
                      <div className="space-y-1">
                        <div className="font-semibold">{currentTest.message}</div>
                        {!currentTest.ok && currentTest.details && (
                          <div className="font-mono text-[11px] opacity-80 break-all">
                            {currentTest.details}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* POLLINATIONS FORM */}
                  {selectedProviderTab === 'pollinations' && (
                    <div className="space-y-3.5">
                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-xs font-semibold">Модель Pollinations</label>
                          <button
                            type="button"
                            onClick={handleFetchPollinationsModels}
                            disabled={loadingPollinationsModels}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${loadingPollinationsModels ? 'animate-spin' : ''}`}
                            />
                            Загрузить доступные модели
                          </button>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            value={
                              (pollinationsModels.length > 0
                                ? pollinationsModels.includes(settings.providers.pollinations.model)
                                : PROVIDER_META.pollinations.defaultModels.some(
                                    (m) => m.id === settings.providers.pollinations.model
                                  ))
                                ? settings.providers.pollinations.model
                                : '__custom__'
                            }
                            onChange={(e) => {
                              if (e.target.value !== '__custom__') {
                                updateProviderField('pollinations', 'model', e.target.value);
                              }
                            }}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          >
                            {pollinationsModels.length > 0
                              ? pollinationsModels.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))
                              : PROVIDER_META.pollinations.defaultModels.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                  </option>
                                ))}
                            <option value="__custom__">Другая модель...</option>
                          </select>
                          <input
                            type="text"
                            value={settings.providers.pollinations.model}
                            onChange={(e) =>
                              updateProviderField('pollinations', 'model', e.target.value)
                            }
                            placeholder="openai-fast"
                            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>
                        {pollinationsModelsErr && (
                          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                            {pollinationsModelsErr}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          API-ключ Pollinations{' '}
                          <span className="font-normal text-slate-400">(необязательно)</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showKey.pollinations ? 'text' : 'password'}
                            value={settings.providers.pollinations.apiKey}
                            onChange={(e) =>
                              updateProviderField('pollinations', 'apiKey', e.target.value)
                            }
                            placeholder="Можно оставить пустым: работает без ключа"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowKey((p) => ({ ...p, pollinations: !p.pollinations }))
                            }
                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                          >
                            {showKey.pollinations ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-slate-300">
                        <div className="mb-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                          Готово к работе без ключа и без VPN:
                        </div>
                        <ul className="list-disc space-y-1 pl-4">
                          <li>
                            Нажмите «Проверить подключение» выше: модель{' '}
                            <code className="rounded bg-white/80 px-1 dark:bg-slate-800">openai-fast</code>{' '}
                            отвечает напрямую из РФ с флагом <code className="rounded bg-white/80 px-1 dark:bg-slate-800">private: true</code>.
                          </li>
                          <li>
                            Без ключа действует мягкий лимит (1 запрос раз в 45 секунд). Поставьте{' '}
                            <strong>Z.ai (GLM-Flash)</strong> резервным провайдером, чтобы частые
                            проверки переключались на него автоматически, или при желании получите
                            ключ на{' '}
                            <a
                              href="https://enter.pollinations.ai/?ref=text"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 underline dark:text-emerald-400"
                            >
                              enter.pollinations.ai
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            .
                          </li>
                        </ul>
                      </div>
                    </div>
                  )}

                  {/* Z.AI (GLM-FLASH) FORM */}
                  {selectedProviderTab === 'zai' && (
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">API-ключ Z.ai</label>
                        <div className="relative">
                          <input
                            type={showKey.zai ? 'text' : 'password'}
                            value={settings.providers.zai.apiKey}
                            onChange={(e) =>
                              updateProviderField('zai', 'apiKey', e.target.value)
                            }
                            placeholder="Ключ с z.ai"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((p) => ({ ...p, zai: !p.zai }))}
                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                          >
                            {showKey.zai ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-xs font-semibold">Модель Z.ai (GLM-Flash)</label>
                          <button
                            type="button"
                            onClick={handleFetchZaiModels}
                            disabled={loadingZaiModels}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${loadingZaiModels ? 'animate-spin' : ''}`}
                            />
                            Загрузить доступные модели
                          </button>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            value={
                              (zaiModels.length > 0
                                ? zaiModels.includes(settings.providers.zai.model)
                                : PROVIDER_META.zai.defaultModels.some(
                                    (m) => m.id === settings.providers.zai.model
                                  ))
                                ? settings.providers.zai.model
                                : '__custom__'
                            }
                            onChange={(e) => {
                              if (e.target.value !== '__custom__') {
                                updateProviderField('zai', 'model', e.target.value);
                              }
                            }}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          >
                            {zaiModels.length > 0
                              ? zaiModels.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))
                              : PROVIDER_META.zai.defaultModels.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                  </option>
                                ))}
                            <option value="__custom__">Другая модель...</option>
                          </select>
                          <input
                            type="text"
                            value={settings.providers.zai.model}
                            onChange={(e) =>
                              updateProviderField('zai', 'model', e.target.value)
                            }
                            placeholder="glm-4.5-flash"
                            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>
                        {zaiModelsErr && (
                          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                            {zaiModelsErr}
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-slate-300">
                        <div className="mb-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                          Как получить бесплатный ключ Z.ai (без карты и без VPN):
                        </div>
                        <ol className="list-decimal space-y-1 pl-4">
                          <li>
                            Откройте{' '}
                            <a
                              href="https://z.ai/manage-apikey/apikey-list"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 underline dark:text-emerald-400"
                            >
                              z.ai/manage-apikey/apikey-list
                              <ExternalLink className="h-3 w-3" />
                            </a>{' '}
                            и войдите (Google или email).
                          </li>
                          <li>
                            Создайте новый ключ и вставьте его выше. Модели линейки{' '}
                            <code className="rounded bg-white/80 px-1 dark:bg-slate-800">glm-4.5-flash</code> /{' '}
                            <code className="rounded bg-white/80 px-1 dark:bg-slate-800">glm-4.7-flash</code>{' '}
                            бесплатны и работают в РФ напрямую без VPN.
                          </li>
                        </ol>
                      </div>
                    </div>
                  )}

                  {/* GITHUB MODELS FORM */}
                  {selectedProviderTab === 'github' && (
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          Персональный токен GitHub (PAT с правом models:read)
                        </label>
                        <div className="relative">
                          <input
                            type={showKey.github ? 'text' : 'password'}
                            value={settings.providers.github.apiKey}
                            onChange={(e) =>
                              updateProviderField('github', 'apiKey', e.target.value)
                            }
                            placeholder="github_pat_... или ghp_..."
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowKey((p) => ({ ...p, github: !p.github }))
                            }
                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                          >
                            {showKey.github ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-xs font-semibold">Модель GitHub Models</label>
                          <button
                            type="button"
                            onClick={handleFetchGithubModels}
                            disabled={loadingGithubModels}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${loadingGithubModels ? 'animate-spin' : ''}`}
                            />
                            Загрузить доступные модели
                          </button>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            value={
                              (githubModels.length > 0
                                ? githubModels.includes(settings.providers.github.model)
                                : PROVIDER_META.github.defaultModels.some(
                                    (m) => m.id === settings.providers.github.model
                                  ))
                                ? settings.providers.github.model
                                : '__custom__'
                            }
                            onChange={(e) => {
                              if (e.target.value !== '__custom__') {
                                updateProviderField('github', 'model', e.target.value);
                              }
                            }}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          >
                            {githubModels.length > 0
                              ? githubModels.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))
                              : PROVIDER_META.github.defaultModels.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                  </option>
                                ))}
                            <option value="__custom__">Другая модель...</option>
                          </select>
                          <input
                            type="text"
                            value={settings.providers.github.model}
                            onChange={(e) =>
                              updateProviderField('github', 'model', e.target.value)
                            }
                            placeholder="openai/gpt-4.1-mini"
                            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>
                        {githubModelsErr && (
                          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                            {githubModelsErr}
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-blue-200/70 bg-blue-50/70 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-300">
                        <div className="mb-1.5 font-semibold text-blue-800 dark:text-blue-300">
                          Как получить бесплатный токен GitHub Models (в РФ нужен VPN):
                        </div>
                        <ol className="list-decimal space-y-1 pl-4">
                          <li>
                            Откройте{' '}
                            <a
                              href="https://github.com/settings/personal-access-tokens/new"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 underline dark:text-emerald-400"
                            >
                              github.com/settings/personal-access-tokens/new
                              <ExternalLink className="h-3 w-3" />
                            </a>{' '}
                            и войдите в GitHub.
                          </li>
                          <li>
                            Внизу откройте <em>Account permissions</em>, найдите <em>Models</em> и
                            выберите <em>Read-only</em>.
                          </li>
                          <li>
                            Нажмите «Generate token», скопируйте токен и вставьте выше. Лучший баланс
                            скорости и русского языка: <code className="rounded bg-white/80 px-1 dark:bg-slate-800">openai/gpt-4.1-mini</code>.
                          </li>
                        </ol>
                      </div>
                    </div>
                  )}

                  {/* GEMINI FORM */}
                  {selectedProviderTab === 'gemini' && (
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          API-ключ Google AI Studio
                        </label>
                        <div className="relative">
                          <input
                            type={showKey.gemini ? 'text' : 'password'}
                            value={settings.providers.gemini.apiKey}
                            onChange={(e) =>
                              updateProviderField('gemini', 'apiKey', e.target.value)
                            }
                            placeholder="AQ.... или AIzaSy..."
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowKey((p) => ({ ...p, gemini: !p.gemini }))
                            }
                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                          >
                            {showKey.gemini ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-xs font-semibold">Модель Gemini</label>
                          <button
                            type="button"
                            onClick={handleFetchGeminiModels}
                            disabled={loadingGeminiModels}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${loadingGeminiModels ? 'animate-spin' : ''}`}
                            />
                            Загрузить доступные модели
                          </button>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            value={
                              (geminiModels.length > 0
                                ? geminiModels.includes(settings.providers.gemini.model)
                                : PROVIDER_META.gemini.defaultModels.some(
                                    (m) => m.id === settings.providers.gemini.model
                                  ))
                                ? settings.providers.gemini.model
                                : '__custom__'
                            }
                            onChange={(e) => {
                              if (e.target.value !== '__custom__') {
                                updateProviderField('gemini', 'model', e.target.value);
                              }
                            }}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          >
                            {geminiModels.length > 0
                              ? geminiModels.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))
                              : PROVIDER_META.gemini.defaultModels.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                  </option>
                                ))}
                            <option value="__custom__">Другая модель...</option>
                          </select>
                          <input
                            type="text"
                            value={settings.providers.gemini.model}
                            onChange={(e) =>
                              updateProviderField('gemini', 'model', e.target.value)
                            }
                            placeholder="gemini-3.5-flash-lite"
                            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>
                        {geminiModelsErr && (
                          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                            {geminiModelsErr}
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-blue-200/70 bg-blue-50/70 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-300">
                        <div className="mb-1.5 font-semibold text-blue-800 dark:text-blue-300">
                          Как бесплатно получить ключ Google AI Studio (за 1 минуту):
                        </div>
                        <ol className="list-decimal space-y-1 pl-4">
                          <li>
                            Откройте{' '}
                            <a
                              href="https://aistudio.google.com/apikey"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-blue-600 underline dark:text-blue-400"
                            >
                              aistudio.google.com/apikey
                              <ExternalLink className="h-3 w-3" />
                            </a>{' '}
                            и войдите в Google-аккаунт.
                          </li>
                          <li>Нажмите «Create API key», банковская карта не нужна.</li>
                          <li>Скопируйте ключ (формат <code className="rounded bg-white/80 px-1 dark:bg-slate-800">AQ...</code> или <code className="rounded bg-white/80 px-1 dark:bg-slate-800">AIza...</code>), вставьте выше, при желании нажмите «Загрузить доступные модели» и выберите <code className="rounded bg-white/80 px-1 dark:bg-slate-800">gemini-3.5-flash-lite</code>.</li>
                        </ol>
                      </div>
                    </div>
                  )}

                  {/* OLLAMA FORM */}
                  {selectedProviderTab === 'ollama' && (
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          Адрес локального сервера Ollama
                        </label>
                        <input
                          type="text"
                          value={settings.providers.ollama.baseUrl}
                          onChange={(e) =>
                            updateProviderField('ollama', 'baseUrl', e.target.value)
                          }
                          placeholder="http://localhost:11434"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-xs font-semibold">Локальная модель</label>
                          <button
                            type="button"
                            onClick={handleFetchOllamaModels}
                            disabled={loadingOllamaModels}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${loadingOllamaModels ? 'animate-spin' : ''}`}
                            />
                            Загрузить установленные модели
                          </button>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            value={settings.providers.ollama.model}
                            onChange={(e) =>
                              updateProviderField('ollama', 'model', e.target.value)
                            }
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          >
                            {ollamaModels.length > 0 ? (
                              ollamaModels.map((m) => (
                                <option key={m} value={m}>
                                  {m} (установлена)
                                </option>
                              ))
                            ) : (
                              PROVIDER_META.ollama.defaultModels.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))
                            )}
                          </select>
                          <input
                            type="text"
                            value={settings.providers.ollama.model}
                            onChange={(e) =>
                              updateProviderField('ollama', 'model', e.target.value)
                            }
                            placeholder="qwen2.5:7b"
                            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>
                        {ollamaModelsErr && (
                          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                            {ollamaModelsErr}
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-slate-300">
                        <div className="mb-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                          Как запустить Ollama локально (100% приватно и без лимитов):
                        </div>
                        <ol className="list-decimal space-y-1 pl-4">
                          <li>
                            Скачайте и установите Ollama с{' '}
                            <a
                              href="https://ollama.com/download"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 underline dark:text-emerald-400"
                            >
                              ollama.com/download
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            .
                          </li>
                          <li>
                            Скачайте модель для русского языка:{' '}
                            <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono dark:bg-slate-800">
                              ollama pull qwen2.5:7b
                            </code>{' '}
                            (или лёгкую <code className="rounded bg-white/80 px-1 dark:bg-slate-800">qwen2.5:3b</code>).
                          </li>
                          <li>
                            Если возникнет ошибка 403 / CORS, задайте переменную окружения{' '}
                            <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono dark:bg-slate-800">
                              OLLAMA_ORIGINS=*
                            </code>{' '}
                            (в Windows: Панель управления, Переменные среды, Создать; в macOS:{' '}
                            <code className="rounded bg-white/80 px-1 font-mono dark:bg-slate-800">
                              launchctl setenv OLLAMA_ORIGINS &quot;*&quot;
                            </code>
                            ) и перезапустите Ollama.
                          </li>
                        </ol>
                      </div>
                    </div>
                  )}

                  {/* OPENROUTER FORM */}
                  {selectedProviderTab === 'openrouter' && (
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          API-ключ OpenRouter
                        </label>
                        <div className="relative">
                          <input
                            type={showKey.openrouter ? 'text' : 'password'}
                            value={settings.providers.openrouter.apiKey}
                            onChange={(e) =>
                              updateProviderField('openrouter', 'apiKey', e.target.value)
                            }
                            placeholder="sk-or-v1-..."
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowKey((p) => ({ ...p, openrouter: !p.openrouter }))
                            }
                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                          >
                            {showKey.openrouter ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-xs font-semibold">
                            Бесплатная модель (:free)
                          </label>
                          <button
                            type="button"
                            onClick={handleFetchOpenrouterModels}
                            disabled={loadingOpenrouterModels}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${loadingOpenrouterModels ? 'animate-spin' : ''}`}
                            />
                            Загрузить бесплатные модели
                          </button>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            value={
                              (openrouterModels.length > 0
                                ? openrouterModels.includes(settings.providers.openrouter.model)
                                : PROVIDER_META.openrouter.defaultModels.some(
                                    (m) => m.id === settings.providers.openrouter.model
                                  ))
                                ? settings.providers.openrouter.model
                                : '__custom__'
                            }
                            onChange={(e) => {
                              if (e.target.value !== '__custom__') {
                                updateProviderField('openrouter', 'model', e.target.value);
                              }
                            }}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          >
                            {openrouterModels.length > 0
                              ? openrouterModels.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))
                              : PROVIDER_META.openrouter.defaultModels.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                  </option>
                                ))}
                            <option value="__custom__">Своя модель...</option>
                          </select>
                          <input
                            type="text"
                            value={settings.providers.openrouter.model}
                            onChange={(e) =>
                              updateProviderField('openrouter', 'model', e.target.value)
                            }
                            placeholder="google/gemma-3-27b-it:free"
                            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>
                        {openrouterModelsErr && (
                          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                            {openrouterModelsErr}
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-blue-200/70 bg-blue-50/70 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-300">
                        <div className="mb-1.5 font-semibold text-blue-800 dark:text-blue-300">
                          Как получить бесплатный ключ OpenRouter:
                        </div>
                        <ol className="list-decimal space-y-1 pl-4">
                          <li>
                            Зарегистрируйтесь на{' '}
                            <a
                              href="https://openrouter.ai/keys"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-blue-600 underline dark:text-blue-400"
                            >
                              openrouter.ai/keys
                              <ExternalLink className="h-3 w-3" />
                            </a>{' '}
                            и создайте ключ (пополнение баланса не требуется).
                          </li>
                          <li>
                            Используйте модели с суффиксом <code className="rounded bg-white/80 px-1 dark:bg-slate-800">:free</code>, они бесплатные.
                          </li>
                        </ol>
                      </div>
                    </div>
                  )}

                  {/* GROQ FORM */}
                  {selectedProviderTab === 'groq' && (
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">API-ключ Groq</label>
                        <div className="relative">
                          <input
                            type={showKey.groq ? 'text' : 'password'}
                            value={settings.providers.groq.apiKey}
                            onChange={(e) =>
                              updateProviderField('groq', 'apiKey', e.target.value)
                            }
                            placeholder="gsk_..."
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((p) => ({ ...p, groq: !p.groq }))}
                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                          >
                            {showKey.groq ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-xs font-semibold">Модель Groq</label>
                          <button
                            type="button"
                            onClick={handleFetchGroqModels}
                            disabled={loadingGroqModels}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${loadingGroqModels ? 'animate-spin' : ''}`}
                            />
                            Загрузить доступные модели
                          </button>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            value={
                              (groqModels.length > 0
                                ? groqModels.includes(settings.providers.groq.model)
                                : PROVIDER_META.groq.defaultModels.some(
                                    (m) => m.id === settings.providers.groq.model
                                  ))
                                ? settings.providers.groq.model
                                : '__custom__'
                            }
                            onChange={(e) => {
                              if (e.target.value !== '__custom__') {
                                updateProviderField('groq', 'model', e.target.value);
                              }
                            }}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          >
                            {groqModels.length > 0
                              ? groqModels.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))
                              : PROVIDER_META.groq.defaultModels.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                  </option>
                                ))}
                            <option value="__custom__">Другая модель...</option>
                          </select>
                          <input
                            type="text"
                            value={settings.providers.groq.model}
                            onChange={(e) =>
                              updateProviderField('groq', 'model', e.target.value)
                            }
                            placeholder="openai/gpt-oss-120b"
                            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>
                        {groqModelsErr && (
                          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                            {groqModelsErr}
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-blue-200/70 bg-blue-50/70 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-300">
                        <div className="mb-1.5 font-semibold text-blue-800 dark:text-blue-300">
                          Как получить бесплатный ключ Groq:
                        </div>
                        <ol className="list-decimal space-y-1 pl-4">
                          <li>
                            Откройте{' '}
                            <a
                              href="https://console.groq.com/keys"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-blue-600 underline dark:text-blue-400"
                            >
                              console.groq.com/keys
                              <ExternalLink className="h-3 w-3" />
                            </a>{' '}
                            и создайте бесплатный API-ключ.
                          </li>
                          <li>Groq обычно отвечает меньше чем за секунду и подходит как резервный провайдер.</li>
                        </ol>
                      </div>
                    </div>
                  )}

                  {/* CUSTOM OPENAI-COMPATIBLE FORM */}
                  {selectedProviderTab === 'custom' && (
                    <div className="space-y-3.5">
                      <div>
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-semibold">
                            Base URL (OpenAI-совместимый Endpoint)
                          </label>
                          <div className="flex flex-wrap items-center gap-1">
                            {(
                              [
                                { label: 'Yandex AI', url: 'https://ai.api.cloud.yandex.net/v1', model: 'gpt://<folder_id>/yandexgpt-lite' },
                                { label: 'Klinch', url: 'https://klinch.cloud/v1', model: 'deepseek-v4-pro' },
                                { label: 'VseGPT', url: 'https://api.vsegpt.ru/v1', model: 'openai/gpt-4.1-mini' },
                                { label: 'ProxyAPI', url: 'https://api.proxyapi.ru/openrouter/v1', model: 'openai/gpt-4.1-mini' },
                                { label: 'DeepSeek', url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
                                { label: 'LM Studio', url: 'http://localhost:1234/v1', model: 'local-model' },
                              ] as const
                            ).map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                  setCustomModels([]);
                                  setCustomModelsErr(null);
                                  persist({
                                    ...settings,
                                    providers: {
                                      ...settings.providers,
                                      custom: {
                                        ...settings.providers.custom,
                                        baseUrl: preset.url,
                                        model: preset.model,
                                      },
                                    },
                                  });
                                }}
                                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-500"
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <input
                          type="text"
                          value={settings.providers.custom.baseUrl}
                          onChange={(e) =>
                            updateProviderField('custom', 'baseUrl', e.target.value)
                          }
                          placeholder="https://api.vsegpt.ru/v1"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          API-ключ (опционально для локальных серверов)
                        </label>
                        <div className="relative">
                          <input
                            type={showKey.custom ? 'text' : 'password'}
                            value={settings.providers.custom.apiKey}
                            onChange={(e) =>
                              updateProviderField('custom', 'apiKey', e.target.value)
                            }
                            placeholder="sk-... (можно оставить пустым для LM Studio)"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((p) => ({ ...p, custom: !p.custom }))}
                            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                          >
                            {showKey.custom ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-xs font-semibold">Идентификатор модели</label>
                          <button
                            type="button"
                            onClick={handleFetchCustomModels}
                            disabled={loadingCustomModels}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${loadingCustomModels ? 'animate-spin' : ''}`}
                            />
                            Загрузить доступные модели
                          </button>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          {customModels.length > 0 && (
                            <select
                              value={
                                customModels.includes(settings.providers.custom.model)
                                  ? settings.providers.custom.model
                                  : '__custom__'
                              }
                              onChange={(e) => {
                                if (e.target.value !== '__custom__') {
                                  updateProviderField('custom', 'model', e.target.value);
                                }
                              }}
                              className="max-w-[260px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                            >
                              {customModels.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                              <option value="__custom__">Другая модель...</option>
                            </select>
                          )}
                          <input
                            type="text"
                            value={settings.providers.custom.model}
                            onChange={(e) =>
                              updateProviderField('custom', 'model', e.target.value)
                            }
                            placeholder="deepseek-v4-pro / openai/gpt-4.1-mini"
                            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                          />
                        </div>
                        {customModelsErr && (
                          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                            {customModelsErr}
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                        Подходит для российских агрегаторов без VPN (Klinch, VseGPT, ProxyAPI),
                        прямого DeepSeek API и локального LM Studio (<code className="rounded bg-white px-1 dark:bg-slate-900">http://localhost:1234/v1</code>).
                        Для новых доменов Chrome один раз запросит разрешение при проверке подключения или загрузке моделей.
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </>
          )}

          {/* TAB 2: CHECKING & CATEGORIES */}
          {activeTab === 'checking' && (
            <>
              <section className="rounded-[10px] border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-1 text-base font-bold">Приватность и отправка текста</h2>
                <p className="mb-4 text-xs text-slate-600 dark:text-slate-300">
                  Офлайн-проверка и локальные модели (Ollama, localhost) всегда работают без отправки текста в интернет. Облачный ИИ отправляет текст только при включённом согласии ниже.
                </p>
                <label className="flex cursor-pointer items-start justify-between gap-4 rounded-[8px] border border-slate-200 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60">
                  <div>
                    <div className="text-sm font-semibold">
                      Разрешить отправку текста в облачный ИИ ({PROVIDER_META[settings.primaryProvider].shortName})
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Без этой галочки расширение гарантированно не отправляет текст из полей ввода во внешние API.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.cloudConsentGranted)}
                    onChange={(e) =>
                      persist({ ...settings, cloudConsentGranted: e.target.checked })
                    }
                    className="mt-1 h-4 w-4 cursor-pointer accent-blue-600"
                  />
                </label>
              </section>

              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-4 text-base font-bold">Режим работы и экономия лимитов</h2>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => persist({ ...settings, mode: 'auto' })}
                    className={`rounded-2xl border p-4 text-left transition-all ${
                      settings.mode === 'auto'
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-2 font-semibold">
                      <Sparkles className="h-4 w-4 text-blue-600" />
                      Автопроверка
                    </div>
                    <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      Локальная орфография проверяется сразу во время набора, а анализ нейросетью
                      запускается через {settings.debounceMs} мс после паузы. Проверенные
                      предложения кэшируются.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => persist({ ...settings, mode: 'manual' })}
                    className={`rounded-2xl border p-4 text-left transition-all ${
                      settings.mode === 'manual'
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-2 font-semibold">
                      <Shield className="h-4 w-4 text-emerald-600" />
                      Экономный режим (по кнопке)
                    </div>
                    <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      Офлайн-орфография работает всегда (0 запросов), а глубокий анализ логики и
                      пунктуации запускается только по клику на бейдж или по{' '}
                      <kbd className="rounded border border-slate-300 px-1 py-0.5 text-[10px] dark:border-slate-600">
                        Alt+Shift+R
                      </kbd>
                      .
                    </p>
                  </button>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold">
                      Тон текста по умолчанию
                    </label>
                    <select
                      value={settings.tone}
                      onChange={(e) =>
                        persist({ ...settings, tone: e.target.value as TextTone })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {(Object.keys(TONE_LABELS) as TextTone[]).map((id) => (
                        <option key={id} value={id}>
                          {TONE_LABELS[id].label}: {TONE_LABELS[id].hint}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold">
                      Пауза перед автопроверкой: {settings.debounceMs} мс
                    </label>
                    <input
                      type="range"
                      min={800}
                      max={3000}
                      step={100}
                      value={settings.debounceMs}
                      onChange={(e) =>
                        persist({ ...settings, debounceMs: Number(e.target.value) })
                      }
                      className="mt-2 w-full accent-blue-600"
                    />
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold">
                        Минимум слов для автопроверки ИИ: {settings.minWordsForDeepCheck}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Короткие сообщения в чатах («ок», «привет») проверяются только офлайн, без
                        расхода лимитов API. Кнопка на бейдже и Alt+Shift+R проверяют любой текст.
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-blue-100 px-2.5 py-1 text-xs font-bold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                      ≥ {settings.minWordsForDeepCheck} сл.
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={1}
                    value={settings.minWordsForDeepCheck}
                    onChange={(e) =>
                      persist({
                        ...settings,
                        minWordsForDeepCheck: Number(e.target.value),
                      })
                    }
                    className="mt-2 w-full accent-blue-600"
                  />
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-1 text-base font-bold">Категории проверки</h2>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Включайте или отключайте нужные типы анализа текста на русском языке.
                </p>

                <div className="space-y-2.5">
                  {(['spelling', 'punctuation', 'logic', 'style'] as IssueCategory[]).map(
                    (cat) => {
                      const meta = CATEGORY_META[cat];
                      const checked = settings.categories[cat];
                      return (
                        <label
                          key={cat}
                          className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
                        >
                          <div className="flex items-start gap-3">
                            <span
                              className="mt-1 h-3 w-3 shrink-0 rounded-full"
                              style={{ backgroundColor: meta.color }}
                            />
                            <div>
                              <div className="text-sm font-semibold">{meta.label}</div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {meta.description}
                              </div>
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              persist({
                                ...settings,
                                categories: {
                                  ...settings.categories,
                                  [cat]: e.target.checked,
                                },
                              })
                            }
                            className="mt-1 h-4 w-4 accent-blue-600"
                          />
                        </label>
                      );
                    }
                  )}

                  {/* Optional Yoification */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Опциональная ёфикация (е → ё)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Подсказывать замену «е» на «ё» в однозначных русских словах (например: ещё,
                        самолёт, счёт, тёплый).
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableYoification}
                      onChange={(e) =>
                        persist({ ...settings, enableYoification: e.target.checked })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Offline Mini-Punctuation, Grammar & Typography */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Офлайн-грамматика, запятые и типографика (0 мс, 0 запросов)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Ловит -тся/-ться, предлоги и ловушки («в течении дня», «на счет», «по
                        приезду», «одеть куртку»), запятые перед «но/что/чтобы» и вводные слова,
                        случайный CAPS LOCK, лишние пробелы, «500руб» и прямые кавычки.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableLocalPunctuation}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          enableLocalPunctuation: e.target.checked,
                        })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Optional Auto-Dash (hyphen with spaces -> em dash) */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Замена дефиса на типографское тире ( - → — )
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Подсказывает заменить дефис с пробелами на длинное тире. Отключите, если в
                        чатах и заметках вы предпочитаете обходиться без длинного тире.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableAutoDash ?? true}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          enableAutoDash: e.target.checked,
                        })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Offline Glavred bureaucracy & pleonasms filter */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Фильтр «Главреда»: канцелярит и плеоназмы (офлайн, 0 мс)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Подсвечивает штампы и канцеляризмы («в рамках данного», «осуществить
                        проверку», «более подробнее», «памятный сувенир») с живыми заменами в 1
                        клик.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableGlavredFilter ?? false}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          enableGlavredFilter: e.target.checked,
                        })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Offline Humanizer AI-cliché filter */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Фильтр ИИ-шаблонов Humanizer (офлайн, 0 мс)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Подсвечивает признаки текста от нейросети (остатки чат-бота, вводные
                        разогревы, контрасты «это не просто X, а Y» и штампы вроде «играет ключевую
                        роль») и добавляет проверку ИИ-клише в глубокий анализ.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableHumanizerFilter ?? false}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          enableHumanizerFilter: e.target.checked,
                        })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Offline Overloaded / Long Sentence Hint */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Детектор перегруженных предложений (офлайн, 0 мс)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Мягко подсвечивает слишком длинные фразы (от 26–32 слов с нагромождением
                        запятых) и предлагает разбить их на два коротких в один клик.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableLongSentenceHint ?? false}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          enableLongSentenceHint: e.target.checked,
                        })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Offline QWERTY -> ЙЦУКЕН layout mistake detector */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Исправление ошибочной раскладки QWERTY → ЙЦУКЕН (офлайн, 0 мс)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Ловит случайно набранные в английской раскладке слова и целые фразы вроде{' '}
                        <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                          Ghbdtn, rfr ltkf
                        </code>{' '}
                        («Привет, как дела») в 1 клик или по клавише{' '}
                        <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                          Alt+Shift+L
                        </code>
                        , не трогая обычный английский и код.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableLayoutFix ?? true}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          enableLayoutFix: e.target.checked,
                        })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Offline Filler / Parasite words */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Слова-паразиты и маркеры неуверенности (офлайн, 0 мс)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Подсвечивает «как бы», «в принципе», «на самом деле», «собственно говоря»,
                        «по идее». Автоматически приглушается в дружеском тоне чатов.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableFillerWords ?? false}
                      onChange={(e) =>
                        persist({ ...settings, enableFillerWords: e.target.checked })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Offline Euphony (в/во, с/со, к/ко) */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Благозвучие предлогов (в/во, с/со, к/ко) (офлайн, 0 мс)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Ловит трудные стыки согласных вроде «в вторник» → «во вторник», «с мной» →
                        «со мной», «к встрече» → «ко встрече».
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableEuphonyCheck ?? false}
                      onChange={(e) =>
                        persist({ ...settings, enableEuphonyCheck: e.target.checked })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Offline Consistency (вы/Вы and ё/е) */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Единый стиль письма: «вы / Вы» и «ё / е» (офлайн, 0 мс)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Замечает, если в одном письме смешаны «Вы» с заглавной и «вы» со строчной
                        (или «ещё» рядом с «еще»), и предлагает выровнять стиль в 1 клик.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableConsistencyCheck ?? false}
                      onChange={(e) =>
                        persist({ ...settings, enableConsistencyCheck: e.target.checked })
                      }
                      className="mt-1 h-4 w-4 accent-blue-600"
                    />
                  </label>

                  {/* Optional Selection Toolbar (Synonyms / Paraphrase) */}
                  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200/80 p-3.5 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <div className="pl-6">
                      <div className="text-sm font-semibold">
                        Всплывающая панель при выделении текста (синонимы и перефразирование)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        По умолчанию выключена, чтобы не мешать обычному выделению и копированию в полях ввода.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.enableSelectionToolbar ?? false}
                      onChange={(e) =>
                        persist({ ...settings, enableSelectionToolbar: e.target.checked })
                      }
                      className="mt-1 h-4 w-4 cursor-pointer accent-blue-600"
                    />
                  </label>

                  {/* Tautology sensitivity mode */}
                  <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
                    <div className="mb-2.5 pl-6">
                      <div className="text-sm font-semibold">Проверка тавтологии (повторов слов)</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Мягкий режим ищет повторы только рядом (в пределах ~45 слов / абзаца) и не
                        трогает названия в кавычках и термины.
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pl-6">
                      {(
                        [
                          { id: 'off', label: 'Выкл', sub: 'Не отмечать повторы' },
                          { id: 'soft', label: 'Мягкая', sub: 'Рядом (~45 слов)' },
                          { id: 'strict', label: 'Строгая', sub: 'По всему тексту (3+)' },
                        ] as Array<{ id: TautologyMode; label: string; sub: string }>
                      ).map((opt) => {
                        const active = (settings.tautologyMode ?? 'soft') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              persist({ ...settings, tautologyMode: opt.id })
                            }
                            className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                              active
                                ? 'border-violet-500 bg-violet-50/80 text-violet-900 dark:border-violet-500 dark:bg-violet-950/40 dark:text-violet-100'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                            }`}
                          >
                            <div className="text-xs font-bold">{opt.label}</div>
                            <div className="text-[11px] opacity-75">{opt.sub}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-200/80 pt-4 dark:border-slate-800">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    LRU-кэш хранит проверенные предложения в памяти Service Worker для экономии
                    запросов.
                  </span>
                  <button
                    type="button"
                    onClick={handleClearCache}
                    className="shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {cacheCleared ? 'Кэш очищен!' : 'Очистить кэш предложений'}
                  </button>
                </div>
              </section>

              {/* Personal Style Guide for AI */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">Мои правила для ИИ (личный стиль-гайд)</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Учитываются при глубокой проверке, анализе структуры и перефразировании.
                      Например, требования к обращению, порядку мыслей и стоп-словам.
                    </p>
                  </div>
                  {(settings.customStyleGuide ?? '').trim() && (
                    <button
                      type="button"
                      onClick={() => persist({ ...settings, customStyleGuide: '' })}
                      className="text-xs font-semibold text-slate-400 hover:text-red-500"
                    >
                      Очистить
                    </button>
                  )}
                </div>

                <div className="mb-2.5 flex flex-wrap gap-1.5">
                  {(
                    [
                      {
                        label: 'Поддержка клиентов',
                        text: 'Обращайся на «вы» с маленькой буквы. Порядок письма: эмпатия -> факты и проверка -> решение/компенсация -> чёткий следующий шаг. Не повторяй «к сожалению» дважды.',
                      },
                      {
                        label: 'Деловая переписка',
                        text: 'Короткие абзацы по 2–3 предложения, главная мысль в начале, без канцелярита и воды, в конце конкретный вопрос или срок.',
                      },
                      {
                        label: 'Посты и тексты',
                        text: 'Живой естественный язык, конкретные факты вместо общих фраз, чередуй короткие и средние предложения, без ИИ-шаблонов.',
                      },
                      {
                        label: 'Студент: курсовая / диплом',
                        text: 'Научный стиль без разговорных оборотов и воды. Сохраняй точные термины, проверяй логику связок между абзацами и чёткость выводов.',
                      },
                      {
                        label: 'Отклики на hh.ru / резюме',
                        text: 'Короткий живой отклик без клише вроде «стрессоустойчив, быстро обучаюсь». Конкретный опыт, цифры, польза для задачи компании и один вежливый вопрос в конце.',
                      },
                    ] as const
                  ).map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => persist({ ...settings, customStyleGuide: tpl.text })}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition-colors hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-500"
                    >
                      Шаблон: {tpl.label}
                    </button>
                  ))}
                </div>

                <textarea
                  value={settings.customStyleGuide ?? ''}
                  onChange={(e) =>
                    persist({ ...settings, customStyleGuide: e.target.value.slice(0, 1200) })
                  }
                  rows={3}
                  maxLength={1200}
                  placeholder="Например: обращайся на «вы» со строчной буквы; сначала факты проверки, потом компенсация; не используй длинные вводные обороты..."
                  className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800 outline-none transition-colors focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:focus:bg-slate-800"
                />
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span>Сохраняется автоматически и попадает в JSON-экспорт профиля.</span>
                  <span>{(settings.customStyleGuide ?? '').length} / 1200</span>
                </div>
              </section>
            </>
          )}

          {/* TAB 3: PERSONAL DICTIONARY & EXPORT/IMPORT */}
          {activeTab === 'dictionary' && (
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="mb-1 text-base font-bold">Личный словарь исключений</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Слова из этого списка не будут отмечаться как орфографические ошибки.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportProfile}
                    title="Экспортировать словарь, отключённые сайты и тоны (без API-ключей)"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-blue-400"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Экспорт (.json)
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-blue-400">
                    <Upload className="h-3.5 w-3.5" />
                    Импорт (.json)
                    <input
                      type="file"
                      accept="application/json,.json"
                      onChange={handleImportProfile}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {importStatus && (
                <div
                  className={`mb-4 rounded-xl border px-3 py-2 text-xs ${
                    importStatus.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
                  }`}
                >
                  {importStatus.text}
                </div>
              )}

              <form onSubmit={handleAddWord} className="mb-4 flex gap-2">
                <input
                  type="text"
                  value={newWord}
                  onChange={(e) => setNewWord(e.target.value)}
                  placeholder="Добавить слово (например, фамилию или термин)..."
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" />
                  Добавить
                </button>
              </form>

              {dictionary.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400 dark:border-slate-700">
                  Личный словарь пока пуст. Вы можете добавлять слова прямо из карточки правки
                  кнопкой «В словарь».
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {dictionary.map((word) => (
                    <span
                      key={word}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {word}
                      <button
                        type="button"
                        onClick={() => handleRemoveWord(word)}
                        aria-label={`Удалить ${word}`}
                        className="text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'dictionary' && (
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3">
                <h2 className="mb-1 text-base font-bold">Командные стоп-слова (глоссарий)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Слова и фразы, которых ваша команда избегает в письмах (например: «ожидайте» →
                  «скоро вернёмся с ответом»). Попадают в JSON-экспорт профиля для передачи коллегам.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const w = newStopWord.trim().toLowerCase();
                  if (w.length < 2) return;
                  const rep = newStopReplacement.trim();
                  const existing = (settings.teamStopWords ?? []).filter(
                    (it) => it.word.toLowerCase() !== w
                  );
                  void persist({
                    ...settings,
                    teamStopWords: [...existing, { word: w, replacement: rep }],
                  });
                  setNewStopWord('');
                  setNewStopReplacement('');
                }}
                className="mb-4 flex flex-col gap-2 sm:flex-row"
              >
                <input
                  type="text"
                  value={newStopWord}
                  onChange={(e) => setNewStopWord(e.target.value)}
                  placeholder="Стоп-слово (напр. ожидайте)..."
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="text"
                  value={newStopReplacement}
                  onChange={(e) => setNewStopReplacement(e.target.value)}
                  placeholder="Замена (необязательно)..."
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" />
                  Добавить
                </button>
              </form>

              {(settings.teamStopWords ?? []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400 dark:border-slate-700">
                  Стоп-слова команды пока не заданы.
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {(settings.teamStopWords ?? []).map((item) => (
                    <span
                      key={item.word}
                      className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                    >
                      <span>{item.word}</span>
                      {item.replacement && (
                        <span className="text-emerald-700 dark:text-emerald-300">
                          → {item.replacement}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          persist({
                            ...settings,
                            teamStopWords: (settings.teamStopWords ?? []).filter(
                              (x) => x.word !== item.word
                            ),
                          })
                        }
                        aria-label={`Удалить стоп-слово ${item.word}`}
                        className="text-amber-600 hover:text-red-600 dark:text-amber-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 4: DISABLED DOMAINS & PER-SITE TONES */}
          {activeTab === 'domains' && (
            <>
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-1 text-base font-bold">Отключённые сайты</h2>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  На указанных доменах MakeSenseCheck не будет активироваться и не будет внедрять
                  интерфейс.
                </p>

                <form onSubmit={handleAddDomain} className="mb-4 flex gap-2">
                  <input
                    type="text"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    placeholder="Например: github.com или notion.so"
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Plus className="h-4 w-4" />
                    Добавить
                  </button>
                </form>

                {disabledDomains.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400 dark:border-slate-700">
                    Список отключённых сайтов пуст. MakeSenseCheck активен на всех сайтах.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
                    {disabledDomains.map((domain) => (
                      <li
                        key={domain}
                        className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                      >
                        <span className="font-mono text-xs">{domain}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveDomain(domain)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Включить
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-1 text-base font-bold">Индивидуальный тон по сайтам</h2>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Вы можете задать отдельный тон для каждого сайта прямо в popup-окне (например,
                  «Дружелюбный» в Telegram и «Деловой» в Gmail).
                </p>

                {Object.keys(settings.siteTones).length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400 dark:border-slate-700">
                    Пока используется общий тон ({TONE_LABELS[settings.tone].label}) для всех
                    сайтов.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
                    {Object.entries(settings.siteTones).map(([host, tone]) => (
                      <li
                        key={host}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <span className="font-mono font-medium">{host}</span>
                        <div className="flex items-center gap-2">
                          <select
                            value={tone}
                            onChange={(e) => {
                              const nextSiteTones = {
                                ...settings.siteTones,
                                [host]: e.target.value as TextTone,
                              };
                              persist({ ...settings, siteTones: nextSiteTones });
                            }}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                          >
                            {(Object.keys(TONE_LABELS) as TextTone[]).map((t) => (
                              <option key={t} value={t}>
                                {TONE_LABELS[t].label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const nextSiteTones = { ...settings.siteTones };
                              delete nextSiteTones[host];
                              persist({ ...settings, siteTones: nextSiteTones });
                            }}
                            className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                            title="Сбросить на общий тон"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
