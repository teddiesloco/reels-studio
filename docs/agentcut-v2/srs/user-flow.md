---
type: user-flow
feature: "agentcut-v2"
status: approved
version: 2.0.0
owner: "@ags-ba"
updated: 2026-11-25
links:
  - "docs/agentcut-v2/srs/spec.md"
  - "docs/agentcut-v2/api/api-map.md"
  - "docs/agentcut-v2/userstories/us-001.md"
---

# Luồng Người Dùng & Trạng thái Nghiệp vụ — AgentCut v2

## 1. Luồng Tổng thể Sản xuất Video Đa Agent (CLI + MCP + Studio)

```mermaid
flowchart TD
  S0["Agent gọi agentcut setup / doctor --json"] --> D1{"Đủ ffmpeg/ffprobe?"}
  D1 -- "Không" --> E1["Trả E-agentcut-v2-001 kèm hướng dẫn cài"]
  D1 -- "Có" --> S1["Nạp nguồn: fetch / inspect / broll / redact"]
  S1 --> D2{"Nguồn hợp lệ?"}
  D2 -- "Không" --> E2["Trả E-agentcut-v2-002 hoặc E-agentcut-v2-006"]
  D2 -- "Có" --> S2["Âm thanh: tts + transcribe + viral-score + synth + mix"]
  S2 --> S3["Dựng hình: split-podcast / compose / render"]
  S3 --> D3{"Lược đồ & đường dẫn sạch?"}
  D3 -- "Không" --> E3["Trả E-agentcut-v2-003 hoặc E-agentcut-v2-005"]
  D3 -- "Có" --> S4{"Render thành công?"}
  S4 -- "Không" --> E4["Trả E-agentcut-v2-004"]
  S4 -- "Có" --> S5["Kiểm định: check + review gate + deliver"]
  S5 --> S6["Mở Local Studio 127.0.0.1 ghim comment hoặc bàn giao MP4 + contact sheet"]
  E1 --> DoneErr([Exit: error JSON])
  E2 --> DoneErr
  E3 --> DoneErr
  E4 --> DoneErr
  S6 --> Done([Exit: Final MP4 + contact-sheet.jpg])
```

## 2. Luồng Đẩy Tải Cloud VPS (`remote`)

```mermaid
flowchart LR
  M1["Mac 8GB gọi agentcut remote --host vps-cloud --cmd ..."] --> V1{"Host & remote path hợp lệ?"}
  V1 -- "Không" --> VERR["Chặn fail-closed E-agentcut-v2-005 / 006"]
  V1 -- "Có" --> V2["Upload qua SCP -> chạy allowlisted subcommand trên VPS -> kéo MP4 về"]
  V2 --> VOK["Chạy check cục bộ & mở Studio xem thành phẩm"]
  VERR --> DoneErrV([Exit: remote error JSON])
  VOK --> DoneV([Exit: remote complete])
```

## 3. Luồng Trạng thái Cổng Duyệt (`review`)

```mermaid
stateDiagram-v2
  [*] --> Pending: Khởi tạo dự án
  Pending --> Stamped: review stamp A/B0/B/C (reviewer != author)
  Stamped --> Stale: Tệp nguồn đổi SHA-256
  Stale --> Stamped: Duyệt lại trên SHA-256 mới
  Stamped --> Delivered: deliver xuất bản chính thức
  Delivered --> [*]
```
