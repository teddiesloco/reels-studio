# Sổ Tay Đạo Diễn AI-Native — Reels Studio v2.4 (MIT)

> **Nguyên tắc vàng của Reels Studio:** Bạn **đóng vai Đạo diễn** (chốt ý tưởng, chọn nhịp, duyệt thành phẩm bằng mắt trên Local Studio 12 xưởng) — còn **Claude Code, Codex, Antigravity hay DSH đóng vai Ê-kíp dựng phim** (tự viết 10 Hook A/B, kiểm kịch bản Việt, dựng Talking-Head zoom `1.12x`, cắt Livestream ghép nền GTA 9:16, lọc giọng phòng thu, xuất Remotion/HyperFrames/CapCut và tự sửa theo comment). **Không ai phải tự nhớ lệnh FFmpeg.**

---

## 1. Cách Ra Lệnh Đúng Chuẩn Đạo Diễn (Nói Tự Nhiên, Agent Tự Chạy)

Thay vì nói chung chung *"làm cho anh cái video hay hay"*, chỉ cần nói rõ **4 gạch đầu dòng** (mất 15 giây):

```text
1. Nguồn đầu vào: [thư mục ảnh/clip / file talk.mp4 / podcast.mp4 / link YouTube / hoặc chỉ 1 chủ đề]
2. Concept & Tỷ lệ: [1 trong 8 concept — vd: podcast-2face, receipt-story, text-reel-6s] · [9:16 hoặc 16:9]
3. Mục tiêu cảm xúc (Sends/Reach): [1 câu khiến người xem muốn gửi ngay cho bạn bè]
4. Đầu ra mong muốn: [MP4 -14 LUFS + bản gọn mobile <20 MB gửi Zalo + lưới 12 khung + dự án CapCut]
```

### Mẫu câu lệnh tiếng Việt copy dùng ngay với Claude Code / Codex / Antigravity

| Nhu cầu thực tế | Chỉ cần nhắn thẳng cho Agent | Agent sẽ tự chạy ngầm |
|---|---|---|
| **1. Dựng Talking-Head Pro (Cắt lặng + Zoom 1.12x + Màu SDR)** | *"Dùng `reels-studio` dựng `talk.mp4` kiểu `talking-head` zoom 1.12x luân phiên, áp màu `crisp`, gắn hook `'3 BƯỚC GỌN'` và chuẩn hóa `-14 LUFS`."* | `reels talking-head talk.mp4 --mode punch --punch-zoom 1.12 --lut crisp` |
| **2. Cắt Livestream dài → 3 Shorts chia đôi GTA 9:16** | *"Quét `livestream.mp4` tìm 3 đoạn cao trào 25 giây, cắt góc facecam góc trên trái và ghép lặp `gta.mp4` ở nửa dưới thành 3 Shorts 9:16."* | `reels atomize livestream.mp4 --top 3 --clip-sec 25 --layout gta --bottom gta.mp4` |
| **3. Sinh 10 Hook 3s A/B + Xuất dự án Remotion / HyperFrames** | *"Sinh 10 Hook 3 giây A/B + lịch 7 ngày 40/30/20/10 cho chủ đề 'AI Agent bán hàng', rồi xuất storyboard sang mã nguồn Remotion TSX."* | `reels hooks` → `reels storyboard` → `reels remotion-bridge --format remotion` |
| **4. Hậu kỳ video nói (cắt im lặng + lọc giọng + gửi Zalo)** | *"Dùng `reels-studio` cắt sạch khoảng lặng của `talk.mp4`, lọc giọng preset `podcast` chuẩn `-14 LUFS`, rồi xuất thêm bản gọn dưới 20 MB để anh gửi Zalo."* | `cut-silence` → `audio-enhance` → `mobile-copy` → `check` |
| **2. Kiểm kịch bản tiếng Việt trước khi quay/thu** | *"Kiểm kịch bản trong `script.txt` cho video 45 giây bằng `reels vi-script`, báo điểm, câu phụ đề nào bị dài và từ khóa rủi ro quảng cáo."* | `reels vi-script --text @script.txt --target-sec 45` |
| **3. Dựng nhanh từ thư mục raw (0 API key + CapCut)** | *"Dùng `reels-studio` auto-edit thư mục `./raw-clips` theo concept `illustrated-explainer`, tiêu đề `'3 BƯỚC GỌN'`, xuất kèm dự án CapCut và lưới 12 khung."* | `reels auto-edit ./raw-clips --concept illustrated-explainer --capcut` |
| **4. Cắt Podcast dài thành 3 Shorts 2 mặt** | *"Phân tích `podcast.mp4`, tìm 3 đoạn viral nhất 30–50 giây, cắt dọc 9:16 chia 2 mặt trên/dưới kèm phụ đề Hormozi khe giữa và kiểm QC."* | `inspect` → `transcribe` → `viral-score` → `split-podcast` → `check` |
| **5. Chạy lô nhiều clip an toàn cho laptop 8 GB RAM** | *"Chạy lô toàn bộ 6 clip trong `batch.json` giới hạn 2 luồng song song để máy không nóng, tổng hợp kết quả từng clip."* | `reels batch --manifest batch.json --concurrency 2` |
| **6. Sửa vòng lặp (`/fix`) bằng Local Studio v2.2** | *"Mở Studio cho dự án `./work/ep01` để anh xem kèm lưới Safe-Zone TikTok và ghim comment. Anh ghim xong thì em tự sửa bản mới."* | `reels studio --project ./work/ep01` → đọc pin → sửa & xuất lại |
| **7. Đẩy render nặng lên Cloud VPS** | *"Đẩy file `podcast-2h.mp4` lên `vps-cloud` chạy `split-podcast` cho nhẹ MacBook rồi kéo thành phẩm về `./out`."* | `reels remote --host vps-cloud --upload ... --pull ...` |

