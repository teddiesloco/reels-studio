---
type: api-map
feature: "agentcut-v2"
status: approved
version: 2.0.0
owner: "@ags-ba"
updated: 2026-11-25
links:
  - "docs/agentcut-v2/srs/spec.md"
  - "docs/agentcut-v2/ascii-screen/main.md"
---

# Bản Đồ Hợp Đồng Lệnh CLI, MCP & Studio HTTP — AgentCut v2

## 1. Bảng Ánh Xạ 3 Tầng (Giao diện Agent / CLI / MCP <-> Mô-đun Kernel <-> Tệp Đầu Ra)

| Thành phần Giao diện (`data-testid` / Lệnh) | Hợp đồng Gọi (CLI / MCP / HTTP) | Mô-đun Xử lý (`engine/`) | Kho Lưu trữ / Đầu ra | Mã Lỗi Có Thể Trả |
|---|---|---|---|---|
| `action-doctor` / `agentcut doctor` | CLI `doctor --json` & MCP `agentcut_doctor` | `engine/modules/env.mjs` | Báo cáo JSON chỉ-đọc trên `stdout` | `E-agentcut-v2-001`, `E-agentcut-v2-006` |
| `action-setup-skills` / `agentcut setup` | CLI `setup --target all --json` & `skills install` | `engine/modules/env.mjs`, `engine/modules/hosts.mjs` | Thư mục skill 4 agent (`claude`, `codex`, `antigravity`, `dsh`) | `E-agentcut-v2-005` |
| `action-mcp-serve` / `agentcut mcp` | CLI `mcp serve` (JSON-RPC 2.0 stdio) & `mcp register` | `engine/core/mcp-server.mjs`, `engine/modules/hosts.mjs` | Cấu hình MCP của agent host (ghi atomic) | `E-agentcut-v2-003`, `E-agentcut-v2-005` |
| `action-keys` / `agentcut keys` | CLI `keys ls`, `keys set`, `keys rm` | `engine/modules/env.mjs` | Tệp khóa cục bộ phân quyền `0600` trong thư mục cấu hình | `E-agentcut-v2-003`, `E-agentcut-v2-005` |
| `action-fetch-inspect` / `agentcut fetch` | CLI `fetch`, `inspect`, `broll`, `redact` | `engine/modules/media.mjs` | Thư mục workspace chứa metadata JSON, media tải về và tệp ghi công | `E-agentcut-v2-002`, `E-agentcut-v2-005`, `E-agentcut-v2-006` |
| `action-speech` / `agentcut tts` | CLI `tts`, `transcribe`, `viral-score` | `engine/modules/speech.mjs` | Tệp âm thanh giọng đọc, phụ đề SRT và danh sách ứng viên viral | `E-agentcut-v2-001`, `E-agentcut-v2-003`, `E-agentcut-v2-005` |
| `action-synth-mix` / `agentcut synth` | CLI `synth bed`, `synth sfx`, `mix` | `engine/modules/audio.mjs` | Tệp WAV nhạc nền DSP theo nhịp, SFX one-shot và bản trộn master WAV | `E-agentcut-v2-003`, `E-agentcut-v2-004`, `E-agentcut-v2-005` |
| `action-compose-podcast` / `agentcut compose` | CLI `compose`, `split-podcast`, `sub` | `engine/modules/video.mjs` | Video MP4 0 watermark, phụ đề ASS và tệp provenance JSON | `E-agentcut-v2-002`, `E-agentcut-v2-003`, `E-agentcut-v2-004`, `E-agentcut-v2-005` |
| `action-scenes` / `agentcut render` | CLI `render`, `safe-zones`, `motion-init` | `engine/modules/scenes.mjs` | Ảnh chụp / chuỗi khung HTML Chrome, báo cáo vùng an toàn và khung motion | `E-agentcut-v2-001`, `E-agentcut-v2-003`, `E-agentcut-v2-004` |
| `action-quality` / `agentcut check` | CLI `check`, `review`, `deliver` | `engine/modules/quality.mjs` | Báo cáo kiểm định JSON, sổ cổng duyệt SHA-256, MP4 cuối và lưới 12 khung | `E-agentcut-v2-002`, `E-agentcut-v2-003`, `E-agentcut-v2-004`, `E-agentcut-v2-005` |
| `studio-comment-form` / `agentcut studio` | HTTP `GET /api/state`, `POST /api/comments`, `PATCH /api/comments/:id` (bind `127.0.0.1`) | `engine/modules/workbench.mjs` | Sổ nhận xét theo mốc giây của dự án (JSON cục bộ) | `E-agentcut-v2-003`, `E-agentcut-v2-005` |
| `action-remote` / `agentcut remote` | CLI `remote --host vps-cloud --cmd ...` | `engine/modules/hosts.mjs` | Tệp thành phẩm kéo từ VPS về thư mục xuất cục bộ | `E-agentcut-v2-003`, `E-agentcut-v2-005`, `E-agentcut-v2-006` |

## 2. Hợp Đồng JSON Chuẩn Trên `stdout`

- Thành công: `{"ok": true, "command": "<tên-lệnh>", ...}` (1 dòng JSON gọn, exit `0`).
- Thất bại: `{"ok": false, "command": "<tên-lệnh>", "error": {"code": "E-agentcut-v2-NNN", "message": "...", "hint": "..."}}` (exit `1` cho lỗi vận hành/mạng/render, exit `2` cho lỗi tham số/đầu vào/quyền ghi).
