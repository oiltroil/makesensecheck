import React, { useEffect, useMemo, useState } from 'react';
import {
  Settings,
  Power,
  Globe,
  Sparkles,
  Loader2,
  AlertTriangle,
  ArrowRight,
  Copy,
  Check,
  CheckCheck,
  Wand2,
  ShieldCheck,
  Zap,
  Undo2,
  Download,
  X,
  ListTree,
  Share2,
  BookOpen,
  History,
  Trash2,
  Volume2,
  Square,
  ClipboardPaste,
  Type,
  Feather,
  Send,
  ImageDown,
  PanelRight,
} from 'lucide-react';
import type {
  CheckHistoryEntry,
  CheckResult,
  MscSettings,
  ParaphraseResult,
  ProviderId,
  StructureAnalysisResult,
  TextIssue,
  TextTone,
  UpdateCheckResult,
  WeeklyStats,
} from '../types';
import type { MscMessage } from '../types/messages';
import {
  CATEGORY_META,
  DEFAULT_SETTINGS,
  PROVIDER_META,
  PROVIDER_ORDER,
  TONE_LABELS,
} from '../core/constants';
import { getRuleCardForIssue } from '../core/ruleHandbook';
import {
  appendCheckHistory,
  clearCheckHistory,
  createEmptyWeeklyStats,
  getCheckHistory,
  getDisabledDomains,
  getSettings,
  getWeeklyStats,
  isDomainInList,
  normalizeHostname,
  recordWeeklyFixes,
  removeCheckHistoryItem,
  setDomainDisabled,
  setSiteTone,
  subscribeStorageChanges,
  updateSettings,
} from '../core/storage';
import { computeTextStatistics } from '../core/textStats';
import { detectHarshToneOffline } from '../core/editorialRules';
import { applyRussianTypograf } from '../core/typographyRules';
import { BrandLogo } from '../shared/BrandLogo';
import { generateWeeklySharePng } from '../shared/shareCard';
import { isRussianSpeechSupported, speakRussianText, stopRussianSpeech } from '../shared/speech';
import { useDocumentThemeSync } from '../shared/theme';

const SAMPLE_RUSSIAN_TEXT =
  'Подъезжая к станции, у меня слетела шляпа и я быстро помчался бегом назад. В рамках данного мероприятия нам необходимо осуществить проверку документа с целью выявления возможных опечаток и ошыбок.';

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

