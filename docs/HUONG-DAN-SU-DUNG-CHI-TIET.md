# Hướng Dẫn Sử Dụng Chi Tiết Reels Studio v4.1 (Từ A Đến Z Cho Người Mới & Creator)

Tài liệu này dành cho **người làm nội dung, chủ shop, marketer, chuyên gia và đội ngũ sản xuất video tại Việt Nam**. Dù bạn **chưa từng mở cửa sổ dòng lệnh** hay đã quen làm việc cùng các trợ lý AI (`Google Antigravity`, `Claude Code`, `Codex`, `Cursor`), bạn đều có thể tạo ra video dọc 9:16 sắc nét, phụ đề tiếng Việt chuẩn dấu, âm thanh 48kHz cân bằng `-14 LUFS` sạch không rè và không dính logo mờ (0 watermark).

---

## Chuẩn Bị Nhanh Trong 1 Phút (Chỉ Làm 1 Lần Đầu Tiên)

Trước khi bắt đầu, máy tính của bạn chỉ cần có **Node.js (bản 20 trở lên)** và **FFmpeg** (bộ giải mã hình ảnh/âm thanh miễn phí).

- **Nếu bạn dùng cùng AI Agent (`Antigravity`, `Claude Code`, `Codex`):** Bạn **không cần tự cài tay**. Chỉ cần nhắn: *"Kiểm tra máy và cài giúp mình những gì Reels Studio còn thiếu"*, trợ lý AI sẽ tự chạy lệnh kiểm tra, giải thích bằng tiếng Việt từng công cụ còn thiếu để làm gì, xin phép bạn 1 câu rồi tự cài đặt trọn gói.
- **Nếu bạn tự mở trên máy:**
  - **macOS:** Mở Terminal gõ `brew install node ffmpeg`
  - **Windows:** Mở PowerShell gõ `winget install OpenJS.NodeJS.LTS Gyan.FFmpeg`
- **Lưu ý về cách gõ lệnh trong tài liệu này:**
  - Nếu bạn đã chạy `./scripts/install.sh` (hoặc `npm link` trong thư mục dự án), bạn gọi ngắn gọn bằng chữ `reels ...` như bên dưới.
  - Nếu bạn chạy trực tiếp trong thư mục vừa tải về mà chưa cài lệnh toàn cục, hãy thay chữ `reels` ở đầu câu bằng `node bin/reels-studio.mjs` (ví dụ: `node bin/reels-studio.mjs doctor --pretty`).

---

## Lộ Trình 1: Không Cần Biết Gõ Lệnh — Nhấp Đúp & Dựng Trên Giao Diện Web

Lộ trình này thiết kế riêng cho Creator, biên tập viên và chủ shop muốn thao tác hoàn toàn bằng chuột trên trình duyệt.

### Bước 1: Nhấp đúp mở xưởng dựng phim cục bộ
Mở thư mục `reels-studio` trên máy tính của bạn:
- **Trên máy Mac (macOS):** Nhấp đúp vào file **`CHAY-REELS-STUDIO.command`**. *(Mẹo: Nếu lần đầu mở macOS hiện bảng hỏi bảo mật, bạn bấm chuột phải vào file `CHAY-REELS-STUDIO.command` → chọn **Open / Mở** → bấm **Open** xác nhận 1 lần duy nhất).*
- **Trên máy Windows:** Nhấp đúp vào file **`CHAY-REELS-STUDIO.bat`**.

Ngay lập tức, hệ thống tự tạo thư mục làm việc `./work`, cấp mã bảo mật riêng cho máy của bạn và tự bật trình duyệt tại địa chỉ **`http://127.0.0.1:7717`** (mọi video và dữ liệu nằm 100% trên ổ cứng máy bạn, không tải lên máy chủ lạ).

### Bước 2: Làm chủ 3 chế độ làm việc nhanh (Task-First)
Ngay đầu màn hình giao diện `127.0.0.1:7717`, bạn sẽ thấy thanh **Chọn nhanh chế độ làm việc (Task-First)** cùng thanh trạng thái hợp nhất kết nối trực tiếp vào cơ sở dữ liệu `reels.db`:

