import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CheckResult,
  DetectedTone,
  FallbackNotice,
  IssueCategory,
  MscSettings,
  ParaphraseResult,
  ParaphraseStyle,
  ProviderId,
  SynonymsResult,
  TextIssue,
} from '../../types';
import type { MscMessage } from '../../types/messages';
import { DEFAULT_SETTINGS, PROVIDER_META } from '../../core/constants';
import {
  collectCleanFixedSentences,
  type EditedRange,
  isNitpickOnAcceptedFragment,
  normalizeAcceptedFragment,
} from '../../core/acceptedFixes';
import {
  type AppliedEditMeta,
  computeFinalEditedRanges,
  shiftIssuesAfterEdits,
} from '../../core/issueApplier';
import { chooseEdits, isBatchFixable, mergeReviewedIssues } from '../../core/issueRanges';
import { getSentenceAtOffset, splitIntoSentences } from '../../core/sentenceSplitter';
import { convertTextLayout } from '../../core/layoutDetector';
import { stemRussianWord } from '../../core/tautologyDetector';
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
  isTextInputElement,
  resolveEditableTarget,
  restoreSpellcheckAttribute,
} from '../dom/fieldAdapter';
import {
  clearCssHighlights,
  findHighlightIssueAtPoint,
  getHighlightAnchorRect,
  supportsCssHighlightsForField,
  syncCssHighlights,
} from '../dom/cssHighlights';
import {
  computeBadgeAnchorRect,
  computeIssueRects,
  computeSelectionRect,
  disposeMirror,
  domRectEqual,
  getScrollableAncestors,
  type IssueRect,
  issueRectsEqual,
} from '../dom/geometry';
import {
  CONTEXT_INVALIDATED_MSG,
  isContextInvalidatedError,
  sendRuntimeMessage,
} from '../hooks/runtimeClient';
import { usePreSendGuard } from '../hooks/usePreSendGuard';
import { useSurfaceDark } from '../hooks/useSurfaceDark';
import { applyFieldEdits, replayEdits, type UndoOp, useUndoStack } from '../hooks/useUndoStack';
import { ContextCheckModal } from './ContextCheckModal';
import { FloatingBadge } from './FloatingBadge';
import { IssuePopover } from './IssuePopover';
import { IssuesDrawer } from './IssuesDrawer';
import {
  type ActiveSelectionState,
  SelectionToolbar,
} from './SelectionToolbar';
import { Toast, type ToastItem } from './Toast';
import { UnderlineOverlay } from './UnderlineOverlay';

function makeIgnoreKey(issue: TextIssue): string {
  return `${issue.category}:${issue.originalFragment.toLowerCase()}:${issue.startOffset}`;
}

