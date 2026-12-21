import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  Moon,
  RefreshCw,
  Shield,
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
  const persistDebounceTimerRef = useRef<number | null>(null);
  const pendingSettingsRef = useRef<MscSettings | null>(null);

  const currentVersion = (() => {
    try {
      return chrome.runtime.getManifest().version || '2.3.1';
    } catch {
      return '2.3.1';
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

  const handleAddWord = async (word: string) => {
    const next = await addWordToCustomDictionary(word);
    setDictionary(next);
  };

  const handleRemoveWord = async (word: string) => {
    const next = await removeWordFromCustomDictionary(word);
    setDictionary(next);
  };

  const handleAddDomain = async (domain: string) => {
    const cleaned = domain
      .trim()
      .replace(/^https?:\/\//i, '')
      .split('/')[0];
    if (!cleaned) return;
    const next = await setDomainDisabled(cleaned, true);
    setDisabledDomains(next);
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
        text: `Пакет правил применён. Слов в словаре — ${mergedDict.length}, стоп-слов — ${existingStops.size}, тонов — ${Object.keys(nextSettings.siteTones).length}.`,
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
      <div className="flex min-h-screen items-center justify-center bg-[#F5F4EB] text-[#414530] dark:bg-[#14170E] dark:text-[#D3D4BE]">
        <div className="flex items-center gap-2 text-sm">
          <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-[#535E32] dark:text-[#BBC982]" />
          <span>Загрузка настроек...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F4EB] text-[#202216] dark:bg-[#14170E] dark:text-[#F4F3E2]">
      <header className="sticky top-0 z-20 border-b border-[#BCBDAC] bg-white dark:border-[#484E38] dark:bg-[#22261A]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <BrandLogo size={36} />
            <div>
              <h1 className="text-lg font-bold uppercase tracking-tighter text-slate-900 dark:text-slate-100">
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
                className="inline-flex items-center gap-1 rounded-[3px] bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              >
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                Сохранено
              </span>
            )}
            <div
              role="group"
              aria-label="Выбор темы интерфейса"
              className="inline-flex rounded-[3px] border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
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
                  className={`rounded-md p-1.5 transition-colors ${
                    settings.theme === id
                      ? 'bg-white text-brand-700 shadow-sm dark:bg-slate-700 dark:text-brand-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-4 py-4 sm:px-6 md:grid-cols-[226px_minmax(0,1fr)] md:gap-x-8 md:py-8 md:grid-rows-[auto_1fr]">
        <nav aria-label="Разделы настроек" className="settings-nav self-start md:sticky md:top-24 md:z-10">
          {(
            [
              { id: 'providers', label: 'Режим и ИИ', icon: Cpu },
              { id: 'checking', label: 'Проверка и стиль', icon: Sliders },
              { id: 'dictionary', label: `Словарь (${dictionary.length})`, icon: BookOpen },
              { id: 'domains', label: `Сайты (${disabledDomains.length})`, icon: Globe },
            ] as Array<{ id: TabId; label: string; icon: typeof Cpu }>
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => {
                setActiveTab(id);
                window.scrollTo(0, 0);
              }}
              className={`flex w-full items-center gap-2.5 rounded-[3px] px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                activeTab === id
                  ? 'bg-brand-600 text-white dark:bg-brand-400 dark:text-[#171A0D]'
                  : 'text-slate-700 hover:bg-white hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-900'
              }`}
            >
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </nav>

        <main className="space-y-5 md:col-start-2 md:row-start-1 md:row-span-2">
          {updateInfo?.hasUpdate && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-emerald-300 bg-emerald-50 px-5 py-3.5 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
              <div className="flex items-center gap-2.5">
                <Download aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                <div>
                  <div className="font-bold">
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
                  className="inline-flex items-center gap-1 rounded-[3px] bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
                >
                  <Download aria-hidden="true" className="h-3.5 w-3.5" />
                  Скачать ZIP
                </a>
                <a
                  href={updateInfo.releaseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-[3px] border border-emerald-400 bg-white px-3 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"
                >
                  Что нового
                  <ExternalLink aria-hidden="true" className="h-3 w-3" />
                </a>
              </div>
            </section>
          )}

          {showWelcome && activeTab === 'providers' && (
            <section className="welcome p-6">
              <div className="mb-2 flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img src="/editor.webp" width="130" height="130" alt="" />
                  <h2 className="text-base font-bold">Первая правка</h2>
                </div>
                <button
                  type="button"
                  aria-label="Скрыть приветствие"
                  onClick={() => void completeOnboarding()}
                  className="rounded-[3px] p-1.5 text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p className="mb-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                Нажмите на подчёркнутое слово в письме или чате, чтобы выбрать замену. Проверка работает офлайн. Если разрешите Pollinations, текст для ИИ-проверки отправится в облако.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void completeOnboarding({
                      offlineOnly: true,
                      cloudConsentGranted: false,
                      mode: 'manual',
                    })
                  }
                  className="rounded-[3px] bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700 dark:bg-brand-400 dark:text-[#171A0D] dark:hover:bg-brand-300"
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
                  className="rounded-[3px] border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  Настроить Ollama
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('providers');
                    void completeOnboarding({
                      offlineOnly: false,
                      primaryProvider: 'pollinations',
                      cloudConsentGranted: true,
                    });
                  }}
                  className="rounded-[3px] border border-brand-300 bg-white px-3.5 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-50 dark:border-brand-700 dark:bg-slate-900 dark:text-brand-300 dark:hover:bg-slate-800"
                >
                  Разрешить Pollinations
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
        </main>

        <aside className="settings-info self-start md:col-start-1 md:row-start-2">
          <div className="mt-5 rounded-[3px] border border-slate-200 bg-white p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <div className="mb-1 flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100">
              <Shield aria-hidden="true" className="h-3.5 w-3.5 text-brand-700 dark:text-brand-400" />
              Приватность по умолчанию
            </div>
            <p className="leading-relaxed">
              Орфография и базовая пунктуация работают офлайн. Облачный ИИ включается только после
              вашего согласия.
            </p>
          </div>

          <div className="mt-3 rounded-[3px] border border-slate-200 bg-white p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-bold text-slate-900 dark:text-slate-100">
                Версия v{currentVersion}
              </span>
              {updateInfo?.hasUpdate && (
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                  v{updateInfo.latestVersion}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => void handleManualUpdateCheck()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-[3px] border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-brand-600 hover:text-brand-800 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:text-brand-300"
            >
              <RefreshCw aria-hidden="true" className={`h-3 w-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
              {checkingUpdate ? 'Проверяем...' : 'Проверить обновления'}
            </button>
            {updateNotice && (
              <p role="status" className="mt-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                {updateNotice}
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
