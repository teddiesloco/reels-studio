# Guide 06 — Cross-Shot & Cross-Episode Continuity, QA Inspection & Targeted Post-Production Revision

Professional series feel seamless because **seams are engineered, not hoped for**. This guide provides the 4-tier continuity ladder, cross-episode handoff ledger, 17-point pre-generation storyboard audit, post-generation video QA with 5-way root-cause attribution, and surgical post-production revision workflows.

---

## 1. The 4-Tier Seam Continuity Ladder (Choose in Strict Order)

Because AI video models cannot see the previous clip, select the lightest reliable continuity mechanism for every same-scene seam:

| Tier | Mechanism | When to Use | Cost & Risk Profile |
| :---: | :--- | :--- | :--- |
| **1** | **Merge Inside One Segment** | Continuous same-room action fits under model duration, ref limit, and dialogue budget | **Best continuity, lowest risk** — zero seam exists! |
| **2** | **Verbatim Text State Handoff** | Standard same-scene cuts across different angles (e.g., 2-actor table dialogue with Master Scene Plate + Position Lock) | **Fast & parallelizable** — all segments generate simultaneously! |
| **3** | **Last-Frame Reference** *(Strict 3-Gate Rule!)* | Only when ALL 3 gates below pass | Sequential (must wait for prior clip to pass QA); consumes 1 ref slot |
| **4** | **3-Second Tail-Video Reference** | Seamless continuous high-energy motion across a cut (chase, continuous fight, uninterrupted tracking shot) | Slowest & costliest — reserve strictly for hero continuous-motion seams |

### Strict 3-Gate Rule for Last-Frame Reference (Tier 3)
Attach the extracted final frame of `S0N` as a reference for `S0(N+1)` **ONLY when ALL THREE conditions hold**:
1. **Same Spatial Direction & Same 180° Side:** Shot 1 of `S0(N+1)` films the same visual zone from the same axis side. *(If `S0(N+1)` opens on a reverse angle, opposite wall, or isolated close-up, attaching the last frame pulls the wrong background wall and facing into the new shot!)*
2. **Complex Un-Describable State:** The end of `S0N` holds spatial details that text + Scene Plate cannot cleanly lock alone (3+ actors mid-choreography, someone lying on a stretcher/bed, scattered debris after a brawl, or a continuous action spanning the seam). Standard two-actor seated dialogue does **not** need Last-Frame refs — use `director3d` + Position Lock!
3. **Prior Clip Already Passed QA:** Likeness, outfit, props, and lettering on `S0N` are verified clean. Never chain from an unapproved or glitchy frame — defects cascade into every downstream clip!

> **Operational Tip — Two-Wave Batching:** Never chain two consecutive Last-Frame dependencies (`S01 -> S02 -> S03`). If `S02` depends on `S01`'s last frame, transition `S02 -> S03` via Verbatim Text Handoff (or a cut to a reverse angle). This caps every episode to **at most 2 generation waves**: Wave 1 renders all independent clips in parallel; Wave 2 renders the few seam-dependent clips!

> **Cut-Point Visual Delta Rule:** Unless intentionally continuing from the exact same locked camera (Start-Frame mode or Last-Frame continuation), open `S0(N+1)` with a clearly different **shot size or camera angle** from `S0N`'s closing shot — matching two near-identical framings across a cut produces an amateur jump cut!

---

## 2. World Position Lock vs. Screen Axis Lock

Before drafting any multi-segment scene, inspect your approved **Master Scene Plate** (and **`director3d` 3D layout**) and freeze two verbatim strings in the episode's **Persistent State Ledger**:

1. **World Position Lock (Room Landmarks — NEVER Screen Left/Right!):**
   Anchor every actor to physical architecture read directly from the Scene Plate (`door`, `window`, `clock wall`, `headboard`), noting separator and spacing:
   - *Example:* `"{{LeadA}} sits on the West tufted bench beneath the 2:00 wall clock facing East; {{LeadB}} sits directly opposite across the 1.1m walnut booth table beneath the brass sconce facing West; rainy window and fringed amber lamp sit at the North end of the table."`
   - **Recumbent / Seated / Wheeled Orientation Lock:** For anyone lying in a bed, sitting in a wheelchair, or being carried, explicitly lock **head-to-foot orientation against a fixed landmark** (*"head pointing toward the bedside monitor on the North wall"*) in every single segment — otherwise their head flips 180° between clips!
   - **Zero Text-vs-Plate Conflict:** Never try to override a plate's layout with text. If the script requires a wheelchair, gurney, or different wall angle not visible on the plate, generate a state plate or reverse-angle plate first (or block it in `director3d`).
