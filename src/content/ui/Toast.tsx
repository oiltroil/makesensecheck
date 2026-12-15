import React from 'react';
import { Info, AlertTriangle, CheckCircle2, X, Undo2, Copy, Check } from 'lucide-react';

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

  const icon =
    toast.kind === 'warning' ? (
      <AlertTriangle className="mt-[2px] h-[16px] w-[16px] shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
    ) : toast.kind === 'success' ? (
      <CheckCircle2 className="mt-[2px] h-[16px] w-[16px] shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
    ) : (
      <Info className="mt-[2px] h-[16px] w-[16px] shrink-0 text-brand-600 dark:text-brand-400" aria-hidden="true" />
    );

  const labelLower = (toast.actionLabel ?? '').toLowerCase();
  const actionIcon = labelLower.startsWith('копир') ? (
    <Copy className="h-[13px] w-[13px]" aria-hidden="true" />
  ) : labelLower.startsWith('отмен') ? (
    <Undo2 className="h-[13px] w-[13px]" aria-hidden="true" />
  ) : (
    <Check className="h-[13px] w-[13px]" aria-hidden="true" />
  );

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="msc-animate-in pointer-events-auto fixed bottom-[16px] right-[16px] z-[2147483647] flex max-w-[380px] items-start gap-[10px] rounded-[10px] border border-slate-300 bg-white px-[13px] py-[11px] text-[13px] leading-[1.4] text-slate-700 shadow-msc-card dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
    >
      {icon}
      <div className="min-w-0 flex-1">
        <div className="mb-[2px] font-semibold text-slate-900 dark:text-white">
          MakeSenseCheck
        </div>
        <div>{toast.message}</div>
        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            onClick={() => {
              toast.onAction?.();
              onDismiss();
            }}
            className="mt-[8px] inline-flex items-center gap-[5px] rounded-[6px] bg-brand-600 px-[10px] py-[4px] text-[12px] font-semibold text-white transition-colors hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
          >
            {actionIcon}
            {toast.actionLabel}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Закрыть уведомление"
        className="rounded-[6px] p-[2px] text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
      >
        <X className="h-[15px] w-[15px]" aria-hidden="true" />
      </button>
    </div>
  );
};
