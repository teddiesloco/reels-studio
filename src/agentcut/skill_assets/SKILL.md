---
name: agentcut
description: "Open-source CLI video editing studio for AI agents (Claude Code, Codex, Antigravity, DSH): viral podcast 2-face split-screen Shorts, raw footage ingest, free B-roll, Vietnamese/English voiceover, karaoke captions, Remotion motion overlays, QC contact sheets, and remote VPS rendering."
---

# AgentCut — Autonomous Video Studio Skill

Use the `agentcut` CLI (MIT, zero-watermark, JSON-first stdout) instead of writing fragile raw FFmpeg commands. Every command prints one clean JSON object and never overwrites source media.

## 1. Environment Check
```bash
agentcut doctor
```
Confirm `ffmpeg` + `ffprobe` are present. On 8 GB laptops doing batch renders, offload heavy jobs with `agentcut remote --host <vps> --upload <input> --cmd "<subcmd>" --pull <out>`.

## 2. Core Workflows

### A. Long Podcast / Viral Video -> 2-Face Split-Screen 9:16 Shorts
1. Ingest video file or URL:
   ```bash
   agentcut ingest "<video_or_url>" --out ./work
   ```
2. Transcribe (Whisper local or existing `.srt`):
   ```bash
   agentcut transcribe ./work/video.mp4 --out ./work --model /path/to/ggml-base.bin
   # or: agentcut transcribe ./work/video.mp4 --out ./work --srt-in ./captions.srt
   ```
3. Pre-rank viral moments, then refine cut timestamps yourself using `transcript.json`:
   ```bash
   agentcut viral-score ./work/transcript.json --out ./work/candidates.json --top 3 --min-sec 20 --max-sec 55
   ```
4. Render 2-speaker top/bottom 9:16 Short with face tracking + center-seam karaoke captions + hook title:
   ```bash
   agentcut split-podcast ./work/video.mp4 --start 12.0 --end 47.0 \
     --layout split-2face --subs ./work/transcript.srt --style hormozi \
     --title "WHY 90% FAIL" --out ./out/short_01.mp4
   ```

### B. Raw Footage / Brief -> Free B-Roll + Voiceover + Subtitles + Compose
1. Pull free royalty-free B-roll (Wikimedia works with 0 keys; set `PEXELS_API_KEY` / `PIXABAY_API_KEY` for vertical HD):
   ```bash
   agentcut broll "minimalist coffee shop workspace" --orientation portrait --limit 4 --download ./work/broll
   ```
2. Generate free voiceover + synced `.srt` (Vietnamese or English):
   ```bash
   agentcut voice --text "3 sai lầm khiến video ngắn không ai xem..." \
     --voice vi-VN-HoaiMyNeural --out ./work/voice.mp3
   ```
3. Write `work/edit-plan.json` (`clips[]`, `voiceover`, optional `music`, `subtitles`, `subtitle_style`, `title`, optional transparent `overlay` from Remotion/HyperFrames), then render:
   ```bash
   agentcut compose --plan ./work/edit-plan.json --aspect 9:16 --concept broll-story --out ./out/reel.mp4
   ```

### C. Motion Graphics Overlay (Remotion)
```bash
agentcut remotion-init ./work/motion --template hook-intro
```
Customize `src/MainOverlay.tsx`, render transparent WebM (`npm run render`), and pass `"overlay": "./work/motion/out/overlay.webm"` inside `edit-plan.json`.

## 3. Mandatory Visual QC Gate
Always verify rendered output and inspect the 12-frame contact sheet with your vision tool before delivering:
```bash
agentcut qc ./out/short_01.mp4 --contact-sheet ./out/short_01_qc.jpg
```
Check: both faces framed cleanly, subtitles readable inside safe zone, no black frames, audio present (`-14 LUFS`). See `PLAYBOOK.md` in this skill directory for full JSON schemas and editing concepts.
