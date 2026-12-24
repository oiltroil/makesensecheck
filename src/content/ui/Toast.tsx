import React from 'react';
import { X, Undo2, Copy, Check } from 'lucide-react';
import { BrandLogo, type MascotMood } from '../../shared/BrandLogo';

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

  const mascotMood: MascotMood =
    toast.kind === 'warning' ? 'alert' : toast.kind === 'success' ? 'happy' : 'idle';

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
      className="msc-animate-in msc-paper pointer-events-auto fixed bottom-[16px] right-[16px] z-[2147483647] flex max-w-[380px] items-start gap-[10px] rounded-[12px] border border-line-card px-[13px] py-[11px] text-[13px] leading-[1.4] text-slate-700 dark:border-line-darkCard dark:text-slate-200"
    >
      <BrandLogo size={22} mood={mascotMood} framed className="mt-[1px]" />
      <div className="min-w-0 flex-1">
        <div className="mb-[2px] font-semibold tracking-[-0.01em] text-slate-900 dark:text-slate-100">
          MakeSenseCheck
        </div>
        <div>{toast.message}</div>
        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            onClick={() => {
              onDismiss();
              toast.onAction?.();
            }}
            className="mt-[8px] inline-flex items-center gap-[5px] rounded-[8px] bg-brand-600 px-[10px] py-[4px] text-[12px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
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
        className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
      >
        <X className="h-[15px] w-[15px]" aria-hidden="true" />
      </button>
    </div>
  );
};
