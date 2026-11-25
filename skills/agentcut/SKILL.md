---
name: agentcut
description: Open-source MIT modular AI-agent video studio (Node.js >= 20 ESM, zero runtime deps, CLI + MCP stdio) for Podcast 2-Face Shorts, offline DSP music/SFX, 2-pass -14 LUFS mastering, deep QC, SHA-256 review gates, Local Studio, and VPS offload.
---

# AgentCut v2.0 — AI-Agent Video Studio (MIT)

Bộ công cụ dựng video mã nguồn mở MIT chạy thuần Node.js >= 20 + FFmpeg (0 dependency nặng, 0 watermark, 0 paywall) cho **Claude Code, Codex, Antigravity, DSH**. Mọi lệnh mặc định trả 1 dòng JSON gọn (`--pretty` để xem đẹp).

## 1. Setup & MCP (1 lệnh)
- Kiểm tra máy: `agentcut doctor --json` (hoặc `--remote vps-cloud`).
- Cài skill 4 agent: `agentcut setup --target all` (hỗ trợ `claude`, `codex`, `antigravity`, `dsh`).
- Khởi chạy MCP stdio (JSON-RPC 2.0): `agentcut mcp serve` · Tự đăng ký host: `agentcut mcp register --host all`.
- Lưu khóa API (0600, CẤM truyền qua argv): `AGENTCUT_KEY_VALUE="$K" agentcut keys set PEXELS_API_KEY`.

## 2. Quy Trình Sản Xuất Video Chuẩn
1. **Ingest & Privacy:**
   - `agentcut fetch <url|file|dir> --out ./work/in`
   - `agentcut inspect <video> --out-dir ./work/qc`
   - `agentcut broll "ocean sunset" --source wikimedia --limit 5 --download ./work/broll` (0 API key, tự xuất `credits.json`)
   - `agentcut redact apply --input raw.mp4 --regions 100,80,220,90 --out clean.mp4 --project ./work` · `agentcut redact gate --project ./work --files clean.mp4`
2. **Voice, Transcript & Viral Picks:**
   - `agentcut tts --text @script.txt --out vo.mp3 --voice vi-VN-HoaiMyNeural --dict pron.json`
   - `agentcut transcribe podcast.mp4 --out ./work/stt [--srt-in sub.srt --script script.txt]`
   - `agentcut viral-score ./work/stt/transcript.json --top 3 --min-sec 15 --max-sec 60`
3. **Offline DSP Synth & Ducking Mix (0 API key):**
   - `agentcut synth bed --out bed.wav --duration 30 --bpm 112 --seed hook-01 --key Am`
   - `agentcut synth sfx --name whoosh --out whoosh.wav --duration 0.6` (`whoosh|pop|riser|boom|chime|click|tick`)
   - `agentcut mix --plan mix.json --out master.wav` (FFmpeg `sidechaincompress` ducking + cue SFX)
4. **Dựng Video & Podcast 2-Face 9:16:**
   - `agentcut split-podcast raw.mp4 --out short.mp4 --start 12 --end 45 --layout split-2face --subs sub.srt --style hormozi --title "HOOK"`
   - `agentcut compose --plan timeline.json --out cut.mp4 --aspect 9:16` (2-pass linear `-14 LUFS`, 0 watermark, tự xuất `.provenance.json`)
   - `agentcut sub cut.mp4 --srt sub.srt --out subbed.mp4 --style karaoke --position bottom_safe`
5. **HTML Scenes & Safe-Zones:**
   - `agentcut safe-zones --width 1080 --height 1920 --platform universal --boxes boxes.json`
   - `agentcut render scene.html --out overlay.png --width 1080 --height 1920` · `agentcut motion-init ./overlay`
6. **Deep QC, Review Gates & Delivery:**
   - `agentcut check cut.mp4 --lufs -14 --size 1080x1920 --fps 30` -> `verdict: ready | look | not_ready`
   - `agentcut review stamp --project ./work --gate B --author editor --reviewer lead --files cut.mp4` (tự chuyển `stale` khi SHA-256 đổi)
   - `agentcut deliver cut.mp4 --out final.mp4 --max-mb 25` (2-pass `-14 LUFS` + lưới 12 khung `contact-sheet.jpg`)
7. **Local Review Studio & Cloud VPS Offload:**
   - `agentcut studio --project ./work --port 7717` (chỉ bind `127.0.0.1` + token phiên + kiểm `Host`/`Origin`)
   - `agentcut remote --host vps-cloud --upload raw.mp4 --cmd "split-podcast raw.mp4 --out short.mp4" --pull short.mp4 --pull-dir ./out`

## 3. Quy Tắc Bất Biến
- Không bao giờ ghi đè tệp nguồn (kiểm cả symlink/hardlink -> `E-agentcut-v2-005`).
- Không watermark (`watermark: true` -> `E-agentcut-v2-003`), không self-review (`author == reviewer` -> `E-agentcut-v2-003`).
- Chi tiết công thức từng luồng xem `PLAYBOOK.md` (hoặc MCP resource `agentcut://skill/PLAYBOOK.md`).
