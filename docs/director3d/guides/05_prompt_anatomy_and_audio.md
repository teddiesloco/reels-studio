# Guide 05 — Video Prompt Anatomy, Camera-Visible Writing, Lip-Sync & Sound Design

Every segment (`## S01`, `## S02`...) in `shots/E01.md` is a **self-contained production prompt** submitted cleanly to your image or video model. This guide defines the exact prompt order, camera-visible writing discipline, dialogue staging patterns, lip-sync locks, and two-layer sound design.

---

## 1. Modular Video Prompt Anatomy (Exact Order)

Assemble every segment prompt in this exact 5-part sequence (no human notes or markdown todos inside the prompt block):

```text
Base Visual Style: <VERBATIM Master Style Sentence from README.md — ONCE only>

Reference Bindings:
{{LeadA}} is the character appearance reference for LeadA (face, hair, and outfit strictly follow this sheet).
{{Diner}} is the scene reference (architecture, furniture layout, and primary lighting follow this plate).
{{CaseFolder}} is the appearance reference for the dark red case folder prop.
[Optional media ref] {{PrevisRef}}: Use strictly for camera trajectory, framing transitions, and shot rhythm; DO NOT inherit gray mannequins, blocky geometry, lighting, or text.

Scene & Tone:
This clip takes place in {{Diner}}. [Verbatim persistent props, furniture state, background crowd, indoor/outdoor, weather, time of day, ambient sound bed]. Overall visual tone: [1 concise sentence on contrast, depth feel, and mood — DO NOT redefine key-light direction if a Scene Plate is attached]. Generate a continuous video composed of the following N shots:

Shot 1: 3s: [Shot size, angle]. [Every on-screen actor's world position + absolute body facing + eyeline target + posture + held props]. [Camera move with speed/distance/framing], [visible step-by-step action] -> [dialogue embedded at exact moment with lip-sync lock] -> <Event SFX / Ambient Bed>
Shot 2: 4s: [Cut type or in-shot transition] ...

Audio consists exclusively of [character dialogue, (narration / internal monologue if present,) ambient room sound, and diegetic action sound effects]; no background music (BGM), no burned-in subtitles, no captions, and no on-screen dialogue text.
```

### Mandatory Structural Rules
- **Verbatim Style Sentence ONCE at Top:** Video models weight the opening sentence heaviest. Repeating style adjectives mid-prompt steals attention from action and lip-sync.
- **Explicit Reference Binding Order:** List references in consistent order: `Characters -> Scene Plate -> Props -> Motion/Previs/Last-Frame/Audio Refs`. Every `{{Alias}}` inside the prompt MUST have a matching attached file — and every attached file MUST have a binding sentence explaining what to inherit and what to ignore.
- **Reference Isolation Table (For Auxiliary Media):**

| Auxiliary Reference | Mandatory Binding Limitation Clause |
| :--- | :--- |
| **3D Previs Video (`director3d --clean`)** | *Use ONLY for camera trajectory, lens framing, and pacing rhythm; DO NOT inherit gray mannequins, flat clay shading, floor grids, or colors.* |
| **Live-Action Motion Ref Video** | *Use ONLY for camera movement path and speed; DO NOT inherit people, room, color grade, or audio.* |
| **Previous Clip Tail Video (3s)** | *Use ONLY to continue spatial positions, wardrobe state, and lighting; DO NOT inherit previous dialogue or repeat completed actions.* |
| **Previous Clip Last Frame** | *Represents the immediate prior state; inherit spatial layout and props only, do not freeze into a static slideshow.* |
| **Storyboard Grid Image** | *Expand sequentially following each panel's framing and action; DO NOT inherit panel borders or grid lines.* |
| **Audio Reference** | *Specify explicitly: reference vocal timbre & cadence ONLY, or ambient atmosphere ONLY.* |

- **Fixed Footer Adaptation:**
  - If the segment contains **narration `(vo)`** or **internal monologue `(os)`**, explicitly include them in the `"Audio consists exclusively of..."` clause — otherwise models suppress them!
  - If the segment has **ZERO spoken character dialogue**, add `"All on-screen characters keep their lips closed and remain completely silent throughout."` at the end of the final shot AND remove `"character dialogue"` from the footer (otherwise models invent stray voiceover!).
