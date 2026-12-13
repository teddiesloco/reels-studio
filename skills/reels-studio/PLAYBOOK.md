# Reels Studio v4.1 — Playbook Phối Hợp Lệnh Chuẩn Xác Cho AI Agents (MIT)

Tài liệu tham chiếu thực thi từ đầu đến cuối dành cho **Google Antigravity (`agy`), Claude Code, Codex, Cursor, OpenCode và VS Code** trên kiến trúc **Reels Studio v4.1** (`Node.js >= 20 ESM`, `0 npm runtime deps`, `reels.db` SQLite WAL 5 bảng, `ProcessorContract v1`, `25 Executable MIT Templates`).

> **Quy tắc bất biến khi Agent gọi lệnh:**
> - Luôn chạy `doctor --pretty` ở bước đầu tiên; thiếu công cụ nào thì giải thích ngắn gọn bằng tiếng Việt, xin phép người dùng 1 câu rồi tự cài đặt trước khi render.
> - Không bao giờ ghi đè lên file nguồn/symlink (`E-reels-studio-005`), không truyền API key qua tham số dòng lệnh (`E-reels-studio-003`), không gắn watermark (`ZERO_WATERMARK=true`).
> - Mọi thành phẩm giao khách phải đạt âm thanh chuẩn `-14 LUFS`, trần đỉnh thực `TP <= -1.5 dBTP` sạch 0 rè (không dùng giọng `say` để giao bản cuối) và qua cổng kiểm định `reels check`.

---

## Công Thức 0: Khởi Động AI Co-Pilot, Gắn Kết 6 Host & Cửa Vào 1 Lệnh (`quick` + `prompts`)

Dùng khi thiết lập môi trường lần đầu hoặc khi người dùng mới chỉ đưa ra 1 câu ý tưởng ngắn.

```bash
# 1. Kiểm tra toàn diện toolchain (ffmpeg, ffprobe, python3, whisper, vieneu, phần cứng Metal/CPU/RAM)
reels doctor --pretty

# 2. Cài đặt an toàn SKILL.md + cấu hình MCP cho cả 6 AI Host (xem trước bằng --dry-run, bỏ --dry-run để ghi)
reels install-hosts --host all --dry-run
reels install-hosts --host all

# 3. Tra cứu kho mẫu Prompt CLI có sẵn và điền biến nhanh
reels prompts ls
reels prompts show flash-sale
reels prompts fill flash-sale --vars "product=Máy pha cà phê mini,discount=30%"

# 4. Cửa vào 1 dòng cho người mới: từ 1 câu ý tưởng ra thẳng dự án & video dọc hoàn chỉnh
reels quick "3 mẹo tối ưu chi phí vận hành quán cà phê nhỏ" --out-dir ./work/quick-01
```

---

## Công Thức 1: Tài Liệu (`.pdf`/`.docx`/`.epub`/URL) & Sản Phẩm → Giọng 48kHz → Đa Phong Cách (`restyle`) → Bàn Giao

Dùng khi người dùng gửi tài liệu, bài báo, hoặc link sản phẩm và muốn ra thẳng MP4 hoặc thử nhiều phong cách đồ họa từ kho **25 mẫu MIT** để so sánh cạnh nhau trên `gallery.html`.

