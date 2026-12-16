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
  replaceTextRange,
  resolveEditableTarget,
  resolveSafeRange,
  restoreSpellcheckAttribute,
  selectFieldTextRange,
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
import { type UndoOp, useUndoStack } from '../hooks/useUndoStack';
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

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export interface ContentAppProps {
  initialContextText?: string;
}

export const ContentApp: React.FC<ContentAppProps> = ({ initialContextText }) => {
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
    pushUndoSnapshot,
    pushRawSnapshot,
    popUndoSnapshot,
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
  const applyingIssueIdsRef = useRef<Set<string>>(new Set());
  const isFixingAllRef = useRef(false);

  const localTimerRef = useRef<number | null>(null);
  const deepTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const hoverOpenTimerRef = useRef<number | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const lastMouseMoveTsRef = useRef(0);
  const isPointerInPopoverRef = useRef(false);
  const suppressAutoCheckUntilRef = useRef(0);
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
    const candidates: ProviderId[] = ['pollinations', 'zai', 'ollama', 'gemini', 'groq', 'github', 'openrouter'];
    for (const id of candidates) {
      if (id === settings.primaryProvider) continue;
      if (id === 'pollinations' || id === 'ollama') return id;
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
          acceptedSet.add(norm);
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
      if (!el.isConnected || activeFieldRef.current !== el) return;
      const text = getFieldText(el);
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
        if (getFieldText(el) === text) {
          const freshLocal = filterIgnored(el, res.issues ?? []);
          if (preserveLlmIssues) {
            setIssues((prev) => {
              const keptLlm = prev.filter(
                (i) => i.source === 'llm' && i.startOffset >= 0 && i.endOffset <= text.length
              );
              const nonOverlappingLocal = freshLocal.filter(
                (loc) =>
                  !keptLlm.some(
                    (llm) => loc.startOffset < llm.endOffset && llm.startOffset < loc.endOffset
                  )
              );
              return [...keptLlm, ...nonOverlappingLocal].sort(
                (a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset
              );
            });
          } else {
            setIssues(freshLocal);
          }
        }
      } catch (err) {
        if (isContextInvalidatedError(err)) {
          setIsContextInvalidated(true);
          setLastError(CONTEXT_INVALIDATED_MSG);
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
      if (!el.isConnected || activeFieldRef.current !== el) return;
      const text = getFieldText(el);
      if (text.trim().length < 3) {
        acceptedFragmentsByFieldRef.current.delete(el);
        setIssues([]);
        setDetectedTone(undefined);
        setHasDeepCheckedCurrent(true);
        setLastError(null);
        setLastErrorCode(null);
        return;
      }

      const reqId = ++requestSeqRef.current;
      latestDeepReqRef.current = reqId;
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
        if (res.errorCode === 'ABORTED') return;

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

        if (getFieldText(el) === text) {
          setIssues(filterIgnored(el, res.issues ?? [], forceRefresh));
          setDetectedTone(res.detectedTone);
          setHasDeepCheckedCurrent(!res.error);
        }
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
          setIsCheckingDeep(false);
        }
      }
    },
    [filterIgnored, showFallbackNotice]
  );

  const scheduleChecksForField = useCallback(
    (el: EditableElement) => {
      if (localTimerRef.current !== null) {
        window.clearTimeout(localTimerRef.current);
        localTimerRef.current = null;
      }
      if (deepTimerRef.current !== null) {
        window.clearTimeout(deepTimerRef.current);
        deepTimerRef.current = null;
      }

      setHasDeepCheckedCurrent(false);
      setActivePopover(null);

      sendRuntimeMessage({
        type: 'msc:cancel-check',
        fieldId: getFieldId(el),
      }).catch(() => {});

      // Level 1: Fast offline spellcheck & typography (always runs, 0 API requests)
      localTimerRef.current = window.setTimeout(() => {
        localTimerRef.current = null;
        runLocalCheck(el);
      }, 180);

      // Level 2: Auto mode schedules deep check only when word count meets threshold AND privacy gate allows
      const curSettings = settingsRef.current;
      const text = getFieldText(el);
      const minWords = Math.max(1, curSettings.minWordsForDeepCheck ?? 3);

      if (
        curSettings.mode === 'auto' &&
        countWords(text) >= minWords &&
        canSendTextToProvider(curSettings.primaryProvider, curSettings)
      ) {
        deepTimerRef.current = window.setTimeout(() => {
          deepTimerRef.current = null;
          runDeepCheck(el, false);
        }, curSettings.debounceMs || 1200);
      }
    },
    [runDeepCheck, runLocalCheck]
  );

  const markExtensionEdit = useCallback((el: EditableElement) => {
    // Prevent synthetic input events from our own replacements/undo from triggering a new AI deep check
    suppressAutoCheckUntilRef.current = performance.now() + 500;
    if (localTimerRef.current !== null) {
      window.clearTimeout(localTimerRef.current);
      localTimerRef.current = null;
    }
    if (deepTimerRef.current !== null) {
      window.clearTimeout(deepTimerRef.current);
      deepTimerRef.current = null;
    }
    latestDeepReqRef.current = ++requestSeqRef.current;
    setIsCheckingDeep(false);
    sendRuntimeMessage({
      type: 'msc:cancel-check',
      fieldId: getFieldId(el),
    }).catch(() => {});
  }, []);

  const handleUndo = useCallback(() => {
    const el = activeFieldRef.current;
    if (!el || !el.isConnected) return;
    markExtensionEdit(el);
    acceptedFragmentsByFieldRef.current.delete(el);
    const restored = restoreLatestSnapshot(el);
    if (restored) {
      setActivePopover(null);
      scheduleGeometryRefresh();
      window.setTimeout(() => {
        if (activeFieldRef.current === el) {
          runLocalCheck(el, false);
        }
      }, 150);
    }
  }, [markExtensionEdit, restoreLatestSnapshot, runLocalCheck, scheduleGeometryRefresh]);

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

  const handleApplyReplacement = useCallback(
    (issue: TextIssue, replacement: string) => {
      const el = activeFieldRef.current;
      if (!el || applyingIssueIdsRef.current.has(issue.id)) return;
      applyingIssueIdsRef.current.add(issue.id);

      const currentText = getFieldText(el);
      const safeRange = resolveSafeRange(
        currentText,
        issue.startOffset,
        issue.endOffset,
        issue.originalFragment
      );
      if (!safeRange) {
        applyingIssueIdsRef.current.delete(issue.id);
        setActivePopover(null);
        runLocalCheck(el, false);
        return;
      }
      const [safeStart, safeEnd] = safeRange;
      const origSlice = currentText.slice(safeStart, safeEnd);

      pushUndoSnapshot(el, [{ start: safeStart, originalFragment: origSlice, replacement }]);
      markExtensionEdit(el);
      const applied = replaceTextRange(el, safeStart, safeEnd, replacement);
      if (!applied) {
        popUndoSnapshot(el);
        applyingIssueIdsRef.current.delete(issue.id);
        setActivePopover(null);
        showToast(
          'warning',
          'Этот редактор заблокировал автозамену. Скопируйте вариант и вставьте вручную.',
          6000,
          {
            label: 'Копировать',
            onClick: () => {
              void navigator.clipboard?.writeText(replacement).catch(() => {});
            },
          }
        );
        return;
      }

      const appliedMeta: AppliedEditMeta = {
        id: issue.id,
        start: safeStart,
        end: safeEnd,
        delta: replacement.length - (safeEnd - safeStart),
        replacement,
      };
      const prevIssuesSnapshot = issuesRef.current;
      const nextRemaining = shiftIssuesAfterEdits(
        prevIssuesSnapshot,
        new Set([issue.id]),
        [appliedMeta]
      );
      setActivePopover(null);
      setIssues(nextRemaining);

      // Verify on next animation frame that reactive editors (HelpDeskEddy CKEditor, UseDesk, Slate, React) did not revert DOM.
      // If reverted on first tick (often because focus/selection wasn't settled yet), retry ONCE on the settled frame!
      const finalizeReplacement = (allowRetry: boolean) => {
        if (activeFieldRef.current !== el || !el.isConnected) {
          applyingIssueIdsRef.current.delete(issue.id);
          return;
        }
        const afterText = getFieldText(el);
        if (afterText === currentText) {
          if (allowRetry) {
            // Re-select the range and yield 2 animation frames so strict editors (CKEditor 5, Slate, Draft.js, Quill)
            // receive a browser-trusted `selectionchange` and sync their internal selection before replacing.
            markExtensionEdit(el);
            const retryRange = resolveSafeRange(afterText, safeStart, safeEnd, issue.originalFragment);
            if (retryRange && selectFieldTextRange(el, retryRange[0], retryRange[1])) {
              window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => {
                  if (activeFieldRef.current !== el || !el.isConnected) {
                    applyingIssueIdsRef.current.delete(issue.id);
                    return;
                  }
                  markExtensionEdit(el);
                  const latestText = getFieldText(el);
                  const settledRange = resolveSafeRange(
                    latestText,
                    retryRange[0],
                    retryRange[1],
                    issue.originalFragment
                  );
                  if (
                    settledRange &&
                    replaceTextRange(el, settledRange[0], settledRange[1], replacement, {
                      allowDirectDomFallback: false,
                    })
                  ) {
                    window.requestAnimationFrame(() => finalizeReplacement(false));
                  } else {
                    finalizeReplacement(false);
                  }
                });
              });
              return;
            }
          }
          applyingIssueIdsRef.current.delete(issue.id);
          popUndoSnapshot(el);
          setIssues(prevIssuesSnapshot);
          showToast(
            'warning',
            'Редактор откатил автозамену. Скопируйте вариант и вставьте вручную.',
            6000,
            {
              label: 'Копировать',
              onClick: () => {
                void navigator.clipboard?.writeText(replacement).catch(() => {});
              },
            }
          );
          return;
        }
        applyingIssueIdsRef.current.delete(issue.id);
        recordAcceptedFixes(
          el,
          afterText,
          [{ start: safeStart, end: safeStart + replacement.length }],
          nextRemaining,
          [replacement]
        );
        showToast(
          'success',
          `Заменено на «${replacement}».`,
          5500,
          { label: 'Отменить', onClick: handleUndo }
        );
        scheduleGeometryRefresh();
        window.setTimeout(() => {
          if (activeFieldRef.current === el) {
            runLocalCheck(el, true);
          }
        }, 150);
      };

      window.requestAnimationFrame(() => finalizeReplacement(true));
    },
    [
      handleUndo,
      markExtensionEdit,
      popUndoSnapshot,
      pushUndoSnapshot,
      recordAcceptedFixes,
      runLocalCheck,
      scheduleGeometryRefresh,
      showToast,
    ]
  );

  // Batch "Fix All" (applies non-overlapping replacements from end to start with atomic 1-click Undo)
  const handleFixAll = useCallback(
    (category?: IssueCategory) => {
      const el = activeFieldRef.current;
      if (!el || isFixingAllRef.current) return;

      const candidates = issuesRef.current
        .filter((i) => (!category || i.category === category) && i.replacements.length > 0)
        .sort((a, b) => b.startOffset - a.startOffset);

      if (candidates.length === 0) return;

      const nonOverlapping: TextIssue[] = [];
      let lastStart = Infinity;
      for (const iss of candidates) {
        if (iss.endOffset <= lastStart) {
          nonOverlapping.push(iss);
          lastStart = iss.startOffset;
        }
      }

      if (nonOverlapping.length === 0) return;

      isFixingAllRef.current = true;
      try {
        const snapBeforeText = getFieldText(el);
        const snapCursor = isTextInputElement(el) ? (el.selectionStart ?? undefined) : undefined;
        markExtensionEdit(el);

        let appliedCount = 0;
        const appliedEdits: AppliedEditMeta[] = [];
        const undoOps: UndoOp[] = [];
        for (const iss of nonOverlapping) {
          const rep = iss.replacements[0];
          const curText = getFieldText(el);
          const safe = resolveSafeRange(curText, iss.startOffset, iss.endOffset, iss.originalFragment);
          if (!safe) continue;
          const [safeStart, safeEnd] = safe;
          const origSlice = curText.slice(safeStart, safeEnd);
          const ok = replaceTextRange(el, safeStart, safeEnd, rep);
          if (ok) {
            appliedCount++;
            appliedEdits.push({
              start: safeStart,
              end: safeEnd,
              delta: rep.length - (safeEnd - safeStart),
              id: iss.id,
              replacement: rep,
            });
            undoOps.push({ start: safeStart, originalFragment: origSlice, replacement: rep });
          }
        }

        if (appliedCount > 0) {
          pushRawSnapshot(el, { text: snapBeforeText, cursor: snapCursor, ops: undoOps });
          const appliedIds = new Set(appliedEdits.map((e) => e.id));
          const nextRemaining = shiftIssuesAfterEdits(issuesRef.current, appliedIds, appliedEdits);
          const finalEditedRanges: EditedRange[] = computeFinalEditedRanges(appliedEdits);
          setActivePopover(null);
          setIssues(nextRemaining);
          recordAcceptedFixes(
            el,
            getFieldText(el),
            finalEditedRanges,
            nextRemaining,
            appliedEdits.map((e) => e.replacement)
          );
          if (!category) {
            setIsDrawerOpen(false);
          }
          showToast(
            'success',
            `Исправлено замечаний: ${appliedCount}.`,
            6000,
            { label: 'Отменить', onClick: handleUndo }
          );
          scheduleGeometryRefresh();
          window.setTimeout(() => {
            if (activeFieldRef.current === el) {
              runLocalCheck(el, true);
            }
          }, 200);
        }
      } finally {
        isFixingAllRef.current = false;
      }
    },
    [handleUndo, markExtensionEdit, recordAcceptedFixes, runLocalCheck, scheduleGeometryRefresh, showToast]
  );

  const handleQuickLayoutFix = useCallback((): boolean => {
    const el = activeFieldRef.current;
    if (!el || !el.isConnected) return false;

    const layoutIssues = issuesRef.current
      .filter((i) => i.id.startsWith('msc-local-layout-') && i.replacements.length > 0)
      .sort((a, b) => b.startOffset - a.startOffset);

    if (layoutIssues.length > 0) {
      const snapBeforeText = getFieldText(el);
      const snapCursor = isTextInputElement(el) ? (el.selectionStart ?? undefined) : undefined;
      markExtensionEdit(el);

      let appliedCount = 0;
      const appliedEdits: AppliedEditMeta[] = [];
      const undoOps: UndoOp[] = [];
      for (const iss of layoutIssues) {
        const curText = getFieldText(el);
        const safe = resolveSafeRange(curText, iss.startOffset, iss.endOffset, iss.originalFragment);
        if (!safe) continue;
        const [safeStart, safeEnd] = safe;
        const origSlice = curText.slice(safeStart, safeEnd);
        const rep = iss.replacements[0];
        if (replaceTextRange(el, safeStart, safeEnd, rep)) {
          appliedCount++;
          appliedEdits.push({
            id: iss.id,
            start: safeStart,
            end: safeEnd,
            delta: rep.length - (safeEnd - safeStart),
            replacement: rep,
          });
          undoOps.push({ start: safeStart, originalFragment: origSlice, replacement: rep });
        }
      }
      if (appliedCount > 0) {
        pushRawSnapshot(el, { text: snapBeforeText, cursor: snapCursor, ops: undoOps });
        const appliedIds = new Set(appliedEdits.map((e) => e.id));
        const remaining = shiftIssuesAfterEdits(issuesRef.current, appliedIds, appliedEdits);
        setActivePopover(null);
        setIssues(remaining);
        showToast(
          'success',
          appliedCount === 1
            ? `Раскладка исправлена: «${layoutIssues[0].replacements[0]}».`
            : `Раскладка исправлена (${appliedCount}).`,
          5000,
          { label: 'Отменить', onClick: handleUndo }
        );
        scheduleGeometryRefresh();
        window.setTimeout(() => {
          if (activeFieldRef.current === el) {
            runLocalCheck(el, true);
          }
        }, 150);
        return true;
      }
    }

    const sel = getFieldSelection(el);
    if (sel && sel.text.trim().length > 0) {
      const converted = convertTextLayout(sel.text);
      if (converted) {
        pushUndoSnapshot(el, [{ start: sel.start, originalFragment: sel.text, replacement: converted }]);
        markExtensionEdit(el);
        if (replaceTextRange(el, sel.start, sel.end, converted)) {
          setSelectionState(null);
          showToast('success', 'Раскладка выделенного текста переключена.', 4500, {
            label: 'Отменить',
            onClick: handleUndo,
          });
          scheduleGeometryRefresh();
          window.setTimeout(() => {
            if (activeFieldRef.current === el) {
              runLocalCheck(el, true);
            }
          }, 150);
          return true;
        }
        popUndoSnapshot(el);
      }
    }

    return false;
  }, [handleUndo, markExtensionEdit, popUndoSnapshot, pushUndoSnapshot, runLocalCheck, scheduleGeometryRefresh, showToast]);

  const handleNavigateIssue = useCallback(
    (delta: -1 | 1) => {
      const list = issuesRef.current;
      if (list.length === 0) return;
      const cur = activePopoverRef.current?.issue;
      const curIdx = cur ? list.findIndex((i) => i.id === cur.id) : -1;
      const nextIdx =
        curIdx === -1 ? 0 : (curIdx + delta + list.length) % list.length;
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
      suppressAutoCheckUntilRef.current = 0;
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
      if (text.trim().length >= 2) {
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
      }
    };

    const onInput = (e: Event) => {
      const target = resolveEditableTarget(getDeepEventTarget(e));
      if (!target) return;
      if (activeFieldRef.current !== target) {
        attachField(target);
        return;
      }
      setSelectionState(null);
      if (performance.now() < suppressAutoCheckUntilRef.current) {
        scheduleGeometryRefresh();
        return;
      }
      scheduleChecksForField(target);
      scheduleGeometryRefresh();
    };

    const onKeyDown = (e: KeyboardEvent) => {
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

      // Alt+L (no Shift -> zero conflict with Windows Alt+Shift layout switch): fix keyboard layout
      if (
        e.altKey &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.code === 'KeyL' || e.key.toLowerCase() === 'l' || e.key.toLowerCase() === 'д')
      ) {
        if (handleQuickLayoutFix()) {
          e.preventDefault();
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
          runDeepCheck(el, true);
        }
        return;
      }

      if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'Enter' && activePopoverRef.current) {
          const iss = activePopoverRef.current.issue;
          if (iss.replacements[0]) {
            e.preventDefault();
            handleApplyReplacement(iss, iss.replacements[0]);
          }
          return;
        }
        if (e.key === 'ArrowRight' && issuesRef.current.length > 0) {
          e.preventDefault();
          handleNavigateIssue(1);
          return;
        }
        if (e.key === 'ArrowLeft' && issuesRef.current.length > 0) {
          e.preventDefault();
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
          setActivePopover({ issue: hit.issue, anchorRect: hit.rect });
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
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mouseup', onPointerUpOrDblClick, true);
    document.addEventListener('dblclick', onPointerUpOrDblClick, true);
    document.addEventListener('mousemove', onMouseMove, { capture: true, passive: true });
    document.addEventListener('click', onClick, true);
    window.addEventListener('scroll', onScrollOrResize, { capture: true, passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    if (document.activeElement) {
      const initial = resolveEditableTarget(document.activeElement);
      if (initial) attachField(initial);
    }

    return () => {
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('input', onInput, true);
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
      if (!activeField.isConnected) {
        detachActiveField();
      } else {
        scheduleGeometryRefresh();
      }
    });
    io.observe(activeField);

    return () => {
      ro.disconnect();
      io.disconnect();
      activeField.removeEventListener('scroll', scheduleGeometryRefresh);
      activeField.removeEventListener('keyup', onCaretMove);
      document.removeEventListener('selectionchange', onCaretMove);
      for (const anc of scrollAncestors) {
        anc.removeEventListener('scroll', scheduleGeometryRefresh);
      }
    };
  }, [activeField, detachActiveField, scheduleGeometryRefresh]);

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
    window.addEventListener('msc:open-context-check', onBootstrapContext);
    window.addEventListener('msc:trigger-deep-check', onBootstrapDeep);
    return () => {
      window.removeEventListener('msc:open-context-check', onBootstrapContext);
      window.removeEventListener('msc:trigger-deep-check', onBootstrapDeep);
    };
  }, [isSiteDisabled, runDeepCheck]);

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
      set.add(makeIgnoreKey(issue));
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
        set.add(stem);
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
      try {
        await sendRuntimeMessage({ type: 'msc:switch-provider', provider });
        showToast(
          'info',
          `Провайдер переключён на ${PROVIDER_META[provider].shortName}. Повторяем проверку...`,
          3500
        );
        if (activeFieldRef.current) {
          window.setTimeout(() => {
            if (activeFieldRef.current) {
              runDeepCheck(activeFieldRef.current, true);
            }
          }, 120);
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

  const handleGrantCloudConsent = useCallback(async () => {
    try {
      await sendRuntimeMessage({ type: 'msc:set-cloud-consent', granted: true });
      setSettings((prev) => ({ ...prev, cloudConsentGranted: true }));
      setLastError(null);
      setLastErrorCode(null);
      showToast(
        'success',
        `Отправка текста в ${PROVIDER_META[settingsRef.current.primaryProvider].shortName} разрешена.`,
        3500
      );
      if (activeFieldRef.current) {
        window.setTimeout(() => {
          if (activeFieldRef.current) {
            runDeepCheck(activeFieldRef.current, true);
          }
        }, 120);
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
      if (res.synonyms.length > 0) {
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
      if (res.rewritten.trim()) {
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

  const handleReplaceSelection = useCallback(
    (replacement: string) => {
      const el = activeFieldRef.current;
      if (!el || !selectionState) return;
      const { start, end, text: origSelected } = selectionState;
      pushUndoSnapshot(el, [{ start, originalFragment: origSelected, replacement }]);
      markExtensionEdit(el);
      const applied = replaceTextRange(el, start, end, replacement);
      setSelectionState(null);
      if (!applied) {
        popUndoSnapshot(el);
        return;
      }

      const delta = replacement.length - (end - start);
      setIssues((prev) =>
        prev
          .filter((i) => i.endOffset <= start || i.startOffset >= end)
          .map((i) =>
            i.startOffset >= end
              ? { ...i, startOffset: i.startOffset + delta, endOffset: i.endOffset + delta }
              : i
          )
      );
      showToast('success', 'Фрагмент заменён.', 5000, {
        label: 'Отменить',
        onClick: handleUndo,
      });
      scheduleGeometryRefresh();
      window.setTimeout(() => {
        if (activeFieldRef.current === el) {
          runLocalCheck(el, true);
        }
      }, 150);
    },
    [handleUndo, markExtensionEdit, popUndoSnapshot, pushUndoSnapshot, runLocalCheck, scheduleGeometryRefresh, selectionState, showToast]
  );

  const handleRunContextCheck = useCallback(
    async (text: string): Promise<CheckResult> => {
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
    <div className={isFieldSurfaceDark ? 'msc-root dark' : 'msc-root'}>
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
              hasDeepCheckedCurrent={hasDeepCheckedCurrent}
              lastError={lastError}
              needsCloudConsent={lastErrorCode === 'CONSENT_REQUIRED'}
              primaryProviderName={PROVIDER_META[settings.primaryProvider].shortName}
              isContextInvalidated={isContextInvalidated}
              isSurfaceDark={isFieldSurfaceDark}
              isDrawerOpen={isDrawerOpen}
              quickSwitchProvider={quickSwitchProvider}
              onTriggerDeepCheck={() => runDeepCheck(activeField, true)}
              onToggleDrawer={() => {
                setActivePopover(null);
                setIsDrawerOpen((prev) => !prev);
              }}
              onGrantCloudConsent={handleGrantCloudConsent}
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
          onGrantCloudConsent={handleGrantCloudConsent}
          onOpenOptions={handleOpenOptions}
          onClose={() => setContextCheckText(null)}
        />
      )}

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
};
