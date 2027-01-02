/**
 * Ultra-lightweight MV3 content script bootstrap (~2 KB, zero React/CSS overhead).
 * Injected on <all_urls> / all_frames; dynamically loads `content-ui.js` ONLY when
 * the user actually focuses an editable field, invokes Ctrl+Shift+Y, or triggers a command.
 */
const IGNORED_INPUT_TYPES = new Set([
  'password',
  'search',
  'email',
  'url',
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

const IGNORED_ROLES = new Set(['searchbox', 'combobox', 'spinbutton', 'slider']);
const IGNORED_INPUTMODES = new Set(['numeric', 'decimal', 'tel', 'email', 'url', 'none']);
const IGNORED_ARIA_AUTO = new Set(['list', 'both', 'inline']);
const IGNORED_ARIA_POPUP = new Set(['listbox', 'grid', 'tree', 'menu', 'dialog', 'true']);
const IGNORED_ENTERKEYHINTS = new Set(['search', 'go']);
const CODE_SELECTOR = '.cm-editor, .CodeMirror, .monaco-editor, .ace_editor, .prism-editor, pre, code';
const UTILITY_INPUT_RE =
  /\b(search|query|filter|login|username|otp|pin|sms|promo|coupon|captcha|postcode|zip|phone|email|cvv|cvc|origin|destination|departure|arrival|airport|city|region|location|address|geosuggest|suggest|autocomplete|typeahead|datepicker|calendar|flight|hotel|passenger|route|station|metro|finder|lookup)\b|поиск|логин|парол|промокод|капч|откуда|куда|город|регион|адрес|метро|аэропорт|станци|вокзал|маршрут|найти|искать|когда|обратно|вылет|прил[ёе]т|заезд|выезд|пассажир|фильтр/i;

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
  if (node.getAttribute('data-msc-ignore') === 'true') return false;
  if (node.closest(CODE_SELECTOR)) return false;
  if (IGNORED_ROLES.has((node.getAttribute('role') || '').toLowerCase())) return false;
  if (IGNORED_INPUTMODES.has((node.getAttribute('inputmode') || '').toLowerCase())) return false;

  if (node instanceof HTMLTextAreaElement) {
    return !node.readOnly && !node.disabled;
  }
  if (node instanceof HTMLInputElement) {
    if (node.readOnly || node.disabled) return false;
    const type = (node.type || 'text').toLowerCase();
    if (IGNORED_INPUT_TYPES.has(type)) return false;
    if (node.getAttribute('spellcheck') === 'false') return false;
    if (node.hasAttribute('list')) return false;
    if (node.closest('[role="search"], [role="combobox"]')) return false;
    if (IGNORED_ARIA_AUTO.has((node.getAttribute('aria-autocomplete') || '').toLowerCase())) return false;
    if (IGNORED_ARIA_POPUP.has((node.getAttribute('aria-haspopup') || '').toLowerCase())) return false;
    if (IGNORED_ENTERKEYHINTS.has((node.getAttribute('enterkeyhint') || '').toLowerCase())) return false;
    const hint = [
      node.name,
      node.id,
      node.placeholder,
      node.getAttribute('aria-label') || '',
      node.getAttribute('data-test-id') || '',
      node.getAttribute('data-testid') || '',
    ].join(' ');
    if (hint && UTILITY_INPUT_RE.test(hint)) return false;
    return true;
  }
  if (node.isContentEditable) return true;
  if (node.closest('[contenteditable="true"], [contenteditable=""], [role="textbox"]')) {
    return true;
  }
  return false;
}

let uiLoaded = false;
let uiLoading: Promise<void> | null = null;
let pendingContextText: string | undefined;
let pendingDeepTrigger = false;
// Private target shared only with the imported extension UI, never the page window.
const commandTarget = new EventTarget();

function dispatchDeferredCommands(): void {
  if (pendingContextText) {
    const text = pendingContextText;
    pendingContextText = undefined;
    commandTarget.dispatchEvent(new CustomEvent('msc:open-context-check', { detail: { text } }));
  }
  if (pendingDeepTrigger) {
    pendingDeepTrigger = false;
    window.setTimeout(() => {
      commandTarget.dispatchEvent(new CustomEvent('msc:trigger-deep-check'));
    }, 60);
  }
}

function loadUi(initialContextText?: string, triggerDeepAfterMount = false): void {
  if (initialContextText) pendingContextText = initialContextText;
  if (triggerDeepAfterMount) pendingDeepTrigger = true;

  if (uiLoaded) {
    dispatchDeferredCommands();
    return;
  }
  if (uiLoading) return;

  uiLoading = (async () => {
    try {
      const uiUrl = chrome.runtime.getURL('content-ui.js');
      const mod = (await import(uiUrl)) as {
        mountMakeSenseCheckUi?: (ctxText: string | undefined, target: EventTarget) => void;
      };
      const firstCtx = pendingContextText;
      pendingContextText = undefined;
      mod.mountMakeSenseCheckUi?.(firstCtx, commandTarget);
      uiLoaded = true;
      document.removeEventListener('focusin', onBootstrapFocus, true);
      document.removeEventListener('keydown', onBootstrapKeyDown, true);
      dispatchDeferredCommands();
    } catch {
      uiLoading = null;
      pendingContextText = undefined;
      pendingDeepTrigger = false;
    }
  })();
}

function onBootstrapFocus(e: FocusEvent): void {
  if (isLikelyEditable(getDeepTarget(e))) {
    loadUi();
  }
}

// Ctrl+Shift+Y (Cmd+Shift+Y): check selected text; Ctrl+Shift+E: deep check even before focus
function onBootstrapKeyDown(e: KeyboardEvent): void {
  if (!e.isTrusted || e.isComposing) return;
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
    return;
  }

  if (
    (e.ctrlKey || e.metaKey) &&
    e.shiftKey &&
    !e.altKey &&
    (e.code === 'KeyE' || e.key.toLowerCase() === 'e' || e.key.toLowerCase() === 'у')
  ) {
    e.preventDefault();
    loadUi(undefined, true);
  }
}

function initLoader(): void {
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

  if (document.activeElement && isLikelyEditable(document.activeElement)) {
    loadUi();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLoader, { once: true });
} else {
  initLoader();
}