---

## 2. Quy Trình 5 Bước Chuẩn Xưởng Phim (Từ Ý Tưởng Đến Bản Đăng)

```mermaid
flowchart LR
  B1["1. Kịch Bản & Concept<br/>vi-script chấm điểm Việt<br/>Chọn 1 trong 8 concept"] --> B2["2. Tài Nguyên & Hậu Kỳ<br/>cut-silence · audio-enhance<br/>B-roll / AI đa model / DSP"]
  B2 --> B3["3. Dựng Bản Nháp<br/>auto-edit / compose<br/>split-podcast / batch"]
  B3 --> B4["4. Duyệt Studio v2.2<br/>Safe-Zone HUD · 12 khung<br/>Phím P ghim /fix"]
  B4 --> B5["5. Chốt & Phát Hành<br/>review stamp SHA-256<br/>-14 LUFS · mobile-copy · CapCut"]
```

### Luật Đạo Diễn Bắt Buộc Để Video Đẹp & Dễ Viral
1. **Khung đầu 0–2 giây (Hook bằng chữ):** Tối đa **≤ 8 chữ**, đặt ở nửa trên khung hình, đọc rõ ngay cả khi người xem tắt tiếng.
2. **Kiểm kịch bản tiếng Việt trước khi thu (`vi-script`):** Tự động rà nhịp tốc độ đọc (`~2.8 từ/giây`), cảnh báo câu phụ đề quá 18 từ, từ đệm (*"à ừm"*) và từ cam kết tuyệt đối dễ bị bóp tương tác (*"100% cam kết"*, *"chữa khỏi"*).
3. **Thiết kế để được GỬI (`Sends/Reach`):** Mỗi video có đúng 1 câu/1 cảnh khiến người xem nhớ ngay tới 1 người bạn cụ thể để bấm Share/DM.
4. **Tôn trọng vùng an toàn 9:16 (`safe-zones` + Safe-Zone HUD trên Studio):** Không để chữ đè vào nút phải (`160px`), caption đáy (`380px`) hay thanh trên (`150px`) của TikTok/Reels/Shorts. Riêng Podcast 2 mặt, phụ đề neo đúng **khe giữa `y = 960`**.
5. **Âm thanh phòng thu (`-14 LUFS`):** Mọi bản xuất đi qua 2-pass linear loudnorm (`-14 LUFS`, true peak `-1.5 dBTP`). Giọng nói mộc có thể nâng cấp ngay bằng `audio-enhance --preset podcast`.

