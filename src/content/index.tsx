import React from 'react';
import { createRoot } from 'react-dom/client';
import { MSC_SHADOW_HOST_ID } from '../core/constants';
import shadowStyles from './shadow.css?inline';
import { ContentApp } from './ui/ContentApp';

let mounted = false;

/**
 * Dynamically mounted by `content-loader.js` on first editable field focus,
 * Ctrl+Shift+Y selection check, or Service Worker command.
 */
export function mountMakeSenseCheckUi(initialContextText: string | undefined, commandTarget: EventTarget): void {
  if (mounted || document.getElementById(MSC_SHADOW_HOST_ID)) {
    mounted = true;
    if (initialContextText) {
      commandTarget.dispatchEvent(
        new CustomEvent('msc:open-context-check', { detail: { text: initialContextText } })
      );
    }
    return;
  }

  mounted = true;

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
      <ContentApp initialContextText={initialContextText} commandTarget={commandTarget} />
    </React.StrictMode>
  );
}
