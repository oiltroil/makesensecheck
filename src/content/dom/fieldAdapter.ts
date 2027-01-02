export type EditableElement = HTMLTextAreaElement | HTMLInputElement | HTMLElement;

const fieldIds = new WeakMap<HTMLElement, string>();
const originalSpellcheckAttr = new WeakMap<HTMLElement, string | null>();
let nextFieldSeq = 1;

/**
 * Temporarily suppresses native browser red wavy underlines while MakeSenseCheck is active on a field,
 * storing the original spellcheck attribute so it can be restored cleanly on detach.
 */
export function attachSpellcheckSuppression(el: EditableElement): void {
  if (!originalSpellcheckAttr.has(el)) {
    originalSpellcheckAttr.set(el, el.getAttribute('spellcheck'));
  }
  if (el.getAttribute('spellcheck') !== 'false') {
    el.setAttribute('spellcheck', 'false');
  }
}

export function restoreSpellcheckAttribute(el: EditableElement): void {
  if (!originalSpellcheckAttr.has(el)) return;
  const orig = originalSpellcheckAttr.get(el);
  originalSpellcheckAttr.delete(el);
  if (orig === null || orig === undefined) {
    el.removeAttribute('spellcheck');
  } else {
    el.setAttribute('spellcheck', orig);
  }
}

export function getFieldId(el: HTMLElement): string {
  let id = fieldIds.get(el);
  if (!id) {
    id = `msc-field-${nextFieldSeq++}`;
    fieldIds.set(el, id);
  }
  return id;
}

const EXCLUDED_INPUT_TYPES = new Set([
  'password',
  'search',
  'email',
  'number',
  'tel',
  'url',
  'hidden',
  'checkbox',
  'radio',
  'date',
  'time',
  'datetime-local',
  'month',
  'week',
  'color',
  'file',
  'range',
  'submit',
  'button',
  'reset',
]);

const EXCLUDED_ROLES = new Set(['searchbox', 'combobox', 'spinbutton', 'slider']);
const EXCLUDED_INPUTMODES = new Set(['numeric', 'decimal', 'tel', 'email', 'url', 'none']);
const EXCLUDED_AUTOCOMPLETE_RE =
  /password|one-time-code|username|email|tel|cc-|postal-code|bday|sex|address-|street-address|country/i;
const EXCLUDED_ARIA_AUTOCOMPLETE = new Set(['list', 'both', 'inline']);
const EXCLUDED_ARIA_HASPOPUP = new Set(['listbox', 'grid', 'tree', 'menu', 'dialog', 'true']);
const EXCLUDED_ENTERKEYHINTS = new Set(['search', 'go']);
const UTILITY_INPUT_HINT_RE =
  /\b(search|query|filter|login|username|otp|pin|sms|promo|coupon|captcha|postcode|zip|phone|email|cvv|cvc|iban|snils|passport|token|secret|apikey|api_key|api-key|origin|destination|departure|arrival|airport|city|region|location|address|geosuggest|suggest|autocomplete|typeahead|datepicker|calendar|flight|hotel|passenger|route|station|metro|finder|lookup)\b|поиск|логин|парол|промокод|капч|код\s+подтвержд|номер\s+карты|секретн|откуда|куда|город|регион|адрес|метро|аэропорт|станци|вокзал|маршрут|найти|искать|когда|обратно|вылет|прил[ёе]т|заезд|выезд|пассажир|фильтр/i;
const SENSITIVE_TEXTAREA_HINT_RE =
  /\b(password|passwd|secret|private[_-]?key|ssh[_-]?key|api[_-]?key|access[_-]?token|auth[_-]?token|jwt|cvv|cvc)\b|парол|приватн\w*\s+ключ|секретн\w*\s+ключ/i;
const CODE_EDITOR_SELECTOR =
  '.cm-editor, .CodeMirror, .monaco-editor, .ace_editor, .prism-editor, pre, code';