1. **Chế độ 1 — Cắt Clip Ngắn + CapCut Draft (`AutoClip VN`):**
   - Dành cho bạn khi có sẵn video dài (livestream bán hàng, podcast, buổi dạy Zoom, video phỏng vấn).
   - Chọn đường dẫn file video dài → chọn số lượng clip muốn trích xuất (ví dụ `Top 3` đoạn hấp dẫn nhất, mỗi đoạn `20–35 giây`), chọn kiểu khung hình (`Cắt đầy khung 9:16`, `Nền mờ Blur`, hoặc `Chia đôi trên/dưới`) và kiểu chữ (`Karaoke Việt nổi chữ vàng`, `Hormozi chữ đậm`, `Editorial tối giản`).
   - Nếu cạnh video gốc đã có sẵn file phụ đề `.srt` hoặc `.vi.srt`, hệ thống tự động tận dụng ngay mà không bắt máy chạy nhận diện giọng nói lại từ đầu.
   - Tích chọn ô **"Xuất kèm thư mục CapCut Desktop Draft (draft_content.json)"** rồi bấm chạy để vừa nhận file `.mp4` đăng ngay, vừa nhận thư mục nháp mở tiếp trên CapCut máy tính.

2. **Chế độ 2 — Thuyết Minh Tiếng Việt (VieNeu 48kHz & Gemini TTS):**
   - Dành cho kênh review, kể chuyện, tin tức, hướng dẫn không lộ mặt (faceless) hoặc cần lọc sạch âm thanh quay bằng điện thoại.
   - Dán kịch bản tiếng Việt vào ô soạn thảo, chọn bộ giọng **VieNeu-TTS v3 Turbo 48kHz** (miễn phí 100%, chạy ngay trên máy) hoặc **Gemini TTS 48kHz**, chọn 1 trong 7 sắc thái cảm xúc (`storyteller` kể chuyện, `energetic` năng lượng, `news` bản tin, `calm` điềm tĩnh, `dramatic` kịch tính, `warm` ấm áp, `urgent` gấp gáp).
   - Bấm tạo để nhận file giọng đọc 48kHz kèm file phụ đề `.srt` khớp chính xác từng câu, âm lượng cân chuẩn `-14 LUFS` và khóa trần `<= -1.5 dBTP` chống rè loa điện thoại.

3. **Chế độ 3 — Xưởng Motion & 3D (Pro Studio):**
   - Mở toàn bộ kho **25 mẫu đồ họa chuyển động (Executable MIT Templates)**, công cụ xuất thử nhiều phong cách cùng lúc (`restyle` + trang so sánh `gallery.html`), trình chỉnh màu/chữ tức thì **Zero-Token Editor** (đổi bảng màu, cỡ chữ, vị trí tiêu đề không tốn 1 đồng phí AI), bản đồ tuyến đường 3D (`map-route`), mô hình thế giới giấy nổi (`papercraft`) và bàn dựng tiền kỳ điện ảnh 3D (`director3d`).

### Bước 3: Dùng Kho Mẫu & Prompt 1-Chạm
- Tại bảng **Kho Mẫu & Prompt 1-Chạm** trên giao diện (hoặc bấm tổ hợp phím tắt `Cmd + K` trên Mac / `Ctrl + K` trên Windows để mở thanh tìm kiếm nhanh), bạn có thể lọc mẫu theo ngành: *Bán hàng Flash Sale, Bất động sản, Quán ăn F&B, Chuyên gia tư vấn, Tóm tắt PDF/Web, Hoạt hình 3D*.
- Chọn 1 thẻ mẫu → điền tên sản phẩm, mức giá, hoặc dán nội dung của bạn vào các ô gợi ý sẵn → bấm **Chạy ngay** để xưởng tự dựng video hoàn chỉnh.

