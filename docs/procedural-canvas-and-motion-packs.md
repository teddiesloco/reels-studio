# Procedural Canvas Video & Motion Skill Packs (Reels Studio Companion · MIT)

> **Cập nhật 2026-12-15:** Tài liệu tổng hợp 2 nhánh mở rộng đã kiểm toán sạch bản quyền và bảo mật (0 key/secret, 0 telemetry, 0 CJK, 100% MIT) dùng kết hợp trực tiếp với dây chuyền FFmpeg + Node.js của **Reels Studio v4.2**.

## 1. Procedural Single-File Canvas Video (`skills/canvas-video-animate/`)
- **Kiến trúc:** Vẽ từng khung hình bằng mã thuần trên 1 `<canvas>` trong 1 tệp `index.html` duy nhất (seeded RNG tất định), kèm nhạc tổng hợp/beat-map, chụp từng khung bằng Chromium headless rồi ghép MP4 bằng FFmpeg.
- **7 phong cách dựng sẵn:** Cut Paper, Crosshatch Ink, Riso Print, Sketchbook, Manim-style Math, Pixel Art, Isometric Line Art.
- **Quy trình 3 cổng duyệt nhanh:** `Story Check (bảng nhịp)` → `Look Check (2–4 khung mẫu)` → `Storyboard + Review đo thông số` (tránh render lại tốn thời gian).
- **Lưu ý đặt tên:** Giữ tên chuẩn `canvas-video-animate` để không trùng với kỹ năng chuyển động giao diện web (`animate`).

## 2. Delta 5 Motion Packs Bổ Sung (Tra qua `skill-finder` / `skills-vault`)
Bên cạnh 19 kỹ năng `iart-*` đã có, 5 gói MIT sạch mới đã được đồng bộ bổ sung vào kho `skills-vault`:
1. `iart-repo-launch-video` — Tự đọc `README`/manifest/code thật của kho GitHub để dựng video ra mắt 15–30 giây + GIF README (không bịa số liệu).
2. `iart-talking-head-b-roll` — Phiên âm lời nói theo từng từ và vẽ lớp motion graphic b-roll có nền trong suốt (alpha) phủ lên video người nói trước ống kính.
3. `iart-chart-animation` — Biến CSV/JSON thành bar-chart race, đường tăng trưởng và bộ đếm số liệu chuyển động đúng nhịp đọc.
4. `iart-animated-infographic` — Chuyển dữ liệu thống kê thành infographic chuyển động ngắn gọn cho Reels/Shorts.
5. `iart-javascript-animation` — Dựng phim ngắn 100% tính toán pixel trên HTML Canvas không cần kho asset ngoài.

## 3. Ghi chú bản quyền & ranh giới công cụ ngoài
- Toàn bộ tài nguyên trên đều tuân thủ **MIT License** (ghi đầy đủ trong tệp `NOTICE` của Reels Studio).
- Công cụ 3D Previs `CozyClay` (AGPL-3.0) **không được nhúng** vào mã nguồn Reels Studio; nếu cần dựng storyboard camera trước khi đưa sang AI video, chỉ chạy độc lập ngoài máy như Blender.
