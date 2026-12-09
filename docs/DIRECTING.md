# Sổ Tay Đạo Diễn AI-Native — Reels Studio v4.1 (MIT)

> **Nguyên tắc vàng của Reels Studio v4.1:** Bạn **đóng vai Đạo diễn** (chốt thông điệp, chọn nhịp cảm xúc, chấm ghim sửa trực tiếp lên khung hình trên Workbench `127.0.0.1:7717`) — còn **Google Antigravity, Claude Code, Codex, Cursor, OpenCode hay VS Code đóng vai Ê-kíp sản xuất trọn gói**: tự kiểm tra máy (`doctor`), tận dụng phụ đề có sẵn qua `reels.db`, cắt video dài (`autoclip-vn`), đọc tài liệu PDF/DOCX/URL ra thẳng MP4 (`doc-video`), xuất thử nhiều giao diện từ kho **25 mẫu MIT** (`template restyle` + `gallery.html`), dàn dựng tiền kỳ 3D kiểm trục 180 độ (`director3d`), mở mô hình giấy nổi (`papercraft`), ghép nhép môi (`lip-sync`), làm nét (`upscale`) và khóa chuẩn âm thanh 48kHz `-14 LUFS` sạch 0 rè.

---

## 1. Cách Giao Việc Chuẩn Đạo Diễn (Nhắn Tự Nhiên, Agent Tự Điều Phối)

Thay vì tự gõ từng tham số FFmpeg, bạn chỉ cần đưa ra **Bản giao việc 4 dòng** (hoặc chọn sẵn trong [Thư viện 42 mẫu Prompt thực chiến](THU-VIEN-PROMPT-THUC-CHIEN.md)):

```text
1. Nguyên liệu đầu vào: [1 câu ý tưởng / file video dài / file .pdf .docx .epub / link web hoặc sản phẩm / ảnh chân dung]
2. Phong cách & Tỷ lệ: [Kho 25 mẫu MIT / restyle nhiều mẫu / autoclip-vn / map-route 3D / papercraft / director3d] · [9:16 | 16:9 | 1:1 | 4:5]
3. Giọng đọc & Nhịp cảm xúc: [VieNeu v3 Turbo 48kHz offline hoặc Gemini TTS 48kHz · 1 trong 7 cảm xúc · Tonal Auto-SFX 80/20]
4. Thành phẩm bàn giao: [MP4 -14 LUFS 0 rè + gallery.html so sánh + nháp CapCut Desktop + bản gọn <20 MB gửi Zalo]
```

### Bảng Điều Phối Nhanh 12 Nhiệm Vụ Đạo Diễn Phổ Biến Nhất (v4.1)

