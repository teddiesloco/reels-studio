---
name: reels-studio
description: Open-source MIT modular AI-agent video studio (Node.js >= 20 ESM, zero deps, CLI + MCP stdio) with 15 plugins: cut-silence, studio voice enhance, mobile-copy, VI script QA, bounded batch, Podcast 2-Face Shorts, 8 viral concepts, 1-command auto-edit, multi-model AI image/video, DSP music/SFX, -14 LUFS, QC, CapCut export, Local Studio & VPS offload.
---

# Reels Studio v2.2 — Xưởng Dựng Video AI-Native (MIT)

Studio dựng video MIT thuần Node.js >= 20 + FFmpeg (15 plugin, 0 dep ngoài, 0 watermark, 0 paywall) cho **Claude Code, Codex, Antigravity, DSH**. Dùng lệnh `reels` (hoặc `reels-studio`); mặc định xuất 1 dòng JSON gọn (`--pretty` để dễ đọc).

## 0. Chế Độ Đạo Diễn Tự Động (Bắt Buộc)
- Người dùng nói tự nhiên (*"cắt khoảng lặng rồi lọc giọng"*, *"dựng reel từ thư mục này"*, *"cắt podcast 2 mặt"*) → **agent TỰ CHẠY CLI/MCP**, không bắt copy-paste lệnh.
- Luôn khóa: (1) Hook chữ ≤ 8 chữ nửa trên đọc rõ khi tắt tiếng, (2) 1 điểm kéo `Sends/Reach`, (3) Chạy `vi-script` kiểm kịch bản Việt trước khi thu, (4) Đúng vùng an toàn 9:16 (`safe-zones`), (5) Soi lưới 12 khung hoặc `reels studio` (phím `Space`, `←/→`, `P` ghim `/fix`). Xem `docs/DIRECTING.md`, `DESIGN.md` & `PLAYBOOK.md`.

## 1. Setup, MCP & Khóa API
- `reels doctor --json` · `reels setup --target all` · `reels plugins ls` (15 mô-đun)
- `reels mcp serve` (JSON-RPC 2.0 stdio, 15 tools) · `reels mcp register --host all`
- Lưu key `0600` (CẤM truyền argv/chat): `REELS_STUDIO_KEY_VALUE="$K" reels keys set OPENAI_API_KEY`

## 2. Hậu Kỳ Nhanh, Kiểm Kịch Bản Việt & Chạy Lô (v2.2)
- **Cắt khoảng lặng:** `reels cut-silence talk.mp4 --out tight.mp4 --noise -35 --min-silence 0.45 --pad 0.08`
- **Lọc giọng phòng thu (`podcast`|`voiceover`|`bright`, 2-pass `-14 LUFS`):** `reels audio-enhance vo.mp4 --out clean.mp4 --preset podcast --lufs -14`
- **Bản gọn Zalo/Telegram (`<= 20 MB`, `+faststart`):** `reels mobile-copy final.mp4 --out zalo.mp4 --max-mb 20 --max-width 720`
- **Kiểm kịch bản tiếng Việt (0–100 điểm, hook/câu dài/rủi ro claim):** `reels vi-script --text @script.txt --target-sec 45`
- **Chạy lô an toàn RAM (`concurrency 1..4`):** `reels batch --manifest batch.json --concurrency 2 [--dry-run]`

## 3. 8 Concept Viral, Auto-Edit 1 Lệnh, AI Đa Model & CapCut
- **Concepts & Auto-Edit:** `reels concept ls` · `reels concept scaffold receipt-story --topic "Chủ đề" --out ./work/ep01 --lang vi` · `reels auto-edit ./clips --out ./work/auto --concept illustrated-explainer --title "3 BƯỚC GỌN" --bpm 116 --duration 12 --capcut`
- **CapCut Export:** `reels capcut export --plan timeline.json --out ./work/capcut-draft --name "Ep01" --aspect 9:16`
- **AI Đa Model:** `reels storyboard --topic "Chủ đề" --out ./work/sb --scenes 5 --lang vi` · `reels image ls|create` (`pollinations` free, `openai-compat`, `gemini`, `fal`, `openrouter`) · `reels video-ai ls|create` (`veo`, `fal`, `openrouter`, `openai-compat`)

## 4. Lõi Media, DSP Audio, Podcast 2 Mặt, QC & Local Studio
- **Media & Audio:** `fetch` · `inspect` · `broll` · `redact apply|mark-clean|gate` · `tts` · `transcribe` · `viral-score` · `synth bed|sfx` · `mix`
- **Video & QC:** `split-podcast` (`split-2face`, `hormozi`) · `compose` · `sub` · `safe-zones` · `render` · `motion-init` · `check --lufs -14 --size 1080x1920` · `review stamp|status` · `deliver`
- **Local Studio & VPS:** `reels studio --project ./work --port 7717` (`127.0.0.1` + token, có lưới Safe-Zone 9:16 & thanh Pin Scrubber) · `reels remote --host vps-cloud --cmd "..."`

## 5. Quy Tắc Bất Biến
- Cấm ghi đè tệp nguồn/symlink/hardlink (`E-reels-studio-005`), cấm `watermark: true` (`E-reels-studio-003`), cấm self-review (`author == reviewer` → `E-reels-studio-003`).