function getDeepActiveElement(doc: Document): Element | null {
  let active: Element | null = doc.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

function isUtilityOrCodeField(el: Element): boolean {
  if (el.getAttribute('data-msc-ignore') === 'true') return true;
  if (el.closest(CODE_EDITOR_SELECTOR)) return true;

  const role = (el.getAttribute('role') || '').toLowerCase();
  if (EXCLUDED_ROLES.has(role)) return true;

  const inputMode = (el.getAttribute('inputmode') || '').toLowerCase();
  if (EXCLUDED_INPUTMODES.has(inputMode)) return true;

  const autocomplete = el.getAttribute('autocomplete') || '';
  if (autocomplete && EXCLUDED_AUTOCOMPLETE_RE.test(autocomplete)) return true;

  // For single-line <input>, skip search / combobox / travel / region / datepicker / login / OTP / promo / spellcheck="false" utility boxes
  // (ignoring spellcheck="false" that MakeSenseCheck itself applied while active).
  if (el instanceof HTMLInputElement) {
    if (el.getAttribute('spellcheck') === 'false' && !originalSpellcheckAttr.has(el)) return true;
    if (el.hasAttribute('list')) return true;
    if (el.closest('[role="search"], [role="combobox"]')) return true;

    const ariaAuto = (el.getAttribute('aria-autocomplete') || '').toLowerCase();
    if (EXCLUDED_ARIA_AUTOCOMPLETE.has(ariaAuto)) return true;

    const ariaPopup = (el.getAttribute('aria-haspopup') || '').toLowerCase();
    if (EXCLUDED_ARIA_HASPOPUP.has(ariaPopup)) return true;

    const enterKeyHint = (el.getAttribute('enterkeyhint') || '').toLowerCase();
    if (EXCLUDED_ENTERKEYHINTS.has(enterKeyHint)) return true;

    const hintText = [
      el.name,
      el.id,
      el.placeholder,
      el.getAttribute('aria-label') || '',
      el.getAttribute('data-test-id') || '',
      el.getAttribute('data-testid') || '',
    ].join(' ');
    if (hintText && UTILITY_INPUT_HINT_RE.test(hintText)) return true;
  }

  // For <textarea>, skip explicit secret / private-key / API-token inputs so keys never leave the page
  if (el instanceof HTMLTextAreaElement) {
    const taHint = [el.name, el.id, el.getAttribute('aria-label') || ''].join(' ');
    if (taHint && SENSITIVE_TEXTAREA_HINT_RE.test(taHint)) return true;
  }

  return false;
}

export function isTextInputElement(
  el: Element | null
): el is HTMLTextAreaElement | HTMLInputElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled;
  }
  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    return !EXCLUDED_INPUT_TYPES.has(type) && !el.readOnly && !el.disabled;
  }
  return false;
}

export function resolveEditableTarget(node: EventTarget | null): EditableElement | null {
  if (!(node instanceof Element)) return null;

  // Never attach to MakeSenseCheck's own Shadow DOM host or anything inside it
  if (node.id === 'msc-shadow-host' || node.closest('#msc-shadow-host')) {
    return null;
  }
  const rootNode = node.getRootNode?.();
  if (
    rootNode instanceof ShadowRoot &&
    rootNode.host instanceof Element &&
    rootNode.host.id === 'msc-shadow-host'
  ) {
    return null;
  }

  if (isTextInputElement(node)) {
    if (isUtilityOrCodeField(node)) return null;
    const rect = node.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 20) return null;
    return node;
  }

  // Walk up to the outermost contenteditable root
  if (node instanceof HTMLElement && node.isContentEditable) {
    let root: HTMLElement = node;
    while (root.parentElement && root.parentElement.isContentEditable) {
      root = root.parentElement;
    }
    if (isUtilityOrCodeField(root)) return null;
    const rect = root.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 20) return null;
    return root;
  }

  return null;
}

interface TextSegmentNode {
  node: Node;
  isText: boolean;
  start: number;
  end: number;
  domStart: number;
  domEnd: number;
  text: string;
}

const ZERO_WIDTH_STRIP_RE = /[\u200B-\u200D\uFEFF]/g;

function stripZeroWidth(str: string): string {
  return str.replace(ZERO_WIDTH_STRIP_RE, '');
}

export function textsEquivalent(a: string, b: string): boolean {
  return a === b || a.replace(/\u00A0/g, ' ') === b.replace(/\u00A0/g, ' ');
}

function isSameFormattingTextRange(r: Range): boolean {
  if (r.startContainer === r.endContainer) return true;
  if (
    r.startContainer.nodeType === Node.TEXT_NODE &&
    r.endContainer.nodeType === Node.TEXT_NODE &&
    r.startContainer.parentNode &&
    r.startContainer.parentNode === r.endContainer.parentNode
  ) {
    let cur: Node | null = r.startContainer.nextSibling;
    while (cur && cur !== r.endContainer) {
      if (cur.nodeType !== Node.TEXT_NODE) return false;
      cur = cur.nextSibling;
    }
    return cur === r.endContainer;
  }
  return false;
}

function isSameDomRange(a: Range, b: Range): boolean {
  if (a === b) return true;
  try {
    return (
      a.compareBoundaryPoints(Range.START_TO_START, b) === 0 &&
      a.compareBoundaryPoints(Range.END_TO_END, b) === 0
    );
  } catch {
    return (
      a.startContainer === b.startContainer &&
      a.startOffset === b.startOffset &&
      a.endContainer === b.endContainer &&
      a.endOffset === b.endOffset
    );
  }
}

const BLOCK_TAGS = new Set([
  'DIV',
  'P',
  'LI',
  'BLOCKQUOTE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'PRE',
  'TR',
]);

/**
 * Walks a contenteditable element and returns an ordered list of text/newline segments
 * with exact character offsets matching DOM nodes.
 */
