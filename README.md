# Reels Studio v3.0 (MIT)

**Xưởng dựng video AI mã nguồn mở toàn diện cho AI Coding Agents — Antigravity (`agy`), Codex (`codex`), Claude Code (`claude`) và DeepSeek Harness.**

Chạy thuần **Node.js >= 20 ESM + FFmpeg** · **25 mô-đun Plugin** · **71 lệnh CLI** · **47 công cụ MCP `stdio`** · **17 xưởng Local Studio chạy thật** · **Engine Motion 30/60fps (`motion-render` Playwright Chromium)** · **0 dependency npm ngoài** · **0 MB RAM nhàn rỗi** · **0 watermark** · **0 paywall**.

> **Nâng cấp lớn v3.0.0 (Clean-Room):** **Tonal Auto-SFX Engine (`tonal-sfx`, 80% Waveform + 20% Visual)** tự dò 24 cung nhạc + BPM và tự ghép 10 dòng Tonal SFX khớp tone cho Đám cưới/Podcast/Vlog/Cinematic/Bán hàng, **18 mẫu ngành & định dạng** (phủ đủ BĐS, Spa/Salon, Nha khoa, F&B, Gym/Yoga, Thời trang, Nông sản, Du lịch, Bài giảng, Myth-vs-Fact, Side-by-Side, Đám cưới, Khoa học), **132 thẻ FX + 50 phong cách Art & Explainer + Zero-Token Live Param Studio** (`theme-swap`, tốn **0 token LLM**), phụ đề tiếng Việt **đủ dấu 100% qua `rsvg-convert`**, **Xuất Đa Tỷ Lệ 5 khung hình + ZIP/CapCut**, **Voice-Anchored B-Roll**, **Safe-Cut (`--cut-confidence 0.85`)**, **7 Pipeline chuyên biệt**, **Vault AES-256-GCM + BudgetGuard + Secret-Guard**, và **Agent Bridge** gắn native vào Antigravity, Codex, Claude Code.

---

## Tài Liệu, Báo Cáo Nghiên Cứu & Giao Diện

- **Báo Cáo Deep Research Hệ Sinh Thái Video AI & Kho Cục Bộ:** [docs/DEEP-RESEARCH-VIDEO-ECOSYSTEM.md](docs/DEEP-RESEARCH-VIDEO-ECOSYSTEM.md)
- **Sổ Tay Đạo Diễn AI-Native (mẫu prompt copy ngay):** [docs/DIRECTING.md](docs/DIRECTING.md)
- **Trang Showcase & Workstation Mô Phỏng 9:16:** [docs/showcase.html](docs/showcase.html)
- **Design System chuẩn `VibeDesign-Harness`:** [DESIGN.md](DESIGN.md) & [docs/design-thesis.html](docs/design-thesis.html)
- **Local Studio 17 Xưởng (`127.0.0.1:7717`, Tonal Auto-SFX 80/20, Zero-Token Editor, Agent Dispatch 1-chạm, `⌘K`, 6 màu nhấn, Sáng/Tối):** [engine/web/studio.html](engine/web/studio.html)
- **Gói Skill Siêu Nhẹ Cho 4 Agent (`< 4 KB`):** [skills/reels-studio/SKILL.md](skills/reels-studio/SKILL.md) & [skills/reels-studio/PLAYBOOK.md](skills/reels-studio/PLAYBOOK.md)

---

## 1. Cài Đặt Trong 30 Giây

```bash
git clone <repo-url> reels-studio && cd reels-studio
./scripts/install.sh
reels doctor --pretty
reels studio --project ./demo-out/v21-auto-edit --port 7717
```

---

## 2. Các Lộ Trình Thực Chiến Nổi Bật (`v2.4.0`)

### 1) Talking-Head Pro (Jump-Cut + Zoom `1.12x` Luân Phiên + 55/45 Thẻ Đồ Họa + Màu SDR)
```bash
reels talking-head talk.mp4 --out ./work/talk-pro.mp4 \
  --mode punch --punch-zoom 1.12 --lut crisp --hook "3 BƯỚC DỰNG NHANH" --lufs -14
```

### 2) Livestream / Video Dài → Nhiều Shorts Chia Đôi GTA / Gameplay 9:16
```bash
# Quét đỉnh năng lượng âm thanh & tự bám điểm im lặng (không cần transcript)
reels highlight-peaks livestream.mp4 --top 3 --clip-sec 30 --out ./work/peaks.json

# Cắt góc facecam đặt nửa trên + lặp mượt gameplay GTA nửa dưới (bỏ --bottom sẽ tự sinh nền động)
reels split-gta livestream.mp4 --bottom gta-parkour.mp4 \
  --top-crop facecam-tl --ratio 50/50 --start 120 --end 155 \
  --title "PHA XỬ LÝ KHÔNG TƯỞNG" --out ./work/gta-short.mp4

# Hoặc 1 lệnh cắt tự động 3 Shorts từ 1 video dài
reels atomize livestream.mp4 --out-dir ./work/shorts --top 3 --clip-sec 25 --layout gta --bottom gta-parkour.mp4
```

