# Builder plan — agentcut-v2

BA audit: PASS

## Phase 1 — Architecture & Plan Lock

Agents: planner, ags-advisor, advisor
Skills: ags-plan, ags-advise, ags-fable-thinking, ags-vibe, ags-context-engineering

- [ ] Lock scope from docs/agentcut-v2/srs/spec.md: 4 BR, 6 error codes
- [ ] Confirm 1 screen(s), 1 endpoint(s), 1 user story file(s) before coding

## Phase 2 — Frontend UX/UI

Agents: ui-ux-designer
Skills: ags-frontend-design, ags-ui-ux-pro-max, ags-ui-styling, ags-frontend-development, ags-page-builder, ags-react-best-practices, ags-tanstack, ags-threejs, ags-shader, ags-remotion, ags-hyperframes, ags-preview

- [ ] Build screen main (docs/agentcut-v2/ascii-screen/main.md) with Loading/Empty/Error/Populated states

## Phase 3 — Backend API & DB

Agents: fullstack-developer
Skills: ags-backend-development, ags-databases, ags-better-auth, ags-payment-integration, ags-mcp-builder, ags-devops, ags-deploy, ags-security

- [ ] Implement endpoint: `studio-comment-form` / `agentcut studio` HTTP `GET /api/state`, `POST /api/comments`, `PATCH /api/comments/:id` (bind `127.0.0.1`) `engine/modules/workbench.mjs` Sổ nhận xét theo mốc giây của dự án (JSON cục bộ) `E-agentcut-v2-003`, `E-agentcut-v2-005`
- [ ] Enforce business rules: BR-agentcut-v2-001, BR-agentcut-v2-002, BR-agentcut-v2-003, BR-agentcut-v2-004
- [ ] Return error codes: E-agentcut-v2-001, E-agentcut-v2-002, E-agentcut-v2-003, E-agentcut-v2-004, E-agentcut-v2-005, E-agentcut-v2-006

## Phase 4 — BDD Verification & Review

Agents: tester, code-reviewer, code-simplifier
Skills: ags-test, ags-web-testing, ags-agent-browser, ags-code-review, ags-review-pr, ags-skill-creator, ags-ship

- [ ] Automate docs/agentcut-v2/userstories/us-001.md: 6 Given/When/Then scenario(s) via E2E
- [ ] Review diff against srs/spec.md, api-map.md and the prototype before merge

## Generated from

- docs/agentcut-v2/api/api-map.md
- docs/agentcut-v2/ascii-screen/_index.md
- docs/agentcut-v2/ascii-screen/main.md
- docs/agentcut-v2/cleanroom-spec.md
- docs/agentcut-v2/html-design/prototype.html
- docs/agentcut-v2/srs/spec.md
- docs/agentcut-v2/srs/user-flow.md
- docs/agentcut-v2/userstories/us-001.md
