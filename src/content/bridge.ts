/**
 * Lightweight MAIN-world editor replacement bridge (~2 KB, 0 dependencies, 0 startup cost).
 * Listens for `msc:main-replace` CustomEvents dispatched by MakeSenseCheck's content script
 * ONLY when standard Isolated-World replacement is ignored or reverted by strict rich-text
 * editors (CKEditor 5, CKEditor 4, Quill, ProseMirror/TipTap, TinyMCE, Froala, Slate, Lexical).
 */

interface BridgeRequestDetail {
  requestId: string;
  mode?: 'api' | 'beforeinput' | 'events' | 'all';
  replacement: string;
  originalText: string;
  startOffset: number;
  endOffset: number;
}

interface CkEditor5TextLike {
  getAttributes?: () => Iterable<[string, unknown]>;
}

interface CkEditor5ModelRange {
  start?: {
    textNode?: CkEditor5TextLike | null;
    nodeAfter?: CkEditor5TextLike | null;
    nodeBefore?: CkEditor5TextLike | null;
  };
}

interface CkEditor5Instance {
  model?: {
    change: (cb: (writer: { createText: (text: string, attrs?: Iterable<[string, unknown]>) => unknown }) => void) => void;
    insertContent: (content: unknown, selectable?: unknown) => void;
    document?: { selection?: unknown };
  };
  editing?: {
    view?: {
      focus?: () => void;
      domConverter?: {
        domRangeToView?: (domRange: Range) => unknown;
      };
    };
    mapper?: {
      toModelRange?: (viewRange: unknown) => CkEditor5ModelRange | null;
    };
  };
  execute?: (command: string, opts?: Record<string, unknown>) => void;
}

interface QuillInstance {
  getSelection?: (focus?: boolean) => { index: number; length: number } | null;
  getText?: (index: number, length: number) => string;
  getFormat?: (index: number, length: number) => Record<string, unknown>;
  updateContents?: (delta: { ops: unknown[] }, source: string) => unknown;
  deleteText?: (index: number, length: number, source?: string) => void;
  insertText?: (index: number, text: string, source?: string) => void;
  setSelection?: (index: number, length?: number, source?: string) => void;
}

interface ProseMirrorView {
  state?: {
    selection?: { from: number; to: number };
    tr?: { insertText: (text: string, from?: number, to?: number) => unknown };
  };
  posAtDOM?: (node: Node, offset: number) => number;
  dispatch?: (tr: unknown) => void;
  focus?: () => void;
}

interface TinyMceEditor {
  getBody?: () => HTMLElement | null;
  focus?: () => void;
  selection?: {
    getContent?: (opts?: Record<string, unknown>) => string;
    setContent?: (content: string) => void;
  };
  insertContent?: (content: string) => void;
}

