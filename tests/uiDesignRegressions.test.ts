import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BADGE_HEIGHT, computeBadgeAnchor } from '../src/content/ui/badgeAnchor';
import { parseColorLuminance } from '../src/content/hooks/useSurfaceDark';

const ROOT = resolve(__dirname, '..');

function listUiFiles(): string[] {
  const dirs = [
    'src/popup',
    'src/options',
    'src/options/components',
    'src/content/ui',
  ];
  const files: string[] = [resolve(ROOT, 'src/content/shadow.css')];
  for (const dir of dirs) {
    const abs = resolve(ROOT, dir);
    for (const entry of readdirSync(abs)) {
      if (entry.endsWith('.tsx') || entry.endsWith('.css')) {
        files.push(join(abs, entry));
      }
    }
  }
  return files;
}

describe('UI design tokens and Phase 1-2 regressions', () => {
  it('computeBadgeAnchor anchors directly above top-right of tall field and stays clamped near top edge', () => {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    try {
      vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800 });
      vi.stubGlobal('document', {
        documentElement: { clientWidth: 1280 },
        elementFromPoint: () => null,
      });

      const tallField = {
        left: 100,
        top: 140,
        right: 700,
        bottom: 620,
        width: 600,
        height: 480,
      } as DOMRect;
      const anchor = computeBadgeAnchor(tallField, 56);
      expect(anchor.top).toBe(140 - BADGE_HEIGHT - 6);
      expect(anchor.right).toBe(1280 - 700 + 4);

      // Field near top edge with room below flips underneath instead of overlapping line 1
      const topField = {
        left: 100,
        top: 10,
        right: 700,
        bottom: 120,
        width: 600,
        height: 110,
      } as DOMRect;
      const flipped = computeBadgeAnchor(topField, 56);
      expect(flipped.top).toBe(126);

      // Full-viewport-height field with no room above or below clamps safely at 8px
      const fullHeightField = {
        left: 100,
        top: 10,
        right: 700,
        bottom: 790,
        width: 600,
        height: 780,
      } as DOMRect;
      const clamped = computeBadgeAnchor(fullHeightField, 56);
      expect(clamped.top).toBe(8);
    } finally {
      vi.stubGlobal('window', prevWindow);
      vi.stubGlobal('document', prevDocument);
    }
  });

  it('parseColorLuminance корректно определяет тёмный и светлый фон в rgb, oklch, oklab, lab и color(srgb)', () => {
    expect(parseColorLuminance('oklch(0.18 0.01 260)')).toBeLessThan(135);
    expect(parseColorLuminance('oklch(0.95 0.01 260)')).toBeGreaterThanOrEqual(135);
    expect(parseColorLuminance('oklch(0.18 0.01 260 / 0.05)')).toBeNull();
    expect(parseColorLuminance('oklab(0.2 -0.01 -0.02)')).toBeLessThan(135);
    expect(parseColorLuminance('lab(20 0 0)')).toBeLessThan(135);
    expect(parseColorLuminance('color(srgb 0.1 0.1 0.12)')).toBeLessThan(135);
    expect(parseColorLuminance('color(srgb 0.96 0.95 0.92)')).toBeGreaterThanOrEqual(135);
    expect(parseColorLuminance('rgb(24 24 27 / 1)')).toBeLessThan(135);
    expect(parseColorLuminance('rgba(255, 255, 255, 0)')).toBeNull();
    expect(parseColorLuminance('transparent')).toBeNull();
  });

  it('ContextCheckModal exposes dialog semantics, Escape close, and fallback label for empty-string deletion', () => {
    const src = readFileSync(resolve(ROOT, 'src/content/ui/ContextCheckModal.tsx'), 'utf8');
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-modal="true"');
    expect(src).toContain("e.key === 'Escape'");
    expect(src).toContain("issue.replacements[0] || 'Удалить'");
    expect(src).toContain("rep || 'Удалить'");
    // Unchanged path: non-empty replacements render verbatim via logical OR fallback
    expect(src).toContain('issue.replacements.length > 0');
  });

  it('extension UI contains zero legacy off-palette colors, purple CTA, decorative asterisk, or em dashes in import status', () => {
    const forbidden = /\b(?:teal|emerald|rose|violet|green|amber)-\d{2,3}\b|#081715|#6D28D9|#DC2626|#15803D|#F59E0B|#B45309|#111816/i;
    for (const file of listUiFiles()) {
      const content = readFileSync(file, 'utf8');
      expect(content, `unexpected legacy color token in ${file}`).not.toMatch(forbidden);
    }

    const optionsCss = readFileSync(resolve(ROOT, 'src/options/index.css'), 'utf8');
    expect(optionsCss).not.toContain('✳');
    expect(optionsCss).not.toContain('Consolas');

    const optionsApp = readFileSync(resolve(ROOT, 'src/options/OptionsApp.tsx'), 'utf8');
    expect(optionsApp).not.toContain('—');

    const shadowCss = readFileSync(resolve(ROOT, 'src/content/shadow.css'), 'utf8');
    expect(shadowCss).not.toContain('Golos Text');
  });

  it('Phase 3-4 UX, accessibility, and timer regressions stay locked', () => {
    // F12: ContextCheckModal restores snapshot on Undo without calling triggerCheck
    const modal = readFileSync(resolve(ROOT, 'src/content/ui/ContextCheckModal.tsx'), 'utf8');
    expect(modal).toContain('interface ContextSnapshot');
    const undoStart = modal.indexOf('const handleUndo = () =>');
    const undoEnd = modal.indexOf('const handleCopy =', undoStart);
    expect(modal.slice(undoStart, undoEnd)).not.toContain('triggerCheck(');

    // F10 + F14: ProviderSettingsSection uses radiogroup/radio and preset <select>
    const providers = readFileSync(
      resolve(ROOT, 'src/options/components/ProviderSettingsSection.tsx'),
      'utf8'
    );
    expect(providers).toContain('role="radiogroup"');
    expect(providers).toContain('role="radio"');
    expect(providers).toContain('id="msc-custom-preset"');

    // F11 + F24: SelectionToolbar has dialog role, clamped width, and progressive style disclosure
    const toolbar = readFileSync(resolve(ROOT, 'src/content/ui/SelectionToolbar.tsx'), 'utf8');
    expect(toolbar).toContain('role="dialog"');
    expect(toolbar).toContain('Math.min(360, Math.max(240, window.innerWidth - 20))');
    expect(toolbar).toContain('Ещё стили');

    // F15 + F16: PopupApp removes dead updateInfo state and collapses global AI prefs
    const popup = readFileSync(resolve(ROOT, 'src/popup/PopupApp.tsx'), 'utf8');
    expect(popup).not.toContain('updateInfo');
    expect(popup).toContain('aria-expanded={globalPrefsOpen}');

    // F29: Pre-Send Guard bypass duration (>= 5000ms) is longer than toast display (4500ms)
    const guard = readFileSync(resolve(ROOT, 'src/content/hooks/usePreSendGuard.ts'), 'utf8');
    const bindings = readFileSync(resolve(ROOT, 'src/content/hooks/useDocumentBindings.ts'), 'utf8');
    expect(guard).toContain('+ 5000');
    expect(bindings).toContain("showToast('warning', guard.reason, 4500");
    expect(bindings).toContain('onSelectionKeyUp');
  });

  it('Polish, warm graphite palette, bespoke icons, and FloatingBadge fixes stay intact', () => {
    const brandLogo = readFileSync(resolve(ROOT, 'src/shared/BrandLogo.tsx'), 'utf8');
    expect(brandLogo).toContain('framed = false');
    expect(brandLogo).toContain('data-msc-medallion');

    const brandIcons = readFileSync(resolve(ROOT, 'src/shared/BrandIcons.tsx'), 'utf8');
    expect(brandIcons).toContain('QuillNibIcon');
    expect(brandIcons).toContain('OfflineDictIcon');
    expect(brandIcons).toContain('EditorialAiIcon');

    const tailwindCfg = readFileSync(resolve(ROOT, 'tailwind.config.cjs'), 'utf8');
    expect(tailwindCfg).toContain("darkCanvas: '#171614'");
    expect(tailwindCfg).toContain("darkSurface: '#211F1C'");
    expect(tailwindCfg).toContain("fur: {");
    expect(tailwindCfg).toContain("'msc-badge-dark':");
    expect(tailwindCfg).toContain("'msc-cta':");

    const uiBaseCss = readFileSync(resolve(ROOT, 'src/shared/uiBase.css'), 'utf8');
    const shadowCss = readFileSync(resolve(ROOT, 'src/content/shadow.css'), 'utf8');
    expect(uiBaseCss).toContain('input::placeholder');
    expect(uiBaseCss).toContain('::selection');
    expect(uiBaseCss).toContain(':where(svg.lucide)');
    expect(shadowCss).toContain('::selection');
    expect(shadowCss).toContain(':where(.msc-root svg.lucide)');

    const badge = readFileSync(resolve(ROOT, 'src/content/ui/FloatingBadge.tsx'), 'utf8');
    expect(badge).not.toContain('bg-fur-darkSoft');
    expect(badge).not.toContain('cursor-pointer');
    expect(badge).toContain('shadow-msc-badge-dark');
    expect(badge).toContain('onFocus={handleEnter}');

    const drawer = readFileSync(resolve(ROOT, 'src/content/ui/IssuesDrawer.tsx'), 'utf8');
    expect(drawer).not.toContain('cursor-pointer');
    expect(drawer).toContain('spaceRightOfField >= panelWidth');
    expect(drawer).toContain('meta.dotClass');

    const modal = readFileSync(resolve(ROOT, 'src/content/ui/ContextCheckModal.tsx'), 'utf8');
    expect(modal).toContain("mood={loading ? 'thinking' : error ? 'error' : issues.length > 0 ? 'alert' : 'happy'}");
    expect(modal).toContain('msc-fix-flash');
    expect(modal).toContain("e.key === 'Tab'");

    const viteCfg = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    const viteContentCfg = readFileSync(resolve(ROOT, 'vite.content.config.ts'), 'utf8');
    expect(viteCfg).toContain('./src/core/constants.ts');
    expect(viteContentCfg).toContain('./src/core/constants.ts');

    const toast = readFileSync(resolve(ROOT, 'src/content/ui/Toast.tsx'), 'utf8');
    expect(toast).toContain('role="status"');
    expect(toast).toContain('aria-label="Закрыть уведомление"');
    expect(toast).not.toContain('BrandLogo');
    expect(toast).not.toContain('>MakeSenseCheck<');
  });
});
