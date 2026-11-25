# Reels Studio v2.2 (MIT)

**Xưởng dựng video AI mã nguồn mở dành riêng cho AI Coding Agents — Claude Code, Codex, Antigravity (Orca AGY) và DeepSeek Harness.**

Chạy thuần **Node.js >= 20 ESM + FFmpeg** · **15 mô-đun Plugin** · **15 công cụ MCP `stdio`** · **0 dependency npm ngoài** · **0 MB RAM nhàn rỗi** · **0 watermark** · **0 paywall** · **0 telemetry**.

> **Đừng ngồi kéo thả timeline thủ công nữa.** Bạn đóng vai **Đạo diễn** (chốt ý tưởng, duyệt bằng mắt trên Local Studio có lưới Safe-Zone 9:16 và thanh Pin Scrubber); AI Agent tự chạy toàn bộ khâu kiểm kịch bản tiếng Việt, cắt khoảng lặng, lọc giọng phòng thu, lập storyboard, tạo ảnh/video đa model, tổng hợp nhạc nền DSP offline, cắt dọc 2 mặt podcast, chạy lô an toàn RAM, chuẩn hóa 2-pass `-14 LUFS`, xuất bản gọn gửi Zalo/Telegram và xuất dự án CapCut Desktop.

---

## Tài Liệu, Giao Diện & Design System

- **Sổ Tay Đạo Diễn AI-Native (có mẫu prompt copy ngay):** [docs/DIRECTING.md](docs/DIRECTING.md)
- **Trang Showcase & Trình Mô Phỏng 9:16 Tương Tác:** [docs/showcase.html](docs/showcase.html)
- **Hệ Thống Thiết Kế Chuẩn `VibeDesign-Harness`:** [DESIGN.md](DESIGN.md) & [docs/design-thesis.html](docs/design-thesis.html)
- **Giao Diện Duyệt Cục Bộ (Local Studio `127.0.0.1:7717`):** [engine/web/studio.html](engine/web/studio.html)
- **Công Thức Thực Chiến Từng Lệnh (Playbook):** [skills/reels-studio/PLAYBOOK.md](skills/reels-studio/PLAYBOOK.md)
- **Gói Skill Siêu Nhẹ Cho 4 Agent (`< 4 KB`):** [skills/reels-studio/SKILL.md](skills/reels-studio/SKILL.md)

---

## 1. Cài Đặt Trong 30 Giây (Mac & Linux / VPS)

### Yêu cầu hệ thống
- **Node.js >= 20** và **FFmpeg / FFprobe** (`brew install ffmpeg` trên macOS · `sudo apt-get install -y ffmpeg` trên Ubuntu/Debian)
- Tùy chọn (miễn phí): `yt-dlp`, `whisper-cli`, `edge-tts`, Headless Chrome/Chromium, OpenSSH (nếu đẩy tải sang VPS)

### Cài đặt 1 lệnh
```bash
git clone <repo-url> reels-studio && cd reels-studio
./scripts/install.sh
```
Script tự động:
1. Gắn 2 lệnh toàn cục `reels-studio` và lệnh tắt **`reels`** vào `~/.local/bin/`.
2. Cài gói Skill siêu nhẹ (`< 4 KB`) đồng bộ vào **Claude Code**, **Codex**, **Antigravity** và **DSH**.
3. Chạy `reels doctor` kiểm tra toàn bộ công cụ trên máy.

*(Tùy chọn gắn thêm máy chủ MCP JSON-RPC 2.0 `stdio` — 15 công cụ — vào tất cả agent:)*
```bash
reels mcp register --host all
```

---

## 2. 5 Lộ Trình Thực Chiến Ngay (Dùng Lệnh Tắt `reels` Hoặc Nhắn Tự Nhiên Cho Agent)