### 3) Marketing 10 Hook A/B, 6 Mẫu Theo Ngành & Cầu Nối Remotion / HyperFrames
```bash
# Sinh 10 Hook 3 giây A/B + kiểm định 3C + kịch bản 5 nhịp + lịch 7 ngày 40/30/20/10
reels hooks --topic "Bán hàng tự động bằng AI Agent" --niche "chủ shop online" --pretty

# 6 mẫu marketing: bds-review, fnb-menu, san-pham-ads, chuyen-gia-talk, livestream-gta, ai-hybrid-launch
reels marketing-kit ls
reels marketing-kit scaffold san-pham-ads --topic "Combo Cà Phê Sáng" --out ./work/ads-01

# Xuất thẳng timeline.json / storyboard.json sang dự án Remotion React TSX hoặc HyperFrames HTML+GSAP
reels remotion-bridge --plan ./work/sb/storyboard.json --out ./work/remotion-app --format remotion
reels remotion-bridge --plan ./work/sb/storyboard.json --out ./work/hf-scene --format hyperframes
```

### 3b) Ghép clip Omni/AI đã tạo sẵn thành phim 9:16 (không gọi API)
```bash
reels omni-assemble --clips c1.mp4,c2.mp4 --hook "Điều gì sẽ xảy ra nếu như..." \
  --end-title "TỐI NAY, HẸN GẶP BẠN!" --end-lines "online zoom|20h00 - 22h00" \
  --subs loi.srt --voiceover voice.wav --music nen.mp3 --out ban-cuoi.mp4
```
Giữ tiếng gốc của clip (tự hạ khi có voice), thẻ hook/thẻ kết chữ vàng, phụ đề, nhạc nền, loudnorm -14 LUFS, xuất 1080x1920. Hoặc dùng `--plan plan.json` để cắt đoạn từng clip.

### 4) Hậu Kỳ Video Nói, Podcast 2 Mặt, 8 Concept Viral & Xuất CapCut
```bash
reels vi-script --text @script.txt --target-sec 45
reels cut-silence raw.mp4 --out ./work/tight.mp4
reels audio-enhance ./work/tight.mp4 --out ./work/clean.mp4 --preset podcast --lufs -14
reels mobile-copy ./work/clean.mp4 --out ./work/zalo.mp4 --max-mb 20 --max-width 720
reels auto-edit ./raw-clips --out ./work/ep01 --concept illustrated-explainer --title "3 BƯỚC GỌN" --capcut
reels split-podcast podcast.mp4 --start 12 --end 48 --layout split-2face --style hormozi --out ./work/pod.mp4
```

---

## 3. Kiến Trúc 25 Mô-Đun Plugin (0 Dependency Ngoài)

```text
engine/modules/
  env, hosts, batch             Môi trường, khóa 0600, MCP 46 tool, VPS SSH, chạy lô 1..4 luồng
  media, speech, audio          Nạp liệu, B-roll CC0, redact, TTS/STT, viral-score, DSP nhạc & 7 SFX, mix
  video, scenes, quality        Compose, split-podcast, phụ đề ASS/rsvg-convert Việt có dấu, motion-render 30/60fps Chromium, QC, deliver
  ai-gen, concepts, capcut      Storyboard, ảnh/video đa model, 8 concepts, auto-edit, xuất CapCut
  postprod, script-qa           cut-silence, audio-enhance, mobile-copy, kiểm kịch bản Việt vi-script
  talking-head                  talking-head (jump-cut + zoom 1.12x luân phiên + 55/45 + 4 bộ màu SDR)
  livestream                    highlight-peaks (bắt đỉnh âm thanh), split-gta (9:16), atomize (1->N shorts)
  hybrid-kit                    hooks (10 Hook A/B + lịch 7 ngày), marketing-kit (18 mẫu ngành), remotion-bridge
  vault                         Kho khóa AES-256-GCM + xoay slot, BudgetGuard, Cost Ledger, Secret-Guard Scanner
  studio-ops                    Brand Kit, Character Consistency 4 góc, Blueprint tái dùng, batch-resume checkpoint
  multiformat                   export-multi (5 tỷ lệ + ZIP/CapCut), insert-broll khớp câu thoại, safe-cut 0.85
  fx-studio                     132 thẻ FX (7 nhóm), 50 phong cách Art/Explainer, theme-swap Zero-Token (0 LLM token)
  pipelines                     product-video, doc-video (<source_data>), screen-edit (boxblur), podcast-viz, dub, channel, score, ai-host
  tonal-sfx                     detect-key (24 cung nhạc + BPM), tonal-synth (10 Tonal DSP), tonal-auto (80% waveform + 20% visual)
  agent-bridge                  agent status/bind/dispatch (shell: false) tích hợp native Antigravity, Codex, Claude Code
  workbench                     Local Studio 17 xưởng trên 127.0.0.1 + /api/theme-swap (0 token) + /api/agent-dispatch
```

---

## 4. Kiểm Thử & Giấy Phép

```bash
npm test              # Kiểm thử thực tế toàn bộ 25 mô-đun với FFmpeg (0 dependency ngoài)
npm run test:mutants  # Cổng kiểm định 4 đột biến độc lập
reels secret-scan . --fail-on-hit
```

Phát hành tự do theo giấy phép **MIT** — xem [LICENSE](LICENSE) và [NOTICE](NOTICE).
