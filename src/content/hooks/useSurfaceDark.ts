import { useEffect, useState } from 'react';
import type { MscSettings } from '../../types';
import type { EditableElement } from '../dom/fieldAdapter';

function parseRgbLuminance(bg: string): number | null {
  const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!match) return null;
  const alpha = match[4] !== undefined ? parseFloat(match[4]) : 1;
  if (alpha <= 0.15) return null;
  const r = parseInt(match[1], 10);
  const g = parseInt(match[2], 10);
  const b = parseInt(match[3], 10);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function detectDarkSurface(el: HTMLElement | null, fallbackDark: boolean): boolean {
  let node: HTMLElement | null = el;
  let steps = 0;
  while (node && steps < 24) {
    const lum = parseRgbLuminance(window.getComputedStyle(node).backgroundColor);
    if (lum !== null) {
      return lum < 135;
    }
    if (node.parentElement) {
      node = node.parentElement;
    } else {
      const root = node.getRootNode?.();
      if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot && root.host instanceof HTMLElement) {
        node = root.host;
      } else {
        break;
      }
    }
    steps++;
  }
  const bodyLum = document.body
    ? parseRgbLuminance(window.getComputedStyle(document.body).backgroundColor)
    : null;
  if (bodyLum !== null) return bodyLum < 135;

  const htmlLum = document.documentElement
    ? parseRgbLuminance(window.getComputedStyle(document.documentElement).backgroundColor)
    : null;
  if (htmlLum !== null) return htmlLum < 135;

  return fallbackDark;
}

/**
 * Reactively resolves whether the in-page overlay should render in dark mode.
 * Watches host page theme toggles (class / style / data-theme / data-color-mode on html & body)
 * so switching dark mode on a host website immediately updates MakeSenseCheck overlays.
 */
export function useSurfaceDark(
  activeField: EditableElement | null,
  overlayTheme: MscSettings['overlayTheme'],
  appTheme: MscSettings['theme'],
  isSystemDark: boolean
): boolean {
  const compute = () => {
    const effectivePref = overlayTheme ?? 'auto';
    if (effectivePref === 'dark') return true;
    if (effectivePref === 'light') return false;
    if (appTheme === 'dark') return true;
    if (appTheme === 'light') return false;
    return detectDarkSurface(activeField, isSystemDark);
  };

  const [surfaceDark, setSurfaceDark] = useState<boolean>(compute);

  useEffect(() => {
    setSurfaceDark(compute());

    const effectivePref = overlayTheme ?? 'auto';
    if (effectivePref !== 'auto' || appTheme !== 'auto') {
      return;
    }

    const observer = new MutationObserver(() => {
      setSurfaceDark(detectDarkSurface(activeField, isSystemDark));
    });
    const attrOpts: MutationObserverInit = {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode', 'data-mode'],
    };
    if (document.documentElement) {
      observer.observe(document.documentElement, attrOpts);
    }
    if (document.body) {
      observer.observe(document.body, attrOpts);
    }
    return () => observer.disconnect();
  }, [activeField, overlayTheme, appTheme, isSystemDark]);

  return surfaceDark;
}
