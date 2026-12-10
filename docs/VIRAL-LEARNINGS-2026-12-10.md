# Bài học viral ngày 2026-12-10 (nháp, chờ anh duyệt)

Nguồn: vidIQ outlier search (Instagram + TikTok, tiếng Việt, 90 ngày gần nhất). 2 lượt quét: ngách AI/chủ DN nhỏ và ngách dưỡng da. ~30 video. Hệ số = lượt xem / mức trung vị của chính kênh đó.

**Chưa xem được:** 4 link Facebook anh gửi (môi trường cloud không mở được facebook.com, và bài cần đăng nhập). Phần "kênh dưỡng da" dưới đây suy ra từ các video dưỡng da viral trên IG/TikTok, KHÔNG phải từ đúng video anh gửi.

## 1. Cách họ kéo view (lặp lại ở nhiều kênh)
| Cơ chế | Bằng chứng | Dùng cho AgentSea |
|---|---|---|
| Hook là một cảnh/số/câu ngược, không chào hỏi | "7 GIỜ SÁNG THỨ HAI" (@tonyhocai1111 24x); "Dùng ChatGPT tạo content giờ xưa rồi" (@tony.ai.artist 78x); "Người Hoa làm ăn ba đời không đổ" (@hanhpham.daily 105x, 969K) | Mở bằng mốc giờ + nỗi đau của chủ shop |
| Câu hỏi + kết quả hiện ngay (lệnh → kết quả, lặp 3 lần), kêu gọi comment lấy mẫu lệnh | @hieuaianca 3,3M view, 341x; @danghadaplus 1,1M, 101x | Khuôn "chia đôi màn hình" cho demo agent |
| Câu chuyện thật của chủ cơ sở nhỏ (quyết định khó, cột mốc 1 năm) | @dedi.accessories 235x; @matmatchodalat 143x | Nhật ký trước/sau khi có trợ lý AI (cần số thật của khách/đối tác, có xin phép) |
| Giải trí trước, sản phẩm sau (hài hoài nghi, tiểu phẩm, kể chuyện) ở ngách dưỡng da | @thephonghuynh98 324x; @angelaphuongtrinh1995 (skit nấu ăn → lộ sản phẩm); @audio.makeup1 | Tập "tôi test thử agent trả lời khách lúc 2h sáng" |
| Tin nóng chính sách ảnh hưởng chủ DN | @thuethucchien 296x | Chỉ khi dẫn nguồn chính thức |

Quan sát phụ: phần lớn là người thật nói trước camera hoặc B-roll + giọng đọc, cắt nhanh, chữ động, nhạc vào ngay. Làm trong ≤1 ngày. Kênh nhỏ (vài trăm đến vài nghìn follower) vẫn nổ được: nội dung quyết định, không phải quy mô kênh.

## 2. Cái gì chưa biết (cần số thật, không đoán)
- Video anh gửi có tỉ lệ giữ chân bao nhiêu, đăng giờ nào, tần suất ra sao: chưa biết. Cách tìm: số liệu Insights của chính kênh mình qua vòng đo bên dưới.
- Mẫu nhỏ (~30 video). Mọi mẫu là giả thuyết để thử, không phải luật.
- Giới hạn caption/hashtag từng nền tảng ghi trong `viral-patterns.mjs` theo hiểu biết đến 06/2026: kiểm lại trước khi đăng thật.

## 3. Vòng thử-sai (công cụ tất định, 0 token AI)
```bash
reels viral-plan --topic "Trợ lý AI trả lời khách" --pain "trả lời khách" --out exp.json   # ma trận concept x hook + nháp từng kênh
reels brand-check --text "<caption>" --video out.mp4                                       # lint văn mẫu AI, hứa thu nhập, giá; kiểm 1080x1920
reels viral-record --exp exp.json --variant V001 --channel tiktok --views 5000 --hold3s 0.7 --avg-watch-pct 0.5 --shares 60 --follows 30
reels viral-report --exp exp.json --next-out round2.json                                   # người thắng (ngưỡng 1000 view, hơn >=15%) + vòng sau 1 khai thác / 1 thăm dò
```
Điểm ưu tiên tầm với: giữ 3 giây, xem hết, chia sẻ, lưu, theo dõi. Chốt đơn tính sau (`--lead-weight` mặc định 0).

## 4. Việc AI vẫn làm (tốn token)
Sinh ảnh, giọng đọc, viết lại caption đúng giọng, code. Mọi thứ còn lại (chọn khuôn, ghép hook, chấm điểm, chọn vòng sau, lint) là code.