---

## 3. Vòng Lặp Sửa Nhanh (`/fix`) Trên Local Studio v2.2

Local Studio v2.2 được thiết kế theo chuẩn [DESIGN.md](../DESIGN.md) (`VibeDesign-Harness`, giao diện Midnight tối mặc định + nút chuyển Sáng, chỉ nghe trên `127.0.0.1` kèm token):

1. Mở Studio:
   ```bash
   reels studio --project ./work/ep01 --port 7717
   ```
2. Mở link kèm `?token=...` trên trình duyệt. Dùng trực tiếp các tiện ích đạo diễn mới:
   - **Bật/tắt lưới Safe-Zone 9:16** ngay trên video (`TikTok` / `Reels` / `Shorts`) để soi chữ có bị che nút hay không.
   - **Phím tắt nhanh:** `Space` (Phát/Dừng), `←` / `→` (Nhảy ±1 giây), **`P`** (Tạm dừng và nhảy ngay vào ô ghim nhận xét đúng mốc giây đó).
   - **Thanh Pin Scrubber:** Click thẳng vào các chấm mốc nhận xét để tua tức thì, chuyển tab xem **Lưới 12 khung**, hoặc bấm **Copy lệnh /fix cho Agent**.
3. Dán lệnh `/fix` vào Claude Code / Codex / Antigravity để Agent tự đọc nhận xét, sửa đúng mốc giây, render lại và đóng dấu `review stamp` SHA-256 mới.

---

## 4. Chế Độ Hybrid Cho MacBook 8 GB RAM + Cloud VPS

- **Chạy cục bộ trên MacBook:** Nhàn rỗi **`0 MB` RAM**, `SKILL.md` dưới **`4 KB`**. Lệnh `batch` khóa mặc định `--concurrency 2` (tối đa `4`) để không nghẽn RAM khi dựng hàng loạt.
- **Đẩy tải sang VPS (`vps-cloud`):** Với podcast dài 1–2 giờ hoặc lô 10 clip nặng, dùng `reels remote --host vps-cloud` để VPS xử lý rồi tự kéo MP4 về máy.

---

## 5. Cấu Hình Đa Model AI & An Toàn Khóa API

| Tác vụ | Chế độ miễn phí 0 API key | Chế độ BYOK / Gateway đa model |
|---|---|---|
| **Hậu kỳ & Kiểm kịch bản** | `cut-silence`, `audio-enhance`, `mobile-copy`, `vi-script`, `batch` (100% offline) | Dùng chung trong pipeline AI |
| **Tạo ảnh AI (`image`)** | `pollinations` (chạy ngay) | `openai-compat`, `gemini`, `fal`, `openrouter` |
| **Tạo video AI (`video-ai`)** | Ảnh + Ken Burns + HTML/GSAP | `veo`, `fal`, `openrouter`, `openai-compat` |
| **Kho B-roll (`broll`)** | `wikimedia` (CC0/CC-BY + `credits.json`) | `pexels`, `pixabay` |
| **Giọng đọc & Nhạc nền** | `edge-tts`, `say`, `espeak-ng`, `vieneu` + **100% DSP Offline** | Tùy chọn file riêng trong `mix.json` |

> **An toàn khóa API:** Tuyệt đối không dán API key vào khung chat hay dòng lệnh trực tiếp. Lưu bảo mật cục bộ quyền `0600` bằng:
> ```bash
> REELS_STUDIO_KEY_VALUE="sk-..." reels keys set OPENAI_API_KEY
> ```
