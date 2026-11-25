# Builder plan — agentcut-core

BA audit: PASS

## Phase 1 — Architecture & Plan Lock

Agents: planner, ags-advisor, advisor
Skills: ags-plan, ags-advise, ags-fable-thinking, ags-vibe, ags-context-engineering

- [ ] Lock scope from docs/agentcut-core/srs/spec.md: 3 BR, 6 error codes
- [ ] Confirm 1 screen(s), 13 local CLI/MCP interface(s), 1 user story file(s) before coding

## Phase 2 — Frontend UX/UI

Agents: ui-ux-designer
Skills: ags-frontend-design, ags-ui-ux-pro-max, ags-ui-styling, ags-frontend-development, ags-page-builder, ags-react-best-practices, ags-tanstack, ags-threejs, ags-shader, ags-remotion, ags-hyperframes, ags-preview

- [ ] Build screen main (docs/agentcut-core/ascii-screen/main.md) with Loading/Empty/Error/Populated states; data-testid: agentcut-broll-cmd, agentcut-compose-cmd, agentcut-doctor-cmd, agentcut-ingest-cmd, agentcut-install-skills-cmd, agentcut-qc-cmd, agentcut-remote-cmd, agentcut-remotion-init-cmd, agentcut-split-podcast-cmd, agentcut-sub-cmd, agentcut-transcribe-cmd, agentcut-viral-score-cmd, agentcut-voice-cmd

## Phase 3 — Backend API & DB

Agents: fullstack-developer
Skills: ags-backend-development, ags-databases, ags-better-auth, ags-payment-integration, ags-mcp-builder, ags-devops, ags-deploy, ags-security

- [ ] Implement local CLI/MCP interface: Surface: agentcut-doctor-cmd; CLI: agentcut doctor; MCP: none; Input: --remote host; Output: doctor.json; Persistence: none (read-only); Errors: E-agentcut-core-001`, `E-agentcut-core-006
- [ ] Implement local CLI/MCP interface: Surface: agentcut-ingest-cmd; CLI: agentcut ingest; MCP: none; Input: source_path_or_url, --out; Output: footage-index.json; Persistence: work/footage-index.json; Errors: E-agentcut-core-001`, `E-agentcut-core-002`, `E-agentcut-core-005
- [ ] Implement local CLI/MCP interface: Surface: agentcut-transcribe-cmd; CLI: agentcut transcribe; MCP: none; Input: media_path, --lang, --srt-in; Output: transcript.json, transcript.srt; Persistence: work/transcript.json; Errors: E-agentcut-core-002`, `E-agentcut-core-004
- [ ] Implement local CLI/MCP interface: Surface: agentcut-viral-score-cmd; CLI: agentcut viral-score; MCP: none; Input: transcript_json, --top, --min-sec, --max-sec; Output: candidates.json; Persistence: work/candidates.json; Errors: E-agentcut-core-002`, `E-agentcut-core-003
- [ ] Implement local CLI/MCP interface: Surface: agentcut-split-podcast-cmd; CLI: agentcut split-podcast; MCP: none; Input: video, --start, --end, --layout, --subs, --title, --out; Output: short.mp4, provenance.json; Persistence: out/short.mp4; Errors: E-agentcut-core-002`, `E-agentcut-core-003`, `E-agentcut-core-004`, `E-agentcut-core-005
- [ ] Implement local CLI/MCP interface: Surface: agentcut-broll-cmd; CLI: agentcut broll; MCP: none; Input: query, --source, --orientation, --download, --limit; Output: broll-results.json; Persistence: work/broll-results.json; Errors: E-agentcut-core-005`, `E-agentcut-core-006
- [ ] Implement local CLI/MCP interface: Surface: agentcut-voice-cmd; CLI: agentcut voice; MCP: none; Input: --text, --provider, --voice, --rate, --out; Output: voice.mp3, voice.srt, voice.json; Persistence: work/voice.json; Errors: E-agentcut-core-004`, `E-agentcut-core-005`, `E-agentcut-core-006
- [ ] Implement local CLI/MCP interface: Surface: agentcut-sub-cmd; CLI: agentcut sub; MCP: none; Input: media, --srt, --style, --highlight, --out; Output: subbed.mp4, provenance.json; Persistence: out/subbed-report.json; Errors: E-agentcut-core-002`, `E-agentcut-core-004`, `E-agentcut-core-005
- [ ] Implement local CLI/MCP interface: Surface: agentcut-compose-cmd; CLI: agentcut compose; MCP: none; Input: --plan edit-plan.json, --aspect, --concept, --out; Output: final.mp4, provenance.json; Persistence: out/final.mp4; Errors: E-agentcut-core-002`, `E-agentcut-core-003`, `E-agentcut-core-004`, `E-agentcut-core-005
- [ ] Implement local CLI/MCP interface: Surface: agentcut-remotion-init-cmd; CLI: agentcut remotion-init; MCP: none; Input: target_dir, --template; Output: remotion-manifest.json; Persistence: motion/remotion-manifest.json; Errors: E-agentcut-core-003`, `E-agentcut-core-005
- [ ] Implement local CLI/MCP interface: Surface: agentcut-qc-cmd; CLI: agentcut qc; MCP: none; Input: video_path, --contact-sheet; Output: qc-report.json, contact-sheet.jpg; Persistence: out/contact-sheet.jpg; Errors: E-agentcut-core-002`, `E-agentcut-core-004
- [ ] Implement local CLI/MCP interface: Surface: agentcut-install-skills-cmd; CLI: agentcut install-skills; MCP: none; Input: --target claude,codex,antigravity,dsh,all, --dry-run; Output: install-report.json; Persistence: out/install-report.json; Errors: E-agentcut-core-005
- [ ] Implement local CLI/MCP interface: Surface: agentcut-remote-cmd; CLI: agentcut remote; MCP: none; Input: --host, --upload, --cmd, --pull; Output: remote-result.json; Persistence: out/remote-result.json; Errors: E-agentcut-core-005`, `E-agentcut-core-006
- [ ] Enforce business rules: BR-agentcut-core-001, BR-agentcut-core-002, BR-agentcut-core-003
- [ ] Return error codes: E-agentcut-core-001, E-agentcut-core-002, E-agentcut-core-003, E-agentcut-core-004, E-agentcut-core-005, E-agentcut-core-006

## Phase 4 — BDD Verification & Review

Agents: tester, code-reviewer, code-simplifier
Skills: ags-test, ags-web-testing, ags-agent-browser, ags-code-review, ags-review-pr, ags-skill-creator, ags-ship

- [ ] Automate docs/agentcut-core/userstories/us-001.md: 6 Given/When/Then scenario(s) via E2E
- [ ] Review diff against srs/spec.md, api-map.md and the prototype before merge

## Generated from

- docs/agentcut-core/api/api-map.md
- docs/agentcut-core/ascii-screen/_index.md
- docs/agentcut-core/ascii-screen/main.md
- docs/agentcut-core/html-design/prototype.html
- docs/agentcut-core/srs/spec.md
- docs/agentcut-core/srs/user-flow.md
- docs/agentcut-core/userstories/us-001.md
