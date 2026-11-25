---
name: reels-studio
description: Open-source MIT modular AI-agent video studio (Node.js >= 20 ESM, zero deps, CLI + MCP stdio) with 12 plugins: Podcast 2-Face Shorts, 8 viral concepts & 1-command auto-edit, multi-model AI image/video/storyboard, offline DSP music/SFX, 2-pass -14 LUFS, deep QC, SHA-256 review gates, CapCut export, Local Studio & VPS offload.
---

# Reels Studio v2.1 — Xưởng Dựng Video AI-Native (MIT)

Studio dựng video MIT chạy thuần Node.js >= 20 + FFmpeg (12 plugin, 0 dep ngoài, 0 watermark, 0 paywall) cho **Claude Code, Codex, Antigravity, DSH**. Dùng lệnh `reels` (hoặc `reels-studio`); mặc định xuất 1 dòng JSON gọn (`--pretty` để dễ đọc).

## 0. Chế Độ Đạo Diễn Tự Động (Bắt Buộc)
- Người dùng nói tự nhiên (*"dựng reel từ thư mục này"*, *"cắt podcast 2 mặt"*, *"sửa cảnh 3 nhanh hơn"*) → **agent TỰ CHẠY CLI/MCP**, không bắt người dùng copy-paste lệnh.
- Luôn khóa: (1) Hook chữ ≤ 8 chữ nửa trên đọc rõ khi tắt tiếng, (2) 1 điểm khiến người xem gửi cho bạn (`Sends/Reach`), (3) Đúng vùng an toàn 9:16 (`safe-zones`), (4) Soi lưới 12 khung `contact-sheet.jpg` hoặc mở `reels studio` ghim nhận xét `/fix`. Xem `docs/DIRECTING.md` & `PLAYBOOK.md`.

## 1. Setup, MCP & Khóa API
- `reels doctor --json` · `reels setup --target all` · `reels plugins ls`
- `reels mcp serve` (JSON-RPC 2.0 stdio, 12 tools) · `reels mcp register --host all`
- Lưu key `0600` (CẤM truyền argv/chat): `REELS_STUDIO_KEY_VALUE="$K" reels keys set OPENAI_API_KEY`

## 2. 8 Concept Viral, Auto-Edit 1 Lệnh & CapCut (v2.1)
- **Concepts:** `reels concept ls` · `reels concept scaffold receipt-story --topic "Chủ đề" --out ./work/ep01 --lang vi`
- **Auto-Edit (0 API key):** `reels auto-edit ./clips --out ./work/auto --concept illustrated-explainer --title "3 BƯỚC GỌN" --bpm 116 --duration 12 --capcut` (DSP bed/SFX → `-14 LUFS` → `deliver` 12 khung → `check` QC → CapCut draft)
- **CapCut Export:** `reels capcut export --plan timeline.json --out ./work/capcut-draft --name "Ep01" --aspect 9:16`

## 3. Tạo Ảnh/Video AI Đa Model & Storyboard (v2.1)
- `reels storyboard --topic "Chủ đề" --out ./work/sb --scenes 5 --aspect 9:16 --lang vi`
- **Ảnh (`pollinations` free, `openai-compat`, `gemini`, `fal`, `openrouter`):** `reels image ls` · `reels image create --prompt "..." --out plate.png --provider auto --aspect 9:16 [--dry-run]`
- **Video (`veo`, `fal`, `openrouter`, `openai-compat`):** `reels video-ai ls` · `reels video-ai create --prompt "..." --out clip.mp4 --provider veo --duration 5 [--dry-run]`

## 4. Lõi Media, DSP Audio, Podcast 2 Mặt, QC & Studio
- **Media:** `fetch <src> --out <dir>` · `inspect <vid>` · `broll "<q>" --source wikimedia --download <dir>` · `redact apply|mark-clean|gate`
- **Audio:** `tts --text @script.txt --out vo.mp3` · `transcribe <vid> --out <dir>` · `viral-score transcript.json` · `synth bed|sfx` · `mix --plan mix.json --out master.wav`
- **Video:** `split-podcast raw.mp4 --out short.mp4 --layout split-2face --subs sub.srt --style hormozi` · `compose --plan timeline.json --out cut.mp4` · `sub` · `safe-zones` · `render scene.html` · `motion-init`
- **QC/Studio/VPS:** `check cut.mp4 --lufs -14 --size 1080x1920` · `review stamp|status --project <dir>` · `deliver cut.mp4 --out final.mp4` · `studio --project ./work --port 7717` (`127.0.0.1` + token) · `remote --host vps-cloud --cmd "..."`

## 5. Quy Tắc Bất Biến
- Cấm ghi đè tệp nguồn/symlink/hardlink (`E-reels-studio-005`), cấm `watermark: true` (`E-reels-studio-003`), cấm self-review (`author == reviewer` → `E-reels-studio-003`).