### Bước 4: Duyệt video và Ghim điểm sửa trực tiếp lên khung hình — Pin-on-Frame `(x, y, t)`
Khi video nháp hiện lên màn hình xem trước ở giữa giao diện:
1. **Bật lưới vùng an toàn 9:16 (Safe-Zone HUD):** Bấm nút bật khung mô phỏng giao diện `TikTok`, `Reels` hoặc `YouTube Shorts` đè lên video để kiểm tra ngay xem dòng chữ nào có bị dãy nút Tim/Bình luận bên phải hay ô mô tả bên dưới che mất không.
2. **Tua nhanh bằng bàn phím:** Dùng phím `Space` (Phát / Tạm dừng), phím mũi tên `←` / `→` (lùi hoặc tiến từng giây).
3. **Chấm ghim trực tiếp lên chỗ cần sửa (`Pin-on-Frame`):**
   - Tạm dừng ở đúng giây bạn chưa ưng ý, bấm phím **`P`** (hoặc bấm nút **Ghim lên khung hình**).
   - Đưa chuột **nhấp thẳng vào đúng vị trí trên mặt video** (ví dụ nhấp vào góc chữ bị lệch hoặc vị trí muốn chèn ảnh minh họa). Hệ thống tự ghi lại chính xác bộ ba tọa độ **`(x_pct, y_pct, time_sec)`** (tỷ lệ ngang `x%`, tỷ lệ dọc `y%`, và mốc thời gian `t` giây) vào `review/comments.json`.
   - Gõ ghi chú ngắn bằng tiếng Việt, ví dụ: *"Đổi chữ màu vàng to hơn ở vị trí này"* hoặc *"Che mờ số điện thoại ở góc này"*.
   - Bấm nút 1 chạm **"Sửa ghim này"**: Giao diện sẽ tự chuyển đúng tọa độ và mốc giây đó cho AI Agent đang cài trên máy bạn sửa lại bản mới (hoặc bạn bấm **Copy lệnh /fix** dán vào cửa sổ chat với AI).

