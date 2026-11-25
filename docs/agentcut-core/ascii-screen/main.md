# Bề mặt CLI & Trạng thái — AgentCut Open-Source Multi-Agent Video Production CLI

## 1. Wireframe ASCII (CLI Terminal Surface)

Trạng thái bắt buộc: `Loading` · `Empty` · `Error` · `Populated`.
Responsive bắt buộc: Desktop >=1280px · Tablet 768-1279px · Mobile <768px (áp cho bảng hiển thị terminal/report).

```text
Populated (Desktop >=1280px)
+------------------------------------------------------------------------+
| AgentCut CLI v0.1.0 (MIT) — Claude Code · Codex · Antigravity · DSH    |
| [1] doctor       [2] ingest        [3] transcribe   [4] viral-score    |
| [5] split-podcast (2-face 9:16)    [6] broll        [7] voice          |
| [8] sub          [9] compose       [10] remotion-init                  |
| [11] qc (12-frame sheet)           [12] install-skills  [13] remote    |
+------------------------------------------------------------------------+
Loading: stderr progress JSON | Empty: {"ok": true, "items": []} | Error: {"ok": false, "error": "E-agentcut-core-001..006"}
Tablet 768-1279px: 1 cột lệnh | Mobile <768px: 1 cột JSON gọn
```

## 2. Đặc tả Thành phần & Logic (CLI Surface Specification)

| # | Thành phần (Element) | Kiểu (Type) | Quy tắc Hiển thị, Ràng buộc & Xử lý Sự kiện (Logic & Validation) |
|---|---|---|---|
| 1 | Lệnh kiểm tra môi trường `data-testid="agentcut-doctor-cmd"` | CLI Command | • Chạy `agentcut doctor`, kiểm tra `ffmpeg`, `ffprobe`, `yt-dlp`, `whisper-cli`, `edge-tts`, `cv2`, `node`<br>• Lỗi thiếu bắt buộc: `E-agentcut-core-001`, lỗi SSH remote: `E-agentcut-core-006` |
| 2 | Lệnh nạp footage thô `data-testid="agentcut-ingest-cmd"` | CLI Command | • Chạy `agentcut ingest`, quét file/thư mục hoặc URL, tạo `footage-index.json`<br>• Lỗi media không hợp lệ: `E-agentcut-core-002`, lỗi ghi: `E-agentcut-core-005` |
| 3 | Lệnh gỡ băng `data-testid="agentcut-transcribe-cmd"` | CLI Command | • Chạy `agentcut transcribe` qua `whisper-cli` hoặc nhập `.srt`/`.vtt` tạo `transcript.json`<br>• Lỗi media: `E-agentcut-core-002`, lỗi tiến trình: `E-agentcut-core-004` |
| 4 | Lệnh chấm điểm viral `data-testid="agentcut-viral-score-cmd"` | CLI Command | • Chạy `agentcut viral-score` xếp hạng đoạn viral `min-sec..max-sec` ra `candidates.json`<br>• Lỗi transcript/tham số: `E-agentcut-core-003` |
| 5 | Lệnh cắt podcast 2 mặt trên/dưới `data-testid="agentcut-split-podcast-cmd"` | CLI Command | • Chạy `agentcut split-podcast` chia `1080x960` trên + `1080x960` dưới + karaoke sub giữa + `-14 LUFS`<br>• Lỗi tham số: `E-agentcut-core-003`, lỗi render: `E-agentcut-core-004`, đè nguồn: `E-agentcut-core-005` |
| 6 | Lệnh tìm B-roll miễn phí `data-testid="agentcut-broll-cmd"` | CLI Command | • Chạy `agentcut broll` tải footage miễn phí Wikimedia/Pexels/Pixabay<br>• Lỗi mạng: `E-agentcut-core-006`, lỗi ghi: `E-agentcut-core-005` |
| 7 | Lệnh tạo giọng đọc `data-testid="agentcut-voice-cmd"` | CLI Command | • Chạy `agentcut voice` qua `edge-tts` / `say` / `espeak-ng`, xuất `.mp3` + `.srt`<br>• Lỗi tạo giọng: `E-agentcut-core-004`, lỗi mạng: `E-agentcut-core-006` |
| 8 | Lệnh gắn phụ đề `data-testid="agentcut-sub-cmd"` | CLI Command | • Chạy `agentcut sub` gắn phụ đề ASS `karaoke`/`hormozi`/`editorial`/`clean`<br>• Lỗi render: `E-agentcut-core-004`, đè nguồn: `E-agentcut-core-005` |
| 9 | Lệnh ghép đa cảnh `data-testid="agentcut-compose-cmd"` | CLI Command | • Chạy `agentcut compose --plan edit-plan.json` ghép clip + B-roll + voice + nhạc ducking + sub<br>• Lỗi kế hoạch: `E-agentcut-core-003`, lỗi render: `E-agentcut-core-004` |
| 10 | Lệnh khởi tạo Remotion/HyperFrames `data-testid="agentcut-remotion-init-cmd"` | CLI Command | • Chạy `agentcut remotion-init` dựng khung motion graphics sẵn cho Gemini/Claude/Codex<br>• Lỗi template: `E-agentcut-core-003`, lỗi ghi: `E-agentcut-core-005` |
| 11 | Lệnh kiểm định & ảnh lưới QC `data-testid="agentcut-qc-cmd"` | CLI Command | • Chạy `agentcut qc` đo luồng video/audio và xuất lưới 12 khung `contact-sheet.jpg`<br>• Lỗi đọc/trích khung: `E-agentcut-core-002`, `E-agentcut-core-004` |
| 12 | Lệnh gắn skill đa Agent `data-testid="agentcut-install-skills-cmd"` | CLI Command | • Chạy `agentcut install-skills` cài skill vào Claude Code, Codex, Antigravity, DSH<br>• Lỗi đường dẫn/quyền ghi: `E-agentcut-core-005` |
| 13 | Lệnh chạy worker cloud từ xa `data-testid="agentcut-remote-cmd"` | CLI Command | • Chạy `agentcut remote --host vps-cloud` đẩy việc render nặng sang VPS và kéo MP4 về<br>• Lỗi SSH/mạng: `E-agentcut-core-006`, lỗi ghi: `E-agentcut-core-005` |
