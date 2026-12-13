# Reels Studio v4.2 (MIT)

**Xưởng dựng video AI mã nguồn mở toàn diện dùng gọn trực tiếp bên trong 6 AI Host — Claude Code · Codex · Google Antigravity (`agy`) · Cursor · OpenCode · VS Code (Copilot / MCP) — và CLI trực tiếp trên macOS / Linux / Windows.**

Chạy thuần **Node.js >= 20 ESM + FFmpeg** · **42 mô-đun Plugin** · **125 lệnh CLI** · **109 công cụ MCP `stdio`** · **Máy trạng thái khóa cổng `edit-flow` (`brief → plan → approve → assemble` + `checkpoint/restore/undo/redo`)** · **Kho 19 Craft Guides nạp theo yêu cầu (`reels guide`) & Hồ sơ phong cách / AI Board Notes không giới hạn (`reels style-profile`, 0 paywall)** · **6 Bộ Quy Trình Software Builder (`reels builder-kit`: PM, Developer, Designer, Founder, Vibe Coder, Growth Marketer)** · **Thị giác/Thính giác Agent (`filmstrip`, `audio-levels`, `review-join`), Cắt theo văn bản (`keep-windows`), Tua nhịp giữ cao độ (`speed-ramp`), 18 Giới hạn Nền tảng & Nén đúng trần MB (`platform-limits`, `compress-target`: GitHub 10 MB, Discord 20 MB, Gmail 25 MB, App Store `886×1920` / `1200×1600`) & 5 Biến thể Quảng cáo Khác Cấu Trúc (`ad-variants`)** · **Viral Lab (`viral-plan/record/report`, `brand-check`) & Ghép clip Omni 9:16 (`omni-assemble`)** · **Code-Cinema & `fframes` SVG 0-Chromium** · **25 Executable MIT Templates + `template restyle`** · **Đọc thẳng `.pdf`/`.docx`/`.epub`/URL xuất MP4** · **AI Lip-Sync, Veo 3.1 Ref & `upscale`** · **Cơ sở dữ liệu bền vững `reels.db` (SQLite WAL)** · **AutoClip VN + CapCut Desktop Draft** · **Director 3D Previs & Pop-Up Papercraft** · **Gemini TTS + VieNeu-TTS v3 Turbo 48kHz cục bộ** · **0 dependency npm ngoài** · **0 watermark** · **0 paywall**.

## Quick Start Tiếng Việt — Dùng Gọn Trong 6 AI Host + CLI Trực Tiếp

Clone repo một lần (`git clone https://github.com/teddiesloco/reels-studio.git && cd reels-studio`), rồi chọn đúng 1 dòng theo môi trường bạn đang dùng (thêm `--dry-run` để xem trước kế hoạch cài & snippet MCP mà không ghi file):

| Môi trường | Manifest tích hợp sẵn trong repo | Lệnh cài / dùng nhanh (1 dòng) |
| :--- | :--- | :--- |
| **Claude Code** | `.claude-plugin/` + `.mcp.json` | `node bin/reels-studio.mjs install-hosts --host claude` |
| **Codex** | `.codex-plugin/plugin.json` + `agents/openai.yaml` | `node bin/reels-studio.mjs install-hosts --host codex` |
| **Google Antigravity (`agy`)** | `gemini-extension.json` + `skills/reels-studio/SKILL.md` | `node bin/reels-studio.mjs install-hosts --host antigravity` |
| **Cursor** | `.cursor/mcp.json` + `.cursor/rules/reels-studio.mdc` | `node bin/reels-studio.mjs install-hosts --host cursor` |
| **OpenCode** | `opencode.json` (`mcp.reels-studio`) | `node bin/reels-studio.mjs install-hosts --host opencode` |
| **VS Code (Copilot / MCP)** | `.vscode/mcp.json` (`servers.reels-studio`) | `node bin/reels-studio.mjs install-hosts --host vscode` |
| **CLI trực tiếp (macOS / Linux / Windows)** | `bin/reels-studio.mjs` (`npx` / `node`) | `node bin/reels-studio.mjs doctor --pretty` |

