"""Series Production Workspace Scaffolder (`director3d init`).

Creates a structured, single-source-of-truth directory layout for multi-episode
AI filmmaking projects:
  <project_dir>/
  ├── README.md                 (Master Production Card & Style Lock)
  ├── story/{setting.md, outline.md, E01.md}
  ├── cast/README.md            (Asset Bible index)
  ├── shots/E01.md              (Episode 1 Storyboard & Persistent State Ledger)
  ├── previs/E01_S01_storyboard.json
  └── out/
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Tuple

STYLE_PRESETS: Dict[str, Tuple[str, str]] = {
    "photoreal": (
        "Photorealistic live-action photographic texture, 35mm color negative film with fine organic grain and subtle halation, warm amber highlights against deep bottle-green shadows, controlled medium contrast, warm practical tungsten key light.",
        "Photorealistic live-action photographic texture, 35mm color negative film with fine organic grain, natural true-to-life skin tones and crisp fabric weave.",
    ),
    "anime2d": (
        "2D hand-drawn cel-shaded animation illustration, crisp uniform dark outlines with subtle weight variation, flat luminous color fills paired with one clean hard-edged shadow tier, high-key clean saturation.",
        "2D hand-drawn cel-shaded animation illustration, crisp uniform dark outlines with subtle weight variation, flat luminous color fills paired with one clean hard-edged shadow tier, high-key clean saturation.",
    ),
    "cg3d": (
        "Stylized 3D animated CG render with balanced semi-realistic proportions, soft subsurface skin glow, clearly differentiated woven fabric, brushed metal and wood roughness, sculpted by a single clean directional key light.",
        "Stylized 3D animated CG render with balanced semi-realistic proportions, soft subsurface skin glow, clearly differentiated woven fabric, brushed metal and wood roughness, balanced clean colors.",
    ),
}


def init_series_project(
    target_dir: Path,
    title: str | None = None,
    ratio: str = "9:16",
    media: str = "photoreal",
    episodes: int = 5,
    episode_seconds: int = 60,
    force: bool = False,
) -> List[Path]:
    """Scaffold a series production workspace and return created file paths."""
    media = media if media in STYLE_PRESETS else "photoreal"
    master_style, asset_style = STYLE_PRESETS[media]
    series_title = title or target_dir.name.replace("-", " ").replace("_", " ").title()

    for sub in ("story", "cast", "shots", "previs", "out"):
        (target_dir / sub).mkdir(parents=True, exist_ok=True)

    created: List[Path] = []

    def _write(rel: str, content: str) -> None:
        p = target_dir / rel
        if p.exists() and not force:
            return
        p.write_text(content, encoding="utf-8")
        created.append(p)

    ep_rows = "\n".join(
        f"| E{i:02d} | Planned | — | — | — |" for i in range(1, max(1, episodes) + 1)
    )

    _write(
        "README.md",
        f"""# {series_title} — Series Production Card

- **Aspect Ratio:** `{ratio}`
- **Medium:** `{media}` (`photoreal` | `anime2d` | `cg3d`)
- **Format:** `{episodes}` Episodes × `{episode_seconds}s`
- **Image Model:** `<lock one model here>`
- **Video Model:** `<lock one model here>` (`min..max` seconds, max refs)

## Verbatim Visual Style Lock (Copy Character-for-Character)
- **Master Style Sentence (Scene Plates, Props, Video):**
  `{master_style}`
- **Asset Style Sentence (Character Turnarounds Only):**
  `{asset_style}`

## Episode Production Tracker

| Episode | Script | Asset Bible | 3D Previs & Storyboard | Assembled Master |
| :--- | :--- | :--- | :--- | :--- |
{ep_rows}

## Logged Assumptions & Hard Constraints
- Keep all physical appearances strictly inside `cast/*.md` (never duplicate in scripts/prompts).
- Validate every episode storyboard with `python -m director3d.cli timing shots/E01.md --max-duration 15`.
- Verify multi-camera blocking with `python -m director3d.cli render previs/<scene>.json --report --sheet out/<sheet>.png`.
""",
    )

    _write(
        "story/setting.md",
        f"""# {series_title} — Series Bible

- **Genre & Core Engine:** <<Genre / Recurring Conflict Mechanism>>
- **Audience & Narrative Drive:** <<Audience · Plot-Driven / Emotion-Driven / Relationship-Driven>>
- **Format:** {episodes} Episodes × {episode_seconds}s | Aspect Ratio: {ratio} | Medium: {media}

