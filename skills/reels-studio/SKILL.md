---
name: reels-studio
description: Open-source MIT modular AI-agent video studio (Node.js >= 20 ESM, zero runtime deps, CLI + MCP stdio) for Podcast 2-Face Shorts, offline DSP music/SFX, 2-pass -14 LUFS mastering, deep QC, SHA-256 review gates, Local Studio, and VPS offload.
---

# Reels Studio v2.0 — AI-Agent Video Studio (MIT)

Bộ công cụ dựng video mã nguồn mở MIT chạy thuần Node.js >= 20 + FFmpeg (0 dependency nặng, 0 watermark, 0 paywall) cho **Claude Code, Codex, Antigravity, DSH**. Mọi lệnh mặc định trả 1 dòng JSON gọn (`--pretty` để xem đẹp).

## 1. Setup & MCP (1 lệnh)
- Kiểm tra máy: `reels-studio doctor --json` (hoặc `--remote vps-cloud`).
- Cài skill 4 agent: `reels-studio setup --target all` (hỗ trợ `claude`, `codex`, `antigravity`, `dsh`).
- Khởi chạy MCP stdio (JSON-RPC 2.0): `reels-studio mcp serve` · Tự đăng ký host: `reels-studio mcp register --host all`.
- Lưu khóa API (0600, CẤM truyền qua argv): `REELS_STUDIO_KEY_VALUE="$K" reels-studio keys set PEXELS_API_KEY`.

## 2. Quy Trình Sản Xuất Video Chuẩn
1. **Ingest & Privacy:**
   - `reels-studio fetch <url|file|dir> --out ./work/in`
   - `reels-studio inspect <video> --out-dir ./work/qc`
   - `reels-studio broll "ocean sunset" --source wikimedia --limit 5 --download ./work/broll` (0 API key, tự xuất `credits.json`)
   - `reels-studio redact apply --input raw.mp4 --regions 100,80,220,90 --out clean.mp4 --project ./work` · `reels-studio redact gate --project ./work --files clean.mp4`
2. **Voice, Transcript & Viral Picks:**
   - `reels-studio tts --text @script.txt --out vo.mp3 --voice vi-VN-HoaiMyNeural --dict pron.json`
   - `reels-studio transcribe podcast.mp4 --out ./work/stt [--srt-in sub.srt --script script.txt]`
   - `reels-studio viral-score ./work/stt/transcript.json --top 3 --min-sec 15 --max-sec 60`
3. **Offline DSP Synth & Ducking Mix (0 API key):**
   - `reels-studio synth bed --out bed.wav --duration 30 --bpm 112 --seed hook-01 --key Am`
   - `reels-studio synth sfx --name whoosh --out whoosh.wav --duration 0.6` (`whoosh|pop|riser|boom|chime|click|tick`)
   - `reels-studio mix --plan mix.json --out master.wav` (FFmpeg `sidechaincompress` ducking + cue SFX)
4. **Dựng Video & Podcast 2-Face 9:16:**
   - `reels-studio split-podcast raw.mp4 --out short.mp4 --start 12 --end 45 --layout split-2face --subs sub.srt --style hormozi --title "HOOK"`
   - `reels-studio compose --plan timeline.json --out cut.mp4 --aspect 9:16` (2-pass linear `-14 LUFS`, 0 watermark, tự xuất `.provenance.json`)
   - `reels-studio sub cut.mp4 --srt sub.srt --out subbed.mp4 --style karaoke --position bottom_safe`
5. **HTML Scenes & Safe-Zones:**
   - `reels-studio safe-zones --width 1080 --height 1920 --platform universal --boxes boxes.json`
   - `reels-studio render scene.html --out overlay.png --width 1080 --height 1920` · `reels-studio motion-init ./overlay`
6. **Deep QC, Review Gates & Delivery:**
   - `reels-studio check cut.mp4 --lufs -14 --size 1080x1920 --fps 30` -> `verdict: ready | look | not_ready`
   - `reels-studio review stamp --project ./work --gate B --author editor --reviewer lead --files cut.mp4` (tự chuyển `stale` khi SHA-256 đổi)
   - `reels-studio deliver cut.mp4 --out final.mp4 --max-mb 25` (2-pass `-14 LUFS` + lưới 12 khung `contact-sheet.jpg`)
7. **Local Review Studio & Cloud VPS Offload:**
   - `reels-studio studio --project ./work --port 7717` (chỉ bind `127.0.0.1` + token phiên + kiểm `Host`/`Origin`)
   - `reels-studio remote --host vps-cloud --upload raw.mp4 --cmd "split-podcast raw.mp4 --out short.mp4" --pull short.mp4 --pull-dir ./out`

## 3. Quy Tắc Bất Biến
- Không bao giờ ghi đè tệp nguồn (kiểm cả symlink/hardlink -> `E-reels-studio-005`).
- Không watermark (`watermark: true` -> `E-reels-studio-003`), không self-review (`author == reviewer` -> `E-reels-studio-003`).
- Chi tiết công thức từng luồng xem `PLAYBOOK.md` (hoặc MCP resource `reels-studio://skill/PLAYBOOK.md`).