```bash
# 1A. Đọc tài liệu (.pdf, .docx, .epub, .md, .txt, .json) bọc <source_data> chống prompt-injection, xuất thẳng MP4
reels doc-video --input ./docs-in/bao-cao-2026.pdf \
  --lang vi --max-scenes 6 \
  --out ./work/doc-sb.json \
  --out-video ./work/doc-direct.mp4

# 1B. Hoặc đọc trực tiếp từ URL bài báo / trang sản phẩm ra thẳng MP4
reels doc-video --url "https://example.com/phan-tich-thi-truong" --lang vi --out ./work/url-sb.json --out-video ./work/url-reel.mp4
reels product-video --url "https://shop.example.com/noi-chien" --name "Nồi chiên hơi nước" --price "2.490k" \
  --framework pas --variants 3 --out ./work/prod-plan.json --out-video ./work/prod-ads.mp4

# 2. Kiểm tra nhịp kịch bản tiếng Việt & tổng hợp giọng đọc 48kHz sạch 0 rè (VieNeu v3 Turbo offline hoặc Gemini TTS)
reels vi-script --text @./work/script.txt --target-sec 30
reels tts --text @./work/script.txt --provider vieneu --mode v3turbo --emotion storyteller --out ./work/vo-48k.wav
# (Tùy chọn đám mây Gemini 48kHz stereo, 0 lộ key: reels tts --text @./work/script.txt --provider gemini --voice Charon --key-source auto --out ./work/vo-gemini.wav)

# 3. Tìm kiếm trong kho 25 Executable MIT Templates & xuất đồng loạt nhiều phong cách + gallery.html
reels template ls
reels template search "phóng sự"
reels template restyle \
  --templates vox-collage,papercut-reel,rough-whiteboard,elevated-editorial \
  --data ./work/doc-sb.json \
  --title "3 Xu Hướng Chuyển Đổi Mới" \
  --duration 15 \
  --out-dir ./work/restyle-pack \
  --render

# 4. Đóng gói âm thanh chuẩn -14 LUFS, xuất lưới 12 khung hình và nghiệm thu chất lượng cuối
reels deliver ./work/restyle-pack/vox-collage.mp4 \
  --audio ./work/vo-48k.wav \
  --contact-sheet ./work/restyle-pack/sheet-12.jpg \
  --lufs -14 \
  --out ./work/final-doc-reel.mp4
reels check ./work/final-doc-reel.mp4 --size 1080x1920 --fps 30 --lufs -14
```

---

## Công Thức 2: Cắt Video Dài Tự Động (`autoclip-vn` + `reels.db`) → Phụ Đề Karaoke Việt → CapCut & Đa Tỷ Lệ

Dùng cho Podcast, Webinar, Zoom họp, Livestream dài. Luôn tận dụng phụ đề sẵn có qua `ProcessorContract v1` trước khi gọi Whisper.

```bash
# 1. Thăm dò thông số luồng hình/tiếng, độ ồn LUFS và điểm cắt cảnh
reels inspect ./raw/podcast-60m.mp4 --out-dir ./work/qc

# 2. Cắt tự động Top 3 Reels điểm hook tiếng Việt cao nhất, lưu vào reels.db WAL + xuất CapCut Desktop Draft
reels autoclip-vn ./raw/podcast-60m.mp4 \
  --out-dir ./work/autoclips \
  --top 3 --clip-sec 28 \
  --fit crop \
  --caption-style karaoke \
  --capcut

# 3. Tra cứu danh sách dự án & các lát cắt đã lưu bền vững trong reels.db
reels autoclip-vn projects --out-dir ./work/autoclips
reels autoclip-vn clips --out-dir ./work/autoclips

# 4. (Tùy chọn) Chia khung dọc 2 mặt đối thoại 16:9 -> 9:16 hoặc băm nhanh Livestream ghép nền GTA 50/50
reels split-podcast ./raw/podcast-60m.mp4 --start 120 --end 155 --layout split-2face --style hormozi --title "SAI LẦM ĐỐT NGÂN SÁCH" --out ./work/pod-2face.mp4
reels atomize ./raw/livestream.mp4 --out-dir ./work/live-shorts --top 3 --clip-sec 25 --layout gta --bottom ./raw/gta-loop.mp4

# 5. Kiểm định vùng an toàn phụ đề TikTok/Reels/Shorts & nhân bản ra 4 tỷ lệ + gói ZIP SHA-256
reels caption-guard ./work/autoclips/clip-01.mp4 --platform universal
reels export-multi ./work/autoclips/clip-01.mp4 \
  --out-dir ./work/multi-ratios \
  --ratios 9:16,16:9,1:1,4:5 \
  --fit pad-blur \
  --formats mp4,srt,capcut,zip
```

---

## Công Thức 3: Hậu Kỳ Footage Quay Thật, Làm Nét (`upscale`), 3D Pop-Out & Tonal Auto-SFX 80/20

Dùng khi xử lý video người thật quay bằng điện thoại/máy ảnh: khử mờ nhiễu, cắt ngập ngừng bảo toàn giọng, bám khuôn mặt, tách nền 3D và phối SFX khớp cung nhạc.

