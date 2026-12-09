---
name: reels-director-3d
description: End-to-end AI film & series production skill suite + offline Three.js & Blender 3D cinematography previs engine. Use whenever developing a multi-episode film/drama/animated series, writing episode scripts & asset bibles, generating consistent character turnarounds & 16:9 scene plates, designing professional multi-shot storyboards & camera moves, locking 180-degree OTS blocking in 3D, auditing dialogue timing, or enforcing strict multi-shot & cross-episode visual continuity across any AI image/video model.
---

# Director 3D for Agent — Master Filmmaking Skill (v2.0)

Use **Director 3D for Agent** as your complete, model-agnostic production studio for **multi-episode AI series & professional multi-shot filmmaking** — combining:
1. **6 Progressive Filmmaking Skill Guides ([guides/](guides/))** — series architecture, script & breakdown craft, visual style silos, Ghost-Mannequin character turnarounds, 16:9 two-wall scene plates, 28-move camera grammar, clip packing, lip-sync & audio engineering, 4-tier continuity, 17-point QA audit, and surgical revision.
2. **8 Drop-In Production Templates ([templates/](templates/))** — ready-to-use prompts for characters, rooms, reverse angles, props, 3D-to-2D Clay-Style Isolation, series bibles, and episode storyboards.
3. **Offline Python + Three.js/Blender CLI (`director3d`)** — workspace scaffolding (`init`), multilingual dialogue & storyboard QA auditing (`timing`), EN/VI shot-list-to-3D compilation (`compile`), and pure-math 180° blocking & headless rendering (`render`).

---

## Progressive Loading Router (Read ONLY the Guide Needed for Your Current Stage)

Do **not** load every guide at once. Route strictly by task stage:

| Current Stage / User Request | Read First | Key Templates & CLI Commands |
| :--- | :--- | :--- |
| **Start or resume a multi-episode series; subagent delegation; upstream change sync** | [guides/01_series_workflow.md](guides/01_series_workflow.md) | `python -m director3d.cli init <dir> --ratio 9:16 --media photoreal` |
| **Series bible, season outline, episode script writing, 10-D script audit, cast/location extraction** | [guides/02_script_and_breakdown.md](guides/02_script_and_breakdown.md) | [templates/series_bible_template.md](templates/series_bible_template.md) · `director3d timing story/E01.md --seconds 60` |
| **Visual style lock, character turnarounds, 16:9 empty scene plates, reverse angles, prop sheets, asset QA** | [guides/03_style_and_asset_bible.md](guides/03_style_and_asset_bible.md) | [templates/character_sheet_prompts.md](templates/character_sheet_prompts.md) · [templates/scene_plate_prompts.md](templates/scene_plate_prompts.md) · [templates/prompt_reverse_angle.md](templates/prompt_reverse_angle.md) · [templates/prop_sheet_prompt.md](templates/prop_sheet_prompt.md) |
| **Shot breakdown, clip packing, 28 camera moves, shot sizes, 4-gear rhythm, 9:16 vs 16:9 blocking** | [guides/04_cinematography_and_segmenting.md](guides/04_cinematography_and_segmenting.md) | [templates/episode_storyboard_template.md](templates/episode_storyboard_template.md) |
| **Video prompt assembly, camera-visible writing, lip-sync locks, dialogue staging, OS/VO, 2-layer SFX** | [guides/05_prompt_anatomy_and_audio.md](guides/05_prompt_anatomy_and_audio.md) | `director3d timing shots/E01.md --max-duration 15` |
| **3D camera blocking, OTS reverse coverage, 180° rule verification, contact sheets, motion ref MP4** | [AGENT_GUIDE.md](AGENT_GUIDE.md) | `director3d compile` · `director3d render --report --stills --sheet --clean` · [templates/prompt_3d_to_2d.md](templates/prompt_3d_to_2d.md) |
| **Seam continuity, World Position vs Screen Axis locks, cross-episode handoff, 17-point QA, surgical reshoots** | [guides/06_continuity_and_qa_review.md](guides/06_continuity_and_qa_review.md) | [templates/continuity_lock_checklist.md](templates/continuity_lock_checklist.md) |

---

## Mandatory Production Guardrails

1. **Single-Source-of-Truth Style & Appearance:** Freeze the verbatim **Style Sentence** & **Asset Style Sentence** in project `README.md`, and physical character descriptions strictly inside `cast/<Name>.md`. Never mix `photoreal` and `anime2d` vocabulary or re-describe permanent outfits inside video prompts.
2. **One Face per Character Sheet:** Default to the **16:9 Ghost-Mannequin Headless 3-View** turnaround (only the left close-up shows a face) so AI video models never oscillate between two faces.
3. **16:9 Master 3/4 Two-Wall Plates First:** Generate horizontal 3/4 oblique architectural empty plates even for `9:16` vertical series; derive Lighting/Time-of-Day swaps with the Lighting-Swap Prefix and Reverse Angles with the Anti-Mirroring Protocol.
4. **Never Let 2D Models Guess Complex 3D Blocking:** For multi-shot dialogue, OTS reverse cuts, seated tables, or dynamic camera choreography, compile/build `scene.json`, run `director3d render scene.json --report` (verify **zero `[180° AXIS SWAP]`** and **zero clipping**), inspect `--sheet`, and pass `*_clean.png` / `--clean` MP4 with the **Clay-Style Isolation Rule**.
5. **Audit Timing Before Generating Clips:** Always run `python -m director3d.cli timing shots/E01.md --max-duration <model_max>` to verify shot-sum math, dialogue overload, unbound `{{Alias}}` tokens, and prompt hazards before spending generation credits.
6. **Diagnose Before Re-Rolling:** After video generation, inspect 1fps frames and `[prev_last | next_first | next_wide]` seam triptychs, isolate the true root cause (`Prompt / Segmentation / Asset / Model Limit / Randomness`), and use **Half-Segment Reshoots** or **Surgical Mid-Clip Patches** instead of blindly discarding good footage.
