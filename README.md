# Reels Studio v2.1 (MIT)

Open-source modular AI-agent video editing studio built on **Node.js >= 20 ESM** and **FFmpeg** — with **12 cohesive plugins**, **zero npm runtime dependencies**, **zero watermarks**, **zero paywalls**, and **zero telemetry**.

Designed for coding agents (**Claude Code, Codex, Antigravity, DSH**) over both **JSON CLI** and **native JSON-RPC 2.0 MCP stdio**.

## Highlights (v2.1.0)

- **12-Plugin Kernel (`engine/core/kernel.mjs`):** Dependency-ordered module loader with isolated fault handling and `plugins ls|enable|disable`.
- **8 Viral Concepts & 1-Command Auto-Edit (`reels-studio concept`, `reels-studio auto-edit`):** Built-in formats (`podcast-2face`, `text-reel-6s`, `dictionary-series`, `receipt-story`, `three-levels`, `tiny-text-zoom`, `motion-comic`, `illustrated-explainer`) plus 1-command 0-key edit (`DSP bed/SFX -> compose/podcast split -> 2-pass -14 LUFS deliver -> 12-frame contact sheet -> QC -> optional CapCut draft`).
- **Multi-Model AI Image, Video & Storyboard Hub (`reels-studio image`, `video-ai`, `storyboard`):** Swappable adapters with zero lock-in (`pollinations` free 0-key, `openai-compat`, `gemini`/`veo`, `fal`, `openrouter`) and deterministic `storyboard.json` + `character-sheet.json` generation.
- **CapCut Desktop Draft Exporter (`reels-studio capcut export`):** Exports validated `timeline.json` into standards-compliant `draft_content.json` + `draft_meta_info.json` with microsecond tracks, Ken Burns zoom keyframes, and 9:16 safe-zone captions.
- **Native Zero-Dep MCP Server (`reels-studio mcp serve`):** Exposes 12 video tools and `reels-studio://skill/*` resources over stdio; `reels-studio mcp register --host all` wires Claude Code, Codex, Antigravity, and DSH configs atomically.
- **100% Offline DSP Synthesizer (`reels-studio synth`):** Deterministic 48 kHz stereo PCM music beds (`intro -> build -> break -> drop -> outro` + beat grid JSON) and 7 one-shot SFX (`whoosh`, `pop`, `riser`, `boom`, `chime`, `click`, `tick`).
- **Podcast 2-Face Shorts, Deep QC & SHA-256 Review Gates (`split-podcast`, `compose`, `check`, `review`, `deliver`):** Top/bottom 1080x1920 split, 2-pass linear `-14 LUFS`, black/freeze/silence/drift detection, content-addressed `A/B0/B/C` gates, and transactional multi-file publish with rollback.
- **Hardened Local Studio & Safe VPS Offload (`studio`, `remote`):** Strict `127.0.0.1` binding with `timingSafeEqual` token + `Host`/`Origin` validation, plus fail-closed SSH/SCP worker offload.

## Requirements

- **Node.js >= 20**
- **FFmpeg & FFprobe** (`brew install ffmpeg` on macOS, `sudo apt-get install -y ffmpeg` on Ubuntu/Debian)
- Optional: `yt-dlp`, `whisper-cli`, `edge-tts`, `espeak-ng`, Headless Chrome/Chromium, OpenSSH

## Quick Start

```bash
# 1. Verify toolchain & install multi-agent skill pack (SKILL.md <= 4096 bytes)
node ./bin/reels-studio.mjs doctor --json
node ./bin/reels-studio.mjs setup --target all

# 2. 1-command 0-key automated edit + CapCut Desktop draft export
node ./bin/reels-studio.mjs auto-edit ./clips --out ./work/auto --concept illustrated-explainer --title "3 STEPS" --capcut

# 3. Generate deterministic storyboard + preview AI image adapter
node ./bin/reels-studio.mjs storyboard --topic "AI Agents" --out ./work/sb --scenes 5 --lang vi
node ./bin/reels-studio.mjs image create --prompt "Editorial studio frame" --out ./work/p1.png --provider pollinations --dry-run

# 4. Split a 16:9 podcast into a 9:16 2-face Short & run QC
node ./bin/reels-studio.mjs split-podcast podcast.mp4 --out short.mp4 --layout split-2face --subs subs.srt --style hormozi
node ./bin/reels-studio.mjs check short.mp4 --size 1080x1920 --lufs -14
```

## Architecture

```text
bin/reels-studio.mjs      CLI entrypoint (compact JSON stdout, exit 0/1/2)
engine/core/              errors, exec (shell:false), paths (publishTransaction), config, kernel, mcp-server
engine/modules/           env, hosts, media, speech, audio, video, scenes, quality, workbench, ai-gen, concepts, capcut
skills/reels-studio/      SKILL.md (<= 4096 bytes) & PLAYBOOK.md
tests/                    End-to-end tests + 4-Mutant Verification Gate
```

## Verification & Testing

```bash
npm test              # Full E2E suite (real FFmpeg/FFprobe, DSP, Studio HTTP, MCP stdio, v2.1 modules, security guards)
npm run test:mutants  # 4-Mutant Verification Gate (clean pass + 4/4 assertion kills)
```

## License

MIT — see [LICENSE](LICENSE).
