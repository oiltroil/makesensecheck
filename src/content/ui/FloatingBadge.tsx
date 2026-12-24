import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  AlertTriangle,
  RotateCw,
  Settings,
  ArrowRightLeft,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CheckMode, ProviderId, TextIssue } from '../../types';
import { PROVIDER_META } from '../../core/constants';
import { BrandLogo, type MascotMood } from '../../shared/BrandLogo';

interface FloatingBadgeProps {
  fieldRect: DOMRect | null;
  issues: TextIssue[];
  isCheckingDeep: boolean;
  isCheckingLocal: boolean;
  deepProgress?: { completed: number; total: number } | null;
  mode: CheckMode;
  offlineOnly: boolean;
  hasDeepCheckedCurrent: boolean;
  lastError: string | null;
  needsCloudConsent?: boolean;
  primaryProviderName?: string;
  isContextInvalidated?: boolean;
  isSurfaceDark: boolean;
  isDrawerOpen: boolean;
  quickSwitchProvider: ProviderId | null;
  onTriggerDeepCheck: () => void;
  onToggleDrawer: () => void;
  onGrantCloudConsent?: () => void;
  onQuickSwitchProvider: (provider: ProviderId) => void;
  onOpenOptions: () => void;
  onReloadPage?: () => void;
  onDismissInvalidated?: () => void;
}