### Lộ trình 1 — Hậu Kỳ Video Nói Trong 1 Nhịp (v2.2: Cắt Im Lặng + Lọc Giọng + Kiểm Kịch Bản + Bản Gọn Mobile)
```bash
# Kiểm kịch bản tiếng Việt trước khi thu (điểm 0-100, kiểm hook <= 8 từ, câu dài, từ rủi ro)
reels vi-script --text @script.txt --target-sec 45

# Cắt sạch khoảng lặng thừa, giữ nhịp tự nhiên
reels cut-silence talk.mp4 --out ./work/tight.mp4 --noise -35 --min-silence 0.45 --pad 0.08

# Lọc giọng phòng thu (highpass + compressor + EQ + 2-pass -14 LUFS, giữ nguyên stream video)
reels audio-enhance ./work/tight.mp4 --out ./work/clean.mp4 --preset podcast --lufs -14

# Xuất bản gọn <= 20 MB (+faststart) gửi ngay qua Zalo/Telegram/AirDrop
reels mobile-copy ./work/clean.mp4 --out ./work/preview-zalo.mp4 --max-mb 20 --max-width 720
```

### Lộ trình 2 — Auto-Edit 1 Lệnh Từ Thư Mục Raw (0 API Key + Xuất CapCut)
```bash
reels auto-edit ./raw-clips \
  --out ./work/ep01 \
  --concept illustrated-explainer \
  --title "3 BƯỚC TỰ ĐỘNG HÓA" \
  --bpm 116 --duration 12 --aspect 9:16 --capcut
```
Tự sinh nhạc nền DSP + SFX `whoosh`/`pop` → cắt nhịp Ken Burns → gắn hook → render 2-pass `-14 LUFS` → lưới 12 khung `contact-sheet.jpg` → kiểm định QC `check` → xuất kèm dự án CapCut Desktop (`draft_content.json`).

### Lộ trình 3 — Cắt Podcast 16:9 Thành Shorts 9:16 Chia 2 Mặt Người
```bash
reels transcribe podcast.mp4 --out ./work/stt --srt-in podcast.srt
reels viral-score ./work/stt/transcript.json --top 3 --min-sec 20 --max-sec 55 --out ./work/picks.json
reels split-podcast podcast.mp4 --start 12 --end 48 --layout split-2face \
  --subs ./work/stt/transcript.srt --style hormozi --title "BÍ MẬT GIỮ CHÂN NGƯỜI XEM" \
  --out ./work/short-01.mp4
reels check ./work/short-01.mp4 --size 1080x1920 --lufs -14
```

### Lộ trình 4 — Tạo Video AI Đa Model + 8 Concept Viral + Chạy Lô An Toàn RAM
```bash
reels concept ls
reels concept scaffold receipt-story --topic "Hóa đơn 1 ngày của chủ shop" --out ./work/receipt --lang vi
reels storyboard --topic "AI Agent tự dựng video" --out ./work/sb --scenes 5 --lang vi
reels image create --prompt "Editorial studio desk, warm rim light" --out ./work/plate-01.png --provider pollinations --aspect 9:16 --dry-run

# Chạy lô nhiều tác vụ song song giới hạn 1..4 luồng (mặc định 2, bảo vệ laptop 8 GB RAM)
reels batch --manifest ./work/batch.json --concurrency 2
```

### Lộ trình 5 — Duyệt Trên Local Studio v2.2 (Safe-Zone HUD + Pin Scrubber) & Đẩy Tải VPS
```bash
# Mở Studio cục bộ (127.0.0.1:7717, có token, lưới Safe-Zone TikTok/Reels/Shorts, phím tắt Space/←/→/P)
reels studio --project ./work/ep01 --port 7717

# Đẩy tác vụ render nặng sang VPS cho laptop luôn mát nhẹ
reels remote --host vps-cloud --upload ./raw-podcast.mp4 \
  --remote-workdir reels-studio-jobs/ep01 \
  --cmd "split-podcast raw-podcast.mp4 --out short.mp4 --layout split-2face" \
  --pull short.mp4 --pull-dir ./out
```

---

## 3. Bảng 8 Concept Viral Tích Hợp Sẵn (`reels concept ls`)

