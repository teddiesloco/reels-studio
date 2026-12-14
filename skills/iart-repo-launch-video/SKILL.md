---
name: iart-repo-launch-video
description: Make a short 15-30s launch or release video (MP4 + README GIF) for a software project strictly from its own repository facts, code, CLI output, and API names on one continuous stage rather than title slides.
version: 0.1.0
license: MIT
---

# Repo Launch Video (Reels Studio Companion · MIT)

Create a 15–30 second product/release film from an actual repository without invented benchmarks or slide-deck filler.

> **Full technical craft & directing manual:** Read [`PLAYBOOK.md`](./PLAYBOOK.md) before designing scenes.

## Workflow (5 Mandatory Stages)
1. **Collect Real Facts (`video/facts.md`):** Read `README*`, manifest (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`), `CHANGELOG*`, `examples/`, and `assets/`. Record every on-screen string with file+line provenance. Never invent stars, speedups, or features; copy code verbatim from README/examples.
2. **Pick One Spine:** Lead in the first 2 seconds with the repo name + concrete tagline, then pick one spine (`Problem -> CLI/Code -> Real Output`, `Before -> After`, or `Release Highlight`).
3. **Direct One Continuous Stage:** Keep layout continuity on a single stage (terminal, code editor, live preview) instead of centered bullet slides.
4. **Build & Render:** Render deterministic frames (HTML Canvas / Chromium + FFmpeg or `reels motion-render`), plus export a compact README GIF.
5. **Visual & Technical QC:** Inspect frames and metadata with bundled helpers before delivery:
   - `scripts/probe-mp4.sh <out.mp4>` — verify codec, resolution, fps, duration.
   - `scripts/contact-sheet.sh <out.mp4>` — generate grid overview for eye-check.
   - `scripts/seek-shot.sh <out.mp4> <sec>` — inspect exact beat transitions.

## Bundled Files
- `PLAYBOOK.md` — full directing rules, shot pacing, anti-slide checklist.
- `scripts/README.md`, `scripts/probe-mp4.sh`, `scripts/contact-sheet.sh`, `scripts/seek-shot.sh`.
- `LICENSE`, `NOTICE` (Upstream: `https://github.com/iart-ai/motion-skills`, MIT).
