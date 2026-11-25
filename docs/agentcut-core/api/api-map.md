---
type: api-map
feature: "agentcut-core"
status: approved
version: 1.0.0
owner: "@ags-ba"
updated: 2026-11-25
links:
  - "docs/agentcut-core/srs/spec.md"
  - "docs/agentcut-core/ascii-screen/main.md"
  - "docs/agentcut-core/html-design/prototype.html"
changelog:
  - "2026-11-25 | /init | Ánh xạ hợp đồng Local CLI cho AgentCut"
---

# Ma Trận Ánh Xạ Giao Diện Local CLI — AgentCut Open-Source Multi-Agent Video Production CLI

<!-- ags-ba-interface: local-cli-mcp -->

> **Mục đích tài liệu:** Khóa chặt hợp đồng giữa các lệnh CLI `agentcut`, đầu vào/đầu ra JSON, tệp lưu trữ cục bộ và mã lỗi SRS (`E-agentcut-core-001..006`).

## 1. Bảng Hợp Đồng Giao Diện Local CLI

| Surface | CLI | MCP | Input | Output | Persistence | Errors |
|---|---|---|---|---|---|---|
| `agentcut-doctor-cmd` | `agentcut doctor` | none | `--remote host` | `doctor.json` | none (read-only) | `E-agentcut-core-001`, `E-agentcut-core-006` |
| `agentcut-ingest-cmd` | `agentcut ingest` | none | `source_path_or_url, --out` | `footage-index.json` | `work/footage-index.json` | `E-agentcut-core-001`, `E-agentcut-core-002`, `E-agentcut-core-005` |
| `agentcut-transcribe-cmd` | `agentcut transcribe` | none | `media_path, --lang, --srt-in` | `transcript.json, transcript.srt` | `work/transcript.json` | `E-agentcut-core-002`, `E-agentcut-core-004` |
| `agentcut-viral-score-cmd` | `agentcut viral-score` | none | `transcript_json, --top, --min-sec, --max-sec` | `candidates.json` | `work/candidates.json` | `E-agentcut-core-002`, `E-agentcut-core-003` |
| `agentcut-split-podcast-cmd` | `agentcut split-podcast` | none | `video, --start, --end, --layout, --subs, --title, --out` | `short.mp4, provenance.json` | `out/short.mp4` | `E-agentcut-core-002`, `E-agentcut-core-003`, `E-agentcut-core-004`, `E-agentcut-core-005` |
| `agentcut-broll-cmd` | `agentcut broll` | none | `query, --source, --orientation, --download, --limit` | `broll-results.json` | `work/broll-results.json` | `E-agentcut-core-005`, `E-agentcut-core-006` |
| `agentcut-voice-cmd` | `agentcut voice` | none | `--text, --provider, --voice, --rate, --out` | `voice.mp3, voice.srt, voice.json` | `work/voice.json` | `E-agentcut-core-004`, `E-agentcut-core-005`, `E-agentcut-core-006` |
| `agentcut-sub-cmd` | `agentcut sub` | none | `media, --srt, --style, --highlight, --out` | `subbed.mp4, provenance.json` | `out/subbed-report.json` | `E-agentcut-core-002`, `E-agentcut-core-004`, `E-agentcut-core-005` |
| `agentcut-compose-cmd` | `agentcut compose` | none | `--plan edit-plan.json, --aspect, --concept, --out` | `final.mp4, provenance.json` | `out/final.mp4` | `E-agentcut-core-002`, `E-agentcut-core-003`, `E-agentcut-core-004`, `E-agentcut-core-005` |
| `agentcut-remotion-init-cmd` | `agentcut remotion-init` | none | `target_dir, --template` | `remotion-manifest.json` | `motion/remotion-manifest.json` | `E-agentcut-core-003`, `E-agentcut-core-005` |
| `agentcut-qc-cmd` | `agentcut qc` | none | `video_path, --contact-sheet` | `qc-report.json, contact-sheet.jpg` | `out/contact-sheet.jpg` | `E-agentcut-core-002`, `E-agentcut-core-004` |
| `agentcut-install-skills-cmd` | `agentcut install-skills` | none | `--target claude,codex,antigravity,dsh,all, --dry-run` | `install-report.json` | `out/install-report.json` | `E-agentcut-core-005` |
| `agentcut-remote-cmd` | `agentcut remote` | none | `--host, --upload, --cmd, --pull` | `remote-result.json` | `out/remote-result.json` | `E-agentcut-core-005`, `E-agentcut-core-006` |

## 2. Quy tắc Biến đổi & Chuẩn hóa Định dạng

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `AMP-agentcut-core-001` | `BR-agentcut-core-001` | Mọi lệnh xuất JSON UTF-8 (`ensure_ascii=False`) chứa khóa `ok` (boolean), `command` (string), `error` (khi `ok=false`) và trường dữ liệu kết quả cụ thể. | Đảm bảo AI Agent parse 1 dòng JSON ổn định không lẫn log FFmpeg (`stderr`). | `P0` |
| `AMP-agentcut-core-002` | `BR-agentcut-core-003` | Mọi thời lượng chuẩn hóa về giây (`float` làm tròn 3 chữ số), kích thước khung hình chuẩn hóa `width x height` chẵn (chia hết cho 2) theo yêu cầu encoder `libx264`/`yuv420p`. | Tự làm tròn kích thước crop lẻ về số chẵn gần nhất để tránh lỗi FFmpeg `E-agentcut-core-004`. | `P0` |

## 3. Danh sách Câu hỏi Mở (Open Questions — OQ)

- [x] **OQ-001** *(Owner: `@teddy`, Đã chốt: `2026-11-25`)*: Chọn giao diện thuần Local CLI JSON (`local-cli-mcp`) để 0 token nền cho Claude Code, Codex và Antigravity.

## 4. Checklist Tự Kiểm Tra Trước Khi Chuyển `in-review`

- [x] 100% Surface khớp `data-testid` giữa `ascii-screen/main.md`, `html-design/prototype.html` và bảng 7 cột `local-cli-mcp`.
- [x] Toàn bộ mã lỗi tham chiếu đúng `E-agentcut-core-001..006` trong `srs/spec.md`.
