# Guide 03 — Visual Style System, Character Turnarounds, Scene Plates & Asset QA

Visual consistency across a 10-episode series is won **before** a single video clip is rendered. This guide establishes strict **Style Vocabulary Silos**, **Anti-Same-Face Cast Engineering**, **Ghost-Mannequin Character Sheets**, **16:9 Master Architectural Plates**, and a **14-Defect Asset QA Matrix**.

---

## 1. The Style Lock System

Write **two verbatim style anchors** into your project `README.md` and copy them character-for-character across the entire series (paraphrasing `"stylized 3D animation"` into `"3D animated movie"` shifts shaders between clips!):

1. **Master Style Sentence (35–65 words):** Used at the very start of every **Scene Plate**, **Prop Sheet**, and **Video Prompt**.
   - **Formula:** `[Medium & Format] + [Imaging Stock / Linework] + [Color Palette & Contrast] + [Primary Lighting Tendency]`
   - Describes **HOW** the image is rendered — never characters, locations, or plot.
2. **Asset Style Sentence (Character Turnarounds Only):** If your Master Style Sentence includes environmental/night lighting (*"neon rain streets"*, *"candlelit hall"*), strip the lighting clause for the Asset Style Sentence so neutral-gray studio turnarounds don't hallucinate street backgrounds.

### Strict 3-Medium Vocabulary Silos (NEVER Cross-Contaminate!)

| Dimension | `photoreal` (Live-Action) | `anime2d` (2D Animation / Illustration) | `cg3d` (3D Animation / Stylized CG) |
| :--- | :--- | :--- | :--- |
| **Medium Anchor** | *Photorealistic live-action photographic texture* | *2D hand-drawn cel-shaded animation / illustration* | *3D stylized animated CG render* |
| **Imaging / Line** | *35mm color negative organic fine grain* (period/noir) or *full-frame digital cinema capture* (modern) | *Crisp dark linework with subtle hand-drawn weight variation, flat color fills, 1–2 cel shadow tiers* | *Distinct PBR material response, soft subsurface skin scattering, clean specular separation* |
| **Lighting Language** | Technical lighting sentence (source, angle, Kelvin/warmth, softness, contrast ratio, falloff) | Stylized lighting (*bold two-tone light/shadow split, crisp shadow edge, bright clean value key*) | Single primary sculptural key light + gentle bounce fill |
| **FORBIDDEN Words** | `lineart`, `cel-shaded`, `anime`, `illustration`, `painterly`, `2D` | `skin pores`, `35mm film`, `photo`, `lighting ratio`, `volumetric fog`, `cinematic`, `photorealistic proportions` | `skin pores`, `film negative`, `photograph` *(unless intentionally hybrid 3D-to-2D cel)* |

> **2D Anime Brightness Warning:** Image models default to dark, moody painterly concept art on anime prompts. Always include explicit brightness anchors (*"high-key luminance, clean luminous colors, flat cel-shading, crisp outlines"*) and use a **light neutral gray (`#8f8f91`)** studio background for 2D turnarounds.

### Banned Prompt-Drift Phrases (What Breaks AI Images)

| Avoid Writing ❌ | Failure Mode Caused | Write Instead ✅ |
| :--- | :--- | :--- |
| `cinematic`, `movie still`, `widescreen`, `blockbuster`, `film frame` | Adds black letterbox bars or glossy stock-poster lighting | `Photorealistic live-action photographic texture` + specific stock/capture |
| Negative phrasing: `no people`, `no text`, `without glasses` | Negation **summons** the forbidden noun into the image! | Positive phrasing: *"All seats and walkways remain completely empty; blank smooth surfaces."* |
| Conditional phrasing: `if night then...` | Renders BOTH branches simultaneously | Decide first; write ONLY the active branch |
| `camera`, `tripod`, `softbox`, `studio lights`, `bokeh`, `shallow DOF`, `lens` | Draws physical camera gear into frame or blurs vital scene details | Describe **viewpoint geometry**: *"Viewed from a 45-degree three-quarter angle slightly above eye level"* |
| `aesthetic`, `atmospheric`, `premium`, `epic`, `masterpiece`, `8K`, `UE5` | Wastes attention tokens; produces glossy AI-slop defaults | Concrete material, surface wear, color value, and light direction |
| `rim light`, `glowing edge`, `backlit outline` | Creates fake plastic cutout halo around silhouettes | Single motivated key light + soft wall/floor bounce fill |
| `skin blemishes`, `dark circles` | Renders as blood spots or heavy bruising | *"A few faint light-brown freckles"* / tired posture (*"slightly drooped shoulders"*) |
| `remove gibberish text`, `no garbled letters` | Triggers MORE gibberish signage! | Omit the word "text"; write *"blank matte screens, unprinted paper, solid color posters"* |
| Real celebrity names, living actors, or trademarked brands | Unstable likeness drift + legal/IP risk | Pure original anatomical & design features |

