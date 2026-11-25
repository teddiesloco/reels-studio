---
type: ascii-screen
feature: "agentcut-v2"
screen_id: "SCR-001"
status: approved
version: 2.0.0
owner: "@ags-ba"
updated: 2026-11-25
links:
  - "docs/agentcut-v2/srs/spec.md"
  - "docs/agentcut-v2/html-design/prototype.html"
---

# SCR-001 — AgentCut v2 Local Review Studio (Mobile 390px · Tablet 768px · Desktop 1280px)

## 1. Bố Cục Khung Dây (Responsive 390px / 768px / 1280px)

```text
+------------------------------------------------------------------------+
| [AgentCut v2 Studio · 127.0.0.1:7717]   [Gate: A OK | B OK | C READY] |
+------------------------------------+-----------------------------------+
|  VIDEO PLAYER (9:16 / 16:9)        |  TIMELINE COMMENTS & QC PANEL     |
|  +------------------------------+  |  [Verdict: READY | -14.1 LUFS]    |
|  |   Speaker 1 (Top 1080x960)   |  |  -------------------------------  |
|  |   === KARAOKE SUBTITLES ===  |  |  #1 00:04.2  Chinh tieu de hook   |
|  |   Speaker 2 (Bot 1080x960)   |  |  #2 00:12.5  Tang SFX whoosh      |
|  +------------------------------+  |  -------------------------------  |
|  [Play] 00:04.2 / 00:18.0  [Pin]   |  [Moc giay] [Noi dung comment]    |
|  [12-Frame QC Contact Sheet]       |  [Ghim nhan xet] [Danh dau xong]  |
+------------------------------------+-----------------------------------+
```

## 2. Bảng Thành Phần & Hợp Đồng `data-testid`

| # | Thành phần | Kiểu | Hành vi / `data-testid` & Liên kết API |
|---|---|---|---|
| 1 | Thanh trạng thái cổng duyệt | Header Bar | `studio-gate-bar` — Hiển thị `A`, `B0`, `B`, `C` (`stamped` / `stale` / `pending`) qua `GET /api/state` |
| 2 | Trình phát video chính | Video Player | `studio-video-player` — Phát MP4 cục bộ, lấy mốc giây hiện tại qua `GET /api/media/:file` |
| 3 | Biểu mẫu ghim nhận xét | Form | `studio-comment-form` — Nhập nội dung tại mốc giây đang xem, lưu qua `POST /api/comments` |
| 4 | Bảng kết quả kiểm định QC | Status Panel | `studio-qc-panel` — Hiển thị verdict `ready` / `look` / `not_ready`, LUFS và contact sheet từ `agentcut check --json` |

## 3. Ma Trận 4 Trạng Thái Màn Hình

| Trạng thái | Điều kiện Kích hoạt | Hiển thị Giao diện | Hành động Khôi phục |
|---|---|---|---|
| **Loading** | Đang nạp `/api/state` và tệp video dự án | Khung xương mờ tại `studio-video-player` và nhãn đang tải dữ liệu | Tự chuyển sang Populated khi nhận phản hồi |
| **Empty** | Dự án chưa có video xuất hoặc chưa có nhận xét nào | Thông báo chưa có video/nhận xét kèm lệnh mẫu `agentcut compose` / `split-podcast` | Chạy lệnh tạo video hoặc bấm ghim nhận xét đầu tiên |
| **Error** | Token phiên không khớp, sai `Origin` hoặc tệp video hỏng | Hộp cảnh báo đỏ hiển thị mã lỗi `E-agentcut-v2-*` và nguyên nhân ngắn gọn | Mở lại đường dẫn có token từ `agentcut studio` hoặc chạy `doctor` |
| **Populated** | Đã nạp đầy đủ video, cổng duyệt SHA-256 và danh sách nhận xét | Hiển thị trình phát, contact sheet 12 khung, chỉ số LUFS và danh sách pin theo mốc giây | Thêm nhận xét mới hoặc đánh dấu đã giải quyết |