```bash
# 1. Làm nét hoặc khử nhiễu video gốc bị mờ / quay thiếu sáng (anime4k-fast | crisp-cas | cinema-denoise)
reels upscale ./raw/quay-dien-thoai.mp4 --mode crisp-cas --out ./work/upscaled.mp4

# 2A. Hậu kỳ trọn gói 1 lệnh: cắt im lặng, bám mặt YuNet ONNX, zoom 1.10x, LUT màu, phụ đề & Tonal SFX
reels footage-edit ./work/upscaled.mp4 \
  --out ./work/footage-pro.mp4 \
  --aspect 9:16 --face-track --punch-zoom 1.10 \
  --lut crisp --tonal-preset vlog --lufs -14 --caption-guard

# 2B. Hoặc cắt khoảng lặng thận trọng bảo toàn thuật ngữ khó (--cut-confidence 0.85) + chèn B-roll khớp câu thoại tiếng Việt
reels safe-cut ./work/upscaled.mp4 --subs ./raw/quay.srt --cut-confidence 0.85 --out ./work/safe.mp4
reels insert-broll ./work/safe.mp4 --subs ./raw/quay.srt --phrase "ba buoc tang chuyen doi" --broll ./raw/minh-hoa.mp4 --mode full --out ./work/with-broll.mp4

# 3. Hiệu ứng tách nền rembg cục bộ: Chữ khổng lồ sau lưng chủ thể & Sân khấu 65/35 Kallaway 3D Pop-Out
reels text-behind ./work/safe.mp4 --text "TỰ ĐỘNG HÓA" --color "#FACC15" --y-ratio 0.28 --model u2netp --out ./work/intro-behind.mp4
reels popout-split --top ./raw/ui-proof.mp4 --speaker ./work/safe.mp4 --seam-y 1220 --pop-rise 155 --model u2netp --out ./work/kallaway-popout.mp4

# 4. Dò cung nhạc (24 Major/Minor) & tự đánh hiệu ứng Tonal Auto-SFX (80% sóng âm + 20% hình ảnh) + bản gửi Zalo < 20 MB
reels detect-key ./work/kallaway-popout.mp4 --out ./work/key.json
reels tonal-auto ./work/kallaway-popout.mp4 --preset podcast --key auto --out ./work/master-tonal.mp4
reels mobile-copy ./work/master-tonal.mp4 --out ./work/zalo-preview.mp4 --max-mb 18 --max-width 720
reels check ./work/master-tonal.mp4 --size 1080x1920 --lufs -14
```

---

## Công Thức 4: AI Presenter Nhép Môi (`lip-sync`), Cảnh Quay AI Thế Hệ Mới (`video-ai`) & Két Khóa `vault`

Dùng khi sản xuất kênh không cần tự quay mặt mỗi ngày hoặc tạo B-roll điện ảnh từ ảnh tham chiếu.

```bash
# 1. Cất khóa API vào két mã hóa AES-256-GCM 0600 (hỗ trợ nhiều slot xoay vòng chống 429) & đặt trần ngân sách
printf '%s' "$FAL_KEY" | reels vault set FAL_KEY
printf '%s' "$GEMINI_API_KEY" | reels vault set GEMINI_API_KEY
reels budget set --monthly 40 --per-video 3
reels budget check --estimated 0.8

# 2. Tạo giọng đọc tiếng Việt 48kHz + nhép môi AI Presenter (local-card miễn phí nội bộ, hoặc fal / openai-compat với preset omnihuman)
reels tts --text "Ba chỉ số quyết định sức khỏe dòng tiền của cửa hàng nhỏ." --provider vieneu --emotion news --out ./work/presenter.wav
reels lip-sync \
  --image ./assets/founder-portrait.png \
  --audio ./work/presenter.wav \
  --provider fal \
  --preset omnihuman \
  --out ./work/presenter-lipsync.mp4

# 3. Tạo cảnh quay B-roll AI bám sát ảnh mẫu (--preset veo-3.1 | kling-o3 | vidu-q3 | seedance-2.0) hoặc chiều sâu 2.5D offline
reels video-ai create \
  --preset veo-3.1 \
  --ref-image ./assets/product-ref.png \
  --prompt "Cú máy dolly đẩy nhẹ qua bàn gỗ sồi nắng sớm, chiều sâu trường ảnh điện ảnh" \
  --duration 5 --aspect 9:16 \
  --out ./work/broll-veo.mp4
reels depth-25d ./assets/product-ref.png --motion push-parallax --duration 4 --aspect 9:16 --out ./work/broll-25d.mp4

# 4. Đóng gói AI Host hoàn chỉnh (tắt tạp âm AI gốc, lồng giọng Việt, nhạc DSP đúng cung & Tonal SFX) + quét rò rỉ khóa
reels ai-host --video ./work/broll-veo.mp4 --voiceover ./work/presenter.wav --hook "DÒNG TIỀN BỀN VỮNG" --tonal-preset podcast --out ./work/ai-host-final.mp4
reels secret-scan . --fail-on-hit
```

