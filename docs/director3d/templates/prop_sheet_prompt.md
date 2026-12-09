# Key Prop Sheet & Optional Multi-Panel Storyboard Templates

Use dedicated Prop Sheets ONLY for props that appear detached from hands (inserts, tabletop beats, passed between actors) AND recur across `≥ 2` segments or anchor a plot turn.

---

## 1. Key Prop Master Sheet (`1:1` Standard | `16:9` Elongated Weapons/Scrolls/Vehicles)

```text
<<MASTER_STYLE_SENTENCE from README.md (verbatim)>>

A clean production prop design sheet of <<PROP DESCRIPTION: category, exact dimensions/scale, material, color, quantity, craftsmanship, clean initial state (closed/intact/powered-off). If both front and back appear in the series, specify "front view and back view arranged side-by-side">>. The prop sits centered and completely intact on a seamless <<pure white (OR #d8d8da light neutral gray for white paper/porcelain/jade objects)>> background, viewed from an oblique 45-degree slightly elevated angle, fully inside frame with generous clean margin occupying roughly 60% of the canvas. Illuminated by a single soft key light from upper-left casting a subtle tight contact shadow directly beneath the object. <<2 concrete material + surface finish wear details>>. Any graphic surfaces stay clean/unlettered except <<single explicit motif if plot-critical>>. Only this single prop occupies the frame—no hands, pedestals, or room elements. <<Positive medium restatement>>.
```

---

## 2. Derived Prop State Variant (e.g., `## Shattered` / `## Bloodstained` / `## Opened`)

Always attach the original `cast/<Prop>.default.png` as `{{PropBase}}` (never chain state variants!):

```text
<<MASTER_STYLE_SENTENCE from README.md (verbatim)>>

{{PropBase}} is the intact base design of this exact prop. Strictly preserve all unchanged geometry, proportions, materials, colors, and component craftsmanship from {{PropBase}}, altering ONLY its physical condition to: <<EXACT NEW VISIBLE STATE, e.g. split cleanly down the center into two curved halves resting slightly apart / lid hinged open revealing dark velvet interior>>. Centered on the exact same seamless neutral background, 45-degree oblique view, soft upper-left key light with grounded contact shadow. Only this prop occupies the frame. <<Positive medium restatement>>.
```

---

## 3. Optional Multi-Panel Storyboard Sheet (1–4 Sequential Beats)

Use when you want a pre-video visual layout sheet instead of (or alongside) `director3d` 3D stills. Select total canvas aspect ratio from this table:

| Panels | For `9:16` Vertical Series | For `16:9` Widescreen Series |
| :---: | :--- | :--- |
| `1` | `1×1` -> `9:16` | `1×1` -> `16:9` |
| `2` | `1 row × 2 cols` side-by-side -> `1:1` | `2 rows × 1 col` stacked -> `1:1` |
| `3` | `1 row × 3 cols` side-by-side -> `16:9` | `3 rows × 1 col` stacked -> `9:16` |
| `4` | `2×2` grid -> `9:16` | `2×2` grid -> `16:9` |

```text
<<MASTER_STYLE_SENTENCE from README.md (verbatim)>>

A continuous sequential storyboard sheet divided into <<N>> equal <<PROJECT_RATIO>> panels arranged in <<R>> rows by <<C>> columns (<<write "arranged side-by-side in one horizontal row" if R=1 and C>1>>), read strictly left-to-right then top-to-bottom, separated only by a razor-thin border seam. All panels depict the exact same time, location, actors, outfits, and room lighting direction; ONLY shot size, viewpoint, and physical action progress across beats.

Reference Bindings:
- {{LeadA}}: match face, hair, and outfit strictly; do not copy turnaround stance.
- {{RoomMaster}}: match room geometry, landmarks, and light direction.

Panel 1: <<Shot size, camera angle; who stands/sits beside which anchor landmark, absolute facing, visible peak action (ZERO spoken dialogue, speech bubbles, captions, or screen text!)>>.
Panel 2: <<Shot size, camera angle; progressed action and visible reaction>>.
Panel 3: <<...>>

The image contains purely visual scenes—zero titles, speech bubbles, subtitles, or lettering. <<Positive medium restatement>>.
```

---

## 4. Ultra-Fast Stick-Figure Blocking Draft (Zero-Ref Composition Sketch)

Use for quick low-cost blocking alignment with a client before committing to 3D or full renders (keep short — never append bullet checklists at the end!):

```text
Storyboard blocking sketch: <<R>> rows × <<C>> columns of equal <<PROJECT_RATIO>> panels arranged left-to-right then top-to-bottom. Black graphite pencil line sketch on plain white paper. Every person is a clean stick figure (blank circle head without facial features, single-line torso and limbs with clear action posture); the protagonist is drawn in bold <<ACCENT_COLOR, e.g. crimson red>> while all other figures and room lines are black. Environment rendered only with minimal wall corners, doors, windows, and anchor furniture outlines.
Panel 1: <<Shot size, who is where relative to anchor, action>>.
Panel 2: <<Shot size, next beat>>.
```
