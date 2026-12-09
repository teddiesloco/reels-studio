# Màn Hình Điều Phối Reels Studio v4.2 (`SCR-v42-01`)

## Phần 1: Wireframe ASCII, 4 Trạng Thái & 3 Mốc Responsive

- **Trạng thái `Loading`:** Hiện khung skeleton cho thanh giai đoạn Edit-Flow, lưới Filmstrip và bảng 18 nền tảng; vô hiệu hóa nút thực thi FFmpeg khi đang tải phiên dự án.
- **Trạng thái `Empty`:** Hiển thị hướng dẫn 3 bước khởi tạo `start-brief`, gợi ý chọn 1 trong 6 bộ `builder-kit` và nút tải tệp media nguồn đầu tiên.
- **Trạng thái `Error`:** Hiển thị thẻ cảnh báo rõ mã lỗi (`E-reels-studio-v42-001..004`), câu hướng dẫn tiếng Việt và nút khôi phục/thử lại ngay tại bước bị chặn.
- **Trạng thái `Populated`:** Hiển thị đầy đủ tiến độ 6 chặng Edit-Flow, ảnh lưới Filmstrip + sóng RMS Audio-Levels, cấu hình Style Profile và bộ nút xuất bản đúng trần MB / 5 biến thể quảng cáo.
- **Responsive Breakpoints:**
  - `Desktop >=1280px`: Bố cục 2 cột (Cột trái 360px khóa cổng Edit-Flow & Style Profile; Cột phải Filmstrip, Audio-Levels & Delivery Tools).
  - `Tablet 768-1279px`: Xếp dọc 2 khối ưu tiên thanh trạng thái Edit-Flow ở trên, lưới 2 cột cho các thẻ công cụ bên dưới.
  - `Mobile <768px`: 1 cột dọc, nút hành động chiều cao tối thiểu `44px`, thanh trạng thái cuộn ngang gọn gàng.

```text
+------------------------------------------------------------------------------+
| REELS STUDIO v4.2  |  [1] Khoi tao Brief   [2] Nop Ke Hoach   [3] Lap Ghep   |
+------------------------------------------------------------------------------+
| CHON TRANG THAI: Loading | Empty | Error | Populated                         |
+-------------------------------+----------------------------------------------+
| EDIT-FLOW & STYLE PROFILE     | VISUAL PERCEPTION & DELIVERY TOOLS           |
|  - Trang thai: plan -> rough  |  [4] Dung Filmstrip & Audio-Levels           |
|  - Style Profile: global+proj |  [........................................]  |
|  - 19 Craft Guides + 6 Kits   |  [5] Nen Dung Tran MB (18 Nen Tang)          |
|  - Checkpoint / Undo / Redo   |  [6] Sinh 5 Bien The Quang Cao (Safe-Zone)   |
+-------------------------------+----------------------------------------------+
```

## Phần 2: Bảng Đặc Tả Thành Phần & Xử Lý Sự Kiện (4 Cột)

| # | Thành phần | Kiểu | Quy tắc Hiển thị, Ràng buộc & Xử lý Sự kiện |
|---|---|---|---|
| 1 | Nút khởi tạo Brief (`data-testid="reels-v42-brief-btn"`) | Primary Button | Kích hoạt `edit-flow start-brief` và mở biểu mẫu chọn chế độ `edit` hoặc `ad`; tuân thủ `BR-reels-studio-v42-001` và `BR-reels-studio-v42-002`, sai tham số báo `E-reels-studio-v42-002`. |
| 2 | Nút nộp kế hoạch Beat (`data-testid="reels-v42-plan-btn"`) | Action Button | Gọi `edit-flow submit-plan` kiểm mạch câu `lintEditPlanBeats()` theo `BR-reels-studio-v42-001`; nếu còn câu cụt hoặc thiếu brief thì khóa cổng và hiện `E-reels-studio-v42-001`. |
| 3 | Nút lắp ghép đa đoạn (`data-testid="reels-v42-assemble-btn"`) | Action Button | Chỉ bật ở trạng thái `Populated` sau khi kế hoạch hợp lệ; chạy FFmpeg thật (`edit-flow assemble` / `keep-windows` / `speed-ramp`) theo `BR-reels-studio-v42-003`, lỗi ghi đè nguồn trả `E-reels-studio-v42-003`. |
| 4 | Nút dựng Filmstrip & Audio-Levels (`data-testid="reels-v42-filmstrip-btn"`) | Secondary Button | Trích lưới khung hình có mốc thời gian (`filmstrip`) và biên độ RMS/khoảng lặng (`audio-levels`) với `shell: false` theo `BR-reels-studio-v42-003`; tệp nguồn thiếu báo `E-reels-studio-v42-003`. |
| 5 | Nút nén đúng trần MB (`data-testid="reels-v42-compress-btn"`) | Action Button | Đọc bảng 18 nền tảng (`platform-limits`) và nén 2-pass (`compress-target`) bảo đảm kích thước thực `<= target_mb` theo `BR-reels-studio-v42-004`; sai mã nền tảng báo `E-reels-studio-v42-004`. |
| 6 | Nút sinh 5 biến thể quảng cáo (`data-testid="reels-v42-variants-btn"`) | Secondary Button | Gọi `ad-variants` sinh 5 bố cục khác hẳn nhau kèm kiểm vùng an toàn 14% đỉnh / 25% đáy theo `BR-reels-studio-v42-004`; cấu hình lỗi trả `E-reels-studio-v42-004`. |
