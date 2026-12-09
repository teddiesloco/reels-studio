---
type: api-map
feature: "reels-studio-v42"
status: approved
version: 4.2.0
owner: "@ags-ba"
updated: 2026-12-09
links:
  - docs/reels-studio-v42/srs/spec.md
  - docs/reels-studio-v42/ascii-screen/main.md
changelog:
  - "2026-12-09 | /api-map | Ánh xạ 3 tầng UI <-> HTTP /api/* & CLI/MCP <-> reels.db table.column cho v4.2.0"
---

# Bảng Ánh Xạ 3 Tầng (UI ↔ API / CLI / MCP ↔ DB) — Reels Studio v4.2

| # | Thành phần UI (`data-testid`) | Endpoint / CLI / MCP | Payload / Tham Số | Cột DB (`reels.db`) & Lưu Trữ | Quy Tắc & Mã Lỗi |
|---|---|---|---|---|---|
| 1 | `reels-v42-brief-btn` | `POST /api/action` (`reels edit-flow start-brief\|submit-brief` / `reels_edit_flow`) | `{"action":"edit-flow","sub":"submit-brief"}` | `projects.id`, `projects.meta_json` (`edit-flow-state.json`) | `BR-reels-studio-v42-001`, `BR-reels-studio-v42-002`, `E-reels-studio-v42-002` |
| 2 | `reels-v42-plan-btn` | `POST /api/action` (`reels edit-flow submit-plan\|approve\|checkpoint\|undo\|redo` / `reels_edit_flow`) | `{"action":"edit-flow","sub":"submit-plan"}` | `projects.status`, `projects.updated_at` (`checkpoints[]`) | `BR-reels-studio-v42-001`, `E-reels-studio-v42-001` |
| 3 | `reels-v42-assemble-btn` | `POST /api/jobs` (`reels edit-flow assemble`, `keep-windows`, `speed-ramp`, `review-join`) | `{"action":"assemble","out":"out.mp4"}` | `render_tasks.id`, `render_tasks.status`, `artifacts.path` | `BR-reels-studio-v42-001`, `BR-reels-studio-v42-003`, `E-reels-studio-v42-001`, `E-reels-studio-v42-003` |
| 4 | `reels-v42-filmstrip-btn` | `POST /api/action` (`reels filmstrip`, `reels audio-levels` / `reels_filmstrip`, `reels_audio_levels`) | `{"action":"filmstrip","input":"raw.mp4"}` | `artifacts.kind`, `artifacts.sha256` (PNG & JSON RMS) | `BR-reels-studio-v42-003`, `E-reels-studio-v42-003` |
| 5 | `reels-v42-compress-btn` | `GET /api/projects` & `POST /api/action` (`reels platform-limits`, `reels compress-target`) | `{"action":"compress-target","platform":"github"}` | `render_tasks.output_path`, `artifacts.bytes` | `BR-reels-studio-v42-004`, `E-reels-studio-v42-004` |
| 6 | `reels-v42-variants-btn` | `POST /api/action` (`reels ad-variants`, `style-profile`, `guide`, `builder-kit`) | `{"action":"ad-variants","brand":"Reels Studio"}` | `projects.brand_json`, `artifacts.path` (`variants-board.html`) | `BR-reels-studio-v42-002`, `BR-reels-studio-v42-004`, `E-reels-studio-v42-002`, `E-reels-studio-v42-004` |
