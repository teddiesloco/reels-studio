---
name: reels-studio
description: Open-source MIT modular AI-agent video studio (Node.js >= 20 ESM, zero deps, CLI + MCP stdio) with 12 plugins: Podcast 2-Face Shorts, 8 viral concepts & 1-command auto-edit, multi-model AI image/video/storyboard, offline DSP music/SFX, 2-pass -14 LUFS, deep QC, SHA-256 review gates, CapCut export, Local Studio & VPS offload.
---

# Reels Studio v2.1 — AI-Agent Video Studio (MIT)

Studio dựng video mã nguồn mở MIT chạy thuần Node.js >= 20 + FFmpeg (12 plugin, 0 dependency ngoài, 0 watermark, 0 paywall) cho **Claude Code, Codex, Antigravity, DSH**. Mọi lệnh mặc định trả 1 dòng JSON gọn (`--pretty` để xem đẹp).

## 1. Setup, MCP & Keys
- `reels-studio doctor --json` · `reels-studio setup --target all` · `reels-studio plugins ls`
- `reels-studio mcp serve` (JSON-RPC 2.0 stdio, 12 tools) · `reels-studio mcp register --host all`
- Lưu key 0600 (CẤM truyền qua argv): `REELS_STUDIO_KEY_VALUE="$K" reels-studio keys set OPENAI_API_KEY`

## 2. Viral Concepts, Auto-Edit & CapCut Export (v2.1)
- **8 Viral Concepts:** `reels-studio concept ls` · `reels-studio concept scaffold dictionary-series --topic "AI Agent" --out ./work/ep01 --episode 1 --lang vi`
- **1-Command Auto-Edit (0 API key):** `reels-studio auto-edit ./clips --out ./work/auto --concept illustrated-explainer --title "3 BUOC GON" --bpm 116 --duration 12 --capcut` (tự sinh DSP bed/SFX -> dựng -14 LUFS -> `deliver` 12-khung -> `check` QC -> xuất CapCut draft)
- **CapCut Desktop Export:** `reels-studio capcut export --plan timeline.json --out ./work/capcut-draft --name "Ep01" --aspect 9:16`

## 3. Multi-Model AI Image, Video & Storyboard (v2.1)
- **Storyboard:** `reels-studio storyboard --topic "AI Automation" --out ./work/sb --scenes 5 --aspect 9:16 --lang vi`
- **AI Image (`pollinations` free 0-key, `openai-compat`, `gemini`, `fal`, `openrouter`):**
  `reels-studio image ls` · `reels-studio image create --prompt "..." --out plate.png --provider auto --aspect 9:16 [--dry-run]`
- **AI Video (`veo`, `fal`, `openrouter`, `openai-compat`):**
  `reels-studio video-ai ls` · `reels-studio video-ai create --prompt "..." --out clip.mp4 --provider veo --duration 5 [--dry-run]`

## 4. Core Media, DSP Audio, Podcast, QC & Studio
- **Ingest/Privacy:** `fetch <src> --out <dir>` · `inspect <vid>` · `broll "<q>" --source wikimedia --download <dir>` · `redact apply|mark-clean|gate`
- **Speech/Audio:** `tts --text @script.txt --out vo.mp3` · `transcribe <vid> --out <dir>` · `viral-score transcript.json` · `synth bed|sfx` · `mix --plan mix.json --out master.wav`
- **Video/Scenes:** `split-podcast raw.mp4 --out short.mp4 --layout split-2face --subs sub.srt --style hormozi` · `compose --plan timeline.json --out cut.mp4` · `sub` · `safe-zones` · `render scene.html` · `motion-init`
- **QC/Review/Deliver:** `check cut.mp4 --lufs -14 --size 1080x1920` · `review stamp|status --project <dir>` (SHA-256 `stale`) · `deliver cut.mp4 --out final.mp4`
- **Studio/VPS:** `studio --project ./work --port 7717` (`127.0.0.1` + token) · `remote --host vps-cloud --cmd "..."`

## 5. Quy Tắc Bất Biến
- Cấm ghi đè tệp nguồn / symlink / hardlink (`E-reels-studio-005`), cấm `watermark: true` (`E-reels-studio-003`), cấm self-review (`author == reviewer` -> `E-reels-studio-003`). Chi tiết xem `PLAYBOOK.md`.