| Nhiệm vụ đạo diễn | Chỉ cần nhắn cho AI Agent | Chuỗi lệnh v4.1 Agent tự chạy ngầm |
| :--- | :--- | :--- |
| **1. Từ 1 câu ý tưởng ra thẳng video hoàn chỉnh** | *"Dùng `reels quick` dựng ngay video 20 giây cho ý tưởng '3 cách giữ khách quay lại quán cà phê ngày mưa', lấy khung từ kho prompt."* | `reels prompts ls` → `reels quick "<ý tưởng>" --out-dir ./work/q01` |
| **2. Cắt Podcast / Họp dài → Reels Karaoke + CapCut** | *"Cắt `podcast.mp4` thành Top 4 Reels 30 giây điểm hook cao nhất, tận dụng SRT sẵn có, phụ đề karaoke Việt và xuất nháp CapCut."* | `reels autoclip-vn podcast.mp4 --out-dir ./work/clips --top 4 --clip-sec 30 --caption-style karaoke --capcut` |
| **3. Đọc PDF / Word / EPUB / Link Web ra thẳng MP4** | *"Tóm tắt file `bao-cao.pdf` (hoặc link bài báo) thành video giải thích 6 cảnh tiếng Việt, xuất thẳng ra `tom-tat.mp4`."* | `reels doc-video --input bao-cao.pdf --max-scenes 6 --lang vi --out ./work/sb.json --out-video ./work/tom-tat.mp4` |
| **4. Link Sản phẩm → 3 Video Quảng cáo A/B/C** | *"Đọc link sản phẩm này, viết 3 phương án PAS A/B/C và xuất thẳng video bán hàng 9:16 ra `ads.mp4`."* | `reels product-video --url "https://..." --framework pas --variants 3 --out ./work/sp.json --out-video ./work/ads.mp4` |
| **5. Xuất 1 nội dung ra nhiều phong cách (`restyle`)** | *"Tìm mẫu hợp chủ đề tài chính rồi xuất kịch bản này ra 4 phong cách khác nhau kèm `gallery.html` để anh chọn."* | `reels template search "tài chính"` → `reels template restyle --templates vox-collage,papercut-reel,rough-whiteboard,option-compare --out-dir ./work/compare --render` |
| **6. Hậu kỳ Talking-Head + 3D Pop-Out + Làm nét** | *"Làm nét `quay-tho.mp4`, cắt khoảng lặng, bám mặt giữa khung, hoặc ghép sân khấu 65/35 nhô đầu 3D kiểu Kallaway."* | `reels upscale --mode crisp-cas` → `reels footage-edit --face-track --lut crisp` *(hoặc `reels popout-split`)* |
| **7. AI Presenter Nhép môi (`lip-sync`) từ 1 tấm ảnh** | *"Tạo giọng đọc 48kHz từ `script.txt` rồi cho ảnh `mc.png` nhép môi khớp tiếng Việt bằng preset `omnihuman`."* | `reels tts --text @script.txt --out ./work/vo.wav` → `reels lip-sync --image mc.png --audio ./work/vo.wav --preset omnihuman --out ./work/mc.mp4` |
| **8. Dựng Bản đồ Tuyến đường 3D (`map-route` 0 key)** | *"Vẽ đường bay 3D từ Quận 1 qua Cầu Ba Son tới Thủ Thiêm giao diện đêm viền vàng, tự tính km & số phút chạy xe."* | `reels map-route --stops "Q1,10.7769,106.7009;Ba Son,10.7805,106.7079;Thủ Thiêm,10.7725,106.7218" --theme dark-gold --out-dir ./work/map --render --out ./work/map.mp4` |
| **9. Tiền kỳ Series 3D & Kiểm trục 180 độ (`director3d`)** | *"Dựng previs 3D cho cảnh đối thoại 2 nhân vật, kiểm lỗi lật trục 180 độ dưới 0.1 giây và xuất pass Depth cho Veo 3.1."* | `director3d init` → `timing` → `compile` → `audit` → `render --pass depth` → `video-ai --preset veo-3.1 --ref-image ...` |
| **10. Thế giới Giấy Pop-Up 3D (`papercraft`) & Blender GLB** | *"Dựng cảnh giấy nổi 3D ngọn hải đăng nắng chiều có tiếng giấy sột soạt, hoặc xoay file sản phẩm `.glb` 30fps."* | `reels papercraft init --preset reel-9x16 --mood golden` → `papercraft render` *(hoặc `reels template render glb-showcase`)* |
| **11. Duyệt Pin-on-Frame `(x, y, t)` trên Studio Web** | *"Mở Workbench `7717` cho `./work` để anh chấm ghim trực tiếp lên chỗ cần sửa trên khung hình rồi em tự sửa lại."* | `reels studio --project ./work --port 7717` → nhận tọa độ `(x_pct, y_pct, time_sec)` qua `/api/agent-dispatch` |
| **12. Chạy lô an toàn 8GB RAM & Đẩy việc nặng lên VPS** | *"Chạy lô 10 video giới hạn 2 luồng có lưu điểm dừng `reels.db`, hoặc đẩy video hội thảo 2 tiếng lên máy chủ Linux từ xa."* | `reels batch-resume --concurrency 2 --resume` · `reels remote --host render-server --upload ... --pull ...` |

---

## 2. Sơ Đồ Quy Trình Xưởng Phim Điện Ảnh v4.1 (Từ Nguyên Liệu Thô Đến Đa Nền Tảng)

```mermaid
flowchart LR
  S0["0. Khởi Động & Nền Tảng\ndoctor tự kiểm & cài thiếu\nreels.db SQLite WAL 5 bảng\nhardware-profile & orphan-reaper"] --> S1["1. Đầu Vào & Kịch Bản\nquick 1 dòng · prompts kho mẫu\ndoc-video PDF/DOCX/EPUB/URL\nproduct-video URL · vi-script"]
  S1 --> S2["2. Dàn Dựng Hình Ảnh & 3D\n25 Templates MIT + restyle gallery\nautoclip-vn · footage-edit · upscale\nmap-route · director3d · papercraft\nvideo-ai presets · lip-sync"]
  S2 --> S3["3. Giọng Đọc & Âm Thanh 0 Rè\nGemini TTS / VieNeu v3 Turbo 48kHz\nTonal Auto-SFX 80/20 khớp cung nhạc\nPure Linear -14 LUFS · TP <= -1.5 dBTP"]
  S3 --> S4["4. Duyệt Pin-on-Frame (7717)\n3 Chế độ Task-First · Safe-Zone HUD\nChấm ghim tọa độ (x, y, t) 1-chạm\nZero-Token Theme Swap (0 tốn token)"]
  S4 --> S5["5. Kiểm Định & Phát Hành\ncheck · caption-guard · review stamp\nCapCut Desktop Draft · mobile-copy\nexport-multi 4 tỷ lệ + ZIP SHA-256"]
```

