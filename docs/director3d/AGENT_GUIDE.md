# Director 3D for Agent — 3D Previs & Cinematography Operating Manual

This manual covers the **3D spatial blocking engine** (`director3d compile` & `director3d render`) for autonomous AI coding and creative agents (Antigravity, Claude Code, Codex, Cursor, Gemini CLI, etc.).

> **Full Multi-Episode Series Workflow:** For end-to-end series production (Series Bible, Script Craft, Visual Style Silos, Ghost-Mannequin Character Sheets, 16:9 Scene Plates, 28 Camera Moves, Lip-Sync & Audio, Seam Continuity, and QA), start from **[SKILL.md](SKILL.md)** and the 6 modular guides in **[guides/](guides/)**:
> - [01 Series Workflow](guides/01_series_workflow.md) · [02 Script & Breakdown](guides/02_script_and_breakdown.md) · [03 Style & Asset Bible](guides/03_style_and_asset_bible.md)
> - [04 Cinematography & Segmenting](guides/04_cinematography_and_segmenting.md) · [05 Prompt Anatomy & Audio](guides/05_prompt_anatomy_and_audio.md) · [06 Continuity & QA Review](guides/06_continuity_and_qa_review.md)
>
> You can also scaffold a complete series workspace (`director3d init my_series`) and audit episode storyboard timing (`director3d timing shots/E01.md --max-duration 15`) with zero dependencies!

---

## 1. Core Rule: Never Let a 2D Model Guess 3D Camera Angles

When a user requests multi-shot dialogue scenes, Over-the-Shoulder (OTS) shot-reverse-shot coverage, tight spatial continuity across a room, or complex camera moves (dolly, orbit, push-in):

1. **DO NOT** prompt an image generator directly with text like *"over-the-shoulder angle looking at character B"* across separate calls. It will drift camera height, mirror wall landmarks, or erase the opposite character.
2. **DO** construct a single real-scale `scene.json` in meters, iterate camera coordinates offline with `--report` (`<0.1s`, `$0` cost), visually inspect `--stills`, and pass the verified `*_clean.png` (or `--clean` MP4) as the strict spatial reference into your image/video generator.

---

## 2. The 5-Step Autonomous Agent Loop

Execute this exact loop every time you block a multi-camera scene:

### Step 0 (Optional Fast-Start) — Compile a Text Shot List into 3D JSON
If you are starting from a director's shot list (`size`, `angle`, `move`, `action`, `dialogue`), let the built-in compiler generate the initial 3D coordinates, optical lenses, and OTS offsets automatically (supports English & Vietnamese cinema terms):
```bash
python -m director3d.cli compile storyboard.json -o scene.json
```
Then refine architectural furniture/landmarks in `scene.json` before auditing.

### Step 1 — Define Real-Scale 3D Room & Anchor Landmarks (`scene.json`)
- **Units:** Meters (`1.0 = 1m`) and seconds.
- **Coordinate System:** Right-handed **Y-up** (`y = 0` is floor).
  - `-Z` = Back wall / North landmark (e.g., window, doorway, focal prop).
  - `+Z` = Camera side / Aisle (**keep ALL cameras on `z >= 0` to preserve the 180° rule**).
  - `-X` = Screen-left character (`yaw = 90`, facing `+X`).
  - `+X` = Screen-right character (`yaw = -90`, facing `-X`).
- **Distinct Asymmetric Landmarks (CRITICAL!):** Place unmistakable landmarks on the West (`-X`) and East (`+X`) walls (e.g., wall clock on `-X`, sconce + painting on `+X`). This prevents image models from hallucinating mirrored backgrounds when cutting between reverse shots.

### Step 2 — Run Strict Validator & Pure-Math Continuity Audit (`--report`)
```bash
python -m director3d.cli render path/to/scene.json --report
```
This automatically runs `validator.py` (checking missing actor IDs, timeline overlaps/gaps, and **`[180° AXIS SWAP]`** screen-side flips between consecutive shots!) plus pure-math NDC head projection. Read stdout/stderr and verify **every shot** against these numerical targets before rendering pixels:

| Metric in `--report` | Healthy Target | Fix If Out of Range |
| :--- | :--- | :--- |
| Axis tag | `+Z SIDE OK` on every dialogue shot | Move camera `z > 0`; never cross behind the characters' `-Z` line unless intentionally establishing a reverse world view. |
| Body clipping | Zero `[WARN] CAMERA CLIPPING` lines | Increase distance from foreground actor (`dist >= 0.65m`). |
| Wide 2-Shot heads | `head_ndc.x` around `±0.65` to `±0.87` | Pull camera further back in `+Z` or widen focal length (`28mm -> 24mm`). |
| OTS Hero head | `head_ndc.x` around `±0.22` to `±0.42`, `head_ndc.y` around `+0.05` to `+0.20` | Adjust `lookAt` X/Y slightly toward center of table/hero. |
| OTS Foreground head/shoulder | `head_ndc.x` around `±0.82` to `±1.05` (opposite sign of hero!), `dist ≈ 0.80–1.05m` | Nudge camera closer to the foreground actor's outer shoulder line (`z` closer to actor's `z`) or widen lens slightly (`44mm -> 36mm`). |

