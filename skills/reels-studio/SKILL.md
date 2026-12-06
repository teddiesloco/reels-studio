---
name: reels-studio
description: Open-source MIT AI-agent video studio v3.0 (Node.js >= 20 ESM, zero deps, CLI + MCP stdio) with 25 plugins, 71 CLI commands, 47 MCP tools: 30/60fps Chromium motion-render, Tonal Auto-SFX (80% waveform + 20% visual, 24 keys), Zero-Token Editor, Multi-Format 5 ratios + Voice B-Roll + Safe-Cut, 132 FX & 50 Art styles, 18 templates, 8 pipelines (+ ai-host), AES-256-GCM Vault + BudgetGuard + Secret-Guard, Local Studio (17 workspaces) & Antigravity/Codex/Claude Agent Bridge.
---

# Reels Studio v3.0 — Xưởng Dựng Video AI-Native (MIT)

Studio dựng video MIT thuần Node.js >= 20 + FFmpeg (**25 plugin, 71 lệnh CLI, 47 tool MCP**, 0 dep ngoài, 0 watermark, 0 paywall) tích hợp native **Antigravity (`agy -p`), Codex (`codex exec`), Claude Code (`claude -p`), DSH**. Lệnh `reels` mặc định xuất JSON 1 dòng (`--pretty` để đọc).

## 0. Chế Độ Đạo Diễn Tự Động
- Người dùng nói tự nhiên → **agent TỰ CHẠY CLI/MCP**, không bắt copy-paste lệnh.
- Dò tone & tự động ghép SFX cho đám cưới/podcast/vlog/bán hàng dùng `tonal-auto` (**80% waveform + 20% visual**); đổi màu/chữ tốn 0 token dùng `theme-swap`; cắt nói vấp dùng `safe-cut --cut-confidence 0.85`; chèn B-roll theo lời nói dùng `insert-broll --phrase`.

## 1. Tinh Hoa v3.0 (7 Plugin Mới)
- **Tonal Auto-SFX 80/20 (`tonal-sfx`):** `reels detect-key in.mp4` (24 cung nhạc + Camelot + BPM) · `reels tonal-synth --type tonal-riser --key Am --out sfx.wav` (10 dòng Tonal DSP) · `reels tonal-auto in.mp4 --preset wedding|podcast|vlog|cinematic|sales --out out.mp4` (80% waveform + 20% visual).
- **Zero-Token Editor, 132 FX & 50 Styles (`fx-studio`):** `reels fx ls|show|preview` (132 thẻ `fx-*`) · `reels styles ls|show` (50 Art/Explainer styles: Watercolour, Origami, 3D Exploded, LiDAR, Sketchnote, Lacquer...) · `reels theme-swap --project ./work --theme coral-gradient|rose-gradient|cobalt-pro|emerald-dark|warm-editorial|neon-cyber` (**0 token LLM**).
- **Đa Tỷ Lệ, Voice B-Roll & Safe-Cut (`multiformat`):** `reels export-multi in.mp4 --out-dir ./out --ratios 9:16,16:9,16:9-4k,1:1,4:5 --fit crop|pad-blur --formats mp4,webm,srt,ass,capcut,zip` · `reels insert-broll` · `reels safe-cut --cut-confidence 0.85`.
- **8 Pipeline Chuyên Biệt (`pipelines`):** `product-video` (+ `--score-csv`), `doc-video` (chống tiêm lệnh `<source_data>`), `screen-edit` (boxblur API key), `podcast-viz` (`waves|bars`), `dub` (`--duck-orig`), `channel` (7 ngày), `score` (6 tiêu chí + 3 tiêu đề A/B), `ai-host`.
- **Vault, Ngân Sách & Secret-Guard (`vault`):** `reels vault status|ls|set|add-slot|rotate|rm` (AES-256-GCM `0600`, cấm argv) · `reels budget` · `reels cost` · `reels secret-scan . --fail-on-hit`.
- **Brand, Nhân Vật, Blueprint & Resume (`studio-ops`):** `brand`, `character`, `blueprint`, `batch-resume --resume|--retry-failed`.
- **Agent Bridge (`agent-bridge`):** `reels agent status|bind --target all|dispatch --agent auto|antigravity|codex|claude --prompt "..."` (`shell: false`).

## 2. 18 Mẫu Ngành, Talking-Head, Livestream/GTA & Studio 17 Xưởng
- `marketing-kit ls|scaffold` (18 mẫu: BĐS, F&B, Sản phẩm, Chuyên gia, GTA, AI Launch, Spa/Salon, Nha khoa, Gym/Yoga, Thời trang, Nông sản, Du lịch, Hồ sơ, Bài giảng, Myth-vs-Fact, Side-by-Side, Đám cưới, Khoa học).
- `talking-head`, `highlight-peaks`, `split-gta`, `atomize`, `hooks`, `remotion-bridge`, `cut-silence`, `audio-enhance`, `mobile-copy`, `vi-script`, `batch`, `concept`, `auto-edit --capcut`, `split-podcast`, `compose`, `check`, `review`, `deliver`, `remote`.
- `reels studio --project ./work --port 7717` (`127.0.0.1` + token, **17 xưởng**, `/api/theme-swap` 0-token, `/api/agent-dispatch`).

## 3. Quy Tắc Bất Biến
- Cấm ghi đè nguồn/symlink/hardlink (`E-reels-studio-005`), cấm `watermark: true` & secret qua argv (`E-reels-studio-003`), cấm self-review.
