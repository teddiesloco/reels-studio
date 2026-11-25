---
type: srs
feature: "agentcut-v2"
status: approved
version: 2.0.0
owner: "@ags-ba"
updated: 2026-11-25
links:
  - "docs/agentcut-v2/srs/user-flow.md"
  - "docs/agentcut-v2/api/api-map.md"
  - "docs/agentcut-v2/ascii-screen/main.md"
  - "docs/agentcut-v2/html-design/prototype.html"
  - "docs/agentcut-v2/userstories/us-001.md"
changelog:
  - "2026-11-25 | /init | Đặc tả Clean-Room AgentCut v2 Modular Open-Source Video Crew (MIT, Node.js >= 20 ESM)"
---

# Đặc Tả Yêu Cầu Phần Mềm — Tài Liệu Chính (SRS Spec) — AgentCut v2 Modular Video Crew (MIT)

> **Mục đích tài liệu:** Đặc tả đầy đủ FR-agentcut-v2-001..010, BR-agentcut-v2-001..004, NFR-agentcut-v2-001..003 và Ma trận Lỗi E-agentcut-v2-001..006 cho bộ công cụ dựng video mã nguồn mở MIT chạy trên Node.js >= 20 ESM, kiến trúc Plugin Kernel + Máy chủ MCP Stdio + Skill-Pack đa agent (Claude Code, Codex, Antigravity, DSH) + Local Workbench Studio + Cloud VPS offload.

## 1. Tổng quan Hệ thống & Kiến trúc Lõi

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `FR-agentcut-v2-001` | `UR-agentcut-v2-001` | Lõi Plugin Kernel (`engine/core/kernel.mjs`) nạp danh sách mô-đun theo thứ tự phụ thuộc dịch vụ (`provides`/`needs`), cô lập lỗi nạp từng mô-đun, cung cấp lệnh `plugins` (`ls`, `enable`, `disable`), hỗ trợ đầu ra `--json` gọn trên `stdout` và hoàn toàn không có cổng thu phí hay khóa máy (`@zero-paywall = true`). | Khởi động Node.js >= `@runtime-node-min = 20` ESM; lỗi nghiệp vụ trả JSON `{ok: false, error: {code, message, hint}}` với exit khác `0`. | `P0` |
| `FR-agentcut-v2-002` | `UR-agentcut-v2-001` | Máy chủ MCP JSON-RPC 2.0 thuần qua `stdio` (`engine/core/mcp-server.mjs`, không phụ thuộc SDK ngoài) cùng mô-đun `hosts` cung cấp lệnh `mcp serve` công bố công cụ video và tài nguyên skill, lệnh `mcp register` gắn vào Claude Code, Codex, Antigravity, DSH, và lệnh `skills` (`ls`, `install`, `uninstall`, `show`, `save`) quản lý gói kỹ năng chuẩn và kỹ năng tự tạo. | Tệp `SKILL.md` chính <= `@skill-max-bytes = 4096` byte; từ chối ghi qua symlink/hardlink thoát thư mục đích (`E-agentcut-v2-005`). | `P0` |

