# Reels Studio v3.0.0 — Kế Hoạch Nâng Cấp Toàn Diện (Clean-Room từ 4 nguồn REAmini)

> Kho nguồn: `/Users/macbook/Claude/Projects/AgentSea/products/reels-studio` (`v2.4.0` → `v3.0.0`, MIT, pure Node.js >= 20 ESM, 0 dependency ngoài, `@zero-paywall = true`, `@zero-watermark = true`).
> Bộ đặc tả Clean-Room gốc (đạt `rea_house.py audit` = `SACH`, `G60` = `PASS`): `/Users/macbook/.reamini/resources/tools-video/agentsea-video-studio/` (`SPEC.md`, `FEATURES.md`, `GAPS.md`, `ARCH.md`, `PLAN.md`).

---

## Trạng thái các bước

- [x] **Bước 1 (ĐÃ XONG):** Tạo `engine/core/subtitle-burner.mjs` (tương thích `ffmpeg 9.1` không có `libass`/`freetype` qua zero-dep RGBA PNG `ffconcat` overlay + tự chọn `libass` khi có), nối vào `video.mjs` (`compose`, `split-podcast`, `sub`, bổ sung `4:5` & `16:9-4k`), `talking-head.mjs`, `livestream.mjs`, xanh hóa 100% baseline test `npm test`.
- [x] **Bước 2:** Tạo 6 plugin mới độc lập trong `engine/modules/` (có thể chạy song song 3 subagent `self`, mỗi subagent tạo 2 file độc lập):
  1. `engine/modules/vault.mjs` (`name: 'vault'`, `provides: ['vault']`, `needs: ['env']`):
     - Kho khóa mã hóa **AES-256-GCM + scrypt** tại `<REELS_STUDIO_HOME>/vault.enc.json` (`0600`) + `.vault.key` (`0600`) hoặc `REELS_STUDIO_VAULT_KEY`.
     - Xoay vòng nhiều slot khóa cho cùng provider (`rotate`, `add-slot`) chống lỗi 429; cấm truyền secret qua argv (`E-reels-studio-003`).
     - **BudgetGuard** (`budget show|set --monthly --per-video|check --estimated`) và **Cost Ledger** (`cost show|record`).
     - **Secret-Guard Scanner** (`secret-scan <dir> [--fail-on-hit]`) quét lộ khóa/cookie (`AIza`, `sk-`, `ghp_`, `AKIA`, `PRIVATE KEY`, `hatch_sess=`) và che 60% giá trị.
     - MCP tools: `reels_vault_status`, `reels_budget_check`, `reels_cost_report`, `reels_secret_scan`.
  2. `engine/modules/studio-ops.mjs` (`name: 'studio-ops'`, `provides: ['studio-ops']`, `needs: ['env']`):
     - **Brand Kit** (`brand show|set|apply` — logo, bảng màu, font Việt, giọng, CTA, tỷ lệ mặc định).
     - **Character Consistency** (`character add|ls|show|sheet` — ngoại hình cố định, giọng, ảnh tham chiếu nhiều góc).
     - **Reusable Blueprint** (`blueprint save|ls|apply` — lưu video ưng ý thành khuôn mẫu sản xuất hàng loạt).
     - **Resumable Batch Checkpoint** (`batch-resume --manifest <file> --state <state.json> [--resume|--retry-failed]`) — băm `sha256` từng job, bỏ qua job đã `ok` khớp hash (`cache_hit: true`), chạy tiếp đúng bước lỗi.
     - MCP tools: `reels_brand_profile`, `reels_character_manage`, `reels_blueprint_manage`, `reels_batch_resume`.
  3. `engine/modules/multiformat.mjs` (`name: 'multiformat'`, `provides: ['multiformat']`, `needs: ['env', 'video', 'speech', 'postprod']`):
     - **Đa tỷ lệ & Đa định dạng (`export-multi`)**: `9:16` (`1080x1920`), `16:9` (`1920x1080`), `16:9-4k` (`3840x2160`), `1:1` (`1080x1080`), `4:5` (`1080x1350`), hỗ trợ `crop` và `pad-blur`, xuất song song `mp4,webm,srt,ass,capcut,zip`.
     - **Voice-Anchored B-Roll (`insert-broll`)**: tìm khớp mờ/không dấu cụm `--phrase` trong `.srt` để chèn B-roll ảnh/video đúng mili-giây không cần dò timestamp.
     - **Conservative Stutter & Silence Cut (`safe-cut`)**: `--cut-confidence 0.85`, chỉ cắt đoạn có bằng chứng lỗi đạt ngưỡng, bảo toàn lời thoại khi không đủ độ tin cậy, hỗ trợ `--dry-run`.
     - MCP tools: `reels_export_multi`, `reels_insert_broll`, `reels_safe_cut`.
  4. `engine/modules/fx-studio.mjs` (`name: 'fx-studio'`, `provides: ['fx-studio']`, `needs: ['env', 'video']`):
     - **Danh mục 132 thẻ hiệu ứng Talking-Head & Motion** (`FX_CATALOG`, 7 nhóm: `typography` 24, `data_charts` 22, `compare_debate` 18, `tech_ui` 20, `map_spatial` 14, `transitions_rhythm` 18, `cta_social` 16 — tên sạch `fx-*`, 0 dấu vết nguồn).
     - **35 phong cách Explainer** (`EXPLAINER_STYLES`) với bảng màu, BPM và cấu hình sẵn.
     - **Zero-Token Live Param Studio (`theme-swap`)**: chỉnh trực tiếp bảng màu/gradient (`coral-gradient`, `rose-gradient`, `cobalt-pro`, `emerald-dark`, `warm-editorial`, `neon-cyber`), tiêu đề, tọa độ `text-x/y`, `font-scale` vào `live-params.json` và áp vào `scene.html`/video tốn **0 token LLM, 0 prompt**.
     - CLI: `fx`, `styles`, `theme-swap`. MCP tools: `reels_fx_catalog`, `reels_styles_list`, `reels_theme_swap`.
  5. `engine/modules/pipelines.mjs` (`name: 'pipelines'`, `provides: ['pipelines']`, `needs: ['env', 'video', 'speech']`):
     - `product-video` (5 khung kịch bản bán hàng + 1–3 biến thể A/B/C + chấm hiệu quả CSV `--score-csv`),
     - `doc-video` (tách chương/storyboard từ `.txt/.md/.json` với lớp **chống prompt-injection `<source_data>`** và báo cáo `sanitization_report`),
     - `screen-edit` (webcam + màn hình `9:16` + **làm mờ `boxblur` vùng API key/chat** qua `--mask-boxes` / `--auto-mask-corners`),
     - `podcast-viz` (sóng nhạc FFmpeg `showwaves`/`showfreqs` cho `9:16` & `16:9`),
     - `dub` (kế hoạch khớp thời lượng lồng tiếng + trộn hạ âm gốc `--duck-orig`),
     - `channel` (lịch kênh 7 ngày + gói đăng bài đa nền tảng),
     - `score` (chấm điểm thật 6 tiêu chí + gợi ý sửa + 3 tiêu đề A/B).
     - MCP tools: `reels_product_video`, `reels_doc_video`, `reels_screen_edit`, `reels_podcast_viz`, `reels_dub_video`, `reels_channel_plan`, `reels_score_video`.
  6. `engine/modules/agent-bridge.mjs` (`name: 'agent-bridge'`, `provides: ['agent-bridge']`, `needs: ['env', 'hosts']`):
     - `detectAgentClis()` kiểm tra thật `agy` (Antigravity), `codex`, `claude`.
     - `agent bind --target antigravity|codex|claude|all [--project <dir>]` cài Skill 5 lớp + đăng ký MCP stdio + tạo `AGENTS.md`/`CLAUDE.md`.
     - `agent status` báo trạng thái CLI + Skill + MCP từng agent.
     - `agent dispatch --agent auto|antigravity|codex|claude --prompt "<...>" [--dry-run]` — gọi an toàn `agy -p ... --print-timeout`, `codex exec ...`, `claude -p ...` (không `shell: true`, chống injection!).
     - MCP tools: `reels_agent_status`, `reels_agent_bind`.
