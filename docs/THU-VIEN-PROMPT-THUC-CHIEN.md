# Thư Viện 42 Mẫu Prompt Tiếng Việt Thực Chiến — Reels Studio v4.1

Bộ sưu tập **42 mẫu prompt tiếng Việt copy-dùng-ngay** được thiết kế sát với nhu cầu kinh doanh và sáng tạo nội dung tại Việt Nam.

### Cách dùng nhanh trong 10 giây
1. Chọn mẫu phù hợp với mục tiêu của bạn trong 7 chuyên mục bên dưới.
2. Copy khung nội dung, sửa các cụm nằm trong ngoặc vuông **`[THAY ... CỦA BẠN]`** thành thông tin thực tế của bạn.
3. **Cách A (Nhắn cho AI Agent):** Dán thẳng đoạn prompt vào `Google Antigravity`, `Claude Code`, `Codex`, `Cursor` hoặc `VS Code`.
4. **Cách B (Dùng trên Giao diện Web hoặc CLI):** Dán vào ô **Kho Mẫu & Prompt 1-Chạm** tại `http://127.0.0.1:7717`, hoặc chạy qua lệnh `reels prompts ls` / `reels prompts show <id>` / `reels prompts fill <id>` và `reels quick "<ý tưởng>"`.

---

## Mục Lục Nhanh 7 Chuyên Mục (42 Mẫu)

