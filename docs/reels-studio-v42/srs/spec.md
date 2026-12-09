---
type: srs
feature: "reels-studio-v42"
status: approved
version: 4.2.0
owner: "@ags-ba"
updated: 2026-12-09
links:
  - docs/reels-studio-v42/srs/user-flow.md
  - docs/reels-studio-v42/ascii-screen/main.md
  - docs/reels-studio-v42/api/api-map.md
  - docs/reels-studio-v42/userstories/us-001.md
changelog:
  - "2026-12-09 | /srs | Hoàn thiện đặc tả đầy đủ 6 mắt xích AGS-BA cho Reels Studio v4.2.0"
---

# Đặc Tả Yêu Cầu Phần Mềm (SRS) — Reels Studio v4.2 Agentic Edit-Flow & Delivery Suite

> **Phạm vi:** Hai mô-đun cốt lõi (`engine/modules/edit-flow.mjs` và `engine/modules/delivery-tools.mjs`) cùng tích hợp CLI (`115` lệnh), MCP stdio (`105` công cụ), `reels.db` SQLite WAL và giao diện Workbench cục bộ cho phiên bản phát hành `v4.2.0` (`MIT`, `0` runtime npm deps, `0` watermark, `0` paywall).

## 1. Biến Nghiệp Vụ Cố Định (`@policy`)

- `@max-skill-bytes = 4096` (ngân sách tối đa cho `skills/reels-studio/SKILL.md`).
- `@max-keep-windows = 80` (số khoảng cắt/giữ tối đa trong một lần gọi `keep-windows`).
- `@speed-min = 0.25`, `@speed-max = 4.0` (dải tốc độ hợp lệ của `speed-ramp` giữ cao độ bằng chuỗi `atempo`).
- `@safe-top-pct = 14`, `@safe-bottom-pct = 25` (vùng an toàn bắt buộc cho 5 biến thể quảng cáo `ad-variants`).
- `@target-lufs = -14.0`, `@max-true-peak-dbtp = -1.5` (ngưỡng âm lượng phát thanh 48kHz).
- `@platform-catalog-size = 18`, `@craft-guide-count = 19`, `@builder-kit-count = 6`.

## 2. Yêu Cầu Chức Năng (`FR-reels-studio-v42-*`)

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả | Điều kiện / Ràng buộc | Ưu tiên |
|---|---|---|---|---|
| `FR-reels-studio-v42-001` | `US-reels-studio-v42-001` | Cung cấp máy trạng thái quy trình dựng video khóa cổng (`edit-flow`: `start-brief`, `submit-brief`, `submit-plan`, `approve`, `assemble`, `checkpoint`, `restore`, `undo`, `redo`, `status`) trên CLI và MCP `reels_edit_flow`. | Áp dụng `BR-reels-studio-v42-001`; vi phạm thứ tự giai đoạn trả `E-reels-studio-v42-001`. | `P0` |
| `FR-reels-studio-v42-002` | `US-reels-studio-v42-001` | Cung cấp kho 19 cẩm nang thực chiến nạp theo yêu cầu (`guide ls/show/search`, gồm `design-pool`), hồ sơ phong cách bền vững (`style-profile get/set/reset` phạm vi `global`/`project`) và 6 bộ quy trình vai trò (`builder-kit ls/show`). | Tuân thủ `@max-skill-bytes` và `BR-reels-studio-v42-002`; khóa không hợp lệ trả `E-reels-studio-v42-002`. | `P0` |
| `FR-reels-studio-v42-003` | `US-reels-studio-v42-001` | Cung cấp bộ công cụ cảm nhận hình/tiếng cho AI agent (`filmstrip`, `audio-levels`, `review-join`) và biên tập theo khoảng thời gian (`keep-windows` bám ranh giới từ, `speed-ramp` `0.25x-4x`) chạy bằng FFmpeg thật. | Tuân thủ `BR-reels-studio-v42-003`; tệp nguồn thiếu hoặc ghi đè nguồn trả `E-reels-studio-v42-003`. | `P0` |
| `FR-reels-studio-v42-004` | `US-reels-studio-v42-001` | Cung cấp bảng giới hạn 18 nền tảng (`platform-limits`), nén đúng trần dung lượng MB bằng 2-pass bitrate (`compress-target`) và sinh 5 biến thể quảng cáo khác hẳn cấu trúc có kiểm vùng an toàn (`ad-variants`). | Tuân thủ `BR-reels-studio-v42-004`; vượt trần hoặc đầu vào sai trả `E-reels-studio-v42-004`. | `P0` |