> **Cài một phát cả 6 host** (xem trước không ghi file): `npm run install-hosts -- --host all --dry-run` → bỏ `--dry-run` để ghi an toàn (chỉ merge đúng khóa `reels-studio`, giữ nguyên 100% cấu hình sẵn có).
> **Tự kiểm tra máy & gợi ý cài công cụ thiếu (macOS / Windows / Linux):** `node bin/reels-studio.mjs doctor --pretty` (kiểm tra `node`, `ffmpeg`, `ffprobe`, `python3`, `whisper`/ASR, `vieneu` TTS kèm lệnh cài `brew` / `winget` / `apt` / `pip`).
> **Giao Thức AI Co-Pilot Tự Cài & Hỏi-Giải Thích Từng Bước** (nhúng sẵn trong `skills/reels-studio/SKILL.md` và `.cursor/rules/reels-studio.mdc`):
> 1. **Chặng 1 (Bước 0):** Agent tự chạy `doctor` — thiếu thư viện/công cụ nào sẽ giải thích tiếng Việt (dùng để làm gì, dung lượng ước, miễn phí 100%), xin xác nhận 1 câu rồi tự tải/cài và kiểm lại tới khi XANH.
> 2. **Chặng 2:** Phân tích nguồn (`inspect`), phụ đề có sẵn và giải thích ý tưởng/hook rõ ràng bằng tiếng Việt.
> 3. **Chặng 3:** Chốt phương án (tỷ lệ, giọng đọc, kiểu phụ đề karaoke, CapCut Draft) với người dùng trước khi cắt/render.
> 4. **Chặng 4:** Agent tự chạy CLI/MCP, làm tới đâu giải thích từng bước xử lý tới đó.
> 5. **Chặng 5:** Kiểm định đầu ra (âm thanh `-14 LUFS`, trần `<= -1.5 dBTP` 0 rè, 0 watermark), giao file thành phẩm và hỏi tinh chỉnh thêm cho tới khi đúng 100% ý.
>
> **Chạy nhanh CLI mẫu:**
> ```bash
> node bin/reels-studio.mjs autoclip-vn ./video-dai.mp4 --out-dir ./work/clips --top 3 --caption-style karaoke --capcut
> ```
> **Tùy chọn bổ trợ — Giao diện Workbench cục bộ (khi muốn xem trực quan trên trình duyệt):** chạy `node bin/reels-studio.mjs studio --project ./work --port 7717` hoặc nhấp đúp [`CHAY-REELS-STUDIO.command`](CHAY-REELS-STUDIO.command) (macOS) / [`CHAY-REELS-STUDIO.bat`](CHAY-REELS-STUDIO.bat) (Windows).