- **Start-Frame / Start-End Frame Mode:** When your video model runs in strict Start/End Keyframe mode without auxiliary multi-image refs, remove all `{{Alias}}` binding lines and switch to plain character names — likeness comes 100% from the sharp Start Keyframe! Describe ONLY starting posture/facing and the transition toward the End Keyframe.

---

## 2. Camera-Visible Writing Discipline

Video models only see pixels and hear soundwaves — they cannot render psychology, metaphors, or abstract moods.

1. **Translate Feelings into Observable Micro-Behavior:**
   - **Bad:** *"She is shocked and secretly terrified."*
   - **Good:** *"Her pupils tighten; her fingers loosen and the paper slips two inches onto the table."*
2. **Anti-Negation Recall Rule:** Never write *"no dog"*, *"no tears"*, *"no phone on the table"* — negated nouns are summoned into frame. Write positive visible states (*"clear walnut tabletop with only a porcelain espresso cup"*).
3. **The Under-Acting Rule:** Video models amplify emotional adjectives and makeup (`"tears"` becomes sobbing meltdown; `"dark circles"` becomes black bruises). Write **understated physical micro-signals** (*"eyes redden slightly without spilling, throat swallows once"*). Even intense breakdown reads better as 2–3 restrained physical behaviors (*"both hands press against throat, lower lip trembles, single silent tear tracks down cheek"*) than *"sobbing hysterically in despair"*.
4. **The Failed-Action Rule:** When a character *tries and fails* to do something (cannot force a smile, cannot yell, cannot stand up), describe **ONLY the failed visible state**:
   - **Bad:** *"Tries to pull his lips upward into a smile, but fails."* (Model draws a full smile!)
   - **Good:** *"Cheek muscles twitch slightly while the mouth corners stay completely flat and eyes show zero crinkling."*
5. **Physical-Constraint Persistence Lock:** Models default to normal physics unless locked across the whole clip:
   - **Bad:** *"Speaking through a cracked door."* (Model swings the door wide open!)
   - **Good:** *"Heavy brass door chain pulled fully taut, door gap locked at one hand's width throughout the entire clip."*
6. **Strict Self-Containment & Zero Pronouns:**
   - Never write `he`, `she`, `they`, `that man`, or `the other person` — unbound pronouns cause identity swaps or duplicate characters! Always repeat `{{Name}}`.
   - Never write `"continuing from previous clip"` or `"same as before"` — the model cannot see earlier clips. Re-state initial spatial positions, absolute facings, props, weather, and lighting at the opening of every segment.
   - Never re-describe permanent appearance traits already on the Character Sheet (`{{LeadA}} (black hair, beige trench coat)` fights the reference sheet!). Write **only** scene-specific temporary states (*"damp hair clinging to temple, smudge of ash on right cheek"*).
7. **Facing & Eyeline Precision:**
   - At the start of **every shot**, state: **Position + Absolute Facing (`facing camera / back to camera / 3/4 profile facing screen-left / 3/4 profile facing screen-right`) + Exact Eyeline Target (`looking at {{LeadB}}` or `looking toward the north window`)**.
   - Omitting eyeline causes actors to stare straight down the lens!
   - **Frontal Eyeline Trap:** Never combine `"straight frontal shot"` with `"eyes looking toward screen-left"` — models snap the eyes back into the lens. Use **`3/4 profile facing screen-left`** or **OTS** with the looked-at person visible in blurred foreground.
   - Never write `"facing each other"` alone — models turn BOTH characters toward the camera!
   - After any **hard cut**, re-anchor facing AND briefly restate the shared spatial object (*"still seated across the same walnut diner table beneath the brass sconce"*) so the background doesn't morph into a different room.
