---
name: mascot-explainer-reels
description: "Dựng video 9:16 bố cục 3 tầng dọc có Mascot 3D dẫn chuyện (Header Chapter động + Proof Stage 1080x970 + Phụ đề 1 dòng 2 màu viral-1line-dual & Mascot 3D Clay loop/RMS), chạy trực tiếp bằng reels-studio CLI (jetlag-repurpose / mascot-host / ui-stage / ui-sfx) chuẩn -14 LUFS."
license: MIT
metadata:
  version: 2.1.0
  updated_at: 2026-12-09
  engine: "reels-studio v4.2 (mascot-host + ui-stage-kit + jetlag-repurpose + viral-1line-dual + ui-sfx)"
  brand: "Reels Studio"
---

# Mascot Explainer Reels (3-Tier Vertical Blueprint)

Skill đóng gói công thức sản xuất video `9:16` (`1080x1920`, `30fps`) dạng giải thích trực quan có Mascot 3D dẫn chuyện, chạy trực tiếp qua `reels-studio` (`node bin/reels-studio.mjs` hoặc `reels`).

## 0. Ranh giới An toàn, Thương hiệu & Vệ sinh (`0` ngoại lệ)

- **Thương hiệu tùy biến theo người dùng:** Mặc định **`Reels Studio`** (truyền `--brand "TenThuongHieu"` để đổi Header, CTA Profile card và chữ ký video theo kênh của bạn).
- **Khóa tự động đăng:** Luôn giữ `publish_live: false`, `autoUploadEnabled: false`.
- **Vệ sinh chữ & đồ họa:**
  - `0` dấu gạch ngang dài em-dash (`U+2014`, thay bằng `·`, `:` hoặc dấu phẩy).
  - `0` chữ Hán (`[\u4e00-\u9fff]`).
  - `0` tick xanh giả (cấm badge xanh xác minh) và `0` màu tím AI slop mặc định (`#6366F1`, `#8B5CF6`).

---

## 1. Dây Chuyền Sản Xuất 1 Lệnh Trong `reels-studio`

### Mode A · Clip Demo Bọc Khung 3 Tầng (`--mode jetlag`)
Bọc clip demo/launch vào khuôn 3 tầng dọc `1080x1920` + 4s cuối tự chuyển sang CTA End-Card `cta-save-follow`:
```sh
node bin/reels-studio.mjs jetlag-repurpose \
  --mode jetlag \
  --clip demo.mp4 \
  --plan plan.json \
  --voiceover vo_48khz.wav \
  --mascot-mode loop \
  --brand "Reels Studio" \
  --out final-mode-a.mp4
```

### Mode B · Native UI Stage Motion (`--mode ui-stage`)
Dựng sân khấu 100% từ 6 component seekable của `ui-stage-kit` (`terminal-typing`, `data-table-lock`, `inbox-reticle`, `approval-click`, `orbital-timer`, `cta-save-follow`) + Mascot `rms` hoặc `loop`:
```sh
node bin/reels-studio.mjs jetlag-repurpose \
  --mode ui-stage \
  --plan plan-mode-b.json \
  --voiceover vo_48khz.wav \
  --mascot-mode rms \
  --brand "Reels Studio" \
  --out final-mode-b.mp4
```

### Các lệnh mô-đun lẻ hỗ trợ:
- `reels mascot-host --mode loop|rms [--audio vo.wav] [--mouth-cues cues.json] --brand "Reels Studio" --out mascot.mp4`
- `reels ui-stage ls` · `reels ui-stage scaffold all --out ./stages` · `reels ui-stage render cta-save-follow --brand "Reels Studio" --out cta.mp4`
- `reels ui-sfx ls` (20 Micro-SFX UI sạch bản quyền) · `reels ui-sfx synth --type ui-bookmark-snap --out snap.wav` · `reels ui-sfx apply media.mp4 --events events.json --lead-frames 2 --out sfx.mp4`

---

## 2. Kiến Trúc 3 Tầng Dọc Chuẩn Pixel (`1080x1920`, `30fps`)

