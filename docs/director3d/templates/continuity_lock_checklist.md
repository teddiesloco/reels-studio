# Multi-Shot Continuity Lock Checklist (For Directors & AI Agents)

Before generating multi-shot sequences or splitting a long scene into consecutive AI video clips, freeze these **4 Continuity Locks** at the top of your production sheet and copy them verbatim into every shot prompt.

---

## 1. Spatial Position Lock (World Coordinates — NEVER Screen Left/Right!)
Always anchor characters to **physical room landmarks**, NOT screen sides:
- **Bad:** `"Character A is on the left, Character B is on the right."` *(breaks whenever you move around the room!)*
- **Good:** `"Detective sits on the West tufted bench beneath the 2:00 wall clock facing East; Friend sits directly across the 1.1m walnut table on the East tufted bench beneath the brass sconce facing West; rainy window and fringed amber lamp sit on the North end of the table."`

## 2. Screen Axis Lock (180-Degree Rule)
Keep ALL dialogue cameras on the same side of the imaginary line connecting the two characters (`+Z` aisle side in Director 3D for Agent):
- Run `python -m director3d.cli render scene.json --report` to verify **`+Z SIDE OK`** and **zero `[180° AXIS SWAP]` warnings** across consecutive shots!
- As long as cameras remain on `+Z`, Character A always faces screen-right and Character B always faces screen-left across wide shots and OTS reverse cuts.

## 3. Persistent Prop State Ledger
AI models reset any prop you forget to mention. Track exact prop states per shot in `objectOverrides`:

| Prop | Appearance Lock (verbatim) | Shot 01–02 | Shot 03 | Shot 04–05 | Act III |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Espresso Cup | Small antique-cream porcelain cup & saucer | Table, West side | Table, West side | Table, West side | Table, West side |
| Smartphone | Matte dark smartphone, subtle warm screen | Held in Friend's paws | Flat face-up on East table | Flat face-up on East table | **Face-down** (no screen glow) beside folder |
| Case Folder | Muted deep-oxblood manila folder (`#5e1818`) | Hidden | Hidden | **Slapped dead-center** | Resting dead-center |

> **Anti-Recall Rule:** When a prop changes state (e.g., screen turned off, cup removed), describe the **new visible state** (*"dark matte phone back facing upward"*) — avoid negative phrasing like *"no glowing phone screen"*, which often accidentally summons the glow!

## 4. Visual Seam Rule (End-Frame Chaining)
- Use **Start-Frame -> End-Frame chaining** ONLY when two consecutive shots share the **exact same camera position** (e.g., `S01` scrolling -> `S03` shrugging on CAM B).
- When cutting across **different camera angles** (e.g., CAM B OTS -> CAM C Reverse OTS -> CAM A Wide 2-Shot), NEVER feed Shot A's final frame as the starting layout for Shot B — instead feed **Shot B's own 3D blocking render (`*_clean.png`)** + character sheets!
