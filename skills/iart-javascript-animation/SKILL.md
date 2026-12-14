---
name: iart-javascript-animation
description: Create a zero-asset, seekable, deterministic short animated film drawn 100% in JavaScript on a single self-contained HTML Canvas file, render to MP4, and run automated layout/asset self-checks.
version: 0.4.1
license: MIT
---

# JavaScript Canvas Animation (Reels Studio Companion · MIT)

Produce a self-contained single-HTML animated film whose every frame is deterministically computed on `<canvas>` with zero external image dependencies (pairs well with `canvas-video-animate` and Reels Studio FFmpeg/audio pipelines). Not for CSV charts (`iart-chart-animation`) or WebGL 3D (`threejs-3d-director`).

> **Full visual craft, anti-generated-look rules & failure guards:** Read [`PLAYBOOK.md`](./PLAYBOOK.md) and `references/` before coding.

## Default Workflow
1. **Start from `templates/starter.html`:** Keep the scene pure-function time-seekable (`render(t)`) with deterministic PRNG so frame capture matches preview frame-for-frame.
2. **Design & Storyboard:** Follow `references/storyboard.md`, `references/forms.md`, `references/character.md`, and `references/techniques.md` to avoid flat "AI-generated" vector look.
3. **Automated Pre-Render Self-Checks:**
   - `node <skill>/scripts/asset-audit.mjs <file.html>` — verify zero broken/external assets.
   - `node <skill>/scripts/layout-check.mjs <file.html>` — check bounds, text overlap, and framing.
   - Cross-check visual quality against `references/qc.md`.
4. **Render Deterministic MP4:**
   ```bash
   node <skill>/scripts/render.mjs <file.html> <out.mp4>
   ```
   (Or render via `reels motion-render` when combining with Reels Studio TTS, subtitles, and `-14 LUFS` mastering.)

## Bundled Files
- `PLAYBOOK.md` — full directing workflow & failure-prevention rules.
- `templates/starter.html` — single-file seekable HTML5 Canvas rig.
- `references/`: `storyboard.md`, `forms.md`, `character.md`, `techniques.md`, `qc.md`.
- `scripts/`: `asset-audit.mjs`, `layout-check.mjs`, `render.mjs`.
- `LICENSE`, `NOTICE` (Upstream: `https://github.com/iart-ai/motion-skills`, MIT).