2. **Screen Axis Lock (Calculated Per Camera Side):**
   - While cameras stay on the **same side of the 180° line (`+Z` in `director3d`)**, screen left/right stays locked (`{{LeadA}}` screen-left, `{{LeadB}}` screen-right) across Wide, MS, and OTS reverse cuts.
   - If a camera deliberately moves to the **opposite side** (e.g., transitioning from leading front tracking to rear follow tracking), explicitly recalculate screen left/right for that shot!
   - Verify mathematically in `<0.1s` with `python -m director3d.cli render scene.json --report` (confirm zero `[180° AXIS SWAP]` warnings).
3. **Pull-Back Completeness Rule:** Whenever a shot widens (dolly pull-back or cut to `WS`) revealing a spot where another actor was last seen, **explicitly re-list that actor's position, posture, and closed lips** — or angle the camera to exclude that spot. Any actor omitted from a wide shot prompt vanishes into thin air!

---

## 3. Persistent Props, Conditions & Connected Objects

- **Persistent Prop Appearance Lock:** If a recurring prop has a `cast/<Prop>.png` sheet, bind `{{Prop}}` and describe ONLY current location/state. If it has no sheet, copy its **exact verbatim 1-line appearance** (color, material, shape, size, grip style — e.g., *"palm-sized matte-black metal flask gripped vertically in one hand"*) into every segment AND re-state who holds it after every internal hard cut! Never describe printed colors as `"bright glowing"` (triggers neon light emission).
- **Connected Physical Objects:** For props attached to fixtures (power plug in a wall outlet, IV tube, tied rope), explicitly describe the **hand + fixture contact** (*"right hand gripping the black plug inserted into the steel console's left socket"*) — writing *"gripping the plug"* detaches it into a floating loose wire!
- **Altered Props (Positive Remaining State):** Specify exact physical transformation (*"jade bangle splits cleanly into two curved halves, one clutched in each palm"*) — vague `"shatters"` breaks differently every shot. In subsequent segments, describe the **visible aftermath** (*"bare wrist showing one faint red crease"*) — NEVER write *"the jade bangle is gone"* (negation recalls the intact bangle!).
- **Conditions vs. Wardrobe Swaps:**
  - *Temporary Conditions* (blood smear, wet hair, soot, torn cuff, reddened eyes): Keep **verbatim wording** across every affected clip (`"thin dried scratch across left cheekbone"` — never alternate `"scar"`, `"cut"`, `"bruise"`!). If held across 3+ key clips, derive a dedicated state reference image.
  - *Putting On / Removing Garments* (putting on a vest, taking off an overcoat): Create an **outfit variant sheet**! Text-only clothing additions bleed onto co-stars standing in the same frame!
- **Cross-Scene Transitions:** Default to clean hard cuts without seam refs — anchor them with a **visible exit/entry beat** (pushing through a doorway out of frame, tilting up to sky; opening eyes, sliding off a new room landmark onto the actor) + optional J-cut/L-cut ambient sound bridge.

---

## 4. Cross-Episode End-State Handoff Table

At the bottom of every `shots/E0N.md`, record this 6-row handoff table before writing `shots/E0(N+1).md`:

| Continuity Field | Exact State at End of Episode `N` |
| :--- | :--- |
| **Wardrobe Variants** | Exact active variant per character (`LeadA.trench`, `LeadB.default`) |
| **Active Conditions** | Verbatim injury, wetness, tear, dirt, or makeup phrasing |
| **Prop Ownership & State** | Every key prop's holder, location, and physical state (sealed / opened / broken) |
| **Time & Location Version** | Canonical scene plate version, time of day, weather, ambient sound state |
| **Final Blocking & Facing** | Exact last-frame positions, seated/standing state, absolute facings |
| **Knowledge State** | Secrets already exposed & who knows what (prevents repeating reveals or early leaks) |

> **Cross-Episode Room Lock:** Whenever the same location returns in a later episode, reuse the **same Position Lock and 180° Axis Side** unless scripted movement changes it — otherwise the recurring room feels mirrored across episodes!

---

## 5. 17-Point Pre-Generation Storyboard Audit

Run `python -m director3d.cli timing shots/E01.md` + `director3d render previs/scene.json --report` for mechanical checks first, then sweep all segments against this 17-point rubric in **one consolidated pass**:

| # | Audit Dimension | Failing Signal | Fix |
| :---: | :--- | :--- | :--- |
| 1 | **Narrative Tightness** | Viewer learns nothing new; `≥10s` clip has `<2` events; clip wastes `1–2s` on empty mood before action | Start mid-conflict; tighten duration or merge |
| 2 | **Optimal Packing** | Adjacent same-room clips could fit in 1 clip; short standalone hook clip; awkward `2–3s` tail clip | Merge or rebalance evenly across beat boundaries |
| 3 | **Visual Hooks** | `0–3s` lacks visible conflict/anomaly; closing `1–2s` relies only on dialogue or vague back view | Rework opener/closer to visual peak |
| 4 | **Camera-Visible** | Metaphors, internal prose, abstract emotion words, negated nouns | Convert to observable physical micro-actions + SFX |
| 5 | **Clipping / Interpenetration Risk** | Tight limb entanglement (wrestling/tight hugs), fine insertion (ring on finger, tying necktie, key in lock), fast typing, morphing VFX | Pull to `MS/WS` or occlude foreground; show before + result; sell via SFX |
| 6 | **Movement Variety** | Identical dominant camera moves in adjacent segments; `>5s` locked talking head without staging beat | Alternate moves; insert listener cut / prop insert / weight shift |
| 7 | **Director / User Locks** | Unfulfilled explicit framing, action order, or mandatory beat constraints | Restore verbatim; document any necessary compromise |
| 8 | **Beat Overload** | `>1` main action or `>1` camera move per shot; action shot `<2s`; slow push/orbit/turn `<3s`; `>3` detailed actors; `>2` lines per shot | Trim actions, split beats, demote extras to background crowd |
| 9 | **Scene Plate Alignment** | Prompt landmark walls/doors contradict Master Plate; shot looks behind Master Plate with no Reverse Plate; fixture state contradicts plate | Read true walls from Plate; render Reverse / State Plate or `director3d --empty-plates` |
| 10 | **Seam Continuity** | Missing prior end-state handoff on `S0(N+1) Shot 1`; Position Lock written as screen left/right; missing head lock on lying actor; Last-Frame attached to reverse cut or unverified clip; missing actor on wide pull-back | Add verbatim handoff, world Position Lock, or remove invalid Last-Frame ref |
| 11 | **Facing & Eyeline** | Missing absolute facing or eyeline target; unintentional lens stare; `"frontal + looking left"`; expressions described from back/wide view; dual front-facing standoff; accidental 180° flip | Rewrite absolute facings, 3/4 angles, OTS, or check `director3d --report` |
| 12 | **Lip-Sync & Audio** | Speaker lacks lip-motion phrasing; silent co-star lacks closed-mouth lock; dialogue in `ECU` or rear OTS; actor speaks on-mouth during `(os)` | Apply Guide 05 Section 5 locks |
| 13 | **Self-Contained Refs** | Pronouns (`he/she/that person`), `"same as previous"`, or re-written permanent character looks | Replace with `{{Alias}}`, rewrite start state, strip sheet appearance |
| 14 | **Crowd Consistency** | Public arena (court/cafe/street) left empty; crowd present in `S01` vanishes in `S02`; wide shot omits crowd | Copy verbatim crowd sentence across all same-scene segments & wide shots |
| 15 | **State Continuity** | Action incomplete at clip end or replayed next clip; prop switches hands; shifting injury phrasing | Complete before cut; lock exact hand and verbatim condition text |
| 16 | **Verbatim Dialogue** | Altered words/punctuation, swapped speaker, or `(os)/(vo)` turned into spoken speech vs `story/E0N.md` | Restore exact script text; repack duration if overloaded |
| 17 | **Banned Patterns** | Any of the 12 harmful prompt patterns (Guide 05 Section 3) | Rewrite per replacement table |

---

## 6. Post-Generation Video QA & 5-Way Root-Cause Attribution

### Tiered Visual & Audio Inspection
- **Short Runs (1–2 episodes):** Watch and listen to every clip end-to-end, plus sample `1 fps` stills (`ffmpeg -i S01.mp4 -vf fps=1 ...`) compared beat-by-beat against `shots/E01.md` (actor counts, prop colors/hands, architecture, lip-sync, unwanted burned-in subtitles, or garbled screen text).
- **Large Batches (Full Season):**
  1. Run speech-to-text alignment across all clips to catch dropped words, hallucinated extra lines, or bad speed.
  2. Export a 6-frame contact strip per clip for rapid identity, architecture, and clipping triage.
  3. **Mandatory Seam Triptych for Every Same-Scene Cut:** Compare **`[S0N Last Frame | S0(N+1) First Frame | S0(N+1) First Wide Shot]`** side-by-side — wide-shot actor disappearances and flipped backgrounds often remain invisible in the two tight boundary frames!
  4. Deep-inspect (`2 fps`) any flagged clip, screen/document close-up, or subtitle-prone shot.

### 5-Way Root-Cause Attribution (NEVER Blindly Re-Roll!)
Re-rolling an unchanged prompt repeats the exact same failure. Diagnose the true root cause first:

| Root Cause | Diagnostic Symptom | Verification Check | Targeted Fix |
| :--- | :--- | :--- | :--- |
| **1. Prompt Defect** | Wrong camera move, reversed facing, lip-sync on silent co-star, pronoun face swap, banned artifact | Point to the exact ambiguous/conflicting line in `## S0X` | Edit ONLY that segment's prompt |
| **2. Segmentation / Pacing** | Rushed/truncated dialogue, empty tail babbling, skipped beats, broken seam | Re-run `director3d timing` and check beat budgets | Repack duration/cuts (Guide 04) or upgrade seam method |
| **3. Reference Asset Defect** | Consistent face/outfit drift, mirrored room, wrong baked-in lamp state across multiple clips | Inspect `cast/*.png` sheets and binding list | Fix/add Character Sheet, State Plate, or Reverse Plate (Guide 03) |
| **4. Model Physics Limit** | Clear prompt & good assets, yet tangled limbs, finger insertions, or chaotic crowds fail twice | Reproduces across phrasing rewrites | Lower physical difficulty: occlude foreground, pull to `MS`, shoot start + result, or block with `director3d` |
| **5. Pure Stochastic Roll** | Isolated minor glitch with all 4 categories above verified clean | Only after excluding Categories 1–4 | Re-roll unchanged prompt once |

> **Escalation Rule:** If any single segment fails twice consecutively, stop and present the root cause + concrete redesign options rather than burning retries.

---

## 7. Post-Production Assembly & Surgical Revision

### Clean Episode Assembly (`ffmpeg`)
1. **Default Hard Cuts:** Concatenate verified clips in storyboard order; trim accidental black tail frames cleanly via `ffmpeg` rather than regenerating a good clip!
2. **Cross-Clip Dialogue Loudness Leveling:** Separately generated AI clips vary sharply in vocal volume. Normalize dialogue loudness (`loudnorm` / per-clip gain alignment) so adjacent lines in the same room match naturally.
3. **Post-Production Subtitles & Graphic Title Cards:**
   - Keep spoken subtitles compact (`≤ 84 chars` / 2 lines English; `≤ 12 chars` CJK) along the lower fifth; italicize `<i>(os)/(vo)</i>` lines.
   - Place graphic title cards (character nameplates, clock times, amounts, readable screen messages) cleanly in the upper safe zone for `≥ 2 seconds`, timed to the exact frame the face/prop becomes legible.
4. **Unified BGM Ducking (Never Per-Clip AI BGM):** Mix one continuous track cleanly underneath assembled dialogue:
   ```bash
   ffmpeg -y -v error -i out/E01_assembled.mp4 -stream_loop -1 -i bgm.mp3 \
     -filter_complex "[1:a]volume=0.15[b];[0:a][b]amix=inputs=2:duration=first:normalize=0[a]" \
     -map 0:v -map "[a]" -c:v copy -c:a aac out/E01_final.mp4
   ```
5. **Upscale Once on Picture Lock:** Complete all trims, patches, and subtitle timings at standard resolution (`720p`) first, then upscale the locked master cut once to `1080p/4K`.

### Two Surgical Revision Workflows (Fix 3 Seconds Without Destroying 12 Good Seconds!)

#### A. Half-Segment Reshoot (Front Half Good, Back Half Broken)
1. Identify the exact clean cut-point timestamp `T_cut` inside `out/E01/S02.mp4` (never cut from a subtitle-burned master!).
2. Extract the exact cut frame:
   ```bash
   ffmpeg -y -ss <T_cut> -i out/E01/S02.mp4 -frames:v 1 out/E01/fix/S02_cut.png
   ```
3. Trim and keep the good front half (`0 -> T_cut`) locally.
4. Regenerate **ONLY the remaining seconds** in **First-Frame Mode** pinned to `S02_cut.png`, describing that exact frame's blocking followed by the corrected ending beats.
5. Splice `S02_front.mp4 + S02_back_fix.mp4` and inspect the 2 boundary frames side-by-side.

#### B. Surgical Mid-Clip Video-to-Video Patch (Fix One Localized Glitch)
1. Trim the faulty span (`T_start -> T_end`) from the clean raw clip (`out/E01/S02.mp4`), snapping boundaries to the nearest internal shot cut whenever possible for invisible seams.
2. Feed the trimmed span as a **Video Reference** (plus Character Sheet to lock face!) into a video-to-video capable model: explicitly lock unchanged framing, camera move, actor identity, rhythm, and dialogue, stating **ONLY** the localized change in 1 sentence per fix, matching exact clip duration.
3. Splice `before + patched_mid + after` back into `S02.mp4`, inspect both cut seams, and re-assemble the episode!
