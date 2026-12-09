<!-- Copy to shots/E01.md. Only each `## S01`, `## S02` section body is submitted verbatim to your video generator; the planning tables and Persistent State Ledger at the top stay local so you copy required items cleanly into each self-contained segment. Run `python -m director3d.cli timing shots/E01.md --max-duration 15` before generating! -->
# E01 Storyboard & Director's Plan

## Segment Plan

| Segment | Duration | Function · Gear | Dominant Move | On-Screen Cast (Variant · Ref Status) | Scene Plate (Version · Ref Status) | Verbatim Dialogue |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| S01 | 10s | Opening Hook · Build | Slow Push-In | LeadA (default · ref ready), LeadB (default · ref ready) | Diner (night · ref ready) | LeadA: "You told the captain you were home by midnight." / LeadB: "Check my building cameras." |
| S02 | 8s | Escalation · Peak | OTS Shot-Reverse | LeadA (default · ref ready), LeadB (default · ref ready) | Diner (night · ref ready) | LeadA: "Then explain this timestamp." |

<!-- Reference Map (exact alias = file path per segment; must match every {{Alias}} below)
S01
LeadA=cast/LeadA.default.png
LeadB=cast/LeadB.default.png
Diner=cast/Diner.night.png
CaseFolder=cast/CaseFolder.default.png

S02
LeadA=cast/LeadA.default.png
LeadB=cast/LeadB.default.png
Diner=cast/Diner.night.png
CaseFolder=cast/CaseFolder.default.png
PrevisS02=out/previs/E01_S02_clean.mp4
-->

## Shot-by-Shot Preview

| Shot | Framing & Camera Move | Camera-Visible Action |
| :--- | :--- | :--- |
| S01 · Shot 1 (3s) | FS Wide 2-Shot, Slow Push-In | Rain outside north window; LeadA slides oxblood folder toward center table; LeadB leans back |
| S01 · Shot 2 (4s) | OTS MCU on LeadA, Static | LeadA confronts LeadB; LeadB listens in blurred foreground |
| S01 · Shot 3 (3s) | Reverse OTS MCU on LeadB, Static | LeadB flashes forced smile, hands resting flat beside phone |
| S02 · Shot 1 (4s) | Tight OTS CU on LeadA, Slow Push-In | LeadA slaps Polaroid face-up under amber lamp; delivers timestamp line |
| S02 · Shot 2 (4s) | Tight CU on LeadB, Crash Push-In -> Hold | LeadB's smile dies; pupils tighten looking down at photo (visual cliffhanger) |

## Persistent State Ledger (Copy Verbatim Into Every Active Segment)

- **Key Props:** `CaseFolder` — matte deep-oxblood manila folder (`#5e1818`), thick paper stack inside, placed dead-center on walnut table from S01 Shot 1 onward; `EspressoCup` — small antique-cream porcelain cup on West table side; `Phone` — unbranded dark matte smartphone lying face-up beside LeadB's left hand.
- **Architectural Landmarks:** Rainy North window + fringed amber table lamp at North table end; vintage 2:00 wall clock centered on West wall behind LeadA; brass wall sconce + framed maritime painting on East wall behind LeadB.
- **Active Conditions:** LeadA — damp trench coat shoulders, subtle rain sheen at temples; LeadB — dry crisp collar.
- **Background Crowd:** Two blurred solitary diners seated far down the front counter by the entrance; silent distant motion only.
- **Presence Roster:** `S01`: LeadA, LeadB; `S02`: LeadA, LeadB (neither leaves the booth).
- **World Position Lock (Room Coordinates):** `{{LeadA}}` sits on the West tufted bench beneath the 2:00 wall clock facing East; `{{LeadB}}` sits directly opposite across the 1.1m walnut table on the East bench beneath the brass sconce facing West; rainy window and fringed amber lamp sit at the North end of the table.
- **Screen Axis Lock (`+Z` Camera Side):** Across all `+Z` aisle cameras, `{{LeadA}}` stays on screen-left facing screen-right; `{{LeadB}}` stays on screen-right facing screen-left. LeadA uses right hand to slide folder and flip Polaroid.
- **Environment & Ambient Bed:** Interior night, heavy rain outside closed window; `<steady rain drumming softly on window glass, low diner refrigerator hum>`.

---

## S01

Base Visual Style: <<PASTE VERBATIM MASTER STYLE SENTENCE FROM README.md>>

Reference Bindings:
{{LeadA}} is the character appearance reference for LeadA (face, hair, and outfit strictly follow this sheet).
{{LeadB}} is the character appearance reference for LeadB (face, hair, and outfit strictly follow this sheet).
{{Diner}} is the scene reference (architecture, furniture layout, and primary lighting follow this plate).
{{CaseFolder}} is the appearance reference for the dark oxblood case folder.

This clip takes place in {{Diner}}. Interior night with heavy rain streaking the closed North window; antique-cream porcelain espresso cup sits on the West side of the 1.1m walnut booth table, unbranded matte dark phone lies face-up on the East side, and two blurred solitary diners sit silently far down the distant counter. Overall visual tone: moody low-key tungsten contrast, tactile analog texture, taut quiet tension. Generate a continuous video composed of the following 3 shots:

