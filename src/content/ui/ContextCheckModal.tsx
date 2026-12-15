import React, { useEffect, useMemo, useState } from 'react';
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
  Sparkles,
} from 'lucide-react';
import type { CheckResult, DetectedTone, TextIssue, TextTone } from '../../types';
import { CATEGORY_META } from '../../core/constants';
import { collectCleanFixedSentences, type EditedRange } from '../../core/acceptedFixes';
import { computeTextStatistics } from '../../core/textStats';
import { BrandLogo } from '../../shared/BrandLogo';

interface ContextCheckModalProps {
  initialText: string;
  tone: TextTone;
  onRunDeepCheck: (text: string) => Promise<CheckResult>;
  onClose: () => void;
}

export const ContextCheckModal: React.FC<ContextCheckModalProps> = ({
  initialText,
  tone,
  onRunDeepCheck,
  onClose,
}) => {
  const [text, setText] = useState(initialText);
  const [history, setHistory] = useState<string[]>([]);
  const [issues, setIssues] = useState<TextIssue[]>([]);
  const [detectedTone, setDetectedTone] = useState<DetectedTone | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setText(initialText);
    setHistory([]);
    setIssues([]);
    setDetectedTone(undefined);

    onRunDeepCheck(initialText)
      .then((res) => {
        if (!active) return;
        setIssues(res.issues ?? []);
        setDetectedTone(res.detectedTone);
        if (res.error) setError(res.error);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Ошибка проверки текста.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initialText, onRunDeepCheck]);

  const stats = useMemo(() => computeTextStatistics(text, issues), [text, issues]);
  const fixableCount = useMemo(
    () => issues.filter((i) => i.replacements.length > 0).length,
    [issues]
  );

  const applyOne = (issue: TextIssue, replacement: string) => {
    setHistory((h) => [...h.slice(-4), text]);
    const nextText =
      text.slice(0, issue.startOffset) + replacement + text.slice(issue.endOffset);
    const delta = replacement.length - (issue.endOffset - issue.startOffset);
    const nextRemaining = issues
      .filter((i) => i.id !== issue.id)
      .map((i) =>
        i.startOffset >= issue.endOffset
          ? { ...i, startOffset: i.startOffset + delta, endOffset: i.endOffset + delta }
          : i
      );
    setText(nextText);
    setIssues(nextRemaining);
    const cleanSentences = collectCleanFixedSentences(
      nextText,
      [{ start: issue.startOffset, end: issue.startOffset + replacement.length }],
      nextRemaining
    );
    if (cleanSentences.length > 0) {
      chrome.runtime
        .sendMessage({ type: 'msc:mark-sentences-clean', sentences: cleanSentences, tone })
        .catch(() => {});
    }
  };

  const applyAll = () => {
    const candidates = [...issues]
      .filter((i) => i.replacements.length > 0)
      .sort((a, b) => b.startOffset - a.startOffset);
    if (candidates.length === 0) return;

    setHistory((h) => [...h.slice(-4), text]);
    let nextText = text;
    let lastStart = Infinity;
    const appliedIds = new Set<string>();
    const appliedEdits: Array<{ start: number; end: number; delta: number; repLen: number }> = [];
    for (const iss of candidates) {
      if (iss.endOffset <= lastStart) {
        const rep = iss.replacements[0];
        nextText = nextText.slice(0, iss.startOffset) + rep + nextText.slice(iss.endOffset);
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
    const nextRemaining = issues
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
    setText(nextText);
    setIssues(nextRemaining);
    if (appliedEdits.length > 0) {
      const editedRanges: EditedRange[] = appliedEdits.map((edit) => {
        let shiftBefore = 0;
        for (const other of appliedEdits) {
          if (other.end <= edit.start) shiftBefore += other.delta;
        }
        const finalStart = edit.start + shiftBefore;
        return { start: finalStart, end: finalStart + edit.repLen };
      });
      const cleanSentences = collectCleanFixedSentences(nextText, editedRanges, nextRemaining);
      if (cleanSentences.length > 0) {
        chrome.runtime
          .sendMessage({ type: 'msc:mark-sentences-clean', sentences: cleanSentences, tone })
          .catch(() => {});
      }
    }
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prevText = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setText(prevText);
    // Re-check restored text
    setLoading(true);
    onRunDeepCheck(prevText)
      .then((res) => {
        setIssues(res.issues ?? []);
        setDetectedTone(res.detectedTone);
      })
      .finally(() => setLoading(false));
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
      className="msc-animate-in pointer-events-auto fixed right-[20px] top-[20px] z-[2147483647] flex max-h-[82vh] w-[460px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[16px] border border-slate-200 bg-white/95 text-[14px] leading-[1.45] text-slate-900 shadow-msc-card backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-[8px] border-b border-slate-200/80 px-[16px] py-[12px] dark:border-slate-800">
        <div className="flex items-center gap-[10px]">
          <BrandLogo size={24} />
          <div>
            <div className="text-[15px] font-bold text-slate-900 dark:text-white">
              Проверка выделенного текста
            </div>
            {detectedTone && (
              <div className="text-[12px] text-slate-500 dark:text-slate-400">
                Тон: <span className="font-semibold text-slate-700 dark:text-slate-200">{detectedTone.label}</span>
                {detectedTone.tip ? `: ${detectedTone.tip}` : ''}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
          className="rounded-[8px] p-[6px] text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-[16px] w-[16px]" />
        </button>
      </div>

      {/* Text Preview */}
      <div className="border-b border-slate-200/70 bg-slate-50/80 p-[14px] dark:border-slate-800 dark:bg-slate-800/40">
        <div className="max-h-[140px] overflow-y-auto whitespace-pre-wrap rounded-[10px] border border-slate-200 bg-white p-[10px] text-[13.5px] leading-[1.5] text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
          {text}
        </div>
        <div className="mt-[10px] flex flex-wrap items-center justify-between gap-[8px]">
          <div className="flex items-center gap-[6px]">
            {fixableCount > 0 && (
              <button
                type="button"
                onClick={applyAll}
                className="inline-flex items-center gap-[5px] rounded-[9px] bg-blue-600 px-[12px] py-[6px] text-[13px] font-semibold text-white hover:bg-blue-700"
              >
                <CheckCheck className="h-[14px] w-[14px]" />
                Исправить всё ({fixableCount})
              </button>
            )}
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-[5px] rounded-[9px] border border-slate-200 bg-white px-[10px] py-[6px] text-[13px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Undo2 className="h-[14px] w-[14px]" />
                Отменить
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-[5px] rounded-[9px] border border-slate-200 bg-white px-[12px] py-[6px] text-[13px] font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-blue-400"
          >
            {copied ? (
              <>
                <Check className="h-[14px] w-[14px] text-emerald-500" />
                Скопировано
              </>
            ) : (
              <>
                <Copy className="h-[14px] w-[14px]" />
                Копировать текст
              </>
            )}
          </button>
        </div>
      </div>

      {/* Results body */}
      <div className="flex-1 space-y-[10px] overflow-y-auto p-[14px]">
        {loading && (
          <div className="flex items-center justify-center gap-[8px] py-[20px] text-[14px] text-slate-500 dark:text-slate-300">
            <Loader2 className="h-[18px] w-[18px] animate-spin text-blue-500" />
            MakeSenseCheck анализирует текст...
          </div>
        )}

        {error && !loading && (
          <div className="flex items-start gap-[8px] rounded-[10px] border border-amber-300/60 bg-amber-50 p-[10px] text-[13px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-[2px] h-[15px] w-[15px] shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!loading && issues.length === 0 && !error && (
          <div className="flex flex-col items-center gap-[8px] py-[18px] text-center">
            <CheckCircle2 className="h-[32px] w-[32px] text-emerald-500" />
            <div className="text-[14px] font-semibold text-slate-800 dark:text-slate-100">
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
                className="rounded-[12px] border border-slate-200 bg-white p-[12px] dark:border-slate-700/80 dark:bg-slate-800/80"
              >
                <div className="mb-[6px] flex items-center gap-[7px]">
                  <span
                    className="h-[9px] w-[9px] rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">
                    {meta.shortLabel}
                  </span>
                  <span className="ml-auto inline-flex items-center gap-[3px] text-[11.5px] text-slate-400">
                    {issue.source === 'llm' && <Sparkles className="h-[11px] w-[11px] text-blue-500" />}
                    {issue.source === 'llm' ? 'ИИ' : 'Офлайн'}
                  </span>
                </div>

                <div className="mb-[6px] flex flex-wrap items-center gap-[6px] text-[14px]">
                  <span className="rounded-[6px] bg-red-50 px-[8px] py-[2px] font-medium text-slate-700 line-through decoration-red-400 decoration-2 dark:bg-red-950/50 dark:text-slate-200">
                    {issue.originalFragment}
                  </span>
                  {issue.replacements[0] && (
                    <>
                      <ArrowRight className="h-[14px] w-[14px] text-slate-400" />
                      <span className="rounded-[6px] bg-emerald-50 px-[8px] py-[2px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        {issue.replacements[0]}
                      </span>
                    </>
                  )}
                </div>

                <p className="mb-[8px] text-[13.5px] leading-[1.45] text-slate-600 dark:text-slate-300">
                  {issue.explanation}
                </p>

                {issue.replacements.length > 0 && (
                  <div className="flex flex-wrap gap-[6px]">
                    {issue.replacements.map((rep, idx) => (
                      <button
                        key={`${rep}-${idx}`}
                        type="button"
                        onClick={() => applyOne(issue, rep)}
                        className={
                          idx === 0
                            ? 'rounded-[8px] bg-blue-600 px-[11px] py-[5px] text-[13px] font-semibold text-white hover:bg-blue-700'
                            : 'rounded-[8px] border border-slate-200 bg-slate-50 px-[11px] py-[5px] text-[13px] font-medium text-slate-700 hover:border-blue-400 dark:border-slate-600 dark:bg-slate-700/70 dark:text-slate-100'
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
      <div className="flex items-center justify-between border-t border-slate-200/70 px-[14px] py-[8px] text-[12px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span>
          {stats.words} сл. · {stats.chars} зн. · {stats.readingTimeLabel}
        </span>
        <span
          className={`font-semibold ${
            stats.clarityTone === 'excellent'
              ? 'text-emerald-600 dark:text-emerald-400'
              : stats.clarityTone === 'good'
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          Чистота: {stats.clarityScore.toFixed(1)}/10
        </span>
      </div>
    </div>
  );
};
