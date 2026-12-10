import React, { useEffect, useState } from 'react';
import {
  BookPlus,
  EyeOff,
  X,
  ArrowRight,
  Sparkles,
  Cpu,
  ChevronLeft,
  ChevronRight,
  Loader2,
  BookOpen,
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
  const cardWidth = Math.min(390, Math.max(240, window.innerWidth - 24));

  let left = anchorRect.left;
  if (left + cardWidth > window.innerWidth - 12) {
    left = window.innerWidth - cardWidth - 12;
  }
  if (left < 12) left = 12;

  const spaceAbove = Math.max(0, anchorRect.top - 12);
  const spaceBelow = Math.max(0, window.innerHeight - (anchorRect.top + anchorRect.height) - 12);
  // Prefer opening upward so long explanations and buttons never get cut off at the bottom
  const placeAbove = spaceAbove >= 180 || spaceAbove >= spaceBelow;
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
      style={positionStyle}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onMouseDown={(e) => e.stopPropagation()}
      className="msc-animate-in pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[10px] border border-slate-300 bg-white text-[14px] leading-[1.45] text-slate-900 shadow-msc-card dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      {/* Top color accent bar */}
      <div className="h-[4px] w-full shrink-0" style={{ backgroundColor: meta.color }} />

      <div className="overflow-y-auto p-[16px]">
        {/* Header */}
        <div className="mb-[10px] flex items-center justify-between gap-[8px]">
          <div className="flex items-center gap-[8px] min-w-0">
            <span
              className="h-[10px] w-[10px] shrink-0 rounded-full"
              style={{ backgroundColor: meta.color }}
            />
            <span className="truncate text-[14px] font-semibold text-slate-900 dark:text-white">
              {meta.label}
            </span>
          </div>

          <div className="flex items-center gap-[6px] shrink-0">
            {totalIssues > 1 && (
              <div className="inline-flex items-center rounded-[8px] border border-slate-200 bg-slate-100 px-[4px] py-[2px] text-[12px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <button
                  type="button"
                  title="Предыдущая правка (Alt+←)"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onNavigate(-1)}
                  className="p-[2px] hover:text-slate-950 dark:hover:text-white"
                >
                  <ChevronLeft className="h-[14px] w-[14px]" />
                </button>
                <span className="px-[4px]">
                  {issueIndex + 1}/{totalIssues}
                </span>
                <button
                  type="button"
                  title="Следующая правка (Alt+→)"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onNavigate(1)}
                  className="p-[2px] hover:text-slate-950 dark:hover:text-white"
                >
                  <ChevronRight className="h-[14px] w-[14px]" />
                </button>
              </div>
            )}

            <span
              title={issue.source === 'local' ? 'Локальный движок (офлайн)' : 'Глубокий анализ нейросетью'}
              className="inline-flex items-center gap-[4px] rounded-full bg-slate-100 px-[8px] py-[2px] text-[12px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            >
              {issue.source === 'local' ? (
                <>
                  <Cpu className="h-[12px] w-[12px]" />
                  Офлайн
                </>
              ) : (
                <>
                  <Sparkles className="h-[12px] w-[12px] text-blue-500" />
                  ИИ
                </>
              )}
            </span>

            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="rounded-[8px] p-[4px] text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-[16px] w-[16px]" />
            </button>
          </div>
        </div>

        {/* Original fragment -> replacement preview */}
        <div className="mb-[12px] flex flex-wrap items-center gap-[8px] rounded-[10px] bg-slate-100 px-[12px] py-[8px] text-[14px] dark:bg-slate-800/90">
          <span className="font-medium text-slate-700 line-through decoration-red-400 decoration-2 dark:text-slate-200 break-words">
            {issue.originalFragment}
          </span>
          {effectiveReplacements[0] && (
            <>
              <ArrowRight className="h-[14px] w-[14px] shrink-0 text-slate-400" />
              <span className="font-semibold text-emerald-700 dark:text-emerald-300 break-words">
                {effectiveReplacements[0]}
              </span>
            </>
          )}
        </div>

        {/* Explanation + expandable "Почему?" Russian rule card */}
        <div className="mb-[14px]">
          <p className="text-[14px] leading-[1.45] text-slate-700 dark:text-slate-200">
            {issue.explanation}
          </p>

          {ruleCard && (
            <div className="mt-[8px]">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setShowRule((prev) => !prev)}
                className="inline-flex items-center gap-[5px] rounded-[6px] bg-slate-100 px-[8px] py-[3px] text-[12px] font-semibold text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-blue-300"
              >
                <BookOpen className="h-[12.5px] w-[12.5px]" />
                {showRule ? 'Скрыть правило' : 'Почему?'}
              </button>

              {showRule && (
                <div className="mt-[8px] space-y-[5px] rounded-[8px] border border-slate-200 bg-slate-50 px-[10px] py-[8px] text-[12.5px] leading-[1.45] text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {ruleCard.title}
                  </div>
                  <p>{ruleCard.rule}</p>
                  <p className="text-emerald-700 dark:text-emerald-300">
                    <span className="font-semibold">Пример:</span> {ruleCard.exampleGood}
                  </p>
                  {ruleCard.pitfall && (
                    <p className="text-amber-700 dark:text-amber-300">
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
          <div className="mb-[14px] flex flex-wrap gap-[8px]">
            {effectiveReplacements.map((rep, idx) => (
              <button
                key={`${rep}-${idx}`}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onApplyReplacement(issue, rep)}
                className={
                  idx === 0
                    ? 'inline-flex items-center gap-[6px] rounded-[6px] bg-blue-600 px-[12px] py-[7px] text-[13.5px] font-semibold text-white transition-colors hover:bg-blue-700'
                    : 'rounded-[6px] border border-slate-300 bg-slate-50 px-[12px] py-[7px] text-[13.5px] font-medium text-slate-800 transition-colors hover:border-blue-600 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-blue-400 dark:hover:bg-slate-700'
                }
              >
                <span>{rep}</span>
                {idx === 0 && (
                  <kbd className="rounded-[4px] bg-white/20 px-[5px] py-[1px] text-[11px] font-medium text-white">
                    Alt+↵
                  </kbd>
                )}
              </button>
            ))}
          </div>
        )}

        {/* On-demand AI rewrite button for offline long-sentence, passive-voice and AI-contrast hints */}
        {effectiveReplacements.length === 0 && supportsAiRewrite && (
          <div className="mb-[14px]">
            <button
              type="button"
              disabled={loadingSyns}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleSimplifySentence}
              className="inline-flex items-center gap-[6px] rounded-[10px] bg-blue-600 px-[12px] py-[7px] text-[13.5px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              {loadingSyns ? (
                <>
                  <Loader2 className="h-[14px] w-[14px] animate-spin" />
                  {isLongSentenceIssue
                    ? 'Разбиваем предложение...'
                    : 'Переписываем активно...'}
                </>
              ) : (
                <>
                  <Sparkles className="h-[14px] w-[14px]" />
                  {isLongSentenceIssue
                    ? 'Разбить и упростить (ИИ)'
                    : isPassiveIssue
                      ? 'Переписать активно (ИИ)'
                      : 'Переписать живо (ИИ)'}
                </>
              )}
            </button>
            {synsError && (
              <p className="mt-[6px] text-[12.5px] text-amber-600 dark:text-amber-400">
                {synsError}
              </p>
            )}
          </div>
        )}

        {/* On-demand AI synonym button for offline tautology/style hints */}
        {effectiveReplacements.length === 0 &&
          !supportsAiRewrite &&
          issue.category === 'style' &&
          isSingleWord && (
          <div className="mb-[14px]">
            <button
              type="button"
              disabled={loadingSyns}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleLoadSyns}
              className="inline-flex items-center gap-[6px] rounded-[10px] bg-violet-600 px-[12px] py-[7px] text-[13.5px] font-semibold text-white shadow-sm transition-colors hover:bg-violet-700 disabled:opacity-60"
            >
              {loadingSyns ? (
                <>
                  <Loader2 className="h-[14px] w-[14px] animate-spin" />
                  Подбираем синонимы...
                </>
              ) : (
                <>
                  <Sparkles className="h-[14px] w-[14px]" />
                  Подобрать синонимы (ИИ)
                </>
              )}
            </button>
            {synsError && (
              <p className="mt-[6px] text-[12.5px] text-amber-600 dark:text-amber-400">
                {synsError}
              </p>
            )}
          </div>
        )}

        {/* Footer actions */}
        <div className="flex items-center justify-between border-t border-slate-200/80 pt-[10px] dark:border-slate-800">
          <div className="flex items-center gap-[8px]">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onIgnore(issue)}
              className="inline-flex items-center gap-[5px] rounded-[8px] px-[8px] py-[5px] text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <EyeOff className="h-[14px] w-[14px]" />
              Игнорировать
            </button>

            {canAddDictionary && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onAddToDictionary(issue.originalFragment.trim(), issue)}
                className="inline-flex items-center gap-[5px] rounded-[8px] px-[8px] py-[5px] text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-blue-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-400"
              >
                <BookPlus className="h-[14px] w-[14px]" />
                В словарь
              </button>
            )}

            {!supportsAiRewrite && issue.category === 'style' && isSingleWord && (
              <button
                type="button"
                title="Снять подсветку со всех повторов этого слова в текущем тексте"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onIgnoreWordRepeats(issue)}
                className="inline-flex items-center gap-[5px] rounded-[8px] px-[8px] py-[5px] text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-violet-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-violet-400"
              >
                Пропустить все
              </button>
            )}
          </div>
          <span className="text-[12px] font-medium text-slate-400">Esc закрыть</span>
        </div>
      </div>
    </div>
  );
};
