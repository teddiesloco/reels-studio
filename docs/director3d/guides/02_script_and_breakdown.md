# Guide 02 — Series Bible, Episode Scripting & Structured Asset Breakdown

Great cinematography cannot rescue a flat or unshootable script. This guide translates raw story concepts (or existing novels/drafts) into **shootable, tightly paced episode scripts** and **clean asset breakdowns** ready for visual locking.

---

## 1. Genre-Adaptive Storytelling Standards

Apply pacing rules to match the genre — **never** force melodramatic twists into quiet stories:
- **Universal baseline (all genres):** Clear character motivation, causal scene progression, unbroken physical/knowledge continuity, and 100% camera-visible writing.
- **High-stakes / Thriller / Drama / Revenge:** Uses 3–5s impact beats, escalating payoffs, strong cliffhangers, and sharp reversals.
- **Slice-of-Life / Cozy / Character Study / Animal Comedy:** Evaluates on emotional payoff, relationship shifts, observational comedy, and purposeful quiet beats — do **not** invent artificial villains or fake emergencies.
- **Mystery / Noir:** Evaluates on investigative escalation, fair-play clue planting, and satisfying clue payoff.

---

## 2. The Series Bible (`story/setting.md`)

Establish 6 tight pillars before writing Episode 1:

### A. Four Direction Pillars
1. **Genre + Core Conflict Engine:** What recurring mechanism generates fresh episodes? (e.g., hidden identity, countdown investigation, rival partnership, contract dilemma).
2. **Target Audience & Rating:** Sets visual/thematic boundaries.
3. **Narrative Drive (Pick ONE and keep it across Bible, Outline, and Scripts):**
   - *Plot-Driven:* Escalating stakes, schemes, external victory.
   - *Emotion-Driven:* Misunderstandings, betrayals, cathartic reversals.
   - *Relationship-Driven:* Chemistry, shifting power balance, bond evolution.
4. **Episode Count & Target Runtime:** Defines narrative capacity (e.g., `5 eps × 60s`, `10 eps × 90s`, or `20 eps × 120s`).

### B. Visualized Selling Points (Minimum 3)
Write every selling point as a **shootable scene**, never an adjective:
- **Bad:** *"Extremely satisfying revenge moments."*
- **Good:** *"After her rival pours vintage wine over her coat at the gala, the heiress swirls one drop on a silver spoon and proves in front of the entire room that the auctioned bottle is a counterfeit."*

Stack 2–3 proven hooks: **Status/Skill Contrast**, **Dramatic Irony (Information Gap)**, **Power + Explicit Cost**, **Screenshot-Worthy Set Pieces**, and **Early Planted Payoff Expectation**.

### C. One-Sentence Logline (25–45 words)
Open on a **concrete moment of conflict**, naming the protagonist, active collision, and immediate suspense. Never open with *"This story is about..."*.