> **Nâng cấp lớn v4.1.0 (25 Templates + Restyle · PDF/DOCX/EPUB/URL → MP4 · Lip-Sync & Upscale · Quickstart & Prompt Library):**
> - **Cửa vào 1 dòng & Kho Prompt tiếng Việt (`quickstart.mjs` + `studio.html`):** `reels quick "<ý tưởng>"` tự nhận diện 7 ngành tiếng Việt, sinh hook chuẩn `<= 8 chữ` + dựng sẵn bản xem trước; `reels prompts ls|show|fill` tra cứu 30 mẫu prompt CLI; giao diện Web Studio thêm khu **Chọn Mẫu & Copy Prompt 1-Chạm (`quickPromptGallery`)**.
> - **25 Executable MIT Templates & `template restyle` (`templates.mjs`):** Bổ sung 12 mẫu thực chiến mới (F&B Menu, SaaS Bento, Tài chính Chart, Paper/arXiv, Flash Sale, Podcast Audiogram, Trước/Sau, Quy trình 4 bước, Điểm tin 60s, Nhân hiệu Founder, Checklist tặng quà, BĐS ROI); lệnh `reels template restyle` chuyển 1 nội dung sang cả gói phong cách kèm trang `gallery.html` kéo thanh thời gian đồng bộ.
> - **Đọc `.pdf`, `.docx`, `.epub` & Web URL ra thẳng MP4 (`doc-extractor.mjs` + `pipelines.mjs`):** Giải nén OOXML/EPUB, giải mã PDF 3 tầng fallback (0 npm deps), cào URL chống SSRF trước/sau DNS & redirect, lọc prompt-injection `<source_data>` và render thẳng `.mp4` qua `--out-video`.
> - **AI Lip-Sync, Model 2026 & Làm nét nhẹ RAM (`ai-gen.mjs`):** Preset `veo-3.1` (`--ref-image`), `kling-o3`, `vidu-q3`, `seedance-2.0`, `omnihuman`; lệnh `reels lip-sync` (Cloud + `local-card` offline 48kHz 0 dán miệng giả) và `reels upscale` (`anime4k-fast`, `crisp-cas`, `cinema-denoise`).
> - **Cẩm nang Người mới & 42 Prompt thực chiến:** [docs/HUONG-DAN-SU-DUNG-CHI-TIET.md](docs/HUONG-DAN-SU-DUNG-CHI-TIET.md) và [docs/THU-VIEN-PROMPT-THUC-CHIEN.md](docs/THU-VIEN-PROMPT-THUC-CHIEN.md).

> **Nâng cấp toàn diện v4.0.0 (Local-First DB + ProcessorContract v1 + Task-First Studio UX):**
> - **Tầng lưu trữ bền vững `reels.db` (`engine/core/db.mjs`):** Sử dụng `node:sqlite` (`DatabaseSync`, WAL mode, `busy_timeout = 5000`, tự fallback sang JSON nguyên tử khi Node chưa bật `node:sqlite`) với 5 bảng chuẩn hóa: `projects` (hỗ trợ xóa mềm `deleted_at`), `media_assets`, `transcript_cache` (CanonicalTranscript v1), `clip_jobs`, và `render_tasks` (phục hồi sau crash/khởi động lại, đánh dấu tác vụ `running` phiên cũ thành `interrupted`).
> - **Kiến trúc `ProcessorContract v1` (`engine/core/processor-contract.mjs`):** Hợp đồng thống nhất `IngestRequest -> CanonicalTranscriptV1 -> ClipBatchRequest`, luôn ưu tiên tái dùng phụ đề có sẵn (`reuseExistingTranscript`: cache DB → transcript/SRT truyền vào → file sidecar `.vi.srt`/`.srt`) trước khi gọi Whisper.
> - **An toàn tiến trình & Phần cứng Desktop (`hardware-profile.mjs` + `orphan-reaper.mjs`):** Tự đo CPU, RAM, Apple Silicon/Metal và encoder FFmpeg để đề xuất `recommendedConcurrency` & `videoCodec` an toàn; ghi nhận PID tiến trình con vào `render_tasks`, tự dọn tiến trình mồ côi khi khởi động lại/đóng Workbench, tách biệt thông báo tiếng Việt dễ hiểu (`error_user` + `fix_step`) khỏi `stderr_tail` kỹ thuật.
> - **Plugin mới `autoclip-vn` (`engine/modules/autoclip-vn.mjs`):** Kết nối `reels.db` + `ProcessorContract v1` + `capcut.mjs` để cắt khoảng lặng, chia lát clip có điểm hook tiếng Việt, sinh cấu hình phụ đề karaoke Việt chuẩn dấu và tùy chọn xuất CapCut Desktop Draft (`draft_content.json`).
> - **Giao diện Task-First 3 Chế Độ & `UnifiedStatusBar` (`engine/web/studio.html`):** Thanh chọn nhanh 3 chế độ ngay đầu màn hình (*Cắt Clip Ngắn + CapCut Draft*, *Thuyết Minh Tiếng Việt VieNeu 48kHz*, *Xưởng Motion & 3D*), thanh trạng thái hợp nhất hiển thị tiến độ từ `reels.db`, nút Hủy (`POST /api/tasks/:id/cancel`), API `GET /api/projects`, `GET /api/projects/:id/clips`, và thẻ hướng dẫn khắc phục 1 bước khi thiếu `ffmpeg`/Python.

