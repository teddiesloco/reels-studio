# Reels Studio v2.0 (MIT)

Open-source modular AI-agent video editing studio built on **Node.js >= 20 ESM** and **FFmpeg** — with **zero npm runtime dependencies**, **zero watermarks**, **zero paywalls**, and **zero telemetry**.

Designed for coding agents (**Claude Code, Codex, Antigravity, DSH**) over both **JSON CLI** and **native JSON-RPC 2.0 MCP stdio**.

## Highlights

- **Plugin Kernel (`engine/core/kernel.mjs`):** Dependency-ordered module loader with isolated fault handling and `plugins ls|enable|disable`.
- **Native Zero-Dep MCP Server (`reels-studio mcp serve`):** Exposes video tools and `reels-studio://skill/*` resources over stdio; `reels-studio mcp register --host all` wires Claude Code, Codex, Antigravity, and DSH configs atomically.
- **100% Offline DSP Synthesizer (`reels-studio synth`):** Deterministic 48 kHz stereo PCM music beds (`intro -> build -> break -> drop -> outro` + beat grid JSON) and 7 one-shot SFX (`whoosh`, `pop`, `riser`, `boom`, `chime`, `click`, `tick`) without any external API keys.
- **Podcast 2-Face Vertical Shorts (`reels-studio split-podcast`):** Turns 16:9 podcasts into 1080x1920 top/bottom 2-face Shorts with center-seam ASS subtitles (`karaoke`, `hormozi`, `editorial`, `clean`) and 2-pass linear `-14 LUFS` loudness mastering.
- **Timeline Composer & Sidechain Mix (`reels-studio compose`, `reels-studio mix`):** Ken Burns image animation, transparent overlays (`eof_action=pass`), real FFmpeg `sidechaincompress` ducking, source immutability guards (including symlink & hardlink inode checks), and `.provenance.json`.
- **Deep Read-Only QC & SHA-256 Review Gates (`reels-studio check`, `reels-studio review`, `reels-studio deliver`):** Detects black frames, freeze frames, long silences, audio/video drift, and LUFS drift; tracks `A/B0/B/C` approvals with automatic `stale` detection on 1-byte file changes; exports 12-frame `contact-sheet.jpg`.
- **Hardened Local Review Studio (`reels-studio studio`):** Binds strictly to `127.0.0.1` with constant-time token verification (`crypto.timingSafeEqual`) plus `Host` and `Origin` checks for timestamped comments.
- **Safe VPS Offload (`reels-studio remote`):** Allowlisted SSH/SCP remote worker offload with strict host/path validation and token-level POSIX quoting.

## Requirements

- **Node.js >= 20**
- **FFmpeg & FFprobe** (`brew install ffmpeg` on macOS, `sudo apt-get install -y ffmpeg` on Ubuntu/Debian)
- Optional: `yt-dlp`, `whisper-cli`, `edge-tts`, `espeak-ng`, Headless Chrome/Chromium, OpenSSH

## Quick Start

```bash
# 1. Verify local toolchain
node ./bin/reels-studio.mjs doctor --json

# 2. Install multi-agent skill pack (SKILL.md <= 4096 bytes)
node ./bin/reels-studio.mjs setup --target all

# 3. Synthesize offline music bed + whoosh SFX
node ./bin/reels-studio.mjs synth bed --out bed.wav --duration 12 --bpm 112 --seed demo-01 --key Am
node ./bin/reels-studio.mjs synth sfx --name whoosh --out whoosh.wav --duration 0.6

# 4. Split a 16:9 podcast into a 9:16 2-face Short
node ./bin/reels-studio.mjs split-podcast podcast.mp4 --out short.mp4 --layout split-2face --subs subs.srt --style hormozi

# 5. Run deep QC & deliver final MP4 + 12-frame contact sheet
node ./bin/reels-studio.mjs check short.mp4 --size 1080x1920 --lufs -14
node ./bin/reels-studio.mjs deliver short.mp4 --out final.mp4
```

## Architecture

```text
bin/reels-studio.mjs          CLI entrypoint (compact JSON stdout, exit 0/1/2)
engine/core/              errors, exec (shell:false), paths, config, kernel, mcp-server
engine/modules/           env, hosts, media, speech, audio, video, scenes, quality, workbench
skills/reels-studio/          SKILL.md (<= 4096 bytes) & PLAYBOOK.md
tests/                    End-to-end tests + 3-Mutant Verification Gate
```

## Verification & Testing

```bash
npm test          # Full E2E suite (real FFmpeg/FFprobe, DSP, Studio HTTP, MCP stdio, security guards)
npm run test:mutants  # 3-Mutant Verification Gate (clean pass + 3/3 mutants killed)
```

## License

MIT — see [LICENSE](LICENSE).