interface FroalaEditor {
  html?: { insert?: (html: string, clean?: boolean) => void };
  undo?: { saveStep?: () => void };
  events?: { trigger?: (name: string) => void };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function findCkEditor5(el: HTMLElement): CkEditor5Instance | null {
  let cur: HTMLElement | null = el;
  for (let depth = 0; cur && depth < 6; depth++, cur = cur.parentElement) {
    const inst = (cur as unknown as { ckeditorInstance?: CkEditor5Instance }).ckeditorInstance;
    if (inst?.model) return inst;
  }
  return null;
}

function findQuill(el: HTMLElement): QuillInstance | null {
  let cur: HTMLElement | null = el;
  for (let depth = 0; cur && depth < 6; depth++, cur = cur.parentElement) {
    const rec = cur as unknown as { __quill?: QuillInstance; quill?: QuillInstance };
    if (rec.__quill?.insertText) return rec.__quill;
    if (rec.quill?.insertText) return rec.quill;
  }
  return null;
}

function findProseMirrorView(el: HTMLElement): ProseMirrorView | null {
  let cur: HTMLElement | null = el;
  for (let depth = 0; cur && depth < 6; depth++, cur = cur.parentElement) {
    const desc = (cur as unknown as { pmViewDesc?: { view?: ProseMirrorView } }).pmViewDesc;
    if (desc?.view?.dispatch && desc.view.state?.tr) return desc.view;
    const editorView = (cur as unknown as { editorView?: ProseMirrorView }).editorView;
    if (editorView?.dispatch && editorView.state?.tr) return editorView;
  }
  return null;
}

function getAccessibleWindows(): Window[] {
  const wins: Window[] = [window];
  try {
    if (window.parent && window.parent !== window && window.parent.document) {
      wins.push(window.parent);
    }
  } catch {
    // Cross-origin parent frame
  }
  return wins;
}

function findTinyMce(el: HTMLElement): TinyMceEditor | null {
  for (const w of getAccessibleWindows()) {
    const tm = (w as unknown as {
      tinymce?: { activeEditor?: TinyMceEditor; editors?: TinyMceEditor[] };
    }).tinymce;
    if (!tm) continue;
    if (tm.activeEditor) {
      const body = tm.activeEditor.getBody?.();
      if (body && (body === el || body.contains(el) || el.contains(body))) {
        return tm.activeEditor;
      }
    }
    if (Array.isArray(tm.editors)) {
      for (const ed of tm.editors) {
        const body = ed.getBody?.();
        if (body && (body === el || body.contains(el) || el.contains(body))) {
          return ed;
        }
      }
    }
  }
  return null;
}

function findCkEditor4(el: HTMLElement): {
  insertText?: (t: string) => void;
  execCommand?: (cmd: string) => void;
  focus?: () => void;
} | null {
  for (const w of getAccessibleWindows()) {
    const instances = (w as unknown as {
      CKEDITOR?: {
        instances?: Record<
          string,
          {
            editable?: () => { $?: HTMLElement } | null;
            insertText?: (t: string) => void;
            execCommand?: (cmd: string) => void;
            focus?: () => void;
          }
        >;
      };
    }).CKEDITOR?.instances;
    if (!instances) continue;
    for (const key of Object.keys(instances)) {
      const inst = instances[key];
      const editableEl = inst.editable?.()?.$;
      if (editableEl && (editableEl === el || editableEl.contains(el) || el.contains(editableEl))) {
        return inst;
      }
    }
  }
  return null;
}

function findFroala(el: HTMLElement): FroalaEditor | null {
  const jq = (window as unknown as {
    jQuery?: (node: HTMLElement) => { data?: (key: string) => unknown };
    $?: (node: HTMLElement) => { data?: (key: string) => unknown };
  }).jQuery ?? (window as unknown as {
    $?: (node: HTMLElement) => { data?: (key: string) => unknown };
  }).$;
  let cur: HTMLElement | null = el;
  for (let depth = 0; cur && depth < 6; depth++, cur = cur.parentElement) {
    const f = (cur as unknown as Record<string, unknown>)['data-froala.editor'] as FroalaEditor | undefined;
    if (f?.html?.insert) return f;
    try {
      const jf = jq?.(cur)?.data?.('froala.editor') as FroalaEditor | undefined;
      if (jf?.html?.insert) return jf;
    } catch {
      // Ignore non-jQuery $ helpers
    }
  }
  return null;
}

function tryReplaceInMainWorld(el: HTMLElement, detail: BridgeRequestDetail): { ok: boolean; method: string } {
  const { replacement, originalText } = detail;
  const mode = detail.mode ?? 'all';
  const sel = window.getSelection();
  const domRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;

  const normText = (s: string) => s.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\u00A0/g, ' ');
  const matches = () => domRange && el.isConnected && el.isContentEditable &&
    el.contains(domRange.commonAncestorContainer) &&
    normText(domRange.toString()) === normText(originalText);
  if (!matches()) return { ok: false, method: 'stale-selection' };