> **Nâng cấp v3.3.0 (Director 3D Previs + Pop-Up Papercraft + Adaptive WebGL):**
> - **Director 3D Previs & Series Continuity (`director3d`):** 6 CLI subcommands + 6 MCP tools + 15 Progressive Guides & Templates: `init`, `timing`, `compile` (28 cú máy + Human-Lock Guard), `audit` (`<0.1s` bắt `[180° AXIS SWAP]`), `render` (Three.js r187 / Blender Workbench + ControlNet Depth/Normal passes).
> - **Adaptive Headless WebGL (`--gl-backend auto|metal|llvmpipe|swiftshader`):** Tự chọn Metal ANGLE trên macOS Apple Silicon và Mesa `llvmpipe` trên Linux không GPU.
> - **ERP-Ready Workbench (`workbench`):** Bounded Async Job Queue (`POST /api/jobs`, `GET /api/jobs/:id/stream` SSE với `X-Accel-Buffering: no`) + `REELS_STUDIO_TOKEN` env + HTTP `Range` (`206 Partial Content`).

> **Nâng cấp lớn v3.2.0 (Full MIT Arsenal):**
> - **Bản Đồ Tuyến 3D OpenFreeMap (`map-route`):** MapLibre GL JS cục bộ + OpenFreeMap Vector 3D (`tiles.openfreemap.org/styles/liberty`, 0 API key), tự tính Haversine km/phút, vẽ tuyến phát sáng 3D pitch 55°, xuất MP4 30fps Metal ANGLE.
> - **13 Executable MIT Templates (`templates`):** `papercut-reel`, `vox-collage`, `comic-hype`, `rough-whiteboard` (Rough.js cục bộ), `mindmap-pan`, `option-compare`, `kurzgesagt-science`, `isometric-keynote`, `elevated-editorial`, `bilingual-edu`, `viral-skits`, `bds-map-3d`, và **`glb-showcase`** (nạp thẳng mô hình `.glb` xuất từ Blender 5.3.0 vào Three.js r160 `GLTFLoader` 30fps!).
> - **Pin-on-Frame `(x_pct, y_pct, time_sec)` (`workbench` + `studio.html`):** chấm ghim trực tiếp lên khung hình video, lưu tọa độ vào `review/comments.json`, bấm 1 chạm **"Sửa ghim này"** gửi tọa độ + mốc giây sang `/api/agent-dispatch`.
> - **Vision AI + Audio + Math + Heavy Tools Hub (`tools-hub`):** `vision-tools.py` hỗ trợ `birefnet-general-lite` fallback an toàn sang `u2netp`; `vocal-split` tự nhận `demucs` trong `~/.reels-studio/venv`; thêm cầu nối `reels manim-render` (Manim Community MIT 9:16) và `reels tools status|launch` kiểm cấu hình Apple Silicon/RAM/đĩa trước khi mở 5 kho MIT (`omniclip`, `musetalk`, `rust-blender-mcp`, `pascal-editor`, `comfyui-mcp`).

---

## Tài Liệu, Báo Cáo Nghiên Cứu & Giao Diện