### Bước 5: Mở tiếp dự án trong CapCut Desktop để tinh chỉnh tự do
Khi bạn bật tùy chọn xuất **CapCut Desktop Draft**, Reels Studio sẽ sinh ra một thư mục dự án chứa `draft_content.json` và `draft_meta_info.json` với từng lớp video, lớp âm thanh và lớp chữ tách rời (không bị nung cứng vào một cục MP4). Để mở lên trên phần mềm CapCut máy tính:
1. Mở phần mềm **CapCut** trên máy tính → bấm biểu tượng **Cài đặt (hình bánh răng)** ở góc trên phải → chọn **Global Settings / Cài đặt** → xem dòng đường dẫn **Save to / Lưu vào** (đây là thư mục `CapCut Drafts` trên máy bạn):
   - Trên macOS thường là: `~/Movies/CapCut/User Data/Projects/com.lveditor.draft/`
   - Trên Windows thường là: `C:\Users\<Tên_Máy>\AppData\Local\CapCut\User Data\Projects\com.lveditor.draft\`
2. Copy nguyên thư mục nháp mà Reels Studio vừa xuất (ví dụ `./work/clips/capcut-draft-01`) thả vào trong thư mục `com.lveditor.draft` đó.
3. Quay lại màn hình trang chủ CapCut Desktop, dự án sẽ hiện ngay ở đầu danh sách — nhấp mở ra là có sẵn toàn bộ các nhát cắt, nhạc và chữ trên timeline để bạn kéo thả tùy ý!

---

## Lộ Trình 2: Nhắn Tiếng Việt Tự Nhiên Cho AI Agent (Agent Tự Làm Từ A-Z)

Nếu bạn đang dùng **`Google Antigravity (agy)`**, **`Claude Code`**, **`Codex`**, **`Cursor`**, **`OpenCode`** hoặc **`VS Code`**, bạn chỉ cần kết nối Reels Studio 1 lần duy nhất bằng lệnh:

```bash
node bin/reels-studio.mjs install-hosts --host all
```

Từ lúc này trở đi, **bạn không cần nhớ tên lệnh kỹ thuật**. Hãy coi AI Agent là người dựng phim riêng của bạn. Khi bạn giao việc, Agent sẽ tự tuân thủ **Giao thức AI Co-Pilot 5 chặng**:
1. Tự kiểm tra công cụ trên máy (`doctor`), thiếu gì hỏi bạn 1 câu rồi tự cài.
2. Đọc file video/tài liệu của bạn, báo lại độ dài, âm lượng gốc và đề xuất câu mở đầu (Hook).
3. Hỏi bạn xác nhận phương án (dọc hay ngang, giọng đọc nào, kiểu phụ đề nào, có xuất nháp CapCut không).
4. Tự chạy chuỗi lệnh dựng phim ngầm và báo tiến độ bằng tiếng Việt dễ hiểu.
5. Tự đo kiểm chất lượng (`check` — không khung hình đen, không mất tiếng, chuẩn `-14 LUFS`, 0 rè) rồi gửi đường dẫn file hoàn chỉnh cho bạn xem.

### Mẹo nhắn cho AI để ra đúng ý ngay từ lần đầu (Công thức 4 dòng)
Bạn chỉ cần nhắn tự nhiên có đủ 4 thông tin: **(1) File hoặc ý tưởng đầu vào → (2) Kiểu video mong muốn → (3) Giọng điệu / đối tượng xem → (4) File đầu ra cần nhận**.

### 6 câu nhắn mẫu copy dán thẳng vào khung chat AI Agent

1. **Khi chỉ mới có ý tưởng trong đầu:**
   > *"Dùng Reels Studio làm giúp mình 1 video dọc 20 giây chủ đề '3 sai lầm làm quảng cáo quán cà phê đốt tiền vô ích', giọng đọc nam dứt khoát, phụ đề karaoke nổi chữ vàng, âm thanh sạch không rè."*

2. **Khi có video quay dài muốn cắt thành nhiều clip ngắn:**
   > *"Trong thư mục này có file `buoi-chia-se.mp4` và `buoi-chia-se.srt`. Dùng Reels Studio tìm giúp mình 3 đoạn cuốn nhất dài khoảng 30 giây, cắt sang khung dọc 9:16, gắn phụ đề karaoke tiếng Việt và xuất kèm dự án CapCut Desktop vào `./work/shorts`."*

3. **Khi tự quay điện thoại bị nói vấp, nghỉ lấy hơi nhiều:**
   > *"Hậu kỳ giúp mình file `quay-tho.mp4`: cắt bỏ các khoảng im lặng ngập ngừng, giữ khuôn mặt mình luôn ở giữa khung 9:16, zoom nhẹ 1.12x đổi nhịp, chỉnh màu trong trẻo, lọc sạch tiếng ồn phòng và xuất thêm 1 bản nhẹ dưới 20 MB để mình gửi qua Zalo duyệt."*

4. **Khi có sẵn file PDF / Word báo cáo hoặc link bài viết:**
   > *"Đọc file `./tai-lieu/bao-cao-thi-truong.pdf` này, tóm tắt các số liệu đắt giá nhất và dựng thẳng thành 1 video giải thích 9:16 có giọng đọc tiếng Việt 48kHz lưu ra `./work/tom-tat-bao-cao.mp4`."*

5. **Khi muốn thử nhiều phong cách đồ họa cho cùng 1 nội dung:**
   > *"Với kịch bản so sánh chi phí vận hành này, hãy dùng Reels Studio xuất thử cùng lúc ra 4 phong cách khác nhau (`vox-collage`, `papercut-reel`, `rough-whiteboard`, `elevated-editorial`) kèm trang `gallery.html` để mình mở xem cạnh nhau chọn bản ưng nhất."*

6. **Khi làm video giới thiệu đường đi tới dự án Bất động sản / Cửa hàng:**
   > *"Dựng cho mình video bản đồ 3D đường bay từ Nhà Thờ Đức Bà (10.7798, 106.6990) qua Cầu Ba Son (10.7805, 106.7079) tới Khu Đô Thị Thủ Thiêm (10.7725, 106.7218), giao diện đêm viền vàng sang trọng, tự tính số km và phút chạy xe, xuất MP4 30fps."*

---

## Lộ Trình 3: Bảng Tra Cứu Nhanh 15 Tình Huống Thực Chiến ("Có X → Muốn Y → Gõ 1 Lệnh")

Dành cho người thích sự tốc độ: tra đúng nguyên liệu bạn đang có ở cột trái, copy đúng câu lệnh ở cột phải chạy là ra sản phẩm.

| # | Tôi đang có nguyên liệu (X) | Tôi muốn làm ra video (Y) | Dùng đúng lệnh này |
| :--- | :--- | :--- | :--- |
| **1** | Chỉ có **1 dòng ý tưởng chữ** (chưa có kịch bản hay ảnh/clip) | Ra ngay 1 video dọc 9:16 hoàn chỉnh có hình, giọng đọc & nhạc sạch cho người mới | `reels quick "3 mẹo pha cà phê phin đậm vị tại nhà" --out-dir ./work/quick-01` |
| **2** | Chưa biết viết kịch bản thế nào cho hay | Lấy khung kịch bản mẫu theo ngành trong kho Prompt có sẵn rồi điền chữ vào | `reels prompts ls` → `reels prompts fill flash-sale --vars "product=Máy ép chậm,discount=35%"` |
| **3** | Có **video dài / Podcast / Livestream / Zoom** (`30–120 phút`) | Tự cắt ra Top 3–5 clip ngắn điểm hook cao nhất + phụ đề Karaoke Việt + nháp CapCut | `reels autoclip-vn ./podcast-dai.mp4 --out-dir ./work/clips --top 3 --clip-sec 30 --caption-style karaoke --capcut` |
| **4** | Có **video quay nói chuyện (Talking-Head)** bị vấp, thở dài, lệch mặt | Tự cắt khoảng lặng, bám mặt YuNet giữa khung, zoom `1.10x`, áp màu `crisp`, phụ đề + SFX 0 rè | `reels footage-edit ./quay-tho.mp4 --out ./work/talk-dep.mp4 --aspect 9:16 --face-track --punch-zoom 1.10 --lut crisp --tonal-preset vlog --lufs -14` |
| **5** | Có file **Tài liệu `.pdf`, `.docx`, `.epub`, `.md`, `.txt`** | Bóc ý chính an toàn và dựng thẳng thành video giải thích `.mp4` | `reels doc-video --input ./tai-lieu.pdf --lang vi --max-scenes 6 --out ./work/doc-plan.json --out-video ./work/doc-reel.mp4` |
| **6** | Có **đường link bài báo hoặc trang web (`https://...`)** | Đọc nội dung trang web và xuất thẳng ra video tin tức / kiến thức `.mp4` | `reels doc-video --url "https://example.com/bai-viet-moi" --lang vi --out ./work/web-plan.json --out-video ./work/web-reel.mp4` |
| **7** | Có **link trang sản phẩm** hoặc thông tin mặt hàng cần chạy quảng cáo | Xuất ngay 1–3 phương án video bán hàng A/B/C (công thức PAS / AIDA / UGC) ra `.mp4` | `reels product-video --url "https://shop.vn/san-pham-a" --name "Nồi chiên hơi nước" --price "2.490k" --framework pas --variants 3 --out ./work/sp.json --out-video ./work/sp-ads.mp4` |
| **8** | Có **tọa độ các điểm giao thông / dự án Bất động sản** | Video bản đồ 3D bay dọc tuyến đường, tự đo số km & thời gian di chuyển (0 tốn API key) | `reels map-route --stops "Quận 1,10.7769,106.7009;Thủ Thiêm,10.7725,106.7218;Dự Án Mới,10.7882,106.7495" --theme dark-gold --title "KẾT NỐI TRUNG TÂM 8 PHÚT" --out-dir ./work/bds --render --out ./work/bds-map.mp4` |
| **9** | Làm **Menu quán ăn, Quán cà phê, Khai trương cửa hàng** | Khởi tạo trọn bộ kịch bản 5 cảnh F&B hoặc xuất video bảng giá truyện tranh bùng nổ | `reels marketing-kit scaffold fnb-menu --topic "Combo Bún Chả Hà Nội Trưa" --out ./work/fnb-01` *(hoặc `reels template render comic-hype --title "MUA 1 TẶNG 1 HÔM NAY" --out-dir ./work/hype --render --out ./work/hype.mp4`)* |
| **10** | Có **video quay màn hình phần mềm / SaaS** (kèm thông tin khách cần che) | Ghép màn hình + webcam sang 9:16 và tự làm mờ vùng nhạy cảm ở các góc | `reels screen-edit --screen ./demo-app.mp4 --webcam ./cam.mp4 --aspect 9:16 --auto-mask-corners --blur 18 --out ./work/saas-demo.mp4` |
| **11** | Có **1 nội dung JSON/tiêu đề** muốn thử nhiều giao diện từ kho **25 mẫu MIT** | Tìm mẫu phù hợp, xuất cùng lúc nhiều phong cách và mở `gallery.html` so sánh cạnh nhau | `reels template search "so sánh"` → `reels template restyle --templates vox-collage,papercut-reel,option-compare,elevated-editorial --title "Tự Làm Hay Thuê Ngoài?" --out-dir ./work/so-sanh --render` |
| **12** | Có **1 tấm ảnh chân dung MC / Founder** + **1 file thu âm giọng nói** | Tạo video người dẫn chương trình AI nhép môi (Lip-Sync) khớp khẩu hình tự nhiên | `reels lip-sync --image ./chan-dung.png --audio ./giong-doc.wav --provider fal --preset omnihuman --out ./work/mc-ai.mp4` *(chạy nội bộ 0 tốn phí dùng `--provider local-card`)* |
| **13** | Có **1 ảnh sản phẩm / nhân vật mẫu** cần biến thành cảnh quay chuyển động | Tạo cảnh quay AI thế hệ mới từ ảnh gốc (hoặc chuyển động chiều sâu 2.5D offline 0đ) | `reels video-ai create --preset veo-3.1 --ref-image ./san-pham.png --prompt "Ánh sáng nắng sớm chiếu qua bàn gỗ, máy quay đẩy nhẹ" --aspect 9:16 --out ./work/canh-ai.mp4` *(offline 0đ: `reels depth-25d ./san-pham.png --out ./work/anh-25d.mp4`)* |
| **14** | Có **video cũ bị mờ, hơi rung nét hoặc quay tối bị nhiễu hạt** | Nâng độ sắc nét cạnh hình hoặc khử nhiễu điện ảnh sạch sẽ trước khi đăng | `reels upscale ./video-mo.mp4 --mode crisp-cas --out ./work/video-net.mp4` *(quay tối nhiều hạt dùng `--mode cinema-denoise`; hoạt hình dùng `--mode anime4k-fast`)* |
| **15** | Muốn làm **Sân khấu 3D Pop-Out chuyên gia**, **Thế giới giấy Pop-Up** hoặc **Xoay file `.glb` Blender** | Tách nền người nói nhô qua đường chia 65/35, mở mô hình giấy 3D hoặc xoay sản phẩm 3D | `reels popout-split --top ./minh-hoa.mp4 --speaker ./nguoi-noi.mp4 --out ./work/popout.mp4` *(Thế giới giấy: `reels papercraft init --dir ./work/giay --preset reel-9x16` → `reels papercraft render --dir ./work/giay --out ./work/giay.mp4`)* |

