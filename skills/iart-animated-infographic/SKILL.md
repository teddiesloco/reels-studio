---
name: iart-animated-infographic
description: Create sequenced animated infographic videos combining icons/pictograms, key-number counters, flow connectors, and clear visual hierarchy for Reels, Shorts, and explainers.
version: 0.1.0
license: MIT
---

# Animated Infographic (Reels Studio Companion · MIT)

Design and animate structured statistical or explainer infographics where icons, numbers, and connectors enter in deliberate visual hierarchy. (For CSV-heavy charts or bar chart races, use `iart-chart-animation` instead.)

> **Full layout, stagger, icon pop, counter & pacing craft:** Read [`PLAYBOOK.md`](./PLAYBOOK.md) and [`references/sequenced-infographic.md`](./references/sequenced-infographic.md).

## Core Principles
1. **Design the Static Final Frame First:** Lock grid balance, typography contrast, and safe margins on the completed layout before adding motion.
2. **Visual Hierarchy = Reveal Order:** Animate headline/anchor first -> primary metric/icon -> supporting connector -> secondary breakdown.
3. **Disciplined Stagger & Icon Pops:** Cascade sibling cards with tight, consistent offsets (60–120 ms) and overshoot-free or crisp micro-pops on pictograms.
4. **Settling Counters & Flow Connectors:** Animate key numbers with `tabular-nums` settling cleanly on beat; draw arrows/connectors along their stroke path to guide the eye across sections.
5. **Verify Before Delivery:** Render stills at key checkpoints and inspect the final MP4 using:
   - `scripts/probe-mp4.sh <out.mp4>`
   - `scripts/contact-sheet.sh <out.mp4>`
   - `scripts/seek-shot.sh <out.mp4> <sec>`

## Bundled Files
- `PLAYBOOK.md` — complete craft rules & output checklist.
- `references/sequenced-infographic.md` — multi-section reveal choreography & timing blueprint.
- `scripts/README.md`, `scripts/probe-mp4.sh`, `scripts/contact-sheet.sh`, `scripts/seek-shot.sh`.
- `LICENSE`, `NOTICE` (Upstream: `https://github.com/iart-ai/motion-skills`, MIT).