## One-Sentence Logline
<<25–45 words opening on a concrete moment of conflict and immediate suspense.>>

## Core Selling Points (Shootable Scenes — Minimum 3)
1. **<<Hook 1>>:** <<Concrete filmable confrontation or payoff scene.>>
2. **<<Hook 2>>:** <<Active information gap — who knows, who misses, when it detonates.>>
3. **<<Hook 3>>:** <<Shareable visual set piece.>>

## World Rules (Paired Trigger + Cost)
1. **<<Rule 1>>:** Whenever <<trigger>>, <<concrete cost or limit applies>>.

## Core Cast (Max 4 Leads — 1-Line Visual Hook Only)
- **LeadA** *(Aliases: none)*
  - **Identity & Tag:** <<Role + defining quirk>>
  - **Desire:** <<Concrete goal>>
  - **Vulnerability:** <<Fatal weak point>>
  - **Secret:** <<Linked to another lead's desire>>
  - **Arc:** <<Start -> Turn -> End>>
  - **Visual Hook:** <<Age, gender, 1 iconic visual anchor>>

## Mainline & Relationship Engines
- **Mainline Engine:** Goal: <<...>> | Obstacle Generator: <<...>> | Cost of Failure: <<...>>
- **Relationship Engine:** `LeadA <-> LeadB`: <<Nominal role vs. active tension; 3 event-driven shifts>>
""",
    )

    _write(
        "story/outline.md",
        f"""# {series_title} — Season Outline ({episodes} Episodes)

## Macro Arc & Information-Gap Ledger
- **Arc:** Setup -> Confrontation -> Reckoning
- **Info Gap 1:** Planted `E01` -> Paid off `E{max(2, episodes):02d}`

## E01 <<Hook Title>>
- **Synopsis:** <<LeadA action -> Obstacle -> Consequence -> Status shift>>
- **[Opening Hook]:** <<0–3s visible conflict>>
- **[Core Turn / Payoff]:** <<Concrete reversal or counterstrike>>
- **[Closing Cliffhanger]:** <<Peak visual question>> *(Strong · Evidence)*
- **Cast:** LeadA, LeadB | **Locations:** MainRoom (Night)
""",
    )

    _write(
        "story/E01.md",
        """# E01 Opening Episode

## Scene 1 NIGHT INT MainRoom
Cast: LeadA, LeadB
Δ Rain taps the window glass. LeadA slides a matte red folder across the table.
LeadA (low, steady): "You told the captain you were home by midnight."
LeadB (forced calm smile): "Check my building cameras. I never left."
Δ LeadA flips the folder open beneath the warm desk lamp.
LeadA (flat, unblinking): "Then explain this timestamp."
Δ LeadB's smile disappears; both hands flatten stiffly on the wood.
""",
    )

    _write(
        "cast/README.md",
        f"""# Asset Bible (`cast/`)

Store one Markdown spec + approved reference PNG per canonical character, location, and key prop:
- **Characters (`16:9` Ghost-Mannequin 3-View):** `LeadA.md` -> `LeadA.default.png`
- **Locations (`16:9` Master 3/4 Two-Wall Empty Plate):** `MainRoom.md` -> `MainRoom.default.png`, `MainRoom.night.png`, `MainRoom.reverse.png`
- **Key Props (`1:1` or `16:9` Studio Sheet):** `CaseFolder.md` -> `CaseFolder.default.png`

Use the drop-in prompt templates for `{media}` from `templates/character_sheet_prompts.md`, `templates/scene_plate_prompts.md`, and `templates/prop_sheet_prompt.md`.
""",
    )

    _write(
        "shots/E01.md",
        f"""# E01 Storyboard & Director's Plan

## Segment Plan

| Segment | Duration | Function · Gear | Dominant Move | On-Screen Cast | Scene Plate | Dialogue |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| S01 | 10s | Opening Hook · Build | Slow Push-In | LeadA (default), LeadB (default) | MainRoom (night) | LeadA / LeadB |

<!-- Reference Map
S01
LeadA=cast/LeadA.default.png
LeadB=cast/LeadB.default.png
MainRoom=cast/MainRoom.night.png
-->

## Persistent State Ledger
- **Key Props:** Red folder — matte dark oxblood manila folder placed dead-center on table from S01 Shot 1.
- **Architectural Landmarks:** Window on North wall; clock on West wall; brass sconce on East wall.
- **Background Crowd:** None (private late-night room).
- **World Position Lock:** `{{{{LeadA}}}}` sits West facing East; `{{{{LeadB}}}}` sits East facing West across the 1.1m wooden table.
- **Screen Axis Lock (`+Z` Camera Side):** `{{{{LeadA}}}}` screen-left facing right; `{{{{LeadB}}}}` screen-right facing left.
- **Environment & Ambient Bed:** Interior night, steady rain outside closed window; `<steady rain tapping closed glass, faint low room hum>`.