| Concept | Phong cách & Nhịp dựng | Tối ưu cho |
|---|---|---|
| `podcast-2face` | Chia đôi trên/dưới `1080x960`, phụ đề Hormozi khe giữa `y=960` | Podcast, phỏng vấn, talkshow |
| `text-reel-6s` | Clip chữ 6–8 giây (`≤25` chữ nửa trên), nhạc `-14 LUFS`, đọc khi tắt tiếng | Kéo `Sends/Reach` & lặp xem |
| `dictionary-series` | Series đánh số tập (`#01`, `#02`...), thẻ định nghĩa bắt mắt | Xây kênh thương hiệu cá nhân |
| `receipt-story` | Hóa đơn in từng dòng / so sánh Trước–Sau (HTML/SVG) | Chia sẻ DM giữa chủ shop/đồng nghiệp |
| `three-levels` | So sánh trực diện 3 cấp độ (Cấp 1 → Cấp 2 → Cấp 3 đỉnh cao) | Demo sản phẩm & giáo dục |
| `tiny-text-zoom` | Chữ tí hon zoom dần hé lộ câu chốt | Giữ chân xem hết & xem lại |
| `motion-comic` | Khung truyện tranh 9:16, zoom mạnh, SFX `whoosh`/`boom` ăn nhịp | Giới thiệu tính năng & launch |
| `illustrated-explainer` | Kể chuyện đa cảnh + giọng đọc Việt + nhạc DSP ducking + phụ đề | Giáo dục, bán hàng, storytelling |

---

## 4. Kiến Trúc 15 Mô-Đun Plugin Kernel (0 Dependency Ngoài)

```mermaid
flowchart TD
  CLI["CLI (reels / reels-studio --json) & MCP Server (15 tools, stdio)"] --> KERNEL["Plugin Kernel (engine/core/kernel.mjs)"]
  KERNEL --> M1["env · hosts · batch<br/>doctor, setup, keys, skills, mcp, remote VPS, bounded batch"]
  KERNEL --> M2["media · speech · audio · postprod · script-qa<br/>fetch, inspect, broll, redact, tts, stt, viral-score, synth DSP, mix, cut-silence, audio-enhance, mobile-copy, vi-script"]
  KERNEL --> M3["ai-gen · concepts · capcut<br/>image/video đa model, storyboard, 8 concepts, auto-edit, CapCut export"]
  KERNEL --> M4["video · scenes · quality · workbench<br/>compose 2-pass LUFS, split-podcast, render Chrome, safe-zones, check, review SHA-256, deliver, Studio 127.0.0.1"]
```

```text
bin/reels-studio.mjs      Cửa vào CLI (1 dòng JSON gọn, exit 0/1/2)
scripts/install.sh        Cài đặt 1 chạm cho Mac/Linux + 4 AI Agents
engine/core/              errors, exec (shell:false), paths (publishTransaction), config, kernel, mcp-server
engine/modules/           15 mô-đun: env, hosts, media, speech, audio, video, scenes, quality, workbench,
                          ai-gen, concepts, capcut, postprod, script-qa, batch
engine/web/               tokens.css & studio.html (Local Studio v2.2 chuẩn VibeDesign-Harness)
skills/reels-studio/      SKILL.md (< 4 KB) & PLAYBOOK.md
docs/                     DIRECTING.md, showcase.html (Mô phỏng 9:16), design-thesis.html
DESIGN.md                 Đặc tả hệ thống thiết kế 2-Layer Spatial Material
tests/                    26 bài kiểm thử thực tế (FFmpeg/DSP/Postprod/Batch/Studio/MCP/CapCut) + 4-Mutant Gate
```

---

## 5. Kiểm Thử & Giấy Phép

```bash
npm test              # 26/26 bài kiểm thử thực tế (~22 giây, 0 dependency ngoài)
npm run test:mutants  # Cổng kiểm định 4 đột biến độc lập (4/4 assertion kills)
```

Phát hành tự do theo giấy phép **MIT** — xem [LICENSE](LICENSE).
