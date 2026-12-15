/**
 * Ultra-lightweight MV3 content script bootstrap (~2 KB, zero React/CSS overhead).
 * Injected on <all_urls> / all_frames; dynamically loads `content-ui.js` ONLY when
 * the user actually focuses an editable field, invokes Ctrl+Shift+Y, or triggers a command.
 */
const IGNORED_INPUT_TYPES = new Set([
  'password',
  'hidden',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'image',
  'range',
  'color',
  'date',
  'datetime-local',
  'month',
  'week',
  'time',
  'number',
  'tel',
]);

function getDeepTarget(e: Event): EventTarget | null {
  if (typeof e.composedPath === 'function') {
    const path = e.composedPath();
    if (path.length > 0) return path[0];
  }
  return e.target;
}

function isLikelyEditable(target: EventTarget | null): boolean {
  let node: Node | null = target instanceof Node ? target : null;
  if (node && node.nodeType === Node.TEXT_NODE) {
    node = node.parentElement;
  }
  if (!(node instanceof HTMLElement)) return false;

  if (node instanceof HTMLTextAreaElement) {
    return !node.readOnly && !node.disabled;
  }
  if (node instanceof HTMLInputElement) {
    if (node.readOnly || node.disabled) return false;
    const type = (node.type || 'text').toLowerCase();
    return !IGNORED_INPUT_TYPES.has(type);
  }
  if (node.isContentEditable) return true;
  if (node.closest('[contenteditable="true"], [contenteditable=""], [role="textbox"]')) {
    return true;
  }
  return false;
}

let uiLoaded = false;
let uiLoading: Promise<void> | null = null;

function loadUi(initialContextText?: string, triggerDeepAfterMount = false): void {
  if (uiLoaded) {
    if (initialContextText) {
      window.dispatchEvent(
        new CustomEvent('msc:open-context-check', { detail: { text: initialContextText } })
      );
    }
    return;
  }
  if (uiLoading) return;

  document.removeEventListener('focusin', onBootstrapFocus, true);
  document.removeEventListener('keydown', onBootstrapKeyDown, true);

  uiLoading = (async () => {
    try {
      const uiUrl = chrome.runtime.getURL('content-ui.js');
      const mod = (await import(uiUrl)) as {
        mountMakeSenseCheckUi?: (ctxText?: string) => void;
      };
      mod.mountMakeSenseCheckUi?.(initialContextText);
      uiLoaded = true;
      if (triggerDeepAfterMount) {
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('msc:trigger-deep-check'));
        }, 50);
      }
    } catch {
      uiLoading = null;
    }
  })();
}

function onBootstrapFocus(e: FocusEvent): void {
  if (isLikelyEditable(getDeepTarget(e))) {
    loadUi();
  }
}

// Ctrl+Shift+Y (Cmd+Shift+Y on macOS): check selected text on any read-only page
function onBootstrapKeyDown(e: KeyboardEvent): void {
  if (
    (e.ctrlKey || e.metaKey) &&
    e.shiftKey &&
    !e.altKey &&
    (e.code === 'KeyY' || e.key.toLowerCase() === 'y' || e.key.toLowerCase() === 'н')
  ) {
    const selected = window.getSelection()?.toString().trim() ?? '';
    if (selected.length >= 2) {
      e.preventDefault();
      loadUi(selected);
    }
  }
}

function initLoader(): void {
  if (document.activeElement && isLikelyEditable(document.activeElement)) {
    loadUi();
    return;
  }

  document.addEventListener('focusin', onBootstrapFocus, true);
  document.addEventListener('keydown', onBootstrapKeyDown, true);

  try {
    chrome.runtime.onMessage.addListener((msg: { type?: string; text?: string }) => {
      if (uiLoaded) return;
      if (msg?.type === 'msc:context-check' && msg.text?.trim()) {
        loadUi(msg.text.trim());
      } else if (msg?.type === 'msc:trigger-deep-check') {
        loadUi(undefined, true);
      }
    });
  } catch {
    // Ignore if runtime unavailable
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLoader, { once: true });
} else {
  initLoader();
}
