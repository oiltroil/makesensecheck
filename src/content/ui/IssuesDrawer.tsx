import { isBatchFixable } from '../../core/issueRanges';
import React, { useMemo, useState } from 'react';
import {
  CheckCheck,
  X,
  ArrowRight,
  EyeOff,
  BookPlus,
  RefreshCw,
  Undo2,
  BookMarked,
  ShieldCheck,
  ArrowRightLeft,
  Settings,
} from 'lucide-react';
import type {
  DetectedTone,
  IssueCategory,
  ProviderId,
  TextIssue,
  TextTone,
} from '../../types';
import { CATEGORY_META, PROVIDER_META, TONE_LABELS } from '../../core/constants';
import { getRuleCardForIssue } from '../../core/ruleHandbook';
import { QuillNibIcon } from '../../shared/BrandIcons';
import { BrandLogo } from '../../shared/BrandLogo';
import { computeBadgeAnchor } from './badgeAnchor';

interface IssuesDrawerProps {
  fieldRect: DOMRect;
  issues: TextIssue[];
  effectiveTone: TextTone;
  detectedTone?: DetectedTone;
  canUndo: boolean;
  offlineOnly: boolean;
  isCheckingLocal: boolean;
  error: string | null;
  needsCloudConsent?: boolean;
  primaryProviderName?: string;
  quickSwitchProvider?: ProviderId | null;
  isCheckingDeep: boolean;
  onApplyOne: (issue: TextIssue, replacement: string) => void;
  onFixAll: (category?: IssueCategory) => void;
  onUndo: () => void;
  onIgnore: (issue: TextIssue) => void;
  onAddToDictionary: (word: string, issue: TextIssue) => void;
  onFocusIssue: (issue: TextIssue) => void;
  onRecheck: () => void;
  onGrantCloudConsent?: () => void;
  onQuickSwitchProvider?: (provider: ProviderId) => void;
  onOpenOptions?: () => void;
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
  needsCloudConsent = false,
  primaryProviderName = 'ИИ',
  quickSwitchProvider = null,
  isCheckingDeep,
  onApplyOne,
  onFixAll,
  onUndo,
  onIgnore,
  onAddToDictionary,
  onFocusIssue,
  onRecheck,
  onGrantCloudConsent,
  onQuickSwitchProvider,
  onOpenOptions,
  onClose,
}) => {
  const [selected, setFilter] = useState<IssueCategory | 'all'>('all');
  const checking = isCheckingDeep || isCheckingLocal;
  const recheckLabel = offlineOnly ? 'Проверить ещё раз офлайн' : 'Перепроверить с ИИ';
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

  const anchor = computeBadgeAnchor(fieldRect);
  const { viewportW, top: badgeTop, height: badgeHeight, right: badgeRight } = anchor;
  const panelWidth = Math.min(380, Math.max(1, viewportW - 20));
  const maxPanelHeight = Math.max(72, Math.min(480, window.innerHeight - 16));
  const minPanelHeight = Math.min(180, maxPanelHeight);
  const clampedRight = Math.min(badgeRight, Math.max(10, viewportW - panelWidth - 10));

  // Avoid covering the active editable text field whenever viewport geometry allows.
  const spaceRightOfField = viewportW - fieldRect.right - 20;
  const spaceBelowField = window.innerHeight - (fieldRect.bottom + 8) - 10;
  const spaceAboveField = fieldRect.top - 18;

  let positionStyle: React.CSSProperties;
  if (spaceRightOfField >= panelWidth) {
    const sideTop = Math.max(8, Math.min(Math.max(8, window.innerHeight - minPanelHeight - 8), fieldRect.top));
    positionStyle = {
      top: `${sideTop}px`,
      left: `${Math.min(viewportW - panelWidth - 10, fieldRect.right + 10)}px`,
      width: `${panelWidth}px`,
      maxHeight: `${Math.max(minPanelHeight, Math.min(maxPanelHeight, window.innerHeight - sideTop - 8))}px`,
    };
  } else if (spaceBelowField >= 220) {
    positionStyle = {
      top: `${fieldRect.bottom + 8}px`,
      right: `${clampedRight}px`,
      width: `${panelWidth}px`,
      maxHeight: `${Math.max(minPanelHeight, Math.min(maxPanelHeight, spaceBelowField))}px`,
    };
  } else if (spaceAboveField >= 220) {
    positionStyle = {
      bottom: `${Math.max(8, window.innerHeight - badgeTop + 8)}px`,
      right: `${clampedRight}px`,
      width: `${panelWidth}px`,
      maxHeight: `${Math.max(minPanelHeight, Math.min(maxPanelHeight, spaceAboveField))}px`,
    };
  } else {
    const fallbackTop = Math.max(8, Math.min(Math.max(8, window.innerHeight - minPanelHeight - 8), badgeTop + badgeHeight + 6));
    const fallbackBelow = Math.max(minPanelHeight, window.innerHeight - fallbackTop - 8);
    positionStyle = {
      top: `${fallbackTop}px`,
      right: `${clampedRight}px`,
      width: `${panelWidth}px`,
      maxHeight: `${Math.min(maxPanelHeight, fallbackBelow)}px`,
    };
  }

  const tonePillClass =
    detectedTone?.sentiment === 'caution'
      ? 'bg-msc-warnBg text-msc-warnText dark:bg-msc-warnDarkBg dark:text-msc-warnDarkText'
      : detectedTone?.sentiment === 'positive'
        ? 'bg-msc-okBg text-msc-okText dark:bg-msc-okDarkBg dark:text-msc-okDarkText'
        : detectedTone?.sentiment === 'formal'
          ? 'bg-brand-100 text-brand-800 dark:bg-brand-900 dark:text-brand-300'
          : 'bg-paper-soft text-slate-600 dark:bg-paper-darkSoft dark:text-slate-300';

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
      className="msc-animate-in msc-paper pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[12px] border border-line-card text-[13.5px] leading-[1.45] text-slate-900 dark:border-line-darkCard dark:text-slate-100"
    >
      {/* Slim Header (FloatingBadge next to drawer carries the mascot; header uses editorial nib) */}
      <div className="flex items-center justify-between gap-[8px] border-b border-line-subtle px-[13px] py-[10px] dark:border-line-darkSubtle">
        <div className="flex min-w-0 items-center gap-[8px]">
          <QuillNibIcon className="h-[17px] w-[17px] shrink-0 text-fur-accent dark:text-fur-darkAccent" />
          <div className="flex min-w-0 items-center gap-[7px]">
            <span className="text-[14px] font-semibold tracking-[-0.015em] text-slate-900 dark:text-slate-100">
              MakeSenseCheck
            </span>
            <span
              title={
                detectedTone
                  ? `Определённый тон: ${detectedTone.label} (целевой: ${TONE_LABELS[effectiveTone].label})`
                  : `Целевой тон: ${TONE_LABELS[effectiveTone].label}`
              }
              className={`truncate rounded-full px-[8px] py-[1.5px] text-[11.5px] font-medium ${tonePillClass}`}
            >
              {detectedTone
                ? `Определён: ${detectedTone.label}`
                : `Тон: ${TONE_LABELS[effectiveTone].label}`}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[3px]">
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              title="Отменить последнюю замену MakeSenseCheck"
              className="inline-flex min-h-7 items-center gap-[4px] rounded-[8px] px-[7px] py-[4px] text-[12px] font-semibold text-brand-700 transition-colors hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-950/60"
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
            className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 transition-colors hover:bg-paper-soft hover:text-brand-700 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-brand-400"
          >
            <RefreshCw
              className={`h-[15px] w-[15px] ${checking ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель"
            className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 transition-colors hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
          >
            <X className="h-[15px] w-[15px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Category Filter Pills (shown only when >= 2 categories exist to save vertical space) */}
      {activeCategoryCount >= 2 && (
        <div className="flex flex-wrap items-center gap-[5px] border-b border-line-subtle px-[12px] py-[7px] dark:border-line-darkSubtle">
          <button
            type="button"
            onClick={() => setFilter('all')}
            aria-pressed={filter === 'all'}
            className={`rounded-full px-[10px] py-[4px] text-[12px] font-semibold tabular-nums transition-colors ${
              filter === 'all'
                ? 'bg-slate-900 text-brand-onLight dark:bg-slate-100 dark:text-brand-ink'
                : 'bg-paper-soft text-slate-700 hover:bg-slate-200 dark:bg-paper-darkSoft dark:text-slate-200 dark:hover:bg-slate-700'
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
                className={`inline-flex items-center gap-[5px] rounded-full px-[10px] py-[4px] text-[12px] font-semibold tabular-nums transition-colors ${
                  active
                    ? meta.pillActiveClass
                    : 'bg-paper-soft text-slate-700 hover:bg-slate-200 dark:bg-paper-darkSoft dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span
                  className={`h-[7px] w-[7px] rounded-full ${active ? 'bg-current opacity-85' : meta.dotClass}`}
                />
                {meta.shortLabel} ({counts[cat]})
              </button>
            );
          })}
        </div>
      )}

      {/* Compact Bulk Fix Bar (quiet secondary style when only 1 issue so single replacement button stays primary) */}
      {fixableCount > 0 && (
        <div className="flex items-center gap-[6px] border-b border-line-subtle bg-paper-soft px-[12px] py-[8px] dark:border-line-darkSubtle dark:bg-paper-darkSoft">
          <button
            type="button"
            onClick={() => onFixAll(filter === 'all' ? undefined : filter)}
            className={
              fixableCount >= 2
                ? 'inline-flex flex-1 items-center justify-center gap-[6px] rounded-[8px] bg-brand-600 px-[12px] py-[6px] text-[13px] font-semibold text-brand-onLight tabular-nums shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300'
                : 'inline-flex flex-1 items-center justify-center gap-[6px] rounded-[8px] border border-line-ui bg-paper-surface px-[12px] py-[5px] text-[12.5px] font-semibold text-slate-800 tabular-nums hover:border-brand-600 hover:text-brand-700 dark:border-line-darkUi dark:bg-paper-darkSurface dark:text-slate-100 dark:hover:border-brand-400 dark:hover:text-brand-300'
            }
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
                className="inline-flex items-center gap-[4px] rounded-[8px] border border-msc-errBorder bg-msc-errBg px-[9px] py-[6px] text-[12px] font-semibold text-msc-errText tabular-nums transition-colors hover:opacity-90 dark:border-msc-errDarkBorder dark:bg-msc-errDarkBg dark:text-msc-errDarkText"
              >
                Орфография ({spellingFixableCount})
              </button>
            )}
        </div>
      )}

      {/* Issues List */}
      <div className="flex-1 space-y-[8px] overflow-y-auto overscroll-contain p-[10px]">
        {error && issues.length > 0 && (
          <div
            role="alert"
            className="space-y-[7px] break-words rounded-[8px] border border-msc-warnBorder bg-msc-warnBg px-[9px] py-[8px] text-[12px] text-msc-warnText dark:border-msc-warnDarkBorder dark:bg-msc-warnDarkBg dark:text-msc-warnDarkText"
          >
            <div>{error}</div>
            <div className="flex flex-wrap items-center gap-[6px]">
              {needsCloudConsent && onGrantCloudConsent ? (
                <button
                  type="button"
                  onClick={onGrantCloudConsent}
                  className="inline-flex min-h-7 items-center gap-[5px] rounded-[8px] bg-brand-600 px-[9px] py-[4px] text-[11.5px] font-semibold text-brand-onLight hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
                >
                  <ShieldCheck className="h-[13px] w-[13px]" aria-hidden="true" />
                  Разрешить ({primaryProviderName})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checking}
                  onClick={onRecheck}
                  className="inline-flex min-h-7 items-center gap-[5px] rounded-[8px] bg-brand-600 px-[9px] py-[4px] text-[11.5px] font-semibold text-brand-onLight hover:bg-brand-700 disabled:opacity-60 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
                >
                  <RefreshCw className="h-[13px] w-[13px]" aria-hidden="true" />
                  Повторить
                </button>
              )}
              {!needsCloudConsent && quickSwitchProvider && onQuickSwitchProvider && (
                <button
                  type="button"
                  onClick={() => onQuickSwitchProvider(quickSwitchProvider)}
                  className="inline-flex min-h-7 items-center gap-[5px] rounded-[8px] border border-msc-warnBorder bg-paper-surface px-[9px] py-[4px] text-[11.5px] font-semibold text-msc-warnText hover:bg-paper-soft dark:border-msc-warnDarkBorder dark:bg-paper-darkSurface dark:text-msc-warnDarkText"
                >
                  <ArrowRightLeft className="h-[13px] w-[13px]" aria-hidden="true" />
                  На {PROVIDER_META[quickSwitchProvider].shortName}
                </button>
              )}
              {onOpenOptions && (
                <button
                  type="button"
                  onClick={onOpenOptions}
                  className="inline-flex min-h-7 items-center gap-[5px] rounded-[8px] border border-msc-warnBorder bg-paper-surface px-[9px] py-[4px] text-[11.5px] font-semibold text-msc-warnText hover:bg-paper-soft dark:border-msc-warnDarkBorder dark:bg-paper-darkSurface dark:text-msc-warnDarkText"
                >
                  <Settings className="h-[13px] w-[13px]" aria-hidden="true" />
                  Настройки
                </button>
              )}
            </div>
          </div>
        )}
        {filteredIssues.length === 0 ? (
          <div role="status" className="flex flex-col items-center justify-center gap-[8px] py-[20px] text-center">
            <BrandLogo size={50} framed mood={checking ? 'thinking' : error ? 'error' : 'happy'} />
            <div>
              <div className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
                {checking ? 'Проверяем текст…' : error || 'Замечаний нет'}
              </div>
              {!checking && !error && (
                <div className="mt-[2px] text-[12px] text-slate-600 dark:text-slate-300">
                  Свинка проверила, можно отправлять
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={checking}
              hidden={checking}
              onClick={onRecheck}
              className="mt-[2px] inline-flex items-center gap-[6px] rounded-[8px] border border-line-ui bg-paper-soft px-[12px] py-[6px] text-[12.5px] font-semibold text-slate-900 hover:border-brand-600 hover:bg-paper-surface dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:hover:border-brand-400 dark:hover:bg-paper-darkSurface"
            >
              <RefreshCw className="h-[13.5px] w-[13.5px] text-brand-700 dark:text-brand-400" aria-hidden="true" />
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
                className="rounded-[12px] border border-line-card bg-paper-soft/85 p-[10px] transition-colors hover:border-brand-600 dark:border-line-darkCard dark:bg-paper-darkSoft/85 dark:hover:border-brand-400"
              >
                <div className="mb-[5px] flex items-center justify-between gap-[8px]">
                  <button
                    type="button"
                    onClick={() => onFocusIssue(issue)}
                    className="flex min-w-0 items-center gap-[6px] rounded-[8px] text-left hover:text-brand-700 dark:hover:text-brand-400"
                  >
                    <span className={`h-[8px] w-[8px] shrink-0 rounded-full ${meta.dotClass}`} />
                    <span className="truncate text-[12.5px] font-semibold text-slate-900 dark:text-slate-100">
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
                        className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 hover:bg-paper-surface hover:text-brand-700 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-brand-400"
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
                      className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 hover:bg-paper-surface hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                    >
                      <EyeOff className="h-[14px] w-[14px]" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mb-[6px] flex flex-wrap items-center gap-[6px] text-[13.5px]">
                  <span className="rounded-[8px] bg-msc-delBg px-[7px] py-[1px] font-medium text-msc-errText line-through decoration-msc-spelling decoration-2 dark:bg-msc-delDarkBg dark:text-msc-errDarkText dark:decoration-msc-spellingDark">
                    {issue.originalFragment}
                  </span>
                  {issue.replacements.length > 0 && (
                    <>
                      <ArrowRight className="h-[13px] w-[13px] shrink-0 text-slate-500 dark:text-slate-300" aria-hidden="true" />
                      <span className="rounded-[8px] bg-msc-insBg px-[7px] py-[1px] font-semibold text-msc-okText dark:bg-msc-insDarkBg dark:text-msc-okDarkText">
                        {issue.replacements[0] || 'Удалить'}
                      </span>
                    </>
                  )}
                </div>

                <p className="mb-[7px] text-[13px] leading-[1.4] text-slate-600 dark:text-slate-300">
                  {issue.replacements.length > 0 && !isBatchFixable(issue) && (
                    <strong title="Не исправляется общей кнопкой: выберите вариант вручную">
                      На выбор ·{' '}
                    </strong>
                  )}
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
                      className="inline-flex min-h-7 items-center gap-[4px] rounded-[8px] bg-paper-surface px-[8px] py-[2px] text-[11.5px] font-semibold text-slate-700 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:bg-slate-700 dark:text-slate-200 dark:hover:text-brand-400"
                    >
                      <BookMarked className="h-[11.5px] w-[11.5px]" aria-hidden="true" />
                      {isRuleOpen ? 'Скрыть правило' : 'Почему?'}
                    </button>
                    {isRuleOpen && (
                      <div className="mt-[6px] space-y-[4px] rounded-[8px] border border-line-card bg-paper-surface px-[9px] py-[7px] text-[12px] leading-[1.4] text-slate-700 dark:border-line-darkCard dark:bg-paper-darkSurface dark:text-slate-200">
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
                            ? 'rounded-[8px] bg-brand-600 px-[11px] py-[4.5px] text-[12.5px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300'
                            : 'rounded-[8px] border border-line-ui bg-paper-surface px-[10px] py-[4.5px] text-[12.5px] font-medium text-slate-800 hover:border-brand-600 dark:border-line-darkUi dark:bg-paper-darkSurface dark:text-slate-100 dark:hover:border-brand-400'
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
      <div className="flex items-center justify-between border-t border-line-subtle px-[12px] py-[7px] text-[11px] text-slate-600 dark:border-line-darkSubtle dark:text-slate-300">
        <span className="inline-flex items-center gap-[4px]">
          <kbd className="msc-kbd">Alt+←/→</kbd> навигация · <kbd className="msc-kbd">Alt+↵</kbd> принять
        </span>
        {!offlineOnly && (
          <span className="inline-flex items-center gap-[4px]">
            <kbd className="msc-kbd">Ctrl+Shift+E</kbd> ИИ
          </span>
        )}
      </div>
    </div>
  );
};
