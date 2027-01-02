import { useEffect, useRef } from 'react';
import type { MscSettings, TextIssue } from '../../types';
import type { MscMessage } from '../../types/messages';
import {
  type EditableElement,
  getFieldSelection,
  resolveEditableTarget,
} from '../dom/fieldAdapter';
import {
  findHighlightIssueAtPoint,
  supportsCssHighlightsForField,
} from '../dom/cssHighlights';
import type { IssueRect } from '../dom/geometry';
import type { ActiveSelectionState } from '../ui/SelectionToolbar';
import type { ToastItem } from '../ui/Toast';

interface UseDocumentBindingsOptions {
  ready: boolean;
  isSiteDisabled: boolean;
  commandTarget: EventTarget;
  activeFieldRef: React.MutableRefObject<EditableElement | null>;
  settingsRef: React.MutableRefObject<MscSettings>;
  issuesRef: React.MutableRefObject<TextIssue[]>;
  issueRectsRef: React.MutableRefObject<IssueRect[]>;
  activePopoverRef: React.MutableRefObject<{
    issue: TextIssue;
    anchorRect: { left: number; top: number; width: number; height: number };
  } | null>;
  composingRef: React.MutableRefObject<boolean>;
  editingRef: React.MutableRefObject<boolean>;
  hoverOpenTimerRef: React.MutableRefObject<number | null>;
  hoverCloseTimerRef: React.MutableRefObject<number | null>;
  isPointerInPopoverRef: React.MutableRefObject<boolean>;
  attachField: (el: EditableElement) => void;
  detachActiveField: () => void;
  scheduleChecksForField: (el: EditableElement) => void;
  scheduleGeometryRefresh: () => void;
  inspectSelection: (el: EditableElement) => void;
  runDeepCheck: (el: EditableElement, forceRefresh?: boolean) => Promise<void>;
  handleApplyReplacement: (issue: TextIssue, replacement: string) => void;
  handleNavigateIssue: (delta: -1 | 1) => void;
  handleQuickLayoutFix: () => boolean;
  evaluateSendKey: (
    e: KeyboardEvent,
    el: EditableElement | null,
    issues: TextIssue[],
    settings: MscSettings,
    hostname: string
  ) => { blocked: boolean; reason?: string };
  showToast: (
    kind: ToastItem['kind'],
    message: string,
    durationMs?: number,
    action?: { label: string; onClick: () => void }
  ) => void;
  setActivePopover: React.Dispatch<
    React.SetStateAction<{
      issue: TextIssue;
      anchorRect: { left: number; top: number; width: number; height: number };
    } | null>
  >;
  setIsDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectionState: React.Dispatch<React.SetStateAction<ActiveSelectionState | null>>;
  setContextCheckText: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useDocumentBindings({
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
}: UseDocumentBindingsOptions) {
  const lastMouseMoveTsRef = useRef(0);

  // Global document listeners
  useEffect(() => {
    if (!ready || isSiteDisabled) {
      detachActiveField();
      return;
    }

    const getDeepEventTarget = (e: Event): EventTarget | null => {
      if (typeof e.composedPath === 'function') {
        const path = e.composedPath();
        if (path.length > 0) return path[0];
      }
      return e.target;
    };

    const isInsideShadowHost = (node: EventTarget | null, e?: Event): boolean => {
      if (node instanceof Element && (node.id === 'msc-shadow-host' || Boolean(node.closest('#msc-shadow-host')))) {
        return true;
      }
      if (node instanceof Node) {
        const root = node.getRootNode?.();
        if (root instanceof ShadowRoot && root.host instanceof Element && root.host.id === 'msc-shadow-host') {
          return true;
        }
      }
      if (e && typeof e.composedPath === 'function') {
        return e.composedPath().some((n) => n instanceof Element && n.id === 'msc-shadow-host');
      }
      return false;
    };

    const onFocusIn = (e: FocusEvent) => {
      const deepTarget = getDeepEventTarget(e);
      if (isInsideShadowHost(deepTarget, e)) return;
      const target = resolveEditableTarget(deepTarget);
      if (target) {
        attachField(target);
      } else {
        setSelectionState(null);
        if (
          deepTarget instanceof HTMLInputElement ||
          deepTarget instanceof HTMLTextAreaElement ||
          deepTarget instanceof HTMLSelectElement ||
          (deepTarget instanceof HTMLElement && deepTarget.isContentEditable)
        ) {
          detachActiveField();
        }
      }
    };

    const onFocusOut = (e: FocusEvent) => {
      const el = activeFieldRef.current;
      if (!el) return;
      const deepTarget = getDeepEventTarget(e);
      if (isInsideShadowHost(deepTarget, e)) return;
      const next = e.relatedTarget;
      if (isInsideShadowHost(next)) return;
      if (next instanceof Node && el.contains(next)) return;
      setSelectionState(null);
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

      if (
        e.key !== 'Escape' &&
        (!activeFieldRef.current ||
          !activeFieldRef.current.contains(getDeepEventTarget(e) as Node))
      ) {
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
        showToast('warning', guard.reason, 4500, {
          label: 'Показать',
          onClick: () => setIsDrawerOpen(true),
        });
      }
    };

    const onPointerUpOrDblClick = (e: MouseEvent) => {
      const el = activeFieldRef.current;
      if (!el) return;
      if (isInsideShadowHost(e.target, e)) {
        return;
      }
      const deepTarget = getDeepEventTarget(e);
      if (!(deepTarget instanceof Node) || !el.contains(deepTarget)) {
        setSelectionState(null);
        return;
      }
      window.setTimeout(() => {
        if (activeFieldRef.current === el) {
          inspectSelection(el);
        }
      }, 30);
    };

    const onSelectionKeyUp = (e: KeyboardEvent) => {
      const el = activeFieldRef.current;
      if (!el || !el.contains(getDeepEventTarget(e) as Node)) return;
      const isShiftNav =
        e.shiftKey &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'Home' ||
          e.key === 'End');
      const isSelectAll =
        (e.ctrlKey || e.metaKey) &&
        (e.code === 'KeyA' || e.key.toLowerCase() === 'a' || e.key.toLowerCase() === 'ф');
      if (!isShiftNav && !isSelectAll) return;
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
      if (isInsideShadowHost(e.target, e)) {
        return;
      }
      const deepTarget = getDeepEventTarget(e);
      if (!activeFieldRef.current || !(deepTarget instanceof Node) || !activeFieldRef.current.contains(deepTarget)) {
        setSelectionState(null);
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

    const onSelectionChange = () => {
      const el = activeFieldRef.current;
      if (!el) return;
      let focused: Element | null = document.activeElement;
      while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
      if (isInsideShadowHost(focused)) return;
      if (!getFieldSelection(el)) {
        setSelectionState(null);
      }
    };

    const onScrollOrResize = (e: Event) => {
      if (!activeFieldRef.current) return;
      if (!isInsideShadowHost(e.target, e)) {
        setSelectionState(null);
      }
      scheduleGeometryRefresh();
    };

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('compositionstart', onComposition, true);
    document.addEventListener('compositionend', onComposition, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onSelectionKeyUp, true);
    document.addEventListener('mouseup', onPointerUpOrDblClick, true);
    document.addEventListener('dblclick', onPointerUpOrDblClick, true);
    document.addEventListener('mousemove', onMouseMove, { capture: true, passive: true });
    document.addEventListener('click', onClick, true);
    document.addEventListener('selectionchange', onSelectionChange);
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
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('compositionstart', onComposition, true);
      document.removeEventListener('compositionend', onComposition, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keyup', onSelectionKeyUp, true);
      document.removeEventListener('mouseup', onPointerUpOrDblClick, true);
      document.removeEventListener('dblclick', onPointerUpOrDblClick, true);
      document.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('selectionchange', onSelectionChange);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [
    ready,
    isSiteDisabled,
    activeFieldRef,
    activePopoverRef,
    attachField,
    composingRef,
    detachActiveField,
    editingRef,
    evaluateSendKey,
    handleApplyReplacement,
    handleNavigateIssue,
    handleQuickLayoutFix,
    hoverCloseTimerRef,
    hoverOpenTimerRef,
    inspectSelection,
    isPointerInPopoverRef,
    issueRectsRef,
    issuesRef,
    runDeepCheck,
    scheduleChecksForField,
    scheduleGeometryRefresh,
    setActivePopover,
    setContextCheckText,
    setIsDrawerOpen,
    setSelectionState,
    settingsRef,
    showToast,
  ]);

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
  }, [activeFieldRef, commandTarget, isSiteDisabled, runDeepCheck, setContextCheckText]);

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
  }, [activeFieldRef, isSiteDisabled, runDeepCheck, setContextCheckText]);
}