- **Cẩm Nang Hướng Dẫn Sử Dụng Từ A–Z (Người mới & AI Agent):** [docs/HUONG-DAN-SU-DUNG-CHI-TIET.md](docs/HUONG-DAN-SU-DUNG-CHI-TIET.md)
- **Thư Viện 42 Mẫu Prompt Tiếng Việt Copy-Dùng-Ngay (7 Ngành):** [docs/THU-VIEN-PROMPT-THUC-CHIEN.md](docs/THU-VIEN-PROMPT-THUC-CHIEN.md)
- **Đặc Tả Kỹ Thuật & Quy Trình v4.2 (`edit-flow`, `delivery-tools`, 3-Tier API Map):** [docs/reels-studio-v42/srs/spec.md](docs/reels-studio-v42/srs/spec.md) & [docs/reels-studio-v42/api/api-map.md](docs/reels-studio-v42/api/api-map.md)
- **Sổ Tay Đạo Diễn AI-Native (mẫu prompt copy ngay):** [docs/DIRECTING.md](docs/DIRECTING.md)
- **Trang Showcase & Workstation Mô Phỏng 9:16:** [docs/showcase.html](docs/showcase.html)
- **Design System chuẩn `VibeDesign-Harness`:** [DESIGN.md](DESIGN.md) & [docs/design-thesis.html](docs/design-thesis.html)
- **Local Studio 17 Xưởng (`127.0.0.1:7717`, Tonal Auto-SFX 80/20, Zero-Token Editor, Agent Dispatch 1-chạm, `⌘K`, 6 màu nhấn, Sáng/Tối):** [engine/web/studio.html](engine/web/studio.html)
- **Gói Skill Siêu Nhẹ Cho 4 Agent (`< 4 KB`):** [skills/reels-studio/SKILL.md](skills/reels-studio/SKILL.md) & [skills/reels-studio/PLAYBOOK.md](skills/reels-studio/PLAYBOOK.md)
- **Bộ Skill Video/3D Cho Gemini Model (nạp sẵn tại `.agents/skills/` & `skills/`):**
  - `nano-banana-parallax` ([SKILL.md](skills/nano-banana-parallax/SKILL.md), Google Gemini `demolab`, Apache-2.0): dựng trang 4K 2.5D đa lớp trong suốt RGBA + Playwright WCAG QA (`/nano`).
  - `gemini-omni-flash-api` ([SKILL.md](skills/gemini-omni-flash-api/SKILL.md), Google Gemini `gemini-skills`, Apache-2.0): tạo/sửa/kéo dài video tới 30s & R2V bằng `gemini-omni-1.2-flash` (`/gemini-omni`).
  - `genie-4-live-world` ([SKILL.md](skills/genie-4-live-world/SKILL.md), Google Gemini `gemini-skills`, Apache-2.0): tạo thế giới 3D/video tương tác thời gian thực `720p @ 24fps + 48kHz` (`models/genie-4`, `/genie`).
  - `remotion` ([SKILL.md](skills/remotion/SKILL.md), Google Labs `stitch-skills`, Apache-2.0): dựng video walkthrough lập trình React bằng Remotion (`/remotion`).
  - `papercraft` ([SKILL.md](skills/papercraft/SKILL.md), Reels Studio MIT, Three.js r187): dựng video cắt giấy Pop-Up 3D/2D offline 9:16 + tiếng giấy foley (`/papercraft`).
  - Cài bất kỳ skill nào vào workspace dự án riêng (xóa dự án là dọn sạch): `reels skills install --skill <tên-skill> --workspace <dir>`.

---

## 1. Cài Đặt Trong 30 Giây

```bash
git clone <repo-url> reels-studio && cd reels-studio
./scripts/install.sh
reels doctor --pretty
reels studio --project ./demo-out/v21-auto-edit --port 7717
```

---

## 2. Các Lộ Trình Thực Chiến Nổi Bật (`v2.4.0`)

### 1) Talking-Head Pro (Jump-Cut + Zoom `1.12x` Luân Phiên + 55/45 Thẻ Đồ Họa + Màu SDR)
```bash
reels talking-head talk.mp4 --out ./work/talk-pro.mp4 \
  --mode punch --punch-zoom 1.12 --lut crisp --hook "3 BƯỚC DỰNG NHANH" --lufs -14
```

