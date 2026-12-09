# Builder plan — reels-studio-v42

BA audit: PASS

## Phase 1 — Architecture & Plan Lock

Agents: planner, ags-advisor, advisor
Skills: ags-plan, ags-advise, ags-fable-thinking, ags-vibe, ags-context-engineering

- [ ] Lock scope from docs/reels-studio-v42/srs/spec.md: 4 BR, 4 error codes
- [ ] Confirm 1 screen(s), 3 endpoint(s), 1 user story file(s) before coding

## Phase 2 — Frontend UX/UI

Agents: ui-ux-designer
Skills: ags-frontend-design, ags-ui-ux-pro-max, ags-ui-styling, ags-frontend-development, ags-page-builder, ags-remotion, ags-hyperframes, ags-preview

- [ ] Build screen main (docs/reels-studio-v42/ascii-screen/main.md) with Loading/Empty/Error/Populated states; data-testid: reels-v42-assemble-btn, reels-v42-brief-btn, reels-v42-compress-btn, reels-v42-filmstrip-btn, reels-v42-plan-btn, reels-v42-variants-btn

## Phase 3 — Backend API & DB

Agents: fullstack-developer
Skills: ags-backend-development, ags-databases, ags-mcp-builder, ags-security

- [ ] Implement endpoint: 1 `reels-v42-brief-btn` `POST /api/action` (`reels edit-flow start-brief\ submit-brief` / `reels_edit_flow`) `{"action":"edit-flow","sub":"submit-brief"}` `projects.id`, `projects.meta_json` (`edit-flow-state.json`) `BR-reels-studio-v42-001`, `BR-reels-studio-v42-002`, `E-reels-studio-v42-002` ; `reels-v42-plan-btn`, approve\, checkpoint\, undo\, redo` / `reels_edit_flow`), `{"action":"edit-flow","sub":"submit-plan"}`, `projects.status`, `projects.updated_at` (`checkpoints[]`), `BR-reels-studio-v42-001`, `E-reels-studio-v42-001`, `reels-v42-filmstrip-btn`, `{"action":"filmstrip","input":"raw.mp4"}`, `artifacts.kind`, `artifacts.sha256` (PNG & JSON RMS), `BR-reels-studio-v42-003`, `E-reels-studio-v42-003`, 6, `reels-v42-variants-btn`, `{"action":"ad-variants","brand":"Reels Studio"}`, `projects.brand_json`, `artifacts.path` (`variants-board.html`), `BR-reels-studio-v42-002`, `BR-reels-studio-v42-004`, `E-reels-studio-v42-002`, `E-reels-studio-v42-004`
- [ ] Implement endpoint: 3 `reels-v42-assemble-btn` `POST /api/jobs` (`reels edit-flow assemble`, `keep-windows`, `speed-ramp`, `review-join`) `{"action":"assemble","out":"out.mp4"}` `render_tasks.id`, `render_tasks.status`, `artifacts.path` `BR-reels-studio-v42-001`, `BR-reels-studio-v42-003`, `E-reels-studio-v42-001`, `E-reels-studio-v42-003`
- [ ] Implement endpoint: 5 `reels-v42-compress-btn` `GET /api/projects` & `POST /api/action` (`reels platform-limits`, `reels compress-target`) `{"action":"compress-target","platform":"github"}` `render_tasks.output_path`, `artifacts.bytes` `BR-reels-studio-v42-004`, `E-reels-studio-v42-004`
- [ ] Enforce business rules: BR-reels-studio-v42-001, BR-reels-studio-v42-002, BR-reels-studio-v42-003, BR-reels-studio-v42-004
- [ ] Return error codes: E-reels-studio-v42-001, E-reels-studio-v42-002, E-reels-studio-v42-003, E-reels-studio-v42-004

## Phase 4 — BDD Verification & Review

Agents: tester, code-reviewer, code-simplifier
Skills: ags-test, ags-verify, ags-web-testing, ags-agent-browser, ags-code-review, ags-review-pr, ags-skill-creator, ags-ship

- [ ] Automate docs/reels-studio-v42/userstories/us-001.md: 8 Given/When/Then scenario(s) via E2E
- [ ] Run 7-layer deterministic gate (`ai-sdlc verify --target . --deep --review-brief`, plus `ai-sdlc mutate --strict` for critical logic) before independent review
- [ ] Review diff against srs/spec.md, api-map.md and the prototype before merge

## Generated from

- docs/reels-studio-v42/api/api-map.md
- docs/reels-studio-v42/ascii-screen/_index.md
- docs/reels-studio-v42/ascii-screen/main.md
- docs/reels-studio-v42/html-design/prototype.html
- docs/reels-studio-v42/srs/spec.md
- docs/reels-studio-v42/srs/user-flow.md
- docs/reels-studio-v42/userstories/us-001.md