---

## 3. Sáu Nguyên Tắc Đạo Diễn Bắt Buộc Để Video Sắc Nét & Giữ Chân Cao

1. **Quy tắc 3 giây đầu (Hook thị giác ≤ 8 chữ):** Dòng tiêu đề mở màn phải đọc xong trong chưa đầy 1,5 giây ngay cả khi người xem đang tắt tiếng điện thoại. Luôn kiểm tra kịch bản bằng `reels vi-script --text @script.txt --target-sec 30` để loại bỏ câu rườm rà và các từ cam kết tuyệt đối dễ bị nền tảng bóp hiển thị.
2. **Không bao giờ chép lời lại khi đã có phụ đề (`ProcessorContract v1`):** Hệ thống `autoclip-vn` kết nối `reels.db` tự động ưu tiên tái dùng phụ đề theo thứ tự: cache trong `reels.db` → file `--subs` chỉ định → file `.vi.srt` / `.srt` đặt cạnh video gốc, chỉ gọi Whisper offline khi thực sự chưa có chữ.
3. **Thử nhiều phong cách thị giác trước khi chốt (`template restyle`):** Với các chủ đề quan trọng, đừng đoán mò giao diện. Dùng `reels template search` chọn 3–4 mẫu trong kho **25 Executable MIT Templates** rồi chạy `reels template restyle` để mở `gallery.html` đặt các video chạy song song cạnh nhau và chọn ra phong cách giữ mắt tốt nhất.
4. **Khóa trục điện ảnh 180 độ & Luật nhân vật 3D (`director3d audit`):** Khi làm phim ngắn hoặc hoạt hình nhiều tập, bắt buộc chạy `reels director3d audit` (`< 0.1 giây`) để diệt lỗi nhảy trục đối thoại `[180° AXIS SWAP]`, lỗi cắt ngang đầu nhân vật và giữ nguyên các cảnh đã khóa (`locked: true`). Không dựng nhân vật bằng khối hình học sơ sài hay dán miệng tĩnh; kết hợp pass `depth`/`normal` với `video-ai` (`veo-3.1`, `kling-o3`, `vidu-q3`, `seedance-2.0`) hoặc `lip-sync` (`omnihuman` / `local-card`).
5. **Tôn trọng tuyệt đối vùng an toàn 9:16 (`safe-zones` & `caption-guard`):** Không để phụ đề hay biểu đồ lọt vào vùng nút bấm bên phải (`160px`), vùng mô tả đáy (`380px–420px`) và thanh trạng thái đỉnh (`150px–220px`). Với video chia đôi 2 mặt (`split-podcast`), phụ đề phải neo đúng đường ranh giới giữa khung (`y = 960`).
6. **Âm thanh 48kHz sạch 0 rè trên loa ngoài điện thoại:** Chỉ dùng giọng đọc chuẩn 48kHz (`tts --provider gemini` hoặc `tts --provider vieneu --mode v3turbo`, không dùng giọng `say` thô để giao khách). Hiệu ứng chuyển cảnh dùng `tonal-auto` tự bắt đúng cung nhạc nền theo tỷ trọng **80% năng lượng sóng âm + 20% biến thiên hình ảnh**, khóa âm lượng tích hợp `-14 LUFS` và trần đỉnh thực `TP <= -1.5 dBTP`.

---

## 4. Vòng Lặp Duyệt Nhanh Bằng Ghim Tọa Độ Trên Workbench (`127.0.0.1:7717`)

Giao diện Workbench v4.1 chạy hoàn toàn cục bộ trên `127.0.0.1` kèm mã token phiên làm việc (có thể mở bằng 1 cú nhấp đúp vào `CHAY-REELS-STUDIO.command` trên Mac hoặc `CHAY-REELS-STUDIO.bat` trên Windows):

