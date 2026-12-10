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
