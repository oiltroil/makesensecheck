import React from 'react';
import { createRoot } from 'react-dom/client';
import { MSC_SHADOW_HOST_ID } from '../core/constants';
import shadowStyles from './shadow.css?inline';
import { ContentApp } from './ui/ContentApp';

function mountMakeSenseCheck(): void {
  // Prevent duplicate mounts if script is re-injected
  if (document.getElementById(MSC_SHADOW_HOST_ID)) return;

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
      <ContentApp />
    </React.StrictMode>
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountMakeSenseCheck, { once: true });
} else {
  mountMakeSenseCheck();
}