## 2. Yêu cầu Chức năng Chi tiết

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `FR-agentcut-v2-003` | `UR-agentcut-v2-001` | Mô-đun `env` cung cấp lệnh `doctor` kiểm tra đầy đủ công cụ máy (`ffmpeg`, `ffprobe`, `yt-dlp`, `whisper-cli`, `edge-tts`, `say`, `espeak-ng`, `chrome`, `node`, SSH `vps-cloud`), lệnh `setup` cài đặt 1 chạm skill đa agent và kiểm tra máy, và lệnh `keys` (`ls`, `set`, `rm`) lưu khóa API cục bộ phân quyền `0600` (cấm truyền khóa trực tiếp trên argv). | Truyền giá trị khóa thẳng trên argv bị chặn bằng `E-agentcut-v2-003`; thiếu `ffmpeg`/`ffprobe` trả `E-agentcut-v2-001`. | `P0` |
| `FR-agentcut-v2-004` | `UR-agentcut-v2-001` | Mô-đun `media` cung cấp `fetch` chuẩn hóa nguồn vào thư mục dự án (URL hoặc tệp/thư mục cục bộ thành `meta.json` + media + text), `inspect` đo luồng, LUFS tích hợp, khoảng lặng, cảnh cắt và lưới ảnh kiểm tra, `broll` tìm/tải miễn phí từ Wikimedia Commons (0 API key) hoặc Pexels/Pixabay kèm tệp ghi công bản quyền (`credits`), và `redact` (`apply`, `mark-clean`, `gate`) làm mờ vùng chứa dữ liệu nhạy cảm/QR trên clip/ảnh. | Mọi tải mạng đặt `timeout`, che toàn bộ khóa/userinfo trong URL log/lỗi và kết quả (`E-agentcut-v2-006`). | `P0` |
| `FR-agentcut-v2-005` | `UR-agentcut-v2-001` | Mô-đun `speech` cung cấp `tts` qua registry adapter hoán đổi được (`edge-tts`, `say`, `espeak-ng`, `vieneu` local) hỗ trợ từ điển thay thế phát âm và xuất MP3/WAV + SRT đồng bộ, `transcribe` qua `whisper-cli` hoặc nhập SRT/VTT xuất `transcript.json`, và `viral-score` chấm điểm xếp hạng các đoạn hấp dẫn không chồng lấn. | Dữ liệu rỗng hoặc ngưỡng thời lượng không hợp lệ trả `E-agentcut-v2-003`; không ghi đè tệp kịch bản `@script` (`E-agentcut-v2-005`). | `P0` |
| `FR-agentcut-v2-006` | `UR-agentcut-v2-001` | Mô-đun `audio` cung cấp bộ tổng hợp DSP thuần offline 100% không cần API key (`synth bed` sinh nhạc nền WAV bám lưới nhịp 96–128 BPM theo cấu trúc intro-build-break-drop-outro với seed xác định; `synth sfx` sinh 7 hiệu ứng one-shot: `whoosh`, `pop`, `riser`, `boom`, `chime`, `click`, `tick`) và lệnh `mix` trộn giọng đọc + nhạc nền tự giảm âm lượng (`sidechaincompress` ducking) + cue SFX ra master WAV. | Kết quả DSP xác định theo seed; tệp plan sai lược đồ trả `E-agentcut-v2-003`. | `P0` |
| `FR-agentcut-v2-007` | `UR-agentcut-v2-001` | Mô-đun `video` cung cấp `compose` biên dịch tệp `timeline.json` (clip video, ảnh tĩnh có Ken Burns zoom, lớp phủ trong suốt, phụ đề ASS kiểu `karaoke`, `hormozi`, `editorial`, `clean`, chuẩn hóa âm thanh 2-pass linear `-14 LUFS`), `split-podcast` cắt dọc 9:16 chia 2 mặt người nói trên/dưới (`1080x960` + `1080x960`) kèm tiêu đề hook và phụ đề khe giữa, và `sub` gắn phụ đề ASS độc lập. | Thời lượng âm thanh khóa chặt theo độ dài thực tế của video ghép; từ chối `watermark: true` (`E-agentcut-v2-003`). | `P0` |
| `FR-agentcut-v2-008` | `UR-agentcut-v2-001` | Mô-đun `scenes` cung cấp `render` chụp ảnh tĩnh hoặc chuỗi khung hình từ trang HTML/CSS/SVG bằng Headless Chrome/Chromium cùng lệnh kiểm tra vùng an toàn 9:16 cho TikTok, Reels, YouTube Shorts (`safe-zones`), và `motion-init` tạo khung dự án motion overlay (Remotion/HTML-GSAP). | Tự phát hiện Chrome cục bộ hoặc trả hướng dẫn rõ khi thiếu trình duyệt (`E-agentcut-v2-001`). | `P0` |
| `FR-agentcut-v2-009` | `UR-agentcut-v2-001` | Mô-đun `quality` cung cấp `check` kiểm định sâu chỉ-đọc (khung đen, khung đứng hình, LUFS/true-peak, khoảng lặng dài, âm ngắn hơn hình, kích thước/fps trả `verdict` là `ready`, `look` hoặc `not_ready`), `review` khóa cổng duyệt `A`, `B0`, `B`, `C` gắn mã băm SHA-256 tự phát hiện tệp đổi (`stale`), và `deliver` đóng gói cuối với 2-pass linear loudnorm + tùy chọn giới hạn dung lượng MB + lưới 12 khung `contact-sheet.jpg`. | Không tự động coi qua cổng duyệt nếu SHA-256 tệp đã thay đổi hoặc tác giả trùng người duyệt (`E-agentcut-v2-003`). | `P0` |
| `FR-agentcut-v2-010` | `UR-agentcut-v2-001` | Mô-đun `workbench` cung cấp `studio` khởi chạy giao diện web cục bộ chỉ bind `@studio-bind-host = 127.0.0.1` (cổng `@studio-default-port = 7717`) có xác thực token phiên thời gian hằng + kiểm tra `Host`/`Origin` để xem video, ghim nhận xét theo mốc giây và cho agent đọc/đánh dấu đã xử lý; cùng lệnh `remote` đẩy tác vụ nặng sang VPS Linux (`vps-cloud`) qua SSH/SCP có allowlist lệnh con và đường dẫn chặt. | Từ chối mọi host/đường dẫn remote chứa ký tự tiêm lệnh (`E-agentcut-v2-005` / `E-agentcut-v2-006`). | `P0` |

