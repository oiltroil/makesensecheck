import { useCallback, useEffect, useRef, useState } from 'react';
import type { FallbackNotice } from '../../types';
import { PROVIDER_META } from '../../core/constants';
import type { ToastItem } from '../ui/Toast';

export function useToastNotifications() {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (
      kind: ToastItem['kind'],
      message: string,
      durationMs = 5000,
      action?: { label: string; onClick: () => void }
    ) => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      setToast({
        id: String(Date.now()),
        kind,
        message,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setToast(null);
      }, durationMs);
    },
    []
  );

  const showFallbackNotice = useCallback(
    (notice?: FallbackNotice) => {
      if (!notice) return;
      const fromName = PROVIDER_META[notice.fromProvider].shortName;
      const toName = PROVIDER_META[notice.toProvider].shortName;
      showToast(
        'info',
        `${fromName} недоступен (${notice.reason}). Проверка автоматически выполнена через ${toName}.`,
        6500
      );
    },
    [showToast]
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  return { toast, setToast, dismissToast, showToast, showFallbackNotice };
}
