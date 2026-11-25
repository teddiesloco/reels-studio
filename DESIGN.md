# Reels Studio v2.3 — Design System Specification

Authority: Built with `vibe-design-harness` (v3.2.0) and strict **2-Layer Spatial Material Discipline**, matching modern pro creative workstation ergonomics (Light-first Crisp Studio + True Obsidian Dark + 6 Live Accents).

---

## 1. Visual Direction & Theme Architecture

- **Default Mode (Light Studio):** Clean cool-alabaster canvas (`#f6f7f9`) with pure opaque white surfaces (`#ffffff`), crisp 1px hairlines (`#e3e6eb`), delicate elevation (`--shadow-sm`), and high-contrast slate ink (`#0f1219`).
- **Dark Mode (`[data-theme="dark"]`):** True obsidian studio canvas (`#0b0d12`) with layered dark panels (`#12151c` / `#171b23`), clean hairlines (`#242a35`), and glare-free foreground (`#eceef2`).
- **6 Live Accent Palettes (`[data-accent]`):**
  - Default **Indigo** (`#4f46e5` light / `#6d6af8` dark, active when `data-accent` is absent)
  - **Orange** (`#c2410c` / `#f97316`)
  - **Blue** (`#2563eb` / `#3b82f6`)
  - **Emerald** (`#047857` / `#10b981`)
  - **Rose** (`#e11d48` / `#f43f5e`)
  - **Violet** (`#7c3aed` / `#a78bfa`)
- **Token Single Source of Truth:** [engine/web/tokens.css](engine/web/tokens.css)

---

## 2. 2-Layer Spatial Material Discipline

1. **Functional Layer (Translucent Glass):** Sticky navigation bar (`.topbar` / `.topnav`) and `⌘K` Command Palette modal (`.palette-panel`) use `backdrop-filter: blur(18px) saturate(160%)` with mandatory `@media (prefers-reduced-transparency: reduce)` solid opaque fallback.
2. **Content Layer (100% Opaque):** Collapsible left sidebar, KPI strip, cards, forms, data tables, NLE cinema stage, and multi-track timeline remain 100% opaque to maximize legibility and eliminate visual muddiness.

---

## 3. Typography & Hierarchy

- **UI Sans:** `"Inter", "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` (`font-feature-settings: "cv11", "ss01"`), Vietnamese diacritic-verified.
- **Monospace / Metrics / Timecodes:** `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` with `font-variant-numeric: tabular-nums`.
- **Scale:**
  - Page H1: `22px` (Studio AppShell) / `clamp(28px, 4.2vw, 44px)` (Showcase Hero), `font-weight: 600–700`
  - Card Title H2/H3: `14.5px–15px`, `font-weight: 600`
  - Body: `13.5px–14px`, `line-height: 1.55–1.6`
  - Sidebar Group Caps: `11px`, uppercase, `letter-spacing: 0.06em`

---

## 4. AppShell & Workstation Anatomy (`engine/web/studio.html`)

- **Collapsible Left Sidebar (`252px` → `68px`):** Grouped into 4 operational sections covering 9 real workspaces (`Tổng quan`, `Thư viện tệp`, `Duyệt & Sửa NLE`, `8 Concept Viral`, `Podcast 2 Mặt`, `Đạo Diễn AI`, `Audio Lab & Cắt lặng`, `Kiểm Kịch Bản Việt`, `Cài đặt & Hệ thống`), plus live `127.0.0.1` indicator and 6 live Accent Swatch dots.
- **Sticky Glass Topbar (`56px`):** Breadcrumb, `⌘K` Command Palette launcher, live Review Gates (`A / B0 / B / C`), Theme Toggle, and quick NLE CTA.
- **Signature NLE Review Screen:** Framed dark cinema stage (`#0e1118` dot-grid) + Live 9:16 Safe-Zone HUD (`TikTok` / `Reels` / `Shorts`) + Multi-Track Visual Timeline (`V1 Video`, `A1 Audio Waveform`, `P1 Pin Scrubber`) + 12-Frame Contact Sheet tab + Director Comments Feed + 1-click `/fix` copy.

---

## 5. Quality Gates

- `vibe-design-harness lint` must report **`PASSED: Zero AI-slop violations found. Aesthetic grade: Studio-Quality`** on both `engine/web/studio.html` and `docs/showcase.html`.
- Visual inspection required at Desktop (`1280x900`) and narrow Mobile (`500x844`) viewports via Headless Chrome with zero horizontal overflow (`overflow-x: clip`, `min-width: 0`).
- Zero third-party brand leaks, zero broken images, zero unstyled native buttons, zero solid red destructive buttons, and zero `min-h-screen` traps (strictly `min-h-dvh`).