### 2) Livestream / Video Dài → Nhiều Shorts Chia Đôi GTA / Gameplay 9:16
```bash
# Quét đỉnh năng lượng âm thanh & tự bám điểm im lặng (không cần transcript)
reels highlight-peaks livestream.mp4 --top 3 --clip-sec 30 --out ./work/peaks.json

# Cắt góc facecam đặt nửa trên + lặp mượt gameplay GTA nửa dưới (bỏ --bottom sẽ tự sinh nền động)
reels split-gta livestream.mp4 --bottom gta-parkour.mp4 \
  --top-crop facecam-tl --ratio 50/50 --start 120 --end 155 \
  --title "PHA XỬ LÝ KHÔNG TƯỞNG" --out ./work/gta-short.mp4

# Hoặc 1 lệnh cắt tự động 3 Shorts từ 1 video dài
reels atomize livestream.mp4 --out-dir ./work/shorts --top 3 --clip-sec 25 --layout gta --bottom gta-parkour.mp4
```

### 3) Marketing 10 Hook A/B, 6 Mẫu Theo Ngành & Cầu Nối Remotion / HyperFrames
```bash
# Sinh 10 Hook 3 giây A/B + kiểm định 3C + kịch bản 5 nhịp + lịch 7 ngày 40/30/20/10
reels hooks --topic "Bán hàng tự động bằng AI Agent" --niche "chủ shop online" --pretty

# 6 mẫu marketing: bds-review, fnb-menu, san-pham-ads, chuyen-gia-talk, livestream-gta, ai-hybrid-launch
reels marketing-kit ls
reels marketing-kit scaffold san-pham-ads --topic "Combo Cà Phê Sáng" --out ./work/ads-01

# Xuất thẳng timeline.json / storyboard.json sang dự án Remotion React TSX hoặc HyperFrames HTML+GSAP
reels remotion-bridge --plan ./work/sb/storyboard.json --out ./work/remotion-app --format remotion
reels remotion-bridge --plan ./work/sb/storyboard.json --out ./work/hf-scene --format hyperframes
```

### 3b) Ghép clip Omni/AI đã tạo sẵn thành phim 9:16 (không gọi API)
```bash
reels omni-assemble --clips c1.mp4,c2.mp4 --hook "Điều gì sẽ xảy ra nếu như..." \
  --end-title "TỐI NAY, HẸN GẶP BẠN!" --end-lines "online zoom|20h00 - 22h00" \
  --subs loi.srt --voiceover voice.wav --music nen.mp3 --out ban-cuoi.mp4
```
Giữ tiếng gốc của clip (tự hạ khi có voice), thẻ hook/thẻ kết chữ vàng, phụ đề, nhạc nền, loudnorm -14 LUFS, xuất 1080x1920. Hoặc dùng `--plan plan.json` để cắt đoạn từng clip.

### 4) Hậu Kỳ Video Nói, Podcast 2 Mặt, 8 Concept Viral & Xuất CapCut
```bash
reels vi-script --text @script.txt --target-sec 45
reels cut-silence raw.mp4 --out ./work/tight.mp4
reels audio-enhance ./work/tight.mp4 --out ./work/clean.mp4 --preset podcast --lufs -14
reels mobile-copy ./work/clean.mp4 --out ./work/zalo.mp4 --max-mb 20 --max-width 720
reels auto-edit ./raw-clips --out ./work/ep01 --concept illustrated-explainer --title "3 BƯỚC GỌN" --capcut
reels split-podcast podcast.mp4 --start 12 --end 48 --layout split-2face --style hormozi --out ./work/pod.mp4
```

---

## 3. Kiến Trúc 36 Mô-Đun Plugin (0 Dependency Ngoài)