---

## 2. Curated Style Sentence Library (Ready to Copy Verbatim)

### Photoreal (`photoreal`)
- **90s Neon Noir:** `Photorealistic live-action photographic texture, 35mm color negative film with fine organic grain and subtle halation, warm amber highlights against deep bottle-green shadows, slightly faded low contrast, warm tungsten key light against cool ambient spill.`
- **Rainy Neon Night:** `Photorealistic live-action photographic texture, coarse color negative grain with mild highlight bloom, night street neon signage casting magenta and cyan-green reflections across damp pavement, deep cool-blue shadows.`
- **Teal & Orange Action Thriller:** `Photorealistic live-action photographic texture, 35mm color negative fine grain, crisp cyan shadows contrasted with warm amber skin tones and highlights, rich saturation, hard directional side lighting at roughly 4:1 contrast ratio.`
- **Soft Urban Modern Drama:** `Photorealistic live-action photographic texture, clean full-frame digital capture, crisp detail, high-key luminous low contrast, cream white, muted slate-blue and warm beige palette, broad diffused window daylight at roughly 2:1 contrast ratio.`
- **Cool Crime Procedural / Mystery:** `Photorealistic live-action photographic texture, full-frame digital capture, desaturated steel-blue and ash-gray palette, medium-high contrast, cool overhead or single-side directional lighting with deep dark shadow pockets.`
- **Gritty Low-Key Prestige Drama:** `Photorealistic live-action photographic texture, 35mm color negative fine grain, muted olive-brown and charcoal palette, low-key single-side window light at roughly 4:1 contrast ratio, deep shadows preserving subtle texture.`
- **Period Historical Realism:** `Photorealistic live-action photographic texture, 35mm color negative grain, muted ochre, dark crimson, weathered wood-brown and faded ivory, soft natural overcast daylight or warm oil-lamp practical lighting.`

### 2D Animation & 3D CG (`anime2d` / `cg3d`)
- **Classic Cel Anime (`anime2d`):** `2D Japanese cel-shaded animation illustration, crisp uniform dark outlines, flat color fills paired with one clean hard-edged shadow tier, bright clean medium saturation, lighting expressed through bold two-tone light and shadow shapes.`
- **1990s Hand-Painted Anime (`anime2d`):** `1990s hand-drawn cel animation frame, slightly thicker organic ink lines with subtle hand-drawn jitter, warm slightly muted retro palette, delicate analog film grain and subtle highlight halation, single hard-edged shadow tier.`
- **Modern Luminous 2D Drama (`anime2d`):** `Clean modern 2D animation illustration, slender refined outlines, flat fills with soft localized gradients, high-key luminous bright colors, slate-teal, vermilion, ivory and ochre palette, two controlled shadow tiers, gentle ambient lighting.`
- **Graphic Comic Book (`anime2d`):** `Bold graphic comic book illustration, heavy black ink outlines, flat primary color fills with subtle halftone shading, stark solid-black cast shadows, high saturation and punchy contrast.`
- **Painterly Digital Illustration (`anime2d`):** `2D digital painterly illustration, visible textured brushwork and layered color planes combining soft and crisp edges, muted warm-slate palette, single directional light carving form.`
- **Stylized 3D CG Animation (`cg3d`):** `Stylized 3D animated CG render with semi-realistic stylized proportions, soft subsurface skin glow, clearly differentiated woven fabric, brushed metal and matte wood roughness, rich controlled palette, sculpted by a single clean key light.`
- **3D-to-2D Cel-Shaded (`cg3d`):** `3D cel-shaded toon render, crisp contour edge outlines around 3D forms, two-step hard-edged cel shadows, bright clean saturated colors.`

---

## 3. The Anti-AI-Plastic Protocol

