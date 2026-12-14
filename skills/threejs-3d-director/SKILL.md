---
name: threejs-3d-director
description: Master Three.js, WebGL, procedural 3D-from-image (img2threejs), 3DViz Pro Max (223 recipes + 440 knowledge records), ThreeUI WebGL shader catalog, interactive 3D engineering sheets (inkworks), 3D cartoon Shorts, and scroll-film director. Orchestrates 6 MIT/Apache-2.0 3D skill packs in ~/.agents/packs/ and bridges straight to reels-studio --webgl Metal ANGLE 30fps rendering.
license: MIT
---

# Three.js & WebGL 3D Director (6 MIT/Apache-2.0 Packs — 1 Hub Slot)

Cổng vào duy nhất cho mọi dự án **Three.js 3D, WebGL, dựng mô hình 3D từ 1 ảnh tham chiếu, bản vẽ kỹ thuật 3D, thư viện 223 công thức 3D visualization, shader UI và 3D Cartoon Shorts** (phối hợp chặt với `blender-director` và `reels-studio`).

## 1. Các kho nguồn trên đĩa (`MIT` / `Apache-2.0`)
| Mục tiêu | Kho nguồn trên đĩa | Điểm mạnh cốt lõi |
|---|---|---|
| **1 ảnh tham chiếu → mô hình Three.js code** | `~/.agents/packs/img2threejs-img2threejs` | Procedural 100% code, có quality gate, sẵn animation (`Apache-2.0`) |
| **8 skill Three.js & Web 3D** | `~/.agents/packs/Moh4696-open-3d-skills` | Three.js scenes, scroll films, transparent video, camera rigs (`MIT`) |
| **Bản vẽ kỹ thuật 3D tương tác** | `~/.agents/packs/Moh4696-inkworks-skill` | How-it-works 3D engineering sheet (`MIT`) |
| **3D Cartoon Story Shorts** | `~/.agents/packs/fahniazz-claude-shorts-skills` | Three.js + Remotion cartoon shorts pipeline (`MIT`) |
| **223 công thức 3D Visualization & Blender** | `~/.agents/packs/viettranx-3dviz-pro-max` | 223 recipes, 440 knowledge records, 22 proved kits, quy trình 10 bước (`MIT` · đã kiểm toán sạch MIT) |
| **Shader & WebGL UI Components (Community)** | `~/.agents/packs/mengto-threeui-catalog` | Shader GLSL & component WebGL React/Three.js (`MIT` Community · đã gỡ tracking/media nặng; luôn kiểm `ASSET-LICENSES.md` trước khi thương mại hóa asset) |

## 2. Nguyên tắc bắt buộc khi render Three.js trên máy macOS
- **Không dùng `three.min.js` UMD cũ** (đã bỏ từ r150); luôn dùng ESM `three.module.min.js` đặt cùng thư mục HTML (`<script type="module">`).
- **Luôn bật Metal ANGLE:** render deterministic 30fps bằng `reels motion-render index.html --webgl --fps 30 --duration <sec> --out out.mp4` (chỉ ~44s cho 465 frame 1080×1920, không dùng SwiftShader CPU chậm).
- Khi cần asset phức tạp (nhân vật rigged, kiến trúc chi tiết, cloth/physics): gọi `blender-director` xuất `.glb` từ **Blender 5.3.0**, rồi nạp vào Three.js `GLTFLoader`.
- Luôn xuất contact sheet và soi mắt ánh sáng, độ tương phản, safe-zone 9:16 trước khi ghép giọng **VieNeu 48kHz** và master **-14 LUFS / TP <= -1.5 dBTP**.
