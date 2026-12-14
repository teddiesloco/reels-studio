---
name: iart-chart-animation
description: Build animated data visualization videos from CSV/JSON figures (bar chart races, growth curves, animated statistics, number counters/tickers, and batch template x data renders) with deterministic keyframing and visual verification.
version: 0.1.0
license: MIT
---

# Chart Animation (Reels Studio Companion · MIT)

Turn CSV/JSON datasets and statistics into crisp, legible animated chart films (bar chart races, line/area progressions, counters, and batch-rendered data variants).

> **Full math, interpolation, pacing & labeling rules:** Read [`PLAYBOOK.md`](./PLAYBOOK.md) and the two reference guides below.

## Core Principles
1. **The Chart Is the Film:** Keep the stage clean; let data movement, hierarchy, and callouts carry the story without decorative noise.
2. **Deterministic Time-Driven Rendering:** Compute every bar length, rank Y-position, counter number, and label directly from `t` (never mutate frame-to-frame state so seeking and deterministic frame capture never drift).
3. **Clean Data Mapping & Easing:** Map domain values cleanly to pixels, keep stable axes/scales, ease value changes cleanly, and separate smooth rank-swap transitions in bar chart races.
4. **Legible Counters & Annotations:** Use `tabular-nums`, format Vietnamese/locale units consistently, pause briefly on inflection points, and keep labels inside safe margins.
5. **Batch Template x Data:** Separate the visual template from JSON/CSV input so one verified layout renders multiple datasets cleanly.

## Verification Scripts
- `scripts/probe-mp4.sh <out.mp4>` — validate stream format, FPS, resolution.
- `scripts/contact-sheet.sh <out.mp4>` — review full progression across time.
- `scripts/seek-shot.sh <out.mp4> <sec>` — inspect peak moments & label collisions.

## Bundled Files
- `PLAYBOOK.md` — complete craft guide & output checklist.
- `references/bar-chart-race.md` — rank interpolation, label tracking, scale smoothing.
- `references/data-pipeline.md` — CSV/JSON normalization and batch-render pipeline.
- `scripts/README.md`, `scripts/probe-mp4.sh`, `scripts/contact-sheet.sh`, `scripts/seek-shot.sh`.
- `LICENSE`, `NOTICE` (Upstream: `https://github.com/iart-ai/motion-skills`, MIT).
