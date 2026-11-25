# Sổ Tay Đạo Diễn AI-Native — Reels Studio v2.1 (MIT)

> **Nguyên tắc vàng của Reels Studio:** Đại ca / người dùng **đóng vai Đạo diễn** (chốt ý tưởng, chọn nhịp, duyệt thành phẩm bằng mắt) — còn **Claude Code, Codex, Antigravity hay DSH đóng vai Ê-kíp dựng phim** (tự chạy lệnh, tự dựng nhạc, tự cắt nhịp, tự kiểm định QC và tự sửa theo comment). **Không ai phải tự nhớ hay copy-paste lệnh FFmpeg.**

---

## 1. Cách Ra Lệnh Đúng Chuẩn Đạo Diễn (Nói Tự Nhiên, Agent Tự Chạy)

Thay vì nói chung chung *"làm cho anh cái video hay hay"*, chỉ cần nói rõ **4 gạch đầu dòng** (mất 15 giây):

```text
1. Nguồn đầu vào: [thư mục ảnh/clip / file podcast.mp4 / link YouTube / hoặc chỉ 1 chủ đề]
2. Concept & Tỷ lệ: [1 trong 8 concept — vd: podcast-2face, receipt-story, text-reel-6s] · [9:16 hoặc 16:9]
3. Mục tiêu cảm xúc (Sends/Reach): [1 câu khiến người xem muốn gửi ngay cho bạn bè]
4. Đầu ra mong muốn: [MP4 hoàn chỉnh -14 LUFS + lưới 12 khung + xuất thêm dự án CapCut nếu cần]
```

### Mẫu câu lệnh tiếng Việt copy dùng ngay với Claude Code / Codex / Antigravity

| Nhu cầu thực tế | Chỉ cần nhắn thẳng cho Agent | Agent sẽ tự chạy ngầm |
|---|---|---|
| **1. Dựng nhanh từ thư mục raw (0 API key)** | *"Dùng `reels-studio` auto-edit thư mục `./raw-clips` theo concept `illustrated-explainer`, tiêu đề `'3 BƯỚC GỌN'`, xuất kèm dự án CapCut và mở lưới 12 khung cho anh xem."* | `reels auto-edit ./raw-clips --concept illustrated-explainer --title "3 BƯỚC GỌN" --capcut` |
| **2. Cắt Podcast dài thành 3 Shorts 2 mặt** | *"Dùng `reels-studio` phân tích `podcast.mp4`, tìm 3 đoạn viral nhất 30–50 giây, cắt dọc 9:16 chia 2 mặt trên/dưới kèm phụ đề Hormozi khe giữa và kiểm tra QC."* | `inspect` → `transcribe` → `viral-score` → `split-podcast` → `check` → `deliver` |
| **3. Làm video AI từ con số 0 (đa model)** | *"Dùng `reels-studio` lập storyboard 5 cảnh chủ đề 'AI Agent bán hàng', tạo ảnh minh họa bằng Pollinations miễn phí (hoặc `gpt-image-2`), ghép giọng Việt + nhạc nền DSP offline."* | `storyboard` → `image create` → `tts` → `synth bed` → `mix` → `compose` |
| **4. Làm Reel chữ 6–8 giây kéo Sends/Reach** | *"Dùng `reels-studio` dựng khung concept `receipt-story` (Hóa đơn 1 ngày của chủ shop) hoặc `dictionary-series` tập #01, xuất cảnh HTML chuẩn vùng an toàn TikTok/Reels."* | `concept scaffold` → `safe-zones` → `render` → `compose` → `deliver` |
| **5. Sửa vòng lặp (`/fix`) bằng Local Studio** | *"Mở Studio cho dự án `./work/ep01` để anh xem và ghim comment. Anh ghim xong thì em đọc comment và sửa lại bản mới."* | `reels studio --project ./work/ep01` → đọc pin qua MCP/JSON → sửa & xuất lại |
| **6. Đẩy render nặng lên Cloud VPS** | *"Đẩy file `podcast-2h.mp4` lên `vps-cloud` chạy `split-podcast` cho nhẹ MacBook rồi kéo thành phẩm về `./out`."* | `reels remote --host vps-cloud --upload ... --pull ...` |

---

## 2. Quy Trình 5 Bước Chuẩn Xưởng Phim (Từ Ý Tưởng Đến Bản Đăng)

```mermaid
flowchart LR
  B1["1. Brief & Concept<br/>Chọn 1 trong 8 concept<br/>Khóa hook <= 8 chữ"] --> B2["2. Tài nguyên & Nhịp<br/>Raw / B-roll / AI đa model<br/>Giọng đọc + Nhạc DSP"]
  B2 --> B3["3. Dựng Bản Nháp<br/>auto-edit / compose<br/>hoặc split-podcast"]
  B3 --> B4["4. Kiểm Định & Studio<br/>check QC + lưới 12 khung<br/>Ghim comment /fix"]
  B4 --> B5["5. Chốt & Phát Hành<br/>review stamp SHA-256<br/>deliver -14 LUFS / CapCut"]
```

