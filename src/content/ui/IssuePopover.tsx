import React, { useEffect, useState } from 'react';
import {
  BookPlus,
  EyeOff,
  X,
  ArrowRight,
  Cpu,
  ChevronLeft,
  ChevronRight,
  Loader2,
  BookOpen,
  SlidersHorizontal,
} from 'lucide-react';
import type { ParaphraseResult, SynonymsResult, TextIssue } from '../../types';
import { CATEGORY_META } from '../../core/constants';
import { getRuleCardForIssue } from '../../core/ruleHandbook';

interface IssuePopoverProps {
  issue: TextIssue;
  issueIndex: number;
  totalIssues: number;
  anchorRect: { left: number; top: number; width: number; height: number };
  onApplyReplacement: (issue: TextIssue, replacement: string) => void;
  onIgnore: (issue: TextIssue) => void;
  onIgnoreWordRepeats: (issue: TextIssue) => void;
  onAddToDictionary: (word: string, issue: TextIssue) => void;
  onFetchSynonymsForIssue: (issue: TextIssue) => Promise<SynonymsResult>;
  onSimplifyIssue: (issue: TextIssue) => Promise<ParaphraseResult>;
  onNavigate: (delta: -1 | 1) => void;
  onClose: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

export const IssuePopover: React.FC<IssuePopoverProps> = ({
  issue,
  issueIndex,
  totalIssues,
  anchorRect,
  onApplyReplacement,
  onIgnore,
  onIgnoreWordRepeats,
  onAddToDictionary,
  onFetchSynonymsForIssue,
  onSimplifyIssue,
  onNavigate,
  onClose,
  onMouseEnter,
  onMouseLeave,
}) => {
  const [loadingSyns, setLoadingSyns] = useState(false);
  const [fetchedSyns, setFetchedSyns] = useState<string[]>([]);
  const [synsError, setSynsError] = useState<string | null>(null);
  const [showRule, setShowRule] = useState(false);

  useEffect(() => {
    setLoadingSyns(false);
    setFetchedSyns([]);
    setSynsError(null);
    setShowRule(false);
  }, [issue.id]);

  const ruleCard = getRuleCardForIssue(issue);
  const effectiveReplacements =
    issue.replacements.length > 0 ? issue.replacements : fetchedSyns;

  const handleLoadSyns = async () => {
    setLoadingSyns(true);
    setSynsError(null);
    const res = await onFetchSynonymsForIssue(issue);
    setLoadingSyns(false);
    if (res.error) {
      setSynsError(res.error);
      return;
    }
    const list = res.synonyms.map((s) => s.word).slice(0, 4);
    if (list.length === 0) {
      setSynsError('Подходящих синонимов не найдено.');
      return;
    }
    setFetchedSyns(list);
  };

  const handleSimplifySentence = async () => {
    setLoadingSyns(true);
    setSynsError(null);
    const res = await onSimplifyIssue(issue);
    setLoadingSyns(false);
    if (res.error || !res.rewritten.trim()) {
      setSynsError(res.error ?? 'Не удалось упростить предложение.');
      return;
    }
    setFetchedSyns([res.rewritten.trim()]);
  };

  const meta = CATEGORY_META[issue.category];
  const cardWidth = Math.min(340, Math.max(240, window.innerWidth - 24));

  let left = anchorRect.left;
  if (left + cardWidth > window.innerWidth - 12) {
    left = window.innerWidth - cardWidth - 12;
  }
  if (left < 12) left = 12;

  const spaceAbove = Math.max(0, anchorRect.top - 12);
  const spaceBelow = Math.max(0, window.innerHeight - (anchorRect.top + anchorRect.height) - 12);
  const placeAbove = spaceAbove >= 170 || spaceAbove >= spaceBelow;
  const maxHeight = Math.max(
    160,
    Math.min(window.innerHeight - 24, (placeAbove ? spaceAbove : spaceBelow) - 8)
  );

  const positionStyle: React.CSSProperties = placeAbove
    ? {
        left: `${left}px`,
        bottom: `${Math.max(12, window.innerHeight - anchorRect.top + 8)}px`,
        width: `${cardWidth}px`,
        maxHeight: `${maxHeight}px`,
      }
    : {
        left: `${left}px`,
        top: `${Math.min(window.innerHeight - 140, anchorRect.top + anchorRect.height + 8)}px`,
        width: `${cardWidth}px`,
        maxHeight: `${maxHeight}px`,
      };

  const isSingleWord = /^[А-Яа-яЁё-]+$/.test(issue.originalFragment.trim());
  const canAddDictionary = issue.category === 'spelling' && isSingleWord;
  const isLongSentenceIssue = issue.id.startsWith('msc-local-long-');
  const isPassiveIssue = issue.id.startsWith('msc-local-hum-passive-');
  const isContrastIssue = issue.id.startsWith('msc-local-hum-not-x-but-y-');
  const supportsAiRewrite = isLongSentenceIssue || isPassiveIssue || isContrastIssue;

  return (
    <div
      role="dialog"
      aria-label={`Замечание ${issueIndex + 1} из ${totalIssues}. ${meta.shortLabel}`}
      style={positionStyle}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onMouseDown={(e) => e.stopPropagation()}
      className="msc-animate-in msc-paper pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[5px] border border-slate-300 bg-white text-[13.5px] leading-[1.45] text-slate-900 shadow-msc-card dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      <div className="overflow-y-auto p-[14px]">
        {/* Compact Header */}
        <div className="mb-[10px] flex items-center justify-between gap-[8px]">
          <div className="flex min-w-0 items-center gap-[7px]">
            <span
              className="h-[8px] w-[8px] shrink-0 rounded-full"
              style={{ backgroundColor: meta.color }}
            />
            <span className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
              {meta.shortLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-[5px]">
            {totalIssues > 1 && (
              <div className="inline-flex items-center rounded-[3px] border border-slate-200 bg-slate-100 px-[3px] py-[1px] text-[11.5px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <button
                  type="button"
                  title="Предыдущая правка (Alt+←)"
                  aria-label="Предыдущая правка"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onNavigate(-1)}
                  className="rounded-[5px] p-[5px] hover:text-slate-950 dark:hover:text-white"
                >
                  <ChevronLeft className="h-[13px] w-[13px]" aria-hidden="true" />
                </button>
                <span className="px-[3px] tabular-nums">
                  {issueIndex + 1}/{totalIssues}
                </span>
                <button
                  type="button"
                  title="Следующая правка (Alt+→)"
                  aria-label="Следующая правка"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onNavigate(1)}
                  className="rounded-[5px] p-[5px] hover:text-slate-950 dark:hover:text-white"
                >
                  <ChevronRight className="h-[13px] w-[13px]" aria-hidden="true" />
                </button>
              </div>
            )}

            <span
              title={issue.source === 'local' ? 'Локальный движок (офлайн)' : 'Глубокий анализ нейросетью'}
              className="inline-flex items-center gap-[4px] rounded-[3px] bg-slate-100 px-[7px] py-[2px] text-[11.5px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            >
              {issue.source === 'local' ? (
                <>
                  <Cpu className="h-[11.5px] w-[11.5px]" aria-hidden="true" />
                  Офлайн
                </>
              ) : (
                <span className="font-semibold text-brand-700 dark:text-brand-400">ИИ</span>
              )}
            </span>

            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="rounded-[3px] p-[4px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-[15px] w-[15px]" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Clickable Inline Diff */}
        <div className="mb-[10px] flex flex-wrap items-center gap-[7px] rounded-[3px] bg-slate-100 px-[10px] py-[7px] text-[13.5px] dark:bg-slate-800">
          <span className={`min-w-0 break-words font-medium text-slate-700 dark:text-slate-200 ${
            effectiveReplacements.length ? 'line-through decoration-red-500 decoration-2' : ''
          }`}>
            {issue.originalFragment}
          </span>
          {effectiveReplacements.length > 0 && (
            <>
              <ArrowRight className="h-[13px] w-[13px] shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onApplyReplacement(issue, effectiveReplacements[0])}
                className="min-w-0 break-words rounded-[3px] bg-white px-[6px] py-[3px] dark:bg-slate-900 font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
              >
                {effectiveReplacements[0] || 'Удалить'}
              </button>
            </>
          )}
        </div>

