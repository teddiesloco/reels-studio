# Series Bible, Season Outline & Episode Script Starter Templates

Use these structured Markdown templates (or generate them automatically via `python -m director3d.cli init my_series`) before extracting cast sheets and storyboards.

---

## 1. `story/setting.md` (Series Bible)

```markdown
# <<SERIES_TITLE>> — Series Bible

- **Genre & Core Engine:** <<e.g. Neo-Noir Mystery / Hidden-Receipt Countdown>>
- **Audience & Tone:** <<e.g. Adult · Plot-Driven Suspense>>
- **Format:** <<N>> Episodes × <<60>>s | Aspect Ratio: <<9:16>> | Medium: <<photoreal / anime2d / cg3d>>

## One-Sentence Logline
<<25–45 words starting on a concrete collision moment — protagonist, immediate conflict, active suspense.>>

## Core Selling Points (Shootable Scenes — Minimum 3)
1. **<<Contrast / Twist Tag>>:** <<Describe one vivid, filmable confrontation or payoff scene.>>
2. **<<Information Gap Tag>>:** <<Who knows what, who misunderstands, and when it detonates.>>
3. **<<Signature Set Piece>>:** <<One shareable visual beat reserved in the outline.>>

## World Rules (Paired Trigger + Cost)
1. **<<Rule Name>>:** Whenever <<trigger occurs>>, <<concrete irreversible cost/limit applies>>.
2. **<<Rule Name>>:** <<Trigger + Cost>>.

## Core Cast (Max 4 Leads — 1-Line Visual Hook Only; Full Looks Live in `cast/`)
- **<<LeadA>>** *(Aliases: <<...>>)*
  - **Identity & Tag:** <<Role + defining quirk>>
  - **Desire:** <<Concrete external goal>>
  - **Vulnerability:** <<What they cannot afford to lose>>
  - **Secret:** <<Directly tied to another lead's desire or N/A>>
  - **Arc:** <<Start -> Mid-Season Turn -> End>>
  - **Visual Hook:** <<Age, gender, 1 iconic visual anchor>>

## Mainline & Relationship Engines
- **Mainline Engine:** Goal: <<...>> | Crisis Generator: <<...>> | Cost of Failure: <<...>>
- **Relationship Engine:** `LeadA <-> LeadB`: <<Nominal relationship vs. true tension; active flashpoint>>
  - Shift 1 (E0X): <<Trigger event -> new balance>>
  - Shift 2 (E0Y): <<Trigger event -> new balance>>
  - Shift 3 (E0Z): <<Trigger event -> final state>>
```

---

## 2. `story/outline.md` (Season Outline)

```markdown
# <<SERIES_TITLE>> — Season Outline

## Macro Arc & Information-Gap Ledger
- **Arc Structure:** <<Setup (E01) -> Escalation (E02–E04) -> Reckoning (E05)>>
- **Info Gap 1:** Planted `E01` (<<clue>>) -> Paid off `E04` (<<detonation>>)

## E01 <<4–10 Word Hook Title>>
- **Synopsis:** <<Protagonist action -> Obstacle -> Consequence -> How power/status shifts>>
- **[Opening Hook]:** <<First visual beat or line of conflict (0–3s)>>
- **[Core Turn / Payoff]:** <<Concrete reversal, revelation, or counterstrike>>
- **[Closing Cliffhanger]:** <<Frozen peak moment>> *(Strong · Evidence)*
- **Cast:** LeadA, LeadB | **Locations:** Diner (Night)
```

---

## 3. `story/E01.md` (Shootable Episode Script)

```markdown
# E01 <<Episode Title>>

## Scene 1 NIGHT INT Diner
Cast: LeadA, LeadB
Δ Rain lashes the booth window. LeadA slides a matte oxblood folder dead-center across the walnut table.
LeadA (low, flat): "You told the captain you were home by midnight."
LeadB (os): If he pulled the bridge toll log, I'm dead.
LeadB (forced calm smile): "Check my building cameras. I never stepped outside."
Δ LeadA flips the folder open and taps a Polaroid face-up beneath the amber lamp.
[TITLE: LeadB · Precinct Archivist]
LeadA (quiet, unblinking): "Then explain this timestamp."
Δ LeadB's smile vanishes; his fingers stiffen flat against the wood.
```
