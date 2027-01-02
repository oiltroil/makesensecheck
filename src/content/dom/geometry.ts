import { issueMark } from '../../core/issueRanges';
import type { TextIssue } from '../../types';
import {
  createContentEditableRange,
  createContentEditableRanges,
  type EditableElement,
  isTextInputElement,
  textsEquivalent,
} from './fieldAdapter';

export interface IssueRect {
  issueId: string;
  category: TextIssue['category'];
  left: number;
  top: number;
  width: number;
  height: number;
}

const MIRROR_STYLE_PROPS = [
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'letterSpacing',
  'wordSpacing',
  'lineHeight',
  'textTransform',
  'textIndent',
  'textAlign',
  'direction',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderTopStyle',
  'borderRightStyle',
  'borderBottomStyle',
  'borderLeftStyle',
  'tabSize',
] as const;

let sharedMirrorEl: HTMLDivElement | null = null;
let lastMirrorOwner: WeakRef<HTMLTextAreaElement | HTMLInputElement> | null = null;
let lastMirrorDimsKey = '';

function getOrCreateMirror(): HTMLDivElement {
  if (sharedMirrorEl && sharedMirrorEl.isConnected) {
    return sharedMirrorEl;
  }
  const div = document.createElement('div');
  div.setAttribute('data-msc-mirror', 'true');
  div.style.position = 'fixed';
  div.style.top = '-99999px';
  div.style.left = '-99999px';
  div.style.visibility = 'hidden';
  div.style.pointerEvents = 'none';
  div.style.overflow = 'hidden';
  div.style.zIndex = '-1';
  // Mount inside #msc-shadow-host ShadowRoot when available so host CSS (* { font-size: 10px }, span { ... })
  // can NEVER corrupt <textarea>/<input> underline measurements!
  const shadowRoot = document.getElementById('msc-shadow-host')?.shadowRoot;
  (shadowRoot ?? document.documentElement).appendChild(div);
  sharedMirrorEl = div;
  return div;
}

const MIRROR_SPAN_RESET_CSS =
  'font:inherit;letter-spacing:inherit;word-spacing:inherit;text-transform:inherit;line-height:inherit;display:inline;position:static;margin:0;padding:0;border:0;';

export function disposeMirror(): void {
  if (sharedMirrorEl) {
    sharedMirrorEl.remove();
    sharedMirrorEl = null;
  }
  lastMirrorOwner = null;
  lastMirrorDimsKey = '';
}

function clipRectToBounds(
  rect: { left: number; top: number; width: number; height: number },
  bounds: DOMRect
): { left: number; top: number; width: number; height: number } | null {
  const left = Math.max(rect.left, bounds.left + 1);
  const top = Math.max(rect.top, bounds.top + 1);
  const right = Math.min(rect.left + rect.width, bounds.right - 1);
  const bottom = Math.min(rect.top + rect.height, bounds.bottom - 1);
  if (right - left < 2 || bottom - top < 2) return null;
  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
  };
}

const CLIPPING_OVERFLOW_RE = /auto|scroll|hidden|clip/i;

function getParentAcrossShadow(el: Element): HTMLElement | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode?.();
  if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot && root.host instanceof HTMLElement) {
    return root.host;
  }
  return null;
}

/**
 * Returns scrollable / clipping ancestors of an editable element (including across Shadow DOM boundaries)
 * so we can both listen for their scroll events and clip underlines cleanly inside them
 * (crucial for Telegram Web, Slack, Pachca, Notion, Bitrix24, Yandex Mail).
 */
export function getScrollableAncestors(el: Element): HTMLElement[] {
  const result: HTMLElement[] = [];
  let node = getParentAcrossShadow(el);
  let depth = 0;
  while (node && node !== document.body && node !== document.documentElement && depth < 14) {
    const cs = window.getComputedStyle(node);
    if (
      CLIPPING_OVERFLOW_RE.test(cs.overflowY) ||
      CLIPPING_OVERFLOW_RE.test(cs.overflowX)
    ) {
      result.push(node);
    }
    node = getParentAcrossShadow(node);
    depth++;
  }
  return result;
}

function getVisibleClipBounds(el: HTMLElement, baseBounds: DOMRect): DOMRect {
  let left = baseBounds.left;
  let top = baseBounds.top;
  let right = baseBounds.right;
  let bottom = baseBounds.bottom;

  for (const anc of getScrollableAncestors(el)) {
    const r = anc.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    left = Math.max(left, r.left);
    top = Math.max(top, r.top);
    right = Math.min(right, r.right);
    bottom = Math.min(bottom, r.bottom);
  }

  return new DOMRect(
    left,
    top,
    Math.max(0, right - left),
    Math.max(0, bottom - top)
  );
}

