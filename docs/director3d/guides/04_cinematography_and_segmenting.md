# Guide 04 — Cinematography, Camera Grammar, Segment Packing & 3D Previs Integration

This guide covers the director's craft for breaking an episode script (`story/E01.md`) into **continuous video clips (`shots/E01.md`)** with intentional lens selection, camera choreography, emotional pacing, and mathematical 3D blocking via `director3d`.

---

## 1. Two-Tier Granularity: Segments vs. Shots

Modern AI video models can execute cuts, framing changes, camera moves, dialogue, and sound effects inside a **single continuous generation** — and in-clip transitions preserve lighting, spatial geometry, and facial likeness far better than stitching separate clips together.

| Tier | Definition | Hard Constraints |
| :--- | :--- | :--- |
| **Segment (`S01`, `S02`...)** | One single AI video generation (`out/E01/S01.mp4`) | Whole integer seconds within your target video model's `[min, max]` duration and reference-input limit. Must be **100% self-contained** so it can be regenerated independently. |
| **Shot / Beat (`Shot 1`, `Shot 2`...)** | A timed visual phase inside a Segment (`0s` continuously through segment end) | Sum of shot durations MUST equal segment duration with zero gaps. **1 primary action + max 1 camera move + max 2 dialogue lines** per shot. |

> **Core Principle:** A reverse shot, a line ending, or a reaction cut is a new **Shot inside the same Segment** — **NOT** a new Segment!

---

## 2. Segment Packing Rules (Minimize Continuity Seams)

Every cross-segment seam is a point where lighting, wardrobe, prop state, or 180° screen axis can break. **Pack continuous same-location time as full as your target video model allows.**

### Cut to a New Segment ONLY When One of 4 Triggers Fires:
1. **Location or Lighting Version Changes** (never attach two lighting versions of the same room inside one segment unless deliberately cutting scenes).
2. **Time Jump or Flashback Entry/Exit.**
3. **Capacity Limit Hit:** Adding the next beat exceeds the model's max clip duration, reference image limit, or dialogue overload (`director3d timing` flags `OVERLOAD`).
4. **Actor Wardrobe Variant Changes** (exception: scripted on-screen outfit change attaches both variants).

### Packing Guardrails
- **Never slice short standalone clips for Hooks or Cliffhangers:** Place the Opening Hook in `0–3s` of `S01`; place the Episode Cliffhanger in the final `1–2s` of the last segment; keep a plot reveal together with its trigger and first reaction in the same segment. (If only the second half of a clip fails, fix it via **Half-Segment Reshoot** in [Guide 06](06_continuity_and_qa_review.md) — never pre-shred episodes into tiny 4s clips!)
- **Even Splitting (No Awkward Short Tails):** If one long scene needs `ceil(total_sec / model_max)` segments, divide near beat boundaries evenly (e.g., `10s + 10s + 9s` instead of `15s + 12s + 2s`).
- **Keep Cause & Effect Together:** Never split a sentence, a physical motion, a question-and-answer, a command-and-execution, or a punch-and-impact across a segment cut. Cut cleanly at **completed narrative beat boundaries** (or natural motion masks like door opens / turns when using Last-Frame continuity).
- **Short Scenes Stay Short:** If an entire self-contained scene naturally runs 6 seconds, make it a 6-second segment — never pad it with empty staring just to hit a model's max length!

---

## 3. Exact Clip Duration & Content Density Formulas

Never guess segment lengths. Compute duration from spoken audio + non-parallel physical beats, then verify with `python -m director3d.cli timing`:

```text
Segment_Duration = ceil( Speech_Floor + Speaker_Switch_Pauses + Non_Parallel_Actions + 0.5s_Settle )
```

- **Pack with Content, Not Empty Time:** Empty padded seconds cause video models to invent awkward staring, repeated lines, or hallucinated gibberish. List every standalone physical beat explicitly (*"slides folder 1s + insert close-up 1s + silent reaction 1s"*); if you can't name what happens during a second, cut that second.
- **Shot-Level Timing:** A single shot's duration should not exceed `speech_time + explicit_action_time + ~1s`. Putting a line of dialogue *after* a long 4-second push-in leaves the actor awkwardly frozen before speaking.
- **All Audible Speech Counts:** Include on-camera dialogue, off-screen shouts, phone/radio voices, `(os)` internal monologue, and `(vo)` narration!

