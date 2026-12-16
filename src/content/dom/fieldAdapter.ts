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
  /password|one-time-code|username|email|tel|cc-|postal-code|bday|sex/i;
const UTILITY_INPUT_HINT_RE =
  /\b(search|query|filter|login|username|otp|pin|sms|promo|coupon|captcha|postcode|zip|phone|email|cvv|cvc|iban|snils|passport|token|secret|apikey|api_key|api-key)\b|поиск|логин|парол|промокод|капч|код\s+подтвержд|номер\s+карты|секретн/i;
const SENSITIVE_TEXTAREA_HINT_RE =
  /\b(password|passwd|secret|private[_-]?key|ssh[_-]?key|api[_-]?key|access[_-]?token|auth[_-]?token|jwt|cvv|cvc)\b|парол|приватн\w*\s+ключ|секретн\w*\s+ключ/i;
const CODE_EDITOR_SELECTOR =
  '.cm-editor, .CodeMirror, .monaco-editor, .ace_editor, .prism-editor, pre, code';

function isUtilityOrCodeField(el: Element): boolean {
  if (el.getAttribute('data-msc-ignore') === 'true') return true;
  if (el.closest(CODE_EDITOR_SELECTOR)) return true;

  const role = (el.getAttribute('role') || '').toLowerCase();
  if (EXCLUDED_ROLES.has(role)) return true;

  const inputMode = (el.getAttribute('inputmode') || '').toLowerCase();
  if (EXCLUDED_INPUTMODES.has(inputMode)) return true;

  const autocomplete = el.getAttribute('autocomplete') || '';
  if (autocomplete && EXCLUDED_AUTOCOMPLETE_RE.test(autocomplete)) return true;

  // For single-line <input>, skip search / login / OTP / promo / spellcheck="false" utility boxes
  // (ignoring spellcheck="false" that MakeSenseCheck itself applied while active).
  if (el instanceof HTMLInputElement) {
    if (el.getAttribute('spellcheck') === 'false' && !originalSpellcheckAttr.has(el)) return true;
    const hintText = [
      el.name,
      el.id,
      el.placeholder,
      el.getAttribute('aria-label') || '',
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
        if (htmlEl.getAttribute('contenteditable') === 'false') {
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
  if (endOffset < startOffset || segments.length === 0) return null;

  // Never create a DOM Range spanning a non-editable inline mention / chip sentinel (U+FFFC)
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg.isText && seg.text === '\uFFFC' && seg.start < endOffset && seg.end > startOffset) {
      return null;
    }
  }

  let startNode: Node | null = null;
  let startLocal = 0;
  let endNode: Node | null = null;
  let endLocal = 0;
  const isCollapsed = startOffset === endOffset;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg.isText) continue;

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
  if (endOffset < startOffset) return null;
  const { segments } = walkContentEditableSegments(root);
  return buildRangeFromSegments(segments, startOffset, endOffset, root.ownerDocument || document);
}

/**
 * Single-pass O(N+M) Range builder for multiple spans inside a contenteditable element.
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
 * If the user typed a few characters while the popover was open, safely relocates the nearest
 * exact match within ±48 characters; returns null rather than corrupting an unrelated word.
 */
export function resolveSafeRange(
  currentText: string,
  startOffset: number,
  endOffset: number,
  expectedOriginal?: string
): [number, number] | null {
  if (startOffset < 0 || endOffset < startOffset) return null;
  if (!expectedOriginal) {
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

  let bestIdx = -1;
  let bestDist = Infinity;
  let pos = 0;
  while (pos <= slice.length) {
    const found = slice.indexOf(expectedOriginal, pos);
    if (found === -1) break;
    const absIdx = windowStart + found;
    const dist = Math.abs(absIdx - startOffset);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = absIdx;
    }
    pos = found + 1;
  }

  if (bestIdx !== -1) {
    return [bestIdx, bestIdx + expectedOriginal.length];
  }
  return null;
}

