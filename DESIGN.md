# MakeSenseCheck Design Direction («Чистовик»)

## Design Read
Reading this as: utility browser extension and landing page for Russian-language writers and support teams, in a calm Scandinavian-editorial («Чистовик») style, dial **ENERGY 1 / RHYTHM 2 / MOTION 1**.

## Dial Settings
- **ENERGY: 1 (Calm)** — MakeSenseCheck sits inside busy mail clients, messengers, and editors; calm surfaces prevent visual fatigue and never compete with the user's own text.
- **RHYTHM: 2 (Balanced)** — Consistent 1px hairline structure with clear composition breaks between sections (asymmetric top band with demo, editorial feature list, numbered installation strip, compact FAQ) instead of identical 2x2 card grids.
- **MOTION: 1 (Restrained)** — Hover/focus transitions and one crisp popover enter transition only; zero loops, pulses, floating blobs, or scroll theatrics; all non-essential motion stops under `prefers-reduced-motion: reduce`.

## Identity Motif
- **Ginger-and-White Guinea Pig Assistant**: a minimalist bicolor guinea pig (warm ginger `#DE7E3C` / `#C6652B` patches, cream-white blaze `#FAF7F2`, droopy petal ears, rosy nose) seated inside a matte pine-teal (`#0F766E`) rounded square (`rx=26` on 128px grid, flat matte fill without gradients or gloss). Doubles as the browser tab favicon, Chrome extension icon, and live mood-aware assistant in the floating badge, drawer, popup, and landing workbench (`idle`, `thinking` with editorial glasses, `alert`, `happy`, `error`).
- **1px Hairline Editorial Rules**: crisp flat borders and quiet typographic numbers (`01`, `02`, `03`, `04`) replace floating drop-shadow cards and glowing gradient pills.

## Color System (2 Core Neutrals + 1 Deliberate Accent)
All text pairings verified >= 4.5:1 (WCAG AA); control boundaries >= 3.0:1 (WCAG 1.4.11).

### Light Theme (Default)
- Canvas (`--bg`): `#F6F7F4` (quiet warm-cool ivory paper)
- Alternate band (`--bg-alt`): `#ECEFEA`
- Surface (`--surface`): `#FFFFFF`
- Soft surface (`--surface-soft`): `#F2F4F1`
- Structural border (`--border`): `#D8DFDC`
- Control border (`--border-strong`): `#7F918B` (3.2:1+ against `#FFFFFF`)
- Primary ink (`--text`): `#111816` (16.75:1 on canvas, 18.01:1 on surface)
- Secondary ink (`--text-muted`): `#42524D` (7.67:1 on canvas)
- Subtle ink (`--text-subtle`): `#54655F` (6.17:1 on surface)
- Deliberate accent (`--accent`): `#0F766E` (pine teal; 5.47:1 with white text, 5.09:1 on canvas; distinct from browser link blue and error underlines)
- Accent hover (`--accent-hover`): `#0B5D56`

### Dark Theme (Toggleable & Auto-Synced)
- Canvas (`--bg`): `#0F1413`
- Alternate band (`--bg-alt`): `#141B19`
- Surface (`--surface`): `#171F1D`
- Soft surface (`--surface-soft`): `#1E2826`
- Structural border (`--border`): `#263330`
- Control border (`--border-strong`): `#566B65`
- Primary ink (`--text`): `#EDF2F0` (16.43:1 on canvas)
- Secondary ink (`--text-muted`): `#B3C2BC` (10.05:1 on canvas)
- Subtle ink (`--text-subtle`): `#8FA39C` (6.31:1 on surface)
- Deliberate accent (`--accent`): `#2DD4BF` for text/borders on dark (9.02:1 on surface), `#0F766E` / `#0D6B63` with `#FFFFFF` (6.36:1) for filled buttons

### Semantic Proofreading Underlines (Functional Only)
- Spelling: `#DC2626`
- Punctuation: `#EA580C`
- Logic: `#2563EB`
- Style: `#7C3AED`
- Clean / fixed state: `#15803D` (light) / `#34D399` (dark)

## Typography
- **UI & Headings**: `Golos Text` (designed specifically for Russian Cyrillic interfaces with clean aperture and balanced proportions), system fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
- **Technical Identifiers Only**: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` strictly for model IDs, endpoints, URLs, and keyboard shortcuts.

## Radius, Elevation & Glass Hierarchy
- **Radii (deliberate scale, no uniform pill-everything)**:
  - Containers / panels / composer: `10px`
  - Buttons / inputs / tabs: `6px`
  - Small tags / keyboard hints: `4px`
  - Status counter pill: `999px` (only for numeric badge & live status dot)
- **Shadows**: flat by default (`none`); elevation shadow reserved strictly for floating overlays (`IssuePopover`, `IssuesDrawer`, `SelectionToolbar`, demo popover) that sit over arbitrary page content.
- **Glassmorphism**: removed from site header and cards; kept solid matte surfaces (0 glass on site; only subtle translucent hover on the floating badge over arbitrary websites so it never hides text underneath).
- **Glow**: removed from all buttons, badges, dots, and counters.

## Decision Log (R-31)
- **Color**: Pine teal `#0F766E` + ivory `#F6F7F4` separates MakeSenseCheck from default blue/purple AI tools and prevents clashing with Telegram/Gmail blue links or red/orange/blue/purple error underlines.
- **Typography**: `Golos Text` is crafted for Cyrillic readability in dense UI and editorial Russian prose.
- **Layout**: Asymmetric hero + live demo first, hairline-divided editorial capability list (leading with two-level check + structure analysis), horizontal 4-step typographic install strip (`01`-`04`), and product-specific FAQ.
- **Icon & Mascot**: Ginger-and-white guinea pig assistant on matte `#0F766E` tile approved by the product owner (R-22, R-23), giving MakeSenseCheck unmistakable personality at `16x16` favicon size and reactive proofreading feedback across the extension and landing demo.
- **Spacing**: Tighter mobile register with minimum `44x44px` tap targets on all interactive controls across desktop and mobile breakpoints.
