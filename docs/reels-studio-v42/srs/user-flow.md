---
type: user-flow
feature: "reels-studio-v42"
status: approved
version: 4.2.0
owner: "@ags-ba"
updated: 2026-12-09
links:
  - docs/reels-studio-v42/srs/spec.md
  - docs/reels-studio-v42/ascii-screen/main.md
changelog:
  - "2026-12-09 | /user-flow | Khóa luồng vận hành khóa cổng v4.2 và các nhánh lỗi E-reels-studio-v42-001..004"
---

# Luồng Người Dùng & AI Agent — Reels Studio v4.2

```mermaid
flowchart TD
  Start([Bắt đầu phiên dựng v4.2]) --> Inspect[Xem footage: filmstrip & audio-levels]
  Inspect -->|Tệp thiếu hoặc ghi đè nguồn E-reels-studio-v42-003| ErrMedia([Dừng và báo lỗi media])
  Inspect -->|Media hợp lệ| LoadGuide[Nạp style-profile & guide / builder-kit]
  LoadGuide -->|Mã guide hoặc scope sai E-reels-studio-v42-002| ErrGuide([Báo lỗi tra cứu guide])
  LoadGuide -->|Nạp thành công| Brief[Khởi tạo và nộp Brief edit hoặc ad]
  Brief --> Plan[Nộp kế hoạch Beat và kiểm mạch câu]
  Plan -->|Thiếu brief hoặc gãy mạch E-reels-studio-v42-001| ErrGate([Chặn cổng edit-flow])
  Plan -->|Kế hoạch đạt chuẩn| Approve[Duyệt checkpoint script và rough]
  Approve --> Cut[Lắp ghép assemble / keep-windows / speed-ramp & review-join]
  Cut --> Deliver[Nén compress-target 18 nền tảng hoặc sinh 5 ad-variants]
  Deliver -->|Sai nền tảng hoặc trần MB E-reels-studio-v42-004| ErrDeliver([Báo lỗi tham số xuất bản])
  Deliver -->|Đạt -14 LUFS và đúng trần MB| Done([Hoàn tất bàn giao MP4 sạch])
```