function rememberFragment(set: Set<string>, key: string) {
  set.add(key);
  if (set.size > 256) set.delete(set.values().next().value!);
}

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
  const [fieldRect, setFieldRect] = useState<DOMRect | null>(null);
  const [issues, setIssues] = useState<TextIssue[]>([]);
  const [issueRects, setIssueRects] = useState<IssueRect[]>([]);
  const [detectedTone, setDetectedTone] = useState<DetectedTone | undefined>(undefined);
  const {
    canUndo,
    syncCanUndoForField,
    pushRawSnapshot,
    restoreLatestSnapshot,
  } = useUndoStack();

  const [isCheckingLocal, setIsCheckingLocal] = useState(false);
  const [isCheckingDeep, setIsCheckingDeep] = useState(false);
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
  const [toast, setToast] = useState<ToastItem | null>(null);

  const activeFieldRef = useRef<EditableElement | null>(null);
  const fieldRectRef = useRef<DOMRect | null>(null);
  const settingsRef = useRef<MscSettings>(settings);
  const issuesRef = useRef<TextIssue[]>(issues);
  const issueRectsRef = useRef<IssueRect[]>(issueRects);
  const activePopoverRef = useRef(activePopover);
  const ignoredByFieldRef = useRef<WeakMap<HTMLElement, Set<string>>>(new WeakMap());
  const ignoredRepeatStemsRef = useRef<WeakMap<HTMLElement, Set<string>>>(new WeakMap());
  const acceptedFragmentsByFieldRef = useRef<WeakMap<HTMLElement, Set<string>>>(new WeakMap());
  const checkedTextRef = useRef<string | null>(null);
  const observedTextRef = useRef('');
  const composingRef = useRef(false);
  const editingRef = useRef(false);
  const inFlightDeepRef = useRef(false);

  const localTimerRef = useRef<number | null>(null);
  const deepTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const hoverOpenTimerRef = useRef<number | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const lastMouseMoveTsRef = useRef(0);
  const isPointerInPopoverRef = useRef(false);
  const requestSeqRef = useRef(0);
  const latestDeepReqRef = useRef(0);
  const latestLocalReqRef = useRef(0);
  const rafRef = useRef<number | null>(null);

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
  const isFieldSurfaceDarkRef = useRef(isFieldSurfaceDark);
  useEffect(() => {
    isFieldSurfaceDarkRef.current = isFieldSurfaceDark;
    const el = activeFieldRef.current;
    if (el && el.isConnected && supportsCssHighlightsForField(el)) {
      syncCssHighlights(el, issuesRef.current, isFieldSurfaceDark);
    }
  }, [isFieldSurfaceDark]);

  const quickSwitchProvider = useMemo<ProviderId | null>(() => {
    if (
      settings.fallbackProvider !== 'none' &&
      settings.fallbackProvider !== settings.primaryProvider
    ) {
      return settings.fallbackProvider;
    }
    const candidates: ProviderId[] = ['ollama', 'pollinations', 'zai', 'gemini', 'groq', 'github', 'openrouter'];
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
    setActivePopover(current => {
      if (!current) return null;
      const { issue } = current;
      const fresh = issues.find(i => i.id === issue.id &&
        i.startOffset === issue.startOffset && i.originalFragment === issue.originalFragment);
      return !fresh ? null : fresh === issue ? current : { ...current, issue: fresh };
    });
  }, [issues]);

  useEffect(() => {
    issueRectsRef.current = issueRects;
  }, [issueRects]);

  useEffect(() => {
    fieldRectRef.current = fieldRect;
  }, [fieldRect]);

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
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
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
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (activeFieldRef.current) {
        restoreSpellcheckAttribute(activeFieldRef.current);
      }
      clearCssHighlights();
      disposeMirror();
    };
  }, [clearAllPendingTimers]);

  const filterIgnored = useCallback(
    (el: EditableElement, list: TextIssue[], skipAcceptedGuard = false): TextIssue[] => {
      const ignored = ignoredByFieldRef.current.get(el);
      const ignoredStems = ignoredRepeatStemsRef.current.get(el);
      const acceptedFragments = acceptedFragmentsByFieldRef.current.get(el);
      return list.filter((iss) => {
        if (ignored && ignored.has(makeIgnoreKey(iss))) return false;
        if (
          ignoredStems &&
          ignoredStems.size > 0 &&
          iss.category === 'style' &&
          ignoredStems.has(stemRussianWord(iss.originalFragment.trim()))
        ) {
          return false;
        }
        if (!skipAcceptedGuard && isNitpickOnAcceptedFragment(iss, acceptedFragments)) {
          return false;
        }
        return true;
      });
    },
    []
  );

  const recordAcceptedFixes = useCallback(
    (
      el: EditableElement,
      textAfterFix: string,
      editedRanges: EditedRange[],
      remainingIssues: TextIssue[],
      acceptedReplacements: string[]
    ) => {
      let acceptedSet = acceptedFragmentsByFieldRef.current.get(el);
      if (!acceptedSet) {
        acceptedSet = new Set<string>();
        acceptedFragmentsByFieldRef.current.set(el, acceptedSet);
      }
      for (const rep of acceptedReplacements) {
        const norm = normalizeAcceptedFragment(rep);
        if (norm.length >= 3) {
          rememberFragment(acceptedSet, norm);
        }
      }

      const cleanSentences = collectCleanFixedSentences(
        textAfterFix,
        editedRanges,
        remainingIssues
      );
      if (cleanSentences.length > 0) {
        const toneForSite = resolveEffectiveTone(
          settingsRef.current,
          window.location.hostname
        );
        sendRuntimeMessage({
          type: 'msc:mark-sentences-clean',
          sentences: cleanSentences,
          tone: toneForSite,
        }).catch(() => {});
      }
    },
    []
  );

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
    setFieldRect(null);
    setIssues([]);
    setIssueRects([]);
    setDetectedTone(undefined);
    syncCanUndoForField(null);
    setActivePopover(null);
    setIsDrawerOpen(false);
    setSelectionState(null);
    setIsCheckingLocal(false);
    setIsCheckingDeep(false);
    setLastError(null);
    setLastErrorCode(null);
    setHasDeepCheckedCurrent(false);
  }, [clearAllPendingTimers, syncCanUndoForField]);

  const isFieldOccludedByModal = useCallback((el: EditableElement, rect: DOMRect): boolean => {
    if (rect.width < 10 || rect.height < 10 || el.getClientRects().length === 0) return true;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw) return true;
    const visLeft = Math.max(0, rect.left);
    const visRight = Math.min(vw - 1, rect.right);
    const visTop = Math.max(0, rect.top);
    const visBottom = Math.min(vh - 1, rect.bottom);
    if (visRight <= visLeft || visBottom <= visTop) return true;

    const points: Array<[number, number]> = [
      [(visLeft + visRight) / 2, (visTop + visBottom) / 2],
      [visLeft + Math.min(18, (visRight - visLeft) / 3), visTop + Math.min(12, (visBottom - visTop) / 3)],
    ];
    let occludedCount = 0;
    for (const [x, y] of points) {
      const topEl = document.elementFromPoint(x, y);
      if (!topEl) continue;
      if (topEl.id === 'msc-shadow-host') continue;
      if (topEl !== el && !el.contains(topEl) && !topEl.contains(el)) {
        occludedCount++;
      }
    }
    return occludedCount === points.length;
  }, []);

  const recomputeGeometry = useCallback(() => {
    const el = activeFieldRef.current;
    if (!el || !el.isConnected) {
      if (activeFieldRef.current) {
        detachActiveField();
      }
      return;
    }

    const nextFieldRect = computeBadgeAnchorRect(el);
    if (isFieldOccludedByModal(el, nextFieldRect)) {
      if (fieldRectRef.current !== null) {
        fieldRectRef.current = null;
        setFieldRect(null);
      }
      clearCssHighlights();
      if (issueRectsRef.current.length > 0) {
        issueRectsRef.current = [];
        setIssueRects([]);
      }
      setActivePopover(null);
      setIsDrawerOpen(false);
      return;
    }
    if (!domRectEqual(fieldRectRef.current, nextFieldRect)) {
      fieldRectRef.current = nextFieldRect;
      setFieldRect(nextFieldRect);
    }

    if (supportsCssHighlightsForField(el)) {
      syncCssHighlights(el, issuesRef.current, isFieldSurfaceDarkRef.current);
      if (issueRectsRef.current.length > 0) {
        issueRectsRef.current = [];
        setIssueRects([]);
      }
      return;
    }

    clearCssHighlights();
    const nextIssueRects = computeIssueRects(el, issuesRef.current);
    if (!issueRectsEqual(issueRectsRef.current, nextIssueRects)) {
      issueRectsRef.current = nextIssueRects;
      setIssueRects(nextIssueRects);
    }
  }, [detachActiveField, isFieldOccludedByModal]);

  const scheduleGeometryRefresh = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      recomputeGeometry();
    });
  }, [recomputeGeometry]);

  useEffect(() => {
    recomputeGeometry();
  }, [issues, activeField, recomputeGeometry]);

  // Level 1: Instant offline local spellcheck + layout + punctuation + Glavred + tautology
  const runLocalCheck = useCallback(
    async (el: EditableElement, preserveLlmIssues = false) => {
      if (!el.isConnected || activeFieldRef.current !== el || composingRef.current ||
          resolveEditableTarget(el) !== el) return;
      const text = getFieldText(el);
      observedTextRef.current = text;
      const reqId = ++requestSeqRef.current;
      latestLocalReqRef.current = reqId;

      if (!text.trim()) {
        acceptedFragmentsByFieldRef.current.delete(el);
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
                i => i.source === 'llm' && i.startOffset >= 0 && i.endOffset <= text.length &&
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
    [filterIgnored]
  );

  // Level 2: Deep neural check (sentences cached via hybrid RAM + session storage in background)
  const runDeepCheck = useCallback(
    async (el: EditableElement, forceRefresh = false) => {
      if (!el.isConnected || activeFieldRef.current !== el || composingRef.current ||
          resolveEditableTarget(el) !== el) return;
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
      if (deepTimerRef.current !== null) window.clearTimeout(deepTimerRef.current);
      deepTimerRef.current = null;
      const reqId = ++requestSeqRef.current;
      latestDeepReqRef.current = reqId;
      inFlightDeepRef.current = true;
      setIsCheckingDeep(true);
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
          fieldId: getFieldId(el),
          text,
          tone: toneForSite,
          forceRefresh,
        });

        if (latestDeepReqRef.current !== reqId || activeFieldRef.current !== el) {
          return;
        }
        if (res.errorCode === 'ABORTED' || !el.isConnected ||
            resolveEditableTarget(el) !== el || getFieldText(el) !== text) return;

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
          setIsCheckingDeep(false);
        }
      }
    },
    [filterIgnored, runLocalCheck, showFallbackNotice]
  );

  const cancelChecks = useCallback((el: EditableElement) => {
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
    setHasDeepCheckedCurrent(false);
    setActivePopover(null);
    setSelectionState(null);
  }, [resetPreSendBypass]);

  const previousPrivacy = useRef(settings);
  useEffect(() => {
    const prev = previousPrivacy.current;
    previousPrivacy.current = settings;
    const restricted = (!prev.offlineOnly && settings.offlineOnly) ||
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
        acceptedFragmentsByFieldRef.current.delete(el);
        ignoredByFieldRef.current.delete(el);
        ignoredRepeatStemsRef.current.delete(el);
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
      if (!current.offlineOnly && current.mode === 'auto' && canSendTextToProvider(current.primaryProvider, current)) {
        deepTimerRef.current = window.setTimeout(() => {
          deepTimerRef.current = null;
          const s = settingsRef.current;
          if (!s.offlineOnly && s.mode === 'auto' && canSendTextToProvider(s.primaryProvider, s) &&
              countWords(text) >= Math.max(1, s.minWordsForDeepCheck ?? 3) &&
              el.isConnected && el === activeFieldRef.current && getFieldText(el) === text) {
            runDeepCheck(el, false);
          }
        }, current.debounceMs || 1200);
      }
    },
    [cancelChecks, runDeepCheck, runLocalCheck]
  );

  // Suppress only synchronous events from our own operation. The next keystroke must invalidate it.
  const markExtensionEdit = useCallback((el: EditableElement) => {
    cancelChecks(el);
    editingRef.current = true;
    queueMicrotask(() => { editingRef.current = false; });
  }, [cancelChecks]);

  const refreshAfterEdit = useCallback((el: EditableElement, preserveLlm = true) => {
    if (activeFieldRef.current !== el) return;
    const text = getFieldText(el);
    observedTextRef.current = checkedTextRef.current = text;
    scheduleGeometryRefresh();
    localTimerRef.current = window.setTimeout(() => {
      localTimerRef.current = null;
      if (el.isConnected && el === activeFieldRef.current) {
        runLocalCheck(el, preserveLlm && getFieldText(el) === text);
      }
    }, 150);
  }, [runLocalCheck, scheduleGeometryRefresh]);

  const handleUndo = useCallback(() => {
    const el = activeFieldRef.current;
    if (!el || !el.isConnected || editingRef.current || composingRef.current ||
        resolveEditableTarget(el) !== el) return;
    markExtensionEdit(el);
    acceptedFragmentsByFieldRef.current.delete(el);
    const restored = restoreLatestSnapshot(el);
    if (!restored) showToast('warning', 'Не удалось отменить правку. Проверьте текущий текст.');
    setIssues([]);
    refreshAfterEdit(el, false);
  }, [markExtensionEdit, restoreLatestSnapshot, refreshAfterEdit, showToast]);

  const openPopoverForIssue = useCallback((issue: TextIssue) => {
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
  }, []);

  const applyEdits = useCallback(
    (el: EditableElement, text: string, ops: UndoOp[]) => {
      if (!el.isConnected || activeFieldRef.current !== el || composingRef.current ||
          editingRef.current || resolveEditableTarget(el) !== el) return null;
      markExtensionEdit(el);
      const snapshot = applyFieldEdits(el, text, ops);
      if (activeFieldRef.current !== el || !el.isConnected) return null;
      if (!snapshot) {
        scheduleChecksForField(el);
        const copyText = ops.length === 1 ? ops[0].replacement : '';
        showToast('warning', 'Редактор отклонил правку. Проверьте текст.', 6000, copyText ? {
          label: 'Копировать',
          onClick: () => { void navigator.clipboard?.writeText(copyText).catch(() => {}); },
        } : undefined);
        return null;
      }
      pushRawSnapshot(el, snapshot);
      refreshAfterEdit(el);
      return snapshot.ops;
    },
    [markExtensionEdit, pushRawSnapshot, refreshAfterEdit, scheduleChecksForField, showToast]
  );

  const applyIssues = useCallback((candidates: TextIssue[], singleReplacement?: string) => {
    const el = activeFieldRef.current;
    if (!el || !candidates.length || !el.isConnected || editingRef.current) return false;
    const text = getFieldText(el);
    if (text !== checkedTextRef.current) {
      scheduleChecksForField(el);
      return false;
    }

    const chosen = chooseEdits(text, candidates, singleReplacement);
    if (!chosen.size) return false;
    const applied = applyEdits(el, text, [...chosen.keys()]);
    if (!applied) return false;
    const edits: AppliedEditMeta[] = applied.map(op => ({
      id: chosen.get(op)!.id,
      start: op.start,
      end: op.start + op.originalFragment.length,
      delta: op.replacement.length - op.originalFragment.length,
      replacement: op.replacement,
    }));
    const remaining = shiftIssuesAfterEdits(
      issuesRef.current.filter(i => !edits.some(e => e.start < i.endOffset && i.startOffset < e.end)),
      new Set(edits.map(e => e.id)), edits
    );
    issuesRef.current = remaining;
    setIssues(remaining);
    const expected = replayEdits(text, applied);
    // A framework may revert an edit on the next frame. Never retry after a native undo.
    window.requestAnimationFrame(() => {
      if (activeFieldRef.current !== el || !el.isConnected || getFieldText(el) !== expected) return;
      recordAcceptedFixes(el, expected, computeFinalEditedRanges(edits), remaining,
        edits.map(edit => edit.replacement));
    });
    const message = singleReplacement === undefined
      ? `Исправлено замечаний: ${applied.length}.`
      : singleReplacement ? `Заменено на «${singleReplacement}».` : 'Фрагмент удалён.';
    showToast('success', message, 5500, { label: 'Отменить', onClick: handleUndo });
    return true;
  }, [applyEdits, handleUndo, recordAcceptedFixes, scheduleChecksForField, showToast]);

  const handleApplyReplacement = useCallback((issue: TextIssue, replacement: string) => {
    if (!issuesRef.current.some(i => i.id === issue.id && i.startOffset === issue.startOffset &&
        i.originalFragment === issue.originalFragment)) return;
    applyIssues([issue], replacement);
  }, [applyIssues]);

  const handleFixAll = useCallback((category?: IssueCategory) => {
    const candidates = issuesRef.current.filter(i => (!category || i.category === category) && isBatchFixable(i));
    if (applyIssues(candidates) && !category && !issuesRef.current.length) setIsDrawerOpen(false);
  }, [applyIssues]);

  const replaceSelection = useCallback((
    el: EditableElement,
    selection: { start: number; end: number; text: string },
    replacement: string
  ) => {
    const { start, text: originalFragment } = selection;
    const text = getFieldText(el);
    if (text !== observedTextRef.current ||
        !applyEdits(el, text, [{ start, originalFragment, replacement }])) return false;
    setIssues([]);
    showToast('success', 'Фрагмент заменён.', 4500, { label: 'Отменить', onClick: handleUndo });
    return true;
  }, [applyEdits, handleUndo, showToast]);

  const handleQuickLayoutFix = useCallback((): boolean => {
    const el = activeFieldRef.current;
    if (!el || !el.isConnected) return false;
    const layoutIssues = issuesRef.current.filter(i =>
      i.id.startsWith('msc-local-layout-') && i.replacements.length > 0
    );
    if (layoutIssues.length) return applyIssues(layoutIssues);
    const sel = getFieldSelection(el);
    const converted = sel?.text.trim() && convertTextLayout(sel.text);
    return !!(sel && converted && replaceSelection(el, sel, converted));
  }, [applyIssues, replaceSelection]);

  const handleNavigateIssue = useCallback(
    (delta: -1 | 1) => {
      const list = issuesRef.current;
      if (list.length === 0) return;
      const cur = activePopoverRef.current?.issue;
      const curIdx = cur ? list.findIndex((i) => i.id === cur.id) : -1;
      const nextIdx = curIdx === -1
        ? (delta > 0 ? 0 : list.length - 1)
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

  // Global document listeners
  useEffect(() => {
    if (!ready || isSiteDisabled) {
      detachActiveField();
      return;
    }

    const attachField = (el: EditableElement) => {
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
      setIssueRects([]);
      setDetectedTone(undefined);
      syncCanUndoForField(el);
      setActivePopover(null);
      setIsDrawerOpen(false);
      setSelectionState(null);
      setIsCheckingLocal(false);
      setIsCheckingDeep(false);
      setLastError(null);
      setLastErrorCode(null);
      setHasDeepCheckedCurrent(false);

      const nextAnchor = computeBadgeAnchorRect(el);
      fieldRectRef.current = nextAnchor;
      setFieldRect(nextAnchor);

      const text = getFieldText(el);
      if (text.trim()) {
        scheduleChecksForField(el);
      }
    };

    const getDeepEventTarget = (e: Event): EventTarget | null => {
      if (typeof e.composedPath === 'function') {
        const path = e.composedPath();
        if (path.length > 0) return path[0];
      }
      return e.target;
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = resolveEditableTarget(getDeepEventTarget(e));
      if (target) {
        attachField(target);
      } else if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        detachActiveField();
      }
    };

    const onComposition = (e: CompositionEvent) => {
      const target = resolveEditableTarget(getDeepEventTarget(e));
      if (!target || target !== activeFieldRef.current) return;
      composingRef.current = e.type === 'compositionstart';
      scheduleChecksForField(target);
    };

    const onInput = (e: Event) => {
      const target = resolveEditableTarget(getDeepEventTarget(e));
      if (!target) return;
      if (activeFieldRef.current !== target) {
        attachField(target);
        return;
      }
      setSelectionState(null);
      if (editingRef.current) {
        scheduleGeometryRefresh();
        return;
      }
      scheduleChecksForField(target);
      scheduleGeometryRefresh();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.isTrusted || e.isComposing || composingRef.current) return;
      // Ctrl+Shift+Y (Cmd+Shift+Y on macOS): check selected text on any read-only page
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        (e.code === 'KeyY' || e.key.toLowerCase() === 'y' || e.key.toLowerCase() === 'н')
      ) {
        const selected = window.getSelection()?.toString().trim() ?? '';
        if (selected.length >= 2) {
          e.preventDefault();
          setContextCheckText(selected);
        }
        return;
      }

      if (e.key !== 'Escape' && (!activeFieldRef.current ||
          !activeFieldRef.current.contains(getDeepEventTarget(e) as Node))) return;

      // Alt+L (no Shift -> zero conflict with Windows Alt+Shift layout switch): fix keyboard layout
      if (
        e.altKey &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.code === 'KeyL' || e.key.toLowerCase() === 'l' || e.key.toLowerCase() === 'д')
      ) {
        if (e.repeat || handleQuickLayoutFix()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      // Ctrl+Shift+E (Cmd+Shift+E on macOS): trigger deep AI check
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        (e.code === 'KeyE' || e.key.toLowerCase() === 'e' || e.key.toLowerCase() === 'у')
      ) {
        const el = activeFieldRef.current;
        if (el) {
          e.preventDefault();
          if (!e.repeat) runDeepCheck(el, true);
        }
        return;
      }

      if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'Enter' && activePopoverRef.current) {
          e.preventDefault();
          e.stopPropagation();
          const iss = activePopoverRef.current?.issue;
          if (!e.repeat && iss && iss.replacements.length) handleApplyReplacement(iss, iss.replacements[0]);
          return;
        }
        if (e.key === 'ArrowRight' && issuesRef.current.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          handleNavigateIssue(1);
          return;
        }
        if (e.key === 'ArrowLeft' && issuesRef.current.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          handleNavigateIssue(-1);
          return;
        }
      }

      if (e.key === 'Escape') {
        setActivePopover(null);
        setIsDrawerOpen(false);
        setSelectionState(null);
        setContextCheckText(null);
        return;
      }

      // Opt-in Pre-Send Guard: warn once before sending with spelling typos or harsh tone
      const guard = evaluateSendKey(
        e,
        activeFieldRef.current,
        issuesRef.current,
        settingsRef.current,
        window.location.hostname
      );
      if (guard.blocked && guard.reason) {
        e.preventDefault();
        e.stopPropagation();
        showToast('warning', guard.reason, 4000, {
          label: 'Показать',
          onClick: () => setIsDrawerOpen(true),
        });
      }
    };

    const onPointerUpOrDblClick = (e: MouseEvent) => {
      const el = activeFieldRef.current;
      if (!el) return;
      if (e.target instanceof Element && e.target.id === 'msc-shadow-host') {
        return;
      }
      window.setTimeout(() => {
        if (activeFieldRef.current === el) {
          inspectSelection(el);
        }
      }, 30);
    };

    const findIssueAtPoint = (
      x: number,
      y: number
    ): { issue: TextIssue; rect: IssueRect } | null => {
      const el = activeFieldRef.current;
      if (el && supportsCssHighlightsForField(el)) {
        return findHighlightIssueAtPoint(el, x, y);
      }
      const rects = issueRectsRef.current;
      for (const r of rects) {
        if (
          x >= r.left - 2 &&
          x <= r.left + r.width + 2 &&
          y >= r.top - 2 &&
          y <= r.top + r.height + 5
        ) {
          const issue = issuesRef.current.find((i) => i.id === r.issueId);
          if (issue) return { issue, rect: r };
        }
      }
      return null;
    };

    // Throttled mousemove (max ~30fps) to avoid layout/hit-test overhead on heavy SPAs
    const onMouseMove = (e: MouseEvent) => {
      const el = activeFieldRef.current;
      if (!el) return;
      const usesCssHl = supportsCssHighlightsForField(el);
      if (!usesCssHl && issueRectsRef.current.length === 0) return;
      if (usesCssHl && issuesRef.current.length === 0) return;

      const now = performance.now();
      if (now - lastMouseMoveTsRef.current < 32) return;
      lastMouseMoveTsRef.current = now;

      const hit = findIssueAtPoint(e.clientX, e.clientY);
      if (hit) {
        if (hoverCloseTimerRef.current !== null) {
          window.clearTimeout(hoverCloseTimerRef.current);
          hoverCloseTimerRef.current = null;
        }
        if (hoverOpenTimerRef.current !== null) {
          window.clearTimeout(hoverOpenTimerRef.current);
        }
        hoverOpenTimerRef.current = window.setTimeout(() => {
          hoverOpenTimerRef.current = null;
          if (issuesRef.current.includes(hit.issue)) {
            setActivePopover({ issue: hit.issue, anchorRect: hit.rect });
          }
        }, 180);
      } else {
        if (hoverOpenTimerRef.current !== null) {
          window.clearTimeout(hoverOpenTimerRef.current);
          hoverOpenTimerRef.current = null;
        }
        if (
          activePopoverRef.current !== null &&
          !isPointerInPopoverRef.current &&
          hoverCloseTimerRef.current === null
        ) {
          hoverCloseTimerRef.current = window.setTimeout(() => {
            hoverCloseTimerRef.current = null;
            if (!isPointerInPopoverRef.current) {
              setActivePopover(null);
            }
          }, 260);
        }
      }
    };

    const onClick = (e: MouseEvent) => {
      if (
        (e.target instanceof Element && e.target.id === 'msc-shadow-host') ||
        (typeof e.composedPath === 'function' &&
          e.composedPath().some((n) => n instanceof Element && n.id === 'msc-shadow-host'))
      ) {
        return;
      }
      const hit = findIssueAtPoint(e.clientX, e.clientY);
      if (hit) {
        setActivePopover({ issue: hit.issue, anchorRect: hit.rect });
      } else {
        setActivePopover(null);
        setIsDrawerOpen(false);
        // Re-check modal/lightbox occlusion after clicks outside Shadow DOM (e.g., opening a photo preview)
        if (activeFieldRef.current) {
          scheduleGeometryRefresh();
          window.setTimeout(() => {
            if (activeFieldRef.current) {
              scheduleGeometryRefresh();
            }
          }, 140);
        }
      }
    };

    const onScrollOrResize = () => {
      if (!activeFieldRef.current) return;
      scheduleGeometryRefresh();
    };

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('compositionstart', onComposition, true);
    document.addEventListener('compositionend', onComposition, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mouseup', onPointerUpOrDblClick, true);
    document.addEventListener('dblclick', onPointerUpOrDblClick, true);
    document.addEventListener('mousemove', onMouseMove, { capture: true, passive: true });
    document.addEventListener('click', onClick, true);
    window.addEventListener('scroll', onScrollOrResize, { capture: true, passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    if (document.activeElement) {
      let focused = document.activeElement;
      while (focused.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
      const initial = resolveEditableTarget(focused);
      if (initial) attachField(initial);
    }

    return () => {
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('compositionstart', onComposition, true);
      document.removeEventListener('compositionend', onComposition, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mouseup', onPointerUpOrDblClick, true);
      document.removeEventListener('dblclick', onPointerUpOrDblClick, true);
      document.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [
    ready,
    isSiteDisabled,
    clearAllPendingTimers,
    detachActiveField,
    evaluateSendKey,
    handleApplyReplacement,
    handleNavigateIssue,
    handleQuickLayoutFix,
    inspectSelection,
    resetPreSendBypass,
    runDeepCheck,
    scheduleChecksForField,
    scheduleGeometryRefresh,
    showToast,
  ]);

  // Sync native browser spellcheck suppression toggle immediately on active field
  useEffect(() => {
    if (!activeField || !activeField.isConnected) return;
    if (settings.suppressNativeSpellcheck !== false) {
      attachSpellcheckSuppression(activeField);
    } else {
      restoreSpellcheckAttribute(activeField);
    }
  }, [activeField, settings.suppressNativeSpellcheck]);

  // Observe active field resizes, ancestor scrolls, horizontal <input> caret scroll, and detachment
  useEffect(() => {
    if (!activeField) return;
    const ro = new ResizeObserver(() => scheduleGeometryRefresh());
    ro.observe(activeField);
    activeField.addEventListener('scroll', scheduleGeometryRefresh, { passive: true });

    const onCaretMove = () => {
      if (activeField instanceof HTMLInputElement) {
        scheduleGeometryRefresh();
      }
    };
    activeField.addEventListener('keyup', onCaretMove, { passive: true });
    document.addEventListener('selectionchange', onCaretMove, { passive: true });

    const scrollAncestors = getScrollableAncestors(activeField);
    for (const anc of scrollAncestors) {
      anc.addEventListener('scroll', scheduleGeometryRefresh, { passive: true });
    }

    const io = new IntersectionObserver(() => {
      if (activeFieldRef.current !== activeField) return;
      if (!activeField.isConnected) {
        detachActiveField();
      } else {
        scheduleGeometryRefresh();
      }
    });
    io.observe(activeField);

    // Some frameworks rerender text or repurpose an existing control without firing input.
    const mo = new MutationObserver(() => {
      if (activeFieldRef.current !== activeField) return;
      if (!activeField.isConnected || resolveEditableTarget(activeField) !== activeField) {
        detachActiveField();
        return;
      }
      if (observedTextRef.current !== getFieldText(activeField)) {
        scheduleChecksForField(activeField);
      }
      scheduleGeometryRefresh();
    });
    const rich = !isTextInputElement(activeField);
    mo.observe(activeField, {
      attributes: true,
      attributeFilter: ['contenteditable', 'type', 'disabled', 'readonly', 'autocomplete',
        'inputmode', 'data-msc-ignore', 'name', 'id', 'aria-label', 'role', 'placeholder'],
      childList: rich, subtree: rich, characterData: rich,
    });

    return () => {
      mo.disconnect();
      ro.disconnect();
      io.disconnect();
      activeField.removeEventListener('scroll', scheduleGeometryRefresh);
      activeField.removeEventListener('keyup', onCaretMove);
      document.removeEventListener('selectionchange', onCaretMove);
      for (const anc of scrollAncestors) {
        anc.removeEventListener('scroll', scheduleGeometryRefresh);
      }
    };
  }, [activeField, detachActiveField, scheduleChecksForField, scheduleGeometryRefresh]);

  // Listen for bootstrap custom events (when lazy-mounted via Ctrl+Shift+Y, Ctrl+Shift+E, or context menu)
  useEffect(() => {
    const onBootstrapContext = (e: Event) => {
      const detail = (e as CustomEvent<{ text?: string }>).detail;
      if (detail?.text?.trim()) {
        setContextCheckText(detail.text.trim());
      }
    };
    const onBootstrapDeep = () => {
      if (activeFieldRef.current && !isSiteDisabled) {
        runDeepCheck(activeFieldRef.current, true);
      }
    };
    commandTarget.addEventListener('msc:open-context-check', onBootstrapContext);
    commandTarget.addEventListener('msc:trigger-deep-check', onBootstrapDeep);
    return () => {
      commandTarget.removeEventListener('msc:open-context-check', onBootstrapContext);
      commandTarget.removeEventListener('msc:trigger-deep-check', onBootstrapDeep);
    };
  }, [commandTarget, isSiteDisabled, runDeepCheck]);

  // Listen for Chrome hotkey command & right-click context menu from Service Worker
  useEffect(() => {
    const listener = (msg: MscMessage) => {
      if (msg.type === 'msc:trigger-deep-check' && activeFieldRef.current && !isSiteDisabled) {
        runDeepCheck(activeFieldRef.current, true);
      } else if (msg.type === 'msc:context-check' && msg.text.trim()) {
        setContextCheckText(msg.text.trim());
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [isSiteDisabled, runDeepCheck]);

  const handleIgnoreIssue = useCallback((issue: TextIssue) => {
    const el = activeFieldRef.current;
    if (el) {
      let set = ignoredByFieldRef.current.get(el);
      if (!set) {
        set = new Set();
        ignoredByFieldRef.current.set(el, set);
      }
      rememberFragment(set, makeIgnoreKey(issue));
    }
    setActivePopover(null);
    setIssues((prev) => prev.filter((i) => i.id !== issue.id));
  }, []);

  const handleIgnoreWordRepeats = useCallback(
    (issue: TextIssue) => {
      const el = activeFieldRef.current;
      const stem = stemRussianWord(issue.originalFragment.trim());
      if (el && stem) {
        let set = ignoredRepeatStemsRef.current.get(el);
        if (!set) {
          set = new Set();
          ignoredRepeatStemsRef.current.set(el, set);
        }
        rememberFragment(set, stem);
      }
      setActivePopover(null);
      setIssues((prev) =>
        prev.filter(
          (i) =>
            !(
              i.category === 'style' &&
              stemRussianWord(i.originalFragment.trim()) === stem
            )
        )
      );
      showToast(
        'info',
        `Повторы слова «${issue.originalFragment.trim()}» пропущены в этом тексте.`,
        3000
      );
    },
    [showToast]
  );

  const handleAddToDictionary = useCallback(
    async (word: string, issue: TextIssue) => {
      setActivePopover(null);
      const lower = word.toLowerCase();
      setIssues((prev) =>
        prev.filter(
          (i) =>
            i.id !== issue.id &&
            !(i.category === 'spelling' && i.originalFragment.trim().toLowerCase() === lower)
        )
      );
      try {
        await sendRuntimeMessage({ type: 'msc:add-dictionary-word', word });
        showToast('success', `Слово «${word}» добавлено в личный словарь.`, 3500);
      } catch {
        // Ignore
      }
    },
    [showToast]
  );

  const handleQuickSwitchProvider = useCallback(
    async (provider: ProviderId) => {
      const field = activeFieldRef.current;
      const text = field && getFieldText(field);
      try {
        await sendRuntimeMessage({ type: 'msc:switch-provider', provider });
        showToast(
          'info',
          `Провайдер переключён на ${PROVIDER_META[provider].shortName}. Повторяем проверку...`,
          3500
        );
        if (field && field === activeFieldRef.current && getFieldText(field) === text) {
          runDeepCheck(field, true);
        }
      } catch (err) {
        if (isContextInvalidatedError(err)) {
          setIsContextInvalidated(true);
          setLastError(CONTEXT_INVALIDATED_MSG);
        } else {
          showToast(
            'warning',
            `Не удалось переключиться на ${PROVIDER_META[provider].shortName}. Попробуйте открыть настройки через иконку расширения.`,
            4500
          );
        }
      }
    },
    [runDeepCheck, showToast]
  );

  const handleGrantCloudConsent = useCallback(async (retryActiveField: boolean) => {
    // The selection modal retries its own text. It never authorizes checking a separate draft.
    const field = retryActiveField ? activeFieldRef.current : null;
    const text = field && getFieldText(field);
    try {
      await sendRuntimeMessage({ type: 'msc:set-cloud-consent', granted: true });
      settingsRef.current = {
        ...settingsRef.current,
        cloudConsentGranted: true,
        offlineOnly: false,
      };
      setSettings((prev) => ({
        ...prev,
        cloudConsentGranted: true,
        offlineOnly: false,
      }));
      setLastError(null);
      setLastErrorCode(null);
      showToast(
        'success',
        `Отправка текста в ${PROVIDER_META[settingsRef.current.primaryProvider].shortName} разрешена.`,
        3500
      );
      if (field && field === activeFieldRef.current && getFieldText(field) === text) {
        runDeepCheck(field, true);
      }
    } catch (err) {
      if (isContextInvalidatedError(err)) {
        setIsContextInvalidated(true);
        setLastError(CONTEXT_INVALIDATED_MSG);
      }
    }
  }, [runDeepCheck, showToast]);

  const handleOpenOptions = useCallback(() => {
    sendRuntimeMessage({ type: 'msc:open-options' }).catch((err) => {
      if (isContextInvalidatedError(err)) {
        setIsContextInvalidated(true);
        setLastError(CONTEXT_INVALIDATED_MSG);
      } else {
        showToast(
          'info',
          'Откройте настройки через значок MakeSenseCheck на панели браузера.',
          4000
        );
      }
    });
  }, [showToast]);

  const handleFetchSynonymsForIssue = useCallback(
    async (issue: TextIssue): Promise<SynonymsResult> => {
      const el = activeFieldRef.current;
      const fullText = el ? getFieldText(el) : issue.originalFragment;
      const sentenceContext = getSentenceAtOffset(fullText, issue.startOffset);
      const res = await sendRuntimeMessage<SynonymsResult>({
        type: 'msc:synonyms',
        requestId: String(++requestSeqRef.current),
        word: issue.originalFragment.trim(),
        sentenceContext,
      });
      if (res.fallbackNotice) showFallbackNotice(res.fallbackNotice);
      if (el && activeFieldRef.current === el && el.isConnected &&
          getFieldText(el) === fullText && res.synonyms.length > 0) {
        const reps = res.synonyms.map((s) => s.word).slice(0, 4);
        setIssues((prev) =>
          prev.map((i) => (i.id === issue.id ? { ...i, replacements: reps } : i))
        );
      }
      return res;
    },
    [showFallbackNotice]
  );

  const handleSimplifyIssue = useCallback(
    async (issue: TextIssue): Promise<ParaphraseResult> => {
      const el = activeFieldRef.current;
      const fullContext = el ? getFieldText(el) : undefined;
      const isPassive = issue.id.startsWith('msc-local-hum-passive-');
      const isContrast = issue.id.startsWith('msc-local-hum-not-x-but-y-');

      const sentenceSpan =
        isPassive && fullContext
          ? splitIntoSentences(fullContext).find(
              (s) => issue.startOffset >= s.startOffset && issue.startOffset < s.endOffset
            )
          : undefined;

      const textToRewrite = sentenceSpan ? sentenceSpan.text : issue.originalFragment;
      const res = await sendRuntimeMessage<ParaphraseResult>({
        type: 'msc:paraphrase',
        requestId: String(++requestSeqRef.current),
        text: textToRewrite,
        style: isPassive || isContrast ? 'humanize' : 'clearer',
        fullContext,
      });
      if (res.fallbackNotice) showFallbackNotice(res.fallbackNotice);
      if (el && activeFieldRef.current === el && el.isConnected &&
          getFieldText(el) === fullContext && res.rewritten.trim()) {
        const rep = res.rewritten.trim();
        const updatedIssue: TextIssue = sentenceSpan
          ? {
              ...issue,
              originalFragment: sentenceSpan.text,
              startOffset: sentenceSpan.startOffset,
              endOffset: sentenceSpan.endOffset,
              replacements: [rep],
            }
          : { ...issue, replacements: [rep] };
        setIssues((prev) =>
          prev.map((i) => (i.id === issue.id ? updatedIssue : i))
        );
        setActivePopover((prev) =>
          prev && prev.issue.id === issue.id ? { ...prev, issue: updatedIssue } : prev
        );
      }
      return res;
    },
    [showFallbackNotice]
  );

  const handleRequestSynonyms = useCallback(
    async (word: string): Promise<SynonymsResult> => {
      const el = activeFieldRef.current;
      const fullText = el ? getFieldText(el) : word;
      const sentenceContext = selectionState
        ? getSentenceAtOffset(fullText, selectionState.start)
        : fullText.slice(0, 240);
      const res = await sendRuntimeMessage<SynonymsResult>({
        type: 'msc:synonyms',
        requestId: String(++requestSeqRef.current),
        word,
        sentenceContext,
      });
      if (res.fallbackNotice) showFallbackNotice(res.fallbackNotice);
      return res;
    },
    [selectionState, showFallbackNotice]
  );

  const handleRequestParaphrase = useCallback(
    async (text: string, style: ParaphraseStyle): Promise<ParaphraseResult> => {
      const el = activeFieldRef.current;
      const fullContext = el ? getFieldText(el) : undefined;
      const res = await sendRuntimeMessage<ParaphraseResult>({
        type: 'msc:paraphrase',
        requestId: String(++requestSeqRef.current),
        text,
        style,
        fullContext,
      });
      if (res.fallbackNotice) showFallbackNotice(res.fallbackNotice);
      return res;
    },
    [showFallbackNotice]
  );

  const handleReplaceSelection = useCallback((replacement: string) => {
    const el = activeFieldRef.current;
    if (el && selectionState) replaceSelection(el, selectionState, replacement);
    setSelectionState(null);
  }, [selectionState, replaceSelection]);

  const handleRunContextCheck = useCallback(
    async (text: string): Promise<CheckResult> => {
      if (settingsRef.current.offlineOnly) {
        const res = await sendRuntimeMessage<CheckResult>({
          type: 'msc:local-check',
          requestId: String(++requestSeqRef.current),
          text,
        });
        return { ...res, errorCode: res.error ? res.errorCode : 'OFFLINE_ONLY' };
      }
      const toneForSite = resolveEffectiveTone(
        settingsRef.current,
        window.location.hostname
      );
      return sendRuntimeMessage<CheckResult>({
        type: 'msc:deep-check',
        requestId: String(++requestSeqRef.current),
        fieldId: 'msc-context-modal',
        text,
        tone: toneForSite,
      });
    },
    []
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
      onClickCapture={event => {
        // A page script can see the open shadow root, but cannot confirm edits or cloud consent.
        if (!event.isTrusted) event.stopPropagation();
      }}
    >
      <div role="status" aria-atomic="true" className="sr-only">
        {activePopover && `${activeIssueIdx + 1} из ${issues.length}. ${activePopover.issue.originalFragment}. ${activePopover.issue.explanation} ${activePopover.issue.replacements[0] ?? ''}`}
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
              mode={settings.mode}
              offlineOnly={Boolean(settings.offlineOnly)}
              hasDeepCheckedCurrent={hasDeepCheckedCurrent}
              lastError={lastError}
              needsCloudConsent={lastErrorCode === 'CONSENT_REQUIRED'}
              primaryProviderName={PROVIDER_META[settings.primaryProvider].shortName}
              isContextInvalidated={isContextInvalidated}
              isSurfaceDark={isFieldSurfaceDark}
              isDrawerOpen={isDrawerOpen}
              quickSwitchProvider={settings.offlineOnly || lastErrorCode === 'LOCAL_FAILED' ? null : quickSwitchProvider}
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
