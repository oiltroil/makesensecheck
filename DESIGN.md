# MakeSenseCheck Design Direction («Чистовик 2.0»)

## Design Read
Reading this as: contemporary editorial product landing page and browser extension for Russian-language writers and support teams, in a warm Scandinavian-editorial («Чистовик 2.0») style, dial **ENERGY 2 / RHYTHM 3 / MOTION 2**.

## Dial Settings
- **ENERGY: 2 (Balanced)**: confident display typography (`Golos Text` 800 up to 52px), warm paper-and-ink contrast, and an interactive mascot mood stage give the landing page clear contemporary presence while keeping the extension UI calm inside busy editors.
- **RHYTHM: 3 (Varied)**: every section uses a distinct content-driven composition (asymmetric hero + live proofreading workbench, interactive mascot mood stage + tablist, sticky editorial capabilities index with 2-tier architecture spec, 4-step typographic install strip, asymmetric 2-column FAQ).
- **MOTION: 2 (Purposeful transitions)**: crisp interactive mood transitions (ear lift, glasses fade, badge swap), subtle one-shot section scroll reveal via progressive `IntersectionObserver`, and tactile button press states; zero endless loops or pulsing dots; all non-essential motion stops under `prefers-reduced-motion: reduce`.

## Identity Motif
- **Ginger-and-White Guinea Pig Assistant**: a minimalist bicolor guinea pig (warm ginger `#DE7E3C` / `#C6652B` patches, cream-white blaze `#FAF7F2`, droopy petal ears, rosy nose) seated on a matte pine-teal (`#0F766E`) rounded square (`rx=26` on 128px grid, flat fill). Appears as browser favicon, extension icon, live proofreading companion, and interactive 5-mood showcase (`idle`, `thinking` with editorial glasses, `alert`, `happy`, `error`).
- **Warm Paper & Editorial Hairlines**: tactile stone-ivory canvas (`#F4F3EE` light / `#0C1110` dark), 1px structural rules, and tabular monospace indices (`01`-`04`) anchor the page without template clutter.

## Color System (2 Core Neutrals + 1 Deliberate Accent + Brand Mascot Ginger)
All text pairings verified >= 4.5:1 (WCAG AA); control boundaries >= 3.0:1 (WCAG 1.4.11).

### Light Theme (Default)
- Canvas (`--bg`): `#F4F3EE` (warm editorial stone-ivory)
- Alternate band (`--bg-alt`): `#EAE8E0`
- Surface (`--surface`): `#FFFFFF`
- Soft surface (`--surface-soft`): `#F0EFE9`
- Structural border (`--border`): `#D6D9D3`
- Control border (`--border-strong`): `#7A8C86` (3.55:1 against `#FFFFFF`)
- Primary ink (`--text`): `#121715` (16.31:1 on canvas)
- Secondary ink (`--text-muted`): `#404F4A` (7.76:1 on canvas)
- Subtle ink (`--text-subtle`): `#50615B` (6.56:1 on surface)
- Deliberate accent (`--accent`): `#0F766E` (pine teal; 5.47:1 with white text, 4.93:1 on canvas)
- Accent hover (`--accent-hover`): `#0B5D56`
- Mascot warm highlight (`--ginger-soft` / `--ginger-ink`): `#FDF1E7` / `#8C3B10` (6.88:1)

### Dark Theme (Toggleable & Auto-Synced)
- Canvas (`--bg`): `#0C1110`
- Alternate band (`--bg-alt`): `#111816`
- Surface (`--surface`): `#141C1A`
- Soft surface (`--surface-soft`): `#1B2623`
- Structural border (`--border`): `#24322E`
- Control border (`--border-strong`): `#586E67` (3.17:1 on surface)
- Primary ink (`--text`): `#EDF2F0` (16.82:1 on canvas)
- Secondary ink (`--text-muted`): `#B3C2BC` (10.30:1 on canvas)
- Subtle ink (`--text-subtle`): `#91A59E` (6.67:1 on surface)
- Deliberate accent (`--accent`): `#2DD4BF` (9.32:1 on surface; `#081715` ink on `#2DD4BF` is 9.86:1)
- Mascot warm highlight (`--ginger-soft` / `--ginger-ink`): `#261A13` / `#F4A46A` (8.36:1)

### Semantic Proofreading Underlines (Functional Only)
- Spelling: `#DC2626`
- Punctuation: `#EA580C`
- Logic: `#2563EB`
- Style: `#7C3AED`
- Clean / fixed state: `#15803D` (light) / `#34D399` (dark)

## Typography
- **UI & Display Headings**: `Golos Text` (400, 500, 600, 700, 800), designed specifically for Russian Cyrillic interfaces; display H1 at `clamp(34px, 4.6vw, 52px)` with tight `-0.034em` tracking.
- **Technical Identifiers Only**: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` strictly for version tags, `chrome://extensions`, `chrome.storage.local`, and step indices.

## Radius, Elevation & Glass Hierarchy
- **Radii (deliberate scale, no uniform pill-everything)**:
  - Workbench / showcase stage: `14px`
  - Panels / cards: `10px`
  - Buttons / tabs / inputs: `8px`
  - Small tags / inline code: `4px`
  - Live floating badge & numeric counters: `999px`
- **Shadows (R-12)**: flat by default (`none`); grounded elevation shadow reserved strictly for the Hero live workbench, the active mascot preview stage, and floating popovers so interactive product surfaces lift cleanly off the paper canvas.
- **Glassmorphism (R-10, dose cap 1 element)**: subtle `backdrop-filter: blur(12px)` strictly on the sticky `.site-header` so scrolled content glides smoothly beneath it; zero blur on cards, modals, or lists.
- **Glow (R-13)**: zero glow on buttons, badges, counters, or icons. One whisper-soft warm radial wash behind the Hero workbench (`rgba(222, 126, 60, 0.08)` + `rgba(15, 118, 110, 0.07)`) derived from the mascot ginger and pine-teal brand palette frames the focal point.

## Decision Log (R-31)
- **Color**: Warm stone-ivory (`#F4F3EE`) + pine teal (`#0F766E`) + mascot ginger highlight (`#DE7E3C`) creates a modern editorial feel distinct from generic blue-purple AI tools while keeping all four semantic underline colors unmistakable.
- **Typography**: `Golos Text` up to 800 weight gives strong modern hierarchy for Cyrillic display headlines without adding extra font families.
- **Layout**: Five distinct band compositions (Hero + 2-scenario workbench, interactive 5-mood mascot showcase, sticky capabilities + 2-tier architecture spec, 4-step install strip, asymmetric FAQ) prevent template monotony (`RHYTHM 3`).
- **Mascot Showcase**: Interactive 5-state guinea pig stage mirrors the exact extension states (`idle`, `thinking`, `alert`, `happy`, `error`) and live in-field badge so visitors understand how visual feedback works before installing (R-22, R-26, C-2).
- **Spacing & Mobile**: Dedicated desktop (`>960px`), tablet (`640-960px`), and mobile (`<640px`) layouts with minimum `44x44px` tap targets and zero horizontal overflow (R-03).