function syncMirrorStyles(
  mirror: HTMLDivElement,
  el: HTMLTextAreaElement | HTMLInputElement,
  cs: CSSStyleDeclaration,
  rect: DOMRect
): { scaleX: number; scaleY: number } {
  const scaleX = el.offsetWidth > 0 ? rect.width / el.offsetWidth : 1;
  const scaleY = el.offsetHeight > 0 ? rect.height / el.offsetHeight : 1;

  const dimsKey = `${el.clientWidth}:${el.offsetWidth}:${el.offsetHeight}:${cs.fontSize}:${cs.lineHeight}`;
  if (lastMirrorOwner?.deref() === el && lastMirrorDimsKey === dimsKey) {
    return { scaleX: scaleX || 1, scaleY: scaleY || 1 };
  }

  for (const prop of MIRROR_STYLE_PROPS) {
    mirror.style[prop] = cs[prop];
  }

  const borderL = parseFloat(cs.borderLeftWidth || '0');
  const borderR = parseFloat(cs.borderRightWidth || '0');

  // Use clientWidth (excludes vertical scrollbar!) so line wrapping in <textarea> matches 1:1
  const exactCssWidth =
    el.clientWidth > 0
      ? cs.boxSizing === 'border-box'
        ? el.clientWidth + borderL + borderR
        : el.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0')
      : rect.width / (scaleX || 1);
  mirror.style.width = `${Math.max(20, exactCssWidth)}px`;

  if (el instanceof HTMLInputElement) {
    mirror.style.whiteSpace = 'pre';
    mirror.style.wordWrap = 'normal';
    mirror.style.overflowWrap = 'normal';
    const padT = parseFloat(cs.paddingTop || '0');
    const padB = parseFloat(cs.paddingBottom || '0');
    const borderT = parseFloat(cs.borderTopWidth || '0');
    const borderB = parseFloat(cs.borderBottomWidth || '0');
    const rawH = el.offsetHeight || rect.height;
    const cssHeight =
      cs.boxSizing === 'border-box'
        ? rawH
        : Math.max(12, rawH - padT - padB - borderT - borderB);
    mirror.style.height = `${cssHeight}px`;
    // Vertically center single-line input text approximation when lineHeight is 'normal'
    if (cs.lineHeight === 'normal') {
      const innerH = (el.clientHeight || rect.height) - padT - padB;
      if (innerH > 0) {
        mirror.style.lineHeight = `${innerH}px`;
      }
    }
  } else {
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.wordWrap = 'break-word';
    mirror.style.overflowWrap = 'break-word';
    mirror.style.height = 'auto';
  }

  lastMirrorOwner = new WeakRef(el);
  lastMirrorDimsKey = dimsKey;
  return { scaleX: scaleX || 1, scaleY: scaleY || 1 };
}

