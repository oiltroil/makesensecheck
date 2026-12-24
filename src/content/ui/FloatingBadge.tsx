import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  AlertTriangle,
  RefreshCw,
  Settings,
  ArrowRightLeft,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CheckMode, ProviderId, TextIssue } from '../../types';
import { PROVIDER_META } from '../../core/constants';
import { BrandLogo, type MascotMood } from '../../shared/BrandLogo';
import { computeBadgeAnchor } from './badgeAnchor';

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
    if (!errorPinned) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setErrorPinned(false);
        setHovered(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [errorPinned]);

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

  const estimatedBadgeWidth = lastError
    ? 112
    : isCheckingDeep && deepProgress && deepProgress.total > 1
      ? 86
      : canOfferDeepCheck
        ? 112
        : 56;

  const anchor = computeBadgeAnchor(fieldRect, estimatedBadgeWidth);
  const { top, right, left: badgeLeft, viewportW } = anchor;
  const openTooltipRight = badgeLeft < 260 && right > badgeLeft;
  const tooltipMaxWidth = openTooltipRight
    ? Math.max(180, Math.min(320, viewportW - (badgeLeft + estimatedBadgeWidth) - 20))
    : Math.max(180, Math.min(320, badgeLeft - 16));

  const severityBadgeClass = issues.some((i) => i.category === 'spelling')
    ? 'bg-msc-spelling text-white'
    : issues.some((i) => i.category === 'punctuation')
      ? 'bg-msc-punctuation text-white'
      : issues.some((i) => i.category === 'logic')
        ? 'bg-msc-logic text-white'
        : 'bg-msc-style text-white';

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
    ? 'border-line-darkUi bg-paper-darkSurface text-slate-100 hover:border-brand-400'
    : 'border-line-ui bg-paper-surface text-slate-900 hover:border-brand-600';

  const statusText = isCheckingDeep
    ? deepProgress && deepProgress.total > 1
      ? deepProgress.completed > 0
        ? `Проверка ИИ: готово ${deepProgress.completed} из ${deepProgress.total}`
        : `Проверка ИИ: часть 1 из ${deepProgress.total}`
      : 'Проверка ИИ…'
    : isCheckingLocal
      ? 'Проверка орфографии…'
      : lastError
        ? lastError
        : canOfferDeepCheck
          ? 'Нажмите для проверки ИИ (Ctrl+Shift+E)'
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
            role={lastError ? 'alert' : 'status'}
            style={{ maxWidth: `${tooltipMaxWidth}px` }}
            onMouseDown={(e) => {
              e.stopPropagation();
            }}
            className={`msc-animate-in w-max max-h-[calc(100vh-24px)] overflow-y-auto rounded-[12px] border px-[13px] py-[10px] text-[13px] font-medium leading-[1.4] shadow-msc-card ${
              lastError
                ? 'border-msc-warnDarkBorder bg-paper-darkCanvas text-msc-warnDarkText'
                : isSurfaceDark
                  ? 'border-line-darkCard bg-paper-darkSurface text-slate-100'
                  : 'border-line-card bg-paper-surface text-slate-900'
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
                  className="pointer-events-auto inline-flex items-center gap-[5px] rounded-[8px] bg-msc-punctuationDark px-[10px] py-[5px] text-[12px] font-semibold text-brand-ink hover:opacity-90"
                >
                  <RefreshCw className="h-[13px] w-[13px]" aria-hidden="true" />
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
                    className="pointer-events-auto inline-flex items-center gap-[5px] rounded-[8px] bg-white/10 px-[10px] py-[5px] text-[12px] font-semibold text-slate-200 hover:bg-white/20"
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
                    className="pointer-events-auto inline-flex items-center gap-[5px] rounded-[8px] bg-brand-400 px-[10px] py-[5px] text-[12px] font-semibold text-brand-ink hover:bg-brand-300"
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
                  className="pointer-events-auto inline-flex items-center gap-[5px] rounded-[8px] bg-white/10 px-[10px] py-[5px] text-[12px] font-semibold text-slate-200 hover:bg-white/20"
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
                  className="pointer-events-auto inline-flex items-center gap-[5px] rounded-[8px] bg-msc-punctuationDark px-[10px] py-[5px] text-[12px] font-semibold text-brand-ink hover:opacity-90"
                >
                  <RefreshCw className="h-[13px] w-[13px]" aria-hidden="true" />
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
                    className="pointer-events-auto inline-flex items-center gap-[5px] rounded-[8px] bg-brand-400 px-[10px] py-[5px] text-[12px] font-semibold text-brand-ink hover:bg-brand-300"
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
                  className="pointer-events-auto inline-flex items-center gap-[5px] rounded-[8px] bg-white/10 px-[10px] py-[5px] text-[12px] font-semibold text-slate-200 hover:bg-white/20"
                >
                  <Settings className="h-[13px] w-[13px]" aria-hidden="true" />
                  Настройки
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Single compact 28px floating pill (clean mascot without nested inner ring) */}
      <button
        type="button"
        data-msc-badge="true"
        aria-label={statusText}
        aria-busy={isBusy}
        aria-expanded={isDrawerOpen || issueCount > 0 ? isDrawerOpen : undefined}
        aria-haspopup={issueCount > 0 ? 'dialog' : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onFocus={handleEnter}
        onBlur={handleLeave}
        onClick={handleClick}
        className={`group flex h-[28px] items-center gap-[5px] rounded-full border pl-[4px] pr-[5px] text-[12px] font-semibold transition-[border-color,background-color,transform] duration-150 active:scale-[0.97] ${surfaceClass} ${
          isSurfaceDark ? 'shadow-msc-badge-dark' : 'shadow-msc-badge'
        } ${isDrawerOpen ? 'ring-2 ring-brand-600 dark:ring-brand-400' : ''}`}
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
            <span className="inline-flex h-[20px] items-center gap-[3px] rounded-full bg-msc-warnText px-[7px] text-[11px] font-bold text-white dark:bg-msc-punctuationDark dark:text-brand-ink">
              <AlertTriangle className="h-[11.5px] w-[11.5px] stroke-[2.5]" aria-hidden="true" />
              <span>Ошибка</span>
            </span>
            {issueCount > 0 && (
              <span
                className={`inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full px-[5px] text-[11.5px] font-bold leading-none tabular-nums ${severityBadgeClass}`}
              >
                {issueCount}
              </span>
            )}
          </span>
        ) : issueCount > 0 ? (
          <span
            className={`inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full px-[6px] text-[11.5px] font-bold leading-none tabular-nums ${severityBadgeClass}`}
          >
            {issueCount}
          </span>
        ) : canOfferDeepCheck ? (
          <span className="inline-flex h-[20px] items-center rounded-full bg-brand-600 px-[8px] text-[11.5px] font-semibold text-brand-onLight dark:bg-brand-400 dark:text-brand-ink">
            Проверить
          </span>
        ) : (
          <span className="inline-flex h-[20px] w-[20px] items-center justify-center rounded-full bg-msc-clean text-white dark:bg-msc-cleanDark dark:text-brand-ink">
            <Check className="h-[12px] w-[12px] stroke-[3]" aria-hidden="true" />
          </span>
        )}
      </button>
    </div>
  );
};
