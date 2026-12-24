import React, { useEffect, useState } from 'react';
import {
  BookPlus,
  EyeOff,
  X,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Loader2,
  BookMarked,
  TextQuote,
} from 'lucide-react';
import type { ParaphraseResult, SynonymsResult, TextIssue } from '../../types';
import { CATEGORY_META } from '../../core/constants';
import { getRuleCardForIssue } from '../../core/ruleHandbook';
import { OfflineDictIcon, QuillNibIcon } from '../../shared/BrandIcons';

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
      className="msc-animate-in msc-paper pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[12px] border border-line-card text-[13.5px] leading-[1.45] text-slate-900 dark:border-line-darkCard dark:text-slate-100"
    >
      <div className="overflow-y-auto p-[14px]">
        {/* Compact Header */}
        <div className="mb-[10px] flex items-center justify-between gap-[8px]">
          <div className="flex min-w-0 items-center gap-[7px]">
            <span className={`h-[8px] w-[8px] shrink-0 rounded-full ${meta.dotClass}`} />
            <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-slate-900 dark:text-slate-100">
              {meta.shortLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-[5px]">
            {totalIssues > 1 && (
              <div className="inline-flex items-center rounded-full border border-line-ui bg-paper-soft px-[2px] py-[1px] text-[11.5px] font-semibold text-slate-700 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-200">
                <button
                  type="button"
                  title="Предыдущая правка (Alt+←)"
                  aria-label="Предыдущая правка"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onNavigate(-1)}
                  className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-full hover:text-slate-950 dark:hover:text-slate-100"
                >
                  <ChevronLeft className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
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
                  className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-full hover:text-slate-950 dark:hover:text-slate-100"
                >
                  <ChevronRight className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                </button>
              </div>
            )}

            <span
              title={issue.source === 'local' ? 'Локальный движок (офлайн)' : 'Проверка ИИ'}
              className="inline-flex items-center gap-[4px] rounded-full bg-paper-soft px-[8px] py-[2px] text-[11.5px] font-medium text-slate-600 dark:bg-paper-darkSoft dark:text-slate-300"
            >
              {issue.source === 'local' ? (
                <>
                  <OfflineDictIcon className="h-[11.5px] w-[11.5px]" />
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
              className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
            >
              <X className="h-[15px] w-[15px]" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Read-only Inline Diff Preview (actions live in the single replacement row below) */}
        <div className="mb-[10px] flex flex-wrap items-center gap-[7px] rounded-[8px] bg-paper-soft px-[10px] py-[8px] text-[13.5px] dark:bg-paper-darkSoft">
          <span className={`min-w-0 break-words font-medium text-slate-800 dark:text-slate-200 ${
            effectiveReplacements.length ? 'line-through decoration-msc-spelling decoration-2 dark:decoration-msc-spellingDark' : ''
          }`}>
            {issue.originalFragment}
          </span>
          {effectiveReplacements.length > 0 && (
            <>
              <ArrowRight className="h-[13px] w-[13px] shrink-0 text-slate-500 dark:text-slate-300" aria-hidden="true" />
              <span className="min-w-0 break-words rounded-[8px] bg-msc-insBg px-[7px] py-[2px] font-semibold text-msc-okText dark:bg-msc-insDarkBg dark:text-msc-okDarkText">
                {effectiveReplacements[0] || 'Удалить'}
              </span>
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
                className="inline-flex min-h-7 items-center gap-[5px] rounded-[8px] bg-paper-soft px-[8px] py-[3px] text-[12px] font-semibold text-slate-700 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:bg-paper-darkSoft dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-brand-400"
              >
                <BookMarked className="h-[12px] w-[12px]" aria-hidden="true" />
                {showRule ? 'Скрыть правило' : 'Почему?'}
              </button>

              {showRule && (
                <div className="mt-[7px] space-y-[4px] rounded-[8px] border border-line-card bg-paper-soft px-[10px] py-[8px] text-[12px] leading-[1.45] text-slate-700 dark:border-line-darkCard dark:bg-paper-darkSoft dark:text-slate-200">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {ruleCard.title}
                  </div>
                  <p>{ruleCard.rule}</p>
                  <p className="text-msc-okText dark:text-msc-okDarkText">
                    <span className="font-semibold">Пример:</span> {ruleCard.exampleGood}
                  </p>
                  {ruleCard.pitfall && (
                    <p className="text-msc-warnText dark:text-msc-warnDarkText">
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
                    ? 'inline-flex items-center gap-[6px] rounded-[8px] bg-brand-600 px-[12px] py-[6px] text-[13px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300'
                    : 'rounded-[8px] border border-line-ui bg-paper-soft px-[11px] py-[6px] text-[13px] font-medium text-slate-800 hover:border-brand-600 hover:bg-brand-50 hover:text-brand-700 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:hover:border-brand-400 dark:hover:bg-slate-700'
                }
              >
                <span>{rep || 'Удалить'}</span>
                {idx === 0 && (
                  <kbd className="rounded-[6px] bg-black/15 px-[5px] py-[1px] text-[10.5px] font-medium dark:bg-black/15 dark:text-brand-ink">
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
              className="inline-flex items-center gap-[6px] rounded-[8px] bg-brand-600 px-[11px] py-[6px] text-[13px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 disabled:opacity-60 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
            >
              {loadingSyns ? (
                <>
                  <Loader2 className="h-[13.5px] w-[13.5px] animate-spin" aria-hidden="true" />
                  {isLongSentenceIssue ? 'Разбиваем предложение…' : 'Переписываем…'}
                </>
              ) : (
                <>
                  <QuillNibIcon className="h-[13.5px] w-[13.5px]" />
                  {isLongSentenceIssue
                    ? 'Разбить и упростить (ИИ)'
                    : isPassiveIssue
                      ? 'Переписать активно (ИИ)'
                      : 'Переписать живо (ИИ)'}
                </>
              )}
            </button>
            {synsError && (
              <p className="mt-[6px] text-[12px] text-msc-warnText dark:text-msc-warnDarkText">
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
                className="inline-flex items-center gap-[6px] rounded-[8px] bg-brand-600 px-[11px] py-[6px] text-[13px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 disabled:opacity-60 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
              >
                {loadingSyns ? (
                  <>
                    <Loader2 className="h-[13.5px] w-[13.5px] animate-spin" aria-hidden="true" />
                    Подбираем синонимы…
                  </>
                ) : (
                  <>
                    <TextQuote className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                    Подобрать синонимы (ИИ)
                  </>
                )}
              </button>
              {synsError && (
                <p className="mt-[6px] text-[12px] text-msc-warnText dark:text-msc-warnDarkText">
                  {synsError}
                </p>
              )}
            </div>
          )}

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-[6px] border-t border-line-subtle pt-[9px] dark:border-line-darkSubtle">
          <div className="flex flex-wrap items-center gap-[4px]">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onIgnore(issue)}
              className="inline-flex items-center gap-[5px] rounded-[8px] px-[7px] py-[4px] text-[12.5px] font-medium text-slate-600 transition-colors hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
            >
              <EyeOff className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
              Игнорировать
            </button>

            {canAddDictionary && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onAddToDictionary(issue.originalFragment.trim(), issue)}
                className="inline-flex items-center gap-[5px] rounded-[8px] px-[7px] py-[4px] text-[12.5px] font-medium text-slate-600 transition-colors hover:bg-paper-soft hover:text-brand-700 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-brand-400"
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
                className="inline-flex items-center gap-[4px] rounded-[8px] px-[7px] py-[4px] text-[12.5px] font-medium text-slate-600 transition-colors hover:bg-paper-soft hover:text-brand-700 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-brand-400"
              >
                Пропустить все
              </button>
            )}
          </div>
          <span className="inline-flex shrink-0 items-center gap-[4px] text-[11.5px] font-medium text-slate-500 dark:text-slate-300">
            <kbd className="msc-kbd">Esc</kbd> закрыть
          </span>
        </div>
      </div>
    </div>
  );
};
