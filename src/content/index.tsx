import React from 'react';
import { createRoot } from 'react-dom/client';
import { MSC_SHADOW_HOST_ID } from '../core/constants';
import type { MscMessage } from '../types/messages';
import { resolveEditableTarget } from './dom/fieldAdapter';
import shadowStyles from './shadow.css?inline';
import { ContentApp } from './ui/ContentApp';

let mounted = false;

function getDeepTarget(e: Event): EventTarget | null {
  if (typeof e.composedPath === 'function') {
    const path = e.composedPath();
    if (path.length > 0) return path[0];
  }
  return e.target;
}

function ensureMounted(initialContextText?: string): void {
  if (mounted || document.getElementById(MSC_SHADOW_HOST_ID)) {
    mounted = true;
    if (initialContextText) {
      window.dispatchEvent(
        new CustomEvent('msc:open-context-check', { detail: { text: initialContextText } })
      );
    }
    return;
  }

  mounted = true;
  document.removeEventListener('focusin', onBootstrapFocus, true);
  document.removeEventListener('keydown', onBootstrapKeyDown, true);

  const host = document.createElement('div');
  host.id = MSC_SHADOW_HOST_ID;
  host.style.position = 'fixed';
  host.style.inset = '0';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '2147483646';
  host.style.margin = '0';
  host.style.padding = '0';
  host.style.border = '0';

  const shadowRoot = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = shadowStyles;
  shadowRoot.appendChild(styleEl);

  const mountNode = document.createElement('div');
  mountNode.id = 'msc-react-root';
  shadowRoot.appendChild(mountNode);

  (document.documentElement || document.body).appendChild(host);

  const root = createRoot(mountNode);
  root.render(
    <React.StrictMode>
      <ContentApp initialContextText={initialContextText} />
    </React.StrictMode>
  );
}

function onBootstrapFocus(e: FocusEvent): void {
  const target = resolveEditableTarget(getDeepTarget(e));
  if (target) {
    ensureMounted();
  }
}

// Ctrl+Shift+Y: check selected text on any read-only page without opening right-click menu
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
      ensureMounted(selected);
    }
  }
}

function initBootstrap(): void {
  // If an editable field is already focused on initial load, mount right away
  if (document.activeElement && resolveEditableTarget(document.activeElement)) {
    ensureMounted();
    return;
  }

  document.addEventListener('focusin', onBootstrapFocus, true);
  document.addEventListener('keydown', onBootstrapKeyDown, true);

  // Lazy-mount on Service Worker context menu or hotkey messages
  try {
    chrome.runtime.onMessage.addListener((msg: MscMessage) => {
      if (mounted) return;
      if (msg?.type === 'msc:context-check' && msg.text?.trim()) {
        ensureMounted(msg.text.trim());
      } else if (msg?.type === 'msc:trigger-deep-check') {
        ensureMounted();
      }
    });
  } catch {
    // Ignore if runtime unavailable
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initBootstrap, { once: true });
} else {
  initBootstrap();
}