## 3. Quy Tắc Nghiệp Vụ (`BR-reels-studio-v42-*`)

| Mã ID | Tham chiếu Nguồn | Nội dung Quy tắc Nghiệp vụ | Ràng buộc & Kiểm chứng | Ưu tiên |
|---|---|---|---|---|
| `BR-reels-studio-v42-001` | `FR-reels-studio-v42-001` | Khóa cứng chuỗi trạng thái `brief -> plan -> [script_checkpoint] -> structure -> [rough_checkpoint] -> polish -> export`; lệnh `assemble` từ chối thực thi nếu chưa có `brief` hợp lệ và kế hoạch đã qua kiểm mạch câu `lintEditPlanBeats()`. | Đảm bảo không cắt đứt câu hay sai thứ tự beat; vi phạm trả `E-reels-studio-v42-001`. | `P0` |
| `BR-reels-studio-v42-002` | `FR-reels-studio-v42-002` | `style-profile` hợp nhất cấu hình theo thứ tự `project` ghi đè `global` hoàn toàn miễn phí không giới hạn số dự án; toàn bộ 19 cẩm nang Craft nạp theo yêu cầu để giữ `SKILL.md <= @max-skill-bytes`. | Kiểm bằng `style-profile get` và giới hạn byte `SKILL.md`; sai phạm trả `E-reels-studio-v42-002`. | `P0` |
| `BR-reels-studio-v42-003` | `FR-reels-studio-v42-003` | Mọi lệnh xử lý tệp media (`filmstrip`, `audio-levels`, `keep-windows`, `review-join`, `speed-ramp`) bắt buộc gọi FFmpeg với `shell: false`, chặn tuyệt đối ghi đè tệp nguồn, chặn symlink traversal và giới hạn tối đa `@max-keep-windows` khoảng cắt. | Kiểm bằng `guardNotOverwriteSource()` và dải `@speed-min..@speed-max`; vi phạm trả `E-reels-studio-v42-003`. | `P0` |
| `BR-reels-studio-v42-004` | `FR-reels-studio-v42-004` | `compress-target` tính toán bitrate 2-pass để tệp xuất ra nhỏ hơn hoặc bằng trần MB của nền tảng đích; `ad-variants` bắt buộc sinh đủ 5 cấu trúc bố cục tách biệt và khóa chữ ngoài vùng `@safe-top-pct` / `@safe-bottom-pct`. | Xác minh kích thước thật trên đĩa bằng `fs.statSync().size` và kiểm tọa độ vùng an toàn; sai đầu vào trả `E-reels-studio-v42-004`. | `P0` |

## 4. Yêu Cầu Phi Chức Năng (`NFR-reels-studio-v42-*`) & Quy Mô Vận Hành

> **Ước lượng quy mô cục bộ:** `1` người dùng / máy (macOS/Linux/Windows, RAM từ `8 GB`), tối đa `1-2` tiến trình FFmpeg song song, `reels.db` SQLite WAL tăng ~`1-5 MB/tháng` metadata dự án, không tải video lên máy chủ ngoài (`local-first`).
> - [x] `SC-1` Chạy cục bộ 100% không cần khóa API hay lưu trữ đám mây.
> - [x] `SC-2` Giới hạn đồng thời FFmpeg an toàn cho máy RAM 8 GB, dọn tiến trình mồ côi qua `orphan-reaper`.
> - [x] `SC-3` Toàn bộ ghi tệp trạng thái dùng atomic staged write, chống hỏng JSON/SQLite khi ngắt đột ngột.
> - [x] `SC-4` Tách biệt bí mật: `secret-scan . --fail-on-hit` đạt 0 hit, không hardcode đường dẫn người dùng hay hạ tầng nội bộ.
> - [x] `SC-5` Zero runtime npm dependencies: chỉ dùng Node.js `>= 20` ESM chuẩn + FFmpeg/FFprobe hệ thống.
> - [x] `SC-6` Cổng kiểm vệ sinh phát hành (`Ship-Readiness Hygiene Gate`) chặn 100% tên đối thủ, ký tự CJK và từ khóa quy trình nội bộ.

