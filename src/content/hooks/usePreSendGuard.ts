import { useCallback, useRef } from 'react';
import type { MscSettings, TextIssue } from '../../types';
import { detectHarshToneOffline } from '../../core/editorialRules';
import { isDomainInList } from '../../core/storage';
import { type EditableElement, getFieldText } from '../dom/fieldAdapter';

export interface PreSendGuardVerdict {
  blocked: boolean;
  reason?: string;
}

/**
 * Opt-in Pre-Send Guard: intercepts the first send keypress (Enter in chat/input composers
 * or Ctrl/Cmd+Enter in any field) when critical spelling errors or harsh tone are present.
 * Pressing send again within 3.5 seconds bypasses the guard and sends as-is.
 */
export function usePreSendGuard() {
  const bypassUntilRef = useRef(0);

  const evaluateSendKey = useCallback(
    (
      e: KeyboardEvent,
      el: EditableElement | null,
      issues: TextIssue[],
      settings: MscSettings,
      hostname: string
    ): PreSendGuardVerdict => {
      if (!settings.enablePreSendGuard || !el || !el.isConnected) {
        return { blocked: false };
      }
      if (e.key !== 'Enter' || e.isComposing || e.altKey || e.shiftKey) {
        return { blocked: false };
      }

      const isCtrlEnter = e.ctrlKey || e.metaKey;
      const isTextarea = el instanceof HTMLTextAreaElement;
      // In multiline <textarea>, bare Enter inserts a newline; only guard Ctrl/Cmd+Enter there
      if (isTextarea && !isCtrlEnter) {
        return { blocked: false };
      }

      const allowedDomains = settings.preSendGuardDomains ?? [];
      if (allowedDomains.length > 0 && !isDomainInList(hostname, allowedDomains)) {
        return { blocked: false };
      }

      if (performance.now() <= bypassUntilRef.current) {
        bypassUntilRef.current = 0;
        return { blocked: false };
      }

      const spellingCount = issues.filter((i) => i.category === 'spelling').length;
      const text = getFieldText(el);
      const harsh = text.trim().length >= 8 ? detectHarshToneOffline(text) : { detected: false };

      if (spellingCount === 0 && !harsh.detected) {
        return { blocked: false };
      }

      bypassUntilRef.current = performance.now() + 3500;
      const reasons: string[] = [];
      if (spellingCount > 0) {
        reasons.push(
          spellingCount === 1 ? '1 опечатка' : `опечаток: ${spellingCount}`
        );
      }
      if (harsh.detected) {
        reasons.push('резкий тон');
      }
      return {
        blocked: true,
        reason: `Перед отправкой (${reasons.join(', ')}). Нажмите Enter ещё раз, чтобы отправить как есть.`,
      };
    },
    []
  );

  const resetPreSendBypass = useCallback(() => {
    bypassUntilRef.current = 0;
  }, []);

  return { evaluateSendKey, resetPreSendBypass };
}