8. **Lighting Continuity Rule:** When a Scene Plate is attached, let the plate govern primary key light and color temperature — do **not** invent a conflicting main light in the prompt. Only describe **localized/dynamic practical lights** (*"table lamp casts warm amber across right half of `{{LeadA}}`'s face"*) or room-anchored directional light on reverse angles not seen in the master plate. Never write vague `"dim lighting"`.
9. **Safe Ending Frame & Subtitle/Card Headroom:**
   - End every segment on a **settled, completed frame** (action finished, eyeline landed, lips closed). Cutting mid-swing or mid-turn breaks continuity.
   - Keep heads out of the top 15% if graphic title cards will overlay there, and out of the bottom 20% where dialogue subtitles sit.

---

## 3. 12 Harmful / Non-Rendering Prompt Patterns to Eliminate

| Harmful Pattern ❌ | What Actually Happens | Correct Replacement ✅ |
| :--- | :--- | :--- |
| Frequency timestamps (`"shakes head 3 times in 1s"`) | Ignored or robotic glitch | Intent-based motion: *"shakes head quickly twice"* |
| Fractional framing (`"occupies 1/3 of frame"`) | Ignored | Shot size + anatomical crop: *"chest-up MCU"* / *"small full figure in deep background"* |
| Static image buzzwords (`8K`, `UE5`, `RAW`, `masterpiece`) | Wastes prompt budget | Delete completely |
| `"Fade to black"`, `"vignette closes"`, `"slowly dims out"` | Renders ugly black halo artifacts | End on a crisp live frame; add fades in post-production |
| `"Steps into shadow"`, `"vanishes into darkness"` | Last 1–2 seconds turn pitch black | *"Halts in dim shadow with one thin rim of streetlight across cheekbones"* |
| Actor stands up inside a tight shot without camera tilt | Head shoots straight out top of frame! | Add *"camera tilts upward smoothly keeping top of head fully framed"*, OR split seated/standing into 2 shots |
| Continuous morphing VFX (`"blade bends"`, `"transforms seamlessly"`) | Severe mesh melting & limb distortion | Crisp transient burst: brief white flash, sparks, dust, shatter particles + sharp SFX |
| `"Subtitles: ..."` or asking model to draw dialogue captions | Triggers garbled burned-in text | Delete; burn clean subtitles in post-production |
| `"Continuing from last clip"`, `"same posture as above"` | Model has zero memory of previous clip | Explicitly re-state start posture, hand props, and facing |
| `"Everyone looks at her"` / `"The two lock eyes"` | Everyone stares straight at the camera | Specify absolute facings; use OTS or staggered individual reactions |
| `"No distortion, no extra fingers, no artifacts"` | Consumes tokens; useless or counterproductive | Delete; use only short concrete constraints (`"{{LeadA}} does not look into the camera"`) |
| Asking for `"tense orchestral BGM"` inside clip prompt | Music cuts abruptly across every clip seam | Delete; mix unified BGM under the assembled episode in post |

---

## 4. In-Frame Text, Screens, CCTV & Flashbacks Protocol

AI video models routinely garble printed words, corrupt numbers, and hallucinate fake logos:
- **Plot-Critical Text/Numbers (Times, Amounts, Case IDs, Messages):** Do **NOT** ask the video model to render them. Film the prop from behind, angled off-focus, partially covered by fingers, or as a glowing blank screen — then overlay crisp graphic title cards in post-production!
- **Non-Critical Surfaces:** Write every background sign, poster, phone, badge, and keypad as **text-free** (*"dark powered-off monitor"*, *"solid color poster"*, *"blank matte keypad with symbol icons"*, *"unbranded dark phone frame"*). Writing `"blurred illegible lines of text"` STILL generates crisp gibberish!
- **Writing / Signing Shots:** Film the side of the pen, hand knuckles, or reverse side of paper — never flat top-down front paper while writing (pen strokes expose garbled script). Follow with a clean static insert + post graphic card if needed.
- **Document / Screen Close-Ups:** Isolate **ONE single unmistakable graphic motif** (*"a single bold red stamp"*, *"one jagged crimson graph line on a clean dark screen"*, *"one ink signature across blank aged paper"*).
- **CCTV / Phone Playback / Flashbacks:**
  - Strip conflicting color-grade & warm-lighting clauses from the opening Style Sentence (keep medium/grain intact!), describe the specific look (`"grainy monochrome high-angle security camera feed"`) inside the shot, and attach a matching monochrome/desaturated Scene Plate!
  - If viewers must read content on a screen, cut to a full-frame screen shot. When an actor shares the frame with a screen, show only a simple silhouette/glow inside the screen — **never** attach the remote location's Scene Plate (or the model teleports the actor into the remote location!).