### D. Cast Bios & Tension Web
- Cap core leads at **≤ 4** (≤ 6 for ensemble).
- Give each core character 5 crisp lines: **Identity + Tag**, **Concrete External Desire**, **Fatal Vulnerability**, **Secret** (*N/A if genre doesn't require one*), and **Arc** (`Start -> Turn -> End`).
- **Tension Web Rule:** At least half of all character secrets must directly collide with another lead's desire or secret. Unconnected backstory secrets create zero drama.
- **Appearance Boundary:** Write only **1 sentence** in `setting.md` (age impression, gender, 1 visual hook). Full anatomy, wardrobe, and textures belong exclusively in `cast/<Character>.md`.

### E. Dual Engines (Mainline + Relationship)
- **Mainline Engine:** Protagonist's goal + recurring obstacle generator + concrete cost of failure. *Test:* Remove any single episode — can the next crisis still emerge organically from the engine?
- **Relationship Engine:** Format `A <-> B: Nominal role vs. true dynamic; active flashpoint`, charting at least **3 event-driven shifts** (rescue, betrayal, confession, alliance, power inversion).

### F. Paired World Rules (3–6 rules; 1–2 for ≤30s micro-episodes)
Every special rule (supernatural ability, sci-fi tech, or social/legal contract) MUST pair **Trigger + Cost/Constraint**.
- **Bad:** *"The detective can read minds."*
- **Good:** *"Every time the detective reads a suspect's memory, he permanently loses one hour of his own childhood."*

---

## 3. Season Outline & Hook Pacing (`story/outline.md`)

### Season Arc Structure
| Total Episodes | Macro Structure |
| :--- | :--- |
| `≤ 4 eps` | Single continuous arc: Setup & Hook (E01) -> Escalation -> Payoff & Closure |
| `5–29 eps` | 3 Phases: Setup (`15–25%`) -> Confrontation (`45–60%`) -> Resolution (`20–30%`) |
| `≥ 30 eps` | 4 Phases: Setup (`15–20%`) -> Development (`30–40%`) -> Escalation (`25–30%`) -> Finale (`15–20%`) |

### Single-Episode Capacity Budget
| Episode Runtime | Max Core Events | Beat Targets |
| :--- | :---: | :--- |
| `≤ 30s` | `1` | 1 payoff or twist + visual cliffhanger |
| `31–90s` | `1–2` | 1–2 payoffs/turns + visual cliffhanger |
| `> 90s` | `2` | 2–3 payoffs/turns + visual cliffhanger |

> Cramming 3+ major events into a 60s episode leaves 1–2 lines per beat and destroys dramatic tension. Split across episodes instead.

### Hook Strength Taxonomy
| Tier | Criteria | Where Required |
| :--- | :--- | :--- |
| **Strong** | Immediate threat to **Life, Core Goal, Key Relationship, Secret Identity, or Damning Evidence** frozen at peak tension (e.g., folder half-opened, silhouette stepping through the window, DNA match printed). | Episode 1 + every phase finale |
| **Medium** | Concrete looming action with clear next-episode stakes (*"The auditor arrives at 9 AM — and she's leading the team."*). | Standard mid-season episodes |
| **Weak (Avoid)** | Pure atmosphere or vague tease (*"A shadow smiles in the dark"*, *"Five years later"*, *"Bigger trouble is coming"*). | **Never use** as an episode cliffhanger |

### Anti-Repetition & Escalation Rules
- **Escalation Ladder:** Verbal pushback / minor proof -> Resource / status counterstrike -> Public exposure / total reckoning. Never repeat the same conflict template (`pressure -> comeback -> total win`) 3 episodes in a row; rotate at least one of **Opponent, Rule, Cost, or Arena**.
- **Foreshadowing Rule:** Every twist requires a visible clue planted at least 1 episode earlier (prop, line, anomaly). Maintain an **Information-Gap Ledger** (`Planted in E0X -> Paid off in E0Y`).
- **Consistent Canonical Naming:** Every `Cast:` name and `Location (Day/Night)` tag in `outline.md` becomes a filename in `cast/`. Use **one canonical name** across the entire season!

---

## 4. Shootable Episode Script Format (`story/E01.md`)

Use a clean, machine-parseable format so both human directors and `director3d timing` can audit dialogue pacing directly:

```markdown
# E01 Episode Title

## Scene 1 NIGHT INT Late-Night Diner
Cast: Detective, Friend
Δ Rain streaks the booth window. Detective slides a dark red folder across the walnut table.
Detective (low, steady): "You told the captain you were home by midnight."
Friend (os): If he saw the receipt, I'm finished.
Friend (forced smile): "Check my building cameras. I never left."
Δ Detective flips a Polaroid face-up under the amber lamp.
[TITLE: Friend · Precinct Archivist]
```

**Format Rules:**
- **Scene Header:** `## Scene N DAY/NIGHT INT/EXT Canonical Location`. Start a new scene whenever **time OR physical room** changes.
- **Action Lines (`Δ`):** Strictly one camera-visible action or sound per line. Zero prose metaphors, zero unfilmable thoughts, zero camera angles (camera choreography belongs in `shots/E01.md`).
- **Dialogue:** `Name (brief delivery note): "Spoken text"`. Short spoken sentences (`≤ 12–15 words` per line; fragments during fights or chases). Use `(os)` for internal monologue (≤ 12 words, max 2 per scene) and `(vo)` for narration, phone audio, or radio.
- **Zero Exposition Dumps:** Characters never explain facts both already know. Deliver backstory through props, action, or concise `[TITLE: Name · Role]` overlays.
- **Episode 2+ Pick-Up Rule:** Start on the **exact next beat** after the previous episode's cliffhanger — zero recap voiceover, zero replaying the last scene.

### Episode Runtime & Dialogue Density Targets
Audit scripts immediately with `python -m director3d.cli timing story/E01.md --seconds 60`:
- **English speech target:** `~2.2–2.6 words/sec` spoken rate (aim for **~110–155 spoken words per 60s episode**, leaving breathing room for action beats, reactions, and speaker turns).
- **Vietnamese / CJK target:** `~2.8–3.5 syllables or chars/sec` (aim for **~170–240 syllables/chars per 60s episode**).
- **Rhythm Checks:**
  - **5-Second Beat Test:** Slice the script into 5-second blocks — consecutive empty blocks with no conflict, revelation, or emotional shift indicate drag.
  - **Every scene needs ≥ 2 physical escalators** (snatching an object, blocking a doorway, slamming evidence, shifting alliances, hanging up a call) — pure seated talk with zero physical shifts plays like radio.
  - **4-Step Payoff (Drama/Action):** `Suppression -> Restraint -> Trigger (visible proof/line) -> Release (opponent collapses)` — keep Trigger and Release in the **same scene**.

---

## 5. 10-Dimension Script Audit & Anti-AI-Cliché Blacklist

Before locking an episode script, run the **3 Hard Gates** and **10 Weighted Dimensions**:

**Hard Gates:**
1. **G1 Not Shootable:** Summary/novel prose lacking concrete `## Scene` and `Δ` visual actions -> Reject & rewrite.
2. **G2 Content Safety:** Unacceptable harmful content -> Block & rewrite.
3. **G3 Structural Loop:** Same conflict structure (`bully -> counter -> win`) 3 episodes straight -> Cap pacing & payoff scores; redesign opponent/cost/arena.

**10 Weighted Dimensions (Score 1–10; require verbatim script evidence for every score):**
| # | Dimension | Weight | Failing Signal | Passing Signal |
| :--- | :--- | :---: | :--- | :--- |
| **D1** | Opening Hook | `12%` | Weather/lore intro; conflict arrives after 15–30s | First line or visual beat drops straight into conflict/anomaly |
| **D2** | Closing Hook | `14%` | Flat fade-out or vague mood tease | Cuts at peak tension on Life/Goal/Relationship/Identity/Evidence |
| **D3** | Payoff / Catharsis | `14%` | Passive lead or unearned deus-ex-machina win | Foreshadowed tactic + tangible cost + higher intensity than last ep |
| **D4** | Reversal & Info Gap | `10%` | Predictable straight line or random coincidence | Surprising yet inevitable; reshapes stakes or alliances |
| **D5** | Memorable Lines & Wit | `14%` | Stiff, forgettable speeches | 1–2 shareable lines rooted in profession, contrast, or irony |
| **D6** | Pacing Density | `12%` | Repetitive exposition, dead 5-second spans | New event every 15–20s; visible/verbal turn every 3–5s |
| **D7** | Dialogue Voice | `10%` | Essay grammar, identical voices, AI clichés | Crisp spoken rhythm, subtext, distinguishable without names |
| **D8** | Character & Stakes | `6%` | Passive protagonist; cartoon-evil villain | Active choice in Scene 1; concrete antagonist motive |
| **D9** | Continuity & Logic | `4%` | Disappearing injuries, teleporting actors, repeated actions | Seamless spatial, prop, injury, and knowledge timeline |
| **D10** | Shootability & Format | `4%` | Internal thoughts written as action; multi-location scenes | Clean `Scene / Cast / Δ / Dialogue` structure, 100% filmable |

**Anti-AI-Cliché Blacklist (Search and Eliminate):**
- *"A cold glint flashed in her eyes"* / *"A faint smirk curved his lips"* / *"The air seemed to freeze"* / *"Time stood still"* / *"Mixed emotions washed over him"* / *"Speak slowly, word by word"* / *"This time, it's my turn"* / *"Unexplainable dread"*.
- **Fix:** Replace posture/vibe clichés with concrete physical verbs and specific stakes (*"My money's in my coat. Reach for it and lose a finger."*).

---

## 6. Structured Asset Breakdown Rules (Script -> `cast/*.md`)

Never build character or location lists from memory. Extract systematically across **all episodes**:

### A. Character Extraction & Tiering
- **Include:** Every named or speaking individual (including unnamed speakers with dialogue, e.g., `Precinct Guard` if they have lines/actions).
- **Exclude:** Generic crowds, mentioned-only offscreen names, silent background functionaries.
- **Canonical Alias Merging:** Merge nicknames, titles, and full names proven to be the same person (`"Vance"`, `"Detective"`, `"Inspector Vance"` -> one canonical `cast/Vance.md` with aliases logged). Never merge solely on shared surname or occupation.
- **4 Tiers:**
  - **Lead (`1–3` max):** Drives the main plot across ≥25% of episodes. Up to `4` long-term outfit variants.
  - **Major Supporting:** Repeatedly turns key plot events. Up to `2` outfit variants.
  - **Supporting:** Named role with distinct scenes. `1` base look.
  - **Extra:** Functional role or 1–2 scenes -> **No solo turnaround**; use a shared **Crowd/Group Sheet** if visually featured.
- **Variant Threshold (CRITICAL):** Create a new outfit variant **ONLY** for sustained changes (multi-scene costume change, long-term disguise, age jump, social status leap). Temporary states (**rain, blood, tears, ripped sleeve, disheveled hair**) are **Conditions** written in video prompts (or dedicated state plates if held across 3+ clips) — **NOT** base wardrobe variants!

### B. Biographical Traces vs. Generic Clichés
Give each main character **1–2 grounded physical wear traces** derived from their personal history (`Cause -> Visible Trace`), never generic job stereotypes:
- **Good:** *"Ten years hunched over ledgers -> polished wear on right jacket cuff, slight forward shoulder stoop."* / *"Just released from prison -> collar sits half a size loose, sharp cheekbones."*
- **Bad:** *"Strict manager -> neat suit"* (generic to anyone in that job) or *"Scheming personality -> narrow eyes"* (never derive bone structure from morality!).

### C. Location Normalization Rules
Location identity accuracy matters more than minimizing asset count — merging two rooms corrupts architectural continuity.
- **Merge:** Sub-zones inside the same continuous room (`"Diner Booth"` + `"Diner Counter"` -> `"Late-Night Diner"`, unless physically walled off).
- **Separate:**
  - **Interior vs. Exterior** (`"Diner Interior"` vs. `"Diner Entrance/Sidewalk"` — thresholds, stoops, and front doors are exterior!).
  - **Vehicles & Enclosed Cabins** (`"Sedan Interior"` vs. `"Street Outside Sedan"`, `"Elevator Cabin"` vs. `"Hallway"`).
  - **Distinct owners' rooms** (never reuse generic `"Bedroom"` or `"Office"` across two different owners — prefix with owner: `"Chen_Apartment_LivingRoom"`, `"HQ_ConferenceRoom"`).
- **Empty Plate Design:** Record **only permanent architecture & fixed furniture** (`1–2` anchor landmarks, materials, era artifacts, lived-in wear). Exclude characters, small handheld props (cups, phones, papers), and temporary messes (shattered glass, overturned chairs — put those in a derived state version like `## After_Fight`).
