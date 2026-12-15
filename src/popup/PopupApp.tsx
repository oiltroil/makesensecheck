import React, { useEffect, useMemo, useState } from 'react';
import {
  Settings,
  Power,
  Globe,
  ChevronDown,
  Loader2,
  AlertTriangle,
  ArrowRight,
  Copy,
  Check,
  CheckCheck,
  ShieldCheck,
  ShieldOff,
  Zap,
  Undo2,
  Download,
  X,
  Trash2,
  ClipboardPaste,
  PanelRight,
  Lock,
} from 'lucide-react';
import type {
  CheckResult,
  MscSettings,
  TextIssue,
  TextTone,
  UpdateCheckResult,
} from '../types';
import { collectCleanFixedSentences, type EditedRange } from '../core/acceptedFixes';
import type { MscMessage } from '../types/messages';
import {
  CATEGORY_META,
  DEFAULT_SETTINGS,
  PROVIDER_META,
  TONE_LABELS,
} from '../core/constants';
import {
  getDisabledDomains,
  getSettings,
  isDomainInList,
  normalizeHostname,
  setDomainDisabled,
  setSiteTone,
  subscribeStorageChanges,
  updateSettings,
} from '../core/storage';
import { isLocalOnlyProvider } from '../core/urlSafety';
import { BrandLogo } from '../shared/BrandLogo';
import { useDocumentThemeSync } from '../shared/theme';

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

function isRestrictedTabUrl(urlStr?: string): boolean {
  if (!urlStr) return false;
  return (
    /^(chrome|edge|brave|opera|vivaldi|about|devtools|chrome-extension):/i.test(urlStr) ||
    /^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(urlStr)
  );
}

