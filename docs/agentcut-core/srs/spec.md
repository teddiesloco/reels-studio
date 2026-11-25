---
type: srs
feature: "agentcut-core"
status: approved
version: 1.0.0
owner: "@ags-ba"
updated: 2026-11-25
links:
  - "docs/agentcut-core/srs/user-flow.md"
  - "docs/agentcut-core/api/api-map.md"
  - "docs/agentcut-core/ascii-screen/main.md"
  - "docs/agentcut-core/html-design/prototype.html"
  - "docs/agentcut-core/userstories/us-001.md"
changelog:
  - "2026-11-25 | /init | Hoàn thiện đặc tả AgentCut CLI + Multi-Agent Skill-Pack (MIT)"
---

# Đặc Tả Yêu Cầu Phần Mềm — Tài Liệu Chính (SRS Spec) — AgentCut Open-Source Multi-Agent Video Production CLI

> **Mục đích tài liệu:** Đặc tả chi tiết FR-agentcut-core-001..008, NFR-agentcut-core-001..002, BR-agentcut-core-001..003 và Ma trận Lỗi E-agentcut-core-001..006 cho công cụ CLI mã nguồn mở MIT `agentcut` gắn thẳng vào Claude Code, Codex, Antigravity (Orca AGY) và DeepSeek Harness.

## 1. Tổng quan Hệ thống & Phạm vi Tính năng

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `FR-agentcut-core-001` | `UR-agentcut-core-001` | Cung cấp lệnh `agentcut doctor` kiểm tra môi trường (`ffmpeg`, `ffprobe`, `yt-dlp`, `whisper-cli`, `edge-tts`, `cv2`, `node`/`npx`, SSH remote) và xuất đúng 1 đối tượng JSON trên `stdout`. | Chạy chỉ đọc; thiếu `ffmpeg`/`ffprobe` trả `ok: false` kèm `E-agentcut-core-001`. | `P0` |
| `FR-agentcut-core-002` | `UR-agentcut-core-001` | Cung cấp lệnh `agentcut ingest` và `agentcut probe` quét thư mục footage thô (video/ảnh/audio) hoặc tải nguồn tham chiếu qua `yt-dlp`, trích metadata `ffprobe`, đoạn im lặng và khung hình mẫu thành `footage-index.json`. | Không bao giờ sửa file nguồn; đầu vào thiếu hoặc lỗi trả `E-agentcut-core-002`. | `P0` |