  if (mode === 'api' || mode === 'all') {
    // 1. CKEditor 5 (direct DOM Range -> View Range -> Model Range conversion, immune to stale selection!)
    const ck5 = findCkEditor5(el);
    if (ck5?.model) {
      try {
        ck5.editing?.view?.focus?.();
        if (
          domRange &&
          ck5.editing?.view?.domConverter?.domRangeToView &&
          ck5.editing?.mapper?.toModelRange
        ) {
          const viewRange = ck5.editing.view.domConverter.domRangeToView(domRange);
          const modelRange = ck5.editing.mapper.toModelRange(viewRange);
          if (modelRange) {
            const startPos = modelRange.start;
            const attrSource = startPos?.textNode ?? startPos?.nodeAfter ?? startPos?.nodeBefore;
            const attrs =
              attrSource && typeof attrSource.getAttributes === 'function'
                ? Array.from(attrSource.getAttributes())
                : undefined;
            ck5.model.change((writer) => {
              ck5.model!.insertContent(writer.createText(replacement, attrs), modelRange);
            });
            return { ok: true, method: 'ckeditor5-domToModel' };
          }
        }
        // A missing DOM-to-model mapping must not fall back to a possibly stale selection.
      } catch {
        // Fall through to next adapter
      }
    }

    // 2. Quill (Delta API)
    const quill = findQuill(el);
    if (quill?.updateContents && quill.getText && quill.getSelection) {
      try {
        const qSel = quill.getSelection(true);
        if (qSel && qSel.length === originalText.length && matches() &&
            quill.getText(qSel.index, qSel.length) === originalText) {
          const attributes = quill.getFormat?.(qSel.index, qSel.length);
          const ops: unknown[] = [];
          if (qSel.index) ops.push({ retain: qSel.index });
          if (replacement) ops.push({ insert: replacement, attributes });
          if (qSel.length) ops.push({ delete: qSel.length });
          quill.updateContents({ ops }, 'user');
          return { ok: true, method: 'quill-selection' };
        }
      } catch {
        // Fall through to the validated DOM range. Never search for the first duplicate.
      }
    }

    // 3. ProseMirror / TipTap (direct DOM -> ProseMirror posAtDOM transaction)
    const pmView = findProseMirrorView(el);
    if (pmView?.dispatch && pmView.state?.tr) {
      try {
        let from = -1;
        let to = -1;
        if (domRange && typeof pmView.posAtDOM === 'function') {
          const domFrom = pmView.posAtDOM(domRange.startContainer, domRange.startOffset);
          const domTo = pmView.posAtDOM(domRange.endContainer, domRange.endOffset);
          if (domFrom >= 0 && domTo >= domFrom && (domTo > domFrom || originalText === '')) {
            from = domFrom;
            to = domTo;
          }
        }
        if (from >= 0 && to >= from && (to > from || originalText === '')) {
          pmView.focus?.();
          pmView.dispatch(pmView.state.tr.insertText(replacement, from, to));
          return { ok: true, method: 'prosemirror-tr' };
        }
      } catch {
        // Fall through
      }
    }

    // 4. TinyMCE
    const tiny = findTinyMce(el);
    if (tiny) {
      try {
        tiny.focus?.();
        if (!matches()) return { ok: false, method: 'stale-selection' };
        if (tiny.selection?.setContent) {
          tiny.selection.setContent(escapeHtml(replacement));
          return { ok: true, method: 'tinymce-selection' };
        }
        if (tiny.insertContent) {
          tiny.insertContent(escapeHtml(replacement));
          return { ok: true, method: 'tinymce-insert' };
        }
      } catch {
        // Fall through
      }
    }

    // 5. CKEditor 4
    const ck4 = findCkEditor4(el);
    if (ck4?.insertText) {
      try {
        ck4.focus?.();
        if (!matches()) return { ok: false, method: 'stale-selection' };
        if (replacement === '' && originalText.length > 0 && ck4.execCommand) {
          ck4.execCommand('delete');
          return { ok: true, method: 'ckeditor4-delete' };
        }
        ck4.insertText(replacement);
        return { ok: true, method: 'ckeditor4-insertText' };
      } catch {
        // Fall through
      }
    }

    // 6. Froala
    const froala = findFroala(el);
    if (froala?.html?.insert) {
      try {
        froala.undo?.saveStep?.();
        froala.html.insert(escapeHtml(replacement), true);
        froala.events?.trigger?.('contentChanged');
        return { ok: true, method: 'froala-insert' };
      } catch {
        // Fall through
      }
    }

    if (mode === 'api') {
      return { ok: false, method: 'none' };
    }
  }