| Tầng | Tọa độ Y (`px`) | Tỷ lệ | Nền & Viền | Quy tắc cứng |
| :--- | :--- | :--- | :--- | :--- |
| **Tầng 1 · Header Động** | `0..173` | `9.06%` | `#0D0C0B` + vạch đáy `6px #E73518` (`y=174..179`) | Dòng 1: Tên kênh/thương hiệu (`25px`, `700`, `#FFFFFF`). Dòng 2: Chapter Title (`35px`, `800`, `#E85A2A`, `white-space: nowrap`) |
| **Tầng 2 · Proof Stage** | `180..1149` (`1080x970`) | `50.52%` | `#08080C` / `#0F1214` + lưới `48px` + vạch đáy `6px #E73518` (`y=1150..1155`) | Stage UI động (Mode B) hoặc clip nguồn scale/pad sạch (Mode A) + 4s cuối `cta-save-follow` |
| **Tầng 3 · Phụ đề + Mascot** | `1156..1919` | `39.79%` | `#0D0C0B` | **Phụ đề (`viral-1line-dual`):** 1 dòng duy nhất (`4-7` từ, `<= 920px`, 0 hộp đen), chữ trắng `#FFFFFF` + từ khóa `[...]` `#E85A2A`. **Mascot (`mascot-host`):** 3D Clay Bear-Bot `420x420` (`loop 2.00s` hoặc `rms`) |

---

## 3. Pipeline Âm Thanh Phát Thanh (`-14 LUFS`, 0 Rè)

1. **Giọng đọc chính (Gemini AI Studio TTS):** `reels tts --provider gemini --voice Charon --key-source env --text @script.txt --out vo_48khz.wav` (`48kHz stereo` qua `soxr`, `0` `atempo` WSOLA, `0` lộ key).
2. **Giọng dự phòng offline (`VieNeu-TTS v3 Turbo`):** `reels tts --provider vieneu --voice "Mai Anh" --emotion news --text @script.txt --out vo_48khz.wav` (khóa mặc định `tempo=1.0`, lọc dịu `highpass=f=75,highshelf=f=6500:g=-2.5`, thêm `--raw-voice` nếu muốn thô).
3. **BGM & Micro-SFX:** Nhạc nền ấm `< 950Hz` nén sidechain dưới giọng; 20 UI Micro-SFX đặt sớm `2` frame trước mốc tương tác.
4. **Master Tuyến Tính Chống Dynamic AGC:** `applyPass2Loudnorm()` trong `jetlag-repurpose` chặn `normalization_type === "dynamic"`, chuyển sang `pure_linear_gain` với oversampled true-peak limiter (`192kHz alimiter`) + vòng đo `ebur128` giữ cứng trần `<= -1.5 dBTP` kể cả hậu-AAC (mục tiêu `-14.0 ± 0.5 LUFS`; nếu nguồn có crest factor quá cao sẽ ưu tiên giữ trần True Peak và báo `targets_met: false` kèm `loudness_shortfall_lu`).

---

## 4. Cổng Nghiệm Thu Bắt Buộc

1. `ffprobe`: xác nhận `1080x1920`, `30 fps`, `yuv420p`, `aac 48000 Hz`.
2. `ebur128` & `blackdetect`: giữ cứng `True Peak <= -1.5 dBTP` (tuyệt đối không vượt `-1.0 dBTP`), mục tiêu `-14.0 ± 0.5 LUFS` hoặc báo trung thực `true_peak_capped` / `loudness_shortfall_lu`, `0` khung đen.
3. Trích tối thiểu `4` keyframe PNG từ MP4 và kiểm tra thị giác: dấu tiếng Việt rõ nét, 0 tràn dòng phụ đề, Header & CTA đúng thương hiệu đã chọn, 0 badge xanh giả.
4. Quét vệ sinh: `0` em-dash (`\u2014`), `0` chữ Hán, `0` secret leak (`reels secret-scan . --fail-on-hit`).
