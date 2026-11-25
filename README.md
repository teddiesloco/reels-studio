# Reels Studio v2.1 (MIT)

**Xưởng dựng video AI mã nguồn mở dành riêng cho AI Coding Agents — Claude Code, Codex, Antigravity (Orca AGY) và DeepSeek Harness.**

Chạy thuần **Node.js >= 20 ESM + FFmpeg** · **12 mô-đun Plugin** · **0 dependency npm ngoài** · **0 MB RAM nhàn rỗi** · **0 watermark** · **0 paywall** · **0 telemetry**.

> **Đừng ngồi kéo thả timeline thủ công nữa.** Bạn đóng vai **Đạo diễn** (chốt ý tưởng, ghim nhận xét trên Local Studio); AI Agent tự chạy toàn bộ khâu nạp liệu, viết storyboard, tạo ảnh/video đa model, tổng hợp nhạc nền DSP offline, cắt dọc 2 mặt podcast, chuẩn hóa 2-pass `-14 LUFS`, kiểm định QC và xuất cả dự án CapCut Desktop.

---

## Tài Liệu & Trải Nghiệm Nhanh

- **Sổ Tay Đạo Diễn AI-Native (tiếng Việt, có mẫu prompt copy ngay):** [docs/DIRECTING.md](docs/DIRECTING.md)
- **Trang Showcase & Hướng Dẫn Tương Tác (mở trực tiếp trên trình duyệt):** [docs/showcase.html](docs/showcase.html)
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
2. Cài gói Skill siêu nhẹ (`~3,4 KB`) đồng bộ vào **Claude Code**, **Codex**, **Antigravity** và **DSH**.
3. Chạy `reels doctor` kiểm tra toàn bộ công cụ trên máy.

*(Tùy chọn gắn thêm máy chủ MCP JSON-RPC 2.0 `stdio` vào tất cả agent:)*
```bash
reels mcp register --host all
```

---

## 2. Cách Dùng Ngay (Không Cần Nhớ Lệnh)

Sau khi cài Skill, chỉ cần mở **Claude Code / Codex / Antigravity / DSH** và ra lệnh bằng tiếng Việt (hoặc chạy trực tiếp bằng lệnh tắt `reels`):

### Lộ trình 1 — Auto-Edit 1 lệnh từ thư mục ảnh/clip raw (0 API key + xuất CapCut)
```bash
reels auto-edit ./raw-clips \
  --out ./work/ep01 \
  --concept illustrated-explainer \
  --title "3 BƯỚC TỰ ĐỘNG HÓA" \
  --bpm 116 --duration 12 --aspect 9:16 --capcut
```
Tự động sinh nhạc nền DSP + SFX `whoosh`/`pop` → cắt nhịp Ken Burns → gắn hook → render 2-pass `-14 LUFS` → xuất lưới 12 khung `contact-sheet.jpg` → chạy kiểm định QC `check` → xuất kèm dự án CapCut Desktop (`draft_content.json`).

### Lộ trình 2 — Cắt Podcast 16:9 thành Shorts 9:16 chia 2 mặt người
```bash
reels transcribe podcast.mp4 --out ./work/stt --srt-in podcast.srt
reels viral-score ./work/stt/transcript.json --top 3 --min-sec 20 --max-sec 55 --out ./work/picks.json
reels split-podcast podcast.mp4 --start 12 --end 48 --layout split-2face \
  --subs ./work/stt/transcript.srt --style hormozi --title "BÍ MẬT GIỮ CHÂN NGƯỜI XEM" \
  --out ./work/short-01.mp4
reels check ./work/short-01.mp4 --size 1080x1920 --lufs -14
```

### Lộ trình 3 — Tạo Video AI Đa Model + 8 Concept Viral
```bash
# Xem 8 concept tối ưu Sends/Reach và khởi tạo sẵn khung HTML/SRT/Timeline
reels concept ls
reels concept scaffold receipt-story --topic "Hóa đơn 1 ngày của chủ shop" --out ./work/receipt --lang vi

# Lập Storyboard + Character Sheet đồng bộ nhân vật
reels storyboard --topic "AI Agent tự dựng video" --out ./work/sb --scenes 5 --lang vi

# Tạo ảnh/video AI đa model (Pollinations miễn phí 0 key, hoặc OpenAI-compat / Gemini / Veo / Fal / OpenRouter)
reels image ls
reels image create --prompt "Editorial studio desk, cinematic lighting" --out ./work/plate-01.png --provider pollinations --aspect 9:16 --dry-run
reels video-ai ls
```

### Lộ trình 4 — Duyệt & Sửa Nhanh Bằng Local Studio + Đẩy Tải Cloud VPS
```bash
# Mở Studio cục bộ (127.0.0.1:7717, có token) để xem video & ghim comment theo mốc giây
reels studio --project ./work/ep01 --port 7717

# Đẩy tác vụ render nặng sang máy chủ VPS cho laptop 8 GB RAM luôn mát nhẹ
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

## 4. Kiến Trúc 12 Mô-Đun Plugin Kernel (0 Dependency Ngoài)

```mermaid
flowchart TD
  CLI["CLI (reels / reels-studio --json) & MCP Server (stdio)"] --> KERNEL["Plugin Kernel (engine/core/kernel.mjs)"]
  KERNEL --> M1["env · hosts<br/>doctor, setup, keys, skills, mcp, remote VPS"]
  KERNEL --> M2["media · speech · audio<br/>fetch, inspect, broll, redact, tts, stt, viral-score, synth DSP, mix"]
  KERNEL --> M3["ai-gen · concepts · capcut<br/>image/video đa model, storyboard, 8 concepts, auto-edit, CapCut export"]
  KERNEL --> M4["video · scenes · quality · workbench<br/>compose 2-pass LUFS, split-podcast, render Chrome, safe-zones, check, review SHA-256, deliver, Studio 127.0.0.1"]
```

```text
bin/reels-studio.mjs      Cửa vào CLI (1 dòng JSON gọn, exit 0/1/2)
scripts/install.sh        Cài đặt 1 chạm cho Mac/Linux + 4 AI Agents
engine/core/              errors, exec (shell:false), paths (publishTransaction), config, kernel, mcp-server
engine/modules/           12 mô-đun: env, hosts, media, speech, audio, video, scenes, quality, workbench, ai-gen, concepts, capcut
skills/reels-studio/      SKILL.md (< 4 KB) & PLAYBOOK.md
docs/                     DIRECTING.md (Sổ tay đạo diễn), showcase.html (Trang giới thiệu tương tác)
tests/                    22 bài kiểm thử thực tế (FFmpeg/DSP/Studio/MCP/CapCut) + 4-Mutant Gate
```

---

## 5. Kiểm Thử & Giấy Phép

```bash
npm test              # 22/22 bài kiểm thử thực tế (~16 giây, 0 dependency ngoài)
npm run test:mutants  # Cổng kiểm định 4 đột biến độc lập (4/4 assertion kills)
```

Phát hành tự do theo giấy phép **MIT** — xem [LICENSE](LICENSE).
