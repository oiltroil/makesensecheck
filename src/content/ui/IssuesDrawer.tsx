import React, { useMemo, useState } from 'react';
import {
  CheckCheck,
  X,
  ArrowRight,
  EyeOff,
  BookPlus,
  RotateCw,
  Sparkles,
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
  fieldText: string;
  issues: TextIssue[];
  effectiveTone: TextTone;
  detectedTone?: DetectedTone;
  canUndo: boolean;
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
  const [filter, setFilter] = useState<IssueCategory | 'all'>('all');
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

  const filteredIssues = useMemo(
    () => (filter === 'all' ? issues : issues.filter((i) => i.category === filter)),
    [issues, filter]
  );

  const fixableCount = useMemo(
    () => filteredIssues.filter((i) => i.replacements.length > 0).length,
    [filteredIssues]
  );

  const spellingFixableCount = useMemo(
    () => issues.filter((i) => i.category === 'spelling' && i.replacements.length > 0).length,
    [issues]
  );

  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const panelWidth = Math.min(420, Math.max(260, viewportW - 20));
  const maxPanelHeight = Math.min(480, window.innerHeight - 72);
  const badgeTop = Math.max(6, Math.min(window.innerHeight - 44, fieldRect.top + 6));
  const right = Math.max(10, viewportW - fieldRect.right + 10);
  const clampedRight = Math.min(right, Math.max(10, viewportW - panelWidth - 10));

  const spaceAbove = Math.max(0, badgeTop - 12);
  const spaceBelow = Math.max(0, window.innerHeight - (badgeTop + 42) - 12);
  const openAbove = spaceAbove >= 220 || spaceAbove >= spaceBelow;

  const positionStyle: React.CSSProperties = openAbove
    ? {
        bottom: `${Math.max(10, window.innerHeight - badgeTop + 8)}px`,
        right: `${clampedRight}px`,
        width: `${panelWidth}px`,
        maxHeight: `${Math.max(180, Math.min(maxPanelHeight, spaceAbove - 8))}px`,
      }
    : {
        top: `${Math.min(window.innerHeight - 160, badgeTop + 42)}px`,
        right: `${clampedRight}px`,
        width: `${panelWidth}px`,
        maxHeight: `${Math.max(180, Math.min(maxPanelHeight, spaceBelow - 8))}px`,
      };

  const tonePillClass =
    detectedTone?.sentiment === 'caution'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
      : detectedTone?.sentiment === 'positive'
        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
        : detectedTone?.sentiment === 'formal'
          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';

  return (
    <div
      style={positionStyle}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="msc-animate-in pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[10px] border border-slate-300 bg-white text-[14px] leading-[1.45] text-slate-900 shadow-msc-card dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-[8px] border-b border-slate-200/80 px-[16px] py-[12px] dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-[10px]">
          <BrandLogo
            size={26}
            mood={isCheckingDeep ? 'thinking' : issues.length > 0 ? 'alert' : 'happy'}
            className="shrink-0"
          />
          <div className="flex min-w-0 items-center gap-[8px]">
            <span className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
              MakeSenseCheck
            </span>
            <span
              title={
                detectedTone
                  ? `Определённый тон: ${detectedTone.label} (целевой: ${TONE_LABELS[effectiveTone].label})`
                  : `Целевой тон: ${TONE_LABELS[effectiveTone].label}`
              }
              className={`truncate rounded-full px-[8px] py-[2px] text-[12px] font-medium ${tonePillClass}`}
            >
              {detectedTone ? detectedTone.label : TONE_LABELS[effectiveTone].label}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[4px]">
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              title="Отменить последнюю замену MakeSenseCheck"
              className="inline-flex cursor-pointer items-center gap-[4px] rounded-[8px] px-[8px] py-[5px] text-[12.5px] font-semibold text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
            >
              <Undo2 className="h-[14px] w-[14px]" aria-hidden="true" />
              Отменить
            </button>
          )}
          <button
            type="button"
            onClick={onRecheck}
            disabled={isCheckingDeep}
            aria-label="Перепроверить нейросетью"
            title="Перепроверить нейросетью (Ctrl+Shift+E)"
            className="cursor-pointer rounded-[8px] p-[6px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-400"
          >
            <RotateCw
              className={`h-[16px] w-[16px] ${isCheckingDeep ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель"
            className="cursor-pointer rounded-[8px] p-[6px] text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-[16px] w-[16px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Category Filter Pills */}
      {issues.length > 0 && (
        <div className="flex flex-wrap items-center gap-[6px] border-b border-slate-200/70 px-[14px] py-[10px] dark:border-slate-800">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`cursor-pointer rounded-[8px] px-[10px] py-[5px] text-[12.5px] font-semibold transition-colors ${
              filter === 'all'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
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
                className={`inline-flex cursor-pointer items-center gap-[6px] rounded-[8px] px-[10px] py-[5px] text-[12.5px] font-semibold transition-colors ${
                  active
                    ? 'text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
                style={active ? { backgroundColor: meta.color } : undefined}
              >
                <span
                  className="h-[8px] w-[8px] rounded-full"
                  style={{ backgroundColor: active ? '#FFFFFF' : meta.color }}
                />
                {meta.shortLabel} ({counts[cat]})
              </button>
            );
          })}
        </div>
      )}

      {/* Bulk Fix Actions */}
      {fixableCount > 0 && (
        <div className="flex items-center gap-[8px] border-b border-slate-200/70 bg-slate-50/80 px-[14px] py-[10px] dark:border-slate-800 dark:bg-slate-800/50">
          <button
            type="button"
            onClick={() => onFixAll(filter === 'all' ? undefined : filter)}
            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-[6px] rounded-[8px] bg-blue-600 px-[14px] py-[8px] text-[13.5px] font-semibold text-white transition-colors hover:bg-blue-700 active:scale-[0.99]"
          >
            <CheckCheck className="h-[16px] w-[16px]" aria-hidden="true" />
            {filter === 'all'
              ? `Исправить всё (${fixableCount})`
              : `Исправить выбранные (${fixableCount})`}
          </button>

          {filter === 'all' &&
            spellingFixableCount > 0 &&
            spellingFixableCount < fixableCount && (
              <button
                type="button"
                onClick={() => onFixAll('spelling')}
                className="inline-flex cursor-pointer items-center gap-[5px] rounded-[8px] border border-red-300/70 bg-red-50 px-[10px] py-[8px] text-[12.5px] font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                Орфографию ({spellingFixableCount})
              </button>
            )}
        </div>
      )}

      {/* Issues List */}
      <div className="flex-1 space-y-[10px] overflow-y-auto p-[14px]">
        {filteredIssues.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-[8px] py-[20px] text-center">
            <BrandLogo size={62} variant="mascot" mood="happy" />
            <div className="text-[14px] font-semibold text-slate-800 dark:text-slate-100">
              Ошибок не найдено, текст можно отправлять.
            </div>
            <button
              type="button"
              onClick={onRecheck}
              className="mt-[4px] inline-flex cursor-pointer items-center gap-[6px] rounded-[8px] bg-slate-100 px-[14px] py-[7px] text-[13px] font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Sparkles className="h-[14px] w-[14px] text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Запустить глубокую проверку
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
                className="rounded-[8px] border border-slate-200 bg-white p-[12px] transition-colors hover:border-blue-600 dark:border-slate-700 dark:bg-slate-800/80 dark:hover:border-blue-400"
              >
                <div className="mb-[6px] flex items-center justify-between gap-[8px]">
                  <button
                    type="button"
                    onClick={() => onFocusIssue(issue)}
                    className="flex min-w-0 cursor-pointer items-center gap-[7px] rounded-[4px] text-left hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    <span
                      className="h-[9px] w-[9px] shrink-0 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="truncate text-[13px] font-semibold text-slate-800 dark:text-slate-100">
                      {meta.shortLabel}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-[4px]">
                    {issue.category === 'spelling' && isSingleWord && (
                      <button
                        type="button"
                        aria-label="Добавить в личный словарь"
                        title="В личный словарь"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToDictionary(issue.originalFragment.trim(), issue);
                        }}
                        className="cursor-pointer rounded-[6px] p-[5px] text-slate-500 hover:bg-slate-100 hover:text-blue-600 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <BookPlus className="h-[15px] w-[15px]" aria-hidden="true" />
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
                      className="cursor-pointer rounded-[6px] p-[5px] text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      <EyeOff className="h-[15px] w-[15px]" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mb-[8px] flex flex-wrap items-center gap-[6px] text-[14px]">
                  <span className="rounded-[6px] bg-red-50 px-[8px] py-[2px] font-medium text-slate-700 line-through decoration-red-400 decoration-2 dark:bg-red-950/50 dark:text-slate-200">
                    {issue.originalFragment}
                  </span>
                  {issue.replacements[0] && (
                    <>
                      <ArrowRight className="h-[14px] w-[14px] shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="rounded-[6px] bg-emerald-50 px-[8px] py-[2px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        {issue.replacements[0]}
                      </span>
                    </>
                  )}
                </div>

                <p className="mb-[8px] text-[13.5px] leading-[1.45] text-slate-600 dark:text-slate-300">
                  {issue.explanation}
                </p>

                {ruleCard && (
                  <div className="mb-[8px]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedRuleId(isRuleOpen ? null : issue.id);
                      }}
                      className="inline-flex cursor-pointer items-center gap-[4px] rounded-[6px] bg-slate-100 px-[7px] py-[2px] text-[11.5px] font-semibold text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-700/80 dark:text-slate-300 dark:hover:text-blue-300"
                    >
                      <BookOpen className="h-[11.5px] w-[11.5px]" aria-hidden="true" />
                      {isRuleOpen ? 'Скрыть правило' : 'Почему?'}
                    </button>
                    {isRuleOpen && (
                      <div className="mt-[6px] space-y-[4px] rounded-[8px] border border-slate-200 bg-slate-50 px-[9px] py-[7px] text-[12px] leading-[1.4] text-slate-700 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-200">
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

                {issue.replacements.length > 0 && (
                  <div className="flex flex-wrap gap-[6px]">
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
                            ? 'cursor-pointer rounded-[6px] bg-blue-600 px-[11px] py-[5px] text-[13px] font-semibold text-white hover:bg-blue-700'
                            : 'cursor-pointer rounded-[6px] border border-slate-300 bg-slate-50 px-[11px] py-[5px] text-[13px] font-medium text-slate-700 hover:border-blue-600 dark:border-slate-600 dark:bg-slate-700/70 dark:text-slate-100'
                        }
                      >
                        {rep}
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
      <div className="flex items-center justify-between border-t border-slate-200/70 px-[14px] py-[7px] text-[12px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span>Alt+←/→ навигация · Alt+↵ принять</span>
        <span>Ctrl+Shift+E проверить</span>
      </div>
    </div>
  );
};
