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
  CheckCircle2,
  ShieldCheck,
  Settings,
} from 'lucide-react';
import type { CheckResult, DetectedTone, TextIssue, TextTone } from '../../types';
import { CATEGORY_META } from '../../core/constants';
import { isBatchFixable } from '../../core/issueRanges';
import { applyBatchIssuesToText, applySingleIssueToText } from '../../core/issueApplier';
import { computeTextStatistics } from '../../core/textStats';
import { BrandLogo } from '../../shared/BrandLogo';

interface ContextCheckModalProps {
  initialText: string;
  tone: TextTone;
  onRunDeepCheck: (text: string) => Promise<CheckResult>;
  onGrantCloudConsent?: () => Promise<void> | void;
  onOpenOptions?: () => void;
  onClose: () => void;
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
  const [history, setHistory] = useState<string[]>([]);
  const [issues, setIssues] = useState<TextIssue[]>([]);
  const [detectedTone, setDetectedTone] = useState<DetectedTone | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const request = useRef(0);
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

  const applyOne = (issue: TextIssue, replacement: string) => {
    const res = applySingleIssueToText(text, issues, issue, replacement);
    if (res.appliedCount === 0) return;
    setHistory((h) => [...h.slice(-4), text]);
    setText(res.text);
    setIssues(res.remainingIssues);
    if (res.cleanSentences.length > 0) {
      chrome.runtime
        .sendMessage({ type: 'msc:mark-sentences-clean', sentences: res.cleanSentences, tone })
        .catch(() => {});
    }
  };

