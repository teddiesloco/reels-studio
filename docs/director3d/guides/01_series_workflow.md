# Guide 01 — Multi-Episode Series Production Architecture & Agent Workflow

This guide defines the end-to-end production architecture for building an entire multi-episode film, drama, or animated series with AI agents — ensuring visual identity, architecture, audio, and storytelling stay unbroken from **Episode 1, Shot 1** to the season finale.

---

## 1. The 8-Phase Series Production Pipeline

Never jump directly from an idea into video generation. Every downstream visual defect is cheaper to fix upstream in text or offline 3D previs than by re-rolling paid video clips.

```mermaid
flowchart TD
    P1["1. Series Bible & World Rules\n(story/setting.md)"] --> P2["2. Season Arc & Episode Outline\n(story/outline.md)"]
    P2 --> P3["3. Shootable Episode Scripts\n(story/E01.md .. E0N.md)"]
    P3 --> P4["4. Structured Breakdown\n(Cast Tiers · Outfits · Locations · Props)"]
    P4 --> P5["5. Visual Style Lock & Asset Bible\n(Character Turnarounds · 16:9 Plates · Props)"]
    P5 --> P6["6. Shot Packing, Cinematography & 3D Previs\n(shots/E01.md + director3d compile/render)"]
    P6 --> P7["7. Keyframe / Video Generation & QA\n(1fps Inspection · Seam Audit · Root-Cause Fix)"]
    P7 --> P8["8. Assembly, Audio Ducking & Surgical Revision\n(Hard Cuts · Title Cards · Half-Clip Reshoot)"]
```

| Phase | Primary Outputs | Core Reference | Verification Gate |
| :--- | :--- | :--- | :--- |
| **1. Series Bible** | `story/setting.md`, `README.md` | [Guide 02](02_script_and_breakdown.md) | Paired world rules, tension web, no generic filler |
| **2. Season Outline** | `story/outline.md` | [Guide 02](02_script_and_breakdown.md) | Escalating hooks, zero 3-ep repetition loop |
| **3. Episode Scripts** | `story/E01.md` .. `E0N.md` | [Guide 02](02_script_and_breakdown.md) | 10-dimension rubric + `director3d timing` pacing check |
| **4. Asset Breakdown** | `cast/*.md` (`## Spec` headers) | [Guide 02](02_script_and_breakdown.md) | Cast differentiation, alias merge, location split |
| **5. Visual Bible** | `cast/<Name>.<Variant>.png` | [Guide 03](03_style_and_asset_bible.md) | Headless 3-view identity check, 16:9 two-wall plates |
| **6. Storyboard & 3D** | `shots/E01.md`, `previs/*.json` | [Guide 04](04_cinematography_and_segmenting.md), [Guide 05](05_prompt_anatomy_and_audio.md) | `director3d timing` + `director3d render --report` + `--sheet` |
| **7. Generation & QA** | `out/E01/S01.mp4` .. `SNN.mp4` | [Guide 06](06_continuity_and_qa_review.md) | Lip-sync, seam triptych, root-cause attribution |
| **8. Post & Revision** | `out/E01.mp4`, `out/season.mp4` | [Guide 06](06_continuity_and_qa_review.md) | Loudness leveling, graphic title cards, surgical trims |

---

## 2. Standard Series Workspace Layout

Scaffold a clean production workspace with one command:

```bash
python -m director3d.cli init my_series --ratio 9:16 --media photoreal --episodes 5 --duration 60
```

This creates a single-source-of-truth directory structure:

```text
my_series/
├── README.md                 # Master Production Card (aspect ratio, medium, verbatim Style Sentences, episode tracker, assumptions)
├── story/
│   ├── setting.md            # Series Bible (logline, selling points, world rules, cast bios, engines)
│   ├── outline.md            # Episode-by-episode outline + hook strength + cross-episode handoff notes
│   └── E01.md                # Shootable Episode 1 script (canonical scene headings, Δ action lines, dialogue)
├── cast/
│   ├── LeadA.md              # Character spec + base turnaround prompt + variant prompts
│   ├── LeadA.default.png     # Approved base 16:9 Ghost-Mannequin 3-View identity sheet
│   ├── Diner.md              # Location spec + 16:9 master plate prompt + night/reverse-angle prompts
│   ├── Diner.default.png     # Approved master 16:9 3/4 two-wall empty scene plate
│   └── CaseFolder.md         # Key prop spec + 1:1 clean studio prop sheet prompt
├── shots/
│   └── E01.md                # Segment table, ref map, shot preview, persistent state ledger, timed video prompts, end-state table
├── previs/
│   ├── E01_S01_storyboard.json
│   └── E01_S01_scene.json    # Real-scale 3D camera blocking spec verified by `director3d`
└── out/
    ├── previs/               # 3D *_clean.png stills, contact sheets, and --clean MP4 motion references
    └── E01/                  # Generated final clips + seam checks + final assembled E01.mp4
```

---

## 3. Session Resume & Single-Source-of-Truth Discipline

