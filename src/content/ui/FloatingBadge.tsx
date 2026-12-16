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
  mode: CheckMode;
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
  mode,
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
  const badgeMood: MascotMood = isBusy
    ? 'thinking'
    : lastError
      ? 'error'
      : issueCount > 0
        ? 'alert'
        : hasDeepCheckedCurrent
          ? 'happy'
          : 'idle';

  // Smart badge placement:
  // - Compact or narrow fields (height < 96 or width < 320, e.g. chat composers & short form fields):
  //   dock OUTSIDE below the bottom-right edge so the badge NEVER covers typed text.
  // - Tall wide multiline editors: anchor inside bottom-right corner (never covering first line or labels).
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const badgeHeight = 28;
  const isCompactOrNarrow = fieldRect.height < 96 || fieldRect.width < 320;
  const fitsBelow = fieldRect.bottom + badgeHeight + 8 <= window.innerHeight;
  let rawTop: number;
  let right: number;
  if (isCompactOrNarrow && fitsBelow) {
    rawTop = fieldRect.bottom + 4;
    right = Math.max(8, viewportW - fieldRect.right);
  } else if (fieldRect.height < 48) {
    rawTop = fieldRect.top + (fieldRect.height - badgeHeight) / 2;
    right = Math.max(8, viewportW - fieldRect.right + 10);
  } else {
    rawTop = fieldRect.bottom - badgeHeight - 8;
    right = Math.max(8, viewportW - fieldRect.right + 10);
  }
  const top = Math.max(6, Math.min(window.innerHeight - badgeHeight - 6, rawTop));

  const estimatedBadgeWidth = lastError ? 112 : mode === 'manual' && !hasDeepCheckedCurrent && issueCount === 0 ? 112 : 56;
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
    if (lastError) {
      setErrorPinned((prev) => !prev);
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

  const surfaceClass = isSurfaceDark
    ? 'border-slate-700 bg-slate-900 text-slate-100 hover:border-brand-400'
    : 'border-slate-300 bg-white text-slate-900 hover:border-brand-600';

  const statusText = isCheckingDeep
    ? 'Глубокий анализ текста...'
    : isCheckingLocal
      ? 'Проверка орфографии...'
      : lastError
        ? lastError
        : mode === 'manual' && !hasDeepCheckedCurrent && issueCount === 0
          ? 'Нажмите для глубокой проверки (Ctrl+Shift+E)'
          : issueCount > 0
            ? `Замечаний: ${issueCount}. Нажмите, чтобы открыть список`
            : 'Ошибок нет. Нажмите, чтобы перепроверить';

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
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleClick}
        className={`group flex h-[28px] items-center gap-[6px] rounded-full border pl-[4px] pr-[6px] text-[12px] font-semibold shadow-msc-badge transition-colors duration-150 ${surfaceClass} ${
          isDrawerOpen ? 'ring-2 ring-brand-600 dark:ring-brand-400' : ''
        }`}
      >
        <BrandLogo size={20} variant="face" mood={badgeMood} className="shrink-0" />

        {isBusy ? (
          <span className="inline-flex h-[20px] w-[20px] items-center justify-center rounded-full text-brand-600 dark:text-brand-400">
            <Loader2 className="h-[13.5px] w-[13.5px] animate-spin" aria-hidden="true" />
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
        ) : mode === 'manual' && !hasDeepCheckedCurrent ? (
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