## 2. Yêu cầu Chức năng Chi tiết

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `FR-agentcut-core-003` | `UR-agentcut-core-001` | Cung cấp lệnh `agentcut transcribe` gỡ băng có mốc thời gian qua `whisper-cli` (hoặc nhập từ tệp `.srt`/`.vtt` có sẵn) xuất `transcript.json` + `.srt`, và lệnh `agentcut viral-score` chấm điểm các đoạn có tiềm năng viral nhất (`min-sec`..`max-sec`) ra `candidates.json`. | Thời lượng đoạn `min-sec >= 5`, `max-sec <= 180`; dữ liệu đầu vào rỗng trả `E-agentcut-core-003`. | `P0` |
| `FR-agentcut-core-004` | `UR-agentcut-core-001` | Cung cấp lệnh `agentcut split-podcast` biến video ngang/podcast thành video dọc `1080x1920` (9:16) theo chế độ `split-2face` (nhận diện 2 khuôn mặt trái/phải bằng OpenCV, xếp Speaker 1 ở nửa trên `1080x960` và Speaker 2 ở nửa dưới `1080x960`, fallback cắt hình học an toàn nếu không thấy mặt), hỗ trợ đường chia giữa, tiêu đề hook trên cùng, phụ đề ASS ở khe giữa an toàn và chuẩn âm `-14 LUFS`. | Bắt buộc `end > start >= 0`; sai mốc thời gian trả `E-agentcut-core-003`, lỗi render trả `E-agentcut-core-004`. | `P0` |
| `FR-agentcut-core-005` | `UR-agentcut-core-001` | Cung cấp lệnh `agentcut broll` tìm và tải miễn phí footage dọc/ngang từ Wikimedia Commons (0 API key) và Pexels/Pixabay (khi có biến môi trường miễn phí), lệnh `agentcut voice` tạo giọng đọc tiếng Việt/Anh (`edge-tts` mặc định, fallback `say`/`espeak-ng`) kèm phụ đề `.srt`, và lệnh `agentcut sub` gắn phụ đề ASS phong cách `karaoke` / `hormozi` / `editorial` / `clean`. | Mọi tải mạng có `timeout`; lỗi mạng trả `E-agentcut-core-006`, lỗi render trả `E-agentcut-core-004`. | `P0` |
| `FR-agentcut-core-006` | `UR-agentcut-core-001` | Cung cấp lệnh `agentcut compose` render đa cảnh theo tệp `edit-plan.json` (ghép clip thô + B-roll + giọng đọc + nhạc nền tự giảm âm lượng ducking + phụ đề + concept định sẵn + tệp `.provenance.json`), lệnh `agentcut remotion-init` dựng khung dự án Remotion/HyperFrames motion graphics, và lệnh `agentcut qc` đo chỉ số video + xuất lưới 12 khung `contact-sheet.jpg`. | Kế hoạch không hợp lệ trả `E-agentcut-core-003`; không bao giờ dán watermark. | `P0` |
| `FR-agentcut-core-007` | `UR-agentcut-core-001` | Cung cấp lệnh `agentcut install-skills` cài đặt 1 chạm gói `SKILL.md` + playbook cho **Claude Code** (`~/.claude/skills/agentcut`), **Codex** (`~/.codex/skills/agentcut`), **Antigravity / Orca AGY** (`~/.agents/skills/agentcut` và `~/.gemini/skills/agentcut`) và **DeepSeek Harness** (`~/.dsh/skills/agentcut`), cùng lệnh `agentcut remote` chuyển tác vụ render nặng sang máy chủ Linux/VPS (`vps-cloud`) qua SSH và kéo thành phẩm về máy. | Hỗ trợ `--dry-run`; không ghi đè thư mục ngoài đích được phép (`E-agentcut-core-005`), lỗi SSH trả `E-agentcut-core-006`. | `P0` |

## 3. Quy tắc Nghiệp vụ & Công thức Tính toán

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `BR-agentcut-core-001` | `UR-agentcut-core-001` | Mọi lệnh CLI đều tuân thủ hợp đồng JSON-first (`--json` hoặc mặc định in JSON gọn trên `stdout`), không sửa file media gốc (immutable source), xuất kèm sidecar `.provenance.json` cho video thành phẩm. | Tệp đích trùng tệp nguồn phải bị từ chối bằng `E-agentcut-core-005`. | `P0` |
| `BR-agentcut-core-002` | `UR-agentcut-core-001` | Bản phát hành mã nguồn mở theo giấy phép MIT, không watermark ở mọi chế độ, không chứa mã hay tài sản thương hiệu ngoài, 0 telemetry ngầm. | Mọi lệnh gọi subprocess (`ffmpeg`, `ffprobe`, `yt-dlp`, `whisper-cli`, `ssh`) dùng mảng đối số (`shell=False`) và đặt `timeout`. | `P0` |
| `BR-agentcut-core-003` | `UR-agentcut-core-001` | Công thức khung chia 2 mặt Podcast (`split-2face`): đầu ra `1080x1920` gồm ô trên `1080x960` (tâm crop bám trung vị tọa độ khuôn mặt nửa trái, kẹp biên `[0, W-cropW]`) và ô dưới `1080x960` (tâm crop bám trung vị khuôn mặt nửa phải); phụ đề đặt quanh `y=960` (vùng khe giữa) để không che mắt/miệng cả 2 người nói. | Nếu OpenCV không phát hiện khuôn mặt ở 1 bên, tự lùi về tâm hình học `x=0.25W` (trái) và `x=0.75W` (phải), ghi rõ `face_tracking: "fallback"` trong JSON. | `P0` |

