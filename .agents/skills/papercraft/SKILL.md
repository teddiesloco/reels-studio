---
name: papercraft
description: Pop-up papercraft 3D/2D diorama & 9:16 Reels studio module (MIT). Offline Three.js r187 ESM, procedural paper foley & felt-piano music, tilt-shift macro lens, look metrics.
license: MIT
---

# Papercraft Pop-Up 3D/2D Reels Skill (MIT)

Built-in 3D/2D pop-up papercraft diorama module in `reels-studio` with offline `three@0.187.0` ESM (`scripts/papercraft/assets/vendor/three.module.min.js`) and 16 craft reference guides (`docs/papercraft/`).

## Quick Workflow (9:16 Reels · `1080×1920` · `30fps`)

1. **Scaffold an offline project:**
   ```bash
   reels papercraft init ./my-reel \
     --preset reel-9x16 \
     --brand "Reels Studio" \
     --title "Hải Đăng Độc Lập" \
     --subtitle "Xưởng Giấy Pop-Up 3D · 100% Code" \
     --mood golden \
     --duration 8 --fps 30
   ```
   - Presets: `reel-9x16` (default 3D coastal lighthouse diorama with choreographed camera + golden/dusk light mix + procedural felt-piano score + paper hinge flaps), `countryside-3d`, `popup-2d`.

2. **Render MP4 + Contact Sheet (offline WebGL Metal ANGLE / llvmpipe / SwiftShader):**
   ```bash
   reels papercraft render ./my-reel \
     --size reel --duration 8 --fps 30 \
     --audio --lufs -14 --brand "Reels Studio" \
     --out ./out/sample.mp4 --contact-sheet ./out/contact-sheet.png
   ```
   - Supports `--shot overview|midrise|timeline=8,30|time=3.5|...`, `--gl-backend auto|metal|llvmpipe|swiftshader`, `--no-brand-badge`, `--png-frames`.
   - Fails closed if black frames are detected (`blackdetect`) or source overwrite/symlink/watermark (`--watermark`) is attempted.

3. **Measure paper-look quality gates (`measure.py`):**
   ```bash
   reels papercraft measure ./out/contact-sheet.png --profile storybook
   reels papercraft measure ./out/sample.mp4 --at 1,4,7 --profile storybook
   ```

4. **Progressive Reference Guides & Lighting Presets:**
   ```bash
   reels papercraft guides ls
   reels papercraft guides show look       # structures, mechanisms, motion, palettes, sound, three-js, ...
   reels papercraft lights
   ```

## MCP Tools
- `reels_papercraft_init`
- `reels_papercraft_render`
- `reels_papercraft_measure`
- `reels_papercraft_guides`
