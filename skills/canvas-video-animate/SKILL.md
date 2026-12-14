---
name: canvas-video-animate
description: Make deterministic short procedural animations as a single self-contained HTML5 canvas video with synthesized audio, rendered frame-by-frame to MP4 via headless Chromium and FFmpeg. Includes 7 built-in visual styles (cut paper, crosshatch ink, riso print, sketchbook, math board, pixel art, isometric line art) and beat-mapped story check-ins. Use for code-drawn explainer videos, reels, or shorts without external asset bloat.
---

# Canvas Video Animate (Procedural Single-File Canvas to MP4 · MIT)

Build deterministic short animated videos in pure code: one self-contained `index.html` with a `<canvas>` renderer and procedural score, rendered frame-by-frame via Playwright/Chromium and FFmpeg. Integrated cleanly alongside Reels Studio without conflicting with UI component motion skills.

## Prerequisites
- Node.js >= 18, FFmpeg on `PATH`, and Playwright Chromium (`npx playwright install chromium`).
- Optional voice-over alignment: Python `faster-whisper` (falls back to estimated word timings if absent).

## Non-Negotiable Quality Rules
1. **Approve Storyboard First:** Complete 3 lightweight check-ins (Story beat table -> Look frames -> Storyboard contact sheet) before full render.
2. **Deterministic Rendering:** Seeded PRNG (`RNG(...)`) and frame index `t` only. Never call `Math.random()` or wall-clock `Date.now()`.
3. **Single-File Purity:** Keep all drawing and procedural synthesis inside `index.html` (no remote URLs, no web font fetches, no telemetry). Opt-in local user assets live in `<piece>/assets/` and optional music tracks are muxed at FFmpeg export.
4. **Measured Verification:** Run `tools/review.mjs` and inspect contact sheets before delivery; report measured frame/duration metrics.

## 5-Stage Workflow
1. **Intake (`intake.md`):** Confirm topic, aspect ratio (`9:16`, `16:9`, `1:1`), duration, BPM, and pick 1 of 7 styles in `styles/` (or craft a new style via `new-style.md`).
2. **Story Check (`grammar/FORMATS.md`, `grammar/STORY.md`):** Lock the narrative arc and numbered beat table with transition bridges and audio silence/hit cues.
3. **Look Check (`grammar/FRAME.md`, `styles/<style>/STYLE.md`):** Render 2–4 key frames to verify visual craft, typography readability, and contrast.
4. **Storyboard & Assembly (`craft.md`, `templates/`):** Build `pieces/<name>/` from `templates/piece/` or `templates/beat-cut/`, then run `node tools/build.mjs`.
5. **Render & Review:** Capture deterministic frames to MP4 via FFmpeg, run `node tools/review.mjs`, and verify zero black frames and clean audio sync.

## Built-In Reference Files
- Craft & workflow: `craft.md`, `intake.md`, `new-style.md`
- Narrative & visual grammar: `grammar/FORMATS.md`, `grammar/STORY.md`, `grammar/FRAME.md`
- Styles & templates: `styles/`, `templates/`, `tools/`
