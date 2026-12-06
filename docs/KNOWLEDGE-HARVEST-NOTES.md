# Ghi Chú Khai Thác Tri Thức & Đồ Nghề Cộng Đồng Dựng Phim

> Cập nhật: 2026-12-06 | Áp dụng cho `reels-studio v3.0.0+`

## 1. Nguồn tri thức đã hấp thụ vào v3.0.0 (Clean-Room)
- **Tài Nguyên Dựng Phim 2.0 (Facebook Group):**
  - Ý tưởng **Tự dò cung nhạc (Key Detection) + Phân loại Tonal SFX theo 12 cung nhạc** (giúp riser/whoosh/hit/swell không bao giờ lệch tông nền nhạc).
  - Kỹ thuật **"Skill Tonal" 80% Waveform + 20% Visual**: tự động tìm điểm cắt lơ lửng giữa các đoạn thoại/nhạc (80% trọng số từ đường cong năng lượng waveform) kết hợp điểm chuyển cảnh hình ảnh (20% trọng số từ FFmpeg scene-cut) để tự động đặt Tonal SFX chuyển cảnh cho 5 thể loại: **Đám cưới (`wedding`), Podcast (`podcast`), Vlog (`vlog`), Điện ảnh (`cinematic`), Bán hàng (`sales`)**.
  - Hiện thực sạch 100% DSP thuần Node.js + FFmpeg tại `engine/modules/tonal-sfx.mjs` (`detect-key`, `tonal-synth`, `tonal-auto`).
- **4 nguồn phân tích cấu trúc REAmini (Clean-Room):**
  - Toàn bộ 18 mẫu ngành & định dạng (`hybrid-kit.mjs`), 50 phong cách Art & Explainer (`fx-studio.mjs`), 132 thẻ FX sạch (`fx-*`), Zero-Token Live Param Studio (`theme-swap`), Đa tỷ lệ 5 khung + Voice-Anchored B-Roll + Conservative Safe-Cut (`multiformat.mjs`), 7 pipeline chuyên biệt (`pipelines.mjs`), Vault AES-256-GCM + BudgetGuard + Secret-Guard (`vault.mjs`), và Agent Bridge cho Antigravity/Codex/Claude (`agent-bridge.mjs`).

## 2. Quy hoạch học tiếp từ Group chuyên môn trên VPS (chỉ chạy khi đại ca ra lệnh riêng)
- Dùng tài khoản cộng đồng trên VPS theo nhịp người thật (xem skill `facebook-human-group-joiner`) để theo dõi các group dựng phim, âm thanh, motion graphics, bố cục và kỹ thuật waveform.
- Mọi ý tưởng/kỹ thuật mới thu được đều phải đưa qua quy trình Clean-Room của `reels-studio`:
  1. Không sao chép asset có bản quyền hay phần mềm đóng.
  2. Tự hiện thực bằng DSP/FFmpeg/SVG/HTML thuần Node.js (`@zero-paywall = true`, `@zero-watermark = true`).
  3. Kiểm chứng bằng `npm test`, `npm run test:mutants`, `reels secret-scan . --fail-on-hit`, và `rea_sweep.py` (`G60 PASS`).
