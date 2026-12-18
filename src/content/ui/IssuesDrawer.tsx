import { isBatchFixable } from '../../core/issueRanges';
import React, { useMemo, useState } from 'react';
import {
  CheckCheck,
  X,
  ArrowRight,
  EyeOff,
  BookPlus,
  RotateCw,
  Undo2,
  BookOpen,
} from 'lucide-react';
import type {
  DetectedTone,
  IssueCategory,
  TextIssue,
  TextTone,
} from '../../types';
import { CATEGORY_META, TONE_LABELS } from '../../core/constants';
import { getRuleCardForIssue } from '../../core/ruleHandbook';
import { BrandLogo } from '../../shared/BrandLogo';

interface IssuesDrawerProps {
  fieldRect: DOMRect;
  issues: TextIssue[];
  effectiveTone: TextTone;
  detectedTone?: DetectedTone;
  canUndo: boolean;
  offlineOnly: boolean;
  isCheckingLocal: boolean;
  error: string | null;
  isCheckingDeep: boolean;
  onApplyOne: (issue: TextIssue, replacement: string) => void;
  onFixAll: (category?: IssueCategory) => void;
  onUndo: () => void;
  onIgnore: (issue: TextIssue) => void;
  onAddToDictionary: (word: string, issue: TextIssue) => void;
  onFocusIssue: (issue: TextIssue) => void;
  onRecheck: () => void;
  onClose: () => void;
}