## 5. Ranh giới
Không tự đăng, không tự comment/reaction dạo giả người (rủi ro khoá trang). Bản nháp chờ anh duyệt.

## 6. Mẫu tham chiếu IG DgH57d2hhvK (đã xem bằng vidIQ)
Hoạt hình 2D 15 giây, chia đôi màn hình đối lập "SALARY vs ASSETS", mốc Year 1→5 đổi nhịp 2-3 giây, chữ khối dày viền đen, nhạc nền không lời. Vì sao hút: đối lập cực độ nhìn là hiểu, xem lại để soi chi tiết. Chuyển sang AgentSea: "Chủ shop tự làm vs có trợ lý AI" qua 5 mốc. (Mẫu này nội dung nước ngoài: chỉ học khung chia đôi + nhịp mốc, không dùng lại hình/chữ.)

## 7. Công cụ thêm theo yêu cầu DAVINCI chưa xong (#3 #4 #5 #6 #14)
| Việc | Lệnh | Trạng thái |
|---|---|---|
| Ma trận 3 mẫu xoay vòng (10s B-roll / 22-32s giọng EN phụ đề vàng / 60-120s kể chuyện) | `viral-calendar --days 7 --per-day 3` | Có lịch sản xuất; chưa dựng đủ 3 video mẫu thật |
| Dự phòng sinh ảnh khi GPT hết quota | `image-fallback --chain "gemini:<model>,openai-compat,pollinations"` | Chuỗi dự phòng + gọi Gemini kiểu Nano Banana (generateContent) đã có và test bằng giả lập; CHƯA chạy thật vì chưa có khoá API. Tên model "Nano Banana 3" chưa biết chính xác: điền vào `--chain`. Google Flow: em chưa biết có API công khai, chưa làm |
| Quét trend >1M view/tuần, 4 nền tảng | `trend-scan --in items.json` | Công cụ chỉ LỌC dữ liệu đã quét (vidIQ/xuất tay), không tự cào; báo nền tảng thiếu dữ liệu. Chưa có nguồn dữ liệu YouTube/Facebook tự động |
| Nhãn chỉ `Teddy100x` | `brand-check --handle`, lint "Teddy Đây"/SoloBiz | Luật cứng trong lint; chưa kiểm 4 reel đã đăng (không có file) |
| Cấm nội dung cho dev (ICP Non-Tech) | lint chặn CLI/JSON/API/repo/MCP... | Có, trừ kênh github |
| "Mọi khâu dựng dùng gemini-4-carbon-high" | không làm | Là chọn model của agent, không phải việc của công cụ video |

## 8. Carousel/bài ảnh kiểu Ads Library
`carousel-plan --layout layout.json --copy copy.json --topic ...`: nhận bố cục (người/AI nhìn mẫu rồi ghi lại), nhận chữ của mình, sinh prompt ảnh từng slide để GPT Image dựng bằng sản phẩm/nội dung hướng dẫn của AgentSea, lint nhãn hiệu, và kiểm slide cuối có dẫn /opc → nhóm Zalo. Chỉ học bố cục, không sao chép chữ/ảnh/logo. Chưa có link /opc và nhóm Zalo thật: anh cấp trước khi đăng.

## 9. Đọc được từ link Facebook anh gửi (qua công cụ đọc link, chỉ lấy chữ hiển thị)
Chỉ đọc được phần chữ và số hiển thị, KHÔNG xem được hình/tiếng/nhịp cắt của video. Các số liệu (lượt xem/tim/bình luận) không có nhãn, em không đoán nghĩa.
| Link | Đọc được |
|---|---|
| share/r/1JqEczFQNX | Reel của kênh "Trong 2Brain". Hook dạng câu hỏi: "Trước mỗi quyết định lớn, bạn hỏi ai?…" (hỏi thẳng người xem, mở vòng tò mò) |
| share/r/1CYBVGT3sU | Reel của kênh "KÉN", âm thanh gốc. Caption kiểu truyền cảm hứng: "Thành công không chỉ được tạo nên từ tài năng hay những khoảnh khắc thăng hoa…". Đây KHÔNG phải kênh dưỡng da như anh nói: có thể link khác kênh em nghĩ, anh kiểm lại |
| share/p/1L7L2iroDu (bài phân tích) | Không đọc được: riêng tư, đã xoá hoặc chưa tải |
| share/p/1CVAfwRWkw | Không đọc được: như trên |
Muốn học sâu video: quay màn hình hoặc dán nội dung bài phân tích.