export function walkContentEditableSegments(root: HTMLElement): {
  fullText: string;
  segments: TextSegmentNode[];
} {
  const segments: TextSegmentNode[] = [];
  let offset = 0;

  const pushText = (node: Node, str: string, isText: boolean, domStart = 0, domEnd = 0) => {
    if (!str) return;
    segments.push({
      node,
      isText,
      start: offset,
      end: offset + str.length,
      domStart,
      domEnd,
      text: str,
    });
    offset += str.length;
  };

  const pushVisibleTextRuns = (textNode: Node, raw: string) => {
    if (!raw) return;
    if (!/[\u200B-\u200D\uFEFF]/.test(raw)) {
      pushText(textNode, raw, true, 0, raw.length);
      return;
    }
    let runStart = -1;
    for (let i = 0; i < raw.length; i++) {
      const code = raw.charCodeAt(i);
      const isZeroWidth = code === 0x200b || code === 0x200c || code === 0x200d || code === 0xfeff;
      if (isZeroWidth) {
        if (runStart !== -1) {
          pushText(textNode, raw.slice(runStart, i), true, runStart, i);
          runStart = -1;
        }
      } else if (runStart === -1) {
        runStart = i;
      }
    }
    if (runStart !== -1) {
      pushText(textNode, raw.slice(runStart), true, runStart, raw.length);
    }
  };

  const traverse = (el: Node) => {
    const children = el.childNodes;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.nodeType === Node.TEXT_NODE) {
        const val = child.nodeValue ?? '';
        pushVisibleTextRuns(child, val);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const htmlEl = child as HTMLElement;
        const tag = htmlEl.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE') {
          continue;
        }
        // Represent non-editable inline mentions / pills / chips (Telegram, Slack, Notion, VK)
        // with U+FFFC (Object Replacement Character) as a non-text sentinel so adjacent spaces
        // never collapse into false double-space issues and mentions are never accidentally deleted.
        if (htmlEl.getAttribute('contenteditable')?.toLowerCase() === 'false' ||
            tag === 'IMG' || tag === 'IFRAME' || tag === 'VIDEO' || tag === 'AUDIO') {
          pushText(child, '\uFFFC', false);
          continue;
        }
        if (tag === 'BR') {
          // Avoid duplicating \n for empty <p><br></p> or <div><br></div> placeholder breaks
          const parentEl = el instanceof HTMLElement ? el : null;
          const isSolePlaceholderBr =
            parentEl &&
            BLOCK_TAGS.has(parentEl.tagName) &&
            children.length === 1 &&
            segments[segments.length - 1]?.text === '\n';
          if (!isSolePlaceholderBr) {
            pushText(child, '\n', false);
          }
        } else {
          const isBlock = BLOCK_TAGS.has(tag);
          if (isBlock && offset > 0 && segments[segments.length - 1]?.text !== '\n') {
            pushText(child, '\n', false);
          }
          traverse(child);
          if (isBlock && offset > 0 && i < children.length - 1) {
            if (segments[segments.length - 1]?.text !== '\n') {
              pushText(child, '\n', false);
            }
          }
        }
      }
    }
  };

  traverse(root);
  const fullText = segments.map((s) => s.text).join('');
  return { fullText, segments };
}

export function getFieldText(el: EditableElement): string {
  if (isTextInputElement(el)) {
    return el.value;
  }
  return walkContentEditableSegments(el).fullText;
}

function buildRangeFromSegments(
  segments: TextSegmentNode[],
  startOffset: number,
  endOffset: number,
  doc: Document = document
): Range | null {
  if (startOffset < 0 || !Number.isInteger(startOffset) || !Number.isInteger(endOffset) ||
      endOffset < startOffset || !segments.length || endOffset > segments[segments.length - 1].end) {
    return null;
  }

  // Seek the first candidate in the sorted runs. Include a preceding node for a collapsed caret.
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (segments[mid].end < startOffset) low = mid + 1;
    else high = mid;
  }

  let startNode: Node | null = null;
  let startLocal = 0;
  let endNode: Node | null = null;
  let endLocal = 0;
  const isCollapsed = startOffset === endOffset;

  for (let i = low; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.start > endOffset) break;
    if (!seg.isText) {
      if (seg.text === '\uFFFC' && seg.start < endOffset && seg.end > startOffset) return null;
      continue;
    }

    // Strict startOffset < seg.end for non-empty ranges so a boundary between two text nodes
    // anchors at the start of the NEXT text node instead of the trailing end of the previous one.
    if (
      !startNode &&
      startOffset >= seg.start &&
      (isCollapsed ? startOffset <= seg.end : startOffset < seg.end)
    ) {
      startNode = seg.node;
      startLocal = Math.min(seg.domEnd, Math.max(seg.domStart, seg.domStart + (startOffset - seg.start)));
    }
    if (
      (isCollapsed ? endOffset >= seg.start : endOffset > seg.start) &&
      endOffset <= seg.end
    ) {
      endNode = seg.node;
      endLocal = Math.min(seg.domEnd, Math.max(seg.domStart, seg.domStart + (endOffset - seg.start)));
      if (startNode) break;
    }
  }

  // Fallback if start or end landed on a synthetic newline boundary
  if (!startNode) {
    const afterSeg = segments.find((s) => s.isText && s.end > startOffset)
      ?? segments.find((s) => s.isText && s.end >= startOffset);
    if (afterSeg) {
      startNode = afterSeg.node;
      startLocal = Math.min(
        afterSeg.domEnd,
        Math.max(afterSeg.domStart, afterSeg.domStart + Math.max(0, startOffset - afterSeg.start))
      );
    }
  }
  if (!endNode) {
    for (let i = segments.length - 1; i >= 0; i--) {
      const s = segments[i];
      if (s.isText && s.start <= endOffset) {
        endNode = s.node;
        endLocal = Math.min(
          s.domEnd,
          Math.max(s.domStart, s.domStart + Math.max(0, endOffset - s.start))
        );
        break;
      }
    }
  }

  if (!startNode || !endNode) return null;

  try {
    const range = doc.createRange();
    const maxStart = startNode.nodeValue?.length ?? startLocal;
    const maxEnd = endNode.nodeValue?.length ?? endLocal;
    range.setStart(startNode, Math.min(maxStart, Math.max(0, startLocal)));
    range.setEnd(endNode, Math.min(maxEnd, Math.max(0, endLocal)));
    return range;
  } catch {
    return null;
  }
}