## 3. Quy tắc Nghiệp vụ & Công thức Tính toán

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `BR-agentcut-v2-001` | `UR-agentcut-v2-001` | Bất biến tệp nguồn và không watermark: mọi lệnh xuất video/audio/phụ đề/provenance cấm ghi đè bất kỳ tệp nguồn nào (kiểm tra cả đường dẫn thực, symlink và hardlink theo inode), bắt buộc `@zero-watermark = true` ở mọi chế độ và xuất sidecar provenance JSON. | Trùng tệp nguồn trả `E-agentcut-v2-005` trước khi gọi FFmpeg. | `P0` |
| `BR-agentcut-v2-002` | `UR-agentcut-v2-001` | Chuẩn hóa âm lượng 2-pass linear: bước 1 đo `input_i`, `input_tp`, `input_lra`, `input_thresh` bằng `loudnorm=print_format=json`; bước 2 áp `linear=true` hướng tới `@target-lufs = -14`, `@true-peak-dbtp = -1.5`, `@loudness-range = 11` (bỏ qua an toàn khi tín hiệu câm `-inf`). | Áp dụng đồng nhất trong `compose` và `deliver`. | `P0` |
| `BR-agentcut-v2-003` | `UR-agentcut-v2-001` | Khung chia 2 mặt Podcast (`1080x1920`) và vùng an toàn 9:16: ô trên `1080x960` cắt nửa trái, ô dưới `1080x960` cắt nửa phải, phụ đề đặt tại khe giữa `y=960` (ghi rõ `face_tracking` là `"fallback"` khi thiếu nhận diện khuôn mặt ở bất kỳ bên nào); vùng che ứng dụng Reels/TikTok/Shorts co giãn tuyến tính theo `width/1080` và `height/1920`. | Không để phụ đề che mắt/miệng hai người nói hoặc tràn vùng nút ứng dụng. | `P0` |
| `BR-agentcut-v2-004` | `UR-agentcut-v2-001` | Cổng duyệt bám mã băm (`Review Stamp`): mỗi bản ghi cổng `A`/`B0`/`B`/`C` lưu SHA-256 của từng tệp đầu vào và yêu cầu `reviewer != author`; khi kiểm tra lại, bất kỳ tệp nào lệch SHA-256 đều chuyển cổng sang trạng thái `stale`. | Đảm bảo không giao video chưa kiểm định sau chỉnh sửa. | `P0` |

