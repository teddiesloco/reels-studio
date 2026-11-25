# Báo Cáo Nghiên Cứu Chuyên Sâu: Hệ Sinh Thái Edit Video AI, Talking-Head, Viral Shorts/GTA & Remotion (2025–2026)

> **Mục tiêu:** Rà soát toàn diện các kho mã nguồn mở hàng đầu trên GitHub/Web và toàn bộ kho mã nguồn/skill dựng video cục bộ để chắt lọc kiến trúc thực chiến, đưa trực tiếp vào **`reels-studio v2.4.0`** (MIT, Node.js >= 20 ESM + FFmpeg, 0 dependency ngoài, 0 watermark, 0 paywall).

---

## 1. Bức Tranh Hệ Sinh Thái Mã Nguồn Mở Toàn Cầu (GitHub / Agent Skills 2025–2026)

Xu hướng chủ đạo giai đoạn 2025–2026 là **Agentic Local-First Video Production**: thay vì thuê SaaS đám mây tốn phí theo tháng, người dùng đóng vai **Đạo diễn**, còn Coding Agent (Claude Code, Codex, Antigravity, DSH) gọi trực tiếp CLI/MCP kết hợp **FFmpeg + Whisper + Remotion/HyperFrames** ngay trên máy.

| Nhóm bài toán | Dự án tiêu biểu (GitHub) | Kỹ thuật lõi đáng học hỏi | Đã tích hợp vào `reels-studio v2.4` |
|---|---|---|---|
| **Talking-Head Hyper-Edit** | `kevinbadi/open-edits` (`split-animated-talking-head`, `longform-animated-talking-head`, `fireship-style-edit`) | Bố cục dọc 55/45: nửa trên là slot đồ họa/B-roll động, nửa dưới là người nói khung bo gọn, phụ đề kinetic đặt đúng khe nối. | `reels talking-head --mode split-top-card` & `--mode punch` |
| **Talking-Head Director & QC** | `ArtCog/chatmonteur` · `JiamanJemma/video-post-production-kit` | Kết hợp cắt khoảng lặng (`silencedetect`), đồng bộ multi-track, phóng khung luân phiên (punch-in zoom) và cổng QC fail-closed. | `reels talking-head` + `cut-silence` + `check` + `deliver` |
| **Livestream / GTA Split-Screen** | `mehbul/chopify` (`--layout stacked`) · `divyaprakash0426/autoshorts` | Cắt góc facecam streamer đặt nửa trên, lặp mượt gameplay GTA/Minecraft/B-roll nửa dưới, phụ đề khe giữa giữ chân người xem. | `reels split-gta` (`50/50`, `55/45`, `--top-crop facecam-*`, lặp vô hạn `-stream_loop -1` + fallback procedural) |
| **Long-to-Shorts & Boundary Snap** | `AgriciDaniel/claude-shorts` · `FujiwaraChoki/supoclip` · `ghost1412/shortsflow` | Tìm khoảnh khắc bùng nổ năng lượng âm thanh + chấm điểm hook + **bám điểm im lặng (boundary snapping)** để không bao giờ cắt cụt giữa từ. | `reels highlight-peaks` + `reels atomize` (1 lệnh cắt nhiều Shorts không chồng lấn) |
| **Conversational NLE & MCP** | `0xsline/OpenChatCut` | Giao diện Timeline đa lớp cục bộ nối MCP + Agent Skills để chỉnh sửa bằng ngôn ngữ tự nhiên. | `reels studio` (12 xưởng thật + Timeline đa lớp + `⌘K` + 19 tool MCP) |
| **Programmatic Motion Hybrid** | `remotion-dev/skills` · `heygen-com/hyperframes` | Kết hợp video thật + đồ họa chuyển động bằng React (`Remotion`) hoặc HTML/GSAP (`HyperFrames`) để tạo thẻ số liệu, tiêu đề, phụ đề nhúng. | `reels remotion-bridge --format remotion\|hyperframes` + `render` + `motion-init` |

---

## 2. Tổng Hợp Kho Mã Nguồn & Skill Dựng Video Cục Bộ Đã Quét

Em đã quét toàn bộ kho cục bộ (gồm hơn 25 skill dựng video, 6 dự án studio nội bộ và các gói tài liệu marketing/viral) và rút ra **5 trục kỹ thuật có giá trị cao nhất**:

1. **Kỹ thuật Talking-Head & 4 Chuyển Cảnh Trụ Cột** *(từ `AGS-Auto-Editor`, `ags-video-editing`, `talking-head-recut`, `embedded-captions`)*:
   - Cắt khoảng lặng `> 300–350ms` (RMS adaptive floor), giữ đệm hơi thở `100–120ms`, **chuyển tiếp âm thanh `acrossfade=d=0.025:c1=qsin:c2=qsin`** (25ms không bị nổ lụp bụp), **luân phiên phóng khung `1.0x ↔ 1.12x`** giữa các câu để giấu vết jump-cut tự nhiên, J-cut âm thanh vào sớm `0.28s`.
   - Chỉnh màu SDR chuẩn `Rec.709` (`cinema`, `warm`, `teal-orange`, `crisp`), âm thanh giọng `-16 LUFS` / nhạc `-20 LUFS` sidechain ducking + `alimiter=limit=0.79` → tổng thể `-14 LUFS`, True Peak `<= -1.0 dBTP`.
   - Mô hình phụ đề **Rail + Embed** (35 phong cách định danh, đo độ sáng luma `<60 / 60–180 / >180` chọn tương phản) và 5 vùng thẻ đồ họa động (`fullscreen`, `lower-third`, `side-panel`, `stack 44/56`, `pip`).