Apply all 5 rules to **Photoreal** projects (and rules 1–4 to **3D CG**):
1. **Single Motivated Key-Light Technical Sentence:**
   `[Light source] + [Direction & elevation] + [Color temperature] + [Hard/Soft quality] + [Contrast ratio] + [Distance falloff]`
   *Example:* *"Overcast daylight streaming through the left-wall window from slightly above eye level, cool neutral tint, softly diffused, 2:1 contrast ratio, gradually darkening deeper into the room."*
   (Writing two competing key lights generates conflicting double shadows!)
2. **Material + Surface Finish + Current Wear:** Write *"oxidized darkened brass doorknob polished bright along the grip edge"* — never *"metal handle"* or *"luxury texture"*.
3. **2–3 Era-Grounding Artifacts:** Anchor period/setting with concrete everyday items (rotary wall phone, enamel mug, worn brass ashtray, green banker's lamp) so models don't drift toward modern stock minimalism.
4. **Lived-In Wear Marks:** Chipped table corners, slightly scuffed floorboards along doorways, faint lighter rectangles on walls where frames hung. Describe **permanent wear**, never mid-action messes.
5. **Credible Imperfection & 60/30/10 Palette:** Natural facial asymmetry (photoreal only — see below), micro-surface texture, and a 60% base / 30% secondary / 10% accent color hierarchy anchored on concrete objects (e.g., a dark oxblood case folder). Note: dominant colors in the Style Sentence bleed onto props/blood — explicitly lock colors of story-critical items.

---

## 4. Anti-Same-Face Cast Engineering & Voice Timbre Lock

AI models gravitate toward one generic attractive face for every same-age/same-gender character. Prevent cast collapse **before generating a single turnaround**:

1. **Identify Confusable Pairs:** Flag any characters of similar age/gender who share scenes, social class, or rivalry.
2. **Enforce ≥ 2 Non-Color Differentiators per Pair:** Separate them by **craniofacial bone structure / jaw proportion**, **hair silhouette**, **height & shoulder build**, **wardrobe silhouette**, **value contrast (dark vs. light)**, and **1 iconic wearable anchor** (glasses, watch, scarf).
3. **1–2 Story-Rooted Signature Details:** Tied to background/habit, never reused across two characters, with at least one legible in a wide full-body shot (head/neck/torso level). Never use bruises/dark circles/blood as permanent identity traits!
4. **9-Field Executable Voice Timbre Lock (Store in `cast/<Name>.md`, copy a concise `≤15-word` tag verbatim on every first dialogue turn per clip):**
   `[Perceived gender] + [Perceived age] + [Pitch: high/mid/low] + [Resonance/texture] + [Crispness/gravel] + [Cadence/habit] + [Breathiness] + [Distinctive trait or none] + [Articulation]`
   *Example:* *"Mid-30s male voice, low chest resonance, dry slight gravel, unhurried clipped phrasing, steady breath, crisp enunciation."*

---

## 5. Character Turnaround Sheets (`templates/character_sheet_prompts.md`)

### Why the Ghost-Mannequin Headless 3-View Sheet Wins for Video Consistency
Default to a **16:9 3-Panel Sheet** containing **EXACTLY ONE FACE**:
- **Left Panel:** Large front-facing head-and-shoulders portrait (eyes neutral, level gaze, lips naturally closed) — **the ONLY face on the sheet**.
- **Center Panel:** Full-body front wardrobe presented via **ghost-mannequin / invisible-body apparel framing** — garments hold three-dimensional body form, natural hands emerge from cuffs and shoes from hems, but the collar opens to continuous background gray with **no head or second face**.
- **Right Panel:** Full-body rear view (180° back to camera) — locks back hair silhouette, rear coat seams, and footwear heels.

**Why this prevents identity drift:**
1. Video models read reference images literally. Putting **two faces** on one turnaround (close-up + tiny full-body head) makes the model oscillate between them, causing face drift across cuts.
2. A tiny full-body face on a 16:9 sheet has only a few dozen pixels — video models copy that blurry micro-face into medium shots! Blurring/censoring it fails too (models render a smooth mannequin head). Removing the center head forces 100% facial identity from the sharp left close-up.

### Alternative Sheet Types
- **Clearface 3-View:** Center panel includes full head — use for client casting previews or posters; warn that video identity drift risk is higher.
- **Non-Human Creature 3-View (`Front / Exact Left Profile / Rear`):** Animals, robots, and non-clothed creatures include the head in all 3 views because ghost-mannequin collars don't apply and side profiles define species anatomy.
- **Casting Portrait (`3:4` or `9:16`):** Single 3/4 bust portrait on neutral gray for quick casting approval.
- **Crowd / Group Sheet (`16:9`):** 2–4 visibly distinct individuals standing side by side on neutral gray for recurring background factions (courtroom gallery, guards, diners) — prevents identical-clone crowds!

### Subject Paragraph Rules (Strict Medium Split)
- **Photoreal (~160–240 words):** Include 3–4 relative bone-structure ratios (e.g., *"cheekbones slightly wider than jaw, softly rounded low jaw angle"*), 2–3 surface micro-textures (`[zone] + [texture] + [optical finish]`), and **2 quantified facial asymmetries** (e.g., *"left brow ridge sits ~2mm higher than right"*).
- **2D Anime / 3D CG (~100–160 words):** **OMIT** bone-structure ratios and quantified asymmetry — writing photoreal anatomy metrics drags 2D anime into dark painterly concept art! Describe clean face shape, eye/brow style, hair clump silhouette, and costume layers.
- **Anatomical Coordinate Lock for Scars/Moles:** Always specify **character's own left/right** (*"2mm pale-brown mole 1cm below the character's own outer left eye corner"*) — remind the generator that rear view places it on the opposite image side. Describe healed scars as *"flat pale healed scar close to skin tone"* (bare `"scar"` renders as a fresh bloody gash).
- **Detachable Story Props:** Never draw props that get handed off or removed during the plot (ring, hair pin, phone, folder) onto the base sheet — otherwise the item duplicates when shown alone on a table!
- **Base-Only Variant Derivation:** Always derive outfit/age variants from `cast/<Name>.default.png` using the **Variant Prefix** (listing ONLY what changed in `Hair -> Face -> Top -> Waist -> Bottom -> Shoes` order; never write `"no longer wearing X"`!). Never chain `Variant B` from `Variant A` — drift compounds every generation.

---

## 6. Master 16:9 Architectural Scene Plates (`templates/scene_plate_prompts.md`)

- **Always Generate a 16:9 Master Empty Plate FIRST — Even for 9:16 Vertical Series!** Vertical scene plates crush rooms into narrow corridors; a 16:9 **3/4 oblique two-wall plate** (`~45°` into a room corner showing two adjacent walls + 3 depth layers + `1–2` fixed anchor landmarks) gives both image and video models true volumetric understanding.
- **Clean Default State:** Generate the cleanest baseline first (typically daytime, doors shut, drawers closed, lamps off, screens blank). **Text prompts cannot turn off a glowing lamp or open a closed hatch baked into a reference plate** — create derived state plates for major visual shifts.
- **Full-Bleed Edge Lock:** Explicitly state that the top pixel row is real ceiling/sky, bottom row is real floor, and left/right edges continue real walls — prevents decorative frames, black bars, or scroll borders on historical/ink-wash styles.
- **No Location Proper Nouns in Body Text:** Keep `"Central Precinct Interrogation Room 4"` in the filename/header only — putting proper nouns inside the image prompt causes models to paint giant neon signs of the room's name on the wall!
- **Same-Light State Variant vs. Lighting/Time Swap:**
  - *Same lighting, changed state (e.g., After Fight):* Use the **Master-Space Prefix** (locks architecture + lighting + palette, updates state).
  - *Changed time/lighting (Day -> Night / Power Outage / CCTV):* Use the **Lighting-Swap Prefix** (locks ONLY architectural geometry, wall materials, furniture positions, and viewpoint — explicitly releases lighting direction, color temperature, and window brightness so daylight doesn't leak into night plates!).
- **Reverse-Angle & Special-Angle Plates:** Whenever your storyboard cuts 180° to look behind the master camera (or high overhead / looking in from outside a window), generate a dedicated plate referencing the master plate (`templates/prompt_reverse_angle.md`). **Never** copy screen-side lighting (`"light from screen-left"`) or write `"mirror"` / `"swap left and right"` — lock lights to physical room fixtures (`"the same north window"`) and explicitly name the opposite wall's unique landmarks!

---

## 7. Key Prop Sheets & Multi-Panel Storyboard Grids (`templates/prop_sheet_prompt.md`)

- **Key Prop Threshold:** Build a dedicated `cast/<Prop>.md` only if the prop appears detached from hands (tabletop/insert/passed between actors) AND either recurs across 2+ clips or carries a plot-critical beat.
- **Studio Setup:** `1:1` ratio (`16:9` for swords/scrolls/vehicles), seamless pure white background (use light neutral gray `#d8d8da` for white paper/jade/porcelain so edges don't vanish), 45° oblique overhead view occupying ~60% of frame, soft upper-left key light + grounded contact shadow, zero hands or tables.
- **Dual-Sided Props:** If both front and back appear (smartphones, envelopes, ID badges), render **front and back side-by-side** — otherwise models illuminate the back of a phone as a screen!
- **Multi-Panel Storyboard Grids (Optional Pre-Video Lock):** When locking complex 1–4 beat blocking without 3D previs, use exact aspect grids (`9:16` project: `1x2` = `1:1`, `1x3` = `16:9`, `2x2` = `9:16`; `16:9` project: `2x1` = `1:1`, `3x1` = `9:16`, `2x2` = `16:9`), explicitly stating `"arranged side-by-side in one horizontal row"` so panels don't stack vertically, and strip all dialogue/text/speech bubbles.

---

## 8. Asset QA Inspection & 14-Defect Repair Matrix

Inspect every generated asset before locking it into `cast/`. **Default to fixing the prompt and regenerating** — re-rolling an unchanged prompt repeats the defect. Use **In-Place Spot-Edit** (attaching the generated PNG as reference and changing 1 isolated defect) ONLY when overall likeness and layout are great and only a minor localized flaw exists. **Never attach an old image when fixing style drift** (it locks in the old style).

| Defect Spotted | Prompt Fix (Regenerate) | Localized In-Place Spot-Edit Clause |
| :--- | :--- | :--- |
| **Center mannequin drew a head / 2nd face** | Remove any facial/hair phrases accidentally scoped to center panel; reinforce empty collar; switch image model if persistent | *"Make the center front outfit's collar an empty open neckline with continuous gray background above; heads belong strictly to left and right panels."* |
| **Mannequin neck peg/plastic stand visible** | Switch to a model with stronger invisible-mannequin adherence | *"Show only the interior rear collar fabric inside the open neckline, with zero neck, stand, or skin."* |
| **Clipped head/feet touching frame edge** | Trim Subject paragraph length (`photoreal ≤200w`, `2D ≤130w`) so layout instructions aren't crowded out | *(Regenerate)* |
| **3 panels don't match same person/outfit** | Describe hair, clothes, and accessories once globally — never split per panel | *"Match the inconsistent panel's hair and outfit exactly to the other two panels."* |
| **Glossy AI-plastic look** | Add micro-surface textures (pores/matte zones, fabric weave/creases, stray hairline wisps) + remove `rim light` | *"Add natural matte skin texture, woven fabric creases, and fine stray hair strands while keeping identity identical."* |
| **Confusable leads look like twins** | Widen bone-structure ratio, hair silhouette, and collar/outfit contrast in `## Spec`; regenerate ONLY the newer character | *(Regenerate)* |
| **Style drift across assets** | Verify verbatim Style Sentence at start, positive medium restatement at end, and zero cross-medium words | *(Regenerate without old image ref)* |
| **Unrequested gibberish text / fake logos** | Rewrite prop/sign as blank smooth surface, dark powered-off screen, or solid color block | *"Replace all lettering on [surface] with a smooth blank surface matching surrounding material."* |
| **Flat wallpaper-like room front view** | Delete `"facing straight"` / `"symmetrical"`; enforce 45° 3/4 two-wall oblique corner framing | *(Regenerate)* |
| **Conflicting double shadows** | Delete secondary lights; retain exactly ONE technical key-light sentence | *(Regenerate)* |
| **Black letterbox bars or decorative borders** | Delete `cinematic` / `movie` / `widescreen`; verify Full-Bleed Edge block | *"Extend the real ceiling, floor, and side walls smoothly out to all four outer edges, removing borders."* |
| **Reverse-angle room plate mirrored master** | Remove `"mirror/swap"`; explicitly describe opposite wall landmarks + room-anchored lighting | *(Regenerate using reverse-angle template or `director3d --empty-plates`)* |
| **Baked-in wrong fixture state (lamp on, door open)** | State exact initial closed/off state in Subject paragraph | *"Turn off [lamp/screen] and close [door/drawer] while keeping all other room geometry identical."* |
| **Storyboard grid stacked or sub-divided** | Explicitly state `"R rows × C columns side-by-side"` and remove trailing bullet checklists | *(Regenerate)* |
