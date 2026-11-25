# DESIGN.md · Reels Studio v2.2 Design System

Canonical UI/UX specification engineered with **VibeDesign-Harness v3.2.0** for **Reels Studio** (Local Review Workbench `127.0.0.1:7717` and Interactive Showcase Hub `docs/showcase.html`).

## 1. Visual Thesis & Architecture

- **Dashboard Face:** `Midnight` (verified dark studio canvas by default, with full dual-polarity `.force-light` toggle).
- **Screen Layout:** `split_workspace` (asymmetric `1.35fr 1fr` review stage + inspector on desktop `>= 960px`, unified single column on tablet `768px` and mobile `390px`).
- **Primary Brand Accent (1 Accent Cap):** Studio Amber-Orange (`#c2410c` in Light polarity, `#fb923c` in Dark polarity, WCAG AA verified). Semantic status colors stay isolated to `--success`, `--warning`, `--danger`, and `--neutral`.
- **Token Source of Truth:** [`engine/web/tokens.css`](engine/web/tokens.css) compiled directly by `vibe-design-harness tokens-css midnight orange`, paired with interactive specimen [`docs/design-thesis.html`](docs/design-thesis.html).

## 2. Two-Layer Spatial Material Discipline

1. **Functional Layer (Translucent Chrome):** Applied strictly to sticky top headers (`header`), navigation bars (`nav`), and floating transport toolbars. Uses subtle `backdrop-filter: blur(18px) saturate(160%)` with mandatory `@media (prefers-reduced-transparency: reduce)` fallback reverting to 100% opaque `var(--surface)`.
2. **Content Layer (100% Opaque):** Applied to `main`, `section`, video stages, metric strips, comment panels, tables, and forms. Zero `backdrop-blur`, zero card drop shadows, hairline `1px solid var(--border)` boundaries (`--border-strong` exclusively on inputs and outline buttons).

## 3. Typography & Rhythm Budgets

- **Font Stack (Single UI Family, Vietnamese U+0102–U+1EF9 Verified):** `"Be Vietnam Pro", "Inter", "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif`. Monospace (`ui-monospace, SFMono-Regular, Menlo, monospace`) is reserved strictly for tabular timecodes (`font-variant-numeric: tabular-nums`) and CLI snippets.
- **7-Step Type Scale:** `xs` (12px labels/timecodes), `sm` (14px default UI copy & buttons), `base` (16px card titles), `lg` (18px section headings), `xl` (20px app page title), `2xl` (24px KPI values & mobile hero), `3xl` (32px–40px showcase hero).
- **Control Rhythm:** Form inputs, selects, and form action buttons share identical height (`40px` on desktop, `44px` on narrow mobile screens). Border radius scales by height (`12px` for `>= 40px` surfaces/controls, `8px` for `< 40px` chips and buttons). Minimum `4px` gap between stacked interactive rows.
- **Scrollbar:** 4px transparent-thumb autohide scrollbar (`color-scheme: dark` / `light`).
- **Anti-Slop Locks:** Zero purple-blue gradients, zero raw inline gradients, zero emoji stickers in badges (16px monochrome vector SVG icons only), zero `01/02/03` decorative badge scaffolding, zero em-dash overuse.

## 4. Verification Gates

Every UI file must pass:
1. `node /path/to/vibe-design-harness/bin/cli.js lint <file>` with **0 errors and 0 warnings**.
2. Headless Chrome live render verification (`reels render`) at Desktop (`1280×900`) and Mobile (`390×844`).
3. Preserved `data-testid` contracts (`studio-gate-bar`, `studio-video-player`, `studio-qc-panel`, `studio-comment-form`) and `npm test` exit `0`.