export const PopupApp: React.FC = () => {
  const [settings, setSettings] = useState<MscSettings>(DEFAULT_SETTINGS);
  const [disabledDomains, setDisabledDomains] = useState<string[]>([]);
  const [currentHost, setCurrentHost] = useState<string>('');
  const [isRestrictedPage, setIsRestrictedPage] = useState(false);

  const isSidePanel =
    typeof window !== 'undefined' &&
    (window.location.search.includes('panel=1') || window.innerHeight > 640);
  const [quickCheckOpen, setQuickCheckOpen] = useState(isSidePanel);

  // Compact quick-check state (no persistent text history stored on disk)
  const [sandboxText, setSandboxText] = useState('');
  const [sandboxPrevText, setSandboxPrevText] = useState<string | null>(null);
  const [sandboxIssues, setSandboxIssues] = useState<TextIssue[]>([]);
  const [sandboxLoading, setSandboxLoading] = useState(false);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [sandboxErrorCode, setSandboxErrorCode] = useState<string | null>(null);
  const [sandboxNotice, setSandboxNotice] = useState<string | null>(null);
  const [sandboxMeta, setSandboxMeta] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);

  useDocumentThemeSync(settings.theme);

  useEffect(() => {
    Promise.all([getSettings(), getDisabledDomains()]).then(([s, d]) => {
      setSettings(s);
      setDisabledDomains(d);
    });

    sendMsg<UpdateCheckResult>({ type: 'msc:check-update', force: false })
      .then((info) => {
        if (info && typeof info.hasUpdate === 'boolean') {
          setUpdateInfo(info);
        }
      })
      .catch(() => {});

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const urlStr = tabs[0]?.url;
      if (isRestrictedTabUrl(urlStr)) {
        setIsRestrictedPage(true);
        setCurrentHost('');
        return;
      }
      setIsRestrictedPage(false);
      if (urlStr && /^https?:\/\//i.test(urlStr)) {
        try {
          setCurrentHost(normalizeHostname(new URL(urlStr).hostname));
        } catch {
          setCurrentHost('');
        }
      }
    });

    return subscribeStorageChanges({
      onSettingsChange: setSettings,
      onDisabledDomainsChange: setDisabledDomains,
    });
  }, []);

  const isCurrentSiteDisabled = useMemo(
    () => Boolean(currentHost && isDomainInList(currentHost, disabledDomains)),
    [currentHost, disabledDomains]
  );

  const activeProviderMeta = PROVIDER_META[settings.primaryProvider];
  const activeModeValue: 'offline' | 'ollama' | 'pollinations' | 'custom' | 'gemini' = settings.offlineOnly
    ? 'offline'
    : settings.primaryProvider === 'ollama' ||
        settings.primaryProvider === 'pollinations' ||
        settings.primaryProvider === 'gemini'
      ? settings.primaryProvider
      : 'custom';
  const isLocalProvider = useMemo(
    () => Boolean(settings.offlineOnly) || isLocalOnlyProvider(settings.primaryProvider, settings),
    [settings]
  );
  const providerConfigured = useMemo(() => {
    if (settings.offlineOnly) return true;
    const p = settings.primaryProvider;
    if (p === 'pollinations' || p === 'ollama' || p === 'custom') return true;
    return Boolean(settings.providers[p].apiKey.trim());
  }, [settings]);

  const handleToggleGlobal = async () => {
    const next = await updateSettings({ enabled: !settings.enabled });
    setSettings(next);
  };

  const handleToggleSite = async () => {
    if (!currentHost) return;
    const next = await setDomainDisabled(currentHost, !isCurrentSiteDisabled);
    setDisabledDomains(next);
  };

  const handleModeChange = async (mode: MscSettings['mode']) => {
    const next = await updateSettings({ mode });
    setSettings(next);
  };

  const handleAiModeChange = async (
    value: 'offline' | 'ollama' | 'pollinations' | 'custom' | 'gemini'
  ) => {
    if (value === 'offline') {
      const next = await updateSettings({ offlineOnly: true, mode: 'manual' });
      setSettings(next);
      return;
    }
    const next = await updateSettings({ offlineOnly: false, primaryProvider: value });
    setSettings(next);
  };

  const handleToneChange = async (tone: TextTone) => {
    const next = await updateSettings({ tone });
    setSettings(next);
  };

  const handleSiteToneChange = async (value: TextTone | 'default') => {
    if (!currentHost) return;
    const next = await setSiteTone(currentHost, value);
    setSettings(next);
  };

  const handleSetCloudConsent = async (granted: boolean) => {
    const next = await updateSettings({ cloudConsentGranted: granted });
    setSettings(next);
    if (granted && sandboxErrorCode === 'CONSENT_REQUIRED') {
      setSandboxError(null);
      setSandboxErrorCode(null);
    }
  };

  const runQuickCheck = async (mode: 'local' | 'deep') => {
    if (!sandboxText.trim()) return;
    setSandboxLoading(true);
    setSandboxError(null);
    setSandboxErrorCode(null);
    setSandboxNotice(null);
    setSandboxMeta(null);

    try {
      const res = await sendMsg<CheckResult>(
        mode === 'local'
          ? {
              type: 'msc:local-check',
              requestId: String(Date.now()),
              text: sandboxText,
            }
          : {
              type: 'msc:deep-check',
              requestId: String(Date.now()),
              fieldId: 'popup-sandbox',
              text: sandboxText,
              tone: settings.tone,
            }
      );

      setSandboxIssues(res.issues ?? []);

      if (res.fallbackNotice) {
        const from = PROVIDER_META[res.fallbackNotice.fromProvider].shortName;
        const to = PROVIDER_META[res.fallbackNotice.toProvider].shortName;
        setSandboxNotice(
          `${from} недоступен (${res.fallbackNotice.reason}). Использован резервный ${to}.`
        );
      }

      if (res.error) {
        setSandboxError(res.error);
        setSandboxErrorCode(res.errorCode ?? null);
      } else {
        const parts: string[] = [];
        if (res.providerUsed) {
          parts.push(PROVIDER_META[res.providerUsed].shortName);
        } else if (mode === 'local') {
          parts.push('Офлайн');
        }
        parts.push(`${res.durationMs} мс`);
        setSandboxMeta(parts.join(' · '));
      }
    } catch (err) {
      setSandboxError(
        err instanceof Error ? err.message : 'Ошибка связи с сервисом MakeSenseCheck.'
      );
    } finally {
      setSandboxLoading(false);
    }
  };

  const applySandboxFix = (issue: TextIssue, replacement: string) => {
    setSandboxPrevText(sandboxText);
    const nextText =
      sandboxText.slice(0, issue.startOffset) +
      replacement +
      sandboxText.slice(issue.endOffset);
    const delta = replacement.length - (issue.endOffset - issue.startOffset);
    const nextRemaining = sandboxIssues
      .filter((i) => i.id !== issue.id)
      .map((i) =>
        i.startOffset >= issue.endOffset
          ? { ...i, startOffset: i.startOffset + delta, endOffset: i.endOffset + delta }
          : i
      );
    setSandboxText(nextText);
    setSandboxIssues(nextRemaining);
    const cleanSentences = collectCleanFixedSentences(
      nextText,
      [{ start: issue.startOffset, end: issue.startOffset + replacement.length }],
      nextRemaining
    );
    if (cleanSentences.length > 0) {
      chrome.runtime
        .sendMessage({ type: 'msc:mark-sentences-clean', sentences: cleanSentences })
        .catch(() => {});
    }
  };

  const applyAllSandboxFixes = () => {
    const candidates = [...sandboxIssues]
      .filter((i) => i.replacements.length > 0)
      .sort((a, b) => b.startOffset - a.startOffset);
    let text = sandboxText;
    let lastStart = Infinity;
    const appliedIds = new Set<string>();
    const appliedEdits: Array<{ start: number; end: number; delta: number; repLen: number }> = [];
    for (const iss of candidates) {
      if (iss.endOffset <= lastStart) {
        const rep = iss.replacements[0];
        text = text.slice(0, iss.startOffset) + rep + text.slice(iss.endOffset);
        lastStart = iss.startOffset;
        appliedIds.add(iss.id);
        appliedEdits.push({
          start: iss.startOffset,
          end: iss.endOffset,
          delta: rep.length - (iss.endOffset - iss.startOffset),
          repLen: rep.length,
        });
      }
    }
    if (appliedIds.size > 0) {
      setSandboxPrevText(sandboxText);
    }
    const nextRemaining = sandboxIssues
      .filter((i) => !appliedIds.has(i.id))
      .map((i) => {
        let shift = 0;
        for (const edit of appliedEdits) {
          if (edit.end <= i.startOffset) shift += edit.delta;
        }
        return shift !== 0
          ? { ...i, startOffset: i.startOffset + shift, endOffset: i.endOffset + shift }
          : i;
      });
    setSandboxText(text);
    setSandboxIssues(nextRemaining);
    if (appliedEdits.length > 0) {
      const editedRanges: EditedRange[] = appliedEdits.map((edit) => {
        let shiftBefore = 0;
        for (const other of appliedEdits) {
          if (other.end <= edit.start) shiftBefore += other.delta;
        }
        const finalStart = edit.start + shiftBefore;
        return { start: finalStart, end: finalStart + edit.repLen };
      });
      const cleanSentences = collectCleanFixedSentences(text, editedRanges, nextRemaining);
      if (cleanSentences.length > 0) {
        chrome.runtime
          .sendMessage({ type: 'msc:mark-sentences-clean', sentences: cleanSentences })
          .catch(() => {});
      }
    }
  };

  const handlePasteSandbox = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) {
        setSandboxText(clip);
        setSandboxIssues([]);
        setSandboxError(null);
        setSandboxErrorCode(null);
        setSandboxNotice(null);
      }
    } catch {
      setSandboxNotice('Вставьте текст сочетанием Ctrl+V в поле ниже.');
    }
  };

  const handleCopySandbox = async () => {
    if (!sandboxText) return;
    await navigator.clipboard.writeText(sandboxText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleOpenSidePanel = () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const winId = tabs[0]?.windowId;
      if (winId === undefined) return;
      try {
        const sp = (
          chrome as unknown as {
            sidePanel?: { open?: (opts: { windowId: number }) => Promise<void> };
          }
        ).sidePanel;
        void sp?.open?.({ windowId: winId })?.then(() => window.close())?.catch(() => {});
      } catch {
        // Ignore if unsupported
      }
    });
  };

  const statusLabel = !settings.enabled
    ? 'Пауза'
    : settings.offlineOnly
      ? 'Только офлайн'
      : isLocalProvider
        ? `${activeProviderMeta.shortName} (локально)`
        : !settings.cloudConsentGranted
          ? 'Только офлайн'
          : providerConfigured
            ? activeProviderMeta.shortName
            : `${activeProviderMeta.shortName}: нужен ключ`;

  return (
    <div className="flex min-h-[280px] flex-col bg-[#F4F3EE] text-[#121715] dark:bg-[#0C1110] dark:text-[#EDF2F0]">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-[#D6D9D3] bg-white px-4 py-3 dark:border-[#24322E] dark:bg-[#141C1A]">
        <div className="flex items-center gap-2.5">
          <BrandLogo
            size={32}
            mood={
              sandboxLoading
                ? 'thinking'
                : sandboxError
                  ? 'error'
                  : sandboxIssues.length > 0
                    ? 'alert'
                    : sandboxMeta
                      ? 'happy'
                      : 'idle'
            }
          />
          <div>
            <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              MakeSenseCheck
            </h1>
            <div className="flex items-center gap-1.5 text-[11px]">
              <span
                className={`h-2 w-2 rounded-full ${
                  !settings.enabled
                    ? 'bg-slate-400'
                    : isLocalProvider || (settings.cloudConsentGranted && providerConfigured)
                      ? 'bg-emerald-500'
                      : 'bg-blue-500'
                }`}
              />
              <span className="text-slate-600 dark:text-slate-300">{statusLabel}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleGlobal}
            aria-label={settings.enabled ? 'Выключить MakeSenseCheck' : 'Включить MakeSenseCheck'}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${
              settings.enabled
                ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <Power className="h-3.5 w-3.5" aria-hidden="true" />
            {settings.enabled ? 'Вкл' : 'Выкл'}
          </button>

          <button
            type="button"
            onClick={handleOpenSidePanel}
            aria-label="Открыть в боковой панели"
            title="Открыть в боковой панели (удобно для Google Docs и Яндекс Документов)"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-blue-400"
          >
            <PanelRight className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => chrome.runtime.openOptionsPage()}
            aria-label="Открыть полные настройки"
            title="Открыть полные настройки"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-blue-400"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="flex-1 space-y-3 p-3.5">
        {/* Silent ZIP update banner */}
        {updateInfo?.hasUpdate &&
          updateInfo.dismissedVersion !== updateInfo.latestVersion && (
            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <div className="flex min-w-0 items-center gap-1.5">
                <Download className="h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span className="truncate font-semibold">
                  Доступна v{updateInfo.latestVersion}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={updateInfo.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="cursor-pointer rounded-[6px] bg-emerald-700 px-2 py-0.5 font-semibold text-white hover:bg-emerald-800"
                >
                  Скачать ZIP
                </a>
                <button
                  type="button"
                  aria-label="Скрыть уведомление об обновлении"
                  onClick={() => {
                    const ver = updateInfo.latestVersion;
                    setUpdateInfo((prev) =>
                      prev ? { ...prev, dismissedVersion: ver } : prev
                    );
                    void sendMsg({ type: 'msc:dismiss-update', version: ver }).catch(() => {});
                  }}
                  className="cursor-pointer rounded p-0.5 text-emerald-800 hover:bg-emerald-200/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

        {/* Restricted browser page status (fixes UX on chrome://extensions etc.) */}
        {isRestrictedPage && (
          <div className="flex items-start gap-2 rounded-[10px] border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
            <span>
              На служебных страницах браузера проверка в полях недоступна. Для теста текста можно использовать поле ниже.
            </span>
          </div>
        )}

        {/* Current site toggle & tone */}
        {currentHost && (
          <div className="space-y-2 rounded-[10px] border border-slate-200/80 bg-white px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Globe className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                  {currentHost}
                </span>
              </div>
              <button
                type="button"
                onClick={handleToggleSite}
                className={`shrink-0 cursor-pointer rounded-[8px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  isCurrentSiteDisabled
                    ? 'bg-blue-600 text-white hover:bg-blue-700'
                    : 'bg-slate-100 text-slate-700 hover:bg-red-50 hover:text-red-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-red-950/40 dark:hover:text-red-300'
                }`}
              >
                {isCurrentSiteDisabled ? 'Включить на сайте' : 'Отключить на сайте'}
              </button>
            </div>

            {!isCurrentSiteDisabled && (
              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                <label
                  htmlFor="msc-site-tone"
                  className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                >
                  Тон для этого сайта
                </label>
                <select
                  id="msc-site-tone"
                  value={settings.siteTones[currentHost] ?? 'default'}
                  onChange={(e) =>
                    handleSiteToneChange(e.target.value as TextTone | 'default')
                  }
                  className="w-44 cursor-pointer rounded-[8px] border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="default">
                    По умолчанию ({TONE_LABELS[settings.tone].label})
                  </option>
                  {(Object.keys(TONE_LABELS) as TextTone[]).map((toneId) => (
                    <option key={toneId} value={toneId}>
                      {TONE_LABELS[toneId].label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* Privacy / Cloud consent status */}
        <section className="rounded-[10px] border border-slate-200/80 bg-white px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
          {settings.offlineOnly ? (
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-medium">
                Режим «Только офлайн»: 0 запросов в сеть.
              </span>
            </div>
          ) : isLocalProvider ? (
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-medium">
                Локальный режим ({activeProviderMeta.shortName}): текст не уходит в сеть.
              </span>
            </div>
          ) : settings.cloudConsentGranted ? (
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-slate-200">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="truncate font-medium">
                  Отправка в {activeProviderMeta.shortName} разрешена
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleSetCloudConsent(false)}
                className="shrink-0 cursor-pointer rounded-[6px] border border-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-red-300 hover:text-red-700 dark:border-slate-700 dark:text-slate-200 dark:hover:text-red-300"
              >
                Отозвать
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-start gap-2 text-slate-700 dark:text-slate-200">
                <ShieldOff className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <span>
                  Сейчас работает только офлайн-проверка (0 запросов в сеть). Чтобы подключить облачный ИИ ({activeProviderMeta.shortName}), дайте согласие.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleSetCloudConsent(true)}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[8px] bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Разрешить отправку в {activeProviderMeta.shortName}
              </button>
            </div>
          )}
        </section>

        {/* Core controls */}
        <section className="space-y-2.5 rounded-[10px] border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="msc-popup-provider"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Режим и ИИ
            </label>
            <select
              id="msc-popup-provider"
              value={activeModeValue}
              onChange={(e) =>
                void handleAiModeChange(
                  e.target.value as 'offline' | 'ollama' | 'pollinations' | 'custom' | 'gemini'
                )
              }
              className="w-52 cursor-pointer rounded-[8px] border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="offline">Только офлайн (без сети)</option>
              <option value="ollama">Ollama (локально)</option>
              <option value="pollinations">Pollinations (бесплатное облако)</option>
              <option value="custom">
                {settings.providers.custom.label
                  ? `Свой API (${settings.providers.custom.label})`
                  : 'Свой OpenAI API'}
              </option>
              <option value="gemini">Gemini (Google API)</option>
            </select>
          </div>

          {!settings.offlineOnly && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Запуск ИИ
              </span>
              <div className="inline-flex rounded-[8px] bg-slate-100 p-0.5 dark:bg-slate-800">
                <button
                  type="button"
                  aria-pressed={settings.mode === 'manual'}
                  onClick={() => handleModeChange('manual')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    settings.mode === 'manual'
                      ? 'bg-white text-teal-800 shadow-sm dark:bg-slate-700 dark:text-teal-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  По кнопке
                </button>
                <button
                  type="button"
                  aria-pressed={settings.mode === 'auto'}
                  onClick={() => handleModeChange('auto')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    settings.mode === 'auto'
                      ? 'bg-white text-teal-800 shadow-sm dark:bg-slate-700 dark:text-teal-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  Авто
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="msc-popup-tone"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Тон текста
            </label>
            <select
              id="msc-popup-tone"
              value={settings.tone}
              onChange={(e) => handleToneChange(e.target.value as TextTone)}
              className="w-52 cursor-pointer rounded-[8px] border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {(Object.keys(TONE_LABELS) as TextTone[]).map((toneId) => (
                <option key={toneId} value={toneId}>
                  {TONE_LABELS[toneId].label}
                </option>
              ))}
            </select>
          </div>

          {!providerConfigured && (
            <button
              type="button"
              onClick={() => chrome.runtime.openOptionsPage()}
              className="flex w-full cursor-pointer items-center justify-between rounded-[8px] border border-amber-300 bg-amber-50 px-3 py-2 text-left text-[11px] font-medium text-amber-950 transition-colors hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <span>
                Укажите API-ключ {activeProviderMeta.shortName} или переключитесь на офлайн / Ollama
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </section>

        {/* Collapsible quick-check field (collapsed by default in Popup, always open in Side Panel) */}
        <section className="rounded-[10px] border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5">
            {isSidePanel ? (
              <label
                htmlFor="msc-quick-check-input"
                className="text-xs font-semibold text-slate-900 dark:text-slate-100"
              >
                Быстрая проверка текста
              </label>
            ) : (
              <button
                type="button"
                aria-expanded={quickCheckOpen}
                onClick={() => setQuickCheckOpen((v) => !v)}
                className="flex flex-1 items-center justify-between gap-2 text-left text-xs font-semibold text-slate-900 dark:text-slate-100"
              >
                <span>Быстрая проверка текста</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 text-slate-600 transition-transform dark:text-slate-300 ${
                    quickCheckOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}

            {quickCheckOpen && (
              <div className="flex items-center gap-1.5">
                {sandboxPrevText !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setSandboxText(sandboxPrevText);
                      setSandboxPrevText(null);
                    }}
                    className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] font-medium text-teal-800 hover:underline dark:text-teal-300"
                  >
                    <Undo2 className="h-3 w-3" aria-hidden="true" />
                    Назад
                  </button>
                )}
                <button
                  type="button"
                  onClick={handlePasteSandbox}
                  aria-label="Вставить из буфера обмена"
                  title="Вставить из буфера обмена"
                  className="cursor-pointer rounded p-1 text-slate-600 hover:bg-slate-100 hover:text-teal-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                {sandboxText && (
                  <>
                    <button
                      type="button"
                      onClick={handleCopySandbox}
                      aria-label="Копировать текст"
                      title="Копировать текст"
                      className="cursor-pointer rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSandboxText('');
                        setSandboxPrevText(null);
                        setSandboxIssues([]);
                        setSandboxError(null);
                        setSandboxErrorCode(null);
                        setSandboxNotice(null);
                        setSandboxMeta(null);
                      }}
                      aria-label="Очистить поле"
                      title="Очистить поле"
                      className="cursor-pointer rounded p-1 text-slate-600 hover:bg-slate-100 hover:text-red-600 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {quickCheckOpen && (
            <div className="border-t border-slate-200/80 p-3 dark:border-slate-800">
              <textarea
                id="msc-quick-check-input"
                aria-label="Текст для быстрой проверки"
                value={sandboxText}
                onChange={(e) => setSandboxText(e.target.value)}
                rows={3}
                placeholder="Вставьте русский текст для проверки (нигде не сохраняется)..."
                className="w-full resize-none rounded-[8px] border border-slate-300 bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-900 transition-colors focus:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:focus:bg-slate-800"
              />

              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={sandboxLoading || !sandboxText.trim()}
                  onClick={() => runQuickCheck('local')}
                  className="flex-1 cursor-pointer rounded-[8px] border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  Офлайн
                </button>
                <button
                  type="button"
                  disabled={sandboxLoading || !sandboxText.trim() || Boolean(settings.offlineOnly)}
                  onClick={() => runQuickCheck('deep')}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  {sandboxLoading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Проверка...
                    </>
                  ) : (
                    'Глубокая (ИИ)'
                  )}
                </button>
              </div>

          {sandboxNotice && (
            <div className="mt-2 rounded-[8px] border border-blue-200 bg-blue-50 px-2.5 py-2 text-[11px] text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
              {sandboxNotice}
            </div>
          )}

          {sandboxError && (
            <div className="mt-2 space-y-2 rounded-[8px] border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{sandboxError}</span>
              </div>
              {sandboxErrorCode === 'CONSENT_REQUIRED' && (
                <button
                  type="button"
                  onClick={() => {
                    void handleSetCloudConsent(true).then(() => runQuickCheck('deep'));
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                >
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Разрешить и проверить
                </button>
              )}
            </div>
          )}

          {sandboxMeta && !sandboxError && sandboxIssues.length === 0 && (
            <div className="mt-2.5 flex items-center justify-between rounded-[8px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              <span className="font-medium">Ошибок не найдено</span>
              <span className="text-[11px] opacity-80">{sandboxMeta}</span>
            </div>
          )}

          {sandboxIssues.length > 0 && (
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold">
                  Найдено: {sandboxIssues.length}
                  {sandboxMeta ? ` · ${sandboxMeta}` : ''}
                </span>
                {sandboxIssues.some((i) => i.replacements.length > 0) && (
                  <button
                    type="button"
                    onClick={applyAllSandboxFixes}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[6px] bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    <CheckCheck className="h-3 w-3" aria-hidden="true" />
                    Принять все
                  </button>
                )}
              </div>

              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
                {sandboxIssues.map((issue) => {
                  const meta = CATEGORY_META[issue.category];
                  return (
                    <div
                      key={issue.id}
                      className="rounded-[8px] border border-slate-200/80 bg-slate-50 p-2 text-xs dark:border-slate-700/80 dark:bg-slate-800/70"
                    >
                      <div className="mb-1 flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                          {meta.shortLabel}
                        </span>
                        <span className="ml-auto truncate text-[11px] text-slate-500 line-through dark:text-slate-400">
                          {issue.originalFragment}
                        </span>
                      </div>
                      <p className="mb-1.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                        {issue.explanation}
                      </p>
                      {issue.replacements.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {issue.replacements.map((rep, idx) => (
                            <button
                              key={`${rep}-${idx}`}
                              type="button"
                              onClick={() => applySandboxFix(issue, rep)}
                              className="cursor-pointer rounded-[6px] bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                            >
                              {rep}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                </div>
              </div>
            )}
            </div>
          )}
        </section>
      </main>

      <footer className="flex items-center justify-between border-t border-[#D6D9D3] bg-white px-4 py-2 text-[11px] text-[#404F4A] dark:border-[#24322E] dark:bg-[#141C1A] dark:text-[#B3C2BC]">
        <span title="Ctrl+Shift+E: глубокая проверка, Alt+L: раскладка, Ctrl+Shift+Y: выделенный текст">
          Ctrl+Shift+E · Alt+L
        </span>
        <button
          type="button"
          onClick={() => chrome.runtime.openOptionsPage()}
          className="cursor-pointer font-semibold text-teal-800 hover:underline dark:text-teal-300"
        >
          Все настройки
        </button>
      </footer>
    </div>
  );
};