1. **Thanh 3 chế độ Task-First & Thanh tiến độ `reels.db`:** Chuyển tức thì giữa *Cắt Clip Ngắn + CapCut Draft*, *Thuyết Minh Tiếng Việt 48kHz* và *Xưởng Motion & 3D*, theo dõi tiến độ thực từ SQLite WAL và hủy tác vụ an toàn không để sót tiến trình ngầm.
2. **Đổi giao diện 0 tốn Token (`Zero-Token Theme Swap`):** Đổi bảng màu, cỡ chữ, nội dung tiêu đề và kéo vị trí chữ `(text-x, text-y)` cập nhật ngay lập tức mà không tốn 1 lượt gọi LLM nào.
3. **Chấm ghim trực tiếp lên khung hình (`Pin-on-Frame`):**
   - Nhấn `Space` dừng tại khung hình cần góp ý → nhấn phím **`P`** bật chế độ ghim → nhấp chuột thẳng vào điểm cần sửa trên video.
   - Tọa độ chính xác `(x_pct, y_pct, time_sec)` được lưu vào `review/comments.json`.
   - Bấm **"Sửa ghim này"** để bắn yêu cầu qua `/api/agent-dispatch` cho Agent tự sửa đúng vị trí đó, xuất bản mới và đóng dấu nghiệm thu `reels review stamp` SHA-256.

---

## 5. Ma Trận Chế Độ 0 API Key (Miễn Phí 100%) vs Đa Model BYOK & Két Khóa Vault

| Hạng mục sản xuất | Chế độ Offline / Miễn phí 0 API Key | Chế độ BYOK / Cloud Đa Model (Tùy chọn) |
| :--- | :--- | :--- |
| **Cắt clip, Hậu kỳ & Làm nét** | `autoclip-vn`, `footage-edit`, `safe-cut`, `upscale` (`anime4k-fast`, `crisp-cas`, `cinema-denoise`), `popout-split`, `text-behind`, `depth-25d`, `face-track` | Kết hợp đẩy tải máy chủ Linux qua `reels remote --host render-server` |
| **Đồ họa 2D/3D & Bản đồ** | **25 Templates MIT** + `template restyle`, `map-route` (OpenFreeMap 3D), `director3d`, `papercraft`, `glb-showcase`, `manim-render` | Xuất pass `depth` / `normal` làm khung xương cho AI Video |
| **Tài liệu & Video Bán hàng** | `quick`, `prompts`, `doc-video` (`.pdf`, `.docx`, `.epub`, `.md`, `.txt`, `.json`, `--url`), `product-video` (`--url`, `--out-video`) | Chấm điểm hiệu quả chiến dịch thực tế qua `--score-csv` |
| **Giọng đọc 48kHz & Âm nhạc** | **VieNeu-TTS v3 Turbo / Nano 48kHz** (7 cảm xúc) + Tonal Auto-SFX 80/20 + Offline DSP Synth (`synth`, `ui-sfx`, `vocal-split`) | **Gemini TTS 48kHz** (`--provider gemini --key-source auto\|env\|vps`) |
| **Tạo Cảnh AI & Nhép môi** | `lip-sync --provider local-card`, `mascot-host` (RMS/Rhubarb), `image --provider pollinations`, `broll --source wikimedia` | `video-ai` (`--preset veo-3.1\|kling-o3\|vidu-q3\|seedance-2.0 --ref-image`), `lip-sync` (`fal` / `openai-compat`, preset `omnihuman`) |

> **Quy tắc bảo mật khóa API bất biến (`E-reels-studio-003`):** Tuyệt đối không truyền khóa bí mật trực tiếp trên dòng lệnh. Cất khóa vào két mã hóa `AES-256-GCM` quyền `0600` (hỗ trợ nhiều khe xoay vòng tự động chống lỗi `429`) và quét rò rỉ trước khi chia sẻ dự án:
> ```bash
> printf '%s' "$GEMINI_API_KEY" | reels vault set GEMINI_API_KEY
> reels budget set --monthly 30 --per-video 2
> reels secret-scan . --fail-on-hit
> ```

---

## Tài Liệu Đi Kèm Cho Người Dùng & AI Agent

- **Cẩm nang cầm tay chỉ việc từ A-Z cho người mới:** [docs/HUONG-DAN-SU-DUNG-CHI-TIET.md](HUONG-DAN-SU-DUNG-CHI-TIET.md)
- **42 mẫu Prompt tiếng Việt thực chiến cho 7 nhóm ngành:** [docs/THU-VIEN-PROMPT-THUC-CHIEN.md](THU-VIEN-PROMPT-THUC-CHIEN.md)
- **Playbook công thức phối hợp lệnh cho AI Agents:** [skills/reels-studio/PLAYBOOK.md](../skills/reels-studio/PLAYBOOK.md)