---

## 5. Dialogue, Lip-Sync & Audio Engineering

When generating native synced audio+video directly inside your video model:

### A. Lip-Sync Lock Rules (Highest Failure Risk in AI Video!)
1. **Explicit Lip-Motion Formula:**
   `{{Name}} moves lips clearly with every word, speaking ([<=15-word verbatim Voice Timbre tag]): "Exact spoken line." Lips close cleanly at the end.`
2. **Mandatory Closed-Mouth Lock on Silent Co-Stars:** Every silent on-screen character in the same shot MUST explicitly include **`lips pressed closed, silent`** — otherwise the model assigns the speaker's audio to the wrong face!
3. **Speaker Owns the Shot:** Introduce the speaking actor first in that shot's visual description. The character described with the most detail often steals camera focus and vocal attribution.
4. **Optimal Lip-Sync Framing:** Shoot dialogue in **`MCU` or `CU`** (front or 3/4 face visible) with **short spoken phrases (`≤ 8–12 words` per shot)**. Split long speeches across beats or cut to a listener reaction mid-line! Never attempt detailed lip-sync in `WS`, rear views, chaotic motion, or `ECU` (save `ECU` for silent micro-expressions after lips close).
5. **OTS Lip-Sync Rule:** Only the **camera-facing actor** speaks with visible lip-sync in an OTS shot. If the foreground back-of-head actor speaks, cut to the reverse OTS or explicitly tag the line as off-screen/over-shoulder muffled voice.

### B. `OS` / `VO` / Off-Screen / Phone Templates
| Audio Type | Exact Prompt Phrasing | Framing Guardrail |
| :--- | :--- | :--- |
| **Internal Monologue (`os`)** | `{{LeadA}} keeps lips firmly closed without speaking as {{LeadA}}'s internal thought voice speaks: "..."` | Avoid tight front `CU` (lips often twitch open); shoot 3/4 profile, back, hands, or POV! |
| **Narrator (`vo`)** | `Off-screen narration speaks ([low calm male voice, steady pace]): "..."` | If zero actors speak all clip, add silent-cast lock & adjust footer. |
| **Off-Screen Character** | `From off-screen, [Role]'s voice calls out ([50s sharp urgent female voice]): "..."` | Do NOT attach their character sheet if they never enter frame; describe voice timbre explicitly. |
| **Phone / Radio / Recording** | `From the phone held at {{LeadA}}'s ear, {{LeadB}}'s filtered voice speaks ([low tense male voice]): "..."` | Listener `{{LeadA}}` keeps lips closed while listening. |

### C. Spoken Subtext & Performance Craft
- **Tone + Physical Anchor (Never Generic Emotion Words):**
  - Instead of *"angrily"* -> *"low clenched-jaw growl, shoulders rigid, knuckles pressing down against the tabletop."*
  - Instead of *"scared"* -> *"thin shaky breath, pitch rising involuntarily, shoulders pulled inward."*
  - Instead of *"cold"* -> *"flat quiet delivery, clipped pauses, eyelids barely lifting."*
- **One Dominant Emotion per Line:** Never stack conflicting moods inside a single sentence; split turns across two lines or two shots.
- **"Say-vs-Do" Subtext Cracks:** Highest cinematic polish comes from visual contradiction — smiling politely while fingers crush a paper cup below frame edge.