---

## Kinh Nghiệm Chạy Mượt Trên Máy Cấu Hình Vừa (MacBook / Laptop 8GB RAM)

Reels Studio v4.1 tích hợp sẵn bộ đo cấu hình tự động (`hardware-profile`) và bộ thu dọn tiến trình mồ côi (`orphan-reaper`), giúp các dòng máy phổ thông như **MacBook Air M1/M2 8GB RAM** hay laptop Windows văn phòng vẫn dựng video ổn định mà không bị tràn bộ nhớ:

1. **Giới hạn 1–2 luồng khi chạy hàng loạt (`--concurrency`):**
   - Khi cần xuất 10–20 video liên tiếp bằng `reels batch` hoặc `reels batch-resume`, hãy giữ `--concurrency 1` (trên máy 8GB RAM đang mở nhiều tab Chrome) hoặc `--concurrency 2` (mặc định an toàn):
     ```bash
     reels batch-resume --manifest ./work/batch.json --state ./work/state.json --concurrency 1 --resume
     ```
   - Lỡ hết pin hoặc cần gập máy đi ra ngoài? Cứ tắt bình thường — lần sau chạy lại đúng lệnh có `--resume`, hệ thống đối chiếu mã băm SHA-256 sẽ bỏ qua toàn bộ các clip đã xong và chỉ làm tiếp từ clip đang dở.