/**
 * Creates a DOM Range inside a contenteditable element for [startOffset, endOffset].
 */
export function createContentEditableRange(
  root: HTMLElement,
  startOffset: number,
  endOffset: number
): Range | null {
  const { segments } = walkContentEditableSegments(root);
  return buildRangeFromSegments(segments, startOffset, endOffset, root.ownerDocument || document);
}

/**
 * Shared traversal plus binary search per span for multiple spans inside a contenteditable element.
 * Avoids walking the DOM repeatedly for each issue on scroll/resize.
 */
export function createContentEditableRanges<T extends { startOffset: number; endOffset: number }>(
  root: HTMLElement,
  items: T[]
): Array<{ item: T; range: Range }> {
  if (items.length === 0) return [];
  const { segments } = walkContentEditableSegments(root);
  if (segments.length === 0) return [];

  const doc = root.ownerDocument || document;
  const result: Array<{ item: T; range: Range }> = [];
  for (const item of items) {
    const range = buildRangeFromSegments(segments, item.startOffset, item.endOffset, doc);
    if (range) {
      result.push({ item, range });
    }
  }
  return result;
}

export interface FieldSelectionInfo {
  start: number;
  end: number;
  text: string;
}

export function getFieldSelection(el: EditableElement): FieldSelectionInfo | null {
  if (isTextInputElement(el)) {
    const doc = el.ownerDocument || document;
    if (getDeepActiveElement(doc) !== el) return null;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end <= start) return null;
    return {
      start,
      end,
      text: el.value.slice(start, end),
    };
  }

  const doc = el.ownerDocument || document;
  const win = doc.defaultView || window;
  const sel = win.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) {
    return null;
  }

  const { segments, fullText } = walkContentEditableSegments(el);
  let start = -1;
  let end = -1;

  for (const seg of segments) {
    if (!seg.isText) continue;
    if (
      seg.node === range.startContainer &&
      range.startOffset >= seg.domStart &&
      range.startOffset <= seg.domEnd
    ) {
      start = seg.start + (range.startOffset - seg.domStart);
    }
    if (
      seg.node === range.endContainer &&
      range.endOffset >= seg.domStart &&
      range.endOffset <= seg.domEnd
    ) {
      end = seg.start + (range.endOffset - seg.domStart);
    }
  }

  if (start === -1 || end === -1 || end <= start) {
    const selectedText = stripZeroWidth(sel.toString());
    if (!selectedText.trim()) return null;

    // Estimate approximate logical offset of range.startContainer so duplicate words pick the right occurrence
    let approxOffset = 0;
    for (const seg of segments) {
      if (seg.node === range.startContainer) {
        approxOffset = seg.start;
        break;
      }
      if (typeof seg.node.compareDocumentPosition === 'function') {
        const rel = seg.node.compareDocumentPosition(range.startContainer);
        if (rel & Node.DOCUMENT_POSITION_FOLLOWING) {
          approxOffset = seg.end;
        }
      }
    }

    let bestIdx = -1;
    let bestDist = Infinity;
    let pos = 0;
    while (pos <= fullText.length) {
      const found = fullText.indexOf(selectedText, pos);
      if (found === -1) break;
      const dist = Math.abs(found - approxOffset);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = found;
      }
      pos = found + 1;
    }
    if (bestIdx === -1) return null;
    return { start: bestIdx, end: bestIdx + selectedText.length, text: selectedText };
  }

  return {
    start,
    end,
    text: fullText.slice(start, end),
  };
}