---

## Công Thức 5: Mũi Nhọn 3D — Bản Đồ `map-route`, Tiền Kỳ `director3d`, Thế Giới Giấy `papercraft` & Blender `glb-showcase`

Dùng cho Bất động sản, Du lịch, Series phim hoạt hình nhiều tập đồng nhất góc quay và trình diễn sản phẩm 3D.

```bash
# 1. Bản đồ tuyến đường 3D OpenFreeMap + MapLibre GL JS (0 API key, tự đo Haversine km & phút di chuyển, Metal ANGLE 30fps)
reels map-route \
  --stops "Nhà Thờ Đức Bà,10.7798,106.6990;Cầu Ba Son,10.7805,106.7079;Khu Đô Thị Thủ Thiêm,10.7725,106.7218" \
  --title "KẾT NỐI LÕI TRUNG TÂM 6 PHÚT" \
  --theme dark-gold --pitch 52 --speed-kmh 35 --duration 15 \
  --out-dir ./work/map3d --render --out ./work/map3d/route.mp4

# 2. Director 3D Previs: khởi tạo series -> kiểm nhịp thoại EN/VI -> biên dịch 28 cú máy (giữ locked:true) -> kiểm trục 180 độ (<0.1s) -> xuất Beauty/Depth/Normal
reels director3d init --dir ./work/series-ep01 --title "Chuyện Xưởng Phim" --ratio 9:16 --media cg3d --episodes 3 --duration 15
reels director3d timing --file ./work/series-ep01/shots/ep01_storyboard.json
reels director3d compile --storyboard ./work/series-ep01/shots/ep01_storyboard.json --out ./work/series-ep01/previs/scene.json
reels director3d audit --scene ./work/series-ep01/previs/scene.json
reels director3d render --scene ./work/series-ep01/previs/scene.json --backend threejs --gl-backend auto --pass beauty --out ./work/series-ep01/out/previs.mp4
reels director3d render --scene ./work/series-ep01/previs/scene.json --pass depth --depth-stills --stills ./work/series-ep01/previs/depth-stills

# 3. Thế giới Giấy Pop-Up 3D/2D (Three.js r187 offline + tiếng giấy foley + dương cầm felt-piano -14 LUFS + đo chất liệu giấy)
reels papercraft init --dir ./work/paper-01 --mode 3d --preset reel-9x16 --mood golden --title "Hải Đăng Bình Minh" --duration 8
reels papercraft render --dir ./work/paper-01 --size reel --gl-backend auto --lufs -14 --out ./work/paper-01/reel.mp4
reels papercraft measure --file ./work/paper-01/reel.mp4 --profile storybook

# 4. Nạp mô hình .glb xuất từ Blender 5.3.0 vào sân khấu xoay Three.js 30fps
reels template render glb-showcase --title "Tai Nghe Studio 3D" --out-dir ./work/glb-stage --render --out ./work/glb-stage/showcase.mp4
```

---

## Công Thức 6: Zero-Token Editor, Duyệt Pin-on-Frame `(x, y, t)`, Chạy Lô 8GB RAM & Đẩy Tải Lên VPS

Dùng khi tinh chỉnh giao diện không tốn token LLM, xử lý vòng lặp phản hồi của đạo diễn hoặc chạy số lượng lớn trên laptop 8GB RAM.

