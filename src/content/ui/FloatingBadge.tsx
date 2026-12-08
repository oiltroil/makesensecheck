import React, { useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Sparkles,
  AlertTriangle,
  RotateCw,
  Settings,
  ArrowRightLeft,
} from 'lucide-react';
import type { CheckMode, ProviderId, TextIssue } from '../../types';
import { PROVIDER_META } from '../../core/constants';
import { BrandLogo } from '../../shared/BrandLogo';

interface FloatingBadgeProps {
  fieldRect: DOMRect | null;
  issues: TextIssue[];
  isCheckingDeep: boolean;
  isCheckingLocal: boolean;
  mode: CheckMode;
  hasDeepCheckedCurrent: boolean;
  lastError: string | null;
  isSurfaceDark: boolean;
  isDrawerOpen: boolean;
  quickSwitchProvider: ProviderId | null;
  onTriggerDeepCheck: () => void;
  onToggleDrawer: () => void;
  onQuickSwitchProvider: (provider: ProviderId) => void;
  onOpenOptions: () => void;
}

export const FloatingBadge: React.FC<FloatingBadgeProps> = ({
  fieldRect,
  issues,
  isCheckingDeep,
  isCheckingLocal,
  mode,
  hasDeepCheckedCurrent,
  lastError,
  isSurfaceDark,
  isDrawerOpen,
  quickSwitchProvider,
  onTriggerDeepCheck,
  onToggleDrawer,
  onQuickSwitchProvider,
  onOpenOptions,
}) => {
  const [hovered, setHovered] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  if (!fieldRect || fieldRect.width < 80 || fieldRect.height < 20) return null;
  if (
    fieldRect.bottom < 28 ||
    fieldRect.top > window.innerHeight ||
    fieldRect.right < 0 ||
    fieldRect.left > window.innerWidth
  ) {
    return null;
  }

  const issueCount = issues.length;
  const isBusy = isCheckingDeep || isCheckingLocal;

  // Top-right corner alignment right near the upper border of the field/composer box,
  // vertically centered only for single-line narrow inputs.
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const isSingleLine = fieldRect.height < 44;
  const badgeHeight = 34;
  const top = isSingleLine
    ? Math.max(
        6,
        Math.min(
          window.innerHeight - badgeHeight - 6,
          fieldRect.top + (fieldRect.height - badgeHeight) / 2
        )
      )
    : Math.max(6, Math.min(window.innerHeight - badgeHeight - 6, fieldRect.top + 6));
  const right = Math.max(8, viewportW - fieldRect.right + 10);

  const severityBadgeClass = issues.some((i) => i.category === 'spelling')
    ? 'bg-red-500 text-white shadow-[0_0_10px_rgba(239,68,68,0.55)]'
    : issues.some((i) => i.category === 'punctuation')
      ? 'bg-orange-500 text-white shadow-[0_0_10px_rgba(249,115,22,0.55)]'
      : issues.some((i) => i.category === 'logic')
        ? 'bg-blue-500 text-white shadow-[0_0_10px_rgba(59,130,246,0.55)]'
        : 'bg-violet-500 text-white shadow-[0_0_10px_rgba(139,92,246,0.55)]';

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (lastError) {
      onTriggerDeepCheck();
      return;
    }
    if (mode === 'manual' && !hasDeepCheckedCurrent && issueCount === 0) {
      onTriggerDeepCheck();
      return;
    }
    if (issueCount > 0 || isDrawerOpen) {
      onToggleDrawer();
    } else {
      onTriggerDeepCheck();
    }
  };

  const glassClass = isSurfaceDark
    ? 'border-white/15 bg-slate-900/40 text-slate-100 hover:bg-slate-900/75 hover:border-blue-400/70'
    : 'border-slate-900/10 bg-white/40 text-slate-800 hover:bg-white/75 hover:border-blue-500/60';

  const statusText = isCheckingDeep
    ? 'Глубокий анализ текста...'
    : isCheckingLocal
      ? 'Проверка орфографии...'
      : lastError
        ? lastError
        : mode === 'manual' && !hasDeepCheckedCurrent
          ? 'Нажмите для глубокой проверки (Alt+Shift+R)'
          : issueCount > 0
            ? `Найдено замечаний: ${issueCount}. Нажмите, чтобы открыть список и «Исправить всё»`
            : 'Ошибок нет. Нажмите, чтобы перепроверить';

  const handleEnter = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setHovered(true);
  };

  const handleLeave = () => {
    closeTimerRef.current = window.setTimeout(() => {
      setHovered(false);
    }, 240);
  };

  const openTooltipUpward = top >= 140 || top >= window.innerHeight - top;

  return (
    <div
      style={{ top: `${top}px`, right: `${right}px` }}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      className="pointer-events-auto fixed z-[2147483646] flex items-center gap-1.5 select-none"
    >
      {/* Floating hover / smart error action card anchored absolutely so the badge never shifts */}
      {hovered && !isDrawerOpen && (
        <div
          className={`pointer-events-auto absolute right-full pr-[8px] ${
            openTooltipUpward ? 'bottom-0' : 'top-0'
          }`}
        >
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            className={`msc-animate-in w-max max-w-[min(320px,calc(100vw-160px))] max-h-[calc(100vh-24px)] overflow-y-auto rounded-[14px] border px-[14px] py-[10px] text-[13.5px] font-medium leading-[1.4] shadow-msc-card backdrop-blur-md ${
              lastError
                ? 'border-amber-400/50 bg-slate-950/95 text-amber-100'
                : isSurfaceDark
                  ? 'border-white/15 bg-slate-900/90 text-slate-100'
                  : 'border-slate-200/90 bg-white/95 text-slate-700'
            }`}
          >
            <div>{statusText}</div>

            {lastError && (
              <div className="mt-[8px] flex flex-wrap items-center gap-[6px] border-t border-white/10 pt-[8px]">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onTriggerDeepCheck();
                  }}
                  className="inline-flex items-center gap-[5px] rounded-[8px] bg-amber-500 px-[10px] py-[5px] text-[12.5px] font-semibold text-white hover:bg-amber-600"
                >
                  <RotateCw className="h-[13px] w-[13px]" />
                  Повторить
                </button>

                {quickSwitchProvider && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onQuickSwitchProvider(quickSwitchProvider);
                    }}
                    className="inline-flex items-center gap-[5px] rounded-[8px] bg-blue-600 px-[10px] py-[5px] text-[12.5px] font-semibold text-white hover:bg-blue-700"
                  >
                    <ArrowRightLeft className="h-[13px] w-[13px]" />
                    На {PROVIDER_META[quickSwitchProvider].shortName}
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenOptions();
                  }}
                  className="inline-flex items-center gap-[5px] rounded-[8px] bg-white/10 px-[10px] py-[5px] text-[12.5px] font-semibold text-slate-200 hover:bg-white/20"
                >
                  <Settings className="h-[13px] w-[13px]" />
                  Настройки
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Secondary quick re-check trigger in manual mode when issues already exist */}
      {mode === 'manual' && !isBusy && (hasDeepCheckedCurrent || issueCount > 0) && (
        <button
          type="button"
          title="Запустить глубокую проверку (Alt+Shift+R)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onTriggerDeepCheck();
          }}
          className={`flex h-[36px] w-[36px] items-center justify-center rounded-full border shadow-msc-badge backdrop-blur-md transition-all hover:scale-105 ${glassClass}`}
        >
          <Sparkles className="h-[16px] w-[16px] text-blue-500 dark:text-blue-400" />
        </button>
      )}

      {/* Main MakeSenseCheck floating badge */}
      <button
        type="button"
        data-msc-badge="true"
        aria-label={statusText}
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleClick}
        className={`group flex h-[36px] items-center gap-[8px] rounded-full border pl-[6px] pr-[10px] text-[13px] font-semibold shadow-msc-badge backdrop-blur-md transition-all duration-150 hover:scale-[1.03] ${glassClass} ${
          isDrawerOpen ? 'ring-2 ring-blue-500/70' : ''
        }`}
      >
        <BrandLogo size={24} className="shrink-0 drop-shadow-sm" />

        {isBusy ? (
          <span className="flex items-center gap-[6px] text-blue-500 dark:text-blue-400">
            <Loader2 className="h-[16px] w-[16px] animate-spin" />
            <span className="text-[13px] font-semibold">Анализ</span>
          </span>
        ) : lastError ? (
          <span className="flex items-center gap-[6px]">
            <span className="inline-flex h-[24px] items-center gap-[4px] rounded-full bg-amber-500 px-[8px] text-[12px] font-bold text-white shadow-[0_0_10px_rgba(245,158,11,0.55)]">
              <AlertTriangle className="h-[14px] w-[14px] stroke-[2.5]" />
              <span>Ошибка</span>
            </span>
            {issueCount > 0 && (
              <span
                className={`inline-flex h-[24px] min-w-[24px] items-center justify-center rounded-full px-[6px] text-[13px] font-bold leading-none ${severityBadgeClass}`}
              >
                {issueCount}
              </span>
            )}
          </span>
        ) : mode === 'manual' && !hasDeepCheckedCurrent && issueCount === 0 ? (
          <span className="inline-flex h-[24px] items-center gap-[4px] rounded-full bg-blue-600/90 px-[10px] text-[12.5px] font-bold text-white shadow-sm">
            <Sparkles className="h-[14px] w-[14px]" />
            Проверить
          </span>
        ) : issueCount > 0 ? (
          <span
            className={`inline-flex h-[24px] min-w-[24px] items-center justify-center rounded-full px-[7px] text-[13px] font-bold leading-none ${severityBadgeClass}`}
          >
            {issueCount}
          </span>
        ) : (
          <span className="inline-flex h-[24px] w-[24px] items-center justify-center rounded-full bg-emerald-500 text-white shadow-[0_0_10px_rgba(16,185,129,0.5)]">
            <Check className="h-[14px] w-[14px] stroke-[3]" />
          </span>
        )}
      </button>
    </div>
  );
};
