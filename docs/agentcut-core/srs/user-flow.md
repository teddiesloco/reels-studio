---
type: user-flow
feature: "agentcut-core"
status: approved
version: 1.0.0
owner: "@ags-ba"
updated: 2026-11-25
links:
  - "docs/agentcut-core/srs/spec.md"
  - "docs/agentcut-core/ascii-screen/main.md"
changelog:
  - "2026-11-25 | /init | Đặc tả luồng thao tác CLI và Multi-Agent cho AgentCut"
---

# Sơ Đồ Luồng Di Chuyển (Navigation & Execution Flow) — AgentCut Open-Source Multi-Agent Video Production CLI

> **Mục đích tài liệu:** Đặc tả hành trình từ nạp footage thô / podcast dài → phân tích & brainstorm với AI Agent → dựng video dọc 9:16 → tự kiểm định QC → cài skill đa nền tảng / chạy remote cloud.

## 1. Tổng quan Điểm vào (Entry Points) & Điểm kết thúc (Exit States)

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `UFL-agentcut-core-001` | `FR-agentcut-core-001` | Điểm vào từ terminal trực tiếp (`agentcut <cmd>`) hoặc qua AI Agent (Claude Code, Codex, Antigravity, DSH) sau khi chạy `agentcut install-skills --target all`. | Kiểm tra môi trường bằng `agentcut doctor`; thiếu FFmpeg dừng với `E-agentcut-core-001`. | `P0` |
| `UFL-agentcut-core-002` | `FR-agentcut-core-006` | Điểm kết thúc thành công trả JSON `{"ok": true, "output": "...", "provenance": "..."}` kèm video `.mp4` (9:16 `1080x1920`, `-14 LUFS`, 0 watermark) và lưới ảnh QC 12 khung `contact-sheet.jpg`. | Không ghi đè file gốc (`BR-agentcut-core-001`). | `P0` |

## 2. Sơ đồ Luồng Thực Thi (Pele Flowchart)

```pele
flowchart TD
  Entry([Entry: Raw Footage or Podcast URL]) --> Doctor[agentcut doctor]
  Doctor -->|E-agentcut-core-001| ErrEnv[Report missing ffmpeg]
  Doctor -->|OK| Ingest[agentcut ingest & transcribe]
  Ingest -->|E-agentcut-core-002| ErrIn[Report invalid media]
  Ingest -->|footage-index.json + transcript.json| Score[agentcut viral-score + AI Brainstorm]
  Score -->|Podcast 2 speakers| Split[agentcut split-podcast --layout split-2face]
  Score -->|B-roll + Voiceover + Motion| Assets[agentcut broll + voice + remotion-init]
  Assets -->|E-agentcut-core-006| ErrNet[Report network or SSH failure]
  Assets --> Compose[agentcut compose --plan edit-plan.json]
  Split --> QC[agentcut qc --contact-sheet]
  Compose --> QC
  QC -->|Vision check pass| Done([Exit: Final MP4 + contact-sheet.jpg])
  QC -->|E-agentcut-core-004 or visual fix| Compose
  ErrEnv --> DoneErr([Exit: error JSON])
  ErrIn --> DoneErr
  ErrNet --> DoneErr
```

## 3. Bảng Điều kiện Chuyển Bước & Quyền Thực Thi

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `UFL-agentcut-core-003` | `FR-agentcut-core-004` | Chuyển từ `viral-score` sang `split-podcast` khi video nguồn là podcast/phỏng vấn 2 người; chuyển sang `broll` + `voice` + `compose` khi dựng mới từ raw clip hoặc brief. | Mọi bước ghi file đích đều kiểm tra không trùng file nguồn (`E-agentcut-core-005`). | `P0` |

## 4. Xử lý Lỗi, Chạy Lại (Idempotency) & Chế độ Cloud Remote

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `UFL-agentcut-core-004` | `FR-agentcut-core-007` | Mọi bước CLI đều tái chạy an toàn trên cùng thư mục dự án mà không làm hỏng media gốc; khi chạy `--remote vps-cloud` lỗi kết nối SSH sẽ báo `E-agentcut-core-006` và giữ nguyên trạng thái cục bộ. | Không tự đăng tải video ra mạng xã hội khi chưa có xác nhận của người dùng. | `P0` |

## 5. Danh sách Câu hỏi Mở (Open Questions — OQ)

- [x] **OQ-001** *(Owner: `@teddy`, Đã chốt: `2026-11-25`)*: Luồng chính ưu tiên 2 nhánh Podcast 2 mặt trên/dưới và Raw/B-Roll + Voiceover + Sub + Remotion, chạy được cả local lẫn remote `vps-cloud`.

## 6. Checklist Tự Kiểm Tra Trước Khi Chuyển `in-review`

- [x] 100% các mục yêu cầu đã gắn mã định danh chuẩn (`UFL-agentcut-core-NNN`).
- [x] Đã gắn đủ mã lỗi `E-agentcut-core-001..006`.
- [x] Không còn câu hỏi mở chưa chốt.