### Step 3 — Render Stills & 1-Glance Contact Sheet (`--stills` + `--sheet`)
```bash
python -m director3d.cli render path/to/scene.json \
  --stills out/ \
  --sheet out/contact_sheet.png \
  --html out/viewer.html
```
Open `out/contact_sheet.png` (or individual `out/review_annotated/*_review.png` frames with floating 3D actor name badges) using your vision/file-reading tool and check for **physical occlusions** that pure math cannot detect:
- **Classic Booth Pitfall:** High diner booth backrests (`height > 1.05m`) or tall chair backs directly behind a seated actor will cut a dark horizontal bar across the bottom of an eye-level OTS lens!
  - **Fix:** Seat actors near the aisle half of the booth (`z > 0`), keep booth backrests `≤ 0.96m`, and place the OTS camera slightly past the aisle end of the backrest (`cam.z > bench_end_z`) looking cleanly across the open tabletop!
- Verify props (cups, phones, folders, cameras) appear ONLY in the exact shots where the script introduces them via `objectOverrides`.

### Step 4 — Translate 3D Blocking into Final AI Art (Clay-Style Isolation Protocol)
When passing `*_clean.png` into an image generator (or `--clean` MP4 into a video generator):
- Attach **3 inputs maximum** (ideal order):
  1. `shot_clean.png` (Primary 3D camera, layout & pose reference)
  2. Approved Style / Previous Locked Shot from the same camera angle (for pixel-locked micro-changes!)
  3. Hero Character Model Sheet
- **MANDATORY Prompt Guardrail (prevents clay/CGI bleed):**
  > *"Strictly preserve ONLY the exact 3D camera angle, eye-level focal compression, character screen positions, foreground shoulder framing, table perspective, and background wall landmark positions from the attached 3D blocking reference. Strictly DO NOT inherit its blocky 3D primitive shapes, spherical joints, or flat 3D CGI shading—render EVERY character, prop, and surface 100% in [YOUR TARGET 2D/LIVE-ACTION/ANIME STYLE] matching the attached character model sheet."*
- **For Micro-Change Animation Pairs (Start Frame -> End Frame):**
  - Generate Shot A from `S01_clean.png` + Style Ref + Character Sheet.
  - Generate Shot B (same camera, new gesture) from `S02_clean.png` + **Shot A (rendered 2D final!)** + Character Sheet. This locks background pixels 1:1 for seamless AI video interpolation!

---

## 3. Optical Lens & Shot-Size Reference Table

Director 3D for Agent uses true full-frame `35mm` equivalent focal lengths (`diagonal = 43.2666mm`) and automatically converts to exact vertical FOV for `9:16`, `16:9`, or custom aspect ratios.

| Shot Type | Recommended Focal (`mm`) | Typical Camera Distance (`9:16`) | Typical Camera Distance (`16:9`) | `lookAt` Target |
| :--- | :---: | :---: | :---: | :--- |
| Establishing / Wide Room | `24–28mm` | `3.2–5.5m` | `5.0–8.5m` | Room center / `waist` |
| Spacious Wide 2-Shot | `28–32mm` | `2.6–3.2m` | `3.8–4.8m` | Midpoint between actors (`y ≈ 1.05m`) |
| Seated Dialogue OTS (`9:16`) | `36–40mm` | `0.85–0.95m` behind FG shoulder | `1.0–1.2m` behind FG shoulder | Mid-table / opposite hero chest-head |
| Standing Dialogue OTS | `45–50mm` | `0.85–0.95m` behind FG shoulder | `0.90–1.1m` behind FG shoulder | Opposite `hero:head` (`lookOffset: [0, -0.05, 0]`) |
| Tighter OTS Push-In | `44–55mm` | `0.70–0.85m` behind FG shoulder | `0.85–1.0m` behind FG shoulder | Opposite `hero:head` |
| Intimate Close-Up / 4th Wall | `48–75mm` | `1.1–1.5m` from hero | `1.4–2.0m` from hero | `hero:head` / `hero:eyes` |
| Extreme Close-Up (Detail) | `85–100mm` | `0.6–0.9m` | `0.8–1.2m` | Specific prop / `hero:eyes` |

