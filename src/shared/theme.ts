import { useEffect, useState } from 'react';
import type { ThemeMode } from '../types';

export function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export function useResolvedDarkMode(mode: ThemeMode): boolean {
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark(mode));

  useEffect(() => {
    setIsDark(resolveIsDark(mode));
    if (mode !== 'auto') return;

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setIsDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [mode]);

  return isDark;
}

export function useDocumentThemeSync(mode: ThemeMode): boolean {
  const isDark = useResolvedDarkMode(mode);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  return isDark;
}