        {/* Explanation + "Почему?" */}
        <div className="mb-[12px]">
          <p className="text-[13.5px] leading-[1.45] text-slate-700 dark:text-slate-200">
            {issue.explanation}
          </p>

          {ruleCard && (
            <div className="mt-[7px]">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setShowRule((prev) => !prev)}
                className="inline-flex items-center gap-[5px] rounded-[3px] bg-slate-100 px-[8px] py-[3px] text-[12px] font-semibold text-slate-700 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-brand-400"
              >
                <BookOpen className="h-[12px] w-[12px]" aria-hidden="true" />
                {showRule ? 'Скрыть правило' : 'Почему?'}
              </button>

              {showRule && (
                <div className="mt-[7px] space-y-[4px] rounded-[3px] border border-slate-200 bg-slate-50 px-[10px] py-[8px] text-[12px] leading-[1.45] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {ruleCard.title}
                  </div>
                  <p>{ruleCard.rule}</p>
                  <p className="text-emerald-700 dark:text-emerald-300">
                    <span className="font-semibold">Пример:</span> {ruleCard.exampleGood}
                  </p>
                  {ruleCard.pitfall && (
                    <p className="text-amber-800 dark:text-amber-300">
                      <span className="font-semibold">Не путать:</span> {ruleCard.pitfall}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Replacement buttons */}
        {effectiveReplacements.length > 0 && (
          <div className="mb-[12px] flex flex-wrap gap-[6px]">
            {effectiveReplacements.map((rep, idx) => (
              <button
                key={`${rep}-${idx}`}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onApplyReplacement(issue, rep)}
                className={
                  idx === 0
                    ? 'inline-flex items-center gap-[6px] rounded-[3px] bg-brand-600 px-[11px] py-[6px] text-[13px] font-semibold text-white transition-colors hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300'
                    : 'rounded-[3px] border border-slate-300 bg-slate-50 px-[11px] py-[6px] text-[13px] font-medium text-slate-800 transition-colors hover:border-brand-600 hover:bg-brand-50 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-brand-400 dark:hover:bg-slate-700'
                }
              >
                <span>{rep || 'Удалить'}</span>
                {idx === 0 && (
                  <kbd className="rounded-[4px] bg-black/15 px-[4px] py-[1px] text-[10.5px] font-medium dark:bg-black/15 dark:text-[#081715]">
                    Alt+↵
                  </kbd>
                )}
              </button>
            ))}
          </div>
        )}

        {/* On-demand AI rewrite */}
        {effectiveReplacements.length === 0 && supportsAiRewrite && (
          <div className="mb-[12px]">
            <button
              type="button"
              disabled={loadingSyns}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleSimplifySentence}
              className="inline-flex items-center gap-[6px] rounded-[3px] bg-brand-600 px-[11px] py-[6px] text-[13px] font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-60 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
            >
              {loadingSyns ? (
                <>
                  <Loader2 className="h-[13.5px] w-[13.5px] animate-spin" aria-hidden="true" />
                  {isLongSentenceIssue ? 'Разбиваем предложение...' : 'Переписываем...'}
                </>
              ) : (
                <>
                  <SlidersHorizontal className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                  {isLongSentenceIssue
                    ? 'Разбить и упростить (ИИ)'
                    : isPassiveIssue
                      ? 'Переписать активно (ИИ)'
                      : 'Переписать живо (ИИ)'}
                </>
              )}
            </button>
            {synsError && (
              <p className="mt-[6px] text-[12px] text-amber-800 dark:text-amber-300">
                {synsError}
              </p>
            )}
          </div>
        )}

        {/* On-demand AI synonyms */}
        {effectiveReplacements.length === 0 &&
          !supportsAiRewrite &&
          issue.category === 'style' &&
          isSingleWord && (
            <div className="mb-[12px]">
              <button
                type="button"
                disabled={loadingSyns}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleLoadSyns}
                className="inline-flex items-center gap-[6px] rounded-[3px] bg-[#6D28D9] px-[11px] py-[6px] text-[13px] font-semibold text-white transition-colors hover:bg-[#5B21B6] disabled:opacity-60"
              >
                {loadingSyns ? (
                  <>
                    <Loader2 className="h-[13.5px] w-[13.5px] animate-spin" aria-hidden="true" />
                    Подбираем синонимы...
                  </>
                ) : (
                  <>
                    <BookOpen className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                    Подобрать синонимы (ИИ)
                  </>
                )}
              </button>
              {synsError && (
                <p className="mt-[6px] text-[12px] text-amber-800 dark:text-amber-300">
                  {synsError}
                </p>
              )}
            </div>
          )}

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-[6px] border-t border-slate-200 pt-[9px] dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-[4px]">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onIgnore(issue)}
              className="inline-flex items-center gap-[5px] rounded-[3px] px-[7px] py-[4px] text-[12.5px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <EyeOff className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
              Игнорировать
            </button>

            {canAddDictionary && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onAddToDictionary(issue.originalFragment.trim(), issue)}
                className="inline-flex items-center gap-[5px] rounded-[3px] px-[7px] py-[4px] text-[12.5px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-brand-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-brand-400"
              >
                <BookPlus className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                В словарь
              </button>
            )}

            {!supportsAiRewrite && issue.category === 'style' && isSingleWord && (
              <button
                type="button"
                title="Снять подсветку со всех повторов этого слова в текущем тексте"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onIgnoreWordRepeats(issue)}
                className="inline-flex items-center gap-[4px] rounded-[3px] px-[7px] py-[4px] text-[12.5px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#6D28D9] dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-violet-300"
              >
                Пропустить все
              </button>
            )}
          </div>
          <span className="shrink-0 text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
            Esc закрыть
          </span>
        </div>
      </div>
    </div>
  );
};