1. [Bán hàng, Affiliate & Flash Sale (Mẫu #01 – #06)](#1-bán-hàng-affiliate--flash-sale-mẫu-01--06)
2. [Bất động sản & Bản đồ Hạ tầng 3D (Mẫu #07 – #12)](#2-bất-động-sản--bản-đồ-hạ-tầng-3d-mẫu-07--12)
3. [F&B, Quán Cà phê, Nhà hàng & Cửa hàng Địa phương (Mẫu #13 – #18)](#3-fb-quán-cà-phê-nhà-hàng--cửa-hàng-địa-phương-mẫu-13--18)
4. [Xây kênh Chuyên gia, Founder, Tài chính & Giáo dục Song ngữ (Mẫu #19 – #24)](#4-xây-kênh-chuyên-gia-founder-tài-chính--giáo-dục-song-ngữ-mẫu-19--24)
5. [Biến Tài liệu (.pdf, .docx, .epub), Bài báo & Link Web thành Video Giải thích (Mẫu #25 – #30)](#5-biến-tài-liệu-pdf-docx-epub-bài-báo--link-web-thành-video-giải-thích-mẫu-25--30)
6. [Cắt Podcast, Livestream, Zoom Họp & Hậu kỳ Talking-Head 3D Pop-Out + Xuất CapCut (Mẫu #31 – #36)](#6-cắt-podcast-livestream-zoom-họp--hậu-kỳ-talking-head-3d-pop-out--xuất-capcut-mẫu-31--36)
7. [Hoạt hình 3D Previs, Thế giới Giấy Pop-Up, Khoa học Phẳng & So sánh Đa Phong Cách (Mẫu #37 – #42)](#7-hoạt-hình-3d-previs-thế-giới-giấy-pop-up-khoa-học-phẳng--so-sánh-đa-phong-cách-mẫu-37--42)

---

## 1. Bán hàng, Affiliate & Flash Sale (Mẫu #01 – #06)

### Mẫu #01 — Mỹ phẩm & Chăm sóc da: Ra 3 phiên bản A/B/C test chuyển đổi (Công thức PAS)
```text
Dùng Reels Studio tạo bộ 3 biến thể video bán hàng A/B/C theo công thức PAS cho sản phẩm [THAY TÊN SẢN PHẨM MỸ PHẨM CỦA BẠN, vd: Serum phục hồi da B5], giá bán [THAY GIÁ BÁN CỦA BẠN, vd: 329.000đ], 3 lợi ích cốt lõi gồm [THAY 3 LỢI ÍCH CỦA BẠN, vd: Dịu đỏ sau 15 phút; Không bết dính dưới nắng; Cấp ẩm sâu 24 giờ], lời kêu gọi hành động [THAY CTA CỦA BẠN, vd: Nhấn giỏ hàng góc trái nhận mã giảm 40k]. Xuất trực tiếp video dọc 9:16 giọng đọc nữ ấm áp 48kHz chuẩn -14 LUFS vào ./work/my-pham-pas.mp4.
```
- **Template & Lệnh gợi ý:** `marketing-kit: san-pham-ads` · `reels product-video --framework pas --variants 3 --out-video ./work/my-pham-pas.mp4`
- **Đầu ra nhận được:** Kịch bản 3 biến thể Hook A/B/C (`plan.json`) + file video `my-pham-pas.mp4` (`1080x1920`, `-14 LUFS`, 0 rè) sẵn sàng chạy thử nghiệm quảng cáo.

### Mẫu #02 — Gia dụng thông minh: Đọc thẳng Link sản phẩm sàn TMĐT ra video Trước / Sau (BAB)
```text
Đọc thông tin từ đường dẫn sản phẩm [THAY LINK SẢN PHẨM HOẶC LANDING PAGE CỦA BẠN] của mặt hàng [THAY TÊN ĐỒ GIA DỤNG CỦA BẠN, vd: Cây lau nhà hơi nước nóng], dựng 1 video bán hàng 30 giây theo khung Trước - Sau - Cầu nối (BAB): 3 giây đầu nêu cảnh vất vả khi dọn nhà kiểu cũ, giữa video trình diễn tốc độ xử lý vết bẩn trong 5 giây, cuối video chốt giá ưu đãi [THAY MỨC GIÁ ƯU ĐÃI CỦA BẠN]. Xuất file MP4 dọc 9:16 kèm hiệu ứng âm thanh chuyển cảnh sạch không rè.
```
- **Template & Lệnh gợi ý:** `template: comic-hype` · `reels product-video --url "<link>" --framework bab --out-video ./work/gia-dung.mp4`
- **Đầu ra nhận được:** Video `gia-dung.mp4` (`1080x1920`, 30fps) có bảng so sánh Trước/Sau, phụ đề nổi bật và âm thanh cân bằng `-14 LUFS`.

### Mẫu #03 — Thời trang Local Brand: Kịch bản tin nhắn khách hỏi mua & phản hồi thật (Phone Chat)
```text
Dùng Reels Studio dựng video phong cách hội thoại tin nhắn viral-skits dài 15 giây cho mẫu [THAY TÊN SET ĐỒ / BỘ SƯU TẬP CỦA BẠN, vd: Áo sơ mi Linen form rộng đi biển]. Nội dung gồm 4 tin nhắn qua lại giữa khách hỏi bí quyết mặc mát không nhăn cho người [THAY ĐẶC ĐIỂM KHÁCH HÀNG CỦA BẠN, vd: cao 1m60 nặng 58kg] và shop tư vấn đúng size kèm ảnh feedback thật, chốt ưu đãi [THAY ƯU ĐÃI CỦA BẠN, vd: Freeship đơn từ 2 áo hôm nay].
```
- **Template & Lệnh gợi ý:** `template: viral-skits` + `ui-sfx` · `reels template render viral-skits --out-dir ./work/thoi-trang --render --out ./work/thoi-trang.mp4`
- **Đầu ra nhận được:** Video `thoi-trang.mp4` mô phỏng luồng chat mượt mà kèm tiếng gõ phím/thông báo `ui-sfx` bắt tai giữ chân người xem hết clip.

### Mẫu #04 — Đồ công nghệ & Phụ kiện: Sân khấu 3D Keynote + Bảng so sánh thông số trực diện
```text
Dựng video review nhanh phụ kiện công nghệ [THAY TÊN SẢN PHẨM CÔNG NGHỆ CỦA BẠN, vd: Sạc dự phòng từ tính 10.000mAh mỏng nhẹ] theo phong cách 3D Isometric Keynote kết hợp ma trận so sánh option-compare. Đặt sản phẩm của mình ở dòng chiến thắng khi đối chiếu 3 tiêu chí [THAY 3 TIÊU CHÍ SO SÁNH CỦA BẠN, vd: Trọng lượng 180g; Sạc nhanh PD 30W không nóng; Bảo hành 1 đổi 1 18 tháng] so với các loại sạc dày nặng thông thường trên thị trường.
```
- **Template & Lệnh gợi ý:** `template: isometric-keynote` & `option-compare` · `reels product-video --framework comparison --out-video ./work/tech-compare.mp4`
- **Đầu ra nhận được:** Video đồ họa 30fps sắc nét hiển thị bảng thông số kỹ thuật rõ ràng và thẻ chốt sản phẩm nổi bật.

### Mẫu #05 — Flash Sale Khung Giờ Vàng / Mega Sale: Truyện tranh Starburst dồn dập 12 giây
```text
Dựng gấp 1 clip thông báo Flash Sale 12 giây phong cách truyện tranh nổ tia sáng comic-hype cho chương trình [THAY TÊN CHIẾN DỊCH SALE CỦA BẠN, vd: Xả kho 12/12 Giảm Sốc 50% chỉ từ 99k] áp dụng cho [THAY NHÓM HÀNG CỦA BẠN]. Giọng đọc VieNeu sắc thái gấp gáp (urgent), nhạc nền tốc độ 124 BPM và tự gắn Tonal Auto-SFX preset sales đúng nhịp nổ giá.
```
- **Template & Lệnh gợi ý:** `template: comic-hype` · `reels tts --emotion urgent` + `reels tonal-auto --preset sales`
- **Đầu ra nhận được:** Clip ngắn `10–12 giây` năng lượng cao, màu sắc tương phản mạnh kèm tiếng nổ giá đúng phách nhạc để ghim đầu kênh hoặc chạy quảng cáo nhắc lịch.

### Mẫu #06 — Affiliate / KOC Review không cần tự quay mặt: Nhân vật AI Presenter nhép môi chuẩn
```text
Từ tấm ảnh chân dung `./anh-mc.png` và kịch bản review trải nghiệm thật cho sản phẩm [THAY CHỦ ĐỀ / SẢN PHẨM AFFILIATE CỦA BẠN, vd: Máy đọc sách màn hình E-Ink chống mỏi mắt ban đêm], hãy tạo giọng đọc tiếng Việt 48kHz tự nhiên như kể chuyện cho bạn bè, sau đó chạy lip-sync khớp khẩu hình preset omnihuman, đóng phụ đề karaoke gọn gàng trong vùng an toàn TikTok và lưu ra ./work/koc-review.mp4.
```
- **Template & Lệnh gợi ý:** `product-video --framework ugc` + `reels tts --emotion storyteller` + `reels lip-sync --preset omnihuman`
- **Đầu ra nhận được:** Video người dẫn AI thuyết trình trôi chảy khớp tiếng Việt 48kHz, có phụ đề karaoke và kiểm định vùng an toàn `caption-guard`.

---

## 2. Bất động sản & Bản đồ Hạ tầng 3D (Mẫu #07 – #12)

### Mẫu #07 — Bản đồ 3D đường bay kết nối từ Trung tâm tới Dự án (Tự đo km & phút chạy xe)
```text
Dùng Reels Studio dựng video bản đồ 3D OpenFreeMap (map-route) giao diện đêm viền vàng dark-gold với tiêu đề [THAY TIÊU ĐỀ DỰ ÁN CỦA BẠN, vd: Kết Nối Quận 1 Chỉ 10 Phút Qua Đại Lộ Ven Sông]. Vẽ tuyến đường phát sáng lần lượt đi qua các tọa độ [THAY DANH SÁCH ĐIỂM DỪNG & TỌA ĐỘ CỦA BẠN, vd: Chợ Bến Thành,10.7725,106.6980;Cầu Ba Son,10.7805,106.7079;Dự Án Khu Đô Thị Mới,10.7865,106.7312] với góc nghiêng camera 52 độ, tốc độ trung bình 35 km/h và xuất ra MP4 30fps.
```
- **Template & Lệnh gợi ý:** `map-route` (`--theme dark-gold`) · `reels map-route --stops "..." --theme dark-gold --pitch 52 --speed-kmh 35 --out-dir ./work/map --render --out ./work/bds-route.mp4`
- **Đầu ra nhận được:** Video bản đồ 3D `bds-route.mp4` (`1080x1920`, 30fps, 0 tốn phí Google Maps API) tự tính quãng đường km và đồng hồ đếm thời gian di chuyển.

### Mẫu #08 — Phân tích Quy hoạch Hạ tầng, Vành đai, Cao tốc & Tuyến Metro (Giao diện Radar Cyan)
```text
Tạo video phân tích đón đầu hạ tầng bất động sản dài 18 giây trên nền bản đồ 3D giao diện satellite-cyan cho khu vực [THAY KHU VỰC QUY HOẠCH CỦA BẠN, vd: Trục Vành Đai 3 kết nối Khu Đông]. Đi qua 3 mốc hạ tầng trọng điểm [THAY 3 MỐC TỌA ĐỘ HẠ TẦNG CỦA BẠN], lồng giọng đọc bản tin đĩnh đạc giải thích tác động rút ngắn thời gian di chuyển khi công trình thông xe vào [THAY MỐC THỜI GIAN CỦA BẠN].
```
- **Template & Lệnh gợi ý:** `map-route --theme satellite-cyan` & `template: bds-map-3d`
- **Đầu ra nhận được:** Video quy hoạch màu xanh cyan hiện đại kèm thuyết minh 48kHz và bản HTML tương tác để chụp thêm ảnh tĩnh đăng bài phân tích.

### Mẫu #09 — Bóc tách Pháp lý Dự án & Hồ sơ Quy hoạch kiểu Phóng sự Báo chí (Vox Collage)
```text
Dựng video phóng sự cắt dán giấy báo vox-collage giải thích rõ 3 điểm pháp lý người mua cần biết về dự án [THAY TÊN DỰ ÁN BĐS CỦA BẠN]: thẻ số 1 nêu [THAY THÔNG TIN PHÁP LÝ 1, vd: Đã có quy hoạch chi tiết 1/500], thẻ số 2 nêu [THAY THÔNG TIN PHÁP LÝ 2, vd: Giấy phép xây dựng & bảo lãnh ngân hàng], thẻ số 3 nêu [THAY THÔNG TIN BÀN GIAO, vd: Sổ hồng lâu dài từng căn]. Kiểm tra kịch bản tránh mọi từ ngữ cam kết quá đà trước khi thu âm.
```
- **Template & Lệnh gợi ý:** `template: vox-collage` + `reels vi-script` + `reels tts --emotion news`
- **Đầu ra nhận được:** Video đồ họa phóng sự có bút dạ vàng tô đậm các mốc pháp lý quan trọng, tạo độ tin cậy cao với nhà đầu tư.

### Mẫu #10 — Bài toán Dòng tiền Cho thuê & Tỷ suất ROI 5 năm trên Bảng trắng Vẽ tay
```text
Dùng mẫu bảng trắng nét mực vẽ tay rough-whiteboard trình bày bài toán tài chính khi mua [THAY LOẠI HÌNH BĐS & GIÁ TRỊ CỦA BẠN, vd: Căn hộ Studio 2,4 tỷ gần cụm trường đại học]: Bước 1 là vốn tự có ban đầu [THAY SỐ VỐN BAN ĐẦU, vd: 720 triệu (30%)], Bước 2 là dòng tiền khai thác cho thuê [THAY GIÁ THUÊ DỰ KIẾN, vd: 11 triệu/tháng trừ gốc lãi], Bước 3 là tổng tài sản tích lũy sau 5 năm. Giọng đọc điềm tĩnh, rõ ràng từng con số.
```
- **Template & Lệnh gợi ý:** `template: rough-whiteboard` · `reels template render rough-whiteboard --out-dir ./work/roi-bds --render --out ./work/roi-bds.mp4`
- **Đầu ra nhận được:** Video nét vẽ tay trực quan trên nền giấy kem giúp khách hàng dễ hiểu bài toán tài chính phức tạp chỉ trong 15–20 giây.

### Mẫu #11 — Đặt lên bàn cân 4 Phương án Mua nhà / Đầu tư cùng tầm vốn
```text
Dựng video ma trận so sánh option-compare với tiêu đề "Cầm [THAY TỔNG NGÂN SÁCH CỦA BẠN, vd: 3 Tỷ Đồng] Năm Nay Nên Chọn Kênh Nào?". Đặt 4 dòng so sánh gồm: [THAY PHƯƠNG ÁN 1, vd: Nhà ngõ nhỏ nội đô], [THAY PHƯƠNG ÁN 2, vd: Đất nền xa chưa có dân cư], [THAY PHƯƠNG ÁN 3, vd: Gửi tiết kiệm chờ đợi], và dòng nổi bật là [THAY SẢN PHẨM BĐS CỦA BẠN KÈM LỢI THẾ THANH KHOẢN].
```
- **Template & Lệnh gợi ý:** `template: option-compare`
- **Đầu ra nhận được:** Video bảng đối chiếu 4 hàng rõ nét với nhãn giá, ưu nhược điểm và dấu xác nhận phương án tối ưu.

### Mẫu #12 — Hậu kỳ video đi quay thực địa Đất nền / Nhà mẫu bằng điện thoại
```text
Hậu kỳ trọn gói file quay thực tế `./quay-nha-mau.mp4` cho căn [THAY THÔNG TIN CĂN NHÀ / LÔ ĐẤT CỦA BẠN, vd: Nhà phố 2 mặt tiền 75m2 hướng Đông Nam]: làm nét khung hình bằng upscale chế độ crisp-cas, cắt bỏ đoạn đi bộ im lặng thừa, tự động bám khuôn mặt môi giới ở giữa khung 9:16, gắn thẻ tiêu đề Hook 3 giây đầu "[THAY CÂU HOOK 3 GIÂY CỦA BẠN]" và xuất thêm bản nhẹ dưới 20 MB để gửi Zalo cho khách VIP.
```
- **Template & Lệnh gợi ý:** `marketing-kit: bds-review` · `reels upscale --mode crisp-cas` → `reels footage-edit --face-track --lut crisp` → `reels mobile-copy`
- **Đầu ra nhận được:** Bản gốc sắc nét `1080x1920` đăng TikTok/Reels + bản gọn `< 20 MB` gửi tức thì qua Zalo không bị vỡ hình.

---

## 3. F&B, Quán Cà phê, Nhà hàng & Cửa hàng Địa phương (Mẫu #13 – #18)

### Mẫu #13 — Giới thiệu Combo Bữa trưa / Tiệc nhóm tiết kiệm cho Nhà hàng & Quán ăn
```text
Khởi tạo và dựng video quảng cáo 30 giây theo khung fnb-menu cho [THAY TÊN QUÁN & COMBO CỦA BẠN, vd: Bếp Nhà Mộc - Set Lẩu Nấm Đông Trùng 4 Người], giá trọn gói chỉ [THAY GIÁ COMBO CỦA BẠN, vd: 399k (giá lẻ 540k)], gồm các món chính [THAY DANH SÁCH MÓN TRONG COMBO CỦA BẠN]. Nhịp nhạc 122 BPM sôi động, phụ đề kiểu Hormozi nổi bật mức giá và địa chỉ quán ở 5 giây cuối.
```
- **Template & Lệnh gợi ý:** `marketing-kit: fnb-menu` · `reels marketing-kit scaffold fnb-menu --topic "..." --out ./work/fnb-combo`
- **Đầu ra nhận được:** Bộ kịch bản 5 cảnh F&B + timeline + video dọc tối ưu kích thích đặt bàn khung giờ cao điểm.

### Mẫu #14 — Làm nét & Chỉnh màu ấm kích thích vị giác cho clip quay món ăn thiếu sáng
```text
File `./quay-mon-an.mp4` mình quay trong ánh đèn vàng quán buổi tối hơi bị nhiễu hạt. Hãy dùng Reels Studio khử nhiễu bằng upscale chế độ cinema-denoise, sau đó hậu kỳ qua footage-edit áp tông màu ấm (warm), thêm âm thanh chuyển cảnh nhẹ nhàng preset vlog, đóng dòng tiêu đề "[THAY TÊN MÓN ĐẶC TRƯNG CỦA BẠN, vd: Bò Nướng Đá Tuyết Mềm Tan]" và cân âm lượng -14 LUFS.
```
- **Template & Lệnh gợi ý:** `reels upscale --mode cinema-denoise` → `reels footage-edit --lut warm --tonal-preset vlog`
- **Đầu ra nhận được:** Video món ăn sạch nhiễu hạt, màu sắc ấm áp bắt mắt, âm thanh môi trường trong trẻo không chói tai.

### Mẫu #15 — Khai trương Quán mới: Bản đồ 3D chỉ đường từ cột mốc quen thuộc tới thẳng cửa quán
```text
Quán [THAY TÊN QUÁN / CỬA HÀNG ĐỊA PHƯƠNG CỦA BẠN] sắp khai trương tại [THAY ĐỊA CHỈ QUÁN CỦA BẠN]. Hãy dựng 1 video bản đồ 3D giao diện giấy sáng light-editorial dài 14 giây chỉ đường cực dễ tìm từ [THAY CỘT MỐC QUEN THUỘC KÈM TỌA ĐỘ, vd: Ngã Tư Phú Nhuận,10.7992,106.6805] rẽ vào tới thẳng quán tại [THAY TỌA ĐỘ QUÁN CỦA BẠN], kèm dòng chú thích cuối video "[THAY ƯU ĐÃI KHAI TRƯƠNG CỦA BẠN, vd: Tặng 100 ly Trà Đào cho khách check-in tuần đầu]".
```
- **Template & Lệnh gợi ý:** `map-route --theme light-editorial` · `reels map-route --stops "..." --theme light-editorial --duration 14 --render --out ./work/chi-duong-quan.mp4`
- **Đầu ra nhận được:** Video chỉ đường 3D sáng sủa, thanh lịch để ghim lên đầu fanpage/TikTok giúp khách địa phương nhìn 1 lần là biết đường ghé quán.

### Mẫu #16 — Kể chuyện Nguyên liệu sạch / Bí quyết rang xay thủ công (Phong cách Cắt Giấy 3 Lớp)
```text
Dựng video kể chuyện thương hiệu dài 15 giây bằng mẫu hoạt hình cắt giấy nhiều lớp papercut-reel cho sản phẩm [THAY TÊN ĐỒ UỐNG / BÁNH THỦ CÔNG CỦA BẠN, vd: Cà phê Arabica Cầu Đất rang củi mẻ nhỏ]. Chia 3 lớp câu chuyện: Bước 1 là [THAY NGUỒN NGUYÊN LIỆU, vd: Thu hái 100% trái chín đỏ ở độ cao 1.650m], Bước 2 là [THAY QUY TRÌNH CHẾ BIẾN, vd: Ủ lên men tự nhiên và rang tươi mỗi sáng], Bước 3 là [THAY HƯƠNG VỊ THÀNH PHẨM, vd: Hậu vị ngọt thanh hương hoa trắng tại quán].
```
- **Template & Lệnh gợi ý:** `template: papercut-reel` + `reels tts --emotion warm`
- **Đầu ra nhận được:** Video đồ họa cắt giấy chiều sâu ấm cúng kết hợp giọng kể chuyện truyền cảm giúp nâng tầm giá trị món signature.

### Mẫu #17 — Tin nhắn Khách quen đặt ship / Đặt tiệc kín bàn cuối tuần (Social Proof thật)
```text
Dùng mẫu viral-skits dựng đoạn tin nhắn khách hàng nhắn đặt gấp [THAY ĐƠN HÀNG ĐẶT TIỆC / ĐẶT SHIP CỦA BẠN, vd: 35 phần Trà Sữa Oolong Nướng cho văn phòng lúc 14h chiều] và khen lần trước cả phòng uống ai cũng hỏi tên quán. Cuối clip hiện thông tin [THAY KÊNH ĐẶT HÀNG & KHUYẾN MÃI CỦA BẠN, vd: Nhắn Zalo quán trước 11h trưa giảm ngay 15% đơn văn phòng].
```
- **Template & Lệnh gợi ý:** `template: viral-skits`
- **Đầu ra nhận được:** Video bằng chứng xã hội (Social Proof) chân thực thúc đẩy khách văn phòng và nhóm bạn đặt đơn số lượng lớn.

### Mẫu #18 — Ra video Khuyến mãi khung giờ vắng khách chỉ bằng 1 câu lệnh nhanh cho chủ quán
```text
Dùng lệnh reels quick biến ngay ý tưởng này thành 1 video dọc đăng Reels/TikTok trong 2 phút: "[THAY CHƯƠNG TRÌNH KHUYẾN MÃI GIỜ VÀNG CỦA BẠN, vd: Khung giờ 14h-17h thứ Hai đến thứ Sáu tại Tiệm Bánh Mì Bơ Tỏi: Mua 2 hộp tặng ngay 1 Trà Tắc khổng lồ mát lạnh, áp dụng tại chỗ và mang về]".
```
- **Template & Lệnh gợi ý:** `reels quick "<ý tưởng>"` + `reels prompts fill`
- **Đầu ra nhận được:** Trọn bộ kịch bản ngắn, giọng đọc, nhạc nền DSP không lo bản quyền và file MP4 dọc hoàn chỉnh đăng ngay trong ngày.

---

## 4. Xây kênh Chuyên gia, Founder, Tài chính & Giáo dục Song ngữ (Mẫu #19 – #24)

### Mẫu #19 — Góc nhìn Chuyên gia / Tư duy ngược số đông (Editorial Sáng ↔ Tối Chấm Bi)
```text
Dựng video chuyên gia phong cách elevated-editorial (chuyển nhịp Sáng - Tối chấm bi) cho chủ đề [THAY CHỦ ĐỀ CHUYÊN MÔN CỦA BẠN, vd: Vì sao tuyển thêm người chưa chắc giúp doanh nghiệp nhỏ chạy nhanh hơn?]. Phần 1 (nền Sáng) nêu lầm tưởng phổ biến [THAY LẦM TƯỞNG], Phần 2 (nền Tối) chỉ ra nút thắt hệ thống thật sự [THAY NÚT THẮT CỐT LÕI], Phần 3 (nền Sáng) đưa ra quy tắc giải quyết gọn trong 1 câu [THAY GIẢI PHÁP CỦA BẠN].
```
- **Template & Lệnh gợi ý:** `template: elevated-editorial` · `reels template render elevated-editorial --out-dir ./work/editorial --render --out ./work/editorial.mp4`
- **Đầu ra nhận được:** Video tối giản, sang trọng kiểu tạp chí quốc tế, cực hợp xây thương hiệu cá nhân cho Founder, cố vấn và nhà quản lý.

### Mẫu #20 — Giải thích Kiến thức Tài chính, Thuế, Luật hoặc Hệ thống bằng Sơ đồ Tư duy tự vẽ
```text
Dùng mẫu sơ đồ tư duy mindmap-pan để hệ thống hóa chủ đề [THAY CHỦ ĐỀ KIẾN THỨC CỦA BẠN, vd: 3 Quỹ Tiền Mặt Bắt Buộc Của Người Làm Tự Do] trong 18 giây. Nút gốc ở giữa ghi [THAY TÊN CHỦ ĐỀ GỐC], tỏa ra 3 nhánh chính: Nhánh 1 là [THAY NHÁNH 1], Nhánh 2 là [THAY NHÁNH 2], Nhánh 3 là [THAY NHÁNH 3]. Giọng đọc VieNeu sắc thái điềm tĩnh (calm) giải thích khớp theo từng nhánh vẽ ra.
```
- **Template & Lệnh gợi ý:** `template: mindmap-pan` + `reels tts --emotion calm`
- **Đầu ra nhận được:** Video sơ đồ nhánh vẽ mực trực tiếp với chuyển động lia máy mượt mà giúp người xem muốn bấm Lưu (Save) lại để học.

### Mẫu #21 — Lập Kế hoạch Xây kênh 7 Ngày (Tỷ lệ 40/30/20/10) + 10 Câu Hook 3 Giây A/B
```text
Mình đang xây kênh TikTok và Reels cho ngách [THAY NGÁCH CHUYÊN MÔN CỦA BẠN, vd: Tư vấn tự động hóa quy trình bán hàng cho chủ doanh nghiệp SME] hướng tới tệp người xem [THAY CHÂN DUNG KHÁCH HÀNG MỤC TIÊU CỦA BẠN]. Hãy dùng Reels Studio sinh 10 câu mở đầu 3 giây (Hook A/B) không vi phạm từ cấm quảng cáo, lập lịch nội dung 7 ngày cân đối tỷ lệ 40/30/20/10 và dựng trước tập đầu tiên theo khung chuyen-gia-talk.
```
- **Template & Lệnh gợi ý:** `reels hooks` + `reels channel --days 7` + `marketing-kit: chuyen-gia-talk`
- **Đầu ra nhận được:** Danh sách 10 Hook đã kiểm định 3C (`hooks.json`), lịch đăng 7 ngày đa nền tảng và bộ khung dự án tập 1.

### Mẫu #22 — Video Dạy Tiếng Anh / Ngoại ngữ Giao tiếp kèm Phiên âm IPA & Nghĩa Việt
```text
Dựng video học ngoại ngữ 15 giây bằng mẫu bilingual-edu với tiêu đề "[THAY CHỦ ĐỀ BÀI HỌC SONG NGỮ CỦA BẠN, vd: 3 Cụm Từ Đàm Phán Lương Khéo Léo Bằng Tiếng Anh]". Lần lượt hiển thị 3 thẻ gồm câu gốc, phiên âm và nghĩa tiếng Việt tự nhiên cho: [THAY CỤM TỪ 1 + IPA + NGHĨA VIỆT], [THAY CỤM TỪ 2 + IPA + NGHĨA VIỆT], và [THAY CỤM TỪ 3 + IPA + NGHĨA VIỆT].
```
- **Template & Lệnh gợi ý:** `template: bilingual-edu` · `reels template render bilingual-edu --out-dir ./work/edu --render --out ./work/edu.mp4`
- **Đầu ra nhận được:** Video bài giảng song ngữ bố cục thẻ học tập sáng rõ, chữ sắc nét không nhòe dấu trên màn hình điện thoại.

### Mẫu #23 — Demo Phần mềm / Quy trình Công việc có Mascot dẫn chuyện & Tự che dữ liệu khách
```text
Mình có video quay màn hình thao tác phần mềm `./quay-man-hinh.mp4` cho chủ đề [THAY TÊN TÍNH NĂNG / QUY TRÌNH CỦA BẠN, vd: Tự động đối soát hóa đơn trong 10 giây]. Hãy làm mờ các góc chứa email/số điện thoại thật bằng screen-edit, sau đó đóng gói vào sân khấu dọc 3 tầng jetlag-repurpose có Mascot thương hiệu [THAY TÊN THƯƠNG HIỆU CỦA BẠN] dẫn chuyện khớp lời thuyết minh tiếng Việt.
```
- **Template & Lệnh gợi ý:** `reels screen-edit --auto-mask-corners` → `reels jetlag-repurpose --mode jetlag`
- **Đầu ra nhận được:** Video giới thiệu phần mềm bảo mật tuyệt đối dữ liệu khách hàng, bố cục dọc 9:16 chuyên nghiệp có nhân vật dẫn dắt sinh động.

### Mẫu #24 — Xây kênh Chuyên gia Đều đặn khi Bận rộn bằng AI Host & Giọng đọc 48kHz
```text
Sử dụng clip nhân vật mẫu `./founder-loop.mp4` (hoặc tạo từ ảnh chân dung `./founder.png` qua lip-sync), ghép với kịch bản chia sẻ dài 35 giây về chủ đề [THAY BÀI HỌC KINH NGHIỆM CỦA BẠN]: tắt âm tạp gốc, phủ giọng đọc tiếng Việt 48kHz chất lượng phòng thu, tự tìm cung nhạc nền phù hợp và chèn Tonal Auto-SFX 80/20 preset podcast để ra video hoàn chỉnh ./work/founder-share.mp4.
```
- **Template & Lệnh gợi ý:** `reels ai-host --tonal-preset podcast` / `reels lip-sync`
- **Đầu ra nhận được:** Video chia sẻ chuyên môn đồng nhất hình ảnh và âm thanh sạch `-14 LUFS` giúp duy trì tần suất đăng bài mỗi ngày.

---

## 5. Biến Tài liệu (`.pdf`, `.docx`, `.epub`), Bài báo & Link Web thành Video Giải thích (Mẫu #25 – #30)

### Mẫu #25 — Biến Báo cáo Thị trường / Hồ sơ Năng lực `.pdf` thành Video Tóm tắt Số liệu
```text
Đọc file tài liệu `./tai-lieu/[THAY TÊN FILE PDF CỦA BẠN, vd: bao-cao-nganh-2026.pdf]`, lọc sạch an toàn dữ liệu nguồn, chắt lọc tối đa 6 cảnh đắt giá nhất xoay quanh góc nhìn [THAY TRỌNG TÂM CẦN NHẤN MẠNH CỦA BẠN, vd: Xu hướng tiêu dùng mới của giới trẻ] và xuất thẳng thành video giải thích 9:16 lưu tại ./work/pdf-summary.mp4.
```
- **Template & Lệnh gợi ý:** `doc-video` + `template: vox-collage` · `reels doc-video --input ./tai-lieu/bao-cao.pdf --max-scenes 6 --lang vi --out ./work/pdf-sb.json --out-video ./work/pdf-summary.mp4`
- **Đầu ra nhận được:** File kịch bản phân cảnh đã khử mã độc (`pdf-sb.json`) + file video `pdf-summary.mp4` tóm tắt súc tích các con số quan trọng.

### Mẫu #26 — Biến Quy trình Nội bộ / Sổ tay Đào tạo `.docx` thành Video Hướng dẫn Nhân sự mới
```text
Chuyển tài liệu Word `./tai-lieu/[THAY TÊN FILE DOCX CỦA BẠN, vd: quy-trinh-tiep-khach-5-buoc.docx]` thành video hướng dẫn ngắn gọn dễ nhớ cho nhân viên mới. Trình bày từng bước rõ ràng theo phong cách bảng trắng vẽ tay, giọng đọc ấm áp dễ nghe, xuất thẳng ra file MP4 ./work/dao-tao-noi-bo.mp4.
```
- **Template & Lệnh gợi ý:** `doc-video` + `template: rough-whiteboard` · `reels doc-video --input ./tai-lieu/quy-trinh.docx --lang vi --out-video ./work/dao-tao-noi-bo.mp4`
- **Đầu ra nhận được:** Video đào tạo nội bộ trực quan để gửi vào nhóm Zalo/Lark công ty thay cho những trang văn bản dài khó đọc trên điện thoại.

### Mẫu #27 — Đúc kết Sách điện tử `.epub` thành Chuỗi Video Tóm tắt Sách tinh gọn
```text
Từ file sách `./sach/[THAY TÊN FILE EPUB CỦA BẠN]` (tập trung vào phần nói về [THAY CHỦ ĐỀ CHƯƠNG SÁCH CỦA BẠN]), hãy dùng doc-video trích xuất 5 luận điểm thực hành ứng dụng được ngay vào công việc, phối cùng đồ họa cắt giấy papercut-reel và giọng đọc kể chuyện truyền cảm để xuất ra ./work/tom-tat-sach.mp4.
```
- **Template & Lệnh gợi ý:** `doc-video` + `template: papercut-reel` · `reels doc-video --input ./sach/cuon-sach.epub --max-scenes 5 --out-video ./work/tom-tat-sach.mp4`
- **Đầu ra nhận được:** Video review/tóm tắt sách chiều sâu nghệ thuật, sạch bản quyền hình ảnh và âm thanh.

### Mẫu #28 — Biến Đường link Bài báo / Tin công nghệ (`https://...`) thành Bản tin Video trong ngày
```text
Truy cập và tóm tắt nội dung bài viết tại đường dẫn [THAY LINK BÀI BÁO HOẶC BLOG CỦA BẠN, vd: https://...] thành 1 bản tin video dọc 35 giây với câu mở đầu thu hút cho đối tượng [THAY ĐỐI TƯỢNG NGƯỜI XEM CỦA BẠN]. Dùng giọng đọc bản tin (news) 48kHz, đóng phụ đề editorial sắc nét và xuất thẳng ra ./work/ban-tin-nhanh.mp4.
```
- **Template & Lệnh gợi ý:** `reels doc-video --url "https://..." --lang vi --out ./work/news.json --out-video ./work/ban-tin-nhanh.mp4`
- **Đầu ra nhận được:** Video tin tức thời sự xuất nhanh trong vài phút khi chủ đề vừa mới nóng trên mạng.

### Mẫu #29 — Biến Tài liệu Cập nhật Sản phẩm (`README.md` / `CHANGELOG.md`) thành Video Ra mắt Tính năng
```text
Đọc file ghi chú phát hành `./[THAY TÊN FILE MARKDOWN CỦA BẠN, vd: CHANGELOG.md]`, chọn ra 4 nâng cấp mang lại giá trị lớn nhất cho người dùng cuối của sản phẩm [THAY TÊN SẢN PHẨM / DỰ ÁN CỦA BẠN], dựng thành video ra mắt phong cách 3D Isometric Keynote kèm biểu đồ tăng trưởng và lưu tại ./work/release-video.mp4.
```
- **Template & Lệnh gợi ý:** `doc-video` + `template: isometric-keynote` & `marketing-kit: ai-hybrid-launch`
- **Đầu ra nhận được:** Video giới thiệu bản cập nhật sản phẩm hiện đại dùng đăng mạng xã hội, trang chủ và email thông báo khách hàng.

### Mẫu #30 — Biến File Dữ liệu `.json` / Ghi chú Nghiên cứu `.txt` thành Bộ Video Đa Tỷ lệ (9:16, 16:9, 1:1)
```text
Từ file tổng hợp số liệu `./du-lieu/[THAY TÊN FILE TXT HOẶC JSON CỦA BẠN]` về chủ đề [THAY CHỦ ĐỀ NGHIÊN CỨU CỦA BẠN], hãy dựng bản video giải thích gốc chuẩn -14 LUFS rồi tự động xuất đồng loạt sang 4 tỷ lệ khung hình (9:16 cho TikTok/Reels, 16:9 cho YouTube, 1:1 và 4:5 cho Facebook/LinkedIn) kèm gói nén ZIP và phụ đề SRT vào ./work/da-nen-tang.
```
- **Template & Lệnh gợi ý:** `reels doc-video --out-video ./work/master.mp4` → `reels export-multi ./work/master.mp4 --ratios 9:16,16:9,1:1,4:5 --formats mp4,srt,capcut,zip`
- **Đầu ra nhận được:** Trọn bộ file video cho cả 4 mạng xã hội kèm bảng kê mã băm SHA-256 kiểm chứng chất lượng.

---

## 6. Cắt Podcast, Livestream, Zoom Họp & Hậu kỳ Talking-Head 3D Pop-Out + Xuất CapCut (Mẫu #31 – #36)

### Mẫu #31 — Cắt Video dài / Podcast thành Top 5 Reels Karaoke Tiếng Việt + Dự án CapCut Desktop
```text
Dùng autoclip-vn quét file video dài `[THAY ĐƯỜNG DẪN VIDEO DÀI CỦA BẠN, vd: ./podcast-tap-12.mp4]` (tự động tận dụng file phụ đề .srt có sẵn nếu có và lưu tiến độ vào reels.db), chấm điểm hook tiếng Việt để trích ra [THAY SỐ LƯỢNG CLIP, vd: 5] đoạn hấp dẫn nhất, mỗi đoạn khoảng [THAY ĐỘ DÀI MỖI CLIP, vd: 30] giây. Cắt khung 9:16, đóng phụ đề karaoke nổi chữ vàng chuẩn dấu và xuất kèm thư mục dự án CapCut Desktop vào ./work/clips-tap-12.
```
- **Template & Lệnh gợi ý:** `reels autoclip-vn ./podcast.mp4 --out-dir ./work/clips --top 5 --clip-sec 30 --caption-style karaoke --capcut`
- **Đầu ra nhận được:** 5 file `.mp4` dọc hoàn chỉnh + 5 file `.srt` + lịch sử lưu trong `reels.db` + thư mục nháp `draft_content.json` mở chỉnh tiếp được ngay trên CapCut PC.

### Mẫu #32 — Cắt Talkshow Ngang 16:9 Hai Người Đối Thoại sang Khung Dọc Chia 2 Mặt Trên/Dưới
```text
File `[THAY ĐƯỜNG DẪN VIDEO PHỎNG VẤN 2 NGƯỜI CỦA BẠN]` là buổi trò chuyện ngang 16:9 giữa 2 diễn giả về chủ đề [THAY CHỦ ĐỀ BUỔI TRÒ CHUYỆN CỦA BẠN]. Hãy tìm 3 đoạn tranh luận sắc bén nhất từ giây 15 đến 55 giây, cắt thành khung dọc 1080x1920 chia 2 khuôn mặt trên/dưới (split-2face), đặt phụ đề phong cách Hormozi nằm ngay khe giữa hai khung hình và làm nổi màu các từ khóa `[THAY CÁC TỪ KHÓA CẦN TÔ NỔI CỦA BẠN]`.
```
- **Template & Lệnh gợi ý:** `concept: podcast-2face` · `reels viral-score` → `reels split-podcast --layout split-2face --style hormozi --highlight "..."`
- **Đầu ra nhận được:** Các clip dọc 2 mặt sắc nét với phụ đề neo chuẩn giữa khung `y = 960`, không che mặt diễn giả và không chạm nút TikTok.

### Mẫu #33 — Cắt Livestream Bán hàng / Bình luận dài thành Shorts Chia đôi 50/50 Giữ chân cao
```text
Quét đỉnh năng lượng âm thanh của buổi livestream `[THAY ĐƯỜNG DẪN FILE LIVESTREAM CỦA BẠN]` mà không cần chờ chép lời toàn bộ, tự động bắt 3 khoảnh khắc cao trào nhất dài 25 giây, đặt khung mặt người nói ở nửa trên và ghép lặp mượt video nền chuyển động `[THAY VIDEO NỀN PHÍA DƯỚI HOẶC ĐỂ TRỐNG ĐỂ TỰ TẠO NỀN ĐỘNG]` ở nửa dưới, gắn tiêu đề "[THAY TIÊU ĐỀ HOOK CỦA BẠN]".
```
- **Template & Lệnh gợi ý:** `marketing-kit: livestream-gta` · `reels atomize ./livestream.mp4 --out-dir ./work/live-shorts --top 3 --clip-sec 25 --layout gta`
- **Đầu ra nhận được:** 3 clip Shorts 9:16 bắt đúng đoạn sôi nổi nhất của buổi live kèm file danh mục tổng hợp.

### Mẫu #34 — Dựng Talking-Head Đẳng cấp Kallaway: Sân khấu 65/35 + Tách nền Người nói Nhô 3D Pop-Out
```text
Ghép video minh họa bằng chứng `[THAY VIDEO/SLIDE MINH HỌA PHÍA TRÊN CỦA BẠN]` ở 65% khung trên với video mình ngồi chia sẻ `[THAY VIDEO NGƯỜI NÓI CỦA BẠN]` ở 35% khung dưới bằng lệnh popout-split. Tự động tách nền phần đầu và vai mình nhô vượt lên đè qua đường ranh giới 155px tạo hiệu ứng chiều sâu 3D như kênh chuyên gia quốc tế, sau đó chuẩn hóa âm thanh -14 LUFS.
```
- **Template & Lệnh gợi ý:** `reels popout-split --top ./stage.mp4 --speaker ./speaker.mp4 --seam-y 1220 --pop-rise 155 --out ./work/kallaway-popout.mp4`
- **Đầu ra nhận được:** Video Talking-Head tách lớp 3D Pop-Out cực kỳ cuốn hút (chạy bằng `rembg` cục bộ 0 tốn phí cloud).

### Mẫu #35 — Đặt Chữ Khổng lồ Phía sau Lưng Người nói (`text-behind`) + Chèn B-Roll Khớp Câu thoại
```text
Với video quay người nói `[THAY FILE VIDEO NGƯỜI NÓI CỦA BẠN]` và phụ đề `[THAY FILE SRT CỦA BẠN]`: hãy đặt dòng chữ lớn màu vàng "[THAY DÒNG CHỮ ĐẶT SAU LƯNG NGƯỜI, vd: TỰ ĐỘNG HÓA]" nằm phía sau lưng chủ thể ở đoạn mở đầu bằng text-behind, sau đó tự động chèn clip minh họa `[THAY FILE B-ROLL MINH HỌA CỦA BẠN]` phủ lên đúng khoảnh khắc mình đọc tới cụm từ "[THAY CỤM TỪ THOẠI TIẾNG VIỆT ĐỂ NEO B-ROLL]".
```
- **Template & Lệnh gợi ý:** `reels text-behind --color #FACC15` → `reels insert-broll --phrase "..." --mode full`
- **Đầu ra nhận được:** Mở đầu video có chữ 3D nằm sau người gây ấn tượng thị giác mạnh + B-roll nhảy vào đúng câu nói mà không cần mò mốc thời gian thủ công.

### Mẫu #36 — Cắt Khoảng lặng An toàn cho Bài giảng / Họp Zoom + Lọc Giọng Phòng thu & Bản gửi Zalo
```text
File `[THAY FILE GHI HÌNH BUỔI HỌP / BÀI GIẢNG CỦA BẠN]` có nhiều thuật ngữ chuyên môn về [THAY LĨNH VỰC CỦA BẠN]. Hãy dùng safe-cut với ngưỡng tin cậy cao 0.85 để cắt gọn các khoảng nghỉ dài mà tuyệt đối không ăn lẹm vào các âm cuối câu nói, tiếp đó chạy audio-enhance preset podcast khử tạp âm phòng họp về chuẩn -14 LUFS và xuất kèm 1 bản gọn dưới 18 MB để gửi nhóm Zalo.
```
- **Template & Lệnh gợi ý:** `reels safe-cut --cut-confidence 0.85` → `reels audio-enhance --preset podcast --lufs -14` → `reels mobile-copy --max-mb 18`
- **Đầu ra nhận được:** Bản video liền mạch không mất chữ nào, tiếng nói ấm dày như thu bằng micro rời và 1 bản nhẹ gửi Zalo tức thì.

---

## 7. Hoạt hình 3D Previs, Thế giới Giấy Pop-Up, Khoa học Phẳng & So sánh Đa Phong Cách (Mẫu #37 – #42)

### Mẫu #37 — Tiền kỳ Series Phim Ngắn / Hoạt hình 3D Nhiều Tập Đồng nhất & Kiểm Trục 180 Độ
```text
Khởi tạo dự án phim ngắn nhiều tập bằng director3d cho series "[THAY TÊN SERIES CỦA BẠN, vd: Chuyện Văn Phòng Thời AI]" tỷ lệ 9:16 phong cách cg3d. Kiểm tra nhịp thoại tiếng Việt cho kịch bản [THAY NỘI DUNG ĐỐI THOẠI 2 NHÂN VẬT CỦA BẠN], biên dịch sang sân khấu 3D với các cú máy cận cảnh và qua vai (OTS), chạy audit toán học dưới 0.1 giây đảm bảo 0 bị lỗi lật trục 180 độ rồi kết xuất bản xem trước MP4 30fps.
```
- **Template & Lệnh gợi ý:** `reels director3d init` → `director3d timing` → `director3d compile` → `director3d audit` → `director3d render --backend threejs`
- **Đầu ra nhận được:** Không gian dự án chuẩn series (`story/`, `cast/`, `shots/`, `previs/`), báo cáo kiểm định góc quay 180 độ và video tiền kỳ 3D 30fps khóa bố cục nhân vật.

### Mẫu #38 — Kết xuất Sân khấu 3D sang Cảnh quay AI Thế hệ mới (`veo-3.1` / `kling-o3` / `vidu-q3` / `seedance-2.0`)
```text
Từ file cảnh `scene.json` đã khóa bố cục trong director3d, hãy xuất bản đồ chiều sâu (pass depth & beauty stills) làm ảnh tham chiếu chuẩn, sau đó gọi video-ai với preset [THAY PRESET MODEL AI CỦA BẠN: veo-3.1 | kling-o3 | vidu-q3 | seedance-2.0] kèm ảnh tham chiếu đó để sinh cảnh quay 5 giây mô tả "[THAY MÔ TẢ ÁNH SÁNG & CHẤT LIỆU CẢNH QUAY CỦA BẠN]" giữ đúng vị trí nhân vật không bị biến dạng.
```
- **Template & Lệnh gợi ý:** `reels director3d render --pass depth --depth-stills` → `reels video-ai create --preset veo-3.1 --ref-image ./stills/shot01.png`
- **Đầu ra nhận được:** Bộ ảnh khóa chiều sâu/pháp tuyến + cảnh quay AI điện ảnh bám sát chính xác góc máy đạo diễn đã dàn dựng.

### Mẫu #39 — Mở Trang Sách Thế giới Giấy Nổi 3D (`papercraft`) Có Tiếng Giấy & Dương cầm Ấm áp
```text
Dùng mô-đun papercraft dựng 1 video dọc 9:16 thế giới giấy gấp mở 3D (preset reel-9x16) dưới ánh nắng chiều vàng ấm (mood golden) với tiêu đề "[THAY TIÊU ĐỀ CÂU CHUYỆN CỦA BẠN, vd: Ngọn Hải Đăng Giữ Nhịp Giữa Biển Lớn]", phụ đề "[THAY DÒNG PHỤ ĐỀ CỦA BẠN]" và nhãn bìa giấy thương hiệu "[THAY TÊN KÊNH CỦA BẠN]". Kết xuất 30fps kèm tiếng giấy sột soạt thủ công và nhạc felt-piano chuẩn -14 LUFS, sau đó chấm điểm chất liệu giấy bằng papercraft measure.
```
- **Template & Lệnh gợi ý:** `reels papercraft init --preset reel-9x16 --mood golden` → `reels papercraft render --size reel --lufs -14` → `reels papercraft measure`
- **Đầu ra nhận được:** Video mô hình giấy nổi 3D thủ công độc bản (chạy 100% offline trên Three.js r187 Metal ANGLE), âm thanh trong trẻo 0 watermark và bảng chỉ số thẩm mỹ chất liệu giấy.

### Mẫu #40 — Hoạt hình Khoa học Phẳng Vector / Toán học Trực quan Giải thích Nguyên lý Khó
```text
Dựng video giải thích nguyên lý "[THAY NGUYÊN LÝ KHOA HỌC / CÔNG NGHỆ / KINH TẾ CỦA BẠN, vd: Hiệu ứng Mạng Lưới Làm Tăng Giá Trị Nền Tảng Theo Cấp Số Nhân]" bằng mẫu đồ họa phẳng vector kurzgesagt-science với 4 nút quỹ đạo chuyển động mượt là [THAY TÊN 4 GIAI ĐOẠN / NÚT QUỸ ĐẠO CỦA BẠN]. Ghép lời thuyết minh tiếng Việt 48kHz dễ hiểu cho học sinh và người đi làm.
```
- **Template & Lệnh gợi ý:** `template: kurzgesagt-science` (hoặc `reels manim-render` khi có file cảnh Python Manim)
- **Đầu ra nhận được:** Video đồ họa vector màu sắc vũ trụ sắc nét ở 30fps biến kiến thức trừu tượng thành hình ảnh dễ nhớ.

### Mẫu #41 — Trình diễn Xoay 360 Độ Mô hình Sản phẩm 3D `.glb` Xuất từ Blender 5.3
```text
Mình có file mô hình sản phẩm 3D `[THAY ĐƯỜNG DẪN FILE .GLB CỦA BẠN, vd: ./models/tai-nghe-moi.glb]` xuất từ Blender. Hãy nạp trực tiếp vào mẫu glb-showcase của Reels Studio với dòng tiêu đề "[THAY TÊN SẢN PHẨM 3D CỦA BẠN]", hai nhãn thông số "[THAY NHÃN TRÁI, vd: TITANIUM CNC]" và "[THAY NHÃN PHẢI, vd: PIN 48 GIỜ]", kết xuất xoay 30fps bằng nhân đồ họa Metal ANGLE ra file MP4 1080x1920.
```
- **Template & Lệnh gợi ý:** `template: glb-showcase` · `reels template render glb-showcase --data ./glb-data.json --out-dir ./work/glb --render --out ./work/glb-reel.mp4`
- **Đầu ra nhận được:** Video trưng bày vật thể 3D xoay mượt dưới ánh sáng studio mà không tốn hàng giờ render ray-tracing nặng máy.

### Mẫu #42 — Cùng 1 Nội dung Xuất thử Nhiều Phong cách từ Kho 25 Mẫu MIT (`template restyle` + `gallery.html`)
```text
Trước tiên hãy tìm trong kho 25 template của Reels Studio các mẫu hợp với chủ đề "[THAY TỪ KHÓA LĨNH VỰC CỦA BẠN, vd: giáo dục / kinh doanh]". Sau đó lấy cùng một nội dung kịch bản về "[THAY CHỦ ĐỀ CHÍNH CỦA BẠN, vd: 3 Thói Quen Sáng Sớm Giúp Giữ Tập Trung Sâu]" chạy lệnh template restyle xuất đồng loạt sang 4 phong cách khác hẳn nhau (papercut-reel, vox-collage, rough-whiteboard, elevated-editorial) kèm trang gallery.html để mình mở xem so sánh cạnh nhau trước khi chọn bản đăng chính thức.
```
- **Template & Lệnh gợi ý:** `reels template search "<từ khóa>"` → `reels template restyle --templates papercut-reel,vox-collage,rough-whiteboard,elevated-editorial --out-dir ./work/restyle-compare --render`
- **Đầu ra nhận được:** 4 video MP4 mang 4 thẩm mỹ thị giác khác nhau từ cùng 1 nội dung gốc + trang web cục bộ `gallery.html` phát song song để chọn ngay phong cách hợp gu kênh của bạn nhất!
