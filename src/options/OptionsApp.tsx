import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  Moon,
  RefreshCw,
  Sliders,
  Sun,
  X,
} from 'lucide-react';
import type {
  MscSettings,
  TextTone,
  ThemeMode,
  UpdateCheckResult,
} from '../types';
import type { MscMessage } from '../types/messages';
import { DEFAULT_SETTINGS, MSC_STORAGE_KEYS, TONE_LABELS } from '../core/constants';
import {
  addWordToCustomDictionary,
  getCustomDictionary,
  getDisabledDomains,
  getSettings,
  removeWordFromCustomDictionary,
  saveSettings,
  setDomainDisabled,
  subscribeStorageChanges,
} from '../core/storage';
import { decodeTeamRulesPack, encodeTeamRulesPack } from '../core/teamPack';
import { EditorialAiIcon, QuillNibIcon } from '../shared/BrandIcons';
import { BrandLogo } from '../shared/BrandLogo';
import { useDocumentThemeSync } from '../shared/theme';
import { CheckingSettingsSection } from './components/CheckingSettingsSection';
import { DictionarySection } from './components/DictionarySection';
import { DomainsSection } from './components/DomainsSection';
import { ProviderSettingsSection } from './components/ProviderSettingsSection';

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

export const OptionsApp: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('providers');
  const [settings, setSettings] = useState<MscSettings>(DEFAULT_SETTINGS);
  const [dictionary, setDictionary] = useState<string[]>([]);
  const [disabledDomains, setDisabledDomains] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [savedBanner, setSavedBanner] = useState(false);
  const [cacheCleared, setCacheCleared] = useState(false);
  const [importStatus, setImportStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [showWelcome, setShowWelcome] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);

  const savedBannerTimerRef = useRef<number | null>(null);
  const cacheClearTimerRef = useRef<number | null>(null);
  const persistDebounceTimerRef = useRef<number | null>(null);
  const pendingSettingsRef = useRef<MscSettings | null>(null);

  const currentVersion = (() => {
    try {
      return chrome.runtime.getManifest().version || '';
    } catch {
      return '';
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
      setDictionary(dict);
      setDisabledDomains(doms);
      const hasAnyKey = Boolean(
        s.providers.pollinations.apiKey.trim() ||
          s.providers.gemini.apiKey.trim() ||
          s.providers.custom.apiKey.trim()
      );
      const onboardingDone = Boolean(onboardingData[MSC_STORAGE_KEYS.ONBOARDING_DONE]);
      setShowWelcome(isWelcomeUrl || (!onboardingDone && !hasAnyKey));
      setLoaded(true);
    });

    return subscribeStorageChanges({
      onSettingsChange: (nextSettings) => {
        if (pendingSettingsRef.current === null) {
          setSettings(nextSettings);
        }
      },
      onDictionaryChange: setDictionary,
      onDisabledDomainsChange: setDisabledDomains,
    });
  }, []);

  const showSavedBanner = useCallback(() => {
    if (savedBannerTimerRef.current !== null) {
      window.clearTimeout(savedBannerTimerRef.current);
    }
    setSavedBanner(true);
    savedBannerTimerRef.current = window.setTimeout(() => {
      savedBannerTimerRef.current = null;
      setSavedBanner(false);
    }, 1800);
  }, []);

  const persist = useCallback(
    async (next: MscSettings) => {
      if (persistDebounceTimerRef.current !== null) {
        window.clearTimeout(persistDebounceTimerRef.current);
        persistDebounceTimerRef.current = null;
      }
      pendingSettingsRef.current = null;
      setSettings(next);
      await saveSettings(next);
      showSavedBanner();
    },
    [showSavedBanner]
  );

  const persistDebounced = useCallback(
    (next: MscSettings) => {
      setSettings(next);
      pendingSettingsRef.current = next;
      if (persistDebounceTimerRef.current !== null) {
        window.clearTimeout(persistDebounceTimerRef.current);
      }
      persistDebounceTimerRef.current = window.setTimeout(() => {
        persistDebounceTimerRef.current = null;
        const toSave = pendingSettingsRef.current;
        pendingSettingsRef.current = null;
        if (toSave) {
          void saveSettings(toSave).then(showSavedBanner);
        }
      }, 350);
    },
    [showSavedBanner]
  );

  useEffect(() => {
    return () => {
      if (savedBannerTimerRef.current !== null) {
        window.clearTimeout(savedBannerTimerRef.current);
      }
      if (cacheClearTimerRef.current !== null) {
        window.clearTimeout(cacheClearTimerRef.current);
      }
      if (persistDebounceTimerRef.current !== null) {
        window.clearTimeout(persistDebounceTimerRef.current);
        if (pendingSettingsRef.current) {
          void saveSettings(pendingSettingsRef.current);
        }
      }
    };
  }, []);

  const completeOnboarding = async (patch?: Partial<MscSettings>) => {
    setShowWelcome(false);
    await chrome.storage.local.set({ [MSC_STORAGE_KEYS.ONBOARDING_DONE]: true }).catch(() => {});
    if (patch) {
      await persist({ ...settings, ...patch });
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

  const mainRef = useRef<HTMLElement | null>(null);

  const handleAddWord = async (word: string) => {
    const next = await addWordToCustomDictionary(word);
    setDictionary(next);
    showSavedBanner();
  };

  const handleRemoveWord = async (word: string) => {
    const next = await removeWordFromCustomDictionary(word);
    setDictionary(next);
    showSavedBanner();
  };

  const handleAddDomain = async (domain: string) => {
    const cleaned = domain
      .trim()
      .replace(/^https?:\/\//i, '')
      .split('/')[0];
    if (!cleaned) return;
    const next = await setDomainDisabled(cleaned, true);
    setDisabledDomains(next);
    showSavedBanner();
  };

  const handleRemoveDomain = async (domain: string) => {
    const next = await setDomainDisabled(domain, false);
    setDisabledDomains(next);
    showSavedBanner();
  };

  const handleClearCache = async () => {
    await sendMsg({ type: 'msc:clear-cache' });
    setCacheCleared(true);
    if (cacheClearTimerRef.current !== null) {
      window.clearTimeout(cacheClearTimerRef.current);
    }
    cacheClearTimerRef.current = window.setTimeout(() => {
      cacheClearTimerRef.current = null;
      setCacheCleared(false);
    }, 2000);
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
        text: `Импорт выполнен: ${mergedDict.length} слов в словаре, ${mergedDomains.length} отключённых сайтов.`,
      });
    } catch {
      setImportStatus({
        ok: false,
        text: 'Не удалось прочитать файл. Убедитесь, что это JSON-экспорт MakeSenseCheck.',
      });
    }
  };

  const handleCopyTeamPack = async () => {
    try {
      const encoded = await encodeTeamRulesPack({
        customDictionary: dictionary,
        teamStopWords: settings.teamStopWords ?? [],
        siteTones: settings.siteTones,
        customStyleGuide: settings.customStyleGuide ?? '',
      });
      await navigator.clipboard.writeText(encoded);
      setImportStatus({
        ok: true,
        text: `Командный пакет скопирован (${encoded.length} симв.). Отправьте строку коллеге для импорта в 1 клик (API-ключи не включаются).`,
      });
    } catch {
      setImportStatus({
        ok: false,
        text: 'Не удалось скопировать командный пакет в буфер обмена.',
      });
    }
  };

  const handleImportTeamPack = async (packString: string) => {
    try {
      const pack = await decodeTeamRulesPack(packString);
      const mergedDict = Array.from(new Set([...dictionary, ...pack.customDictionary])).sort((a, b) =>
        a.localeCompare(b, 'ru')
      );
      await chrome.storage.local.set({
        [MSC_STORAGE_KEYS.CUSTOM_DICTIONARY]: mergedDict,
      });
      setDictionary(mergedDict);

      const existingStops = new Map(
        (settings.teamStopWords ?? []).map((x) => [x.word.toLowerCase(), x])
      );
      for (const st of pack.teamStopWords) {
        existingStops.set(st.word.toLowerCase(), st);
      }
      const nextSettings: MscSettings = {
        ...settings,
        teamStopWords: Array.from(existingStops.values()),
        siteTones: { ...settings.siteTones, ...pack.siteTones },
        customStyleGuide: pack.customStyleGuide || settings.customStyleGuide,
      };
      await persist(nextSettings);

      setImportStatus({
        ok: true,
        text: `Пакет правил применён. Слов в словаре: ${mergedDict.length}, стоп-слов: ${existingStops.size}, тонов по сайтам: ${Object.keys(nextSettings.siteTones).length}.`,
      });
    } catch (err) {
      setImportStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Не удалось импортировать пакет правил.',
      });
    }
  };

  if (!loaded) {
    return (
      <div className="min-h-screen bg-paper-canvas text-slate-900 dark:bg-paper-darkCanvas dark:text-slate-100">
        <header className="border-b border-line-subtle bg-paper-surface/90 backdrop-blur-md dark:border-line-darkSubtle dark:bg-paper-darkSurface/90">
          <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-3.5">
            <BrandLogo size={34} mood="thinking" framed />
            <div>
              <h1 className="text-[17px] font-semibold tracking-[-0.02em]">MakeSenseCheck</h1>
              <p className="text-xs text-slate-600 dark:text-slate-300">Настройки расширения</p>
            </div>
          </div>
        </header>
        <div
          role="status"
          className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-6 py-8 md:grid-cols-[232px_minmax(0,1fr)]"
        >
          <div className="space-y-2">
            <div className="h-10 rounded-[8px] bg-paper-soft dark:bg-paper-darkSoft" />
            <div className="h-10 rounded-[8px] bg-paper-soft dark:bg-paper-darkSoft" />
            <div className="h-10 rounded-[8px] bg-paper-soft dark:bg-paper-darkSoft" />
            <div className="h-10 rounded-[8px] bg-paper-soft dark:bg-paper-darkSoft" />
          </div>
          <div className="msc-surface space-y-4 rounded-[12px] p-5">
            <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-brand-600 dark:text-brand-400" />
              <span>Загрузка настроек…</span>
            </div>
            <div className="h-14 rounded-[8px] bg-paper-soft dark:bg-paper-darkSoft" />
            <div className="h-14 rounded-[8px] bg-paper-soft dark:bg-paper-darkSoft" />
          </div>
        </div>
      </div>
    );
  }

  const showingWelcomeHero = showWelcome && activeTab === 'providers';
  const headerMood = checkingUpdate
    ? 'thinking'
    : activeTab === 'dictionary' && importStatus && !importStatus.ok
      ? 'error'
      : savedBanner
        ? 'happy'
        : 'idle';

  return (
    <div className="min-h-screen bg-paper-canvas text-slate-900 dark:bg-paper-darkCanvas dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-line-subtle bg-paper-surface/90 backdrop-blur-md dark:border-line-darkSubtle dark:bg-paper-darkSurface/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            {showingWelcomeHero ? (
              <span className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border border-fur-ring bg-fur-soft text-fur-accent dark:border-fur-darkRing dark:bg-fur-darkSoft dark:text-fur-darkAccent">
                <QuillNibIcon className="h-5 w-5" />
              </span>
            ) : (
              <BrandLogo size={34} mood={headerMood} framed />
            )}
            <div>
              <h1 className="text-lg font-semibold tracking-[-0.02em] text-slate-900 dark:text-slate-100">
                MakeSenseCheck
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Настройки расширения
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {savedBanner && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-msc-okBorder bg-msc-okBg px-3 py-1 text-xs font-semibold text-msc-okText dark:border-msc-okDarkBorder dark:bg-msc-okDarkBg dark:text-msc-okDarkText"
              >
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                Сохранено
              </span>
            )}
            <div
              role="group"
              aria-label="Выбор темы интерфейса"
              className="inline-flex rounded-[8px] border border-line-ui bg-paper-soft p-0.5 dark:border-line-darkUi dark:bg-paper-darkSoft"
            >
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
                  aria-label={title}
                  aria-pressed={settings.theme === id}
                  onClick={() => void persist({ ...settings, theme: id })}
                  className={`msc-btn-press rounded-[8px] p-1.5 ${
                    settings.theme === id
                      ? 'bg-paper-surface text-brand-700 shadow-sm dark:bg-slate-700 dark:text-brand-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5 px-4 py-5 sm:px-6 md:grid-cols-[232px_minmax(0,1fr)] md:gap-x-8 md:py-8">
        <div className="settings-rail self-start space-y-4 md:sticky md:top-24 md:z-10">
          <nav aria-label="Разделы настроек" className="settings-nav">
            {(
              [
                { id: 'providers', label: 'Режим и ИИ', count: null, icon: EditorialAiIcon },
                { id: 'checking', label: 'Проверка и стиль', count: null, icon: Sliders },
                { id: 'dictionary', label: 'Словарь', count: dictionary.length, icon: BookOpen },
                { id: 'domains', label: 'Сайты', count: disabledDomains.length, icon: Globe },
              ] as Array<{ id: TabId; label: string; count: number | null; icon: React.ComponentType<{ className?: string }> }>
            ).map(({ id, label, count, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={activeTab === id ? 'page' : undefined}
                onClick={() => {
                  setActiveTab(id);
                  if (id !== 'dictionary') setImportStatus(null);
                  window.scrollTo(0, 0);
                  requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }));
                }}
                className={`msc-btn-press flex w-full items-center gap-2.5 rounded-[8px] px-3.5 py-2.5 text-left text-sm font-semibold ${
                  activeTab === id
                    ? 'bg-brand-600 text-brand-onLight shadow-msc-cta dark:bg-brand-400 dark:text-brand-ink'
                    : 'text-slate-700 hover:bg-paper-surface/85 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-paper-darkSurface/85'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{label}</span>
                {count !== null && (
                  <span
                    className={`ml-auto text-xs tabular-nums ${
                      activeTab === id ? 'opacity-90' : 'text-slate-500 dark:text-slate-300'
                    }`}
                  >
                    ({count})
                  </span>
                )}
              </button>
            ))}
          </nav>

          <aside className="hidden space-y-3 md:block">
            <div className="msc-surface rounded-[12px] p-3.5 text-xs text-slate-700 dark:text-slate-300">
              <div className="mb-2 font-semibold text-slate-900 dark:text-slate-100">
                Горячие клавиши
              </div>
              <dl className="space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="whitespace-nowrap">Проверка ИИ</dt>
                  <dd className="inline-flex shrink-0 items-center gap-0.5">
                    <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="whitespace-nowrap">Раскладка</dt>
                  <dd className="inline-flex shrink-0 items-center gap-0.5">
                    <kbd>Alt</kbd>+<kbd>L</kbd>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="whitespace-nowrap">Выделенное</dt>
                  <dd className="inline-flex shrink-0 items-center gap-0.5">
                    <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Y</kbd>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="whitespace-nowrap">По правкам</dt>
                  <dd className="inline-flex shrink-0 items-center gap-0.5">
                    <kbd>Alt</kbd>+<kbd>←</kbd><kbd>→</kbd>
                  </dd>
                </div>
              </dl>
            </div>

            <div className="msc-surface rounded-[12px] p-3.5 text-xs text-slate-700 dark:text-slate-300">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {currentVersion ? `Версия v${currentVersion}` : 'Версия расширения'}
                </span>
                {updateInfo?.hasUpdate && (
                  <span className="rounded-full bg-msc-okBg px-2 py-0.5 text-[11px] font-semibold text-msc-okText tabular-nums dark:bg-msc-okDarkBg dark:text-msc-okDarkText">
                    v{updateInfo.latestVersion}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void handleManualUpdateCheck()}
                className="msc-btn-press inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-[8px] border border-line-ui bg-paper-soft px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-brand-600 hover:bg-paper-surface hover:text-brand-800 disabled:opacity-60 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:hover:border-brand-400 dark:hover:bg-paper-darkSurface dark:hover:text-brand-300"
              >
                <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                {checkingUpdate ? 'Проверяем…' : 'Проверить обновления'}
              </button>
              {updateNotice && (
                <p role="status" className="mt-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                  {updateNotice}
                </p>
              )}
            </div>
          </aside>
        </div>

        <main ref={mainRef} tabIndex={-1} className="space-y-5 outline-none">
          {updateInfo?.hasUpdate && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-msc-okBorder bg-msc-okBg px-5 py-3.5 text-xs text-msc-okText dark:border-msc-okDarkBorder dark:bg-msc-okDarkBg dark:text-msc-okDarkText">
              <div className="flex items-center gap-2.5">
                <Download aria-hidden="true" className="h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">
                    Вышла версия MakeSenseCheck v{updateInfo.latestVersion}
                    {updateInfo.sizeFormatted ? ` (${updateInfo.sizeFormatted})` : ''}
                  </div>
                  <div className="mt-0.5">
                    Скачайте архив, распакуйте с заменой и нажмите «Обновить» в chrome://extensions.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={updateInfo.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="msc-btn-press inline-flex items-center gap-1 rounded-[8px] bg-brand-600 px-3 py-1.5 font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
                >
                  <Download aria-hidden="true" className="h-3.5 w-3.5" />
                  Скачать ZIP
                </a>
                <a
                  href={updateInfo.releaseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="msc-btn-press inline-flex items-center gap-1 rounded-[8px] border border-msc-okBorder bg-paper-surface px-3 py-1.5 font-semibold text-msc-okText hover:bg-paper-soft dark:border-msc-okDarkBorder dark:bg-paper-darkSurface dark:text-msc-okDarkText"
                >
                  Что нового
                  <ExternalLink aria-hidden="true" className="h-3 w-3" />
                </a>
              </div>
            </section>
          )}

          {showWelcome && activeTab === 'providers' && (
            <section className="msc-surface rounded-[12px] p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex flex-col items-start gap-4 sm:flex-row">
                  <div className="shrink-0 rounded-[12px] border border-fur-ring bg-fur-soft p-2.5 shadow-[inset_0_1px_0_rgba(255,255,245,0.85)] dark:border-fur-darkRing dark:bg-fur-darkSoft dark:shadow-none">
                    <img
                      src="/editor.webp"
                      width="72"
                      height="72"
                      alt=""
                      className="h-[72px] w-[72px] object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Выберите режим работы
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                      Орфография, пунктуация и раскладка уже работают офлайн без отправки текста.
                      Если нужны глубокая проверка смысла и перефразирование, выберите локальную
                      Ollama или подключите свой API-ключ.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void completeOnboarding({
                            offlineOnly: true,
                            cloudConsentGranted: false,
                            mode: 'manual',
                          })
                        }
                        className="msc-btn-press min-h-9 rounded-[8px] bg-brand-600 px-4 py-2 text-xs font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
                      >
                        Остаться офлайн
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('providers');
                          void completeOnboarding({
                            offlineOnly: false,
                            primaryProvider: 'ollama',
                          });
                        }}
                        className="msc-btn-press min-h-9 rounded-[8px] border border-line-ui bg-paper-soft px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-brand-600 hover:bg-paper-surface dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:hover:border-brand-400 dark:hover:bg-paper-darkSurface"
                      >
                        Настроить Ollama
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('providers');
                          void completeOnboarding({
                            offlineOnly: false,
                            primaryProvider: 'custom',
                          });
                        }}
                        className="msc-btn-press min-h-9 rounded-[8px] border border-line-ui bg-paper-soft px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-brand-600 hover:bg-paper-surface dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:hover:border-brand-400 dark:hover:bg-paper-darkSurface"
                      >
                        Подключить свой API
                      </button>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Скрыть приветствие"
                  onClick={() => void completeOnboarding()}
                  className="msc-btn-press inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-[8px] p-1.5 text-slate-600 hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {activeTab === 'providers' && (
            <ProviderSettingsSection
              settings={settings}
              onPersist={persist}
              onPersistDebounced={persistDebounced}
              sendMsg={sendMsg}
            />
          )}

          {activeTab === 'checking' && (
            <CheckingSettingsSection
              settings={settings}
              onPersist={persist}
              onPersistDebounced={persistDebounced}
              onClearCache={handleClearCache}
              cacheCleared={cacheCleared}
              onOpenProviders={() => setActiveTab('providers')}
            />
          )}

          {activeTab === 'dictionary' && (
            <DictionarySection
              dictionary={dictionary}
              settings={settings}
              onAddWord={handleAddWord}
              onRemoveWord={handleRemoveWord}
              onPersist={persist}
              onExportProfile={handleExportProfile}
              onImportProfile={handleImportProfile}
              onCopyTeamPack={handleCopyTeamPack}
              onImportTeamPack={handleImportTeamPack}
              importStatus={importStatus}
            />
          )}

          {activeTab === 'domains' && (
            <DomainsSection
              disabledDomains={disabledDomains}
              settings={settings}
              onAddDomain={handleAddDomain}
              onRemoveDomain={handleRemoveDomain}
              onPersist={persist}
            />
          )}

          {/* Mobile / 200% zoom footer info blocks (visible below md so hotkeys stay reachable) */}
          <aside className="space-y-3 md:hidden">
            <details className="msc-surface rounded-[12px] p-3.5 text-xs text-slate-700 dark:text-slate-300">
              <summary className="font-semibold text-slate-900 dark:text-slate-100">
                Горячие клавиши
              </summary>
              <dl className="mt-2.5 space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <dt>Проверка ИИ</dt>
                  <dd className="inline-flex items-center gap-0.5"><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd></dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt>Раскладка</dt>
                  <dd className="inline-flex items-center gap-0.5"><kbd>Alt</kbd>+<kbd>L</kbd></dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt>Выделенное</dt>
                  <dd className="inline-flex items-center gap-0.5"><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Y</kbd></dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt>По правкам</dt>
                  <dd className="inline-flex items-center gap-0.5"><kbd>Alt</kbd>+<kbd>←</kbd><kbd>→</kbd></dd>
                </div>
              </dl>
            </details>

            <div className="msc-surface rounded-[12px] p-3.5 text-xs text-slate-700 dark:text-slate-300">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {currentVersion ? `Версия v${currentVersion}` : 'Версия расширения'}
                </span>
                {updateInfo?.hasUpdate && (
                  <span className="rounded-full bg-msc-okBg px-2 py-0.5 text-[11px] font-semibold text-msc-okText tabular-nums dark:bg-msc-okDarkBg dark:text-msc-okDarkText">
                    v{updateInfo.latestVersion}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void handleManualUpdateCheck()}
                className="msc-btn-press inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-[8px] border border-line-ui bg-paper-soft px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-brand-600 hover:bg-paper-surface hover:text-brand-800 disabled:opacity-60 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:hover:border-brand-400 dark:hover:bg-paper-darkSurface dark:hover:text-brand-300"
              >
                <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                {checkingUpdate ? 'Проверяем…' : 'Проверить обновления'}
              </button>
              {updateNotice && (
                <p role="status" className="mt-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                  {updateNotice}
                </p>
              )}
            </div>
          </aside>
        </main>
      </div>
    </div>
  );
};