2. **Kỹ thuật Cắt Shorts Đa Đoạn & Giữ Chân Livestream/GTA** *(từ `ags-clip-shorts`, `ags-reframe`, `mehbul/chopify`, `AgriciDaniel/claude-shorts`)*:
   - Tách 1 video dài thành nhiều Shorts 20–60s không chồng lấn, **bám biên từ/im lặng (`PRE_PAD=0.10s`, `POST_PAD=0.20s`)** để không cắt cụt tiếng.
   - Bắt đỉnh năng lượng âm thanh (RMS peak) kết hợp **cắt góc facecam streamer + lặp mượt gameplay GTA/B-roll nửa dưới** (`-stream_loop -1 -an`, `vstack=inputs=2`, rãnh phân tách `y=958`, phụ đề Hormozi khe giữa).
3. **Ngân Hàng 10 Công Thức Hook 3 Giây, Cổng 3C & Chấm Điểm 7 Trục** *(từ `video-script-factory`, `ags-reels-footage`, `video-teardown-social`, `content-factory-video-marketing`)*:
   - 10 mẫu Hook A/B tiếng Việt (`≤ 12` từ, đọc gọn trong 3 giây) + kiểm định **3C (`Casual + Concrete + Contrary`)** + thang mổ xẻ video viral **7 trục (0–5/trục)** ưu tiên sửa đúng 2 trục yếu nhất.
   - Khung kịch bản 5 nhịp (`0–3s Hook` → `3–8s Đồng cảm` → `8–25s Giải pháp` → `25–35s Bằng chứng` → `35–45s CTA`) + lịch 7 ngày **40% Giáo dục / 30% Xu hướng / 20% Sản phẩm / 10% Kết nối**.
4. **Thư Viện Template Theo Ngành Nghề & Hybrid Motion (`Remotion ↔ HyperFrames`)** *(từ `studio-video`, `remotion-to-hyperframes`, `motion-video`)*:
   - 6 bộ khung marketing theo ngành (`bds-review`, `fnb-menu`, `san-pham-ads`, `chuyen-gia-talk`, `livestream-gta`, `ai-hybrid-launch`) + 4 bảng màu chuẩn.
   - Cầu nối 2 chiều **Remotion React TSX ↔ HyperFrames HTML/GSAP** (đạt tương đồng `0.95–0.985` SSIM nhờ timeline dừng `window.__timelines["main"].seek(t)`, không phụ thuộc `Math.random`/`Date.now`).
5. **Giao Diện Workstation Đa Xưởng** *(từ hệ thiết kế `vibe-design-harness` + kiến trúc AppShell)*:
   - Local Studio **12 xưởng thật** có thanh bên thu gọn, `⌘K`, 6 màu nhấn, Sáng/Tối và chạy trực tiếp lệnh FFmpeg/Engine tại `127.0.0.1` có token.

---

## 3. Kiến Trúc Hợp Nhất Vào `reels-studio v2.4.0` (18 Mô-đun · 44 Lệnh CLI · 19 Tool MCP)

| Mô-đun mới (`v2.4.0`) | Lệnh CLI | Ứng dụng thực tế |
|---|---|---|
| `engine/modules/talking-head.mjs` | `reels talking-head` | Tự cắt khoảng lặng + luân phiên phóng khung `1.12x` + 3 bố cục (`punch`, `split-top-card`, `pip`) + 4 bộ màu SDR + `-14 LUFS`. |
| `engine/modules/livestream.mjs` | `reels highlight-peaks`, `reels split-gta`, `reels atomize` | Bắt đỉnh âm thanh & bám điểm lặng (không cần transcript), ghép màn hình chia đôi GTA/Gameplay 9:16 (có cắt góc facecam hoặc nền động tự sinh), và cắt 1 video dài thành nhiều Shorts trong 1 lệnh. |
| `engine/modules/hybrid-kit.mjs` | `reels hooks`, `reels marketing-kit`, `reels remotion-bridge` | Sinh 10 Hook 3 giây A/B + lịch 7 ngày 40/30/20/10, khởi tạo 6 mẫu marketing theo ngành, và xuất thẳng `timeline.json` sang mã nguồn **Remotion TSX** hoặc **HyperFrames HTML+GSAP**. |

---

## 4. Nguồn Tham Chiếu (Web & Cục Bộ)

- GitHub Open-Source (tra cứu Tavily & Web Search 25/11/2026): `kevinbadi/open-edits`, `0xsline/OpenChatCut`, `JiamanJemma/video-post-production-kit`, `AgriciDaniel/claude-shorts`, `ArtCog/chatmonteur`, `mehbul/chopify`, `divyaprakash0426/autoshorts`, `FujiwaraChoki/supoclip`, `ghost1412/shortsflow`, `remotion-dev/skills`, `heygen-com/hyperframes`.
- Kho cục bộ đã đối chiếu: `talking-head-recut`, `embedded-captions`, `video-script-factory`, `content-factory-video-marketing`, `AGS-Auto-Editor`, `studio-video` (9 narrative/profession templates), `018-video-media-ai-studios-pack`.
