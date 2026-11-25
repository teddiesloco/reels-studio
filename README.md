# AgentCut — Open-Source Multi-Agent Video Production CLI (MIT)

Turn **Claude Code**, **Codex**, **Antigravity (Orca AGY)**, or **DeepSeek Harness** into a full autonomous video editing room — running locally on Mac/Linux or offloaded to a Cloud VPS. Zero watermarks, zero token bloat (~0 standing tokens), 100% open-source MIT.

## Features
- **Viral Podcast 2-Face Split-Screen (`split-podcast`)**: Converts horizontal 2-speaker podcasts into vertical `1080x1920` Shorts (Speaker 1 top `1080x960`, Speaker 2 bottom `1080x960`) with lightweight OpenCV face tracking, center-seam karaoke captions, hook banner, and `-14 LUFS` audio.
- **Raw Footage Ingest & Viral Scoring (`ingest`, `transcribe`, `viral-score`)**: Scans footage folders or downloads URLs (`yt-dlp`), detects silences, transcribes locally (`whisper-cli` or `.srt`), and pre-ranks viral clip windows for your AI agent to brainstorm.
- **Free B-Roll + Free Voiceover + Subtitles (`broll`, `voice`, `sub`)**: Pulls CC0/royalty-free footage (Wikimedia Commons 0-key, optional Pexels/Pixabay free keys), synthesizes Vietnamese/English voiceovers (`edge-tts` / `say` / `espeak-ng`) with synced `.srt`, and burns `karaoke`, `hormozi`, `editorial`, or `clean` captions.
- **Multi-Clip Composer + Remotion Motion (`compose`, `remotion-init`, `qc`)**: Renders `edit-plan.json` with automatic music ducking, transparent Remotion/HyperFrames motion overlays, `.provenance.json` sidecars, and 12-frame visual QC contact sheets.
- **One-Command Multi-Agent Skill Installer (`install-skills`)**: Installs `SKILL.md` + `PLAYBOOK.md` into **Claude Code**, **Codex**, **Antigravity**, and **DSH** in one shot.
- **Cloud VPS Offload (`remote`)**: Offloads heavy renders/transcriptions to any Linux VPS over SSH/SCP so 8 GB laptops stay cool and snappy.

## Quick Start

```bash
# 1. Install CLI (editable or via uv tool)
uv tool install -e .

# 2. Check environment (ffmpeg, opencv, edge-tts, yt-dlp, whisper-cli, node)
agentcut doctor

# 3. Attach AgentCut skill to Claude Code, Codex, Antigravity & DSH
agentcut install-skills --target all
```

## Example Commands

```bash
# Viral 2-face podcast Short (top/bottom split + karaoke captions + hook)
agentcut split-podcast podcast.mp4 --start 10 --end 45 \
  --layout split-2face --subs podcast.srt --style hormozi \
  --title "3 BI MAT AI AGENT" --out short.mp4

# Visual QC + 12-frame contact sheet
agentcut qc short.mp4 --contact-sheet short_qc.jpg

# Free Vietnamese voiceover + synced subtitles
agentcut voice --text "Chào mừng đến với phòng dựng video tự động!" \
  --voice vi-VN-HoaiMyNeural --out voice.mp3

# Scaffold Remotion motion overlay for Gemini / Claude / Codex
agentcut remotion-init ./motion --template hook-intro

# Run heavy job on remote Linux VPS
agentcut remote --host vps-cloud --upload podcast.mp4 \
  --cmd "split-podcast podcast.mp4 --start 0 --end 30 --out short.mp4" \
  --pull short.mp4 --pull-dir ./out
```

## License
MIT — free to use, modify, and share.