### Exact Symmetric Seated OTS Recipe (`9:16` Vertical)
Use these proven coordinates as a starting template for any two-person table/booth dialogue:
- **Table:** width `1.10m` (X), height `0.74m` (Y), depth `1.42m` (Z), centered at `[0, 0, -0.24]`.
- **Left Actor:** `pos: [-0.90, 0, 0.14]`, `yaw: 90` (faces `+X`).
- **Right Actor:** `pos: [+0.90, 0, 0.14]`, `yaw: -90` (faces `-X`).
- **CAM A (Wide 2-Shot):** `pos: [0.0, 1.28, 2.88]`, `lookAt: [0.0, 1.04, 0.0]`, `focal: 28`.
- **CAM B (OTS on Right Actor):** `pos: [-1.68, 1.29, 0.62]`, `lookAt: [0.55, 1.00, -0.06]`, `focal: 36`.
- **CAM C (Symmetric OTS on Left Actor):** `pos: [+1.68, 1.29, 0.62]`, `lookAt: [-0.55, 1.00, -0.06]`, `focal: 36`.

---

## 4. Complete `scene.json` Schema Reference

### Top-Level Fields
```json
{
  "id": "my_scene",
  "resolution": [768, 1376],       // OR use "ratio": "9:16", "shortSide": 480
  "fps": 24,                       // Required for animated MP4 mode
  "duration": 9,                   // Presence enables animated timeline mode
  "scene": {
    "background": "#120d0a",
    "lighting": "noir",            // "noir" (warm tungsten) or "studio" (bright neutral clay)
    "ground": {"enabled": true, "size": [18, 18], "color": "#5f646e", "grid": true},
    "objects": [ ... ]
  },
  "characters": [ ... ],
  "shots": [ ... ]
}
```

### Supported `scene.objects[]` Types
- **Basic Primitives:** `box` (`size: [w, h, d]`), `cylinder` (`size: [diam, h]`), `sphere` (`size: [diam]`), `plane` (`size: [w, h]`, optional `rotX`). All `position` values represent the **bottom-center** (`[x, y, z]`) unless noted.
- **Built-in Architectural & Prop Prefabs:**
  - `diner_table` (`size: [w, h, l]`, pedestal wooden table)
  - `booth_bench` (`size: [depth, totalH, length]`, tufted cushioned booth)
  - `window` (`size: [w, h]`, night bokeh rain glass + curtains + brass rod)
  - `lamp` (pedestal fringed amber lamp + live Three.js `PointLight`)
  - `sconce` (wall brass sconce + live `PointLight`)
  - `clock` (`size: [diam, diam]`, `time: "2:00"`, procedural dial texture)
  - `painting` (`size: [w, h]`, framed wall art)
  - `espresso`, `folder`, `phone` (`glow: true|false`, per-shot `faceDown: true|false`)

### Character Definitions (`characters[]`)
- **`rig: "articulated"`** (ideal for seated dialogue / keyframe blocking):
  - Custom colors: `coatColor`, `sleeveColor`, `shirtColor`, `tieColor`, `headColor`, `muzzleColor`, `earColor`, `eyeColor`, `pantsColor`, `pawColor`.
  - Optional species ear geometry: `ears: "cat_pointed" | "dog_floppy"` (omit for human silhouette).
  - Supported `armPose` values in `shot.charOverrides[id]`:
    `folded`, `scroll_phone`, `shrug_palms_up`, `slap_folder`, `startled_recoil`, `hold_polaroid`, `place_phone_down`, `rest_on_folder`, `glance_clock`.
  - Optional fine head aim: `headYaw`, `headPitch` (degrees), `hidden: true`.
- **`rig: "mannequin"`** (ideal for standing walk/motion previs):
  - `color`, `height` (meters), `keys: [{"t": 0, "pos": [x, y, z], "face": "other_id" | [x,z], "yaw": deg, "pose": "stand|sit|crouch|kneel|lie", "ease": "inOut|linear|in|out|hold"}]`.

### Camera Controls (`shots[].camera`)
- **Static Mode:** `{"pos": [x,y,z], "lookAt": [x,y,z] | "char:head", "focal": 36, "roll": 0}`.
- **Animated Keyframe Mode:** `shots[].t = [t_start, t_end]`, `camera.keys[]` supporting:
  - Time anchor `t` (absolute seconds) or `u` (`0.0` to `1.0` inside shot).
  - Cartesian positioning (`pos` + optional `follow: "char_id"` + `posOffset`) **OR** Spherical orbit (`sph: {"dist": 1.2, "azim": -30, "elev": 5, "ref": "target"|"world"}`).
  - Smooth motion primitives:
    - **Dolly Push / Pull:** Keep `azim`, interpolate `sph.dist` (`1.2 -> 0.65`).
    - **Orbit / Arc:** Interpolate `sph.azim` (`-30 -> +45`).
    - **Crane Up / Down:** Interpolate `sph.elev` (`0 -> 30`).
    - **Rack Zoom / Vertigo:** Interpolate `focal` (`35 -> 85`) while shrinking/growing `sph.dist`.
    - **Handheld Feel:** Set shot-level `"shake": 0.3` (subtle) to `0.7` (urgent).