2. **Tận dụng phụ đề `.srt` có sẵn để bỏ qua bước chạy Whisper nặng RAM:**
   - Bộ điều phối `ProcessorContract v1` trong `autoclip-vn` luôn kiểm tra theo thứ tự: **Bộ nhớ đệm `reels.db` → cờ `--subs` bạn truyền vào → file `.vi.srt` hoặc `.srt` nằm cùng thư mục với video gốc**.
   - Nếu video tải từ YouTube/CapCut/Zoom đã có sẵn file `.srt`, hãy đặt nó cùng tên cạnh video gốc (ví dụ `bai-giang.mp4` và `bai-giang.vi.srt`), máy sẽ tiết kiệm được 100% thời gian và RAM nhận diện giọng nói!

3. **Chọn chế độ nhẹ cho Giọng đọc, Tách nền và Làm nét:**
   - **Giọng đọc tiếng Việt:** Trên máy 8GB RAM, nếu muốn đọc kịch bản dài nhanh gọn mà không ngốn RAM, dùng VieNeu chế độ gọn `--provider vieneu --mode v3nano` hoặc gọi qua `--provider gemini` (xử lý trên đám mây, trả về file WAV 48kHz tức thì).
   - **Tách nền chủ thể (`cutout`, `text-behind`, `popout-split`):** Giữ mặc định `--model u2netp` (chỉ tốn vài chục MB RAM, chạy cực nhanh) thay vì bật `birefnet-general-lite` vốn dành cho máy 16GB+ RAM.
   - **Làm nét video (`upscale`):** Ưu tiên `--mode crisp-cas` hoặc `--mode anime4k-fast` chạy trực tiếp trên bộ lọc FFmpeg siêu tốc thay vì khử nhiễu nặng trên video quá dài.
   - **Đồ họa 3D (`director3d`, `papercraft`, `map-route`, `glb-showcase`):** Giữ mặc định `--gl-backend auto` để máy Mac Apple Silicon tự kích hoạt nhân đồ họa **Metal ANGLE** phần cứng, vừa mượt 30fps vừa mát máy.