When resuming a multi-session series production (or handing off between agents), **never rely on chat memory**:

1. Read `README.md` first — confirm locked **aspect ratio**, **medium** (`photoreal` / `anime2d` / `cg3d`), verbatim **Style Sentence**, **Asset Style Sentence**, chosen image/video models, target episode runtime, and logged assumptions.
2. Check disk state (`story/`, `cast/`, `shots/`, `previs/`, `out/`) to verify which specs and approved visual plates already exist.
3. Enforce **Appearance Single-Source-of-Truth**:
   - Store physical descriptions **ONLY** inside `cast/<Character>.md` (`## Spec`).
   - Do **NOT** re-describe hair color, clothing, or facial geometry inside `story/E*.md` or `shots/E*.md`. Video prompts bind characters strictly via `{{Alias}}` + reference sheets, describing only scene-specific temporary states (rain-soaked coat, bruise, prop in hand).
   - Freeze the Style Sentence, aspect ratio, and generator model in `README.md` once approved. Switching models mid-series shifts facial proportions and lighting rendering across episodes.

---

## 4. Pilot-First Validation Strategy (Avoid Expensive Rework)

Rework costs multiply linearly with episode count. Validate in expanding concentric rings:

1. **Style & Lead Character Gate:** Generate **1 lead character turnaround** and **1 hero master scene plate** first. Verify medium accuracy, anti-AI-plastic texture, and layout compliance (zero accidental second face on the center mannequin) before generating the rest of the cast.
2. **1-to-2 Clip Video Smoke Test:** Generate the first 1–2 dialogue/action clips of Episode 1 at lower draft resolution (or fast preview tier) to verify pacing, lip-sync readability, and prompt compliance before scaling to the full episode.
3. **Episode 1 Pilot Lock:** Complete Episode 1 end-to-end (`script -> assets -> 3D previs -> clips -> assembly`) and confirm creative sign-off before batch-producing Episodes 2–N.
4. **Draft-Before-Upscale:** Lock edits, trims, and surgical reshoots at standard resolution (e.g., `720p`) first; run 1080p/4K upscaling **once** on the approved cut.

---

## 5. Upstream Change Propagation Protocol

Whenever an upstream decision changes (character rename, costume revision, location remodel, style switch), **find every downstream reference before regenerating anything**:

| Upstream Change | Required Audit & Sync Action |
| :--- | :--- |
| **Character or Location Rename** | Search `story/`, `cast/`, `shots/`, `previs/`, and `README.md` for the old name (including `{{OldName}}` and ref aliases). Replace literally without altering surrounding text. |
| **Gender, Age, or Medium Change** | Search not only the name, but **trait keywords** (pronouns, facial hair, long hair, or old medium terms like `35mm film` vs `cel-shaded`). A single leftover keyword causes models to drift back to the old design. |
| **Character Appearance Change** | Edit `cast/<Name>.md` (`## Spec` first, then `## Default` prompt), regenerate the base sheet, then grep `shots/` for `{{Name}}` to list every affected clip. Never silently regenerate paid clips without confirming scope. |
| **Scene or Prop Redesign** | If a regenerated plate changes landmark walls, chair counts, or prop appearance, grep `shots/` for old feature keywords and update both the **Persistent State Ledger** and every clip prompt. Conflicting text and reference plates cause flickering hallucinations. |
| **Series-Wide Style Switch** | Invalidates **all** character sheets, scene plates, prop sheets, and generated clips. List full blast radius before proceeding. |

---

## 6. Multi-Agent / Subagent Delegation Pattern

Full series breakdowns and shot lists consume large context windows. When orchestrating subagents:

| Role | Scope | Parallelization | Strict Boundary |
| :--- | :--- | :--- | :--- |
| **Coordinator (Lead Director)** | Creative decisions, user approvals, model/budget gates, final QA | 1 coordinator | Never delegates final approval or paid generation execution blindly |
| **Asset Bible Subagent** | Complete `cast/*.md` specs & prompt assembly after breakdown | **Single agent across all episodes** (prevents duplicate or conflicting character sheets!) | Writes `.md` files only; runs read-only checks |
| **Episode Storyboard Subagent** | `story/E0N.md` -> `shots/E0N.md` + `previs/*.json` | **1 parallel agent per episode** (works best after `cast/` assets lock) | Writes `shots/` + runs `director3d timing` and `director3d render --report` |

**Mandatory Coordinator Verification on Subagent Handoff:**
1. **Cast handoff:** Every turnaround section is self-contained (verbatim Style Sentence + Subject block + unchanged Layout block), zero confusable look-alike leads, zero unscripted invented cast members.
2. **Storyboard handoff:** Run `python -m director3d.cli timing shots/E0N.md` to confirm zero speech overloads, exact shot-sum timing, verbatim dialogue match with `story/E0N.md`, valid `{{Alias}}` bindings, and run `director3d render previs/scene.json --report` to verify zero `[180° AXIS SWAP]` errors.
