---
name: reels-studio
description: Open-source MIT modular AI-agent video studio (Node.js >= 20 ESM, zero deps, CLI + MCP stdio) with 18 plugins: Talking-Head punch-zoom/LUT, Livestream & GTA Split-Screen Shorts, 10 A/B Hooks & Remotion/HyperFrames bridge, cut-silence, voice enhance, VI script QA, 8 viral concepts, auto-edit, multi-model AI, DSP, -14 LUFS, CapCut, Local Studio (12 workspaces) & VPS offload.
---

# Reels Studio v2.4 — Xưởng Dựng Video AI-Native (MIT)

Studio dựng video MIT thuần Node.js >= 20 + FFmpeg (**18 plugin, 44 lệnh CLI, 19 tool MCP**, 0 dep ngoài, 0 watermark, 0 paywall) cho **Claude Code, Codex, Antigravity, DSH**. Dùng lệnh `reels` (hoặc `reels-studio`); mặc định xuất 1 dòng JSON gọn (`--pretty` để đọc).

## 0. Chế Độ Đạo Diễn Tự Động (Bắt Buộc)
- Người dùng nói tự nhiên (*"dựng talking-head zoom 1.12x"*, *"cắt livestream ghép nền GTA 9:16"*, *"viết 10 hook 3s và xuất Remotion"*) → **agent TỰ CHẠY CLI/MCP**, không bắt copy-paste lệnh.
- Luôn khóa: (1) Hook `≤ 8–12` chữ đọc gọn `≤ 3s` (chuẩn 3C: Casual/Concrete/Contrary), (2) Kiểm `vi-script` trước khi thu, (3) Bảo vệ vùng an toàn 9:16 (`safe-zones`), (4) Soi lưới 12 khung hoặc mở `reels studio` (12 xưởng, `⌘K`, Safe-Zone, Pin `/fix`). Xem `docs/DIRECTING.md`, `docs/DEEP-RESEARCH-VIDEO-ECOSYSTEM.md` & `PLAYBOOK.md`.

## 1. Talking-Head Pro, Livestream/GTA Shorts & Hybrid Remotion (v2.4)
- **Talking-Head Pro (jump-cut + zoom 1.12x + 4 bộ màu SDR):** `reels talking-head talk.mp4 --out out.mp4 --mode punch|split-top-card|pip --punch-zoom 1.12 --lut crisp --hook "3 BƯỚC GỌN"`
- **Livestream & GTA Split-Screen 9:16:** `reels highlight-peaks live.mp4 --top 3 --clip-sec 30 --out peaks.json` · `reels split-gta live.mp4 --bottom gta.mp4 --top-crop facecam-tl --ratio 50/50 --out short.mp4` · `reels atomize live.mp4 --out-dir ./shorts --top 3 --layout gta`
- **Marketing Hooks, 6 Mẫu Ngành & Remotion/HyperFrames Bridge:** `reels hooks --topic "Chủ đề" --niche "ngành"` (10 Hook A/B + lịch 7 ngày 40/30/20/10) · `reels marketing-kit ls|scaffold bds-review --topic "..." --out ./work/mkt` · `reels remotion-bridge --plan timeline.json --out ./work/motion --format remotion|hyperframes`

## 2. Hậu Kỳ Nhanh, Kiểm Kịch Bản Việt & Chạy Lô (v2.2)
- `reels cut-silence talk.mp4 --out tight.mp4 --noise -35 --min-silence 0.45`
- `reels audio-enhance vo.mp4 --out clean.mp4 --preset podcast|voiceover|bright --lufs -14`
- `reels mobile-copy final.mp4 --out zalo.mp4 --max-mb 20 --max-width 720`
- `reels vi-script --text @script.txt --target-sec 45` · `reels batch --manifest batch.json --concurrency 2 [--dry-run]`

## 3. 8 Concept Viral, Auto-Edit, AI Đa Model, Podcast 2 Mặt & CapCut
- `reels concept ls|scaffold` · `reels auto-edit ./clips --out ./work/ep01 --concept illustrated-explainer --title "3 BƯỚC" --capcut` · `reels capcut export --plan timeline.json --out ./work/capcut`
- `reels storyboard --topic "..." --out ./work/sb --scenes 5 --lang vi` · `reels image ls|create` (`pollinations` free, `openai-compat`, `gemini`, `fal`, `openrouter`) · `reels video-ai ls|create` (`veo`, `fal`, `openrouter`, `openai-compat`)
- `reels split-podcast raw.mp4 --out short.mp4 --layout split-2face --subs sub.srt --style hormozi`

## 4. Lõi Media, DSP, QC, Local Studio (12 Xưởng) & VPS
- `fetch`, `inspect`, `broll`, `redact`, `tts`, `transcribe`, `viral-score`, `synth bed|sfx`, `mix`, `compose`, `sub`, `safe-zones`, `render`, `check`, `review`, `deliver`
- `reels studio --project ./work --port 7717` (`127.0.0.1` + token, 12 xưởng chạy thật, 6 màu nhấn, Sáng/Tối, `⌘K`) · `reels remote --host vps-cloud --cmd "..."` · `reels mcp serve` (19 tools) · `reels keys set` (`0600`, cấm argv)

## 5. Quy Tắc Bất Biến
- Cấm ghi đè tệp nguồn/symlink/hardlink (`E-reels-studio-005`), cấm `watermark: true` (`E-reels-studio-003`), cấm self-review (`E-reels-studio-003`).
