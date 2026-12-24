import React, { useEffect, useMemo, useState } from 'react';
import {
  Settings,
  Globe,
  Loader2,
  AlertTriangle,
  ArrowRight,
  Copy,
  Check,
  CheckCheck,
  CheckCircle2,
  ShieldCheck,
  Undo2,
  Trash2,
  ClipboardPaste,
  PanelRight,
  Lock,
  ChevronDown,
} from 'lucide-react';
import type {
  CheckResult,
  MscSettings,
  TextIssue,
  TextTone,
} from '../types';
import { applyBatchIssuesToText, applySingleIssueToText } from '../core/issueApplier';
import { chooseEdits, isBatchFixable } from '../core/issueRanges';
import { captureEditorSelection, mapEditorSelection, restoreEditorSelection, type EditorSelection } from '../content/dom/fieldAdapter';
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
import { QuillNibIcon } from '../shared/BrandIcons';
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

interface DraftSnapshot {
  text: string;
  issues: TextIssue[];
  selection?: EditorSelection;
  scrollTop: number;
}

export const PopupApp: React.FC = () => {
  const [settings, setSettings] = useState<MscSettings>(DEFAULT_SETTINGS);
  const [disabledDomains, setDisabledDomains] = useState<string[]>([]);
  const [currentHost, setCurrentHost] = useState<string>('');
  const [isRestrictedPage, setIsRestrictedPage] = useState(false);

  const isSidePanel =
    typeof window !== 'undefined' &&
    (window.location.search.includes('panel=1') || window.innerHeight > 640);

  // Compact quick-check state (no persistent text history stored on disk)
  const [sandboxText, setSandboxText] = useState('');
  const [history, setHistory] = useState<DraftSnapshot[]>([]);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const pendingView = React.useRef<Pick<DraftSnapshot, 'selection' | 'scrollTop'> | null>(null);
  const [selectedIssue, setSelectedIssue] = useState<TextIssue | null>(null);
  const copyTimer = React.useRef<number | null>(null);
  const [sandboxIssues, setSandboxIssues] = useState<TextIssue[]>([]);
  const [sandboxLoading, setSandboxLoading] = useState<'local' | 'deep' | null>(null);
  const revision = React.useRef(0);
  const [sandboxId] = useState(() => `popup-sandbox-${crypto.randomUUID()}`);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [sandboxErrorCode, setSandboxErrorCode] = useState<string | null>(null);
  const [sandboxNotice, setSandboxNotice] = useState<string | null>(null);
  const [sandboxMeta, setSandboxMeta] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [globalPrefsOpen, setGlobalPrefsOpen] = useState(false);
  const [fixFlashing, setFixFlashing] = useState(false);
  const fixFlashTimer = React.useRef<number | null>(null);

  useDocumentThemeSync(settings.theme);

  React.useLayoutEffect(() => {
    const view = pendingView.current;
    pendingView.current = null;
    const input = inputRef.current;
    if (!input || !view) return;
    input.focus({ preventScroll: true });
    restoreEditorSelection(input, view.selection);
    input.scrollTop = view.scrollTop;
  }, [sandboxText, history]);

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    if (fixFlashTimer.current !== null) window.clearTimeout(fixFlashTimer.current);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('msc-panel', isSidePanel);
    return () => {
      document.documentElement.classList.remove('msc-panel');
    };
  }, [isSidePanel]);

  useEffect(() => {
    Promise.all([getSettings(), getDisabledDomains()]).then(([s, d]) => {
      setSettings(s);
      setDisabledDomains(d);
    });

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
    if (p === 'ollama' || p === 'custom') return true;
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
      const next = await updateSettings({ offlineOnly: true });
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
    const next = await updateSettings({
      cloudConsentGranted: granted,
      ...(granted ? { offlineOnly: false } : {}),
    });
    setSettings(next);
    if (granted && sandboxErrorCode === 'CONSENT_REQUIRED') {
      setSandboxError(null);
      setSandboxErrorCode(null);
    }
  };

  const previousPrivacy = React.useRef(settings);
  useEffect(() => {
    const before = previousPrivacy.current;
    previousPrivacy.current = settings;
    if (before.allowMissingFinalPeriod !== settings.allowMissingFinalPeriod ||
        (!before.offlineOnly && settings.offlineOnly) ||
        (before.cloudConsentGranted && !settings.cloudConsentGranted)) {
      revision.current++;
      void sendMsg({ type: 'msc:cancel-check', fieldId: sandboxId }).catch(() => {});
      setSandboxLoading(null);
      setSandboxIssues([]);
      setSelectedIssue(null);
      setSandboxNotice(null);
      setSandboxMeta(null);
      setSandboxError(null);
      setSandboxErrorCode(null);
      setHistory(prev => prev.map(item => ({ ...item, issues: [] })));
    }
  }, [settings, sandboxId]);

  function editSandbox(text: string, remaining: TextIssue[] = []) {
    revision.current++;
    if (sandboxLoading === 'deep') {
      void sendMsg({ type: 'msc:cancel-check', fieldId: sandboxId }).catch(() => {});
    }
    setCopied(false);
    setSelectedIssue(null);
    setSandboxText(text);
    setSandboxIssues(remaining);
    setSandboxLoading(null);
    setSandboxMeta(null);
    setSandboxError(null);
    setSandboxErrorCode(null);
    setSandboxNotice(null);
  }

  function snapshot(): DraftSnapshot {
    const input = inputRef.current;
    return {
      text: sandboxText, issues: sandboxIssues,
      selection: input ? captureEditorSelection(input) : undefined,
      scrollTop: input?.scrollTop ?? 0,
    };
  }

  function replaceDraft(text: string) {
    if (text === sandboxText) return;
    const before = snapshot();
    setHistory(prev => [...prev.slice(-4), before]);
    pendingView.current = { scrollTop: 0, selection: { start: 0, end: 0, direction: 'none' } };
    editSandbox(text);
  }

  function undoDraft() {
    const item = history[history.length - 1];
    if (!item) return;
    setHistory(history.slice(0, -1));
    pendingView.current = item;
    editSandbox(item.text, item.issues);
  }

  const runQuickCheck = async (mode: 'local' | 'deep') => {
    if (!sandboxText.trim() || sandboxLoading || mode === 'deep' && settings.offlineOnly) return;
    const request = ++revision.current;
    setSelectedIssue(null);
    setSandboxLoading(mode);
    setSandboxIssues([]);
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
              fieldId: sandboxId,
              text: sandboxText,
              tone: settings.tone,
            }
      );

      if (request !== revision.current) return;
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
      if (request !== revision.current) return;
      setSandboxError(
        err instanceof Error ? err.message : 'Ошибка связи с сервисом MakeSenseCheck.'
      );
    } finally {
      if (request === revision.current) setSandboxLoading(null);
    }
  };

  const applySandboxFix = (issue?: TextIssue, replacement?: string) => {
    if (inputRef.current?.value !== sandboxText || sandboxLoading) return;
    if (issue && (!sandboxIssues.includes(issue) || replacement === undefined)) return;
    const res = issue && replacement !== undefined
      ? applySingleIssueToText(sandboxText, sandboxIssues, issue, replacement)
      : applyBatchIssuesToText(sandboxText, sandboxIssues);
    if (res.appliedCount === 0) return;
    const before = snapshot();
    let selection = before.selection;
    for (const edit of chooseEdits(sandboxText, issue ? [issue] : sandboxIssues.filter(isBatchFixable), replacement).keys()) {
      if (selection) selection = mapEditorSelection(selection, edit.start,
        edit.start + edit.originalFragment.length, edit.replacement.length);
    }
    pendingView.current = { scrollTop: before.scrollTop, selection };
    setHistory(prev => [...prev.slice(-4), before]);
    editSandbox(res.text, res.remainingIssues);
    setFixFlashing(false);
    if (fixFlashTimer.current !== null) window.clearTimeout(fixFlashTimer.current);
    requestAnimationFrame(() => {
      setFixFlashing(true);
      fixFlashTimer.current = window.setTimeout(() => {
        fixFlashTimer.current = null;
        setFixFlashing(false);
      }, 440);
    });
    if (res.cleanSentences.length > 0) {
      chrome.runtime
        .sendMessage({ type: 'msc:mark-sentences-clean', sentences: res.cleanSentences })
        .catch(() => {});
    }
  };

  function locateIssue(issue: TextIssue) {
    const input = inputRef.current;
    if (!input || input.value !== sandboxText) return;
    input.focus();
    input.setSelectionRange(issue.startOffset, issue.endOffset);
    setSelectedIssue(issue);
  }

  function handleDraftKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || e.shiftKey || !e.isTrusted) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) void runQuickCheck('local');
      return;
    }
    if (!e.altKey || e.ctrlKey || e.metaKey || !sandboxIssues.length) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const step = e.key === 'ArrowLeft' ? -1 : 1;
      const i = selectedIssue ? sandboxIssues.indexOf(selectedIssue) : step < 0 ? 0 : -1;
      locateIssue(sandboxIssues[(i + step + sandboxIssues.length) % sandboxIssues.length]);
    } else if (e.key === 'Enter' && selectedIssue) {
      e.preventDefault();
      if (!e.repeat && e.currentTarget.selectionStart === selectedIssue.startOffset &&
          e.currentTarget.selectionEnd === selectedIssue.endOffset) {
        applySandboxFix(selectedIssue, selectedIssue.replacements[0]);
      }
    }
  }

  const handlePasteSandbox = async () => {
    const request = revision.current;
    try {
      const clip = await navigator.clipboard.readText();
      if (clip && request === revision.current) replaceDraft(clip.replace(/\r\n?/g, '\n'));
    } catch {
      if (request === revision.current) setSandboxNotice('Вставьте текст сочетанием Ctrl+V в поле ниже.');
    }
  };

  const handleCopySandbox = async () => {
    if (!sandboxText) return;
    const request = revision.current;
    try {
      await navigator.clipboard.writeText(sandboxText);
      if (request !== revision.current) return;
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      if (request === revision.current) setSandboxNotice('Выделите текст и нажмите Ctrl+C для копирования.');
    }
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

  const needsCloudConsentStatus =
    settings.enabled && !settings.offlineOnly && !isLocalProvider && !settings.cloudConsentGranted;

  const statusLabel = !settings.enabled
    ? 'Пауза'
    : settings.offlineOnly
      ? 'Только офлайн'
      : isLocalProvider
        ? `${activeProviderMeta.shortName} (локально)`
        : !settings.cloudConsentGranted
          ? `${activeProviderMeta.shortName}: нужно согласие`
          : providerConfigured
            ? activeProviderMeta.shortName
            : `${activeProviderMeta.shortName}: нужен ключ`;

  const batchFixableCount = sandboxIssues.filter(isBatchFixable).length;

  return (
    <div className="flex min-h-screen flex-col bg-paper-canvas text-slate-900 dark:bg-paper-darkCanvas dark:text-slate-100">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-line-subtle bg-paper-surface/95 px-4 py-3 backdrop-blur-sm dark:border-line-darkSubtle dark:bg-paper-darkSurface/95">
        <div className="flex items-center gap-2.5">
          <BrandLogo
            size={34}
            framed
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
            <h1 className="text-[14.5px] font-semibold tracking-[-0.018em] text-slate-900 dark:text-slate-100">
              MakeSenseCheck
            </h1>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  !settings.enabled
                    ? 'bg-slate-400'
                    : needsCloudConsentStatus || !providerConfigured
                      ? 'bg-msc-warnBorder dark:bg-msc-punctuationDark'
                      : isLocalProvider || settings.cloudConsentGranted
                        ? 'bg-msc-clean dark:bg-msc-cleanDark'
                        : 'bg-brand-600 dark:bg-brand-400'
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
            role="switch"
            aria-checked={settings.enabled}
            title={settings.enabled ? 'Приостановить проверку' : 'Включить проверку'}
            className="power-switch"
          />

          {!isSidePanel && (
            <button
              type="button"
              onClick={handleOpenSidePanel}
              aria-label="Открыть в боковой панели"
              title="Открыть в боковой панели (удобно для Google Docs и Яндекс Документов)"
              className="msc-btn-press flex h-8 w-8 items-center justify-center rounded-[8px] border border-line-ui bg-paper-soft text-slate-600 hover:border-brand-600 hover:bg-paper-surface hover:text-brand-700 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-300 dark:hover:border-brand-400 dark:hover:bg-paper-darkSurface dark:hover:text-brand-400"
            >
              <PanelRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={() => chrome.runtime.openOptionsPage()}
            aria-label="Открыть полные настройки"
            title="Открыть полные настройки"
            className="msc-btn-press flex h-8 w-8 items-center justify-center rounded-[8px] border border-line-ui bg-paper-soft text-slate-600 hover:border-brand-600 hover:bg-paper-surface hover:text-brand-700 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-300 dark:hover:border-brand-400 dark:hover:bg-paper-darkSurface dark:hover:text-brand-400"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="flex-1 space-y-3 p-3.5">
        {/* Always-open quick-check editor */}
        <section className="quick-check msc-surface rounded-[12px]">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <label
              htmlFor="msc-quick-check-input"
              className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100"
            >
              <QuillNibIcon className="h-4 w-4 shrink-0 text-fur-accent dark:text-fur-darkAccent" />
              Быстрая проверка текста
            </label>

            <div className="flex items-center gap-1">
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={undoDraft}
                  title="Отменить последнее изменение"
                  className="msc-btn-press inline-flex min-h-7 items-center gap-1 rounded-[8px] px-2 text-[11px] font-semibold text-brand-700 hover:bg-paper-soft hover:underline dark:text-brand-300 dark:hover:bg-paper-darkSoft"
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Назад
                </button>
              )}
              <button
                type="button"
                onClick={handlePasteSandbox}
                aria-label="Вставить из буфера обмена"
                title="Вставить из буфера обмена"
                className="msc-btn-press inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] p-1.5 text-slate-600 hover:bg-paper-soft hover:text-brand-700 dark:text-slate-300 dark:hover:bg-paper-darkSoft"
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
                    className="msc-btn-press inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] p-1.5 text-slate-600 hover:bg-paper-soft dark:text-slate-300 dark:hover:bg-paper-darkSoft"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-msc-clean dark:text-msc-cleanDark" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => replaceDraft('')}
                    aria-label="Очистить поле"
                    title="Очистить поле"
                    className="msc-btn-press inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] p-1.5 text-slate-600 hover:bg-paper-soft hover:text-msc-errText dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-msc-errDarkText"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="draft-editor border-t border-line-subtle p-3.5 pt-3 dark:border-line-darkSubtle">
              <textarea
                ref={inputRef}
                id="msc-quick-check-input"
                aria-label="Текст для быстрой проверки"
                aria-describedby="msc-key-help"
                aria-keyshortcuts="Control+Enter Meta+Enter Alt+ArrowLeft Alt+ArrowRight Alt+Enter"
                value={sandboxText}
                onKeyDown={handleDraftKey}
                onSelect={(e) => {
                  if (selectedIssue && (e.currentTarget.selectionStart !== selectedIssue.startOffset ||
                      e.currentTarget.selectionEnd !== selectedIssue.endOffset)) setSelectedIssue(null);
                }}
                onChange={(e) => {
                  // A manual edit starts a new draft and invalidates every prior snapshot.
                  setHistory([]);
                  pendingView.current = null;
                  editSandbox(e.target.value);
                }}
                autoFocus={!isSidePanel}
                rows={isSidePanel ? 6 : 3}
                placeholder="Введите или вставьте текст на русском языке"
                className={`w-full resize-none rounded-[8px] border border-line-ui bg-paper-soft p-2.5 text-xs leading-relaxed text-slate-900 transition-colors focus:border-brand-600 focus:bg-paper-surface dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:focus:border-brand-400 dark:focus:bg-paper-darkSurface ${fixFlashing ? 'msc-fix-flash' : ''}`}
              />

              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(sandboxLoading) || !sandboxText.trim()}
                  onClick={() => runQuickCheck('local')}
                  className="msc-btn-press min-h-10 flex-1 rounded-[8px] bg-brand-600 px-3 py-2 text-xs font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
                >
                  {sandboxLoading === 'local' ? 'Проверяем…' : settings.offlineOnly ? 'Проверить офлайн' : 'Офлайн'}
                </button>
                {!settings.offlineOnly && (
                  <button
                    type="button"
                    disabled={Boolean(sandboxLoading) || !sandboxText.trim()}
                    onClick={() => runQuickCheck('deep')}
                    className="msc-btn-press inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 text-xs font-semibold text-slate-900 hover:border-brand-600 hover:bg-paper-surface disabled:opacity-50 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:hover:border-brand-400 dark:hover:bg-paper-darkSurface"
                  >
                    {sandboxLoading === 'deep' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        Проверка…
                      </>
                    ) : (
                      'Проверка ИИ'
                    )}
                  </button>
                )}
              </div>

          <div id="msc-key-help" className="mt-2 text-[11px] text-slate-500 dark:text-slate-300">
            {sandboxIssues.length ? 'Alt+←/→ перейти к замечанию · Alt+Enter принять' : 'Ctrl+Enter для проверки офлайн'}
          </div>
          <div className="sr-only" role="status" aria-atomic="true">
            {sandboxLoading ? 'Проверяем текст' : selectedIssue
              ? `${selectedIssue.originalFragment}. ${selectedIssue.explanation}. ${selectedIssue.replacements[0] ?? ''}`
              : sandboxIssues.length ? `Замечаний: ${sandboxIssues.length}` : sandboxMeta && 'Замечаний нет'}
          </div>
          {sandboxNotice && (
            <div role="status" className="mt-2 rounded-[8px] border border-brand-200 bg-brand-50 px-2.5 py-2 text-[11px] text-brand-900 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-200">
              {sandboxNotice}
            </div>
          )}

          {sandboxError && (
            <div className="mt-2 space-y-2 rounded-[8px] border border-msc-warnBorder bg-msc-warnBg px-2.5 py-2 text-[11px] text-msc-warnText dark:border-msc-warnDarkBorder dark:bg-msc-warnDarkBg dark:text-msc-warnDarkText">
              <div className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span role="alert">{sandboxError}</span>
              </div>
              {sandboxErrorCode === 'CONSENT_REQUIRED' && (
                <button
                  type="button"
                  onClick={() => {
                    const request = revision.current;
                    void handleSetCloudConsent(true).then(() => {
                      if (revision.current === request) void runQuickCheck('deep');
                    });
                  }}
                  className="msc-btn-press inline-flex items-center gap-1 rounded-[8px] bg-brand-600 px-2.5 py-1 text-[11px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
                >
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Разрешить и проверить
                </button>
              )}
            </div>
          )}

          {sandboxMeta && !sandboxError && sandboxIssues.length === 0 && (
            <div className="mt-2.5 flex items-center justify-between gap-2.5 rounded-[8px] border border-msc-okBorder bg-msc-okBg px-3 py-2 text-xs text-msc-okText dark:border-msc-okDarkBorder dark:bg-msc-okDarkBg dark:text-msc-okDarkText">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-msc-clean dark:text-msc-cleanDark" aria-hidden="true" />
                <div className="leading-tight">
                  <div className="font-semibold">Ошибок не найдено</div>
                  <div className="mt-0.5 text-[11px] opacity-85">Чистый лист, можно отправлять</div>
                </div>
              </div>
              <span className="shrink-0 text-[11px] tabular-nums opacity-85">{sandboxMeta}</span>
            </div>
          )}

          {sandboxIssues.length > 0 && (
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold tabular-nums">
                  Найдено: {sandboxIssues.length}
                  {sandboxMeta ? ` · ${sandboxMeta}` : ''}
                </span>
                {batchFixableCount > 0 && (
                  <button
                    type="button"
                    onClick={() => applySandboxFix()}
                    className={
                      batchFixableCount >= 2
                        ? 'msc-btn-press inline-flex min-h-8 shrink-0 items-center gap-1 rounded-[8px] border border-brand-600 px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 dark:border-brand-400 dark:text-brand-400 dark:hover:bg-brand-950'
                        : 'msc-btn-press inline-flex min-h-7 shrink-0 items-center gap-1 rounded-[8px] px-2 text-[11px] font-semibold text-slate-600 hover:bg-paper-soft hover:text-brand-700 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-brand-300'
                    }
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    {sandboxIssues.every(isBatchFixable) ? 'Принять все' : 'Исправить явные'}
                  </button>
                )}
              </div>

              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
                {sandboxIssues.map((issue) => {
                  const meta = CATEGORY_META[issue.category];
                  return (
                    <div
                      key={issue.id}
                      aria-current={selectedIssue === issue || undefined}
                      ref={selectedIssue === issue ? node => {
                        if (node?.parentElement) {
                          const list = node.parentElement;
                          const y = node.getBoundingClientRect().top - list.getBoundingClientRect().top;
                          if (y < 0 || y + node.offsetHeight > list.clientHeight) list.scrollTop += y;
                        }
                      } : undefined}
                      className="break-words rounded-[8px] border border-line-card bg-paper-soft p-2.5 text-xs transition-colors aria-[current=true]:border-brand-600 dark:border-line-darkCard dark:bg-paper-darkSoft dark:aria-[current=true]:border-brand-400"
                    >
                      <div className="mb-1 flex items-center gap-1.5">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dotClass}`} />
                        <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                          {meta.shortLabel}
                        </span>
                        <button
                          type="button"
                          aria-label={`Показать в тексте: ${issue.originalFragment}`}
                          title="Выделить в тексте"
                          onClick={() => locateIssue(issue)}
                          className="ml-auto inline-flex min-h-6 max-w-[55%] items-center truncate rounded-[8px] bg-msc-delBg/85 px-1.5 text-[11px] font-medium text-msc-errText line-through decoration-msc-spelling/80 hover:opacity-85 dark:bg-msc-delDarkBg dark:text-msc-errDarkText dark:decoration-msc-spellingDark/80"
                        >
                          {issue.originalFragment}
                        </button>
                      </div>
                      <p className="mb-1.5 text-xs leading-normal text-slate-600 dark:text-slate-300">
                        {issue.replacements.length > 0 && !isBatchFixable(issue) && (
                          <strong title="Не исправляется общей кнопкой: выберите вариант вручную">
                            На выбор ·{' '}
                          </strong>
                        )}
                        {issue.explanation}
                      </p>
                      {issue.replacements.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {issue.replacements.map((rep, idx) => (
                            <button
                              key={`${rep}-${idx}`}
                              type="button"
                              onClick={() => applySandboxFix(issue, rep)}
                              className="msc-btn-press min-h-8 rounded-[8px] bg-brand-600 px-3 py-1 text-xs font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
                            >
                              {rep || 'Удалить'}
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
        </section>

        {/* Restricted browser page status (fixes UX on chrome://extensions etc.) */}
        {isRestrictedPage && (
          <div className="flex items-start gap-2 px-1 text-xs text-slate-600 dark:text-slate-300">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-300" aria-hidden="true" />
            <span>
              На этой странице проверка доступна только в редакторе расширения.
            </span>
          </div>
        )}

        {/* Current site toggle & tone */}
        {currentHost && (
          <div className="msc-surface space-y-2 rounded-[12px] px-3.5 py-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Globe className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-300" aria-hidden="true" />
                <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                  {currentHost}
                </span>
              </div>
              <button
                type="button"
                onClick={handleToggleSite}
                className={`msc-btn-press shrink-0 rounded-[8px] px-2.5 py-1 text-[11px] font-semibold ${
                  isCurrentSiteDisabled
                    ? 'bg-brand-600 text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300'
                    : 'border border-line-ui bg-paper-soft text-slate-800 hover:border-msc-errBorder hover:bg-msc-errBg hover:text-msc-errText dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-200 dark:hover:border-msc-errDarkBorder dark:hover:bg-msc-errDarkBg dark:hover:text-msc-errDarkText'
                }`}
              >
                {isCurrentSiteDisabled ? 'Включить на сайте' : 'Отключить на сайте'}
              </button>
            </div>

            {!isCurrentSiteDisabled && (
              <div className="flex items-center justify-between gap-2 border-t border-line-subtle pt-2 dark:border-line-darkSubtle">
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
                  className="w-44 rounded-[8px] border border-line-ui bg-paper-soft px-2 py-1 text-[11px] font-medium text-slate-900 focus:border-brand-600 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:focus:border-brand-400"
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

        {/* Collapsed global AI & default tone summary */}
        <section className="msc-surface rounded-[12px]">
          <button
            type="button"
            aria-expanded={globalPrefsOpen}
            onClick={() => setGlobalPrefsOpen((prev) => !prev)}
            className="flex min-h-10 w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs"
          >
            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
              {statusLabel} · Тон: {TONE_LABELS[settings.tone].label}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-brand-700 dark:text-brand-400">
              {globalPrefsOpen ? 'Свернуть' : 'Изменить'}
              <ChevronDown
                aria-hidden="true"
                className={`h-3.5 w-3.5 transition-transform ${globalPrefsOpen ? 'rotate-180' : ''}`}
              />
            </span>
          </button>

          {globalPrefsOpen && (
            <div className="modes space-y-1 border-t border-line-subtle px-3.5 pb-2.5 dark:border-line-darkSubtle">
              <div className="flex items-center justify-between gap-2 !border-t-0">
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
                  className="w-48 rounded-[8px] border border-line-ui bg-paper-soft px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
                >
                  <option value="offline">Только офлайн</option>
                  <option value="ollama">Ollama (локально)</option>
                  <option value="pollinations">Pollinations (облако)</option>
                  <option value="custom">
                    {settings.providers.custom.label
                      ? `Свой API (${settings.providers.custom.label})`
                      : 'Свой OpenAI API'}
                  </option>
                  <option value="gemini">Gemini (Google)</option>
                </select>
              </div>

              {!settings.offlineOnly && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Запуск ИИ
                  </span>
                  <div className="inline-flex rounded-[8px] border border-line-ui bg-paper-soft p-0.5 dark:border-line-darkUi dark:bg-paper-darkSoft">
                    <button
                      type="button"
                      aria-pressed={settings.mode === 'manual'}
                      onClick={() => handleModeChange('manual')}
                      className={`inline-flex items-center rounded-[8px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        settings.mode === 'manual'
                          ? 'bg-paper-surface text-brand-700 shadow-sm dark:bg-slate-700 dark:text-brand-300'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                      }`}
                    >
                      По кнопке
                    </button>
                    <button
                      type="button"
                      aria-pressed={settings.mode === 'auto'}
                      onClick={() => handleModeChange('auto')}
                      className={`inline-flex items-center rounded-[8px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        settings.mode === 'auto'
                          ? 'bg-paper-surface text-brand-700 shadow-sm dark:bg-slate-700 dark:text-brand-300'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                      }`}
                    >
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
                  Тон по умолчанию
                </label>
                <select
                  id="msc-popup-tone"
                  value={settings.tone}
                  onChange={(e) => handleToneChange(e.target.value as TextTone)}
                  className="w-48 rounded-[8px] border border-line-ui bg-paper-soft px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
                >
                  {(Object.keys(TONE_LABELS) as TextTone[]).map((toneId) => (
                    <option key={toneId} value={toneId}>
                      {TONE_LABELS[toneId].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {!providerConfigured && (
            <div className="border-t border-line-subtle p-2.5 dark:border-line-darkSubtle">
              <button
                type="button"
                onClick={() => chrome.runtime.openOptionsPage()}
                className="msc-btn-press flex w-full items-center justify-between rounded-[8px] border border-msc-warnBorder bg-msc-warnBg px-3 py-2 text-left text-[11px] font-medium text-msc-warnText hover:opacity-95 dark:border-msc-warnDarkBorder dark:bg-msc-warnDarkBg dark:text-msc-warnDarkText"
              >
                <span>
                  Укажите API-ключ {activeProviderMeta.shortName} или переключитесь на офлайн / Ollama
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          )}
        </section>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle bg-paper-surface/90 px-4 py-2 text-[11px] text-slate-600 dark:border-line-darkSubtle dark:bg-paper-darkSurface/90 dark:text-slate-300">
        {isRestrictedPage ? (
          <span className="inline-flex items-center gap-1">
            <kbd>Ctrl</kbd>+<kbd>Enter</kbd> <span className="ml-0.5">проверить здесь</span>
          </span>
        ) : (
          <>
            <span className="inline-flex items-center gap-1">
              <kbd>Alt</kbd>+<kbd>L</kbd> <span className="ml-0.5">раскладка</span>
            </span>
            {!settings.offlineOnly && (
              <span className="inline-flex items-center gap-1">
                <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> <span className="ml-0.5">ИИ</span>
              </span>
            )}
          </>
        )}
      </footer>
    </div>
  );
};