/**
 * Verifies that [startOffset, endOffset] still points to expectedOriginal in currentText.
 * If the user typed a few characters while the popover was open, only relocates an unambiguous
 * exact match within ±48 characters; returns null rather than corrupting an unrelated word.
 */
export function resolveSafeRange(
  currentText: string,
  startOffset: number,
  endOffset: number,
  expectedOriginal?: string
): [number, number] | null {
  if (startOffset < 0 || endOffset < startOffset) return null;
  if (!Number.isInteger(startOffset) || !Number.isInteger(endOffset)) return null;
  if (expectedOriginal === '') return startOffset === endOffset && startOffset <= currentText.length
    ? [startOffset, endOffset] : null;
  if (expectedOriginal === undefined) {
    return endOffset <= currentText.length ? [startOffset, endOffset] : null;
  }
  if (
    endOffset <= currentText.length &&
    currentText.slice(startOffset, endOffset) === expectedOriginal
  ) {
    return [startOffset, endOffset];
  }

  const windowStart = Math.max(0, startOffset - 48);
  const windowEnd = Math.min(currentText.length, endOffset + 48);
  const slice = currentText.slice(windowStart, windowEnd);

  const found = slice.indexOf(expectedOriginal);
  if (found < 0 || slice.indexOf(expectedOriginal, found + 1) !== -1) return null;
  const start = windowStart + found;
  return [start, start + expectedOriginal.length];
}

export interface ReplaceTextOptions {
  allowDirectDomFallback?: boolean;
}