```bash
# 1. Đổi bảng màu, tiêu đề và tọa độ chữ tức thì với 0 LLM token
reels theme-swap --project ./work --theme cobalt-pro --title "3 BƯỚC TĂNG ĐƠN" --text-x 50 --text-y 18 --apply-video ./work/safe.mp4 --out ./work/themed.mp4

# 2. Mở Workbench cục bộ 127.0.0.1:7717 (3 chế độ Task-First + Pin-on-Frame (x_pct, y_pct, time_sec)) & đọc ghim cần sửa
reels studio --project ./work --port 7717
reels studio --project ./work --comments-ls

# 3. Chạy lô an toàn cho máy 8GB RAM với checkpoint SHA-256 tự động chạy tiếp khi bị ngắt giữa chừng
reels batch-resume --manifest ./work/batch.json --state ./work/state.json --concurrency 2 --resume

# 4. Đẩy tác vụ cắt/render video dài nặng lên máy chủ Linux VPS qua SSH rồi kéo thành phẩm về máy
reels remote --host render-server \
  --upload ./raw/hoi-thao-2h.mp4 \
  --remote-workdir reels-jobs/ht01 \
  --cmd "autoclip-vn hoi-thao-2h.mp4 --out-dir clips --top 5 --caption-style karaoke" \
  --pull clips --pull-dir ./work/from-vps

# 5. Đóng dấu nghiệm thu SHA-256 (bắt buộc người dựng != người duyệt) trước khi phát hành chính thức
reels review stamp --project ./work --gate B --author editor-agent --reviewer lead-director --files ./work/final-doc-reel.mp4
```

---

## Công Thức 7: Gemini Model — Skill `nano-banana-parallax` 4K 2.5D Scroll Storytelling (`Apache-2.0`)

Dùng cho mô hình **Gemini (`gemini-nano-banana-3`)** trên Google Antigravity (`agy`) / Gemini CLI để dựng trang kể chuyện cuộn 2.5D đa lớp 4K (`z-scene` + `z-mid` + `z-near` trong suốt RGBA + kiểm định tương phản WCAG bằng Playwright).

```bash
# 1. Cài theo workspace vào thư mục .agents/skills của dự án đích (xóa dự án là dọn sạch)
reels skills install --skill nano-banana-parallax --workspace ./my-parallax-site

# 2. Cài phụ thuộc cô lập ngay trong thư mục scripts của skill (giữ root reels-studio 0-dep)
cd ./my-parallax-site/.agents/skills/nano-banana-parallax/scripts && npm ci && npx playwright install chromium

# 3. Gọi skill trong khung chat Gemini / Antigravity: gõ /nano + Tab, chọn nano-banana-parallax rồi mô tả 5-6 cảnh
# Lưu ý thực chiến:
# - Chạy thật 5-6 cảnh 4K mất khoảng 15 phút (gọi tuần tự, tối đa 2 luồng để tránh 429/timeout).
# - Ảnh gốc ~1344x756 được layer_pipeline.mjs phóng lên 4K (3840x2160 Lanczos3) và xuất WebP RGBA.
# - Nếu Nano Banana 3 báo hết quota (HTTP 429): xoay slot khóa bằng `reels vault` hoặc lật ngược lớp ảnh sẵn có (`clean-rgba --flip-x`) cho cảnh cuối khi hướng sáng khớp.
# - Sau khi `qa_capture.mjs` qua hết độ tương phản 1440x900 / 1366x768 / 390x844 & reducedMotion, có thể quay sang video Reels/MP4 bằng `reels motion-render` + `reels check`.

# 4. Các skill video/3D khác cho Gemini đã nạp sẵn trong `.agents/skills/` (gọi trực tiếp bằng /<tên> + Tab hoặc cài vào dự án riêng):
reels skills install --skill gemini-omni-flash-api --workspace ./my-video-proj   # Tạo/sửa/kéo dài video 30s & R2V (gemini-omni-1.2-flash)
reels skills install --skill genie-4-live-world --workspace ./my-world-proj      # Thế giới 3D/video tương tác 24fps + 48kHz (models/genie-4)
reels skills install --skill remotion --workspace ./my-remotion-proj             # Video walkthrough lập trình Remotion React (Google Labs Stitch)
reels skills install --skill papercraft --workspace ./my-paper-proj              # Video cắt giấy Pop-Up 3D/2D Three.js r187 offline 9:16 (MIT)
```
