---
name: reels-studio
description: Open-source MIT AI-agent video studio v4.2 (Node.js >= 20 ESM, zero deps, CLI + MCP stdio): 42 plugins, 125 CLI, 109 MCP tools, hard-gated edit-flow, 19 Craft Guides, Style Profile, 6 Builder Kits, Filmstrip/Audio-Levels/Keep-Windows/Speed-Ramp, 18-Platform Compressor, Ad Variants, Viral Lab, Omni-Assemble, Code-Cinema & VieNeu 48kHz TTS.
---

# Reels Studio v4.2 (kế thừa Reels Studio v3.3) — Xưởng Dựng Video & Code-Cinema AI-Native (MIT)

Studio Node.js >= 20 + FFmpeg (**42 plugin, 125 CLI, 109 MCP**, 0 dep ngoài, 0 watermark, 0 paywall) cho **6 AI Host (Claude Code, Codex, Antigravity, Cursor, OpenCode, VS Code) + CLI**. Mặc định xuất JSON 1 dòng (`--pretty` để đọc).

## 0. Giao Thức AI Co-Pilot & Quy Trình Khóa Cổng (BẮT BUỘC)
- **Bước 0:** Chạy `node bin/reels-studio.mjs doctor --pretty` (`reels_studio_doctor`). Thiếu công cụ (`ffmpeg`, `ffprobe`, `rsvg-convert`, `python3`, `whisper`, `vieneu`) thì giải thích tiếng Việt (**thiếu gì · dùng làm gì · dung lượng · miễn phí 100%**), xin phép 1 câu rồi tự cài và kiểm XANH.
- **Kho tri thức nạp theo yêu cầu (`reels guide` / `reels_guide`):** Đọc `reels guide show workflow`, `reels guide show editing`, `reels guide show ad-creative`, `reels guide show design-pool` hoặc `reels guide ls` (19 cẩm nang) thay vì đoán quy chuẩn.
- **Edit-Flow khóa cổng (`reels edit-flow` / `reels_edit_flow`):** `filmstrip` + `audio-levels` + `style-profile get` → `start-brief` → `submit-brief` (`edit`/`ad`) → `submit-plan` → `[approve]` → `assemble` / `keep-windows` → `review-join` → **Chặng 5** (`check` `-14 LUFS`, `TP <= -1.5 dBTP`, `compress-target`, bàn giao). Hỗ trợ `checkpoint`/`restore`/`undo`/`redo`.

## 1. Mũi Nhọn v4.2 (Agent Workflow, Builder Kits, Delivery & Paid-Social Ads)
- **Craft Library & Style Profile (0 Paywall):** `reels guide ls|show|search [topic]` (19 cẩm nang + `design-pool` có cấu trúc) · `reels style-profile get|set|reset [--scope project|global]` (lưu brand kit, font, bảng màu, hook thắng không giới hạn dự án).
- **6 Vai Trò Builder (`builder-kit`):** `reels builder-kit ls|plan <product-managers|developers|designers|founders|vibe-coders|growth-marketers> [--out-dir DIR]`.
- **Thị Giác/Thính Giác Agent & Cắt Theo Văn Bản:** `reels filmstrip <video> --out strip.jpg --dedup` · `reels audio-levels <media>` · `reels keep-windows <video> --windows "0.5-4,7-11" --policy keep|cut [--transcript file]` · `reels review-join <video> --at 3.5 --out-dir ./j` · `reels speed-ramp <video> --segments "0-2:1,2-6:4" --keep-pitch`.
- **18 Nền Tảng, Nén Đúng Trần MB & Biến Thể Quảng Cáo:** `reels platform-limits [github|discord|gmail|whatsapp|appstore-iphone|...]` · `reels compress-target <video> --platform github --out out.mp4` (`mp4|webm|mov`, auto 2-pass) · `reels ad-variants --brand X --offer Y --out-dir ./ads --count 5` (5 cấu trúc collage khác hẳn nhau + `variants-board.html` + kiểm vùng an toàn 14%/25%).

## 2. Code-Cinema, 25 Mẫu Restyle, 3D & Quy Tắc Bất Biến
- **Code-Cinema & fframes:** `reels fframes`, `reels code-video`, `reels code-card`, `reels ffmpeg-viral` (12 filtergraphs + `xfade-chain`).
- **Quickstart, Doc/URL → MP4 & TTS 0 Rè:** `reels quick`, `reels prompts`, `reels template ls|render|restyle` (25 mẫu), `reels doc-video`, `reels lip-sync`, `reels video-ai`, `reels upscale`, `reels autoclip-vn` (`reels.db` WAL + CapCut Draft), VieNeu/Gemini 48kHz (`pure_linear_gain`, `TP <= -1.5 dBTP`), `reels studio --port 7717`.
- **3D, Gemini Parallax & Bảo mật:** `director3d`, `papercraft`, `nano-banana-parallax` (`/nano` 4K 2.5D Gemini), `map-route`, `footage-edit`, `tonal-auto`, `fx`, `vault`, `secret-scan . --fail-on-hit`. Cấm ghi đè nguồn/symlink (`E-reels-studio-005`), cấm `watermark: true` & secret qua argv (`E-reels-studio-003`).