4. **Đẩy việc nặng lên máy chủ VPS (nếu bạn có VPS Linux) & Xuất bản nhẹ gửi Zalo:**
   - Với các file ghi hình hội thảo dài 2–3 tiếng, bạn có thể đẩy thẳng lên VPS xử lý rồi tự tải thành phẩm về máy bằng 1 dòng:
     ```bash
     reels remote --host render-server --upload ./hoi-thao-2h.mp4 --remote-workdir jobs/ht01 --cmd "autoclip-vn hoi-thao-2h.mp4 --out-dir clips --top 5" --pull clips --pull-dir ./work/tu-vps
     ```
   - Trước khi gửi video qua Zalo/Telegram cho khách hoặc sếp duyệt, nén ra bản nhẹ dưới 20 MB giữ nguyên độ nét điện thoại bằng:
     ```bash
     reels mobile-copy ./work/master.mp4 --out ./work/gui-zalo.mp4 --max-mb 18 --max-width 720
     ```

---

## Xử Lý Nhanh 6 Lỗi Hay Gặp Nhất

### 1. Báo lỗi thiếu `ffmpeg`, `ffprobe` hoặc phiên bản `Node.js < 20`
- **Triệu chứng:** Cửa sổ báo `[LỖI] Máy chưa cài Node.js >= 20` hoặc mã lỗi `TOOL_MISSING` thiếu `ffmpeg`.
- **Cách xử lý 1 bước:**
  - Trên macOS: chạy `brew install node ffmpeg` rồi đóng Terminal mở lại.
  - Trên Windows: chạy `winget install OpenJS.NodeJS.LTS Gyan.FFmpeg` rồi đóng cửa sổ mở lại.
  - Kiểm tra lại toàn bộ sức khỏe máy bằng lệnh: `reels doctor --pretty`.

### 2. Phụ đề tiếng Việt bị che khuất bởi nút TikTok/Reels hoặc câu chữ quá dài khó đọc
- **Triệu chứng:** Đăng video lên TikTok/Reels thì chữ đè vào tên tài khoản bên dưới hoặc cột nút Tim/Share bên phải; câu phụ đề dài 3–4 dòng.
- **Cách xử lý:**
  - Trước khi thu âm, kiểm tra kịch bản bằng `reels vi-script --text @kich-ban.txt --target-sec 30` để hệ thống chỉ ra ngay câu nào dài quá 18 từ.
  - Dùng kiểu chữ `--caption-style karaoke` hoặc `--style hormozi` (tự động ngắt mỗi cụm 3–4 chữ, dùng font `Be Vietnam Pro` không vỡ dấu và neo trong vùng an toàn cách đáy `420px`, cách đỉnh `220px`).
  - Quét kiểm tra vùng an toàn trước khi đăng bằng: `reels caption-guard ./work/video.mp4 --platform tiktok`.

### 3. Âm thanh bị rè loa điện thoại, vỡ tiếng hoặc nhạc nền quá to át mất giọng nói
- **Triệu chứng:** Nghe trên tai nghe thì bình thường nhưng mở loa ngoài iPhone/Android ở mức âm lượng lớn thì tiếng nói bị khàn rè, hoặc nhạc dập át mất lời thoại.
- **Cách xử lý:**
  - Tuyệt đối không dùng các phần mềm ngoài kéo âm lượng thủ công vượt ngưỡng `0 dB`.
  - Đưa video qua bộ chuẩn hóa phòng thu của Reels Studio:
    ```bash
    reels audio-enhance ./video-goc.mp4 --out ./work/am-thanh-sach.mp4 --preset podcast --lufs -14
    ```
  - Khi trộn giọng đọc với nhạc nền bằng `reels mix` hoặc `reels ai-host`, hệ thống tự động ép nhạc nền lùi xuống (sidechain ducking) mỗi khi có tiếng người nói và khóa đỉnh âm thanh True Peak `<= -1.5 dBTP` đảm bảo sạch 0 rè trên mọi loa điện thoại.

