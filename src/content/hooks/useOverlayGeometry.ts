import { useCallback, useEffect, useRef, useState } from 'react';
import type { TextIssue } from '../../types';
import {
  type EditableElement,
  getFieldText,
  isTextInputElement,
  resolveEditableTarget,
} from '../dom/fieldAdapter';
import {
  clearCssHighlights,
  supportsCssHighlightsForField,
  syncCssHighlights,
} from '../dom/cssHighlights';
import {
  computeBadgeAnchorRect,
  computeIssueRects,
  domRectEqual,
  getScrollableAncestors,
  type IssueRect,
  issueRectsEqual,
} from '../dom/geometry';

interface UseOverlayGeometryOptions {
  activeField: EditableElement | null;
  activeFieldRef: React.MutableRefObject<EditableElement | null>;
  issues: TextIssue[];
  issuesRef: React.MutableRefObject<TextIssue[]>;
  observedTextRef: React.MutableRefObject<string>;
  editingRef: React.MutableRefObject<boolean>;
  isFieldSurfaceDark: boolean;
  onFieldDisconnectedRef: React.MutableRefObject<() => void>;
  onScheduleChecksRef: React.MutableRefObject<(el: EditableElement) => void>;
  onOccluded: () => void;
}

function isSameOrShadowAncestor(container: Node, target: Node): boolean {
  let cur: Node | null = target;
  let depth = 0;
  while (cur && depth < 32) {
    if (cur === container) return true;
    if (cur.parentNode) {
      cur = cur.parentNode;
    } else if (typeof ShadowRoot !== 'undefined' && cur instanceof ShadowRoot) {
      cur = cur.host;
    } else {
      break;
    }
    depth++;
  }
  return false;
}

function getDeepElementFromPoint(doc: Document, x: number, y: number): Element | null {
  let topEl = doc.elementFromPoint(x, y);
  let depth = 0;
  while (
    topEl?.shadowRoot &&
    topEl.id !== 'msc-shadow-host' &&
    typeof topEl.shadowRoot.elementFromPoint === 'function' &&
    depth < 12
  ) {
    const inner = topEl.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === topEl) break;
    topEl = inner;
    depth++;
  }
  return topEl;
}

export function useOverlayGeometry({
  activeField,
  activeFieldRef,
  issues,
  issuesRef,
  observedTextRef,
  editingRef,
  isFieldSurfaceDark,
  onFieldDisconnectedRef,
  onScheduleChecksRef,
  onOccluded,
}: UseOverlayGeometryOptions) {
  const [fieldRect, setFieldRect] = useState<DOMRect | null>(null);
  const [issueRects, setIssueRects] = useState<IssueRect[]>([]);

  const fieldRectRef = useRef<DOMRect | null>(null);
  const issueRectsRef = useRef<IssueRect[]>([]);
  const rafRef = useRef<number | null>(null);
  const isFieldSurfaceDarkRef = useRef(isFieldSurfaceDark);

  useEffect(() => {
    fieldRectRef.current = fieldRect;
  }, [fieldRect]);

  useEffect(() => {
    issueRectsRef.current = issueRects;
  }, [issueRects]);

  useEffect(() => {
    isFieldSurfaceDarkRef.current = isFieldSurfaceDark;
    const el = activeFieldRef.current;
    if (el && el.isConnected && supportsCssHighlightsForField(el)) {
      syncCssHighlights(el, issuesRef.current, isFieldSurfaceDark);
    }
  }, [activeFieldRef, isFieldSurfaceDark, issuesRef]);

  const cancelGeometryRaf = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const resetGeometry = useCallback(() => {
    fieldRectRef.current = null;
    issueRectsRef.current = [];
    setFieldRect(null);
    setIssueRects([]);
  }, []);

  const setFieldAnchorRect = useCallback((el: EditableElement) => {
    const nextAnchor = computeBadgeAnchorRect(el);
    fieldRectRef.current = nextAnchor;
    setFieldRect(nextAnchor);
    issueRectsRef.current = [];
    setIssueRects([]);
  }, []);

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
    const doc = el.ownerDocument || document;
    let occludedCount = 0;
    for (const [x, y] of points) {
      const topEl = getDeepElementFromPoint(doc, x, y);
      if (!topEl) continue;
      if (topEl.id === 'msc-shadow-host') continue;
      if (
        topEl !== el &&
        !el.contains(topEl) &&
        !topEl.contains(el) &&
        !isSameOrShadowAncestor(topEl, el)
      ) {
        occludedCount++;
      }
    }
    return occludedCount === points.length;
  }, []);

  const recomputeGeometry = useCallback(() => {
    const el = activeFieldRef.current;
    if (!el || !el.isConnected) {
      if (activeFieldRef.current) {
        onFieldDisconnectedRef.current();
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
      onOccluded();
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
  }, [activeFieldRef, isFieldOccludedByModal, issuesRef, onFieldDisconnectedRef, onOccluded]);

  const scheduleGeometryRefresh = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      recomputeGeometry();
    });
  }, [recomputeGeometry]);

  useEffect(() => {
    issuesRef.current = issues;
    recomputeGeometry();
  }, [issues, issuesRef, activeField, recomputeGeometry]);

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
        onFieldDisconnectedRef.current();
      } else {
        scheduleGeometryRefresh();
      }
    });
    io.observe(activeField);

    // Some frameworks rerender text or repurpose an existing control without firing input.
    const mo = new MutationObserver(() => {
      if (activeFieldRef.current !== activeField) return;
      if (!activeField.isConnected || resolveEditableTarget(activeField) !== activeField) {
        onFieldDisconnectedRef.current();
        return;
      }
      if (!editingRef.current && observedTextRef.current !== getFieldText(activeField)) {
        onScheduleChecksRef.current(activeField);
      }
      scheduleGeometryRefresh();
    });
    const rich = !isTextInputElement(activeField);
    mo.observe(activeField, {
      attributes: true,
      attributeFilter: [
        'contenteditable', 'type', 'disabled', 'readonly', 'autocomplete',
        'inputmode', 'data-msc-ignore', 'name', 'id', 'aria-label', 'role', 'placeholder',
        'aria-autocomplete', 'aria-haspopup', 'list', 'enterkeyhint', 'data-test-id', 'data-testid',
      ],
      childList: rich,
      subtree: rich,
      characterData: rich,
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
  }, [
    activeField,
    activeFieldRef,
    editingRef,
    observedTextRef,
    onFieldDisconnectedRef,
    onScheduleChecksRef,
    scheduleGeometryRefresh,
  ]);

  return {
    fieldRect,
    issueRects,
    issueRectsRef,
    cancelGeometryRaf,
    resetGeometry,
    setFieldAnchorRect,
    scheduleGeometryRefresh,
  };
}