export interface ReplaceTextOptions {
  allowDirectDomFallback?: boolean;
}

function dispatchMainWorldBridge(
  el: HTMLElement,
  mode: 'api' | 'events',
  replacement: string,
  originalText: string,
  startOffset: number,
  endOffset: number
): boolean {
  const doc = el.ownerDocument || document;
  const requestId = `msc-br-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let handled = false;
  const onResult = (rawEv: Event) => {
    const ev = rawEv as CustomEvent<{ requestId?: string; ok?: boolean }>;
    if (ev.detail?.requestId === requestId) {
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
  return handled;
}

/**
 * Selects [startOffset, endOffset] inside a contenteditable element and focuses it,
 * allowing strict rich-text editors to sync their internal model selection asynchronously.
 */
export function selectFieldTextRange(
  el: EditableElement,
  startOffset: number,
  endOffset: number
): boolean {
  if (isTextInputElement(el)) {
    try {
      el.focus();
      el.setSelectionRange(startOffset, endOffset);
      return true;
    } catch {
      return false;
    }
  }
  const range = createContentEditableRange(el, startOffset, endOffset);
  if (!range) return false;
  const doc = el.ownerDocument || document;
  const win = doc.defaultView || window;
  el.focus();
  const sel = win.getSelection();
  if (sel) {
    sel.removeAllRanges();
    sel.addRange(range);
  }
  try {
    doc.dispatchEvent(new Event('selectionchange'));
  } catch {
    // Ignore
  }
  return true;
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
  const allowDirectDomFallback = options.allowDirectDomFallback ?? true;
  if (isTextInputElement(el)) {
    const prevValue = el.value;
    if (startOffset < 0 || endOffset > prevValue.length || endOffset < startOffset) {
      return false;
    }

    const prevSelStart = el.selectionStart ?? endOffset;
    const prevSelEnd = el.selectionEnd ?? endOffset;
    const delta = replacement.length - (endOffset - startOffset);

    el.focus();

    const nextValue =
      prevValue.slice(0, startOffset) + replacement + prevValue.slice(endOffset);
    if (nextValue === prevValue) return true;

    // Stage 1: Prefer native execCommand('insertText') on selected range to preserve browser Ctrl+Z Undo stack
    // without emitting duplicate synthetic beforeinput events.
    const doc = el.ownerDocument || document;
    let appliedNatively = false;
    try {
      el.setSelectionRange(startOffset, endOffset);
      doc.execCommand('insertText', false, replacement);
      appliedNatively = el.value === nextValue;
    } catch {
      appliedNatively = false;
    }

    if (!appliedNatively) {
      // Stage 2: Dispatch beforeinput + native prototype setter fallback so React's value tracker detects the change
      try {
        el.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertReplacementText',
            data: replacement,
          })
        );
      } catch {
        // Fallback if InputEvent constructor options are restricted
      }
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
    }

    // Restore / adjust cursor position intelligently
    let nextCursor = startOffset + replacement.length;
    if (prevSelStart > endOffset) {
      nextCursor = prevSelStart + delta;
    } else if (prevSelStart < startOffset && prevSelEnd <= startOffset) {
      nextCursor = prevSelStart;
    }
    const clampedCursor = Math.max(0, Math.min(nextValue.length, nextCursor));
    try {
      el.setSelectionRange(clampedCursor, clampedCursor);
    } catch {
      // Some input types may reject setSelectionRange
    }

    if (!appliedNatively) {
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
    return true;
  }

  // ContentEditable replacement (hardened for Lexical, Slate, ProseMirror, TipTap, Draft.js, Gmail, Telegram Web, UseDesk)
  const doc = el.ownerDocument || document;
  const win = doc.defaultView || window;
  const beforeText = getFieldText(el);
  if (startOffset < 0 || endOffset > beforeText.length || endOffset < startOffset) {
    return false;
  }
  const targetSlice = beforeText.slice(startOffset, endOffset);
  // Never wipe out non-editable inline mention chips / attachments (\uFFFC)
  if (targetSlice.includes('\uFFFC')) {
    return false;
  }
  const range = createContentEditableRange(el, startOffset, endOffset);
  if (!range) return false;

  const rangeMatchesTarget = (candidate: Range | null): boolean => {
    if (!candidate) return false;
    const plain = stripZeroWidth(candidate.toString());
    return plain === targetSlice || plain.replace(/\r?\n/g, '\n') === targetSlice;
  };

  // Hard integrity guard: verify the DOM Range text matches the exact logical slice before mutating!
  // Prevents slicing the wrong characters in ProseMirror/TipTap when DOM nodes have zero-width chars or inline wrappers.
  if (!rangeMatchesTarget(range)) {
    return false;
  }

  const expectedText =
    beforeText.slice(0, startOffset) + replacement + beforeText.slice(endOffset);
  if (beforeText === expectedText) return true;

  const verifyApplied = (): boolean => {
    const afterText = getFieldText(el);
    if (afterText === expectedText) return true;
    if (afterText === beforeText) return false;
    // Allow minor trailing newline normalization by ProseMirror / Quill / Slate
    if (afterText.replace(/\n+$/, '') === expectedText.replace(/\n+$/, '')) return true;
    if (replacement.length === 0) {
      return (
        afterText.length < beforeText.length &&
        afterText.slice(0, startOffset) === beforeText.slice(0, startOffset)
      );
    }
    return afterText.slice(startOffset, startOffset + replacement.length) === replacement;
  };

  const selectRangeAndNotify = (r: Range) => {
    el.focus();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(r);
    }
    try {
      doc.dispatchEvent(new Event('selectionchange'));
    } catch {
      // Ignore
    }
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
  selectRangeAndNotify(range);

  // Stage 0: MAIN-world native editor API bridge (CKEditor 5, Quill, ProseMirror/TipTap, TinyMCE, CKEditor 4, Froala).
  // Uses the editor's official model/transaction API directly so strict WYSIWYG editors never revert DOM changes.
  let replaced = false;
  if (dispatchMainWorldBridge(el, 'api', replacement, targetSlice, startOffset, endOffset)) {
    replaced = verifyApplied();
  }

  // Stage 1: Native execCommand('insertText') triggers browser-authentic beforeinput/input events
  // and integrates cleanly with ProseMirror, Draft.js, TipTap, Gmail, Telegram Web, TinyMCE, and Undo stack.
  if (!replaced) {
    const r1 = createContentEditableRange(el, startOffset, endOffset);
    if (r1 && rangeMatchesTarget(r1)) {
      selectRangeAndNotify(r1);
      try {
        doc.execCommand('insertText', false, replacement);
        replaced = verifyApplied();
      } catch {
        replaced = false;
      }
    }
  }

  // Stage 1b: Two-step execCommand('delete') + execCommand('insertText') for editors that reject
  // insertText over a non-collapsed selection unless deleted first.
  if (!replaced) {
    const r1b = createContentEditableRange(el, startOffset, endOffset);
    if (r1b && rangeMatchesTarget(r1b)) {
      selectRangeAndNotify(r1b);
      try {
        doc.execCommand('delete', false);
        if (replacement.length > 0) {
          doc.execCommand('insertText', false, replacement);
        }
        replaced = verifyApplied();
      } catch {
        replaced = false;
      }
    }
  }

  // Stage 2: For strict CKEditor 5 (HelpDeskEddy), Lexical, Slate, Notion, and Quill editors that ignore execCommand,
  // dispatch cancelable beforeinput with targetRanges (StaticRange) on the deepest range container.
  if (!replaced) {
    for (const inputType of ['insertText', 'insertReplacementText'] as const) {
      const retryRange = createContentEditableRange(el, startOffset, endOffset);
      if (!rangeMatchesTarget(retryRange)) {
        return false;
      }
      selectRangeAndNotify(retryRange!);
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
        targetEl.dispatchEvent(beforeInputEv);
        replaced = verifyApplied();
        if (replaced) break;
      } catch {
        replaced = false;
      }
    }
  }

  // Stage 3: Synthetic plain-text ClipboardEvent('paste') — widely supported by CKEditor 5, Slate, Lexical, Discord, Notion.
  if (!replaced) {
    const retryRange = createContentEditableRange(el, startOffset, endOffset);
    if (!rangeMatchesTarget(retryRange)) {
      return false;
    }
    selectRangeAndNotify(retryRange!);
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
      targetEl.dispatchEvent(pasteEv);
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
      selectRangeAndNotify(retryRange);
      if (dispatchMainWorldBridge(el, 'events', replacement, targetSlice, startOffset, endOffset)) {
        replaced = verifyApplied();
      }
    }
  }

  // Stage 4: Last-resort direct DOM mutation for plain contenteditable divs (only if allowed and Range still matches!)
  if (!replaced && allowDirectDomFallback) {
    const fallbackRange = createContentEditableRange(el, startOffset, endOffset);
    if (!fallbackRange || !rangeMatchesTarget(fallbackRange)) {
      return false;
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

  return replaced;
}

/**
 * Restores a full text snapshot in <textarea>, <input>, or [contenteditable="true"]
 * for reliable 1-click Undo after single or batch ("Fix All") replacements.
 */
export function restoreFieldTextSnapshot(
  el: EditableElement,
  previousText: string,
  cursorPos?: number
): boolean {
  if (!el.isConnected) return false;
  const current = getFieldText(el);
  if (current === previousText) return true;

  if (isTextInputElement(el)) {
    const ok = replaceTextRange(el, 0, el.value.length, previousText);
    if (ok && typeof cursorPos === 'number') {
      const clamped = Math.max(0, Math.min(previousText.length, cursorPos));
      try {
        el.setSelectionRange(clamped, clamped);
      } catch {
        // Ignore
      }
    }
    return ok;
  }

  // ContentEditable: prefer native browser Undo first so rich HTML formatting and inline chips survive intact
  const doc = el.ownerDocument || document;
  const win = doc.defaultView || window;
  el.focus();

  if (previousText.includes('\uFFFC')) {
    // Never select-all & overwrite non-editable inline mention chips (\uFFFC) with plain text
    try {
      doc.execCommand('undo');
      if (getFieldText(el) === previousText) {
        return true;
      }
    } catch {
      // Ignore
    }
    return false;
  }

  // Try native browser Undo first when restoring a recent single edit (preserves <b>, <a>, paragraph structure)
  try {
    doc.execCommand('undo');
    if (getFieldText(el) === previousText) {
      return true;
    }
  } catch {
    // Fall through to atomic snapshot replacement
  }

  const sel = win.getSelection();
  const fullRange = doc.createRange();
  fullRange.selectNodeContents(el);
  if (sel) {
    sel.removeAllRanges();
    sel.addRange(fullRange);
  }

  let done = false;
  try {
    done = doc.execCommand('insertText', false, previousText);
  } catch {
    done = false;
  }

  // Intermediate ClipboardEvent('paste') fallback for Slate / Lexical / Notion / Discord
  if (!done || getFieldText(el) !== previousText) {
    if (sel) {
      const retryFull = doc.createRange();
      retryFull.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(retryFull);
    }
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', previousText);
      const pasteEv = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      el.dispatchEvent(pasteEv);
      done = getFieldText(el) === previousText;
    } catch {
      done = false;
    }
  }

  if (!done || getFieldText(el) !== previousText) {
    const fallbackFull = doc.createRange();
    fallbackFull.selectNodeContents(el);
    fallbackFull.deleteContents();
    fallbackFull.insertNode(doc.createTextNode(previousText));
    try {
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: false,
          inputType: 'historyUndo',
          data: previousText,
        })
      );
    } catch {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  return true;
}