### 4. Đang xuất video dài thì lỡ tắt cửa sổ, cúp điện hoặc máy báo tác vụ bị kẹt
- **Triệu chứng:** Lần trước đang render dở thì đóng máy, mở lại sợ còn tiến trình `ffmpeg` chạy ngầm gây nóng máy hoặc hỏng file dữ liệu.
- **Cách xử lý:**
  - Bạn chỉ cần mở lại giao diện Web `CHAY-REELS-STUDIO` hoặc chạy bất kỳ lệnh mới nào: bộ dọn dẹp `orphan-reaper` sẽ tự động tìm và tắt sạch các tiến trình con mồ côi từ phiên cũ, đồng thời cơ sở dữ liệu `reels.db` (chế độ SQLite WAL chống hỏng file) sẽ tự chuyển trạng thái việc đang chạy dở sang `interrupted` để bạn bấm chạy lại an toàn.
  - Tuyệt vời hơn, Reels Studio luôn xuất file qua thư mục tạm an toàn rồi mới ghi nguyên tử ra đích, nên **không bao giờ làm hỏng hay ghi đè mất file video gốc của bạn**.

### 5. Tính năng 3D / Tách nền / Giọng đọc offline báo thiếu gói Python (`playwright`, `rembg`, `faster-whisper`, `vieneu`)
- **Triệu chứng:** Các lệnh cơ bản cắt ghép chạy bình thường, nhưng khi gọi `director3d`, `papercraft`, `cutout` hoặc `tts --provider vieneu` thì báo thiếu thư viện Python.
- **Cách xử lý:**
  - Chạy `reels doctor --pretty` để xem chính xác dòng lệnh cài gợi ý cho hệ điều hành của bạn.
  - Khuyên dùng môi trường Python riêng tại `~/.reels-studio/venv` để sạch máy:
    ```bash
    python3 -m venv ~/.reels-studio/venv
    ~/.reels-studio/venv/bin/pip install --upgrade pip playwright pillow numpy rembg faster-whisper
    ~/.reels-studio/venv/bin/playwright install chromium
    ```
  - Reels Studio sẽ tự động nhận diện Python và các thư viện bên trong `~/.reels-studio/venv` mà bạn không cần chỉnh biến môi trường phức tạp.

### 6. Báo lỗi cấm truyền khóa API trên dòng lệnh (`E-reels-studio-003`) hoặc hết hạn mức `429` khi gọi AI đám mây
- **Triệu chứng:** Bạn gõ trực tiếp mã `sk-...` vào câu lệnh và bị hệ thống chặn lại, hoặc tài khoản API miễn phí của bạn bị giới hạn số lần gọi (`429 Too Many Requests`).
- **Cách xử lý:**
  - Để bảo vệ bạn không bao giờ bị lộ khóa bí mật trong lịch sử Terminal hay file log, Reels Studio khóa cứng việc truyền key qua tham số lệnh. Hãy lưu khóa vào két mã hóa `AES-256-GCM` quyền `0600` bằng lệnh:
    ```bash
    printf '%s' "DÁN_KEY_CỦA_BẠN_VÀO_ĐÂY" | reels vault set GEMINI_API_KEY
    ```
  - Nếu bạn có 2–3 khóa API dự phòng, thêm tiếp bằng `reels vault add-slot GEMINI_API_KEY` để hệ thống tự xoay vòng khi gặp lỗi `429`.
  - Hoặc đơn giản nhất: chuyển sang các chế độ **miễn phí 0 cần API key** có sẵn trong Reels Studio (`autoclip-vn`, `footage-edit`, `map-route`, `papercraft`, `25 templates`, `tts --provider vieneu`, `image --provider pollinations`, `broll --source wikimedia`).

---

## Xem Tiếp Tài Liệu Thực Chiến

- Muốn có sẵn **42 mẫu câu lệnh & Prompt tiếng Việt** cho từng ngành (Bán hàng, BĐS, Quán ăn, Chuyên gia, PDF/Web, Cắt Podcast, Hoạt hình 3D) để thay chữ chạy ngay? Mở tiếp: **[THU-VIEN-PROMPT-THUC-CHIEN.md](THU-VIEN-PROMPT-THUC-CHIEN.md)**.
- Muốn nắm tư duy đạo diễn nhịp 3 giây đầu, công thức chọn góc máy và quy trình duyệt xưởng phim? Xem: **[DIRECTING.md](DIRECTING.md)**.
