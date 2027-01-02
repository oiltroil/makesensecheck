import { useEffect, useState } from 'react';
import type { MscSettings } from '../../types';
import type { EditableElement } from '../dom/fieldAdapter';

function parseAlphaToken(raw?: string): number {
  if (!raw) return 1;
  const trimmed = raw.trim();
  if (trimmed.endsWith('%')) {
    const pct = parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? pct / 100 : 1;
  }
  const num = parseFloat(trimmed);
  return Number.isFinite(num) ? num : 1;
}

/**
 * Parses a computed CSS backgroundColor into perceived luminance in [0..255],
 * or null if transparent / unparseable. Supports legacy rgb()/rgba(), CSS Color 4
 * space syntax, oklch()/oklab(), lab()/lch(), color(srgb|display-p3), and hsl()/hsla().
 */
export function parseColorLuminance(bg: string): number | null {
  if (!bg || bg === 'transparent' || bg === 'none') return null;

  // rgb(r, g, b[, a]) or CSS Color 4 rgb(r g b [/ a])
  const rgbMatch = bg.match(
    /rgba?\(\s*([\d.]+%?)\s*[,\s]\s*([\d.]+%?)\s*[,\s]\s*([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i
  );
  if (rgbMatch) {
    if (parseAlphaToken(rgbMatch[4]) <= 0.15) return null;
    const to255 = (v: string) => (v.endsWith('%') ? (parseFloat(v) / 100) * 255 : parseFloat(v));
    const r = to255(rgbMatch[1]);
    const g = to255(rgbMatch[2]);
    const b = to255(rgbMatch[3]);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  // oklch(L C H [/ a]) or oklab(L a b [/ a]) — L is in [0..1] or [0%..100%]
  const okMatch = bg.match(
    /ok(?:lch|lab)\(\s*([\d.]+%?)\s+[^\s/]+\s+[^\s/)]+(?:\s*\/\s*([\d.]+%?))?\s*\)/i
  );
  if (okMatch) {
    if (parseAlphaToken(okMatch[2]) <= 0.15) return null;
    const rawL = okMatch[1];
    const l = rawL.endsWith('%') ? parseFloat(rawL) / 100 : parseFloat(rawL);
    if (!Number.isFinite(l)) return null;
    // Perceptual lightness L in [0..1]: 0.56 maps closely to sRGB luminance 135/255
    return Math.max(0, Math.min(255, l * 241));
  }

  // lab(L a b [/ a]) or lch(L C H [/ a]) — L is in [0..100] or [0%..100%]
  const labMatch = bg.match(
    /(?:lab|lch)\(\s*([\d.]+%?)\s+[^\s/]+\s+[^\s/)]+(?:\s*\/\s*([\d.]+%?))?\s*\)/i
  );
  if (labMatch) {
    if (parseAlphaToken(labMatch[2]) <= 0.15) return null;
    const l = parseFloat(labMatch[1]);
    if (!Number.isFinite(l)) return null;
    return Math.max(0, Math.min(255, (l / 100) * 255));
  }

  // color(srgb r g b [/ a]) or color(display-p3 r g b [/ a]) — channels in [0..1]
  const colorFnMatch = bg.match(
    /color\(\s*(?:srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020)\s+([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+%?)(?:\s*\/\s*([\d.]+%?))?\s*\)/i
  );
  if (colorFnMatch) {
    if (parseAlphaToken(colorFnMatch[4]) <= 0.15) return null;
    const to255 = (v: string) => (v.endsWith('%') ? (parseFloat(v) / 100) * 255 : parseFloat(v) * 255);
    const r = to255(colorFnMatch[1]);
    const g = to255(colorFnMatch[2]);
    const b = to255(colorFnMatch[3]);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  // hsl(H, S%, L%[, a]) or hsl(H S% L% [/ a])
  const hslMatch = bg.match(
    /hsla?\(\s*[^\s,]+\s*[,\s]\s*[\d.]+%?\s*[,\s]\s*([\d.]+)%?(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i
  );
  if (hslMatch) {
    if (parseAlphaToken(hslMatch[2]) <= 0.15) return null;
    const l = parseFloat(hslMatch[1]);
    if (!Number.isFinite(l)) return null;
    return Math.max(0, Math.min(255, (l / 100) * 255));
  }

  return null;
}

export function detectDarkSurface(el: HTMLElement | null, fallbackDark: boolean): boolean {
  let node: HTMLElement | null = el;
  let steps = 0;
  while (node && steps < 24) {
    const lum = parseColorLuminance(window.getComputedStyle(node).backgroundColor);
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
    ? parseColorLuminance(window.getComputedStyle(document.body).backgroundColor)
    : null;
  if (bodyLum !== null) return bodyLum < 135;

  const htmlLum = document.documentElement
    ? parseColorLuminance(window.getComputedStyle(document.documentElement).backgroundColor)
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
