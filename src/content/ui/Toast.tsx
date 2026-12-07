import React from 'react';
import { Info, AlertTriangle, CheckCircle2, X, Undo2 } from 'lucide-react';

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
      <AlertTriangle className="mt-[2px] h-[16px] w-[16px] shrink-0 text-amber-500" />
    ) : toast.kind === 'success' ? (
      <CheckCircle2 className="mt-[2px] h-[16px] w-[16px] shrink-0 text-emerald-500" />
    ) : (
      <Info className="mt-[2px] h-[16px] w-[16px] shrink-0 text-blue-500" />
    );

  return (
    <div
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="msc-animate-in pointer-events-auto fixed bottom-[16px] right-[16px] z-[2147483647] flex max-w-[400px] items-start gap-[10px] rounded-[14px] border border-slate-200 bg-white/95 px-[14px] py-[12px] text-[13.5px] leading-[1.4] text-slate-700 shadow-msc-card backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200"
    >
      {icon}
      <div className="flex-1 min-w-0">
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
            className="mt-[8px] inline-flex items-center gap-[5px] rounded-[8px] bg-blue-600 px-[10px] py-[5px] text-[12.5px] font-semibold text-white transition-colors hover:bg-blue-700"
          >
            <Undo2 className="h-[13px] w-[13px]" />
            {toast.actionLabel}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Закрыть уведомление"
        className="rounded-[6px] p-[2px] text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
      >
        <X className="h-[15px] w-[15px]" />
      </button>
    </div>
  );
};
