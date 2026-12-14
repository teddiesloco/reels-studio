---
name: iart-talking-head-b-roll
description: Add timed b-roll motion graphics with alpha transparency over a talking-head video. Transcribes word-level timings, plans speaker/overlay/full-frame treatments line by line, draws Canvas graphics from spoken facts, and renders final MP4 + alpha b-roll pass.
version: 0.1.0
license: MIT
---

# Talking-Head B-Roll (Reels Studio Companion · MIT)

Layer transparent/opaque JavaScript Canvas motion graphics over an uncut talking-head recording while preserving 100% of the original speech and audio.

> **Full directing rules, timing math & visual grammar:** Read [`PLAYBOOK.md`](./PLAYBOOK.md) before authoring the overlay page.

## Workflow (5 Stages)
1. **Transcribe with Word Timings:**
   ```bash
   node <skill>/scripts/transcribe.mjs talk.mp4
   ```
   Produces `transcript.json` plus video dimensions, FPS, duration, and sentence boundaries.
2. **Plan Line-by-Line Treatments:** Assign each spoken stretch one of three treatments — **Speaker Only** (clear frame), **Overlay** (transparent canvas lower-third/callout/number beside speaker), or **Full-Frame** (opaque graphic covering speaker for key numbers, comparisons, or steps).
3. **Build the Overlay Page:** Start from `templates/b-roll.html` matching exact video width, height, FPS, and word-level cue timestamps (lead-in graphics slightly ahead of spoken key numbers; never spoil withheld numbers early).
4. **Verify Timing & Stills:**
   - Run `node --test <skill>/scripts/timing.test.mjs` and `python3 <skill>/scripts/compare-timing.py` to check cue alignment.
5. **Render & Deliver:**
   ```bash
   node <skill>/scripts/render.mjs talk.mp4 overlay.html
   ```
   Outputs final composited MP4 with original audio plus standalone alpha-channel b-roll layer for external NLE workflows.

## Bundled Files
- `PLAYBOOK.md` — full transcription, cueing, visual pacing, and QA rules.
- `templates/b-roll.html` — starter seekable Canvas overlay template.
- `scripts/transcribe.mjs`, `scripts/render.mjs`, `scripts/compare-timing.py`, `scripts/timing.test.mjs`.
- `LICENSE`, `NOTICE` (Upstream: `https://github.com/iart-ai/motion-skills`, MIT).