  // 7. Generic MAIN-world InputEvent('beforeinput') with REAL StaticRange targetRanges
  //    (DataTransfer & StaticRange created in MAIN world are NOT stripped across worlds!
  //     Critical for Lexical and Slate so they read getTargetRanges() and preserve inline marks.)
  const range = domRange;
  const targetEl: Element =
    range && range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : (range?.startContainer.parentElement ?? el);

  if (mode === 'beforeinput' || mode === 'all') {
    if (range) {
      try {
        const targetRanges =
          typeof StaticRange === 'function'
            ? [
                new StaticRange({
                  startContainer: range.startContainer,
                  startOffset: range.startOffset,
                  endContainer: range.endContainer,
                  endOffset: range.endOffset,
                }),
              ]
            : [];
        const dt = new DataTransfer();
        dt.setData('text/plain', replacement);
        const inputTypes: Array<'deleteContentBackward' | 'insertText' | 'insertReplacementText'> =
          replacement === '' && originalText.length > 0
            ? ['deleteContentBackward', 'insertReplacementText', 'insertText']
            : ['insertText', 'insertReplacementText'];
        for (const inputType of inputTypes) {
          const ev = new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            composed: true,
            inputType,
            data: inputType === 'deleteContentBackward' ? null : replacement,
            dataTransfer: inputType === 'insertReplacementText' ? dt : undefined,
            targetRanges,
          });
          const notCanceled = targetEl.dispatchEvent(ev);
          if (!notCanceled) {
            return { ok: true, method: `main-beforeinput-${inputType}` };
          }
        }
      } catch {
        // Fall through
      }
    }
    if (mode === 'beforeinput') {
      return { ok: false, method: 'none' };
    }
  }

  // 8. Generic MAIN-world ClipboardEvent('paste')
  try {
    const dt = new DataTransfer();
    dt.setData('text/plain', replacement);
    const pasteEv = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      composed: true,
      clipboardData: dt,
    });
    const notCanceled = targetEl.dispatchEvent(pasteEv);
    if (!notCanceled) {
      return { ok: true, method: 'main-paste' };
    }
  } catch {
    // Fall through
  }

  // 9. Chromium legacy TextEvent('textInput') — triggers Blink's native typing path in Draft.js / Froala / Slate
  try {
    const textEv = document.createEvent('TextEvent') as Event & {
      initTextEvent?: (
        type: string,
        bubbles: boolean,
        cancelable: boolean,
        view: Window | null,
        data: string
      ) => void;
    };
    if (typeof textEv.initTextEvent === 'function') {
      textEv.initTextEvent('textInput', true, true, window, replacement);
      targetEl.dispatchEvent(textEv);
      return { ok: true, method: 'main-textInput' };
    }
  } catch {
    // Fall through
  }

  return { ok: false, method: 'none' };
}

const FLAG = '__MSC_MAIN_BRIDGE_READY__';
if (!(window as unknown as Record<string, boolean>)[FLAG]) {
  (window as unknown as Record<string, boolean>)[FLAG] = true;

  document.addEventListener('msc:main-replace', (rawEv) => {
    const ev = rawEv as CustomEvent<BridgeRequestDetail>;
    const detail = ev.detail;
    if (!detail || !detail.requestId) return;

    const target = ev.target instanceof HTMLElement ? ev.target : (document.activeElement as HTMLElement | null);
    const result = target ? tryReplaceInMainWorld(target, detail) : { ok: false, method: 'no-target' };

    document.dispatchEvent(
      new CustomEvent('msc:main-replace-result', {
        detail: {
          requestId: detail.requestId,
          ok: result.ok,
          method: result.method,
        },
      })
    );
  });
}
