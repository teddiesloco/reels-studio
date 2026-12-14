# Procedural Canvas Video, Motion Skills & 3D Hub (Reels Studio Companion · MIT)

> **Cập nhật 2026-12-15:** Đã hợp nhất trọn bộ kỹ năng dựng video lập trình (Canvas/Motion/3D) về chung một mái nhà **`reels-studio/skills/`** ("1 Xưởng Video Duy Nhất") sau khi kiểm toán sạch bản quyền & bảo mật (0 key/secret, 0 telemetry, 0 CJK, 0 đường dẫn máy cục bộ, 100% MIT).

## 1. Procedural Single-File Canvas Video (`skills/canvas-video-animate/`)
- **Kiến trúc:** Vẽ từng khung hình bằng mã thuần trên 1 `<canvas>` trong 1 tệp `index.html` duy nhất (seeded RNG tất định), kèm nhạc tổng hợp/beat-map, chụp từng khung bằng Chromium headless rồi ghép MP4 bằng FFmpeg.
- **7 phong cách dựng sẵn:** Cut Paper, Crosshatch Ink, Riso Print, Sketchbook, Manim-style Math, Pixel Art, Isometric Line Art.
- **Quy trình 3 cổng duyệt nhanh:** `Story Check (bảng nhịp)` → `Look Check (2–4 khung mẫu)` → `Storyboard + Review đo thông số` (tránh render lại tốn thời gian).
- **Lưu ý đặt tên:** Giữ tên chuẩn `canvas-video-animate` để không trùng với kỹ năng chuyển động giao diện web (`animate`).

## 2. Bộ 5 Motion Video Skills Tích Hợp Sẵn (`skills/iart-*/`)
Mỗi skill giữ `SKILL.md <= 4.096 bytes` để tải nhẹ context và lưu trọn sổ tay kỹ thuật gốc tại `PLAYBOOK.md` + `references/` + `scripts/`:
1. `skills/iart-repo-launch-video/` — Đọc `README`/manifest/code thật của kho GitHub để dựng video ra mắt 15–30 giây + GIF README (không bịa số liệu).
2. `skills/iart-talking-head-b-roll/` — Phiên âm lời nói theo từng từ (`scripts/transcribe.mjs`) và phủ lớp motion graphic b-roll có nền trong suốt (`scripts/render.mjs`, kiểm định bằng `scripts/timing.test.mjs`).
3. `skills/iart-chart-animation/` — Biến CSV/JSON thành bar-chart race, đường tăng trưởng và bộ đếm số liệu chuyển động đúng nhịp đọc.
4. `skills/iart-animated-infographic/` — Chuyển dữ liệu thống kê thành infographic chuyển động ngắn gọn cho Reels/Shorts.
5. `skills/iart-javascript-animation/` — Dựng phim ngắn 100% tính toán pixel trên HTML Canvas không cần kho asset ngoài, kèm `asset-audit.mjs` & `layout-check.mjs`.

## 3. Cầu Nối 3D WebGL Mỏng (`skills/threejs-3d-director/`)
- Điều phối 6 bộ 3D MIT/Apache-2.0 (`img2threejs`, `open-3d-skills`, `inkworks`, `claude-shorts-skills`, `3dviz-pro-max`, `threeui`) cài ngoài tại `~/.agents/packs/` (không nhồi file nặng vào kho Git `reels-studio`) và nối thẳng vào `reels motion-render index.html --webgl --fps 30`.

## 4. Ghi chú bản quyền & ranh giới công cụ ngoài
- Toàn bộ tài nguyên trên đều tuân thủ **MIT License** (ghi đầy đủ trong tệp `NOTICE` của Reels Studio).
- Công cụ 3D Previs `CozyClay` (AGPL-3.0) **không được nhúng** vào mã nguồn Reels Studio; nếu cần dựng storyboard camera trước khi đưa sang AI video, chỉ chạy độc lập ngoài máy như Blender.