---

## S01

Base Visual Style: {master_style}

Reference Bindings:
{{{{LeadA}}}} is the character appearance reference for LeadA (face, hair, and outfit strictly follow this sheet).
{{{{LeadB}}}} is the character appearance reference for LeadB (face, hair, and outfit strictly follow this sheet).
{{{{MainRoom}}}} is the scene reference (architecture, furniture layout, and primary lighting follow this plate).

This clip takes place in {{{{MainRoom}}}}. Interior night with rain outside the closed North window; wooden table sits between the two chairs with a warm lamp at the North end. Overall visual tone: taut low-key contrast, crisp focus, restrained tension. Generate a continuous video composed of the following 3 shots:

Shot 1: 3s: Full Wide Two-Shot at eye level from the aisle side. {{{{LeadA}}}} sits on the West side in 3/4 profile facing screen-right; {{{{LeadB}}}} sits opposite on the East side in 3/4 profile facing screen-left, lips closed. Smooth slow dolly push-in over 3 seconds as {{{{LeadA}}}}'s right hand slides the matte dark oxblood folder to dead-center of the table -> <steady rain tapping closed glass, faint low room hum; dry scrape of cardboard across wood>
Shot 2: 4s: Hard cut to Over-the-Shoulder MCU framed over {{{{LeadB}}}}'s right shoulder looking at {{{{LeadA}}}} beneath the West wall clock across the same wooden table. {{{{LeadB}}}}'s blurred shoulder frames screen-right foreground facing away; {{{{LeadA}}}} faces 3/4 screen-right looking directly at {{{{LeadB}}}}. Static locked camera as {{{{LeadA}}}} moves lips clearly with every word, speaking (low steady 30s male voice): "You told the captain you were home by midnight." Lips close cleanly -> <muffled rain outside>
Shot 3: 3s: Hard cut to Reverse Over-the-Shoulder MCU framed over {{{{LeadA}}}}'s left shoulder looking at {{{{LeadB}}}} beneath the East brass sconce across the same wooden table. {{{{LeadA}}}}'s blurred shoulder frames screen-left foreground facing away; {{{{LeadB}}}} faces 3/4 screen-left looking back at {{{{LeadA}}}}. Static locked camera as {{{{LeadB}}}} holds a tight forced smile, lips moving clearly with every word, speaking (smooth dry 30s male voice): "Check my building cameras." Lips close cleanly -> <low room hum>

Audio consists exclusively of character dialogue, ambient room sound, and diegetic action sound effects; no background music (BGM), no burned-in subtitles, no captions, and no on-screen dialogue text.

---

## Cross-Episode End-State Handoff

| Continuity Field | Exact State at End of E01 |
| :--- | :--- |
| **Wardrobe Variants** | `LeadA.default`, `LeadB.default` |
| **Active Conditions** | None |
| **Prop Ownership & State** | Red folder opened dead-center on table |
| **Time & Location Version** | `MainRoom.night`, rainy night |
| **Final Blocking & Facing** | LeadA West facing East; LeadB East facing West |
| **Knowledge State** | LeadB knows LeadA holds timestamp proof |
""",
    )

    sample_sb = {
        "ratio": ratio,
        "setting": "diner_booth",
        "segments": [
            {
                "id": "E01_S01",
                "cast": ["lead_a", "lead_b"],
                "shots": [
                    {
                        "t": [0, 3],
                        "size": "Wide Two-Shot",
                        "angle": "Eye-Level",
                        "move": "Slow Push In",
                        "action": "lead_a slides the oxblood folder across the table toward lead_b",
                    },
                    {
                        "t": [3, 7],
                        "size": "MCU",
                        "angle": "OTS",
                        "move": "Static",
                        "dialogue": [{"who": "lead_a", "text": "You told the captain you were home by midnight."}],
                    },
                    {
                        "t": [7, 10],
                        "size": "MCU",
                        "angle": "Reverse OTS",
                        "move": "Static",
                        "dialogue": [{"who": "lead_b", "text": "Check my building cameras."}],
                    },
                ],
            }
        ],
    }
    _write("previs/E01_S01_storyboard.json", json.dumps(sample_sb, indent=2) + "\n")

    return created
