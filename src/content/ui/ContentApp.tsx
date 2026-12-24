import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CheckResult,
  DetectedTone,
  MscSettings,
  ProviderId,
  TextIssue,
} from '../../types';
import { DEFAULT_SETTINGS, PROVIDER_META } from '../../core/constants';
import { mergeReviewedIssues } from '../../core/issueRanges';
import { canSendTextToProvider } from '../../core/urlSafety';
import {
  getDisabledDomains,
  getSettings,
  isDomainInList,
  resolveEffectiveTone,
  subscribeStorageChanges,
} from '../../core/storage';
import { useResolvedDarkMode } from '../../shared/theme';
import {
  attachSpellcheckSuppression,
  type EditableElement,
  getFieldId,
  getFieldSelection,
  getFieldText,
  resolveEditableTarget,
  restoreSpellcheckAttribute,
} from '../dom/fieldAdapter';
import {
  clearCssHighlights,
  getHighlightAnchorRect,
  supportsCssHighlightsForField,
} from '../dom/cssHighlights';
import { computeSelectionRect, disposeMirror } from '../dom/geometry';
import {
  CONTEXT_INVALIDATED_MSG,
  isContextInvalidatedError,
  sendRuntimeMessage,
} from '../hooks/runtimeClient';
import { useDocumentBindings } from '../hooks/useDocumentBindings';
import { useFieldAiActions } from '../hooks/useFieldAiActions';
import { useFieldEditing } from '../hooks/useFieldEditing';
import { useOverlayGeometry } from '../hooks/useOverlayGeometry';
import { usePreSendGuard } from '../hooks/usePreSendGuard';
import { useSurfaceDark } from '../hooks/useSurfaceDark';
import { useToastNotifications } from '../hooks/useToastNotifications';
import { useUndoStack } from '../hooks/useUndoStack';
import { ContextCheckModal } from './ContextCheckModal';
import { FloatingBadge } from './FloatingBadge';
import { IssuePopover } from './IssuePopover';
import { IssuesDrawer } from './IssuesDrawer';
import {
  type ActiveSelectionState,
  SelectionToolbar,
} from './SelectionToolbar';
import { Toast } from './Toast';
import { UnderlineOverlay } from './UnderlineOverlay';

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export interface ContentAppProps {
  initialContextText?: string;
  commandTarget: EventTarget;
}