  const applyAll = () => {
    const res = applyBatchIssuesToText(text, issues);
    if (res.appliedCount === 0) return;
    setHistory((h) => [...h.slice(-4), text]);
    setText(res.text);
    setIssues(res.remainingIssues);
    if (res.cleanSentences.length > 0) {
      chrome.runtime
        .sendMessage({ type: 'msc:mark-sentences-clean', sentences: res.cleanSentences, tone })
        .catch(() => {});
    }
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prevText = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setText(prevText);
    triggerCheck(prevText);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        e.stopPropagation();
      }}
      className="msc-animate-in pointer-events-auto fixed right-[20px] top-[20px] z-[2147483647] flex max-h-[82vh] w-[440px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[10px] border border-slate-300 bg-white text-[13.5px] leading-[1.45] text-slate-900 shadow-msc-card dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-[8px] border-b border-slate-200 px-[14px] py-[10px] dark:border-slate-800">
        <div className="flex items-center gap-[9px]">
          <BrandLogo size={22} />
          <div>
            <div className="text-[14px] font-bold text-slate-900 dark:text-white">
              Проверка выделенного текста
            </div>
            {detectedTone && (
              <div className="text-[12px] text-slate-600 dark:text-slate-400">
                Тон:{' '}
                <span className="font-semibold text-slate-800 dark:text-slate-200">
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
          className="rounded-[6px] p-[5px] text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <X className="h-[15px] w-[15px]" aria-hidden="true" />
        </button>
      </div>

      {/* Text Preview */}
      <div className="border-b border-slate-200 bg-slate-50 p-[12px] dark:border-slate-800 dark:bg-slate-800/50">
        <div className="max-h-[135px] overflow-y-auto whitespace-pre-wrap rounded-[8px] border border-slate-200 bg-white p-[9px] text-[13.5px] leading-[1.5] text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
          {text}
        </div>
        <div className="mt-[9px] flex flex-wrap items-center justify-between gap-[7px]">
          <div className="flex items-center gap-[6px]">
            {fixableCount > 0 && (
              <button
                type="button"
                onClick={applyAll}
                className="inline-flex items-center gap-[5px] rounded-[6px] bg-brand-600 px-[11px] py-[5px] text-[12.5px] font-semibold text-white hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
              >
                <CheckCheck className="h-[14px] w-[14px]" aria-hidden="true" />
                Исправить {fixableCount === issues.length ? 'всё' : 'явные'} ({fixableCount})
              </button>
            )}
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-[5px] rounded-[6px] border border-slate-300 bg-white px-[9px] py-[5px] text-[12.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Undo2 className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                Отменить
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-[5px] rounded-[6px] border border-slate-300 bg-white px-[10px] py-[5px] text-[12.5px] font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-brand-400 dark:hover:text-brand-400"
          >
            {copied ? (
              <>
                <Check className="h-[13.5px] w-[13.5px] text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                Скопировано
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
            MakeSenseCheck анализирует текст...
          </div>
        )}

        {error && !loading && (
          <div className="rounded-[8px] border border-amber-300 bg-amber-50 p-[10px] text-[12.5px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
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
                    className="inline-flex items-center gap-[5px] rounded-[6px] bg-brand-600 px-[9px] py-[4px] text-[12px] font-semibold text-white hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715]"
                  >
                    <ShieldCheck className="h-[13px] w-[13px]" aria-hidden="true" />
                    Разрешить отправку
                  </button>
                )}
                {onOpenOptions && (
                  <button
                    type="button"
                    onClick={onOpenOptions}
                    className="inline-flex items-center gap-[5px] rounded-[6px] border border-amber-400 bg-white px-[9px] py-[4px] text-[12px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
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
          <div className="flex flex-wrap items-center justify-between gap-[8px] rounded-[8px] border border-slate-200 bg-slate-50 px-[10px] py-[7px] text-[12px] text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            <span>Проверено локально (режим «Только офлайн»).</span>
            {onOpenOptions && (
              <button
                type="button"
                onClick={onOpenOptions}
                className="inline-flex cursor-pointer items-center gap-[4px] rounded-[6px] border border-slate-300 bg-white px-[8px] py-[3px] text-[11.5px] font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-brand-400"
              >
                <Settings className="h-[12px] w-[12px]" aria-hidden="true" />
                Настроить ИИ
              </button>
            )}
          </div>
        )}

        {!loading && issues.length === 0 && !error && (
          <div className="flex flex-col items-center gap-[7px] py-[16px] text-center">
            <CheckCircle2 className="h-[28px] w-[28px] text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <div className="text-[13.5px] font-semibold text-slate-800 dark:text-slate-100">
              Ошибок не найдено.
            </div>
          </div>
        )}

        {!loading &&
          issues.map((issue) => {
            const meta = CATEGORY_META[issue.category];
            return (
              <div
                key={issue.id}
                className="rounded-[8px] border border-slate-200 bg-white p-[10px] dark:border-slate-700 dark:bg-slate-800/80"
              >
                <div className="mb-[5px] flex items-center gap-[6px]">
                  <span
                    className="h-[8px] w-[8px] rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100">
                    {meta.shortLabel}
                  </span>
                  <span className="ml-auto text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                    {issue.source === 'llm' ? 'ИИ' : 'Офлайн'}{issue.replacements.length > 0 && !isBatchFixable(issue) && ' · Вручную'}
                  </span>
                </div>

                <div className="mb-[5px] flex flex-wrap items-center gap-[6px] text-[13.5px]">
                  <span className="rounded-[5px] bg-red-50 px-[7px] py-[1px] font-medium text-slate-800 line-through decoration-red-500 decoration-2 dark:bg-red-950/60 dark:text-slate-100">
                    {issue.originalFragment}
                  </span>
                  {issue.replacements[0] && (
                    <>
                      <ArrowRight className="h-[13px] w-[13px] text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span className="rounded-[5px] bg-emerald-50 px-[7px] py-[1px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {issue.replacements[0]}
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
                            ? 'rounded-[6px] bg-brand-600 px-[10px] py-[4px] text-[12.5px] font-semibold text-white hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300'
                            : 'rounded-[6px] border border-slate-300 bg-slate-50 px-[10px] py-[4px] text-[12.5px] font-medium text-slate-800 hover:border-brand-600 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100 dark:hover:border-brand-400'
                        }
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

      {/* Compact Stats Footer */}
      <div className="flex items-center justify-between border-t border-slate-200 px-[12px] py-[7px] text-[12px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
        <span>
          {stats.words} сл. · {stats.chars} зн. · {stats.readingTimeLabel}
        </span>
        <span
          className={`font-semibold ${
            stats.clarityTone === 'excellent'
              ? 'text-emerald-700 dark:text-emerald-400'
              : stats.clarityTone === 'good'
                ? 'text-brand-700 dark:text-brand-400'
                : 'text-amber-700 dark:text-amber-400'
          }`}
        >
          Чистота: {stats.clarityScore.toFixed(1)}/10
        </span>
      </div>
    </div>
  );
};