| Mã ID | Tham chiếu Nguồn | Nội dung Yêu cầu Phi Chức Năng | Ngưỡng Nghiệm Thu | Ưu tiên |
|---|---|---|---|---|
| `NFR-reels-studio-v42-001` | `FR-reels-studio-v42-001` | Bảo mật thực thi & tệp: 100% lệnh con dùng `spawn`/`execFile` với `shell: false`, bảo vệ nguồn và `secret-scan` 0 hit. | `0` lỗ hổng shell injection, `0` secret hit. | `P0` |
| `NFR-reels-studio-v42-002` | `FR-reels-studio-v42-002` | Tính toàn vẹn gói phát hành MIT: `0` runtime npm dependencies, `SKILL.md <= 4096 B`, `0` ký tự CJK, `0` rò rỉ nội bộ. | `npm test` (16/16 suite) & `pytest` xanh 100%. | `P0` |

## 5. Ma Trận Mã Lỗi (`E-reels-studio-v42-*`)

| Mã ID | HTTP / Exit | Điều kiện Kích hoạt | Thông báo Tiếng Việt & Hành động Khôi phục | Ưu tiên |
|---|---|---|---|---|
| `E-reels-studio-v42-001` | `409` / `2` | Gọi `assemble` hoặc chuyển bước khi chưa nộp `brief` hoặc kế hoạch bị gãy mạch câu (`lintEditPlanBeats` fail). | "Chưa hoàn tất brief hoặc kế hoạch beat còn câu cụt. Hãy chạy `edit-flow submit-brief` và sửa lại danh sách beat." | `P0` |
| `E-reels-studio-v42-002` | `400` / `2` | Tra cứu cẩm nang/vai trò không tồn tại hoặc ghi phạm vi `style-profile` sai chuẩn. | "Không tìm thấy mã cẩm nang hoặc phạm vi cấu hình không hợp lệ. Dùng `guide ls` hoặc `builder-kit ls` để xem danh sách." | `P0` |
| `E-reels-studio-v42-003` | `400` / `2` | Tệp nguồn media không tồn tại, đường dẫn đầu ra trùng tệp nguồn, symlink không hợp lệ hoặc vượt `@max-keep-windows`. | "Đầu vào media không hợp lệ hoặc có nguy cơ ghi đè tệp nguồn. Chọn đường dẫn `--out` mới khác tệp gốc." | `P0` |
| `E-reels-studio-v42-004` | `422` / `2` | Nền tảng đích không nằm trong 18 chuẩn `platform-limits`, `--target-mb <= 0`, hoặc cấu hình biến thể `ad-variants` sai định dạng. | "Tham số nền tảng hoặc trần dung lượng MB không hợp lệ. Chạy `reels platform-limits` để kiểm tra mã nền tảng hỗ trợ." | `P0` |

## 6. Câu Hỏi Mở (Open Questions — Đã Đóng)

- [x] **OQ-001** *(Owner: `@po`, Đã chốt: `2026-12-09`)*: Toàn bộ tính năng `edit-flow`, `style-profile` bền vững, `guide` 19 cẩm nang, `platform-limits` 18 nền tảng và `ad-variants` đều mở khóa miễn phí 100% dưới giấy phép MIT, không giới hạn số dự án hay watermark.

## 7. Checklist Tự Kiểm Tra

- [x] 100% yêu cầu đã gắn mã `FR-reels-studio-v42-*`, `BR-reels-studio-v42-*`, `NFR-reels-studio-v42-*`, `E-reels-studio-v42-*`.
- [x] Đã đóng toàn bộ câu hỏi mở `OQ-*` và tick đầy đủ checklist `SC-1..SC-6`.
