# Character Sheet Prompt Templates (Ghost-Mannequin 3-View Identity System)

Copy the exact block matching your project medium (`photoreal`, `anime2d`, or `cg3d`), replace `<<...>>` placeholders, and keep the **[Layout]**, **[Framing]**, **[Lighting]**, and **[Anatomical Markers]** blocks verbatim so image generators maintain strict panel discipline.

> **Why Ghost-Mannequin (Headless Center)?** Keeping **EXACTLY ONE FACE** on a 16:9 sheet (the sharp left head-and-shoulders portrait) prevents AI video generators from oscillating between two faces or copying blurry 30px full-body heads into medium shots. See [Guide 03](../guides/03_style_and_asset_bible.md#5-character-turnaround-sheets-templatescharacter_sheet_promptsmd).

---

## 1. Humanoid Ghost-Mannequin 3-View (16:9 Default)

### Base Character Prompt Skeleton (Fill `<<...>>` + Pick ONE Lighting Block Below)

```text
<<ASSET_STYLE_SENTENCE from README.md (verbatim)>>

<<SUBJECT_PARAGRAPH:
- Photoreal (160–240 words): apparent age, gender, stature/build, ethnicity & skin undertone, 3–4 relative bone-structure ratios, brows/eyes/nose/lips (neutral expression, lips naturally closed, level gaze), 2–3 micro-textures, 2 quantified subtle facial asymmetries, hair parting/strands, anatomical marks, head-to-toe wardrobe (cut, fabric, color, wear, 1–2 signature details, shoes). End with positive medium restatement.
- 2D Anime / 3D CG (100–160 words): OMIT bone ratios and quantified asymmetry; describe clean face silhouette, eyes/brows, hair groups, build, head-to-toe outfit & colors. End with positive medium restatement.>>

[CHARACTER & LAYOUT PRIORITY] The description above governs solely the character's physical identity, proportions, hair, wardrobe, and worn accessories; panel layout, camera angles, cropping, and stance strictly follow the specifications below, preserving natural height proportions for the character's age and build.

[COMPOSITION & SEAMLESS BACKGROUND] 16:9 horizontal turnaround displaying exactly three views from left to right: an enlarged front head-and-shoulders portrait, a ghost-mannequin front dressed body, and a full-body rear view. The center panel uses invisible-mannequin apparel photography: garments hold natural three-dimensional body volume with an open empty neckline revealing only the inside rear collar fabric, and continuous solid background gray above the collar; the head, neck, hair, hats, and headwear belong strictly to the left and right views. Show only these three views with no side profile or extra panels. All three views share one smooth, uniform seamless neutral gray background and floor (<<#7f7f82 neutral gray for photoreal/cg3d OR #8f8f91 light neutral gray for anime2d>>), consistent brightness throughout, clean spacing, with zero borders, dividing lines, labels, or rulers.

[LEFT PORTRAIT] Facing directly forward toward camera with calm, neutral expression. Minimal headroom (2%–3% of image height); crown-to-chin spans roughly 50%–55% of image height. Displays full hair silhouette, face, jawline, neck, both shoulder roots, and collar; outer shoulder edges crop gently and upper chest extends cleanly to the bottom edge. Face crisp and sharp.

[CENTER FRONT & RIGHT REAR] The center front dressed figure spans from the empty open collar and shoulder line down to shoe soles, with natural relaxed hands emerging from cuffs and shod feet beneath hems, continuous gray background above the collar. Shoulder line, waistline, and shoe soles align horizontally at identical scale with the right rear view. The right view faces completely away from camera from crown to shoe heels, showing rear hair styling, nape, back garment tailoring, trousers/hem, and heels.

[STANCE & ORTHOGRAPHIC SCALE] Grounded, relaxed casting stance with subtle weight shift onto one leg and balanced shoulders; hands hang naturally relaxed at sides (unless the description specifies a worn/carried shoulder strap or tucked item, mirrored consistently across front and rear). Center and rear figures share identical posture, scale, eye-level orthographic perspective, and ground baseline.

<<PASTE EXACTLY ONE [LIGHTING & SURFACE] BLOCK FROM SECTION 2 BELOW>>

[SIGNATURE ANATOMICAL MARKERS — DELETE THIS ENTIRE BLOCK IF NONE]
<<List each scar, mole, birthmark, or tattoo on its own line using character's own left/right coordinates>>
Render every marker above faithfully without omission. Left and right strictly reference the character's own body (never viewer left/right): therefore body/garment marks appear on opposite horizontal sides between the center front and right rear views while maintaining identical vertical alignment relative to joints and features. Facial markers appear crisp in the left portrait and on the rear view whenever visible from behind.
```

---

## 2. Medium-Specific `[LIGHTING & SURFACE]` Blocks (Pick ONE Verbatim)

### Option A — `photoreal` (Live-Action)
```text
[LIGHTING & SURFACE] Broad soft key light from front-upper-left sculpts face and garments, paired with subtle front fill preserving natural shadow depth. Unretouched real skin: fine pores visible beside nose and forehead, faint peach fuzz on cheeks, modest natural sebum sheen along nasal bridge and mid-forehead with matte surfaces elsewhere, gentle organic skin-tone variation. Fabrics display authentic weave and natural joint creases. Identical light direction, color temperature, and contrast across all three views, even background luminance, soft grounded contact shadows beneath shoes.
```

### Option B — `anime2d` (2D Animation / Cel / Illustration)
```text
[LIGHTING & SURFACE] All three views share unified stylized shading: lit surfaces face front-upper-left, shadow planes fall in one consistent direction, grounded flat contact shadow under feet. Linework exhibits subtle hand-drawn weight modulation with tiny organic registration variance against color fills; restrained cel shadow tiers, concise garment fold lines, and luminous palette strictly matching the opening medium style.
```

### Option C — `cg3d` (Stylized 3D CG Animation)
```text
[LIGHTING & SURFACE] Broad soft key light from front-upper-left defines volume with controlled front fill preserving shadow depth. Skin, woven cloth, leather, and brushed metal show clearly distinct roughness and specular response; fabrics crease naturally at elbows and knees; palette matches the opening 3D render style. Identical lighting direction, temperature, and contrast across all three views, uniform gray studio backdrop, soft grounded contact shadows beneath footwear.
```

---

## 3. Clearface Variant Patch (Optional — For Casting/Poster Review Only)
To show a full head on the center figure (higher face-drift risk if used as a video reference), swap two clauses in Section 1:
- In `[COMPOSITION & SEAMLESS BACKGROUND]`: replace `"ghost-mannequin front dressed body ... belong strictly to the left and right views."` with `"full-body front view facing camera."`
- In `[CENTER FRONT & RIGHT REAR]`: replace the opening sentence with `"The center full-body front view spans from crown to shoe soles, displaying the exact same face as the left portrait, natural relaxed hands from cuffs, and shod feet beneath hems."`

---

## 4. Non-Human Creature / Robot 3-View (16:9 — Front / Profile / Rear)

Use for animals, mechs, robots, or non-humanoid entities (all three panels include the head):

```text
<<ASSET_STYLE_SENTENCE from README.md (verbatim)>>

<<CREATURE_SUBJECT (100–160 words): species/chassis, real-world size comparison, fur/scale/metal pattern & colors, head/eyes/ears/snout, limbs/wings/tail, worn gear/collar, anatomical markers. End with positive medium restatement.>>

[CHARACTER & LAYOUT PRIORITY] The description above defines anatomy, scale, surface materials, markings, and worn gear; layout, angles, and pose strictly follow below.

[COMPOSITION & SEAMLESS BACKGROUND] 16:9 horizontal turnaround showing exactly three full-body views of the same creature from left to right: straight front view, exact side profile facing screen-left, and full rear view. All three views show the complete head and body at identical scale on one smooth, uniform neutral gray seamless background and ground plane, clean spacing, zero borders, dividing lines, labels, or rulers.

[THREE VIEWS & SCALE] Left panel faces camera straight-on with sharp clear features; center panel shows an exact left-facing profile capturing body silhouette, muzzle/head profile, back line, and tail; right panel faces completely away showing rear head, back, and tail. Full height framed with modest top/bottom margin, orthographic eye-level alignment along one shared ground baseline, neutral resting stance (four feet planted / wings folded / consistent hover height).

<<PASTE ONE [LIGHTING & SURFACE] BLOCK FROM SECTION 2>>
```

---

## 5. Derived Outfit / Age Variant Prefix (ALWAYS Reference Base `default.png`)

Attach `cast/<Name>.default.png` as `{{CharBase}}`. Replace the entire Subject Paragraph with this prefix + keep all `[LAYOUT]` / `[LIGHTING]` blocks verbatim:

```text
<<ASSET_STYLE_SENTENCE from README.md (verbatim)>>

{{CharBase}} is the base appearance of this exact same individual. Strictly preserve their craniofacial bone structure, facial proportions, eye color, skin undertone, stature, and anatomical markers; change ONLY the following elements to the new look: <<CHANGED_ITEMS ONLY in order: hair -> face -> top -> waist -> bottom -> shoes (write ONLY new visible state; NEVER write "no longer wearing X")>>. Everything not mentioned above remains identical to {{CharBase}}.
```

> **Cross-Age Variant Swap:** If aging a character up or down (childhood / elder), replace `"Strictly preserve their craniofacial bone structure, facial proportions, eye color, skin undertone, stature, and anatomical markers"` with `"Preserve recognizable facial features, eye color, skin undertone, and anatomical markers"` — and specify youthful fullness or mature bone prominence in the changed items.

---

## 6. User-Reference-to-Turnaround Prefix

When converting a user's single photo/sketch (`{{UserRef}}`) into a clean 16:9 production sheet, insert immediately after `<<ASSET_STYLE_SENTENCE>>` and before `<<SUBJECT_PARAGRAPH>>`:

```text
{{UserRef}} is the visual appearance source for this character. Preserve the person's facial likeness, hair silhouette, body build, garment design, and color scheme, re-rendered cleanly in the opening visual style as a standardized character sheet; strictly follow the layout, background, and neutral stance specified below without inheriting {{UserRef}}'s composition, background, or pose.
```

---

## 7. Recurring Crowd / Faction Group Sheet (2–4 Distinct Individuals)

```text
<<ASSET_STYLE_SENTENCE from README.md (verbatim)>>

A group casting reference sheet for <<FACTION_NAME, e.g. precinct uniformed officers / café patrons>>: <<2 to 4>> visually distinct individuals standing side-by-side at medium-full framing on a smooth neutral gray seamless studio backdrop with natural spacing between them. <<Describe shared uniform/era wardrobe range and varied ages, heights, hairstyles, and builds>>. Each individual has clearly distinct facial structure, body build, hair silhouette, and subtle posture differences—clearly separate people, never identical clones. <<Positive medium restatement>>.
```