### D. 6 Dialogue Staging Patterns (Eliminate Talking-Head Monotony)
Whenever one static framing holds dialogue longer than `~5 seconds` without a dramatic shift, insert a motivated staging beat (every cut must answer *"why must the audience see this right now?"*):
1. **Shot-Reverse-Shot (`SRS`):** Crisp hard cut timed to speaker handoff; speaker faces camera in `MCU`.
2. **Listener Reaction Cut:** Mid-speech during a long line, cut to listener `MCU` (`lips closed` + 1 micro-action: jaw clench, swallow, gaze dart) while speaker continues off-screen.
3. **Prop Insert (`1–2s`):** When dialogue references a crucial object (folder, watch, key), cut to tight tactile material/light detail, then cut back.
4. **Environmental Punctuation:** Rain hammers harder, fluorescent tube flickers, hallway shadow shifts across door crack — synced with sharp SFX at emotional turn.
5. **3-Beat Eyeline Match:** `Actor looks toward off-screen anchor -> Cut to anchor object/person -> Cut back to actor's altered reaction`.
6. **Framing Weight Shift (No Cut):** Slow dolly or gentle lateral shift during a power reversal so the newly dominant actor physically grows larger in frame.

### E. Multi-Actor Blocking Hierarchy & 180° Axis
- **Max 3 Detailed Actors per Frame:** Beyond 3 described individuals, faces blend or vanish. Keep leads ≤3 and group remaining figures as a defined background crowd.
- **Staggered Bystander Reactions:** Write `2–3` staggered individuals (*"man on the right freezes first; half a beat later woman on the left sets down her glass"*) — writing *"everyone gasps in unison"* generates robotic synchronized clones!
- **3 Spatial Depth Anchors for 2+ Actors:** Always state (1) Shot Size, (2) Relative Scale (*"chest-up foreground"* vs. *"smaller full figure three paces back"*), and (3) Visible Separator (*"separated by the walnut booth table"* / *"three steps of wet concrete between them"*). Match spacing to lens (`≤1 step -> MS/MCU`, `2–5 steps -> MS/WS`, `>5 steps -> WS or alternating singles`).
- **Confrontation Blocking Priority:**
  1. **Over-the-Shoulder (OTS):** Foreground shoulder belongs to whoever currently exerts pressure!
  2. **Foreground/Background Depth:** Near actor back-to-camera (large), far actor facing camera (smaller).
  3. **Side Profile Confrontation:** Use cautiously; breaks down quickly during fast movement.
  4. **Both Facing Camera Side-by-Side:** **NEVER use for confrontations** — looks like a talk show!
- **Landmark 180° Axis Rule:** The 180° rule also governs actors relative to fixed room landmarks (doors, windows). If the doorway sat behind `{{LeadA}}` on screen-right in Shot 1, when `{{LeadA}}` glances back toward the door in Shot 2, `{{LeadA}}` must look screen-right!

### F. Two-Layer Diegetic Sound Design (`<...>`)
Embed sound cues inline at the exact beat they occur — never dump them at the bottom:
1. **Ambient Bed:** Continuous low-level room tone copied **verbatim** across every segment in the same scene (e.g., `<steady rain drumming softly against glass, faint diner refrigerator hum>`) so audio beds don't jump at cut seams. Update immediately upon entering a new space (stop writing `"outdoor rain"` once indoors -> `"muffled rain beyond closed glass"`).
2. **Event SFX:** Grounded to a visible physical trigger (`<heavy manila folder slaps onto walnut table>`, `<ceramic saucer clinks sharply>`). Never write vague `<dramatic sound>`.
3. **Narrative Sound Techniques:**
   - **Pre-Peak Silence Drop:** Cut ambient bed cleanly for `0.5s` right before a slap, gunshot, or bombshell line!
   - **Audio Cliffhanger:** Amplify or cut off a crisp sound in the final `0.5s` (e.g., approaching footsteps stopping outside the door).
   - **J-Cut / L-Cut Sound Bridges (Cross-Scene):** Introduce the next scene's ambient sound in the final `0.5s` of the outgoing clip (J-cut), or carry the outgoing ambient tail into the first `0.5s` of the incoming clip (L-cut). Use ambient sound only — never bridge spoken dialogue across clip generations!
   - **Diegetic Music Only:** Radio, jukebox, or live band visible/motivated in-world is allowed with explicit source & volume (`<faint tinny jazz from counter radio>`). Non-diegetic score/BGM belongs strictly in post-production!