- [x] **Bước 3:** Nâng cấp `engine/core/kernel.mjs` (đăng ký 6 module mới → `24` plugins, `VERSION = '3.0.0'`, cập nhật `BOOLEAN_FLAGS`), `package.json` (`3.0.0`), `engine/modules/batch.mjs` & `hosts.mjs` (mở rộng allowlist cho lệnh v3.0 và bảo đảm MCP/Skill gắn đủ Antigravity/Codex/Claude Code).
- [x] **Bước 4:** Nâng cấp `engine/modules/workbench.mjs` và `engine/web/studio.html`:
  - Thêm endpoint `/api/theme-swap` (Zero-Token Direct Param Editor: đổi màu/gradient/chữ/tọa độ ngay trong Studio tốn 0 token) và `/api/agent-dispatch` (nút 1-chạm triệu hồi trực tiếp `agy -p`, `codex exec`, `claude -p`).
  - Nâng cấp giao diện Web Studio lên **16 xưởng** (thêm Zero-Token Editor, Multi-Format & Voice B-Roll, 132 FX & 35 Styles, Vault/Budget/Secret-Guard & Agent Dispatch).
- [x] **Bước 5:** Cập nhật `skills/reels-studio/SKILL.md` (`<= 4096 B` chặt chẽ!) + `PLAYBOOK.md` + `scripts/install.sh`, rồi chạy trực tiếp `reels agent bind --target all` để cài thẳng bản v3.0.0 vào **Antigravity, Codex và Claude Code** trên máy đại ca.
- [x] **Bước 6:** Viết bộ kiểm thử toàn diện `tests/v3-upgrade.test.mjs` (bao phủ cả 6 plugin mới + FFmpeg E2E + Zero-Token + Secret-Guard + Agent Dispatcher + MCP 32+ tools), cập nhật test version `3.0.0` trong `tests/reels-studio.test.mjs`, chạy **`npm test` + `npm run test:mutants`** đạt **100% PASS (`exit 0`)**, quét sạch bằng `rea_sweep.py` (`G60 PASS`) và `reels secret-scan` (`clean: true`), sau đó bàn giao cho đại ca!