export const ContentApp: React.FC<ContentAppProps> = ({ initialContextText, commandTarget }) => {
  const [settings, setSettings] = useState<MscSettings>(DEFAULT_SETTINGS);
  const [disabledDomains, setDisabledDomains] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  const [activeField, setActiveField] = useState<EditableElement | null>(null);
  const [issues, setIssues] = useState<TextIssue[]>([]);
  const [detectedTone, setDetectedTone] = useState<DetectedTone | undefined>(undefined);
  const {
    canUndo,
    syncCanUndoForField,
    pushRawSnapshot,
    restoreLatestSnapshot,
  } = useUndoStack();

  const [isCheckingLocal, setIsCheckingLocal] = useState(false);
  const [isCheckingDeep, setIsCheckingDeep] = useState(false);
  const [deepProgress, setDeepProgress] = useState<{ completed: number; total: number } | null>(null);
  const [hasDeepCheckedCurrent, setHasDeepCheckedCurrent] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastErrorCode, setLastErrorCode] = useState<string | null>(null);
  const [isContextInvalidated, setIsContextInvalidated] = useState(false);
  const [dismissedInvalidated, setDismissedInvalidated] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [contextCheckText, setContextCheckText] = useState<string | null>(
    initialContextText?.trim() || null
  );

  const [activePopover, setActivePopover] = useState<{
    issue: TextIssue;
    anchorRect: { left: number; top: number; width: number; height: number };
  } | null>(null);

  const [selectionState, setSelectionState] = useState<ActiveSelectionState | null>(null);
  const { toast, setToast, showToast, showFallbackNotice } = useToastNotifications();

  const activeFieldRef = useRef<EditableElement | null>(null);
  const settingsRef = useRef<MscSettings>(settings);
  const issuesRef = useRef<TextIssue[]>(issues);
  const activePopoverRef = useRef(activePopover);
  const checkedTextRef = useRef<string | null>(null);
  const observedTextRef = useRef('');
  const composingRef = useRef(false);
  const editingRef = useRef(false);
  const inFlightDeepRef = useRef(false);

  const localTimerRef = useRef<number | null>(null);
  const deepTimerRef = useRef<number | null>(null);
  const hoverOpenTimerRef = useRef<number | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const isPointerInPopoverRef = useRef(false);
  const requestSeqRef = useRef(0);
  const latestDeepReqRef = useRef(0);
  const latestLocalReqRef = useRef(0);
  const activeDeepTargetRef = useRef<{
    reqId: number;
    field: EditableElement;
    fieldId: string;
    text: string;
    forceRefresh: boolean;
  } | null>(null);

  const onFieldDisconnectedRef = useRef<() => void>(() => {});
  const onScheduleChecksRef = useRef<(el: EditableElement) => void>(() => {});

  const isDark = useResolvedDarkMode(settings.theme);
  const { evaluateSendKey, resetPreSendBypass } = usePreSendGuard();

  const effectiveTone = useMemo(
    () => resolveEffectiveTone(settings, window.location.hostname),
    [settings]
  );

  const isFieldSurfaceDark = useSurfaceDark(
    activeField,
    settings.overlayTheme,
    settings.theme,
    isDark
  );

  const handleOccluded = useCallback(() => {
    setActivePopover(null);
    setIsDrawerOpen(false);
  }, []);

  const {
    fieldRect,
    issueRects,
    issueRectsRef,
    cancelGeometryRaf,
    resetGeometry,
    setFieldAnchorRect,
    scheduleGeometryRefresh,
  } = useOverlayGeometry({
    activeField,
    activeFieldRef,
    issues,
    issuesRef,
    observedTextRef,
    editingRef,
    isFieldSurfaceDark,
    onFieldDisconnectedRef,
    onScheduleChecksRef,
    onOccluded: handleOccluded,
  });

  const quickSwitchProvider = useMemo<ProviderId | null>(() => {
    if (
      settings.fallbackProvider !== 'none' &&
      settings.fallbackProvider !== settings.primaryProvider
    ) {
      return settings.fallbackProvider;
    }
    const candidates: ProviderId[] = ['ollama', 'pollinations', 'gemini', 'custom'];
    for (const id of candidates) {
      if (id === settings.primaryProvider) continue;
      if (id === 'ollama') return id;
      if (settings.providers[id].apiKey.trim()) return id;
    }
    return null;
  }, [settings]);

  const isSiteDisabled = useMemo(() => {
    if (!settings.enabled) return true;
    return isDomainInList(window.location.hostname, disabledDomains);
  }, [settings.enabled, disabledDomains]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    issuesRef.current = issues;
    // A check may finish while a card is open. Never leave the old choice
    // bound to Alt+Enter once its originating suggestion has gone away.
    setActivePopover((current) => {
      if (!current) return null;
      const { issue } = current;
      const fresh = issues.find(
        (i) =>
          i.id === issue.id &&
          i.startOffset === issue.startOffset &&
          i.originalFragment === issue.originalFragment
      );
      return !fresh ? null : fresh === issue ? current : { ...current, issue: fresh };
    });
  }, [issues]);

  useEffect(() => {
    activePopoverRef.current = activePopover;
  }, [activePopover]);

  const clearAllPendingTimers = useCallback(() => {
    if (localTimerRef.current !== null) {
      window.clearTimeout(localTimerRef.current);
      localTimerRef.current = null;
    }
    if (deepTimerRef.current !== null) {
      window.clearTimeout(deepTimerRef.current);
      deepTimerRef.current = null;
    }
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    cancelGeometryRaf();
  }, [cancelGeometryRaf]);

  // Load initial settings & subscribe to changes
  useEffect(() => {
    let mounted = true;
    Promise.all([getSettings(), getDisabledDomains()]).then(([s, d]) => {
      if (!mounted) return;
      setSettings(s);
      setDisabledDomains(d);
      setReady(true);
    });

    const unsub = subscribeStorageChanges({
      onSettingsChange: (next) => setSettings(next),
      onDisabledDomainsChange: (next) => setDisabledDomains(next),
    });

    return () => {
      mounted = false;
      unsub();
      clearAllPendingTimers();
      if (activeFieldRef.current) {
        restoreSpellcheckAttribute(activeFieldRef.current);
      }
      clearCssHighlights();
      disposeMirror();
    };
  }, [clearAllPendingTimers]);

  const detachActiveField = useCallback(() => {
    clearAllPendingTimers();
    clearCssHighlights();
    if (activeFieldRef.current) {
      restoreSpellcheckAttribute(activeFieldRef.current);
      sendRuntimeMessage({
        type: 'msc:cancel-check',
        fieldId: getFieldId(activeFieldRef.current),
      }).catch(() => {});
    }
    latestLocalReqRef.current = ++requestSeqRef.current;
    latestDeepReqRef.current = ++requestSeqRef.current;
    activeFieldRef.current = null;
    checkedTextRef.current = null;
    observedTextRef.current = '';
    inFlightDeepRef.current = false;
    composingRef.current = false;
    setToast(null);
    setActiveField(null);
    resetGeometry();
    setIssues([]);
    setDetectedTone(undefined);
    syncCanUndoForField(null);
    setActivePopover(null);
    setIsDrawerOpen(false);
    setSelectionState(null);
    setIsCheckingLocal(false);
    setIsCheckingDeep(false);
    setDeepProgress(null);
    activeDeepTargetRef.current = null;
    setLastError(null);
    setLastErrorCode(null);
    setHasDeepCheckedCurrent(false);
  }, [clearAllPendingTimers, resetGeometry, setToast, syncCanUndoForField]);

  onFieldDisconnectedRef.current = detachActiveField;

  const cancelChecks = useCallback(
    (el: EditableElement) => {
      if (localTimerRef.current !== null) window.clearTimeout(localTimerRef.current);
      if (deepTimerRef.current !== null) window.clearTimeout(deepTimerRef.current);
      if (hoverOpenTimerRef.current !== null) window.clearTimeout(hoverOpenTimerRef.current);
      localTimerRef.current = deepTimerRef.current = hoverOpenTimerRef.current = null;
      latestLocalReqRef.current = ++requestSeqRef.current;
      latestDeepReqRef.current = ++requestSeqRef.current;
      if (inFlightDeepRef.current) {
        inFlightDeepRef.current = false;
        sendRuntimeMessage({ type: 'msc:cancel-check', fieldId: getFieldId(el) }).catch(() => {});
      }
      resetPreSendBypass();
      setIsCheckingLocal(false);
      setIsCheckingDeep(false);
      setDeepProgress(null);
      activeDeepTargetRef.current = null;
      setHasDeepCheckedCurrent(false);
      setActivePopover(null);
      setSelectionState(null);
    },
    [resetPreSendBypass]
  );

  // Suppress only events from our own edit transaction; release once all patches commit.
  const markExtensionEdit = useCallback(
    (el: EditableElement) => {
      cancelChecks(el);
      editingRef.current = true;
      return () => {
        queueMicrotask(() => {
          editingRef.current = false;
        });
      };
    },
    [cancelChecks]
  );

  const runLocalCheckRef = useRef<(el: EditableElement, preserveLlm?: boolean) => Promise<void>>(
    async () => {}
  );

  const refreshAfterEdit = useCallback(
    (el: EditableElement, preserveLlm = true) => {
      if (activeFieldRef.current !== el) return;
      const text = getFieldText(el);
      observedTextRef.current = checkedTextRef.current = text;
      scheduleGeometryRefresh();
      localTimerRef.current = window.setTimeout(() => {
        localTimerRef.current = null;
        if (el.isConnected && el === activeFieldRef.current) {
          void runLocalCheckRef.current(el, preserveLlm && getFieldText(el) === text);
        }
      }, 150);
    },
    [scheduleGeometryRefresh]
  );

  const {
    clearAcceptedForField,
    clearFieldMemory,
    filterIgnored,
    handleUndo,
    handleApplyReplacement,
    handleFixAll,
    replaceSelection,
    handleQuickLayoutFix,
    handleIgnoreIssue,
    handleIgnoreWordRepeats,
    handleAddToDictionary,
  } = useFieldEditing({
    activeFieldRef,
    settingsRef,
    issuesRef,
    checkedTextRef,
    observedTextRef,
    composingRef,
    editingRef,
    markExtensionEdit,
    refreshAfterEdit,
    scheduleChecksForField: (el) => onScheduleChecksRef.current(el),
    pushRawSnapshot,
    restoreLatestSnapshot,
    setIssues,
    setActivePopover,
    setIsDrawerOpen,
    showToast,
  });

  // Level 1: Instant offline local spellcheck + layout + punctuation + Glavred + tautology
  const runLocalCheck = useCallback(
    async (el: EditableElement, preserveLlmIssues = false) => {
      if (
        !el.isConnected ||
        activeFieldRef.current !== el ||
        composingRef.current ||
        resolveEditableTarget(el) !== el
      ) {
        return;
      }
      const text = getFieldText(el);
      observedTextRef.current = text;
      const reqId = ++requestSeqRef.current;
      latestLocalReqRef.current = reqId;

      if (!text.trim()) {
        clearAcceptedForField(el);
        setIssues([]);
        setDetectedTone(undefined);
        setIsCheckingLocal(false);
        return;
      }

      setIsCheckingLocal(true);
      try {
        const res = await sendRuntimeMessage<CheckResult>({
          type: 'msc:local-check',
          requestId: String(reqId),
          text,
        });
        if (latestLocalReqRef.current !== reqId || activeFieldRef.current !== el) {
          return;
        }
        if (el.isConnected && resolveEditableTarget(el) === el && getFieldText(el) === text) {
          if (res.error) {
            setLastError(res.error);
            setLastErrorCode('LOCAL_FAILED');
            return;
          }
          checkedTextRef.current = text;
          const freshLocal = filterIgnored(el, res.issues ?? []);
          if (preserveLlmIssues || latestDeepReqRef.current > reqId) {
            setIssues((prev) => {
              const keptLlm = prev.filter(
                (i) =>
                  i.source === 'llm' &&
                  i.startOffset >= 0 &&
                  i.endOffset <= text.length &&
                  text.slice(i.startOffset, i.endOffset) === i.originalFragment
              );
              return mergeReviewedIssues(freshLocal, keptLlm);
            });
          } else {
            setIssues(freshLocal);
          }
        }
      } catch (err) {
        if (latestLocalReqRef.current !== reqId || activeFieldRef.current !== el) return;
        if (isContextInvalidatedError(err)) {
          setIsContextInvalidated(true);
          setLastError(CONTEXT_INVALIDATED_MSG);
        } else {
          setLastError('Не удалось проверить текст локально. Повторите проверку.');
          setLastErrorCode('LOCAL_FAILED');
        }
      } finally {
        if (latestLocalReqRef.current === reqId) {
          setIsCheckingLocal(false);
        }
      }
    },
    [clearAcceptedForField, filterIgnored]
  );

  runLocalCheckRef.current = runLocalCheck;

  // Level 2: Deep neural check (sentences cached via hybrid RAM + session storage in background)
  const runDeepCheck = useCallback(
    async (el: EditableElement, forceRefresh = false) => {
      if (
        !el.isConnected ||
        activeFieldRef.current !== el ||
        composingRef.current ||
        resolveEditableTarget(el) !== el
      ) {
        return;
      }
      const text = getFieldText(el);
      observedTextRef.current = text;
      if (settingsRef.current.offlineOnly || text.trim().length < 3) {
        // The badge, the keyboard command and the drawer share the same
        // offline action. Do not start a deep request just to obtain a refusal.
        if (localTimerRef.current !== null) window.clearTimeout(localTimerRef.current);
        localTimerRef.current = null;
        setLastError(null);
        setLastErrorCode(null);
        await runLocalCheck(el);
        return;
      }
      if (inFlightDeepRef.current) return;
      if (localTimerRef.current !== null) window.clearTimeout(localTimerRef.current);
      localTimerRef.current = null;
      if (deepTimerRef.current !== null) window.clearTimeout(deepTimerRef.current);
      deepTimerRef.current = null;
      latestLocalReqRef.current = ++requestSeqRef.current;
      setIsCheckingLocal(false);
      const reqId = ++requestSeqRef.current;
      const fieldId = getFieldId(el);
      latestDeepReqRef.current = reqId;
      inFlightDeepRef.current = true;
      activeDeepTargetRef.current = { reqId, field: el, fieldId, text, forceRefresh };
      setIsCheckingDeep(true);
      setDeepProgress(null);
      setLastError(null);
      setLastErrorCode(null);

      try {
        const toneForSite = resolveEffectiveTone(
          settingsRef.current,
          window.location.hostname
        );
        const res = await sendRuntimeMessage<CheckResult>({
          type: 'msc:deep-check',
          requestId: String(reqId),
          fieldId,
          text,
          tone: toneForSite,
          forceRefresh,
        });

        if (latestDeepReqRef.current !== reqId || activeFieldRef.current !== el) {
          return;
        }
        if (
          res.errorCode === 'ABORTED' ||
          !el.isConnected ||
          resolveEditableTarget(el) !== el ||
          getFieldText(el) !== text
        ) {
          return;
        }

        if (res.fallbackNotice) {
          showFallbackNotice(res.fallbackNotice);
        }

        if (res.error) {
          setLastError(res.error);
          setLastErrorCode(res.errorCode ?? null);
        } else {
          setLastError(null);
          setLastErrorCode(null);
        }

        checkedTextRef.current = text;
        setIssues(filterIgnored(el, res.issues ?? [], forceRefresh));
        setDetectedTone(res.detectedTone);
        setHasDeepCheckedCurrent(!res.error);
      } catch (err) {
        if (latestDeepReqRef.current === reqId) {
          if (isContextInvalidatedError(err)) {
            setIsContextInvalidated(true);
            setLastError(CONTEXT_INVALIDATED_MSG);
          } else {
            const msg =
              err instanceof Error
                ? err.message
                : 'Потеряна связь с сервисом MakeSenseCheck. Обновите страницу.';
            setLastError(msg);
          }
        }
      } finally {
        if (latestDeepReqRef.current === reqId) {
          inFlightDeepRef.current = false;
          activeDeepTargetRef.current = null;
          setIsCheckingDeep(false);
          setDeepProgress(null);
        }
      }
    },
    [filterIgnored, runLocalCheck, showFallbackNotice]
  );

  // Apply progressive chunk updates from Service Worker during multi-batch deep checks
  useEffect(() => {
    const onMessage = (rawMsg: unknown) => {
      if (!rawMsg || typeof rawMsg !== 'object') return;
      const msg = rawMsg as {
        type?: string;
        requestId?: string;
        fieldId?: string;
        completedBatches?: number;
        totalBatches?: number;
        issues?: TextIssue[];
        detectedTone?: DetectedTone;
      };
      if (msg.type !== 'msc:deep-check-progress') return;
      const target = activeDeepTargetRef.current;
      if (!target) return;
      if (msg.requestId !== String(target.reqId) || msg.fieldId !== target.fieldId) return;
      if (latestDeepReqRef.current !== target.reqId || activeFieldRef.current !== target.field) return;
      if (
        !target.field.isConnected ||
        resolveEditableTarget(target.field) !== target.field ||
        getFieldText(target.field) !== target.text
      ) {
        return;
      }

      if (typeof msg.completedBatches === 'number' && typeof msg.totalBatches === 'number') {
        setDeepProgress({ completed: msg.completedBatches, total: msg.totalBatches });
      }
      if (Array.isArray(msg.issues)) {
        checkedTextRef.current = target.text;
        setIssues(filterIgnored(target.field, msg.issues, target.forceRefresh));
      }
      if (msg.detectedTone) {
        setDetectedTone(msg.detectedTone);
      }
    };

    try {
      chrome.runtime?.onMessage?.addListener(onMessage);
    } catch {
      return;
    }
    return () => {
      try {
        chrome.runtime?.onMessage?.removeListener(onMessage);
      } catch {
        // Ignore invalidated context
      }
    };
  }, [filterIgnored]);

  const previousPrivacy = useRef(settings);
  useEffect(() => {
    const prev = previousPrivacy.current;
    previousPrivacy.current = settings;
    const restricted =
      (!prev.offlineOnly && settings.offlineOnly) ||
      (prev.cloudConsentGranted && !settings.cloudConsentGranted);
    const el = activeFieldRef.current;
    const periodChanged = prev.allowMissingFinalPeriod !== settings.allowMissingFinalPeriod;
    if ((!restricted && !periodChanged) || isSiteDisabled || !el) return;
    // Discard pending suggestions made under the previous privacy or punctuation policy.
    setActivePopover(null);
    // Rebuild offline suggestions without scheduling another external request.
    cancelChecks(el);
    checkedTextRef.current = null;
    issuesRef.current = [];
    setIssues([]);
    setDetectedTone(undefined);
    setLastError(null);
    setLastErrorCode(null);
    void runLocalCheck(el);
  }, [settings, isSiteDisabled, cancelChecks, runLocalCheck]);

  const scheduleChecksForField = useCallback(
    (el: EditableElement) => {
      if (el !== activeFieldRef.current || !el.isConnected) return;
      cancelChecks(el);
      const text = getFieldText(el);
      observedTextRef.current = text;
      checkedTextRef.current = null;
      if (issuesRef.current.length) {
        issuesRef.current = [];
        setIssues([]);
        clearCssHighlights();
      }
      setDetectedTone(undefined);
      setLastError(null);
      setLastErrorCode(null);
      if (!text.trim()) {
        clearFieldMemory(el);
        setIsDrawerOpen(false);
        return;
      }
      setIsCheckingLocal(true);
      if (composingRef.current) return;
      localTimerRef.current = window.setTimeout(() => {
        localTimerRef.current = null;
        runLocalCheck(el);
      }, 180);

      // Re-evaluate permissions and the exact text at dispatch, including on settings changes.
      const current = settingsRef.current;
      if (
        !current.offlineOnly &&
        current.mode === 'auto' &&
        canSendTextToProvider(current.primaryProvider, current)
      ) {
        deepTimerRef.current = window.setTimeout(() => {
          deepTimerRef.current = null;
          const s = settingsRef.current;
          if (
            !s.offlineOnly &&
            s.mode === 'auto' &&
            canSendTextToProvider(s.primaryProvider, s) &&
            countWords(text) >= Math.max(1, s.minWordsForDeepCheck ?? 3) &&
            el.isConnected &&
            el === activeFieldRef.current &&
            getFieldText(el) === text
          ) {
            runDeepCheck(el, false);
          }
        }, current.debounceMs || 1200);
      }
    },
    [cancelChecks, clearFieldMemory, runDeepCheck, runLocalCheck]
  );

  onScheduleChecksRef.current = scheduleChecksForField;

  const attachField = useCallback(
    (el: EditableElement) => {
      if (activeFieldRef.current === el) {
        scheduleGeometryRefresh();
        return;
      }

      // Cleanly cancel pending timers & in-flight checks from the previous field (prevents race conditions)
      clearAllPendingTimers();
      clearCssHighlights();
      checkedTextRef.current = null;
      observedTextRef.current = getFieldText(el);
      inFlightDeepRef.current = false;
      composingRef.current = false;
      resetPreSendBypass();
      setToast(null);
      if (activeFieldRef.current) {
        restoreSpellcheckAttribute(activeFieldRef.current);
        sendRuntimeMessage({
          type: 'msc:cancel-check',
          fieldId: getFieldId(activeFieldRef.current),
        }).catch(() => {});
      }
      latestLocalReqRef.current = ++requestSeqRef.current;
      latestDeepReqRef.current = ++requestSeqRef.current;

      activeFieldRef.current = el;
      if (settingsRef.current.suppressNativeSpellcheck !== false) {
        attachSpellcheckSuppression(el);
      }
      setActiveField(el);
      issuesRef.current = [];
      activePopoverRef.current = null;
      setIssues([]);
      setDetectedTone(undefined);
      syncCanUndoForField(el);
      setActivePopover(null);
      setIsDrawerOpen(false);
      setSelectionState(null);
      setIsCheckingLocal(false);
      setIsCheckingDeep(false);
      setDeepProgress(null);
      activeDeepTargetRef.current = null;
      setLastError(null);
      setLastErrorCode(null);
      setHasDeepCheckedCurrent(false);

      setFieldAnchorRect(el);

      const text = getFieldText(el);
      if (text.trim()) {
        scheduleChecksForField(el);
      }
    },
    [
      clearAllPendingTimers,
      resetPreSendBypass,
      scheduleChecksForField,
      scheduleGeometryRefresh,
      setFieldAnchorRect,
      setToast,
      syncCanUndoForField,
    ]
  );

  const openPopoverForIssue = useCallback(
    (issue: TextIssue) => {
      const el = activeFieldRef.current;
      const highlightRect =
        el && supportsCssHighlightsForField(el)
          ? getHighlightAnchorRect(el, issue.id)
          : null;
      const rect = highlightRect ?? issueRectsRef.current.find((r) => r.issueId === issue.id);
      if (rect) {
        setActivePopover({ issue, anchorRect: rect });
      } else if (el) {
        const fRect = el.getBoundingClientRect();
        setActivePopover({
          issue,
          anchorRect: {
            left: fRect.left + 16,
            top: fRect.top + 20,
            width: 80,
            height: 20,
          },
        });
      }
    },
    [issueRectsRef]
  );

  const handleNavigateIssue = useCallback(
    (delta: -1 | 1) => {
      const list = issuesRef.current;
      if (list.length === 0) return;
      const cur = activePopoverRef.current?.issue;
      const curIdx = cur ? list.findIndex((i) => i.id === cur.id) : -1;
      const nextIdx =
        curIdx === -1
          ? delta > 0
            ? 0
            : list.length - 1
          : (curIdx + delta + list.length) % list.length;
      if (hoverOpenTimerRef.current !== null) window.clearTimeout(hoverOpenTimerRef.current);
      if (hoverCloseTimerRef.current !== null) window.clearTimeout(hoverCloseTimerRef.current);
      hoverOpenTimerRef.current = hoverCloseTimerRef.current = null;
      setIsDrawerOpen(false);
      openPopoverForIssue(list[nextIdx]);
    },
    [openPopoverForIssue]
  );

  const inspectSelection = useCallback((el: EditableElement) => {
    if (!settingsRef.current.enableSelectionToolbar) {
      setSelectionState(null);
      return;
    }
    const sel = getFieldSelection(el);
    if (!sel) {
      setSelectionState(null);
      return;
    }

    const trimmed = sel.text.trim();
    if (!trimmed || !/[А-Яа-яЁё]/.test(trimmed)) {
      setSelectionState(null);
      return;
    }

    const isSingleWord = /^[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)?$/.test(trimmed) && trimmed.length >= 2;
    const words = trimmed.split(/\s+/).filter(Boolean);
    const isFragment =
      !isSingleWord && words.length >= 2 && trimmed.length >= 8 && trimmed.length <= 1500;

    if (!isSingleWord && !isFragment) {
      setSelectionState(null);
      return;
    }

    const rect = computeSelectionRect(el, sel.start, sel.end);
    if (!rect) {
      setSelectionState(null);
      return;
    }

    setActivePopover(null);
    setSelectionState({
      start: sel.start,
      end: sel.end,
      text: sel.text,
      rect,
      mode: isSingleWord ? 'word' : 'fragment',
    });
  }, []);

  useDocumentBindings({
    ready,
    isSiteDisabled,
    commandTarget,
    activeFieldRef,
    settingsRef,
    issuesRef,
    issueRectsRef,
    activePopoverRef,
    composingRef,
    editingRef,
    hoverOpenTimerRef,
    hoverCloseTimerRef,
    isPointerInPopoverRef,
    attachField,
    detachActiveField,
    scheduleChecksForField,
    scheduleGeometryRefresh,
    inspectSelection,
    runDeepCheck,
    handleApplyReplacement,
    handleNavigateIssue,
    handleQuickLayoutFix,
    evaluateSendKey,
    showToast,
    setActivePopover,
    setIsDrawerOpen,
    setSelectionState,
    setContextCheckText,
  });

  // Sync native browser spellcheck suppression toggle immediately on active field
  useEffect(() => {
    if (!activeField || !activeField.isConnected) return;
    if (settings.suppressNativeSpellcheck !== false) {
      attachSpellcheckSuppression(activeField);
    } else {
      restoreSpellcheckAttribute(activeField);
    }
  }, [activeField, settings.suppressNativeSpellcheck]);

  const {
    handleQuickSwitchProvider,
    handleGrantCloudConsent,
    handleOpenOptions,
    handleFetchSynonymsForIssue,
    handleSimplifyIssue,
    handleRequestSynonyms,
    handleRequestParaphrase,
    handleRunContextCheck,
  } = useFieldAiActions({
    activeFieldRef,
    settingsRef,
    requestSeqRef,
    selectionState,
    setSettings,
    setIssues,
    setActivePopover,
    setLastError,
    setLastErrorCode,
    setIsContextInvalidated,
    runDeepCheck,
    showToast,
    showFallbackNotice,
  });

  const handleReplaceSelection = useCallback(
    (replacement: string) => {
      const el = activeFieldRef.current;
      if (el && selectionState) replaceSelection(el, selectionState, replacement);
      setSelectionState(null);
    },
    [selectionState, replaceSelection]
  );

  if (!ready) return null;

  const activeIssueIdx = activePopover
    ? Math.max(
        0,
        issues.findIndex((i) => i.id === activePopover.issue.id)
      )
    : 0;

  return (
    <div
      className={isFieldSurfaceDark ? 'msc-root dark' : 'msc-root'}
      onClickCapture={(event) => {
        // A page script can see the open shadow root, but cannot confirm edits or cloud consent.
        if (!event.isTrusted) event.stopPropagation();
      }}
    >
      <div role="status" aria-atomic="true" className="sr-only">
        {activePopover &&
          `${activeIssueIdx + 1} из ${issues.length}. ${activePopover.issue.originalFragment}. ${activePopover.issue.explanation} ${activePopover.issue.replacements[0] ?? ''}`}
      </div>
      {!isSiteDisabled && (
        <>
          <UnderlineOverlay
            rects={issueRects}
            activeIssueId={activePopover?.issue.id ?? null}
          />

          {activeField &&
            !(isContextInvalidated && dismissedInvalidated) &&
            (issues.length > 0 ||
              isCheckingLocal ||
              isCheckingDeep ||
              Boolean(lastError) ||
              getFieldText(activeField).trim().length > 0) && (
              <FloatingBadge
                fieldRect={fieldRect}
                issues={issues}
                isCheckingDeep={isCheckingDeep}
                isCheckingLocal={isCheckingLocal}
                deepProgress={deepProgress}
                mode={settings.mode}
                offlineOnly={Boolean(settings.offlineOnly)}
                hasDeepCheckedCurrent={hasDeepCheckedCurrent}
                lastError={lastError}
                needsCloudConsent={lastErrorCode === 'CONSENT_REQUIRED'}
                primaryProviderName={PROVIDER_META[settings.primaryProvider].shortName}
                isContextInvalidated={isContextInvalidated}
                isSurfaceDark={isFieldSurfaceDark}
                isDrawerOpen={isDrawerOpen}
                quickSwitchProvider={
                  settings.offlineOnly || lastErrorCode === 'LOCAL_FAILED'
                    ? null
                    : quickSwitchProvider
                }
                onTriggerDeepCheck={() => {
                  if (lastErrorCode === 'LOCAL_FAILED') scheduleChecksForField(activeField);
                  else void runDeepCheck(activeField, true);
                }}
                onToggleDrawer={() => {
                  setActivePopover(null);
                  setIsDrawerOpen((prev) => !prev);
                }}
                onGrantCloudConsent={() => handleGrantCloudConsent(true)}
                onQuickSwitchProvider={handleQuickSwitchProvider}
                onOpenOptions={handleOpenOptions}
                onReloadPage={() => window.location.reload()}
                onDismissInvalidated={() => {
                  setDismissedInvalidated(true);
                  setActivePopover(null);
                  setIsDrawerOpen(false);
                }}
              />
            )}

          {isDrawerOpen && activeField && fieldRect && (
            <IssuesDrawer
              fieldRect={fieldRect}
              issues={issues}
              effectiveTone={effectiveTone}
              detectedTone={detectedTone}
              canUndo={canUndo}
              offlineOnly={Boolean(settings.offlineOnly)}
              isCheckingLocal={isCheckingLocal}
              error={lastError}
              needsCloudConsent={lastErrorCode === 'CONSENT_REQUIRED'}
              primaryProviderName={PROVIDER_META[settings.primaryProvider].shortName}
              quickSwitchProvider={
                settings.offlineOnly || lastErrorCode === 'LOCAL_FAILED'
                  ? null
                  : quickSwitchProvider
              }
              isCheckingDeep={isCheckingDeep}
              onApplyOne={handleApplyReplacement}
              onFixAll={handleFixAll}
              onUndo={handleUndo}
              onIgnore={handleIgnoreIssue}
              onAddToDictionary={handleAddToDictionary}
              onFocusIssue={(iss) => {
                setIsDrawerOpen(false);
                openPopoverForIssue(iss);
              }}
              onRecheck={() => runDeepCheck(activeField, true)}
              onGrantCloudConsent={() => handleGrantCloudConsent(true)}
              onQuickSwitchProvider={handleQuickSwitchProvider}
              onOpenOptions={handleOpenOptions}
              onClose={() => setIsDrawerOpen(false)}
            />
          )}

          {activePopover && (
            <IssuePopover
              key={activePopover.issue.id}
              issue={activePopover.issue}
              issueIndex={activeIssueIdx}
              totalIssues={issues.length}
              anchorRect={activePopover.anchorRect}
              onApplyReplacement={handleApplyReplacement}
              onIgnore={handleIgnoreIssue}
              onIgnoreWordRepeats={handleIgnoreWordRepeats}
              onAddToDictionary={handleAddToDictionary}
              onFetchSynonymsForIssue={handleFetchSynonymsForIssue}
              onSimplifyIssue={handleSimplifyIssue}
              onNavigate={handleNavigateIssue}
              onClose={() => setActivePopover(null)}
              onMouseEnter={() => {
                isPointerInPopoverRef.current = true;
                if (hoverCloseTimerRef.current !== null) {
                  window.clearTimeout(hoverCloseTimerRef.current);
                  hoverCloseTimerRef.current = null;
                }
              }}
              onMouseLeave={() => {
                isPointerInPopoverRef.current = false;
                hoverCloseTimerRef.current = window.setTimeout(() => {
                  hoverCloseTimerRef.current = null;
                  if (!isPointerInPopoverRef.current) {
                    setActivePopover(null);
                  }
                }, 220);
              }}
            />
          )}

          {selectionState && activeField && (
            <SelectionToolbar
              key={`${selectionState.start}:${selectionState.end}:${selectionState.text}`}
              selection={selectionState}
              onRequestSynonyms={handleRequestSynonyms}
              onRequestParaphrase={handleRequestParaphrase}
              onReplaceSelection={handleReplaceSelection}
              onClose={() => setSelectionState(null)}
            />
          )}
        </>
      )}

      {/* Right-click context check works even on read-only pages */}
      {contextCheckText && (
        <ContextCheckModal
          initialText={contextCheckText}
          tone={effectiveTone}
          onRunDeepCheck={handleRunContextCheck}
          onGrantCloudConsent={() => handleGrantCloudConsent(false)}
          onOpenOptions={handleOpenOptions}
          onClose={() => setContextCheckText(null)}
        />
      )}

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
};