function measureRangesInMirror(
  el: HTMLTextAreaElement | HTMLInputElement,
  ranges: Array<{ id: string; category: TextIssue['category']; start: number; end: number }>
): IssueRect[] {
  const text = el.value;
  if (!text || ranges.length === 0) return [];

  const mirror = getOrCreateMirror();
  const cs = window.getComputedStyle(el);
  const fieldRect = el.getBoundingClientRect();
  const { scaleX, scaleY } = syncMirrorStyles(mirror, el, cs, fieldRect);

  const borderL = parseFloat(cs.borderLeftWidth || '0') * scaleX;
  const borderR = parseFloat(cs.borderRightWidth || '0') * scaleX;
  const borderT = parseFloat(cs.borderTopWidth || '0') * scaleY;
  const borderB = parseFloat(cs.borderBottomWidth || '0') * scaleY;
  const scrollbarW = Math.max(0, (el.offsetWidth - el.clientWidth - parseFloat(cs.borderLeftWidth || '0') - parseFloat(cs.borderRightWidth || '0')) * scaleX);

  const baseBounds = new DOMRect(
    fieldRect.left + borderL,
    fieldRect.top + borderT,
    Math.max(0, fieldRect.width - borderL - borderR - scrollbarW),
    Math.max(0, fieldRect.height - borderT - borderB)
  );
  const clipBounds = getVisibleClipBounds(el, baseBounds);

  // Measure each range individually or in a single non-overlapping pass
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const results: IssueRect[] = [];

  // Check if ranges are non-overlapping so we can render in a single fast DOM pass
  let hasOverlap = false;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start < sorted[i - 1].end) {
      hasOverlap = true;
      break;
    }
  }

  const measureSpan = (span: HTMLSpanElement, item: (typeof sorted)[number], mirrorRect: DOMRect) => {
    const clientRects = span.getClientRects();
    for (let i = 0; i < clientRects.length; i++) {
      const r = clientRects[i];
      if (r.width < 1 || r.height < 1) continue;
      const mapped = {
        left: fieldRect.left + (r.left - mirrorRect.left - el.scrollLeft) * scaleX,
        top: fieldRect.top + (r.top - mirrorRect.top - el.scrollTop) * scaleY,
        width: r.width * scaleX,
        height: r.height * scaleY,
      };
      const clipped = clipRectToBounds(mapped, clipBounds);
      if (clipped) {
        results.push({
          issueId: item.id,
          category: item.category,
          ...clipped,
        });
      }
    }
  };

  if (!hasOverlap) {
    const frag = document.createDocumentFragment();
    const spans: Array<{ span: HTMLSpanElement; item: (typeof sorted)[number] }> = [];
    let cursor = 0;

    for (const item of sorted) {
      const s = Math.max(0, Math.min(text.length, item.start));
      const e = Math.max(s, Math.min(text.length, item.end));
      if (s > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, s)));
      }
      const span = document.createElement('span');
      span.style.cssText = MIRROR_SPAN_RESET_CSS;
      span.textContent = text.slice(s, e);
      frag.appendChild(span);
      spans.push({ span, item });
      cursor = e;
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    // Trailing zero-width space preserves trailing newline layout
    frag.appendChild(document.createTextNode('\u200b'));

    mirror.textContent = '';
    mirror.appendChild(frag);
    const mirrorRect = mirror.getBoundingClientRect();

    for (const { span, item } of spans) {
      measureSpan(span, item, mirrorRect);
    }
  } else {
    // Single-pass O(N+L) elementary-segment decomposition for overlapping ranges:
    // splits text at all unique start/end boundaries so only ONE layout reflow happens!
    const pointSet = new Set<number>();
    const clamped = sorted.map((item) => ({
      item,
      s: Math.max(0, Math.min(text.length, item.start)),
      e: Math.max(0, Math.min(text.length, item.end)),
    }));
    for (const c of clamped) {
      if (c.e > c.s) {
        pointSet.add(c.s);
        pointSet.add(c.e);
      }
    }
    const points = Array.from(pointSet).sort((a, b) => a - b);
    const frag = document.createDocumentFragment();
    const segmentSpans: Array<{ span: HTMLSpanElement; owners: Array<(typeof sorted)[number]> }> = [];
    let cursor = 0;

    for (let p = 0; p < points.length - 1; p++) {
      const segStart = points[p];
      const segEnd = points[p + 1];
      if (segEnd <= segStart) continue;
      const owners = clamped
        .filter((c) => c.s <= segStart && c.e >= segEnd)
        .map((c) => c.item);
      if (owners.length === 0) continue;

      if (segStart > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, segStart)));
      }
      const span = document.createElement('span');
      span.style.cssText = MIRROR_SPAN_RESET_CSS;
      span.textContent = text.slice(segStart, segEnd);
      frag.appendChild(span);
      segmentSpans.push({ span, owners });
      cursor = segEnd;
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    frag.appendChild(document.createTextNode('\u200b'));

    mirror.textContent = '';
    mirror.appendChild(frag);
    const mirrorRect = mirror.getBoundingClientRect();

    for (const { span, owners } of segmentSpans) {
      for (const owner of owners) {
        measureSpan(span, owner, mirrorRect);
      }
    }
  }

  return results;
}

/**
 * Computes viewport-relative highlight rectangles for all issues inside an editable element
 * without mutating the target element's DOM.
 */