function dispatchMainWorldBridge(
  el: HTMLElement,
  mode: 'api' | 'beforeinput' | 'events',
  replacement: string,
  originalText: string,
  startOffset: number,
  endOffset: number
): { responded: boolean; handled: boolean } {
  const doc = el.ownerDocument || document;
  const requestId = `msc-br-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let responded = false;
  let handled = false;
  const onResult = (rawEv: Event) => {
    const ev = rawEv as CustomEvent<{ requestId?: string; ok?: boolean }>;
    if (ev.detail?.requestId === requestId) {
      responded = true;
      handled = Boolean(ev.detail.ok);
    }
  };
  doc.addEventListener('msc:main-replace-result', onResult);
  try {
    el.dispatchEvent(
      new CustomEvent('msc:main-replace', {
        bubbles: true,
        composed: true,
        detail: {
          requestId,
          mode,
          replacement,
          originalText,
          startOffset,
          endOffset,
        },
      })
    );
  } catch {
    handled = false;
  } finally {
    doc.removeEventListener('msc:main-replace-result', onResult);
  }
  return { responded, handled };
}

type ReplacementStatus =
  | { status: 'applied' }
  | { status: 'rejected' }
  | { status: 'pending'; expectedText: string };

function waitForAsyncEditorCommit(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => window.setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Safely replaces text in <textarea>, <input>, or [contenteditable="true"]
 * while triggering native React/Vue/Angular events and preserving cursor position.
 */
export function replaceTextRange(
  el: EditableElement,
  startOffset: number,
  endOffset: number,
  replacement: string,
  options: ReplaceTextOptions = {}
): boolean {
  if (!el.isConnected || resolveEditableTarget(el) !== el ||
      !Number.isInteger(startOffset) || !Number.isInteger(endOffset)) return false;
  const saved = captureEditorSelection(el);
  const x = el.scrollLeft;
  const y = el.scrollTop;
  const outcome = performReplacement(el, startOffset, endOffset, replacement, options);
  const replaced = outcome.status === 'applied';
  if (el.isConnected) {
    restoreEditorSelection(el, saved && replaced
      ? mapEditorSelection(saved, startOffset, endOffset, replacement.length)
      : saved);
    el.scrollLeft = x;
    el.scrollTop = y;
  }
  return replaced;
}

/**
 * Async-aware version of replaceTextRange for editors (Lexical, Slate/React) that handle
 * cancelable beforeinput synchronously but commit DOM mutations in the following microtask/frame.
 */
export async function replaceTextRangeAsync(
  el: EditableElement,
  startOffset: number,
  endOffset: number,
  replacement: string,
  options: ReplaceTextOptions = {}
): Promise<boolean> {
  if (!el.isConnected || resolveEditableTarget(el) !== el ||
      !Number.isInteger(startOffset) || !Number.isInteger(endOffset)) return false;
  const saved = captureEditorSelection(el);
  const x = el.scrollLeft;
  const y = el.scrollTop;
  const outcome = performReplacement(el, startOffset, endOffset, replacement, options);
  let replaced = outcome.status === 'applied';
  if (outcome.status === 'pending') {
    await waitForAsyncEditorCommit();
    replaced = el.isConnected && textsEquivalent(getFieldText(el), outcome.expectedText);
    if (!replaced && el.isConnected) {
      await new Promise<void>((resolve) => setTimeout(resolve, 40));
      replaced = el.isConnected && textsEquivalent(getFieldText(el), outcome.expectedText);
    }
  }
  if (el.isConnected) {
    restoreEditorSelection(el, saved && replaced
      ? mapEditorSelection(saved, startOffset, endOffset, replacement.length)
      : saved);
    el.scrollLeft = x;
    el.scrollTop = y;
  }
  return replaced;
}

function performReplacement(
  el: EditableElement,
  startOffset: number,
  endOffset: number,
  replacement: string,
  options: ReplaceTextOptions
): ReplacementStatus {
  const allowDirectDomFallback = options.allowDirectDomFallback ?? true;
  if (isTextInputElement(el)) {
    const prevValue = el.value;
    if (startOffset < 0 || endOffset > prevValue.length || endOffset < startOffset) {
      return { status: 'rejected' };
    }

    el.focus({ preventScroll: true });
    if (!el.isConnected || el.value !== prevValue || !isTextInputElement(el)) return { status: 'rejected' };

    const nextValue =
      prevValue.slice(0, startOffset) + replacement + prevValue.slice(endOffset);
    if (nextValue === prevValue) return { status: 'applied' };
    if ((el.maxLength >= 0 && nextValue.length > el.maxLength) ||
        (el instanceof HTMLInputElement && /[\r\n]/.test(replacement))) return { status: 'rejected' };

    // Respect application validators even when Chromium execCommand omits beforeinput.
    const doc = el.ownerDocument || document;
    el.setSelectionRange(startOffset, endOffset);
    const accepted = el.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true,
      composed: true,
      cancelable: true,
      inputType: 'insertReplacementText',
      data: replacement,
    }));
    if (!accepted || el.value !== prevValue || !el.isConnected || !isTextInputElement(el) ||
        !el.matches(':focus') || el.selectionStart !== startOffset || el.selectionEnd !== endOffset) {
      return el.isConnected && el.value === nextValue ? { status: 'applied' } : { status: 'rejected' };
    }

    try {
      doc.execCommand('insertText', false, replacement);
    } catch {
      // The application accepted the change; the native setter is available as fallback.
    }
    if (el.value !== nextValue) {
      if (el.value !== prevValue || !el.isConnected || !isTextInputElement(el)) return { status: 'rejected' };
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeSetter) {
        nativeSetter.call(el, nextValue);
      } else {
        el.value = nextValue;
      }

      try {
        el.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            cancelable: false,
            inputType: 'insertReplacementText',
            data: replacement,
          })
        );
      } catch {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.isConnected && el.value === nextValue ? { status: 'applied' } : { status: 'rejected' };
  }

  // ContentEditable replacement (hardened for Lexical, Slate, ProseMirror, TipTap, Draft.js, Gmail, Telegram Web, UseDesk)
  const doc = el.ownerDocument || document;
  const win = doc.defaultView || window;
  const beforeText = getFieldText(el);
  if (startOffset < 0 || endOffset > beforeText.length || endOffset < startOffset) {
    return { status: 'rejected' };
  }
  let targetSlice = beforeText.slice(startOffset, endOffset);
  let range = targetSlice.includes('\uFFFC')
    ? null
    : createContentEditableRange(el, startOffset, endOffset);
  // Limit changes spanning markup, split nodes, or unchanged \uFFFC chips to the actual difference.
  // Never flatten mixed styles or touch non-editable inline chips/attachments (\uFFFC).
  if (
    targetSlice.includes('\uFFFC') ||
    !range ||
    !isSameFormattingTextRange(range) ||
    !textsEquivalent(stripZeroWidth(range.toString()), targetSlice)
  ) {
    let prefix = 0;
    for (const cp of targetSlice) {
      if (!replacement.startsWith(cp, prefix)) break;
      prefix += cp.length;
    }
    let suffix = 0;
    for (const cp of [...targetSlice.slice(prefix)].reverse()) {
      if (replacement.length - prefix - suffix < cp.length ||
          !replacement.endsWith(cp, replacement.length - suffix)) break;
      suffix += cp.length;
    }
    replacement = replacement.slice(prefix, replacement.length - suffix);
    startOffset += prefix;
    endOffset -= suffix;
    targetSlice = beforeText.slice(startOffset, endOffset);
    if (targetSlice.includes('\uFFFC')) {
      return { status: 'rejected' };
    }
    range = createContentEditableRange(el, startOffset, endOffset);
    if (
      !range ||
      !isSameFormattingTextRange(range) ||
      !textsEquivalent(stripZeroWidth(range.toString()), targetSlice)
    ) {
      return { status: 'rejected' };
    }
  }

  const rangeMatchesTarget = (candidate: Range | null): boolean => {
    if (!candidate || !el.isConnected || !el.isContentEditable ||
        !textsEquivalent(getFieldText(el), beforeText) || !el.contains(candidate.commonAncestorContainer)) return false;
    const plain = stripZeroWidth(candidate.toString());
    return textsEquivalent(plain, targetSlice) || textsEquivalent(plain.replace(/\r?\n/g, '\n'), targetSlice);
  };

  // Hard integrity guard: verify the DOM Range text matches the exact logical slice before mutating!
  // Prevents slicing the wrong characters in ProseMirror/TipTap when DOM nodes have zero-width chars or inline wrappers.
  if (!rangeMatchesTarget(range)) {
    return { status: 'rejected' };
  }

  const expectedText =
    beforeText.slice(0, startOffset) + replacement + beforeText.slice(endOffset);
  if (beforeText === expectedText) return { status: 'applied' };

  const verifyApplied = () => el.isConnected && textsEquivalent(getFieldText(el), expectedText);
  const finishHandled = (): ReplacementStatus =>
    verifyApplied()
      ? { status: 'applied' }
      : textsEquivalent(getFieldText(el), beforeText)
        ? { status: 'pending', expectedText }
        : { status: 'rejected' };

  const selectRangeAndNotify = (r: Range) => {
    el.focus({ preventScroll: true });
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(r);
    }
    try {
      doc.dispatchEvent(new Event('selectionchange'));
    } catch {
      // Ignore
    }
    if (!sel || sel.rangeCount !== 1) return false;
    const activeRange = sel.getRangeAt(0);
    return isSameDomRange(activeRange, r) && rangeMatchesTarget(activeRange);
  };

  const getDispatchTarget = (r: Range): Element =>
    r.startContainer.nodeType === Node.ELEMENT_NODE
      ? (r.startContainer as Element)
      : (r.startContainer.parentElement ?? el);

  const buildTargetRanges = (r: Range): StaticRange[] => {
    try {
      if (typeof StaticRange === 'function') {
        return [
          new StaticRange({
            startContainer: r.startContainer,
            startOffset: r.startOffset,
            endContainer: r.endContainer,
            endOffset: r.endOffset,
          }),
        ];
      }
    } catch {
      // Ignore if StaticRange unavailable
    }
    return [];
  };

  const sel = win.getSelection();
  if (!selectRangeAndNotify(range)) return { status: 'rejected' };

  // Stage 0: MAIN-world native editor API bridge (CKEditor 5, Quill, ProseMirror/TipTap, TinyMCE, CKEditor 4, Froala).
  // Uses the editor's official model/transaction API directly so strict WYSIWYG editors never revert DOM changes.
  let replaced = false;
  if (dispatchMainWorldBridge(el, 'api', replacement, targetSlice, startOffset, endOffset).handled ||
      !textsEquivalent(getFieldText(el), beforeText)) return finishHandled();

  // Stage 1: For strict Lexical, Slate, Notion, and custom editors that rely on beforeinput + getTargetRanges().
  // Try MAIN-world beforeinput first so Chrome does NOT strip StaticRange targetRanges / DataTransfer across worlds.
  let bridgeHandledBeforeInput = false;
  if (!replaced) {
    const retryRange = createContentEditableRange(el, startOffset, endOffset);
    if (!rangeMatchesTarget(retryRange)) {
      return { status: 'rejected' };
    }
    if (!selectRangeAndNotify(retryRange!)) return { status: 'rejected' };
    const bridgeRes = dispatchMainWorldBridge(
      el,
      'beforeinput',
      replacement,
      targetSlice,
      startOffset,
      endOffset
    );
    bridgeHandledBeforeInput = bridgeRes.responded;
    if (bridgeRes.handled || !textsEquivalent(getFieldText(el), beforeText)) {
      return finishHandled();
    }
  }

  // Stage 1b: Isolated-world beforeinput fallback (when MAIN-world bridge is unavailable, e.g. unit/jsdom tests).
  if (!replaced && !bridgeHandledBeforeInput) {
    for (const inputType of ['insertText', 'insertReplacementText'] as const) {
      const retryRange = createContentEditableRange(el, startOffset, endOffset);
      if (!rangeMatchesTarget(retryRange)) {
        return { status: 'rejected' };
      }
      if (!selectRangeAndNotify(retryRange!)) return { status: 'rejected' };
      const targetEl = getDispatchTarget(retryRange!);
      try {
        const dt = typeof DataTransfer === 'function' ? new DataTransfer() : undefined;
        if (dt) {
          dt.setData('text/plain', replacement);
        }
        const beforeInputEv = new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          composed: true,
          inputType,
          data: replacement,
          dataTransfer: inputType === 'insertReplacementText' ? dt : undefined,
          targetRanges: buildTargetRanges(retryRange!),
        });
        if (!targetEl.dispatchEvent(beforeInputEv)) return finishHandled();
        replaced = verifyApplied();
        if (replaced) break;
      } catch {
        replaced = false;
      }
    }
  }

  // Stage 2: Let Chromium maintain the native undo transaction after validators accepted the edit.
  if (!replaced) {
    const nativeRange = createContentEditableRange(el, startOffset, endOffset);
    if (!nativeRange || !selectRangeAndNotify(nativeRange)) return { status: 'rejected' };
    try {
      if (replacement === '' && targetSlice.length > 0) {
        doc.execCommand('delete', false);
      } else {
        doc.execCommand('insertText', false, replacement);
      }
      replaced = verifyApplied();
    } catch {
      replaced = false;
    }
  }

  // Stage 3: Synthetic plain-text ClipboardEvent('paste') — widely supported by CKEditor 5, Slate, Lexical, Discord, Notion.
  if (!replaced) {
    const retryRange = createContentEditableRange(el, startOffset, endOffset);
    if (!rangeMatchesTarget(retryRange)) {
      return { status: 'rejected' };
    }
    if (!selectRangeAndNotify(retryRange!)) return { status: 'rejected' };
    const targetEl = getDispatchTarget(retryRange!);
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', replacement);
      const pasteEv = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        composed: true,
        clipboardData: dt,
      });
      if (!targetEl.dispatchEvent(pasteEv)) return finishHandled();
      replaced = verifyApplied();
    } catch {
      replaced = false;
    }
  }

  // Stage 3b: MAIN-world ClipboardEvent('paste') / InputEvent('beforeinput') / TextEvent('textInput')
  // (DataTransfer & StaticRange created in MAIN world are never stripped by Chrome's Isolated World boundary!)
  if (!replaced) {
    const retryRange = createContentEditableRange(el, startOffset, endOffset);
    if (retryRange && rangeMatchesTarget(retryRange)) {
      if (!selectRangeAndNotify(retryRange)) return { status: 'rejected' };
      if (dispatchMainWorldBridge(el, 'events', replacement, targetSlice, startOffset, endOffset).handled) {
        return finishHandled();
      }
    }
  }

  // Stage 4: Last-resort direct DOM mutation for plain contenteditable divs (only if allowed and Range still matches!)
  if (!replaced && allowDirectDomFallback) {
    const fallbackRange = createContentEditableRange(el, startOffset, endOffset);
    if (!fallbackRange || !rangeMatchesTarget(fallbackRange)) {
      return { status: 'rejected' };
    }
    fallbackRange.deleteContents();
    const textNode = doc.createTextNode(replacement);
    fallbackRange.insertNode(textNode);
    if (sel) {
      const afterRange = doc.createRange();
      afterRange.setStartAfter(textNode);
      afterRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(afterRange);
    }
    try {
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: false,
          inputType: 'insertReplacementText',
          data: replacement,
        })
      );
    } catch {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    replaced = verifyApplied();
  }

  return replaced ? { status: 'applied' } : { status: 'rejected' };
}

export interface EditorSelection {
  start: number;
  end: number;
  direction: 'forward' | 'backward' | 'none';
}

export function mapEditorSelection(
  selection: EditorSelection, start: number, end: number, replacementLength: number
): EditorSelection {
  const map = (pos: number) => {
    if (pos < start || (pos === start && start < end)) return pos;
    if (pos >= end) return pos + replacementLength - (end - start);
    return start + replacementLength;
  };
  return { start: map(selection.start), end: map(selection.end), direction: selection.direction };
}

export function captureEditorSelection(el: EditableElement): EditorSelection | undefined {
  if (isTextInputElement(el)) {
    return {
      start: el.selectionStart ?? 0,
      end: el.selectionEnd ?? 0,
      direction: el.selectionDirection ?? 'none',
    };
  }
  const sel = el.ownerDocument.getSelection();
  if (!sel?.rangeCount || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return;
  const range = sel.getRangeAt(0);
  const { segments } = walkContentEditableSegments(el);
  function offset(node: Node, pos: number) {
    const segment = segments.find(s => s.node === node && s.isText && s.domStart <= pos && s.domEnd >= pos);
    if (segment) return segment.start + pos - segment.domStart;
  }
  const start = offset(range.startContainer, range.startOffset);
  const end = offset(range.endContainer, range.endOffset);
  if (start === undefined || end === undefined) return;
  const backward = sel.anchorNode === range.endContainer && sel.anchorOffset === range.endOffset;
  return { start, end, direction: backward ? 'backward' : 'forward' };
}

export function restoreEditorSelection(el: EditableElement, saved?: EditorSelection) {
  if (!saved || !el.isConnected) return;
  try {
    if (isTextInputElement(el)) {
      el.setSelectionRange(saved.start, saved.end, saved.direction);
      return;
    }
    const range = createContentEditableRange(el, saved.start, saved.end);
    if (!range) return;
    const sel = el.ownerDocument.getSelection();
    if (saved.direction === 'backward') {
      sel?.setBaseAndExtent(range.endContainer, range.endOffset, range.startContainer, range.startOffset);
    } else {
      sel?.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
    }
  } catch {
    // Reactive editor replaced a node. Never attempt to repair selection by rewriting its DOM.
  }
}