## 4. Yêu cầu Phi Chức năng: Hiệu năng, Bảo mật, Độ sẵn sàng

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `NFR-agentcut-core-001` | `UR-agentcut-core-001` | Nhẹ máy cho laptop 8 GB RAM: tiến trình CLI nhàn rỗi tiêu tốn `0 MB` RAM (không chạy daemon nền), file `SKILL.md` <= 4 KB (~1.000 token) để không phình context trên Claude Code, Codex, Antigravity. | Nhận diện khuôn mặt dùng OpenCV Haar/YuNet siêu nhẹ thay vì PyTorch/YOLO nặng GB. | `P0` |
| `NFR-agentcut-core-002` | `UR-agentcut-core-001` | An toàn đường dẫn và lệnh shell: 100% subprocess gọi qua danh sách tham số (không nối chuỗi shell), chuẩn hóa và kiểm tra tên/đường dẫn trước khi ghi, không thu thập hay gửi dữ liệu người dùng ra ngoài trừ API công khai được chỉ định rõ (`broll`, `voice`). | Vi phạm kiểm tra đường dẫn trả `E-agentcut-core-005`. | `P0` |

## 5. Ma trận Mã lỗi & Thông báo Hiển thị

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `E-agentcut-core-001` | `FR-agentcut-core-001` | Thiếu công cụ hệ thống bắt buộc (`ffmpeg` hoặc `ffprobe` không có trong PATH). | Exit code `2`, JSON trả `{"ok": false, "error": "E-agentcut-core-001", "message": "..."}`. | `P0` |
| `E-agentcut-core-002` | `FR-agentcut-core-002` | Tệp hoặc thư mục media nguồn không tồn tại, không đọc được hoặc không có stream video/audio hợp lệ. | Exit code `2`, trả mã `E-agentcut-core-002`. | `P0` |
| `E-agentcut-core-003` | `FR-agentcut-core-003` | Tham số cắt (`start >= end`), transcript rỗng hoặc `edit-plan.json` sai lược đồ. | Exit code `2`, trả mã `E-agentcut-core-003`. | `P0` |
| `E-agentcut-core-004` | `FR-agentcut-core-004` | Tiến trình render (`ffmpeg`, tạo phụ đề, tạo giọng đọc hoặc Remotion) thất bại hoặc vượt quá thời gian chờ. | Exit code `1`, trả mã `E-agentcut-core-004` kèm trích stderr ngắn gọn. | `P0` |
| `E-agentcut-core-005` | `FR-agentcut-core-007` | Tệp đích trùng tệp nguồn, đường dẫn không hợp lệ hoặc không có quyền ghi vào thư mục skill/đầu ra. | Exit code `2`, trả mã `E-agentcut-core-005`. | `P0` |
| `E-agentcut-core-006` | `FR-agentcut-core-005` | Lỗi mạng khi tìm/tải B-roll miễn phí hoặc lỗi kết nối SSH tới worker `vps-cloud`. | Exit code `1`, trả mã `E-agentcut-core-006`. | `P0` |

## 6. Giả định & Phụ thuộc

| Mã ID | Tham chiếu Nguồn | Nội dung Đặc tả / Quy tắc Nghiệp vụ | Điều kiện / Ràng buộc | Trạng thái / Ưu tiên |
|---|---|---|---|---|
| `FR-agentcut-core-008` | `UR-agentcut-core-001` | Chạy được trên macOS (Apple Silicon/Intel) và Linux (VPS/Docker) với Python >= 3.10 và FFmpeg >= 6.0; `remotion-init` cần Node.js >= 20 khi người dùng chọn render cảnh React motion. | Không yêu cầu GPU rời hay khóa API trả phí cho luồng cốt lõi. | `P1` |

## 7. Danh sách Câu hỏi Mở (Open Questions — OQ)

- [x] **OQ-001** *(Owner: `@teddy`, Đã chốt: `2026-11-25`)*: Phát hành mã nguồn mở miễn phí (MIT), hỗ trợ chạy cả local (MacBook) lẫn remote (`vps-cloud`), và gắn skill trực tiếp cho Claude Code, Codex và Antigravity (Orca AGY).

## 8. Checklist Tự Kiểm Tra Trước Khi Chuyển `in-review`

- [x] 100% các mục yêu cầu đã gắn mã định danh chuẩn (`FR-agentcut-core-NNN`) và liên kết ngược về tài liệu thượng nguồn.
- [x] Không còn từ ngữ định tính mơ hồ; mọi trường hợp lỗi đều đã gắn mã `E-agentcut-core-NNN`.
- [x] Đã giải quyết toàn bộ câu hỏi mở `OQ-001`.