export const IssuesDrawer: React.FC<IssuesDrawerProps> = ({
  fieldRect,
  issues,
  effectiveTone,
  detectedTone,
  canUndo,
  offlineOnly,
  isCheckingLocal,
  error,
  isCheckingDeep,
  onApplyOne,
  onFixAll,
  onUndo,
  onIgnore,
  onAddToDictionary,
  onFocusIssue,
  onRecheck,
  onClose,
}) => {
  const [selected, setFilter] = useState<IssueCategory | 'all'>('all');
  const checking = isCheckingDeep || isCheckingLocal;
  const recheckLabel = offlineOnly ? 'Проверить ещё раз офлайн' : 'Перепроверить нейросетью';
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const map: Record<IssueCategory, number> = {
      spelling: 0,
      punctuation: 0,
      logic: 0,
      style: 0,
    };
    for (const iss of issues) {
      map[iss.category]++;
    }
    return map;
  }, [issues]);

  // The last issue in a category can disappear while others remain.
  // Keep the remaining issues reachable even after the filter bar disappears.
  const filter = selected !== 'all' && counts[selected] ? selected : 'all';
  React.useEffect(() => {
    if (selected !== filter) setFilter('all');
  }, [selected, filter]);

  const activeCategoryCount = useMemo(
    () => (['spelling', 'punctuation', 'logic', 'style'] as IssueCategory[]).filter((c) => counts[c] > 0).length,
    [counts]
  );

  const filteredIssues = useMemo(
    () => (filter === 'all' ? issues : issues.filter((i) => i.category === filter)),
    [issues, filter]
  );

  const fixableCount = useMemo(
    () => filteredIssues.filter(isBatchFixable).length,
    [filteredIssues]
  );

  const spellingFixableCount = useMemo(
    () => issues.filter((i) => i.category === 'spelling' && isBatchFixable(i)).length,
    [issues]
  );

  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const panelWidth = Math.min(390, Math.max(1, viewportW - 20));
  const maxPanelHeight = Math.min(480, window.innerHeight - 64);

  // Align relative to the bottom-right FloatingBadge without obscuring active text
  const isSingleLine = fieldRect.height < 48;
  const badgeHeight = 28;
  const badgeTop = Math.max(
    6,
    Math.min(
      window.innerHeight - badgeHeight - 6,
      isSingleLine ? fieldRect.top + (fieldRect.height - badgeHeight) / 2 : fieldRect.bottom - badgeHeight - 8
    )
  );
  const right = Math.max(10, viewportW - fieldRect.right + 10);
  const clampedRight = Math.min(right, Math.max(10, viewportW - panelWidth - 10));

  const spaceBelow = Math.max(0, window.innerHeight - (badgeTop + badgeHeight + 8) - 10);
  const spaceAbove = Math.max(0, badgeTop - 16);
  const openBelow = spaceBelow >= 260 || spaceBelow >= spaceAbove;

  const positionStyle: React.CSSProperties = openBelow
    ? {
        top: `${Math.min(window.innerHeight - 160, badgeTop + badgeHeight + 8)}px`,
        right: `${clampedRight}px`,
        width: `${panelWidth}px`,
        maxHeight: `${Math.max(180, Math.min(maxPanelHeight, spaceBelow))}px`,
      }
    : {
        bottom: `${Math.max(10, window.innerHeight - badgeTop + 8)}px`,
        right: `${clampedRight}px`,
        width: `${panelWidth}px`,
        maxHeight: `${Math.max(180, Math.min(maxPanelHeight, spaceAbove))}px`,
      };

  const tonePillClass =
    detectedTone?.sentiment === 'caution'
      ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
      : detectedTone?.sentiment === 'positive'
        ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'
        : detectedTone?.sentiment === 'formal'
          ? 'bg-brand-100 text-brand-800 dark:bg-brand-950/70 dark:text-brand-300'
          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';

  return (
    <div
      role="dialog"
      aria-label="Замечания MakeSenseCheck"
      aria-busy={checking}
      style={positionStyle}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="msc-animate-in msc-paper pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[5px] border border-slate-300 bg-white text-[13.5px] leading-[1.45] text-slate-900 shadow-msc-card dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      {/* Slim Header */}
      <div className="flex items-center justify-between gap-[8px] border-b border-slate-200 px-[12px] py-[9px] dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-[8px]">
          <BrandLogo
            size={22}
            mood={checking ? 'thinking' : issues.length > 0 || error ? 'alert' : 'happy'}
            className="shrink-0"
          />
          <div className="flex min-w-0 items-center gap-[7px]">
            <span className="text-[14px] font-bold tracking-tight text-slate-900 dark:text-white">
              MakeSenseCheck
            </span>
            <span
              title={
                detectedTone
                  ? `Определённый тон: ${detectedTone.label} (целевой: ${TONE_LABELS[effectiveTone].label})`
                  : `Целевой тон: ${TONE_LABELS[effectiveTone].label}`
              }
              className={`truncate rounded-full px-[7px] py-[1px] text-[11.5px] font-medium ${tonePillClass}`}
            >
              {detectedTone ? detectedTone.label : TONE_LABELS[effectiveTone].label}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[3px]">
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              title="Отменить последнюю замену MakeSenseCheck"
              className="inline-flex cursor-pointer items-center gap-[4px] rounded-[3px] px-[7px] py-[4px] text-[12px] font-semibold text-brand-700 transition-colors hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/60"
            >
              <Undo2 className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
              Отменить
            </button>
          )}
          <button
            type="button"
            onClick={onRecheck}
            disabled={checking}
            aria-label={recheckLabel}
            title={`${recheckLabel} (Ctrl+Shift+E)`}
            className="cursor-pointer rounded-[3px] p-[5px] text-slate-600 transition-colors hover:bg-slate-100 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-brand-400"
          >
            <RotateCw
              className={`h-[15px] w-[15px] ${checking ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель"
            className="cursor-pointer rounded-[3px] p-[5px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-[15px] w-[15px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Category Filter Pills (shown only when >= 2 categories exist to save vertical space) */}
      {activeCategoryCount >= 2 && (
        <div className="flex flex-wrap items-center gap-[5px] border-b border-slate-200 px-[12px] py-[7px] dark:border-slate-800">
          <button
            type="button"
            onClick={() => setFilter('all')}
            aria-pressed={filter === 'all'}
            className={`cursor-pointer rounded-[3px] px-[8px] py-[4px] text-[12px] font-semibold transition-colors ${
              filter === 'all'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            Все ({issues.length})
          </button>
          {(['spelling', 'punctuation', 'logic', 'style'] as IssueCategory[]).map((cat) => {
            if (counts[cat] === 0) return null;
            const meta = CATEGORY_META[cat];
            const active = filter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                aria-pressed={active}
                className={`inline-flex cursor-pointer items-center gap-[5px] rounded-[3px] px-[8px] py-[4px] text-[12px] font-semibold transition-colors ${
                  active
                    ? 'text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
                style={active ? { backgroundColor: meta.color } : undefined}
              >
                <span
                  className="h-[7px] w-[7px] rounded-full"
                  style={{ backgroundColor: active ? '#FFFFFF' : meta.color }}
                />
                {meta.shortLabel} ({counts[cat]})
              </button>
            );
          })}
        </div>
      )}

      {/* Compact Bulk Fix Bar */}
      {fixableCount > 0 && (
        <div className="flex items-center gap-[6px] border-b border-slate-200 bg-slate-50 px-[12px] py-[8px] dark:border-slate-800 dark:bg-slate-800/60">
          <button
            type="button"
            onClick={() => onFixAll(filter === 'all' ? undefined : filter)}
            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-[6px] rounded-[3px] bg-brand-600 px-[12px] py-[6px] text-[13px] font-semibold text-white transition-colors hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
          >
            <CheckCheck className="h-[15px] w-[15px]" aria-hidden="true" />
            {filter === 'all'
              ? `Исправить ${fixableCount === filteredIssues.length ? 'всё' : 'явные'} (${fixableCount})`
              : `Исправить выбранные (${fixableCount})`}
          </button>

          {filter === 'all' &&
            spellingFixableCount > 0 &&
            spellingFixableCount < fixableCount && (
              <button
                type="button"
                onClick={() => onFixAll('spelling')}
                className="inline-flex cursor-pointer items-center gap-[4px] rounded-[3px] border border-red-300 bg-red-50 px-[9px] py-[6px] text-[12px] font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200"
              >
                Орфография ({spellingFixableCount})
              </button>
            )}
        </div>
      )}

      {/* Issues List */}
      <div className="flex-1 space-y-[8px] overflow-y-auto overscroll-contain p-[10px]">
        {error && issues.length > 0 && (
          <div role="alert" className="break-words px-[4px] text-amber-800 dark:text-amber-200">{error}</div>
        )}
        {filteredIssues.length === 0 ? (
          <div role="status" className="flex flex-col items-center justify-center gap-[8px] py-[18px] text-center">
            <BrandLogo size={52} variant="mascot" mood={checking ? 'thinking' : error ? 'alert' : 'happy'} />
            <div className="text-[13.5px] font-semibold text-slate-800 dark:text-slate-100">
              {checking ? 'Проверяем текст…' : error || 'Замечаний нет'}
            </div>
            <button
              type="button"
              disabled={checking}
              hidden={checking}
              onClick={onRecheck}
              className="mt-[2px] inline-flex cursor-pointer items-center gap-[6px] rounded-[3px] bg-slate-100 px-[12px] py-[6px] text-[12.5px] font-semibold text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <RotateCw className="h-[13.5px] w-[13.5px] text-brand-700 dark:text-brand-400" aria-hidden="true" />
              {recheckLabel}
            </button>
          </div>
        ) : (
          filteredIssues.map((issue) => {
            const meta = CATEGORY_META[issue.category];
            const isSingleWord = /^[А-Яа-яЁё-]+$/.test(issue.originalFragment.trim());
            const ruleCard = getRuleCardForIssue(issue);
            const isRuleOpen = expandedRuleId === issue.id;
            return (
              <article
                key={issue.id}
                className="rounded-[3px] border border-slate-200 bg-white p-[10px] transition-colors hover:border-brand-600 dark:border-slate-700 dark:bg-slate-800/80 dark:hover:border-brand-400"
              >
                <div className="mb-[5px] flex items-center justify-between gap-[8px]">
                  <button
                    type="button"
                    onClick={() => onFocusIssue(issue)}
                    className="flex min-w-0 cursor-pointer items-center gap-[6px] rounded-[4px] text-left hover:text-brand-700 dark:hover:text-brand-400"
                  >
                    <span
                      className="h-[8px] w-[8px] shrink-0 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="truncate text-[12.5px] font-semibold text-slate-800 dark:text-slate-100">
                      {meta.shortLabel}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-[3px]">
                    {issue.category === 'spelling' && isSingleWord && (
                      <button
                        type="button"
                        aria-label="Добавить в личный словарь"
                        title="В личный словарь"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToDictionary(issue.originalFragment.trim(), issue);
                        }}
                        className="cursor-pointer rounded-[3px] p-[4px] text-slate-500 hover:bg-slate-100 hover:text-brand-700 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-brand-400"
                      >
                        <BookPlus className="h-[14px] w-[14px]" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Игнорировать замечание"
                      title="Игнорировать"
                      onClick={(e) => {
                        e.stopPropagation();
                        onIgnore(issue);
                      }}
                      className="cursor-pointer rounded-[3px] p-[4px] text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                      <EyeOff className="h-[14px] w-[14px]" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mb-[6px] flex flex-wrap items-center gap-[6px] text-[13.5px]">
                  <span className="rounded-[5px] bg-red-50 px-[7px] py-[1px] font-medium text-slate-800 line-through decoration-red-500 decoration-2 dark:bg-red-950/60 dark:text-slate-100">
                    {issue.originalFragment}
                  </span>
                  {issue.replacements.length > 0 && (
                    <>
                      <ArrowRight className="h-[13px] w-[13px] shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span className="rounded-[5px] bg-emerald-50 px-[7px] py-[1px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {issue.replacements[0] || 'Удалить'}
                      </span>
                    </>
                  )}
                </div>

                <p className="mb-[7px] text-[13px] leading-[1.4] text-slate-600 dark:text-slate-300">
                  {issue.replacements.length > 0 && !isBatchFixable(issue) && <strong>Вручную · </strong>}
                  {issue.explanation}
                </p>

                {ruleCard && (
                  <div className="mb-[7px]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedRuleId(isRuleOpen ? null : issue.id);
                      }}
                      className="inline-flex cursor-pointer items-center gap-[4px] rounded-[5px] bg-slate-100 px-[7px] py-[2px] text-[11.5px] font-semibold text-slate-700 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:bg-slate-700 dark:text-slate-200 dark:hover:text-brand-400"
                    >
                      <BookOpen className="h-[11.5px] w-[11.5px]" aria-hidden="true" />
                      {isRuleOpen ? 'Скрыть правило' : 'Почему?'}
                    </button>
                    {isRuleOpen && (
                      <div className="mt-[6px] space-y-[4px] rounded-[7px] border border-slate-200 bg-slate-50 px-[9px] py-[7px] text-[12px] leading-[1.4] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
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

                {issue.replacements.length > 0 && (
                  <div className="flex flex-wrap gap-[5px]">
                    {issue.replacements.map((rep, idx) => (
                      <button
                        key={`${rep}-${idx}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onApplyOne(issue, rep);
                        }}
                        className={
                          idx === 0
                            ? 'cursor-pointer rounded-[3px] bg-brand-600 px-[10px] py-[4px] text-[12.5px] font-semibold text-white hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300'
                            : 'cursor-pointer rounded-[3px] border border-slate-300 bg-slate-50 px-[10px] py-[4px] text-[12.5px] font-medium text-slate-800 hover:border-brand-600 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100 dark:hover:border-brand-400'
                        }
                      >
                        {rep || 'Удалить'}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Footer hint */}
      <div className="flex items-center justify-between border-t border-slate-200 px-[12px] py-[6px] text-[11.5px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
        <span>Alt+←/→ навигация · Alt+↵ принять</span>
        <span>Ctrl+Shift+E проверить</span>
      </div>
    </div>
  );
};