export const PopupApp: React.FC = () => {
  const [settings, setSettings] = useState<MscSettings>(DEFAULT_SETTINGS);
  const [disabledDomains, setDisabledDomains] = useState<string[]>([]);
  const [currentHost, setCurrentHost] = useState<string>('');

  // Mini-sandbox state
  const [sandboxText, setSandboxText] = useState('');
  const [sandboxPrevText, setSandboxPrevText] = useState<string | null>(null);
  const [sandboxIssues, setSandboxIssues] = useState<TextIssue[]>([]);
  const [sandboxLoading, setSandboxLoading] = useState(false);
  const [sandboxAction, setSandboxAction] = useState<'check' | 'humanize' | 'structure' | null>(null);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [sandboxNotice, setSandboxNotice] = useState<string | null>(null);
  const [sandboxStructure, setSandboxStructure] = useState<StructureAnalysisResult | null>(null);
  const [sandboxMeta, setSandboxMeta] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sharedCopied, setSharedCopied] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [weeklyStats, setWeeklyStats] = useState<WeeklyStats>(() => createEmptyWeeklyStats());
  const [sandboxView, setSandboxView] = useState<'list' | 'diff'>('list');
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showTgPreview, setShowTgPreview] = useState(false);
  const [cardShared, setCardShared] = useState(false);
  const [historyItems, setHistoryItems] = useState<CheckHistoryEntry[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useDocumentThemeSync(settings.theme);

  useEffect(() => {
    Promise.all([getSettings(), getDisabledDomains(), getWeeklyStats(), getCheckHistory()]).then(
      ([s, d, w, h]) => {
        setSettings(s);
        setDisabledDomains(d);
        setWeeklyStats(w);
        setHistoryItems(h);
      }
    );

    return () => {
      stopRussianSpeech();
    };
  }, []);

  useEffect(() => {

    sendMsg<UpdateCheckResult>({ type: 'msc:check-update', force: false })
      .then((info) => {
        if (info && typeof info.hasUpdate === 'boolean') {
          setUpdateInfo(info);
        }
      })
      .catch(() => {});

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const urlStr = tabs[0]?.url;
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
      onWeeklyStatsChange: setWeeklyStats,
    });
  }, []);

  const isCurrentSiteDisabled = useMemo(
    () => Boolean(currentHost && isDomainInList(currentHost, disabledDomains)),
    [currentHost, disabledDomains]
  );

  const activeProviderMeta = PROVIDER_META[settings.primaryProvider];
  const providerConfigured = useMemo(() => {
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

  const handleProviderChange = async (primaryProvider: ProviderId) => {
    const next = await updateSettings({ primaryProvider });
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

  const applyAllSandboxFixes = () => {
    const candidates = [...sandboxIssues]
      .filter((i) => i.replacements.length > 0)
      .sort((a, b) => b.startOffset - a.startOffset);
    let text = sandboxText;
    let lastStart = Infinity;
    const appliedIds = new Set<string>();
    for (const iss of candidates) {
      if (iss.endOffset <= lastStart) {
        text =
          text.slice(0, iss.startOffset) +
          iss.replacements[0] +
          text.slice(iss.endOffset);
        lastStart = iss.startOffset;
        appliedIds.add(iss.id);
      }
    }
    const remaining = sandboxIssues.filter((i) => !appliedIds.has(i.id));
    if (appliedIds.size > 0) {
      setSandboxPrevText(sandboxText);
      const cats = sandboxIssues
        .filter((i) => appliedIds.has(i.id))
        .map((i) => i.category);
      void recordWeeklyFixes(cats, remaining.length === 0, sandboxText.length).catch(() => {});
    }
    setSandboxText(text);
    setSandboxIssues(remaining);
  };

  const sandboxStats = useMemo(
    () => computeTextStatistics(sandboxText, sandboxIssues),
    [sandboxText, sandboxIssues]
  );

  const inlineDiffSegments = useMemo(() => {
    if (!sandboxText || sandboxIssues.length === 0) return [];
    const sorted = [...sandboxIssues]
      .filter((i) => i.replacements.length > 0 && i.startOffset >= 0 && i.endOffset <= sandboxText.length)
      .sort((a, b) => a.startOffset - b.startOffset);
    const segments: Array<
      | { kind: 'plain'; text: string }
      | { kind: 'change'; issue: TextIssue; original: string; replacement: string }
    > = [];
    let cursor = 0;
    for (const iss of sorted) {
      if (iss.startOffset < cursor) continue;
      if (iss.startOffset > cursor) {
        segments.push({ kind: 'plain', text: sandboxText.slice(cursor, iss.startOffset) });
      }
      segments.push({
        kind: 'change',
        issue: iss,
        original: sandboxText.slice(iss.startOffset, iss.endOffset),
        replacement: iss.replacements[0],
      });
      cursor = iss.endOffset;
    }
    if (cursor < sandboxText.length) {
      segments.push({ kind: 'plain', text: sandboxText.slice(cursor) });
    }
    return segments;
  }, [sandboxText, sandboxIssues]);

  const handlePasteSandbox = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) {
        setSandboxText(clip);
        setSandboxIssues([]);
        setSandboxError(null);
        setSandboxNotice(null);
        setShowHistory(false);
      }
    } catch {
      setSandboxNotice('Вставьте текст сочетанием Ctrl+V в поле ниже.');
    }
  };

  const handleToggleSpeech = () => {
    if (isSpeaking) {
      stopRussianSpeech();
      setIsSpeaking(false);
      return;
    }
    const ok = speakRussianText(sandboxText, () => setIsSpeaking(false));
    if (ok) setIsSpeaking(true);
  };

  const guineaRank = useMemo(() => {
    const score = weeklyStats.fixesApplied * 40 + (weeklyStats.charsChecked ?? 0);
    if (score >= 10000) return { label: 'Мастер слова', next: 10000, pct: 100 };
    if (score >= 3000) return { label: 'Корректор', next: 10000, pct: Math.round((score / 10000) * 100) };
    if (score >= 800) return { label: 'Редактор', next: 3000, pct: Math.round((score / 3000) * 100) };
    return { label: 'Начальный уровень', next: 800, pct: Math.min(100, Math.round((score / 800) * 100)) };
  }, [weeklyStats]);

  const runSandboxCheck = async (mode: 'local' | 'deep') => {
    if (!sandboxText.trim()) return;
    setSandboxLoading(true);
    setSandboxAction('check');
    setSandboxError(null);
    setSandboxNotice(null);
    setSandboxMeta(null);
    setSandboxStructure(null);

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

      const foundIssues = res.issues ?? [];
      setSandboxIssues(foundIssues);
      void recordWeeklyFixes([], foundIssues.length === 0 && !res.error, sandboxText.length).catch(() => {});
      void appendCheckHistory({
        originalText: sandboxText,
        issuesCount: foundIssues.length,
        mode,
      })
        .then(setHistoryItems)
        .catch(() => {});

      if (res.fallbackNotice) {
        const from = PROVIDER_META[res.fallbackNotice.fromProvider].shortName;
        const to = PROVIDER_META[res.fallbackNotice.toProvider].shortName;
        setSandboxNotice(
          `${from} недоступен (${res.fallbackNotice.reason}). Использован резервный ${to}.`
        );
      }

      if (res.error) {
        setSandboxError(res.error);
      } else {
        const parts: string[] = [];
        if (res.providerUsed) {
          parts.push(PROVIDER_META[res.providerUsed].shortName);
        } else if (mode === 'local') {
          parts.push('Офлайн-словарь');
        }
        parts.push(`${res.durationMs} мс`);
        if (typeof res.cachedSentences === 'number' && res.cachedSentences > 0) {
          parts.push(`из кэша: ${res.cachedSentences}`);
        }
        setSandboxMeta(parts.join(' · '));
      }
    } catch (err) {
      setSandboxError(
        err instanceof Error ? err.message : 'Ошибка связи с сервисом MakeSenseCheck.'
      );
    } finally {
      setSandboxLoading(false);
      setSandboxAction(null);
    }
  };

  const runSandboxHumanize = async () => {
    if (!sandboxText.trim()) return;
    setSandboxLoading(true);
    setSandboxAction('humanize');
    setSandboxError(null);
    setSandboxNotice(null);
    setSandboxMeta(null);
    setSandboxStructure(null);

    try {
      const res = await sendMsg<ParaphraseResult>({
        type: 'msc:paraphrase',
        requestId: String(Date.now()),
        text: sandboxText,
        style: 'humanize',
      });

      if (res.fallbackNotice) {
        const from = PROVIDER_META[res.fallbackNotice.fromProvider].shortName;
        const to = PROVIDER_META[res.fallbackNotice.toProvider].shortName;
        setSandboxNotice(
          `${from} недоступен (${res.fallbackNotice.reason}). Использован резервный ${to}.`
        );
      }

      if (res.error || !res.rewritten.trim()) {
        setSandboxError(res.error ?? 'Не удалось очеловечить текст.');
        return;
      }

      setSandboxPrevText(sandboxText);
      setSandboxText(res.rewritten);
      setSandboxIssues([]);
      setSandboxNotice(
        res.notes ? `Humanizer: ${res.notes}` : 'Текст переписан в естественном стиле (Humanizer).'
      );
    } catch (err) {
      setSandboxError(
        err instanceof Error ? err.message : 'Ошибка связи с сервисом MakeSenseCheck.'
      );
    } finally {
      setSandboxLoading(false);
      setSandboxAction(null);
    }
  };

  const runSandboxStructure = async () => {
    if (!sandboxText.trim()) return;
    setSandboxLoading(true);
    setSandboxAction('structure');
    setSandboxError(null);
    setSandboxNotice(null);
    setSandboxMeta(null);
    setSandboxStructure(null);

    try {
      const res = await sendMsg<StructureAnalysisResult>({
        type: 'msc:analyze-structure',
        requestId: String(Date.now()),
        text: sandboxText,
        tone: settings.tone,
      });

      if (res.fallbackNotice) {
        const from = PROVIDER_META[res.fallbackNotice.fromProvider].shortName;
        const to = PROVIDER_META[res.fallbackNotice.toProvider].shortName;
        setSandboxNotice(
          `${from} недоступен (${res.fallbackNotice.reason}). Использован резервный ${to}.`
        );
      }

      if (res.error || !res.restructured.trim()) {
        setSandboxError(res.error ?? 'Не удалось разобрать структуру текста.');
        return;
      }

      setSandboxPrevText(sandboxText);
      setSandboxText(res.restructured);
      setSandboxIssues([]);
      setSandboxStructure(res);
    } catch (err) {
      setSandboxError(
        err instanceof Error ? err.message : 'Ошибка связи с сервисом MakeSenseCheck.'
      );
    } finally {
      setSandboxLoading(false);
      setSandboxAction(null);
    }
  };

  const applySandboxFix = (issue: TextIssue, replacement: string) => {
    const nextText =
      sandboxText.slice(0, issue.startOffset) +
      replacement +
      sandboxText.slice(issue.endOffset);
    const delta = replacement.length - (issue.endOffset - issue.startOffset);
    const remaining = sandboxIssues.filter((i) => i.id !== issue.id);
    void recordWeeklyFixes([issue.category], remaining.length === 0).catch(() => {});
    setSandboxText(nextText);
    setSandboxIssues(
      remaining.map((i) =>
        i.startOffset >= issue.endOffset
          ? { ...i, startOffset: i.startOffset + delta, endOffset: i.endOffset + delta }
          : i
      )
    );
  };

  const handleShareWeekly = async () => {
    const shareText =
      weeklyStats.fixesApplied > 0
        ? `Морской свинке нужна компания, а тексту — второй взгляд. За эту неделю MakeSenseCheck поймал у меня ${weeklyStats.fixesApplied} правок в браузере: https://oiltroil.github.io/makesensecheck/`
        : 'Морской свинке нужна компания, а тексту — второй взгляд. Проверяю русский текст прямо в браузере с MakeSenseCheck: https://oiltroil.github.io/makesensecheck/';
    try {
      await navigator.clipboard.writeText(shareText);
      setSharedCopied(true);
      setTimeout(() => setSharedCopied(false), 1800);
    } catch {
      // Clipboard denied
    }
  };

  const handleShareWeeklyPng = async () => {
    const blob = await generateWeeklySharePng(weeklyStats, guineaRank.label);
    if (!blob) return;
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCardShared(true);
        setTimeout(() => setCardShared(false), 2000);
        return;
      }
    } catch {
      // Fall back to PNG download
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `makesensecheck-${weeklyStats.weekKey}.png`;
    a.click();
    URL.revokeObjectURL(url);
    setCardShared(true);
    setTimeout(() => setCardShared(false), 2000);
  };

  const handleApplyTypografSandbox = () => {
    if (!sandboxText.trim()) return;
    const formatted = applyRussianTypograf(sandboxText, {
      enableAutoDash: settings.enableAutoDash ?? true,
      addNbsp: true,
    });
    if (formatted !== sandboxText) {
      setSandboxPrevText(sandboxText);
      setSandboxText(formatted);
      setSandboxNotice('Русский Типограф применён (ёлочки, тире, неразрывные пробелы).');
    } else {
      setSandboxNotice('Типографика уже в порядке.');
    }
  };

  const runSandboxSoften = async () => {
    if (!sandboxText.trim()) return;
    setSandboxLoading(true);
    setSandboxAction('humanize');
    setSandboxError(null);
    setSandboxNotice(null);
    try {
      const res = await sendMsg<ParaphraseResult>({
        type: 'msc:paraphrase',
        requestId: String(Date.now()),
        text: sandboxText,
        style: 'soften',
      });
      if (res.error || !res.rewritten.trim()) {
        setSandboxError(res.error ?? 'Не удалось смягчить тон.');
        return;
      }
      setSandboxPrevText(sandboxText);
      setSandboxText(res.rewritten);
      setSandboxIssues([]);
      setSandboxNotice(res.notes ? `Анти-токсик: ${res.notes}` : 'Тон смягчён с сохранением фактов.');
    } catch (err) {
      setSandboxError(err instanceof Error ? err.message : 'Ошибка связи с MakeSenseCheck.');
    } finally {
      setSandboxLoading(false);
      setSandboxAction(null);
    }
  };

  const handleOpenSidePanel = () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const winId = tabs[0]?.windowId;
      if (winId === undefined) return;
      try {
        const sp = (chrome as unknown as { sidePanel?: { open?: (opts: { windowId: number }) => Promise<void> } }).sidePanel;
        void sp?.open?.({ windowId: winId })?.then(() => window.close())?.catch(() => {});
      } catch {
        // Ignore if unsupported
      }
    });
  };

  const sandboxHarshTone = useMemo(() => detectHarshToneOffline(sandboxText), [sandboxText]);

  const handleCopySandbox = async () => {
    if (!sandboxText) return;
    await navigator.clipboard.writeText(sandboxText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex min-h-[520px] flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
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
                    : sandboxMeta || sandboxStructure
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
                    : providerConfigured
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
                }`}
              />
              <span className="text-slate-500 dark:text-slate-400">
                {!settings.enabled
                  ? 'Пауза'
                  : providerConfigured
                    ? activeProviderMeta.shortName
                    : `${activeProviderMeta.shortName}: нужен ключ`}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleGlobal}
            title={settings.enabled ? 'Выключить MakeSenseCheck' : 'Включить MakeSenseCheck'}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${
              settings.enabled
                ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400'
                : 'bg-slate-200 text-slate-600 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            {settings.enabled ? 'Вкл' : 'Выкл'}
          </button>

          <button
            type="button"
            onClick={handleOpenSidePanel}
            title="Открыть в боковой панели (удобно для Google Docs и Яндекс Документов)"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-blue-400"
          >
            <PanelRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => chrome.runtime.openOptionsPage()}
            title="Открыть полные настройки"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-blue-400"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 space-y-3 p-3.5">
        {/* Silent update banner (shown only when a newer release exists and is not dismissed) */}
        {updateInfo?.hasUpdate &&
          updateInfo.dismissedVersion !== updateInfo.latestVersion && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <div className="flex items-center gap-1.5 min-w-0">
                <Download className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="truncate font-semibold">
                  Доступна v{updateInfo.latestVersion}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={updateInfo.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg bg-emerald-600 px-2 py-0.5 font-semibold text-white hover:bg-emerald-700"
                >
                  Скачать ZIP
                </a>
                <a
                  href={updateInfo.releaseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline hover:text-emerald-700 dark:hover:text-emerald-100"
                >
                  Что нового
                </a>
                <button
                  type="button"
                  title="Скрыть уведомление для этой версии"
                  onClick={() => {
                    const ver = updateInfo.latestVersion;
                    setUpdateInfo((prev) =>
                      prev ? { ...prev, dismissedVersion: ver } : prev
                    );
                    void sendMsg({ type: 'msc:dismiss-update', version: ver }).catch(() => {});
                  }}
                  className="rounded p-0.5 text-emerald-700/70 hover:bg-emerald-200/60 hover:text-emerald-900 dark:text-emerald-300/70 dark:hover:bg-emerald-900/60"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

        {/* Site toggle & per-site tone */}
        {currentHost && (
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                  {currentHost}
                </span>
              </div>
              <button
                type="button"
                onClick={handleToggleSite}
                className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  isCurrentSiteDisabled
                    ? 'bg-blue-600 text-white hover:bg-blue-700'
                    : 'bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-red-950/40 dark:hover:text-red-400'
                }`}
              >
                {isCurrentSiteDisabled ? 'Включить на сайте' : 'Отключить на этом сайте'}
              </button>
            </div>

            {!isCurrentSiteDisabled && (
              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                <label
                  htmlFor="msc-site-tone"
                  className="text-[11px] font-medium text-slate-500 dark:text-slate-400"
                >
                  Тон для этого сайта
                </label>
                <select
                  id="msc-site-tone"
                  value={settings.siteTones[currentHost] ?? 'default'}
                  onChange={(e) =>
                    handleSiteToneChange(e.target.value as TextTone | 'default')
                  }
                  className="w-44 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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

        {/* Quick controls grid */}
        <section className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          {/* Mode */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Режим проверки
            </span>
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => handleModeChange('auto')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all ${
                  settings.mode === 'auto'
                    ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                <Zap className="h-3 w-3" />
                Авто
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('manual')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all ${
                  settings.mode === 'manual'
                    ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                <ShieldCheck className="h-3 w-3" />
                По кнопке
              </button>
            </div>
          </div>

          {/* Provider */}
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="msc-popup-provider"
              className="text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Провайдер ИИ
            </label>
            <select
              id="msc-popup-provider"
              value={settings.primaryProvider}
              onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
              className="w-48 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {PROVIDER_ORDER.map((id) => (
                <option key={id} value={id}>
                  {PROVIDER_META[id].name}
                  {PROVIDER_META[id].vpnRequired ? ' · VPN' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Tone */}
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="msc-popup-tone"
              className="text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Тон текста
            </label>
            <select
              id="msc-popup-tone"
              value={settings.tone}
              onChange={(e) => handleToneChange(e.target.value as TextTone)}
              className="w-48 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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
              className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-left text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
            >
              <span>Настройте бесплатный ключ {activeProviderMeta.shortName} или выберите Pollinations (без ключа)</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          )}
        </section>

        {/* Mini-sandbox */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <Wand2 className="h-3.5 w-3.5 text-blue-500" />
                Мини-песочница
              </span>
              <button
                type="button"
                onClick={() => setShowHistory((p) => !p)}
                title="Локальная история проверок (хранится только в браузере)"
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold transition-colors ${
                  showHistory
                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'bg-slate-100 text-slate-500 hover:text-slate-800 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                <History className="h-3 w-3" />
                История{historyItems.length > 0 ? ` (${historyItems.length})` : ''}
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              {sandboxPrevText !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setSandboxText(sandboxPrevText);
                    setSandboxPrevText(null);
                    setSandboxNotice(null);
                  }}
                  title="Вернуть исходный текст"
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-violet-600 hover:underline dark:text-violet-400"
                >
                  <Undo2 className="h-3 w-3" />
                  Назад
                </button>
              )}
              <button
                type="button"
                onClick={handlePasteSandbox}
                title="Вставить из буфера обмена"
                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
              >
                <ClipboardPaste className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setSandboxText(SAMPLE_RUSSIAN_TEXT);
                  setSandboxPrevText(null);
                  setSandboxIssues([]);
                  setSandboxError(null);
                  setSandboxNotice(null);
                  setShowHistory(false);
                }}
                className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                Пример
              </button>
              {sandboxText && isRussianSpeechSupported() && (
                <button
                  type="button"
                  onClick={handleToggleSpeech}
                  title={isSpeaking ? 'Остановить озвучку' : 'Послушать текст'}
                  className={`inline-flex items-center text-[11px] ${
                    isSpeaking
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  {isSpeaking ? <Square className="h-3 w-3" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
              )}
              {sandboxText && (
                <>
                  <button
                    type="button"
                    onClick={handleCopySandbox}
                    title="Копировать текст"
                    className="inline-flex items-center text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopRussianSpeech();
                      setIsSpeaking(false);
                      setSandboxText('');
                      setSandboxPrevText(null);
                      setSandboxIssues([]);
                      setSandboxError(null);
                      setSandboxNotice(null);
                      setSandboxMeta(null);
                      setSandboxStructure(null);
                    }}
                    title="Очистить поле"
                    className="inline-flex items-center text-[11px] text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </>
              )}
            </div>
          </div>

          {showHistory ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Хранится только в вашем браузере</span>
                {historyItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void clearCheckHistory().then(() => setHistoryItems([]));
                    }}
                    className="font-semibold text-red-500 hover:underline"
                  >
                    Очистить
                  </button>
                )}
              </div>
              {historyItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-[11px] text-slate-400 dark:border-slate-700">
                  История пока пуста. Проверьте любой текст, и он появится здесь.
                </div>
              ) : (
                <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                  {historyItems.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200/80 bg-slate-50 p-2 text-[11px] dark:border-slate-700 dark:bg-slate-800/70"
                    >
                      <p className="line-clamp-2 text-slate-700 dark:text-slate-200">
                        {item.originalText}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                        <span>
                          {new Date(item.createdAt).toLocaleTimeString('ru-RU', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          · {item.mode === 'deep' ? 'ИИ' : 'Офлайн'} · правок: {item.issuesCount}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSandboxText(item.originalText);
                              setSandboxIssues([]);
                              setShowHistory(false);
                            }}
                            className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            Вставить
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void removeCheckHistoryItem(item.id).then(setHistoryItems);
                            }}
                            title="Удалить запись"
                            className="text-slate-400 hover:text-red-500"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <textarea
                value={sandboxText}
                onChange={(e) => setSandboxText(e.target.value)}
                rows={4}
                placeholder="Вставьте русский текст, чтобы проверить орфографию, пунктуацию, логику и стиль..."
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-800 outline-none transition-colors focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:focus:bg-slate-800"
              />

              {sandboxText.trim().length > 0 && (
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1 px-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                  <span>
                    {sandboxStats.chars} симв. ({sandboxStats.charsNoSpaces} б/п) · {sandboxStats.words} сл. · {sandboxStats.sentences} предл.
                  </span>
                  <span>{sandboxStats.readingTimeLabel}</span>
                </div>
              )}
            </>
          )}

          <div className="mt-2 space-y-1.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={sandboxLoading || !sandboxText.trim()}
                onClick={() => runSandboxCheck('deep')}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                {sandboxLoading && sandboxAction === 'check' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Анализируем...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    Глубокая проверка
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={sandboxLoading || !sandboxText.trim()}
                onClick={runSandboxHumanize}
                title="Убрать ИИ-шаблоны и переписать живым языком (Humanizer)"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-50"
              >
                {sandboxLoading && sandboxAction === 'humanize' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Правим...
                  </>
                ) : (
                  <>
                    <Wand2 className="h-3.5 w-3.5" />
                    Очеловечить
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={sandboxLoading || !sandboxText.trim()}
                onClick={runSandboxStructure}
                title="Выстроить логику и порядок мыслей во всём тексте"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70"
              >
                {sandboxLoading && sandboxAction === 'structure' ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Разбираем...
                  </>
                ) : (
                  <>
                    <ListTree className="h-3 w-3" />
                    Структура
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={sandboxLoading || !sandboxText.trim()}
                onClick={() => runSandboxCheck('local')}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Офлайн (0 мс)
              </button>

              <button
                type="button"
                disabled={!sandboxText.trim()}
                onClick={handleApplyTypografSandbox}
                title="Русский Типограф (0 мс): кавычки-«ёлочки», тире, неразрывные пробелы"
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                <Type className="h-3 w-3" />
                Типограф
              </button>

              <button
                type="button"
                disabled={!sandboxText.trim()}
                onClick={() => setShowTgPreview((p) => !p)}
                title="Проверить пост для Telegram (лимиты 1024/4096 и ширина экрана)"
                className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                  showTgPreview
                    ? 'border-sky-500 bg-sky-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Send className="h-3 w-3" />
                TG
              </button>
            </div>

            {sandboxHarshTone.detected && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <span>Текст может звучать резко</span>
                <button
                  type="button"
                  disabled={sandboxLoading}
                  onClick={runSandboxSoften}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  <Feather className="h-3 w-3" />
                  Смягчить тон
                </button>
              </div>
            )}

            {showTgPreview && sandboxText.trim().length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-sky-200 bg-sky-50/70 p-2.5 text-[11px] dark:border-sky-900/60 dark:bg-sky-950/30">
                <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                  <span className="text-sky-800 dark:text-sky-300">Пост для Telegram</span>
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <span
                      className={`rounded-full px-1.5 py-0.5 ${
                        sandboxStats.chars > 1024
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      Подпись: {sandboxStats.chars}/1024
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 ${
                        sandboxStats.chars > 4096
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          : 'bg-white text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      Пост: {sandboxStats.chars}/4096
                    </span>
                  </div>
                </div>
                {sandboxText.split(/\n{2,}/).some((p) => p.length > 500) && (
                  <p className="text-[10.5px] text-amber-700 dark:text-amber-300">
                    Совет: есть абзац длиннее 500 знаков. На телефоне лучше разбить его пустой строкой.
                  </p>
                )}
                <div className="mx-auto max-w-[320px] whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-white p-2.5 text-[11.5px] leading-snug text-slate-800 shadow-sm dark:bg-slate-900 dark:text-slate-100">
                  {sandboxText}
                </div>
              </div>
            )}
          </div>

          {sandboxStructure && (
            <div className="mt-2 space-y-1.5 rounded-xl border border-blue-200 bg-blue-50/70 p-2.5 text-[11px] text-slate-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-slate-200">
              <div className="flex items-center justify-between font-semibold text-blue-800 dark:text-blue-300">
                <span>Структура: {sandboxStructure.flowScore}/10</span>
                <span className="text-[10px] font-normal opacity-80">Текст обновлён (можно отменить)</span>
              </div>
              <p className="leading-snug">{sandboxStructure.summary}</p>
              {sandboxStructure.problems.length > 0 && (
                <ul className="space-y-0.5 pl-3 list-disc text-[10.5px] opacity-90">
                  {sandboxStructure.problems.map((p, idx) => (
                    <li key={idx}>
                      <strong>{p.problem}</strong>
                      {p.advice ? `: ${p.advice}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {sandboxNotice && (
            <div className="mt-2 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-2 text-[11px] text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300">
              {sandboxNotice}
            </div>
          )}

          {sandboxError && (
            <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{sandboxError}</span>
            </div>
          )}

          {sandboxMeta && !sandboxError && sandboxIssues.length === 0 && (
            <div className="mt-2.5 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              <span className="flex items-center gap-2 font-medium">
                <BrandLogo size={24} variant="mascot" mood="happy" />
                Ошибок нет, текст чист
              </span>
              <span className="text-[10px] opacity-80">{sandboxMeta}</span>
            </div>
          )}

          {sandboxIssues.length > 0 && !showHistory && (
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setSandboxView('list')}
                    className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold ${
                      sandboxView === 'list'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Список ({sandboxIssues.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSandboxView('diff')}
                    className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold ${
                      sandboxView === 'diff'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Изменения
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  {sandboxMeta && <span className="truncate text-[10px]">{sandboxMeta}</span>}
                  {sandboxIssues.some((i) => i.replacements.length > 0) && (
                    <button
                      type="button"
                      onClick={applyAllSandboxFixes}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                    >
                      <CheckCheck className="h-3 w-3" />
                      Принять все
                    </button>
                  )}
                </div>
              </div>

              {sandboxView === 'diff' && inlineDiffSegments.length > 0 ? (
                <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100">
                  {inlineDiffSegments.map((seg, idx) =>
                    seg.kind === 'plain' ? (
                      <React.Fragment key={idx}>{seg.text}</React.Fragment>
                    ) : (
                      <button
                        key={seg.issue.id}
                        type="button"
                        onClick={() => applySandboxFix(seg.issue, seg.replacement)}
                        title={`Нажмите, чтобы принять: ${seg.issue.explanation}`}
                        className="mx-0.5 inline rounded bg-emerald-100/80 px-1 py-0.5 text-left transition-colors hover:bg-emerald-200 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/70"
                      >
                        <span className="mr-1 text-red-600 line-through dark:text-red-400">
                          {seg.original}
                        </span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                          {seg.replacement}
                        </span>
                      </button>
                    )
                  )}
                </div>
              ) : (
                <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                  {sandboxIssues.map((issue) => {
                    const meta = CATEGORY_META[issue.category];
                    const ruleCard = getRuleCardForIssue(issue);
                    const isRuleOpen = expandedRuleId === issue.id;
                    return (
                      <div
                        key={issue.id}
                        className="rounded-xl border border-slate-200/80 bg-slate-50 p-2.5 text-xs dark:border-slate-700/80 dark:bg-slate-800/70"
                      >
                        <div className="mb-1 flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: meta.color }}
                          />
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                            {meta.shortLabel}
                          </span>
                          <span className="ml-auto truncate text-[11px] text-slate-400 line-through">
                            {issue.originalFragment}
                          </span>
                          <button
                            type="button"
                            title="Пропустить правку"
                            onClick={() =>
                              setSandboxIssues((prev) => prev.filter((i) => i.id !== issue.id))
                            }
                            className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                        <p className="mb-1.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                          {issue.explanation}
                        </p>
                        {ruleCard && (
                          <div className="mb-1.5">
                            <button
                              type="button"
                              onClick={() => setExpandedRuleId(isRuleOpen ? null : issue.id)}
                              className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:text-blue-600 dark:bg-slate-700 dark:text-slate-300"
                            >
                              <BookOpen className="h-2.5 w-2.5" />
                              {isRuleOpen ? 'Скрыть правило' : 'Почему?'}
                            </button>
                            {isRuleOpen && (
                              <div className="mt-1 space-y-0.5 rounded-lg border border-slate-200 bg-white p-2 text-[10.5px] leading-snug text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200">
                                <div className="font-semibold">{ruleCard.title}</div>
                                <p>{ruleCard.rule}</p>
                                <p className="text-emerald-700 dark:text-emerald-300">
                                  Пример: {ruleCard.exampleGood}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                        {issue.replacements.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {issue.replacements.map((rep, idx) => (
                              <button
                                key={`${rep}-${idx}`}
                                type="button"
                                onClick={() => applySandboxFix(issue, rep)}
                                className="rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700"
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
              )}
            </div>
          )}
        </section>
        {/* Weekly guinea pig stats (100% local in chrome.storage.local) */}
        <section className="space-y-1.5 rounded-2xl border border-slate-200/80 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo
                size={28}
                variant="mascot"
                mood={weeklyStats.fixesApplied > 0 ? 'happy' : 'idle'}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <span>
                    {weeklyStats.fixesApplied > 0
                      ? `За неделю: ${weeklyStats.fixesApplied} правок`
                      : 'Свинка на страже текста'}
                  </span>
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {guineaRank.label}
                  </span>
                </div>
                <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {weeklyStats.cleanChecks > 0
                    ? `Чистых текстов: ${weeklyStats.cleanChecks} · проверено ${weeklyStats.charsChecked ?? 0} зн.`
                    : 'Фонетическая орфография, запятые и правила «Почему?»'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleShareWeeklyPng}
                title="Скопировать PNG-карточку итогов недели со свинкой"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:border-emerald-500 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-emerald-400"
              >
                {cardShared ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <ImageDown className="h-3 w-3" />
                )}
                PNG
              </button>
              <button
                type="button"
                onClick={handleShareWeekly}
                title="Скопировать ссылку и результат за неделю"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-blue-400"
              >
                {sharedCopied ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Share2 className="h-3 w-3" />
                )}
                {sharedCopied ? 'Ок' : 'Ссылка'}
              </button>
            </div>
          </div>
          {guineaRank.pct > 0 && (
            <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${Math.max(4, guineaRank.pct)}%` }}
              />
            </div>
          )}
        </section>
      </main>

      <footer className="flex items-center justify-between border-t border-slate-200/80 bg-white px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <span title="Alt+Shift+R: глубокая проверка, Alt+Shift+L: раскладка">
          Alt+Shift+R · Alt+Shift+L
        </span>
        <button
          type="button"
          onClick={() => chrome.runtime.openOptionsPage()}
          className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
        >
          Все настройки
        </button>
      </footer>
    </div>
  );
};
