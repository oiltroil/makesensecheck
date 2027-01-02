import React from 'react';
import { AlertTriangle, Check, Copy, Undo2, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  kind: 'info' | 'warning' | 'success';
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastProps {
  toast: ToastItem | null;
  onDismiss: () => void;
}

export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  if (!toast) return null;

  const isWarning = toast.kind === 'warning';
  const labelLower = (toast.actionLabel ?? '').toLowerCase();
  const actionIcon = labelLower.startsWith('копир') ? (
    <Copy className="h-[12.5px] w-[12.5px]" aria-hidden="true" />
  ) : labelLower.startsWith('отмен') ? (
    <Undo2 className="h-[12.5px] w-[12.5px]" aria-hidden="true" />
  ) : (
    <Check className="h-[12.5px] w-[12.5px]" aria-hidden="true" />
  );

  return (
    <div
      role="status"
      aria-live={isWarning ? 'assertive' : 'polite'}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className={`pointer-events-auto fixed bottom-[12px] right-[12px] z-[2147483647] flex max-w-[340px] items-center gap-[8px] rounded-[8px] border bg-paper-surface/95 px-[10px] py-[5px] text-[12.5px] leading-[1.35] text-slate-700 shadow-msc-badge dark:bg-paper-darkSurface/95 dark:text-slate-200 dark:shadow-msc-badge-dark ${
        isWarning
          ? 'border-msc-warnBorder dark:border-msc-warnDarkBorder'
          : 'border-line-card dark:border-line-darkCard'
      }`}
    >
      {isWarning ? (
        <AlertTriangle
          className="h-[14px] w-[14px] shrink-0 text-msc-warnText dark:text-msc-warnDarkText"
          aria-hidden="true"
        />
      ) : (
        <span
          aria-hidden="true"
          className={`h-[6px] w-[6px] shrink-0 rounded-full ${
            toast.kind === 'success'
              ? 'bg-msc-clean dark:bg-msc-cleanDark'
              : 'bg-msc-logic dark:bg-msc-logicDark'
          }`}
        />
      )}

      <span className={isWarning ? 'min-w-0 flex-1' : 'min-w-0 flex-1 truncate'}>
        {toast.message}
      </span>

      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={() => {
            onDismiss();
            toast.onAction?.();
          }}
          className="inline-flex min-h-7 shrink-0 items-center gap-[4px] rounded-[8px] px-[7px] py-[2px] text-[12px] font-semibold text-brand-700 transition-colors hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-paper-darkSoft"
        >
          {actionIcon}
          {toast.actionLabel}
        </button>
      )}

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Закрыть уведомление"
        className="inline-flex min-h-7 min-w-7 shrink-0 items-center justify-center rounded-[8px] text-slate-600 transition-colors hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
      >
        <X className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
      </button>
    </div>
  );
};