### Luật Đạo Diễn Bắt Buộc Để Video Đẹp & Dễ Viral
1. **Khung đầu 0–2 giây (Hook bằng chữ):** Tối đa **≤ 8 chữ**, đặt ở nửa trên khung hình, đọc rõ ngay cả khi người xem tắt tiếng.
2. **Thiết kế để được GỬI (`Sends/Reach`):** Mỗi video phải có đúng 1 câu/1 cảnh khiến người xem bật cười hoặc giật mình nghĩ tới 1 người bạn cụ thể để bấm Share/DM (ví dụ: *Hóa đơn 1 ngày*, *3 cấp độ trả lời khách lúc 11h đêm*, *Từ điển chủ shop*).
3. **Tôn trọng vùng an toàn 9:16 (`safe-zones`):** Không bao giờ để phụ đề hoặc chữ chính đè vào vùng nút phải (`160px`), vùng caption đáy (`380px`) hay thanh trên (`150px`) của TikTok/Reels/Shorts. Riêng Podcast 2 mặt, phụ đề luôn neo đúng **khe giữa `y = 960`** để không che mắt/miệng của cả 2 người nói.
4. **Chuẩn âm thanh phát sóng (`-14 LUFS`):** Mọi bản xuất đều đi qua 2-pass linear loudnorm (`-14 LUFS`, true peak `-1.5 dBTP`). Nhạc nền tự động hạ âm lượng (`sidechaincompress` ducking) khi có giọng nói.
5. **Không bao giờ bỏ qua mắt người & lưới 12 khung:** Trước khi đăng, luôn xem lưới 12 khung `contact-sheet.jpg` hoặc mở Local Studio (`127.0.0.1:7717`) để rà nhanh bố cục, dấu tiếng Việt và độ nét.

---

## 3. Vòng Lặp Sửa Nhanh (`/fix`) Với Local Studio

1. Mở giao diện duyệt cục bộ (chỉ nghe trên `127.0.0.1`, có token chống truy cập ngoài):
   ```bash
   reels studio --project ./work/ep01 --port 7717
   ```
2. Mở link kèm `?token=...` mà terminal in ra trên trình duyệt.
3. Xem video, dừng ở đúng giây cần chỉnh và ghim nhận xét cụ thể (ví dụ: `00:03.5 — Rút ngắn hook xuống 5 chữ`, `00:08.0 — Chèn SFX whoosh mạnh hơn`).
4. Quay lại khung chat Claude Code / Codex / Antigravity và nhắn:
   > *"Đọc comment mới trên Studio của `./work/ep01`, sửa lại timeline, xuất bản mới và chạy `check` QC giúp anh."*
5. Agent tự đọc nhận xét, sửa đúng điểm, render lại và đóng dấu `review stamp` gắn SHA-256 của tệp mới.

---

## 4. Chế Độ Hybrid Cho MacBook 8 GB RAM + Cloud VPS

- **Chạy cục bộ trên MacBook:** Nhàn rỗi **`0 MB` RAM** (không chạy nền), `SKILL.md` chỉ **`3,3 KB`** (~850 token). Clip ngắn dưới 2 phút, tạo nhạc DSP, cắt podcast ngắn, xuất CapCut đều chạy ngay trên máy trong vài giây.
- **Đẩy tải sang VPS (`vps-cloud`):** Với video podcast dài 1–2 giờ, lô 10 clip liên tục hoặc gỡ băng nặng, dùng `reels remote --host vps-cloud` để VPS xử lý rồi tự kéo MP4 thành phẩm về máy.

---

## 5. Cấu Hình Đa Model AI (Không Khóa Cứng 1 Nhà Cung Cấp)

| Tác vụ | Chế độ miễn phí 0 API key | Chế độ BYOK / Gateway đa model |
|---|---|---|
| **Tạo ảnh AI (`image`)** | `pollinations` (chạy ngay) | `openai-compat` (`gpt-image-2` / local gateway), `gemini`, `fal`, `openrouter` |
| **Tạo video AI (`video-ai`)** | Dùng ảnh + Ken Burns + HTML/GSAP | `veo`, `fal`, `openrouter`, `openai-compat` |
| **Kho B-roll (`broll`)** | `wikimedia` (CC0/CC-BY, có `credits.json`) | `pexels`, `pixabay` (key miễn phí) |
| **Giọng đọc (`tts`)** | `edge-tts` (tiếng Việt cực mượt), `say`, `espeak-ng`, `vieneu` | Mở rộng adapter qua registry |
| **Nhạc nền & SFX (`synth`)** | **100% DSP Offline** (nhạc theo BPM + 7 SFX one-shot) | Chèn file nhạc/SFX riêng trong `mix.json` |

> **An toàn khóa API:** Tuyệt đối không dán API key vào khung chat hay dòng lệnh trực tiếp. Lưu bảo mật cục bộ quyền `0600` bằng:
> ```bash
> REELS_STUDIO_KEY_VALUE="sk-..." reels keys set OPENAI_API_KEY
> ```