### Content Density Benchmarks
| Segment Length | Dialogue Cap | Minimum Narrative Events (`~1 / 5s`) | Max Hard Cuts (`~1 / 5s`) |
| :--- | :--- | :---: | :---: |
| `≤ 8s` | `1–2` short lines | `≥ 1` | `≤ 1` |
| `9–15s` | `3–4` lines | `≥ 2–3` | `≤ 3` |
| `16–30s` | Per-shot `≤ 2` lines | `≥ 4–6` | `≤ 6` |

- **Prefer In-Shot Choreography Over Choppy Cuts:** In 12–30s clips, connect phases via camera pan/tracking, rack focus, or actors walking into close-up rather than rapid 1.5s hard cuts (models skip ultra-short shots).
- **Plot-Critical Beats Need 2–3 Seconds in MCU/CU/ECU:** Never hide a key clue or prop reveal inside a distant wide shot.
- **Action Setup + Impact:** Give both the wind-up (drawing blade / slamming hand) and result (victim recoils / folder skids) explicit time — writing only the result loses causality.
- **Background Crowd Presence Lock:** Scripts list speaking cast only. Before storyboarding any scene, decide **who else exists in the room** (courtroom gallery, restaurant patrons, office staff, pedestrians), record the exact sentence in the **Persistent State Ledger**, and copy it verbatim into every segment of that scene — including every wide/establishing shot! Never write *"empty"* unless the script requires an empty room.

---

## 4. The 4-Gear Emotional Rhythm & Episode Director's Plan

Assign every segment one **Narrative Function** (`Opening Hook / Setup / Escalation / Counterstrike / Reversal / Reveal / Emotional Landing / Closing Cliffhanger`) and one **Emotional Gear**:

| Gear | Dramatic Role | Cinematography & Lighting Tendency |
| :--- | :--- | :--- |
| **Build** *(Tension)* | Pressure, setup, planting clues | Static or slow dolly push-in, medium coverage, controlled shadows |
| **Push** *(Friction)* | Confrontation, interrogation, proof emerging | Shot-reverse-shot, Over-the-Shoulder (OTS), tightening lens & pace |
| **Peak** *(Impact)* | Counterstrike, truth bomb, action climax | Crash push-in, urgent handheld, sharp contrast, `0.5s` audio drop before impact |
| **Release** *(Aftermath)* | Fallout, silent realization, cliffhanger freeze | Slow pull-back or locked static frame holding one unanswered visual question |