```text
engine/core/
  db, processor-contract        reels.db (node:sqlite WAL 5 bảng + JSON fallback), ProcessorContract v1
  hardware-profile, orphan-reaper  Đo CPU/RAM/Metal/FFmpeg codec, thu dọn PID mồ côi & formatUserError
engine/modules/
  autoclip-vn                   Cắt khoảng lặng, chấm điểm hook Việt, phụ đề karaoke Việt + CapCut Draft + reels.db
  env, hosts, batch             Môi trường (gồm ML local), khóa 0600, MCP 78 tool, VPS SSH, chạy lô 1..4 luồng
  media, speech, audio          Nạp liệu, B-roll CC0, redact, Gemini/VieNeu-TTS v3 Turbo 48kHz, offline ASR, Demucs/DSP vocal-split & mix 0 rè
  video, scenes, quality        Compose, split-podcast, phụ đề ASS/rsvg-convert Việt có dấu, motion-render (--webgl Metal/llvmpipe), QC, deliver
  director, director3d          Cinema/Voice Director + Director 3D Previs (init, timing EN/VI/CJK, compile 28 camera moves + Human-Lock, 180° audit, Depth/Normal ControlNet passes)
  footage-pro                   footage-edit, face-track (YuNet ONNX), depth-25d parallax, cutout/text-behind/popout-split (birefnet/u2netp), delogo, caption-guard
  mascot-host, ui-stage-kit     Mascot 2.5D/3D mouthCues lip-sync, SaaS UI stage shots deterministic
  jetlag-repurpose              VIDEO.md chapter spec & vertical repurpose
  map-route, templates          Bản đồ 3D OpenFreeMap/MapLibre (0 API key) + 13 Executable MIT Templates (gồm Blender .glb -> Three.js)
  tools-hub                     tools status|launch (5 MIT heavy tools + kiểm cấu hình Apple Silicon) & manim-render 9:16
  ai-gen, concepts, capcut      Storyboard, ảnh/video đa model, 8 concepts, auto-edit, xuất CapCut
  postprod, script-qa           cut-silence, audio-enhance, mobile-copy, kiểm kịch bản Việt vi-script
  talking-head                  talking-head (jump-cut + zoom 1.12x luân phiên + 55/45 + 4 bộ màu SDR)
  livestream                    highlight-peaks (bắt đỉnh âm thanh), split-gta (9:16), atomize (1->N shorts)
  hybrid-kit                    hooks (10 Hook A/B + lịch 7 ngày), marketing-kit (18 mẫu ngành), remotion-bridge
  vault                         Kho khóa AES-256-GCM + xoay slot, BudgetGuard, Cost Ledger, Secret-Guard Scanner
  studio-ops                    Brand Kit, Character Consistency 4 góc, Blueprint tái dùng, batch-resume checkpoint
  multiformat                   export-multi (5 tỷ lệ + ZIP/CapCut), insert-broll khớp câu thoại, safe-cut 0.85
  fx-studio                     132 thẻ FX (7 nhóm), 50 phong cách Art/Explainer, theme-swap Zero-Token (0 LLM token)
  pipelines                     product-video, doc-video (<source_data>), screen-edit (boxblur), podcast-viz, dub, channel, score, ai-host
  tonal-sfx                     detect-key (24 cung nhạc + BPM), tonal-synth (10 Tonal DSP 0 rè), tonal-auto (80% waveform + 20% visual), ui-sfx
  agent-bridge                  agent status/bind/dispatch (shell: false) tích hợp native Antigravity, Codex, Claude Code
  workbench                     Local Studio 17 xưởng trên 127.0.0.1 + Pin-on-Frame (x,y,t) + /api/theme-swap (0 token) + /api/agent-dispatch
```

---

## 4. Kiểm Thử & Giấy Phép

```bash
npm test              # Kiểm thử thực tế toàn bộ 33 mô-đun với FFmpeg (0 dependency ngoài)
npm run test:mutants  # Cổng kiểm định 4 đột biến độc lập
reels secret-scan . --fail-on-hit
```

Phát hành tự do theo giấy phép **MIT** — xem [LICENSE](LICENSE) và [NOTICE](NOTICE).
