import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  CheckCheck,
  Copy,
  Check,
  Loader2,
  AlertTriangle,
  ArrowRight,
  Undo2,
  ShieldCheck,
  Settings,
} from 'lucide-react';
import type { CheckResult, DetectedTone, TextIssue, TextTone } from '../../types';
import { CATEGORY_META } from '../../core/constants';
import { isBatchFixable } from '../../core/issueRanges';
import { applyBatchIssuesToText, applySingleIssueToText } from '../../core/issueApplier';
import { computeTextStatistics } from '../../core/textStats';
import { QuillNibIcon } from '../../shared/BrandIcons';
import { BrandLogo } from '../../shared/BrandLogo';

interface ContextCheckModalProps {
  initialText: string;
  tone: TextTone;
  onRunDeepCheck: (text: string) => Promise<CheckResult>;
  onGrantCloudConsent?: () => Promise<void> | void;
  onOpenOptions?: () => void;
  onClose: () => void;
}

interface ContextSnapshot {
  text: string;
  issues: TextIssue[];
  detectedTone?: DetectedTone;
}

export const ContextCheckModal: React.FC<ContextCheckModalProps> = ({
  initialText,
  tone,
  onRunDeepCheck,
  onGrantCloudConsent,
  onOpenOptions,
  onClose,
}) => {
  const [text, setText] = useState(initialText);
  const [history, setHistory] = useState<ContextSnapshot[]>([]);
  const [issues, setIssues] = useState<TextIssue[]>([]);
  const [detectedTone, setDetectedTone] = useState<DetectedTone | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [fixFlashing, setFixFlashing] = useState(false);

  const request = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const fixFlashTimerRef = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (fixFlashTimerRef.current !== null) {
        window.clearTimeout(fixFlashTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      previousFocusRef.current = active;
    }
    dialogRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const root = dialogRef.current.getRootNode() as Document | ShadowRoot;
        const current = root.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!current || current === first || current === dialogRef.current) {
            e.preventDefault();
            last.focus();
          }
        } else if (current === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      const prev = previousFocusRef.current;
      if (prev && prev.isConnected) {
        try {
          prev.focus({ preventScroll: true });
        } catch {
          // Ignore focus restore failure on detached/non-focusable host elements
        }
      }
    };
  }, [onClose]);
  const triggerCheck = (sourceText: string) => {
    const id = ++request.current;
    setLoading(true);
    setIssues([]);
    setDetectedTone(undefined);
    setError(null);
    setErrorCode(null);
    onRunDeepCheck(sourceText)
      .then((res) => {
        if (id !== request.current) return;
        setIssues((res.issues ?? []).filter(i =>
          sourceText.slice(i.startOffset, i.endOffset) === i.originalFragment
        ));
        setDetectedTone(res.detectedTone);
        setErrorCode(res.errorCode ?? null);
        if (res.error) {
          setError(res.error);
        }
      })
      .catch((err) => {
        if (id !== request.current) return;
        setError(err instanceof Error ? err.message : 'Ошибка проверки текста.');
      })
      .finally(() => {
        if (id === request.current) setLoading(false);
      });
  };

  useEffect(() => {
    setText(initialText);
    setHistory([]);
    triggerCheck(initialText);
    return () => {
      request.current++;
    };
  }, [initialText, onRunDeepCheck]);

  const stats = useMemo(() => computeTextStatistics(text, issues), [text, issues]);
  const fixableCount = useMemo(
    () => issues.filter(isBatchFixable).length,
    [issues]
  );

  const triggerFixFlash = () => {
    setFixFlashing(false);
    if (fixFlashTimerRef.current !== null) {
      window.clearTimeout(fixFlashTimerRef.current);
    }
    requestAnimationFrame(() => {
      setFixFlashing(true);
      fixFlashTimerRef.current = window.setTimeout(() => {
        fixFlashTimerRef.current = null;
        setFixFlashing(false);
      }, 440);
    });
  };

  const applyOne = (issue: TextIssue, replacement: string) => {
    const res = applySingleIssueToText(text, issues, issue, replacement);
    if (res.appliedCount === 0) return;
    setHistory((h) => [...h.slice(-4), { text, issues, detectedTone }]);
    setText(res.text);
    setIssues(res.remainingIssues);
    triggerFixFlash();
    if (res.cleanSentences.length > 0) {
      chrome.runtime
        .sendMessage({ type: 'msc:mark-sentences-clean', sentences: res.cleanSentences, tone })
        .catch(() => {});
    }
  };

  const applyAll = () => {
    const res = applyBatchIssuesToText(text, issues);
    if (res.appliedCount === 0) return;
    setHistory((h) => [...h.slice(-4), { text, issues, detectedTone }]);
    setText(res.text);
    setIssues(res.remainingIssues);
    triggerFixFlash();
    if (res.cleanSentences.length > 0) {
      chrome.runtime
        .sendMessage({ type: 'msc:mark-sentences-clean', sentences: res.cleanSentences, tone })
        .catch(() => {});
    }
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    request.current++;
    setLoading(false);
    setError(null);
    setText(prev.text);
    setIssues(prev.issues);
    setDetectedTone(prev.detectedTone);
  };

  const handleCopy = async () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopyState('idle');
    }, 1800);
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Проверка выделенного текста"
      tabIndex={-1}
      onMouseDown={(e) => {
        e.stopPropagation();
      }}
      className="msc-animate-in msc-paper pointer-events-auto fixed right-[20px] top-[20px] z-[2147483647] flex max-h-[82vh] w-[440px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[12px] border border-line-card text-[13.5px] leading-[1.45] text-slate-900 outline-none dark:border-line-darkCard dark:text-slate-100"
    >
      {/* Header (show editorial nib when clean state displays the large mascot below) */}
      <div className="flex items-center justify-between gap-[8px] border-b border-line-subtle px-[14px] py-[10px] dark:border-line-darkSubtle">
        <div className="flex items-center gap-[9px]">
          {!loading && issues.length === 0 && !error ? (
            <QuillNibIcon className="h-[18px] w-[18px] shrink-0 text-fur-accent dark:text-fur-darkAccent" />
          ) : (
            <BrandLogo
              size={24}
              framed
              mood={loading ? 'thinking' : error ? 'error' : issues.length > 0 ? 'alert' : 'happy'}
            />
          )}
          <div>
            <div className="text-[14px] font-semibold tracking-[-0.015em] text-slate-900 dark:text-slate-100">
              Проверка выделенного текста
            </div>
            {detectedTone && (
              <div className="text-[12px] text-slate-600 dark:text-slate-300">
                Тон:{' '}
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {detectedTone.label}
                </span>
                {detectedTone.tip ? `: ${detectedTone.tip}` : ''}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
          className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] p-[5px] text-slate-600 hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
        >
          <X className="h-[15px] w-[15px]" aria-hidden="true" />
        </button>
      </div>

      {/* Text Preview */}
      <div className="border-b border-line-subtle bg-paper-soft p-[12px] dark:border-line-darkSubtle dark:bg-paper-darkSoft">
        <div className={`max-h-[135px] overflow-y-auto whitespace-pre-wrap rounded-[8px] border border-line-ui bg-paper-surface p-[10px] text-[13.5px] leading-[1.5] text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSurface dark:text-slate-100 ${fixFlashing ? 'msc-fix-flash' : ''}`}>
          {text}
        </div>
        <div className="mt-[9px] flex flex-wrap items-center justify-between gap-[7px]">
          <div className="flex items-center gap-[6px]">
            {fixableCount > 0 && (
              <button
                type="button"
                onClick={applyAll}
                className="inline-flex items-center gap-[5px] rounded-[8px] bg-brand-600 px-[11px] py-[5px] text-[12.5px] font-semibold text-brand-onLight tabular-nums shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
              >
                <CheckCheck className="h-[14px] w-[14px]" aria-hidden="true" />
                Исправить {fixableCount === issues.length ? 'всё' : 'явные'} ({fixableCount})
              </button>
            )}
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-[5px] rounded-[8px] border border-line-ui bg-paper-surface px-[9px] py-[5px] text-[12.5px] font-medium text-slate-800 hover:bg-paper-soft dark:border-line-darkUi dark:bg-paper-darkSurface dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Undo2 className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                Отменить
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-[5px] rounded-[8px] border border-line-ui bg-paper-surface px-[10px] py-[5px] text-[12.5px] font-semibold text-slate-800 hover:border-brand-600 hover:text-brand-700 dark:border-line-darkUi dark:bg-paper-darkSurface dark:text-slate-100 dark:hover:border-brand-400 dark:hover:text-brand-400"
          >
            {copyState === 'copied' ? (
              <>
                <Check className="h-[13.5px] w-[13.5px] text-msc-okText dark:text-msc-okDarkText" aria-hidden="true" />
                Скопировано
              </>
            ) : copyState === 'failed' ? (
              <>
                <AlertTriangle className="h-[13.5px] w-[13.5px] text-msc-warnText dark:text-msc-warnDarkText" aria-hidden="true" />
                Не удалось скопировать
              </>
            ) : (
              <>
                <Copy className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                Копировать текст
              </>
            )}
          </button>
        </div>
      </div>

      {/* Results body */}
      <div className="flex-1 space-y-[8px] overflow-y-auto p-[12px]">
        {loading && (
          <div className="flex items-center justify-center gap-[8px] py-[18px] text-[13.5px] text-slate-600 dark:text-slate-300">
            <Loader2 className="h-[16px] w-[16px] animate-spin text-brand-600 dark:text-brand-400" aria-hidden="true" />
            MakeSenseCheck анализирует текст…
          </div>
        )}

        {error && !loading && (
          <div className="rounded-[8px] border border-msc-warnBorder bg-msc-warnBg p-[10px] text-[12.5px] text-msc-warnText dark:border-msc-warnDarkBorder dark:bg-msc-warnDarkBg dark:text-msc-warnDarkText">
            <div className="flex items-start gap-[7px]">
              <AlertTriangle className="mt-[2px] h-[14px] w-[14px] shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            {errorCode === 'CONSENT_REQUIRED' && (onGrantCloudConsent || onOpenOptions) && (
              <div className="mt-[8px] flex flex-wrap gap-[6px]">
                {onGrantCloudConsent && (
                  <button
                    type="button"
                    onClick={async () => {
                      const id = request.current;
                      await onGrantCloudConsent();
                      if (id === request.current) triggerCheck(text);
                    }}
                    className="inline-flex items-center gap-[5px] rounded-[8px] bg-brand-600 px-[9px] py-[4px] text-[12px] font-semibold text-brand-onLight hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
                  >
                    <ShieldCheck className="h-[13px] w-[13px]" aria-hidden="true" />
                    Разрешить отправку
                  </button>
                )}
                {onOpenOptions && (
                  <button
                    type="button"
                    onClick={onOpenOptions}
                    className="inline-flex items-center gap-[5px] rounded-[8px] border border-msc-warnBorder bg-paper-surface px-[9px] py-[4px] text-[12px] font-semibold text-msc-warnText hover:bg-paper-soft dark:border-msc-warnDarkBorder dark:bg-paper-darkSurface dark:text-msc-warnDarkText"
                  >
                    <Settings className="h-[13px] w-[13px]" aria-hidden="true" />
                    Настройки
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {!loading && !error && errorCode === 'OFFLINE_ONLY' && (
          <div className="flex flex-wrap items-center justify-between gap-[8px] rounded-[8px] border border-line-card bg-paper-soft px-[10px] py-[7px] text-[12px] text-slate-700 dark:border-line-darkCard dark:bg-paper-darkSoft dark:text-slate-200">
            <span>Проверено локально (режим «Только офлайн»).</span>
            {onOpenOptions && (
              <button
                type="button"
                onClick={onOpenOptions}
                className="inline-flex min-h-7 items-center gap-[4px] rounded-[8px] border border-line-ui bg-paper-surface px-[8px] py-[4px] text-[11.5px] font-semibold text-slate-800 hover:border-brand-600 hover:text-brand-700 dark:border-line-darkUi dark:bg-paper-darkSurface dark:text-slate-100 dark:hover:border-brand-400"
              >
                <Settings className="h-[12px] w-[12px]" aria-hidden="true" />
                Настроить ИИ
              </button>
            )}
          </div>
        )}

        {!loading && issues.length === 0 && !error && (
          <div className="flex flex-col items-center gap-[8px] py-[18px] text-center">
            <BrandLogo size={48} mood="happy" framed />
            <div>
              <div className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
                Ошибок не найдено.
              </div>
              <div className="mt-[2px] text-[12px] text-slate-600 dark:text-slate-300">
                Текст чистый, можно отправлять.
              </div>
            </div>
          </div>
        )}

        {!loading &&
          issues.map((issue) => {
            const meta = CATEGORY_META[issue.category];
            return (
              <div
                key={issue.id}
                className="rounded-[12px] border border-line-card bg-paper-soft/85 p-[10px] dark:border-line-darkCard dark:bg-paper-darkSoft/85"
              >
                <div className="mb-[5px] flex items-center gap-[6px]">
                  <span className={`h-[8px] w-[8px] rounded-full ${meta.dotClass}`} />
                  <span className="text-[12.5px] font-semibold text-slate-900 dark:text-slate-100">
                    {meta.shortLabel}
                  </span>
                  <span className="ml-auto text-[11.5px] font-medium text-slate-500 dark:text-slate-300">
                    {issue.source === 'llm' ? 'ИИ' : 'Офлайн'}{issue.replacements.length > 0 && !isBatchFixable(issue) && ' · На выбор'}
                  </span>
                </div>

                <div className="mb-[5px] flex flex-wrap items-center gap-[6px] text-[13.5px]">
                  <span className="rounded-[8px] bg-msc-delBg px-[7px] py-[1px] font-medium text-msc-errText line-through decoration-msc-spelling decoration-2 dark:bg-msc-delDarkBg dark:text-msc-errDarkText dark:decoration-msc-spellingDark">
                    {issue.originalFragment}
                  </span>
                  {issue.replacements.length > 0 && (
                    <>
                      <ArrowRight className="h-[13px] w-[13px] text-slate-500 dark:text-slate-300" aria-hidden="true" />
                      <span className="rounded-[8px] bg-msc-insBg px-[7px] py-[1px] font-semibold text-msc-okText dark:bg-msc-insDarkBg dark:text-msc-okDarkText">
                        {issue.replacements[0] || 'Удалить'}
                      </span>
                    </>
                  )}
                </div>

                <p className="mb-[7px] text-[13px] leading-[1.4] text-slate-600 dark:text-slate-300">
                  {issue.explanation}
                </p>

                {issue.replacements.length > 0 && (
                  <div className="flex flex-wrap gap-[5px]">
                    {issue.replacements.map((rep, idx) => (
                      <button
                        key={`${rep}-${idx}`}
                        type="button"
                        onClick={() => applyOne(issue, rep)}
                        className={
                          idx === 0
                            ? 'rounded-[8px] bg-brand-600 px-[11px] py-[4.5px] text-[12.5px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300'
                            : 'rounded-[8px] border border-line-ui bg-paper-surface px-[10px] py-[4.5px] text-[12.5px] font-medium text-slate-800 hover:border-brand-600 dark:border-line-darkUi dark:bg-paper-darkSurface dark:text-slate-100 dark:hover:border-brand-400'
                        }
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

      {/* Compact Stats Footer */}
      <div className="flex items-center justify-between border-t border-line-subtle px-[12px] py-[7px] text-[12px] tabular-nums text-slate-600 dark:border-line-darkSubtle dark:text-slate-300">
        <span>
          {stats.words} сл. · {stats.chars} зн. · {stats.readingTimeLabel}
        </span>
        <span
          className={`font-semibold ${
            issues.length === 0
              ? 'text-msc-okText dark:text-msc-okDarkText'
              : 'text-msc-warnText dark:text-msc-warnDarkText'
          }`}
        >
          {issues.length === 0 ? 'Ошибок нет' : `Замечаний: ${issues.length}`}
        </span>
      </div>
    </div>
  );
};