## 4. Yêu cầu Phi Chức năng: Hiệu năng, Bảo mật, Độ sẵn sàng

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `NFR-agentcut-v2-001` | `UR-agentcut-v2-001` | Nhẹ máy cho laptop 8 GB RAM và Cloud Agent: chạy thuần Node.js >= `@runtime-node-min = 20` ESM (0 dependency nặng, `0 MB` RAM nhàn rỗi khi không chạy), `SKILL.md` <= `@skill-max-bytes = 4096` byte, tương thích macOS và Linux VPS. | Không chạy daemon ẩn khi không mở `studio`. | `P0` |
| `NFR-agentcut-v2-002` | `UR-agentcut-v2-001` | Phòng thủ an toàn biên tin cậy: 100% lệnh gọi ngoài dùng `execFile` mảng tham số (`shell: false`) kèm `timeout`, máy chủ Studio chỉ bind `127.0.0.1` kiểm `Host`/`Origin` + `timingSafeEqual`, mọi URL/lỗi tải mạng bị che userinfo và khóa bí mật, đường dẫn tạm ASS/concat miễn nhiễm dấu nháy đơn. | Vi phạm đường dẫn/hardlink/symlink trả `E-agentcut-v2-005`. | `P0` |
| `NFR-agentcut-v2-003` | `UR-agentcut-v2-001` | Sạch bản quyền MIT 7 lớp phòng sạch: 0 mã sao chép từ nguồn đóng, 0 chuỗi thương hiệu bên thứ ba, 0 cổng thu phí (`@zero-paywall = true`), 0 telemetry ngầm, cấu trúc thư mục và tên mô-đun độc lập hoàn toàn. | Đạt kiểm tra 3-Mutant Verification và 7-Layer Clean-Room Gate. | `P0` |

## 5. Ma trận Mã lỗi & Thông báo Hiển thị

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `E-agentcut-v2-001` | `FR-agentcut-v2-003` | Thiếu công cụ hệ thống bắt buộc (`ffmpeg`, `ffprobe`, `chrome` hoặc engine TTS/STT yêu cầu). | Exit code `2`, JSON trả `error.code = "E-agentcut-v2-001"` kèm `hint` cài đặt. | `P0` |
| `E-agentcut-v2-002` | `FR-agentcut-v2-004` | Tệp/thư mục nguồn không tồn tại, URL sai cú pháp hoặc không có luồng video/âm thanh hợp lệ. | Exit code `2`, trả `E-agentcut-v2-002`. | `P0` |
| `E-agentcut-v2-003` | `FR-agentcut-v2-007` | Tham số, `timeline.json`, `mix.json`, cổng duyệt hoặc tên lệnh sai lược đồ (kể cả `watermark: true` hoặc khóa trên argv). | Exit code `2`, trả `E-agentcut-v2-003`. | `P0` |
| `E-agentcut-v2-004` | `FR-agentcut-v2-007` | Tiến trình render FFmpeg, tổng hợp âm thanh, render Chrome hoặc QC thất bại/quá giờ. | Exit code `1`, trả `E-agentcut-v2-004` kèm trích `stderr` gọn. | `P0` |
| `E-agentcut-v2-005` | `BR-agentcut-v2-001` | Ghi đè tệp nguồn (gồm symlink/hardlink), thoát thư mục đích, lỗi ghi ổ đĩa hoặc đường dẫn remote chứa ký tự không an toàn. | Exit code `2`, trả `E-agentcut-v2-005`. | `P0` |
| `E-agentcut-v2-006` | `FR-agentcut-v2-010` | Lỗi mạng/HTTP/timeout khi gọi `fetch`/`broll` hoặc lỗi kết nối SSH/SCP tới worker `vps-cloud`. | Exit code `1`, trả `E-agentcut-v2-006` với URL đã che bí mật. | `P0` |

## 6. Danh sách Câu hỏi Mở (Open Questions — OQ)

- [x] **OQ-001** *(Owner: `@teddy`, Đã chốt: `2026-11-25`)*: Tái xây dựng phòng sạch (Clean-Room Rebuild) đầy đủ lõi Plugin Kernel + MCP Stdio + Offline DSP Synth + Deep QC + Review Gates + Local Studio + Podcast 2-Face + Remote VPS dưới giấy phép MIT miễn phí 100% cho Claude Code, Codex, Antigravity và DSH.

## 7. Checklist Tự Kiểm Tra Trước Khi Chuyển `in-review`

- [x] 100% yêu cầu gắn mã chuẩn `FR-agentcut-v2-*`, `BR-agentcut-v2-*`, `NFR-agentcut-v2-*`, `E-agentcut-v2-*` và `@policy`.
- [x] Mọi trạng thái lỗi đều có mã lỗi và exit code rõ ràng.
- [x] Đã khóa toàn bộ câu hỏi mở `OQ-001`.