export const FloatingBadge: React.FC<FloatingBadgeProps> = ({
  fieldRect,
  issues,
  isCheckingDeep,
  isCheckingLocal,
  deepProgress = null,
  mode,
  offlineOnly,
  hasDeepCheckedCurrent,
  lastError,
  needsCloudConsent = false,
  primaryProviderName = 'ИИ',
  isContextInvalidated = false,
  isSurfaceDark,
  isDrawerOpen,
  quickSwitchProvider,
  onTriggerDeepCheck,
  onToggleDrawer,
  onGrantCloudConsent,
  onQuickSwitchProvider,
  onOpenOptions,
  onReloadPage,
  onDismissInvalidated,
}) => {
  const [hovered, setHovered] = useState(false);
  const [errorPinned, setErrorPinned] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!lastError) {
      setErrorPinned(false);
    }
  }, [lastError]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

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
  const canOfferDeepCheck = !offlineOnly && mode === 'manual' && !hasDeepCheckedCurrent && issueCount === 0;
  const badgeMood: MascotMood = isBusy
    ? 'thinking'
    : lastError
      ? 'error'
      : issueCount > 0
        ? 'alert'
        : hasDeepCheckedCurrent
          ? 'happy'
          : 'idle';

  // Anchor cleanly just ABOVE the top-right edge of the active field:
  // - Never covers typed text inside the field
  // - Never covers Send buttons at the bottom-right of chat composers (Pachca, HelpDeskEddy, Pyrus)
  // - Never flies away into an unrelated right sidebar (Pyrus "ФАЙЛЫ", HelpDeskEddy ticket panel)
  // - Nudges left if a small toolbar button sits at the exact top-right corner (e.g. HelpDeskEddy templates/emoji icons)
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const badgeHeight = 28;
  const estimatedBadgeWidth = lastError
    ? 112
    : isCheckingDeep && deepProgress && deepProgress.total > 1
      ? 86
      : canOfferDeepCheck
        ? 112
        : 56;

  const rawTop = fieldRect.top - badgeHeight - 6;
  const top = Math.max(8, Math.min(window.innerHeight - badgeHeight - 8, rawTop));
  let right = Math.max(12, Math.min(viewportW - estimatedBadgeWidth - 8, viewportW - fieldRect.right + 4));

  // Avoid colliding with small buttons sitting immediately above the field's top-right corner
  // (e.g., HelpDeskEddy's templates/emoji buttons), while staying right of any left-aligned label/tabs
  const minAllowedLeft = Math.min(fieldRect.left + Math.max(96, fieldRect.width * 0.45), fieldRect.right - estimatedBadgeWidth);
  for (let step = 0; step < 3; step++) {
    const curRightEdge = viewportW - right;
    const sampleX = Math.max(8, Math.min(viewportW - 8, curRightEdge - estimatedBadgeWidth / 2));
    const sampleY = Math.max(8, Math.min(window.innerHeight - 8, top + badgeHeight / 2));
    const hitEl = document.elementFromPoint(sampleX, sampleY);
    const blockingCtrl =
      hitEl && hitEl.id !== 'msc-shadow-host'
        ? hitEl.closest('button, a, [role="button"], [role="tab"], input, select')
        : null;
    if (!blockingCtrl) break;
    const ctrlRect = blockingCtrl.getBoundingClientRect();
    const nudgedLeft = ctrlRect.left - 8 - estimatedBadgeWidth;
    if (nudgedLeft < minAllowedLeft) break;
    right = Math.max(12, viewportW - (ctrlRect.left - 8));
  }

  const badgeLeft = viewportW - right - estimatedBadgeWidth;
  const openTooltipRight = badgeLeft < 260 && right > badgeLeft;
  const tooltipMaxWidth = openTooltipRight
    ? Math.max(180, Math.min(320, viewportW - (badgeLeft + estimatedBadgeWidth) - 20))
    : Math.max(180, Math.min(320, badgeLeft - 16));

  const severityBadgeClass = issues.some((i) => i.category === 'spelling')
    ? 'bg-[#DC2626] text-white'
    : issues.some((i) => i.category === 'punctuation')
      ? 'bg-[#C2410C] text-white'
      : issues.some((i) => i.category === 'logic')
        ? 'bg-[#1D4ED8] text-white'
        : 'bg-[#6D28D9] text-white';

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isDrawerOpen || issueCount > 0) {
      onToggleDrawer();
      return;
    }
    if (isBusy) return;
    if (lastError) {
      setErrorPinned((prev) => !prev);
      return;
    }
    onTriggerDeepCheck();
  };

  const surfaceClass = isSurfaceDark
    ? 'border-slate-700 bg-slate-900 text-slate-100 hover:border-brand-400'
    : 'border-slate-300 bg-white text-slate-900 hover:border-brand-600';

  const statusText = isCheckingDeep
    ? deepProgress && deepProgress.total > 1
      ? deepProgress.completed > 0
        ? `Глубокий анализ: готово ${deepProgress.completed} из ${deepProgress.total}`
        : `Глубокий анализ: часть 1 из ${deepProgress.total}`
      : 'Глубокий анализ текста...'
    : isCheckingLocal
      ? 'Проверка орфографии...'
      : lastError
        ? lastError
        : canOfferDeepCheck
          ? 'Нажмите для глубокой проверки (Ctrl+Shift+E)'
          : issueCount > 0
            ? `Замечаний: ${issueCount}. Нажмите, чтобы открыть список`
            : offlineOnly ? 'Офлайн-проверка завершена. Замечаний нет. Нажмите, чтобы перепроверить'
              : 'Замечаний нет. Нажмите, чтобы перепроверить';

  const handleEnter = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setHovered(true);
  };

  const handleLeave = () => {
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setHovered(false);
    }, 220);
  };

  const openTooltipUpward = top >= 140 || top >= window.innerHeight - top;

  return (
    <div
      style={{ top: `${top}px`, right: `${right}px` }}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      className="pointer-events-auto fixed z-[2147483646] flex items-center select-none"
    >
      {(hovered || (Boolean(lastError) && errorPinned)) && !isDrawerOpen && (
        <div
          className={`pointer-events-auto absolute ${
            openTooltipRight ? 'left-full pl-[8px]' : 'right-full pr-[8px]'
          } ${openTooltipUpward ? 'bottom-0' : 'top-0'}`}
        >
          <div
            style={{ maxWidth: `${tooltipMaxWidth}px` }}
            onMouseDown={(e) => {
              e.stopPropagation();
            }}
            className={`msc-animate-in w-max max-h-[calc(100vh-24px)] overflow-y-auto rounded-[10px] border px-[12px] py-[9px] text-[13px] font-medium leading-[1.4] shadow-msc-card ${
              lastError
                ? 'border-amber-500/70 bg-slate-950 text-amber-100'
                : isSurfaceDark
                  ? 'border-slate-700 bg-slate-900 text-slate-100'
                  : 'border-slate-300 bg-white text-slate-800'
            }`}
          >
            <div>{statusText}</div>

            {lastError && isContextInvalidated && (
              <div className="mt-[8px] flex flex-wrap items-center gap-[6px] border-t border-white/10 pt-[8px]">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (onReloadPage) {
                      onReloadPage();
                    } else {
                      window.location.reload();
                    }
                  }}
                  className="pointer-events-auto inline-flex cursor-pointer items-center gap-[5px] rounded-[6px] bg-[#F59E0B] px-[10px] py-[5px] text-[12px] font-semibold text-[#111816] hover:bg-[#D97706]"
                >
                  <RotateCw className="h-[13px] w-[13px]" aria-hidden="true" />
                  Обновить вкладку
                </button>

                {onDismissInvalidated && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setErrorPinned(false);
                      onDismissInvalidated();
                    }}
                    className="pointer-events-auto inline-flex cursor-pointer items-center gap-[5px] rounded-[6px] bg-white/10 px-[10px] py-[5px] text-[12px] font-semibold text-slate-200 hover:bg-white/20"
                  >
                    <X className="h-[13px] w-[13px]" aria-hidden="true" />
                    Скрыть
                  </button>
                )}
              </div>
            )}

            {lastError && !isContextInvalidated && needsCloudConsent && (
              <div className="mt-[8px] flex flex-wrap items-center gap-[6px] border-t border-white/10 pt-[8px]">
                {onGrantCloudConsent && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setErrorPinned(false);
                      onGrantCloudConsent();
                    }}
                    className="pointer-events-auto inline-flex cursor-pointer items-center gap-[5px] rounded-[6px] bg-brand-400 px-[10px] py-[5px] text-[12px] font-semibold text-[#081715] hover:bg-brand-300"
                  >
                    <ShieldCheck className="h-[13px] w-[13px]" aria-hidden="true" />
                    Разрешить отправку ({primaryProviderName})
                  </button>
                )}

                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setErrorPinned(false);
                    onOpenOptions();
                  }}
                  className="pointer-events-auto inline-flex cursor-pointer items-center gap-[5px] rounded-[6px] bg-white/10 px-[10px] py-[5px] text-[12px] font-semibold text-slate-200 hover:bg-white/20"
                >
                  <Settings className="h-[13px] w-[13px]" aria-hidden="true" />
                  Настройки
                </button>
              </div>
            )}

            {lastError && !isContextInvalidated && !needsCloudConsent && (
              <div className="mt-[8px] flex flex-wrap items-center gap-[6px] border-t border-white/10 pt-[8px]">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setErrorPinned(false);
                    onTriggerDeepCheck();
                  }}
                  className="pointer-events-auto inline-flex cursor-pointer items-center gap-[5px] rounded-[6px] bg-[#F59E0B] px-[10px] py-[5px] text-[12px] font-semibold text-[#111816] hover:bg-[#D97706]"
                >
                  <RotateCw className="h-[13px] w-[13px]" aria-hidden="true" />
                  Повторить
                </button>

                {quickSwitchProvider && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setErrorPinned(false);
                      onQuickSwitchProvider(quickSwitchProvider);
                    }}
                    className="pointer-events-auto inline-flex cursor-pointer items-center gap-[5px] rounded-[6px] bg-brand-400 px-[10px] py-[5px] text-[12px] font-semibold text-[#081715] hover:bg-brand-300"
                  >
                    <ArrowRightLeft className="h-[13px] w-[13px]" aria-hidden="true" />
                    На {PROVIDER_META[quickSwitchProvider].shortName}
                  </button>
                )}

                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setErrorPinned(false);
                    onOpenOptions();
                  }}
                  className="pointer-events-auto inline-flex cursor-pointer items-center gap-[5px] rounded-[6px] bg-white/10 px-[10px] py-[5px] text-[12px] font-semibold text-slate-200 hover:bg-white/20"
                >
                  <Settings className="h-[13px] w-[13px]" aria-hidden="true" />
                  Настройки
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Single compact 28px floating pill */}
      <button
        type="button"
        data-msc-badge="true"
        aria-label={statusText}
        aria-busy={isBusy}
        aria-expanded={isDrawerOpen || issueCount > 0 ? isDrawerOpen : undefined}
        aria-haspopup={issueCount > 0 ? 'dialog' : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleClick}
        className={`group flex h-[28px] items-center gap-[6px] rounded-full border pl-[4px] pr-[6px] text-[12px] font-semibold shadow-msc-badge transition-colors duration-150 ${surfaceClass} ${
          isDrawerOpen ? 'ring-2 ring-brand-600 dark:ring-brand-400' : ''
        }`}
      >
        <BrandLogo key={badgeMood} size={20} mood={badgeMood} className="msc-mood shrink-0" />

        {isBusy ? (
          <span className="inline-flex h-[20px] items-center justify-center gap-[4px] rounded-full px-[2px] text-brand-600 dark:text-brand-400">
            <Loader2 className="h-[13.5px] w-[13.5px] animate-spin" aria-hidden="true" />
            {isCheckingDeep && deepProgress && deepProgress.total > 1 && (
              <span
                data-msc-deep-progress={`${deepProgress.completed}/${deepProgress.total}`}
                className="text-[11px] font-bold tabular-nums text-slate-800 dark:text-slate-100"
              >
                {deepProgress.completed}/{deepProgress.total}
              </span>
            )}
          </span>
        ) : lastError ? (
          <span className="flex items-center gap-[4px]">
            <span className="inline-flex h-[20px] items-center gap-[3px] rounded-full bg-[#B45309] px-[7px] text-[11px] font-bold text-white dark:bg-[#F59E0B] dark:text-[#111816]">
              <AlertTriangle className="h-[11.5px] w-[11.5px] stroke-[2.5]" aria-hidden="true" />
              <span>Ошибка</span>
            </span>
            {issueCount > 0 && (
              <span
                className={`inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full px-[5px] text-[11.5px] font-bold leading-none ${severityBadgeClass}`}
              >
                {issueCount}
              </span>
            )}
          </span>
        ) : issueCount > 0 ? (
          <span
            className={`inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full px-[6px] text-[11.5px] font-bold leading-none ${severityBadgeClass}`}
          >
            {issueCount}
          </span>
        ) : canOfferDeepCheck ? (
          <span className="inline-flex h-[20px] items-center rounded-full bg-brand-600 px-[8px] text-[11.5px] font-semibold text-white dark:bg-brand-400 dark:text-[#081715]">
            Проверить
          </span>
        ) : (
          <span className="inline-flex h-[20px] w-[20px] items-center justify-center rounded-full bg-[#15803D] text-white">
            <Check className="h-[12px] w-[12px] stroke-[3]" aria-hidden="true" />
          </span>
        )}
      </button>
    </div>
  );
};