export function computeIssueRects(
  el: EditableElement,
  issues: TextIssue[]
): IssueRect[] {
  if (issues.length === 0 || !el.isConnected) return [];

  if (isTextInputElement(el)) {
    return measureRangesInMirror(
      el,
      issues.map(issueMark).map((iss) => ({
        id: iss.issue.id,
        category: iss.issue.category,
        start: iss.startOffset,
        end: iss.endOffset,
      }))
    );
  }

  // ContentEditable: single-pass O(N+M) Range.getClientRects() clipped by field + scrollable ancestors
  const fieldRect = getVisibleClipBounds(el, el.getBoundingClientRect());
  const results: IssueRect[] = [];
  const builtRanges = createContentEditableRanges(el, issues.map(issueMark));

  for (const { item: iss, range } of builtRanges) {
    // Never draw an underline if the DOM Range text drifted away from the issue fragment
    const rangePlain = range.toString().replace(/[\u200B-\u200D\uFEFF]/g, '');
    if (
      iss.originalFragment &&
      !textsEquivalent(rangePlain, iss.originalFragment) &&
      !textsEquivalent(rangePlain.replace(/\r?\n/g, '\n'), iss.originalFragment)
    ) {
      continue;
    }
    const clientRects = range.getClientRects();
    for (let i = 0; i < clientRects.length; i++) {
      const r = clientRects[i];
      if (r.width < 1 || r.height < 1) continue;
      const clipped = clipRectToBounds(
        { left: r.left, top: r.top, width: r.width, height: r.height },
        fieldRect
      );
      if (clipped) {
        results.push({
          issueId: iss.issue.id,
          category: iss.issue.category,
          ...clipped,
        });
      }
    }
  }

  return results;
}

export function domRectEqual(a: DOMRect | null, b: DOMRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

export function issueRectsEqual(a: IssueRect[], b: IssueRect[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ra = a[i];
    const rb = b[i];
    if (
      ra.issueId !== rb.issueId ||
      ra.category !== rb.category ||
      Math.abs(ra.left - rb.left) >= 0.5 ||
      Math.abs(ra.top - rb.top) >= 0.5 ||
      Math.abs(ra.width - rb.width) >= 0.5 ||
      Math.abs(ra.height - rb.height) >= 0.5
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Computes a viewport bounding rect for the current text selection inside an editable field.
 */
export function computeSelectionRect(
  el: EditableElement,
  startOffset: number,
  endOffset: number
): DOMRect | null {
  if (!el.isConnected) return null;

  if (isTextInputElement(el)) {
    const rects = measureRangesInMirror(el, [
      { id: 'sel', category: 'style', start: startOffset, end: endOffset },
    ]);
    if (rects.length === 0) return null;
    let minL = Infinity;
    let minT = Infinity;
    let maxR = -Infinity;
    let maxB = -Infinity;
    for (const r of rects) {
      minL = Math.min(minL, r.left);
      minT = Math.min(minT, r.top);
      maxR = Math.max(maxR, r.left + r.width);
      maxB = Math.max(maxB, r.top + r.height);
    }
    return new DOMRect(minL, minT, maxR - minL, maxB - minT);
  }

  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return rect;
    }
  }

  const range = createContentEditableRange(el, startOffset, endOffset);
  if (!range) return null;
  const r = range.getBoundingClientRect();
  return r.width > 0 || r.height > 0 ? r : null;
}

/**
 * Finds the best visual container rect for positioning the floating badge.
 * Expands only to a tight composer wrapper (e.g. chat input + send button row),
 * and never jumps up to outer form cards that contain labels or headings above the field.
 */
export function computeBadgeAnchorRect(el: EditableElement): DOMRect {
  const fieldRect = el.getBoundingClientRect();
  if (!el.isConnected) return fieldRect;

  let bestRect = fieldRect;
  let parent = getParentAcrossShadow(el);
  let depth = 0;

  while (parent && parent !== document.body && parent !== document.documentElement && depth < 3) {
    const pRect = parent.getBoundingClientRect();
    const cs = window.getComputedStyle(parent);

    // Stop if ancestor is a form card / section containing labels, headings, or large vertical padding
    if (
      pRect.top < fieldRect.top - 16 ||
      pRect.bottom > fieldRect.bottom + 48 ||
      pRect.height > fieldRect.height + 64 ||
      pRect.width > fieldRect.width + 140 ||
      parent.querySelector('label, h1, h2, h3, h4, legend') !== null
    ) {
      break;
    }

    const hasBorder =
      parseFloat(cs.borderTopWidth || '0') > 0 &&
      cs.borderTopStyle !== 'none' &&
      cs.borderTopColor !== 'rgba(0, 0, 0, 0)';
    const hasRadius = parseFloat(cs.borderTopLeftRadius || '0') >= 6;
    const hasBg =
      cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';

    if (hasBorder || (hasRadius && hasBg)) {
      bestRect = pRect;
      if (hasBorder) break;
    }

    parent = getParentAcrossShadow(parent);
    depth++;
  }

  return bestRect;
}