Shot 1: 3s: Full Wide Two-Shot at eye level from the aisle side. {{LeadA}} sits on the West tufted bench beneath the 2:00 wall clock in 3/4 profile facing screen-right with damp trench coat shoulders, looking across at {{LeadB}}; {{LeadB}} sits directly opposite across the walnut table beneath the brass sconce in 3/4 profile facing screen-left, hands resting near the phone, lips closed. Smooth slow dolly push-in over 3 seconds toward the center of the table as {{LeadA}}'s right hand slides {{CaseFolder}} firmly to dead-center of the walnut tabletop -> <steady rain drumming softly on window glass, low diner refrigerator hum; dry paper scrape of folder sliding across wood>
Shot 2: 4s: Hard cut to Over-the-Shoulder MCU framed over {{LeadB}}'s right shoulder looking toward {{LeadA}}, still seated across the same walnut diner table with the 2:00 wall clock visible behind {{LeadA}}. {{LeadB}}'s blurred right shoulder frames screen-right foreground facing away; {{LeadA}} faces 3/4 toward screen-right looking directly at {{LeadB}}, damp hair at temples. Static locked camera as {{LeadA}} leans half an inch forward, lips moving clearly with every word, speaking (low gravelly 30s male voice, clipped steady cadence): "You told the captain you were home by midnight." Lips close cleanly at the end -> <muffled rain against glass>
Shot 3: 3s: Hard cut to symmetric Reverse Over-the-Shoulder MCU framed over {{LeadA}}'s left shoulder looking toward {{LeadB}} beneath the brass wall sconce across the same walnut table. {{LeadA}}'s blurred left shoulder frames screen-left foreground facing away; {{LeadB}} faces 3/4 toward screen-left looking back at {{LeadA}}, {{CaseFolder}} edge visible at bottom foreground. Static locked camera as {{LeadB}} offers a tight unhurried smile, lips moving clearly with every word, speaking (smooth dry 30s male voice, casual cadence): "Check my building cameras." Lips close cleanly into a still smirk -> <low diner refrigerator hum>

Audio consists exclusively of character dialogue, ambient room sound, and diegetic action sound effects; no background music (BGM), no burned-in subtitles, no captions, and no on-screen dialogue text.

---

## S02

Base Visual Style: <<PASTE VERBATIM MASTER STYLE SENTENCE FROM README.md>>

Reference Bindings:
{{LeadA}} is the character appearance reference for LeadA (face, hair, and outfit strictly follow this sheet).
{{LeadB}} is the character appearance reference for LeadB (face, hair, and outfit strictly follow this sheet).
{{Diner}} is the scene reference (architecture, furniture layout, and primary lighting follow this plate).
{{CaseFolder}} is the appearance reference for the dark oxblood case folder.
{{PrevisS02}}: Use strictly for camera trajectory, framing rhythm, and shot transitions; DO NOT inherit gray 3D mannequins, blocky geometry, floor grids, or flat lighting.

This clip takes place in {{Diner}}. Interior night with heavy rain streaking the closed North window; {{CaseFolder}} rests dead-center on the 1.1m walnut booth table beside the antique-cream porcelain cup on the West side and the unbranded matte dark phone on the East side; two blurred solitary diners sit silently far down the distant counter. Overall visual tone: sharp tungsten key highlights, tightening dread, crisp focus. Generate a continuous video composed of the following 2 shots:

Shot 1: 4s: Tight Over-the-Shoulder CU framed over {{LeadB}}'s right shoulder looking across the walnut table at {{LeadA}} beneath the 2:00 wall clock. {{LeadB}}'s blurred shoulder anchors screen-right foreground; {{LeadA}} faces 3/4 toward screen-right looking down briefly at {{CaseFolder}} then locking eyes onto {{LeadB}}. Slow dolly push-in over 4 seconds keeping top of {{LeadA}}'s head fully inside frame as {{LeadA}}'s right hand flips open {{CaseFolder}} and taps a blank-backed glossy photograph face-up beside the amber lamp, lips moving clearly with every word, speaking (low gravelly 30s male voice, flat calm edge): "Then explain this timestamp." Lips close cleanly -> <crisp cardboard folder flip, soft tap of glossy print on wood; rain momentarily hushes>
Shot 2: 4s: Hard cut to tight Close-Up on {{LeadB}} seated on the East bench beneath the brass sconce, 3/4 profile facing screen-left, eyes dropping sharply downward toward the table photograph, lips pressed tightly closed without speaking. Rapid 1-second crash push-in then locked hold (top of head fully inside frame): {{LeadB}}'s smile vanishes, jaw muscles clench once, pupils contract, left fingers curling stiffly against the walnut tabletop while holding silent stillness through the final second -> <0.5s dead silence drop followed by sudden sharp patter of rain against window glass>

Audio consists exclusively of character dialogue, ambient room sound, and diegetic action sound effects; no background music (BGM), no burned-in subtitles, no captions, and no on-screen dialogue text.

---

## Cross-Episode End-State Handoff (Feed Into `shots/E02.md`)

| Continuity Field | Exact State at End of E01 |
| :--- | :--- |
| **Wardrobe Variants** | `LeadA.default`, `LeadB.default` |
| **Active Conditions** | LeadA: damp trench coat shoulders; LeadB: dry collar, tense jaw |
| **Prop Ownership & State** | `CaseFolder` opened dead-center on walnut table; glossy photo resting face-up beside amber lamp; `Phone` untouched face-up on East side; `EspressoCup` untouched on West side |
| **Time & Location Version** | `Diner.night`, heavy rain outside, `<steady rain drumming softly on window glass, low diner refrigerator hum>` |
| **Final Blocking & Facing** | LeadA seated West facing East; LeadB seated East facing West looking down at photo |
| **Knowledge State** | LeadB now realizes LeadA has physical proof placing LeadB outside his apartment after midnight |