### 6-Point Episode Director's Plan Check (Audit Before Prompting)
Review a 1-line summary table (`Segment | Duration | Function · Gear | Dominant Camera Move | Seam`) across the whole episode:
1. **Opening 3-Second Visual Signal:** `0–3s` of `S01` opens on visible conflict, anomaly, or an arresting detail (shoes/hands/silhouette/confrontation/direct pick-up from previous episode's hook) — never a generic static medium shot.
2. **No Adjacent Identical Dominant Moves:** Alternate the primary camera move between consecutive segments (`S01 Slow Push -> S02 OTS Static/Cut -> S03 Lateral Truck`) so the episode feels directed, not looped.
3. **Dynamic Emotional Curve:** Never run at constant `"Push"` gear. Include at least one `"Peak"` preceded by `"Build"` or `"Push"`.
4. **Visual Cliffhanger (`Final 1–2s`):** End on an unfinished visual question (shocked reaction close-up, evidence half-revealed, approaching shadow, frozen standoff) — dialogue-only endings or ambiguous backs are weak hooks.
5. **Visual Callback / 3-State Prop Arc:** Include at least one mirrored composition callback or a key prop completing a 3-stage arc (`Introduced -> Used -> Altered`).
6. **Next-Episode Pick-Up Match:** If Episode `N` closes on a frozen standoff/reaction face, open Episode `N+1` on an impact line or strike; if `N` closes on approaching danger, open `N+1` on an establishing wide revealing the threat.

---

## 5. Complete Shot Size & 35mm Optical Lens Grammar

Every shot size maps directly to real 35mm-equivalent optical lenses in **`director3d`** (`storyboard_compiler.py` & `math_eval.py`):

| Code | Shot Size | Body Framing | Storytelling Purpose | `director3d` Focal (`mm`) |
| :--- | :--- | :--- | :--- | :---: |
| **`EWS`** | Extreme Wide / Establishing | Landscape / full architecture; tiny figures | Establish geography, weather, isolation, scale | `24mm` |
| **`WS`** | Wide / Long Shot | Full body head-to-toe + generous room context | Spatial blocking, multi-actor entrances, physical comedy/action | `24–28mm` |
| **`FS`** | Full Shot / Wide 2-Shot | Full body / seated 2-shot spanning table & room | Grounded two-person geography, body language, anchor landmarks | `28–32mm` |
| **`MLS`** | Medium Long / Cowboy | Mid-thigh to headroom | Standoffs, holsters/props at hip, walking confrontation | `35mm` |
| **`MS`** | Medium Shot | Waist to headroom | Standard dialogue coverage, hand gestures, tabletop exchanges | `35–40mm` |
| **`MCU`** | Medium Close-Up | Chest/shoulders to headroom | **Most stable framing for AI lip-sync & emotional dialogue** | `44–50mm` |
| **`CU`** | Close-Up | Collarbone/neck to top of head | Intimate emotion, micro-reactions, key realizations | `50–75mm` |
| **`ECU`** | Extreme Close-Up | Eyes, lips, hand on trigger, or prop detail | High-tension punctuation, **silent micro-expressions & prop inserts only** (never lip-sync dialogue!) | `85–100mm` |

---

## 6. Standardized 28-Move Camera Choreography Dictionary

Always specify **move name + speed/duration + start-to-end framing + direction**. Vague phrasing (*"camera gently floats around"*) yields random erratic drift. On every push-in, explicitly lock headroom (*"top of head remains fully inside frame"*) to prevent cropped scalps!

| # | Move Name | Standard Prompt Phrasing | `director3d compile` Trigger |
| :---: | :--- | :--- | :--- |
| 1 | **Static / Locked-Off** | Locked tripod camera; camera position and framing stay fixed while actor movement drives the frame | `static` / `fixed` |
| 2 | **Pan Left / Right** | Locked camera position panning smoothly [left/right] horizontally, shifting visual weight onto `{{B}}` | `pan left` / `pan right` |
| 3 | **Tilt Up / Down** | Locked camera position tilting smoothly [up/down], traveling from `{{A}}`'s shoes up to `{{A}}`'s face | `tilt up` / `tilt down` |
| 4 | **Slow Push-In** | Smooth slow dolly push-in over `Ns` from `MS` into chest-up `MCU` on `{{A}}` (top of head fully in frame) | `slow push in` / `dolly in` |
| 5 | **Crash Push-In** | Rapid `1s` crash dolly push-in from `MS` into tight `CU` on `{{A}}`'s face with slight impact jolt | `fast push in` / `crash push` |
| 6 | **Pull-Back Reveal** | Slow dolly pull-back over `Ns` from `CU` on `{{A}}` out to `WS`, revealing surrounding actors and room | `pull back` / `dolly out` |
| 7 | **Optical Zoom-In** | Camera stays planted while focal length smoothly tightens onto `{{A}}` | `zoom in` |
| 8 | **Snap / Crash Zoom** | Camera stays planted while focal length snaps abruptly tight onto `{{A}}` for sudden emphasis | `snap zoom` / `fast zoom in` |
| 9 | **Hitchcock / Vertigo Dolly Zoom** | Camera dollies backward while zooming focal length in simultaneously; `{{A}}` stays constant size while background perspective warps | `vertigo` / `dolly zoom` |
| 10 | **Truck / Track Left-Right** | Camera glides horizontally [left/right] maintaining forward aim, creating strong foreground/background parallax | `truck left` / `truck right` |
| 11 | **Lateral Reveal** | Camera slides laterally out from behind a foreground pillar/wall/doorframe, progressively revealing `{{A}}` | `lateral reveal` / `slide reveal` |
| 12 | **Crane / Boom Up-Down** | Camera rises/descends vertically, shifting perspective from eye-level to high-angle (or vice versa) | `crane up` / `crane down` |
| 13 | **Crane Dive-In** | Camera swoops downward and forward from high angle toward `{{A}}`, building sudden pressure | `dive in` / `swoop down` |
| 14 | **Pull-Up Departure** | Camera pulls backward and rises simultaneously away from `{{A}}`, leaving `{{A}}` smaller in the space | `pull up departure` |
| 15 | **Orbit / Arc (`90°/180°/360°`)** | Camera orbits smoothly `180°` around `{{A}}` over `Ns`, keeping `{{A}}` anchored near frame center | `orbit 90` / `orbit 180` |
| 16 | **Rear Follow Tracking** | Camera follows directly behind `{{A}}` at fixed distance matching walking pace | `follow` / `rear follow` |
| 17 | **Leading Tracking** | Camera moves backward directly in front of `{{A}}` at matching pace, holding front framing | `leading track` |
| 18 | **Parallel Side-Track** | Camera tracks sideways parallel to `{{A}}`'s profile matching stride | `side track` / `parallel track` |
| 19 | **Steadicam Glide** | Smooth stabilized gimbal walk moving steadily forward through the room with minimal bob | `steadicam` / `gimbal` |
| 20 | **Handheld** | Close handheld camera with subtle natural organic breathing sway for raw immediacy | `handheld` (`shake: 0.3–0.7`) |
| 21 | **First-Person POV** | Subjective first-person viewpoint replicating `{{A}}`'s eyes with natural subtle head motion | `pov` / `first person` |
| 22 | **High-Angle Overhead Glide** | Elevated high-angle view gliding slowly across the room to map actor positions and spatial layout | `overhead` / `bird's eye` |
| 23 | **Whip Pan** | Ultra-fast horizontal whip pan from `{{A}}` to `{{B}}` with brief motion blur before snapping crisp | `whip pan` |
| 24 | **Over-the-Shoulder (OTS)** | Framed over `{{A}}`'s [right/left] shoulder looking toward `{{B}}`: `{{A}}`'s back of head/shoulder forms soft foreground on [left/right] edge; `{{B}}` faces camera on opposite third. **Keep the same shoulder side for `{{A}}` throughout the scene!** | `ots` / `over the shoulder` |
| 25 | **Low-Angle Dominance** | Low eye-line angled upward at `{{A}}`, giving stature and looming visual authority | `low angle` / `extreme low` |
| 26 | **Speed-Ramp Slow Motion** | Motion slows sharply for `~1s` at `{{A}}`'s peak impact moment before snapping back to normal speed | *(prompt + timing note)* |
| 27 | **Foreground Wipe** | A close foreground element (passing coat, pillar, doorway) sweeps across lens, momentarily filling frame before revealing `{{A}}` | *(prompt / 3D blocker)* |
| 28 | **Rack Focus** | Camera remains static as sharp focus shifts smoothly from foreground `{{A}}` (or prop) to background `{{B}}` | *(prompt + depth staging)* |

> **Compound Move Rule:** Never stack two complex moves in one 3-second shot (e.g., *"crane up while orbiting 180° and zooming in"*). Split compound moves into two sequential shots; use `"Hard cut"` whenever angle or scale changes too far to blend continuously.

---

## 7. Vertical (`9:16`) vs. Widescreen (`16:9`) Framing Rules

- **Widescreen (`16:9`):** Accommodates 2–3 actors side-by-side naturally; table confrontations work in balanced horizontal two-shots; horizontal pans and lateral trucks read effortlessly.
- **Vertical (`9:16`):** Narrow horizontal width crushes side-by-side pairs against frame edges!
  1. Keep single speakers centered along the vertical axis in `MS` / `MCU` / `CU`.
  2. **Face-to-Face Collapse Trap:** Prompting *"two characters sitting opposite each other across a table"* in `9:16` almost always causes AI models to sit them **side-by-side on the same bench**!
  3. **Proven Solutions for `9:16` Two-Person Scenes:**
     - Prefer **Foreground/Background Depth** or **Over-the-Shoulder (OTS)** shot-reverse-shot coverage.
     - Use vertical space deliberately: low-angle upward power frames, high-angle spatial layouts, and vertical tilts instead of wide horizontal pans.
     - **Lock geometry first with `director3d`** (`AGENT_GUIDE.md` Seated OTS Recipe) so foreground shoulder (`NDC ±0.85`), hero (`NDC ∓0.30`), and asymmetric wall landmarks are mathematically locked before image/video generation!

---

## 8. When to Run `director3d` 3D Previs (Decision Matrix)

| Scenario | Recommended Workflow |
| :--- | :--- |
| Solo reaction, simple insert, or straightforward 1-actor static beat | Direct text prompt + Character Sheet + Master Scene Plate |
| **2-actor dialogue with OTS reverse shots (especially `9:16` seated!)** | **Run `director3d compile` -> `render --report --stills --sheet`** -> feed `*_clean.png` via Clay-Style Isolation ([templates/prompt_3d_to_2d.md](../templates/prompt_3d_to_2d.md)) |
| **3+ actor room blocking, 180° axis verification, or avoiding backrest/prop occlusion** | **Run `director3d render --report --stills --sheet`** -> verify zero `[180° AXIS SWAP]` and zero `[WARN] CAMERA CLIPPING` before spending generation credits |
| **Complex camera choreography (orbit, Vertigo zoom, whip pan, crane, walk path)** | **Run `director3d render --clean -o motion_ref.mp4`** -> attach clean previs video with strict `"camera trajectory ONLY"` reference lock |
| **Reverse-angle architectural background plate** | **Run `director3d render --empty-plates`** -> feed matching empty 3D angle + Master Scene Plate with Anti-Mirroring prompt ([templates/prompt_reverse_angle.md](../templates/prompt_reverse_angle.md)) |
