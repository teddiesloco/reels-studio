# Master 16:9 Scene Plate Prompt Templates (3/4 Two-Wall Architectural Lock)

Always build the **Master `16:9` Empty Plate (`## Default`) FIRST** — even for `9:16` vertical series! A horizontal 3/4 oblique corner showing two adjacent walls and 1–2 permanent anchor landmarks allows AI video models to infer room volume instead of crushing the set into a flat wallpaper or narrow hallway.

> See [Guide 03](../guides/03_style_and_asset_bible.md#6-master-169-architectural-scene-plates-templatesscene_plate_promptsmd) and [templates/prompt_reverse_angle.md](prompt_reverse_angle.md) for reverse angles.

---

## 1. Master 16:9 Scene Plate Skeleton (`## Default`)

```text
<<MASTER_STYLE_SENTENCE from README.md (verbatim)>>

<<SCENE_BODY (140–240 words):
1. Time of day + SINGLE technical key-light sentence ([source] + [direction/elevation] + [color temp] + [softness] + [contrast ratio] + [falloff]).
2. Room geometry & scale; walls, floor, ceiling written as [surface + material + finish + lived-in wear].
3. 1–2 permanent Anchor Landmarks (exact count, wall placement, orientation).
4. 2–3 era-grounding architectural artifacts & subtle lived-in wear marks.
5. Clean baseline state (doors closed, drawers shut, lamps off unless practical night base, screens blank/dark).
6. End with positive medium restatement.
DO NOT mention location proper nouns (models paint them as signs!), people ("no people"), handheld small props, camera gear, or active motion.>>

[DELIVERY FORMAT] Single full-frame 16:9 horizontal architectural environment plate. The frame presents the complete walkable physical room described above, seamlessly unifying walls, floor, ceiling/sky, materials, fixed furnishings, lighting, and artistic medium.

[FULL-BLEED EDGES] Exact full-bleed 16:9 rectangle. The topmost pixel row depicts real ceiling, rafters, eaves, or sky belonging to this space; the bottommost pixel row depicts real floor or ground paving; leftmost and rightmost pixel edges extend real walls, foliage, sky, or adjoining architecture—zero borders, frames, or letterboxing on any edge.

[VIEWPOINT & 3/4 COMPOSITION]
- Oblique 3/4 corner viewpoint oriented at roughly 45 degrees toward the primary walls so two adjacent walls (or two adjacent building facades/terrain planes for exteriors) appear simultaneously with diagonal converging perspective lines.
- Viewpoint positioned slightly off-center and marginally above eye level; the vertical room corner line falls off-center so left and right halves contain distinct architectural content; primary midground anchor rests near a rule-of-thirds intersection.
- Three distinct depth layers: a close foreground architectural edge or fixture entering a frame margin, core space and main furniture in midground, and deeper doorways, windows, or hallways legible in background.

[ANCHOR LANDMARKS] Every fixed landmark described above appears intact, legible, and positioned in clear midground matching exact count, arrangement, facing, and wall placement. Only the furnishings specified above occupy the space.

<<PASTE EXACTLY ONE [LIGHT & SURFACE] BLOCK FROM SECTION 2 BELOW>>

[EMPTY ROOM BASELINE] The sole subject is the unoccupied architectural environment itself in a calm, sustainable everyday resting state displaying permanent fixtures only. Every seat, doorway, counter, and surface normally occupied by people remains completely unoccupied, connected purely to its own structure; the frame contains solely architecture, fixed furnishings, and atmosphere. Any signage explicitly quoted above renders faithfully; all other signs, labels, monitors, papers, and packaging remain smooth blank surfaces or solid color blocks.
```

> **Exterior Adaptation:** For open outdoor sets, keep `[FULL-BLEED EDGES]` intact and replace `"two adjacent walls"` in `[VIEWPOINT & 3/4 COMPOSITION]` with `"two adjacent architectural facades or terrain planes receding toward distant mountains, skyline, or street end"`.

---

## 2. Medium-Specific `[LIGHT & SURFACE]` Blocks (Pick ONE Verbatim)

### Option A — `photoreal` (Live-Action)
```text
[LIGHT & SURFACE]
- The entire space is illuminated by the single primary key light described above: all shadows fall consistently in one direction with natural distance falloff, shadow pockets receive gentle bounce fill from walls and floor, and every fixture meets the ground with a crisp tight contact shadow.
- Every surface carries authentic micro-texture unique to its material with natural spatial variation; brightest highlights retain surface grain; overall color maintains grounded medium contrast and controlled saturation matching the opening style.
```

### Option B — `anime2d` (2D Animation / Cel / Illustration)
```text
[LIGHT & SURFACE]
- Lighting follows the opening 2D artistic grammar cleanly: crisp separation between lit surfaces and unified directional shadow shapes, with grounded flat contact shadows beneath every furnishing.
- Outlines carry subtle hand-drawn weight modulation; materials are distilled into clean brushwork and flat color blocks matching the opening palette.
```

### Option C — `cg3d` (Stylized 3D CG Animation)
```text
[LIGHT & SURFACE]
- Illuminated cleanly by the single primary key light defined above: shadows project uniformly with gentle wall/floor bounce fill and tight ambient contact shadows where furniture meets floor.
- Distinct PBR surface roughness separates wood, fabric, plaster, glass, and metal cleanly across the space; palette and shading strictly match the opening 3D style.
```

---

## 3. Derived Same-Light State Variant Prefix (e.g., `## After_Fight` / `## Sealed_CrimeScene`)

Attach `cast/<Location>.default.png` as `{{RoomMaster}}`. Insert directly after `<<MASTER_STYLE_SENTENCE>>`:

```text
{{RoomMaster}} is the master plate of this exact same physical room: strictly preserve architecture, wall/floor materials, primary light direction, color temperature, era details, and permanent furniture placement without adding unscripted large furniture. Update ONLY the room's physical state as described below:
```

---

## 4. Derived Lighting / Time-of-Day / Look-Swap Prefix (e.g., `## Night` / `## PowerOutage` / `## CCTV`)

Attach `cast/<Location>.default.png` as `{{RoomMaster}}`. **NEVER** use Section 3 for time/lighting swaps — locking lighting conflicts with the new light source and leaks daytime sun into night scenes! Insert directly after `<<MASTER_STYLE_SENTENCE>>`:

```text
{{RoomMaster}} is the master plate of this exact same physical room. Strictly preserve architectural geometry, wall and floor materials, furniture types and exact placements, and camera viewpoint; change ONLY time of day and illumination to: <<NEW TECHNICAL KEY-LIGHT SENTENCE>>, updating all shadows, specular reflections, and exterior window brightness naturally; update room state to: <<STATE CHANGE OR DELETE THIS CLAUSE>>; update overall imaging look to: <<LOOK CHANGE e.g. grainy monochrome CCTV OR DELETE THIS CLAUSE>>.
```
