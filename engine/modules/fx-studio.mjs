// Reels Studio v3.0 — FX Studio Module: 132 Motion FX Cards, 35 Explainer Styles & Zero-Token Live Param Studio
// MIT License | @zero-paywall = true | @zero-watermark = true | Pure Node.js >= 20 ESM (0 external deps)

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  safeWriteText,
  withSafeTempDir,
} from '../core/paths.mjs';
import { appendSubtitleBurnFilter } from '../core/subtitle-burner.mjs';
import { buildAssContent, escapeFfmpegFilterPath, probeMedia } from './video.mjs';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/;

function makeFx(id, category, name_vi, name_en, duration_sec, params, description_vi) {
  return Object.freeze({
    id,
    category,
    name_vi,
    name_en,
    duration_sec,
    params: Object.freeze([...params]),
    css_class: id,
    description_vi,
  });
}

// 132 Clean-Room Talking-Head & Motion FX Cards across 7 categories:
// typography (24) + data_charts (22) + compare_debate (18) + tech_ui (20)
// + map_spatial (14) + transitions_rhythm (18) + cta_social (16) = 132
export const FX_CATALOG = Object.freeze([
  // --- 1. typography (24) ---
  makeFx('fx-type-kinetic-slam', 'typography', 'Tiêu đề đập nhịp lớn', 'Kinetic Slam Headline', 1.4, ['text', 'accent', 'scale'], 'Chữ lớn rơi dứt khoát theo nhịp mở đầu 3 giây đầu.'),
  makeFx('fx-type-word-pop', 'typography', 'Bật sáng từng từ', 'Word Pop Highlight', 2.0, ['text', 'highlight_word', 'speed'], 'Từng từ nảy lên theo phách nói giúp giữ mắt người xem.'),
  makeFx('fx-type-marker-sweep', 'typography', 'Quét bút dạ quang', 'Highlighter Marker Sweep', 1.6, ['text', 'marker_color'], 'Dải màu dạ quang quét ngang sau từ khóa trọng tâm.'),
  makeFx('fx-type-typewriter-cursor', 'typography', 'Gõ chữ con trỏ nháy', 'Typewriter Cursor Reveal', 2.4, ['text', 'cursor_color', 'cps'], 'Hiệu ứng gõ từng ký tự kèm con trỏ nhấp nháy gọn gàng.'),
  makeFx('fx-type-split-mask', 'typography', 'Tách rèm chữ đôi', 'Split Curtain Mask Reveal', 1.5, ['line_top', 'line_bottom'], 'Hai dòng tiêu đề trượt ngược chiều từ trục cắt giữa.'),
  makeFx('fx-type-blur-focus', 'typography', 'Lấy nét tiêu đề', 'Depth Blur Focus-In', 1.2, ['text', 'blur_px'], 'Tiêu đề chuyển từ mờ sâu sang sắc nét kiểu ống kính điện ảnh.'),
  makeFx('fx-type-luminous-pulse', 'typography', 'Chữ đèn sáng nhịp', 'Luminous Pulse Title', 1.8, ['text', 'glow_color'], 'Ánh sáng viền chữ nhịp nhàng nổi bật trên nền tối.'),
  makeFx('fx-type-underline-draw', 'typography', 'Gạch chân vẽ tay', 'Hand-Drawn Underline Sweep', 1.3, ['text', 'stroke_color'], 'Nét gạch chân mượt tự vẽ bên dưới cụm từ quan trọng.'),
  makeFx('fx-type-quote-block', 'typography', 'Khung trích dẫn nổi', 'Editorial Pull-Quote Card', 3.2, ['quote', 'author', 'accent'], 'Thẻ trích dẫn có thanh dọc nhấn và thông tin người nói.'),
  makeFx('fx-type-chapter-slate', 'typography', 'Bảng mở chương', 'Full-Bleed Chapter Slate', 2.0, ['chapter_no', 'title'], 'Màn chia phần rõ ràng khi chuyển sang ý lớn tiếp theo.'),
  makeFx('fx-type-lower-third-clean', 'typography', 'Thanh danh tính tối giản', 'Clean Lower-Third Tag', 3.0, ['name', 'role'], 'Thanh giới thiệu tên và vai trò diễn giả gọn ở góc dưới.'),
  makeFx('fx-type-lower-third-pill', 'typography', 'Nhãn tên viên thuốc', 'Pill Badge Lower-Third', 2.8, ['name', 'badge'], 'Nhãn bo tròn hiện đại gắn góc dưới khung dọc hoặc ngang.'),
  makeFx('fx-type-strikethrough-fix', 'typography', 'Gạch bỏ sửa sai', 'Strikethrough Correction', 2.2, ['old_text', 'new_text'], 'Gạch ngang quan niệm sai và bật từ thay thế đúng ngay trên.'),
  makeFx('fx-type-number-stamp', 'typography', 'Đóng dấu thứ tự lớn', 'Bold Number Stamp', 1.1, ['number', 'label'], 'Con số thứ tự cỡ đại đóng mạnh báo bước mới trong danh sách.'),
  makeFx('fx-type-marquee-ribbon', 'typography', 'Dải chữ chạy ngang', 'Kinetic Marquee Ribbon', 3.5, ['text', 'speed', 'angle'], 'Băng rôn chữ chạy liên tục tạo nhịp năng lượng cao.'),
  makeFx('fx-type-callout-pin', 'typography', 'Ghim chú thích mũi tên', 'Pointer Callout Tag', 2.5, ['label', 'x', 'y'], 'Mũi tên chỉ thẳng vào chi tiết trong khung hình kèm nhãn.'),
  makeFx('fx-type-vertical-rail', 'typography', 'Cột chữ dọc bên lề', 'Vertical Side-Rail Title', 3.0, ['text', 'side'], 'Dòng chữ chạy dọc sát lề tạo bố cục tạp chí chuyên nghiệp.'),
  makeFx('fx-type-gradient-glide', 'typography', 'Chữ chuyển sắc mượt', 'Gradient Sweep Text', 2.2, ['text', 'gradient'], 'Dải màu chuyển sắc trôi mượt qua thân chữ tiêu đề.'),
  makeFx('fx-type-shake-alert', 'typography', 'Rung cảnh báo nhanh', 'Alert Micro-Shake Title', 1.2, ['text', 'intensity'], 'Nhịp rung nhẹ thu hút chú ý vào cảnh báo hoặc lỗi cần tránh.'),
  makeFx('fx-type-word-swap', 'typography', 'Đảo từ khóa xoay vòng', 'Slot-Reel Word Swap', 2.6, ['prefix', 'words'], 'Một vị trí chữ xoay trượt liên tục qua 3 từ khóa nhấn mạnh.'),
  makeFx('fx-type-outline-fill', 'typography', 'Viền rỗng đổ màu', 'Outline-to-Fill Reveal', 1.8, ['text', 'fill_color'], 'Chữ khởi đầu bằng nét viền rồi đổ đặc màu đồng bộ phách nhạc.'),
  makeFx('fx-type-checklist-tick', 'typography', 'Danh sách đánh dấu tích', 'Sequential Checklist Tick', 3.6, ['items', 'accent'], 'Từng mục hiện ra tuần tự kèm dấu tích xác nhận hoàn thành.'),
  makeFx('fx-type-whisper-caption', 'typography', 'Chú thích phụ nhỏ gọn', 'Minimal Whisper Caption', 2.4, ['text', 'position'], 'Dòng chú thích nguồn hoặc lưu ý nhỏ tinh tế ở mép khung.'),
  makeFx('fx-type-outro-tagline', 'typography', 'Khẩu hiệu kết bài', 'Signature Outro Tagline', 2.8, ['tagline', 'subline'], 'Cụm khẩu hiệu khép video chắc gọn và dễ nhớ.'),

  // --- 2. data_charts (22) ---
  makeFx('fx-chart-kpi-countup', 'data_charts', 'Đếm số KPI bật nhảy', 'KPI Counter Count-Up', 2.2, ['from', 'to', 'suffix', 'label'], 'Số liệu chạy tăng nhanh tới mốc đích kèm đơn vị nổi bật.'),
  makeFx('fx-chart-bar-race', 'data_charts', 'Biểu đồ cột tăng trưởng', 'Animated Vertical Bar Growth', 3.0, ['labels', 'values', 'accent'], 'Các cột dữ liệu mọc từ đáy lên theo thứ tự so sánh trực quan.'),
  makeFx('fx-chart-horizontal-rank', 'data_charts', 'Xếp hạng thanh ngang', 'Horizontal Ranking Bars', 3.2, ['items', 'max_val'], 'Thanh ngang xếp hạng top kết quả dễ đọc trên màn hình nhỏ.'),
  makeFx('fx-chart-line-spark', 'data_charts', 'Đường xu hướng phát sáng', 'Glowing Trend Line', 2.8, ['points', 'stroke_color'], 'Đường đồ thị tự vẽ từ trái sang phải nhấn mạnh đà tăng.'),
  makeFx('fx-chart-area-surge', 'data_charts', 'Vùng tăng vọt doanh thu', 'Area Surge Graph', 3.0, ['points', 'fill_gradient'], 'Biểu đồ miền tô dải màu chuyển sắc thể hiện bứt phá.'),
  makeFx('fx-chart-donut-progress', 'data_charts', 'Vòng tròn phần trăm', 'Radial Donut Progress', 2.4, ['percent', 'label', 'accent'], 'Vòng tròn tiến độ chạy mượt đến đúng tỷ lệ phần trăm.'),
  makeFx('fx-chart-pie-slice', 'data_charts', 'Miếng bánh thị phần', 'Segmented Pie Slice Pop', 2.8, ['slices', 'highlight_index'], 'Biểu đồ tròn tách nhẹ miếng dữ liệu chủ đạo ra ngoài.'),
  makeFx('fx-chart-gauge-meter', 'data_charts', 'Đồng hồ đo tốc độ', 'Semicircle Gauge Meter', 2.4, ['score', 'max_score', 'label'], 'Kim đồng hồ bán nguyệt xoay đến mức điểm hiệu năng.'),
  makeFx('fx-chart-funnel-drop', 'data_charts', 'Phễu chuyển đổi từng tầng', 'Conversion Funnel Cascade', 3.4, ['stages', 'rates'], 'Hiển thị tỷ lệ chuyển đổi giảm dần qua từng tầng phễu.'),
  makeFx('fx-chart-waterfall-delta', 'data_charts', 'Thác nước biến động', 'Waterfall Delta Breakdown', 3.4, ['steps', 'total'], 'Phân rã nguyên nhân tăng giảm từ mức đầu đến kết quả cuối.'),
  makeFx('fx-chart-timeline-milestones', 'data_charts', 'Trục thời gian cột mốc', 'Horizontal Milestone Timeline', 3.6, ['milestones', 'accent'], 'Các mốc thời gian sáng dần dọc trục phát triển dự án.'),
  makeFx('fx-chart-matrix-2x2', 'data_charts', 'Ma trận 4 góc phần tư', 'Quadrant 2x2 Matrix', 3.2, ['x_axis', 'y_axis', 'quadrants'], 'Sơ đồ 2x2 định vị chiến lược và chấm điểm ưu tiên.'),
  makeFx('fx-chart-progress-bar', 'data_charts', 'Thanh tiến độ phân đoạn', 'Segmented Progress Bar', 2.0, ['value', 'segments', 'label'], 'Thanh ngang chia đốt rõ ràng đo mức hoàn thành mục tiêu.'),
  makeFx('fx-chart-stat-pill-trio', 'data_charts', 'Bộ 3 chỉ số nhanh', 'Trio Stat Pill Strip', 2.6, ['stats'], 'Ba thẻ chỉ số xếp hàng ngang tóm tắt nhanh thành quả.'),
  makeFx('fx-chart-delta-badge', 'data_charts', 'Huy hiệu tăng giảm phần trăm', 'Delta Growth Badge', 1.6, ['delta', 'direction'], 'Nhãn mũi tên tăng hoặc giảm nổi bật cạnh số liệu chính.'),
  makeFx('fx-chart-heatmap-grid', 'data_charts', 'Lưới cường độ dữ liệu', 'Intensity Heatmap Grid', 3.0, ['rows', 'cols', 'values'], 'Ma trận ô màu biểu diễn mật độ hoạt động theo khung giờ.'),
  makeFx('fx-chart-bubble-scale', 'data_charts', 'Bong bóng tỷ lệ quy mô', 'Proportional Bubble Scale', 2.8, ['bubbles'], 'Các hình tròn phồng theo đúng tỷ lệ quy mô từng nhóm.'),
  makeFx('fx-chart-radar-skill', 'data_charts', 'Mạng nhện đa tiêu chí', 'Multi-Axis Radar Chart', 3.2, ['axes', 'scores'], 'Đa giác năng lực mở rộng từ tâm đánh giá 5 đến 6 trục.'),
  makeFx('fx-chart-scorecard-ring', 'data_charts', 'Bảng chấm điểm tổng', 'Scorecard Ring Reveal', 2.6, ['score', 'grade', 'notes'], 'Thẻ tổng kết điểm số lớn kèm xếp hạng và nhận xét ngắn.'),
  makeFx('fx-chart-revenue-ticker', 'data_charts', 'Bảng chạy doanh số', 'Live Revenue Ticker', 2.5, ['currency', 'amount', 'period'], 'Con số doanh thu lật từng chữ số kiểu bảng điện tử.'),
  makeFx('fx-chart-cost-stack', 'data_charts', 'Cột chồng cơ cấu chi phí', 'Stacked Cost Breakdown', 3.0, ['categories', 'shares'], 'Thanh chồng phân tách tỷ trọng từng khoản chi trong tổng thể.'),
  makeFx('fx-chart-retention-curve', 'data_charts', 'Đường giữ chân người xem', 'Retention Decay Curve', 3.2, ['points', 'hook_mark'], 'Biểu đồ giữ chân theo giây đánh dấu điểm rơi cần cứu.'),

  // --- 3. compare_debate (18) ---
  makeFx('fx-cmp-split-vs', 'compare_debate', 'Chia đôi đối đầu VS', 'Split-Screen VS Clash', 2.6, ['left_label', 'right_label'], 'Khung chia hai nửa tương phản với huy hiệu VS ở tâm.'),
  makeFx('fx-cmp-before-after-wipe', 'compare_debate', 'Kéo rèm Trước và Sau', 'Before-After Curtain Wipe', 2.8, ['before_label', 'after_label'], 'Thanh trượt quét ngang hé lộ khác biệt trước và sau xử lý.'),
  makeFx('fx-cmp-pros-cons-card', 'compare_debate', 'Hai cột Ưu và Nhược', 'Pros & Cons Dual Card', 3.4, ['pros', 'cons'], 'Hai thẻ song song phân định rõ mặt lợi và rủi ro.'),
  makeFx('fx-cmp-myth-vs-fact', 'compare_debate', 'Lầm tưởng và Sự thật', 'Myth vs Fact Stamp', 2.8, ['myth', 'fact'], 'Đóng dấu bác bỏ lầm tưởng phổ biến và mở sự thật kiểm chứng.'),
  makeFx('fx-cmp-old-vs-new', 'compare_debate', 'Cách cũ so với Cách mới', 'Old Way vs New Way Card', 3.0, ['old_way', 'new_way'], 'Đặt cạnh quy trình thủ công cũ với luồng tự động hóa mới.'),
  makeFx('fx-cmp-check-vs-cross', 'compare_debate', 'Bảng đối chiếu Đúng Sai', 'Checkmark vs Cross Grid', 3.0, ['rows'], 'Lưới dấu tích xanh và dấu chéo đỏ so sánh nhanh tiêu chí.'),
  makeFx('fx-cmp-price-anchor', 'compare_debate', 'Neo giá gạch ngang', 'Strikethrough Price Anchor', 2.4, ['anchor_price', 'offer_price'], 'Hiển thị mức giá tham chiếu bị gạch chéo bên cạnh mức giá thực.'),
  makeFx('fx-cmp-tier-spotlight', 'compare_debate', 'Nổi bật gói đề xuất', 'Recommended Tier Spotlight', 3.2, ['tiers', 'recommended_idx'], 'Đẩy nổi cột gói tối ưu nhất với viền sáng và nhãn gợi ý.'),
  makeFx('fx-cmp-speed-duel', 'compare_debate', 'Đua tốc độ song song', 'Side-by-Side Speed Duel', 2.8, ['left_sec', 'right_sec'], 'Hai thanh chạy đồng thời chứng minh chênh lệch thời gian xử lý.'),
  makeFx('fx-cmp-balance-scale', 'compare_debate', 'Cán cân nghiêng tỷ trọng', 'Weighted Balance Scale', 2.6, ['left_weight', 'right_weight'], 'Thanh cân nghiêng trực quan theo bên chiếm ưu thế hơn.'),
  makeFx('fx-cmp-verdict-banner', 'compare_debate', 'Thanh kết luận chung cuộc', 'Final Verdict Banner', 2.2, ['winner', 'reason'], 'Băng kết luận dứt khoát tổng kết ai thắng sau so sánh.'),
  makeFx('fx-cmp-argument-pingpong', 'compare_debate', 'Thẻ tranh luận qua lại', 'Debate Ping-Pong Bubbles', 3.5, ['side_a', 'side_b'], 'Hai luồng lập luận đối đáp trái phải nhịp nhàng.'),
  makeFx('fx-cmp-rookie-vs-pro', 'compare_debate', 'Người mới và Chuyên gia', 'Beginner vs Expert Contrast', 3.0, ['beginner', 'expert'], 'So sánh trực diện thói quen người mới và tư duy chuyên gia.'),
  makeFx('fx-cmp-slider-meter', 'compare_debate', 'Thanh kéo độ lệch quan điểm', 'Spectrum Slider Meter', 2.4, ['left_pole', 'right_pole', 'value'], 'Chấm chỉ thị trượt trên thước đo giữa hai thái cực.'),
  makeFx('fx-cmp-feature-matrix', 'compare_debate', 'Bảng so sánh tính năng', 'Feature Comparison Matrix', 3.6, ['columns', 'rows'], 'Bảng đối chiếu đa cột gọn gàng cho bài đánh giá công cụ.'),
  makeFx('fx-cmp-cost-vs-value', 'compare_debate', 'Chi phí đối xứng Giá trị', 'Cost vs Value Flip Card', 2.8, ['cost', 'value'], 'Thẻ xoay lật từ chi phí bỏ ra sang giá trị thu về.'),
  makeFx('fx-cmp-win-lose-tally', 'compare_debate', 'Bảng đếm tỷ số hiệp', 'Round Tally Scoreboard', 2.5, ['score_a', 'score_b'], 'Bảng điểm cộng dồn sau từng vòng đối đầu tính năng.'),
  makeFx('fx-cmp-redflag-greenflag', 'compare_debate', 'Cờ đỏ và Cờ xanh', 'Red Flag vs Green Flag Pop', 2.6, ['red_flags', 'green_flags'], 'Nhãn cảnh báo cờ đỏ và tín hiệu tốt cờ xanh bật rõ ràng.'),

  // --- 4. tech_ui (20) ---
  makeFx('fx-ui-terminal-stream', 'tech_ui', 'Cửa sổ dòng lệnh chạy chữ', 'Terminal Command Stream', 3.2, ['command', 'output'], 'Cửa sổ dòng lệnh tối màu hiển thị lệnh chạy và log kết quả.'),
  makeFx('fx-ui-code-diff', 'tech_ui', 'So sánh mã nguồn xanh đỏ', 'Code Diff Highlight Card', 3.0, ['removed', 'added'], 'Khung mã nguồn tô đỏ dòng cũ và tô xanh dòng cải tiến.'),
  makeFx('fx-ui-browser-frame', 'tech_ui', 'Khung trình duyệt nổi', 'Floating Browser Window', 2.8, ['url', 'title'], 'Khung cửa sổ web tối giản nâng độ tin cậy cho ảnh chụp giao diện.'),
  makeFx('fx-ui-mobile-mockup', 'tech_ui', 'Khung màn hình điện thoại', 'Mobile Viewport Mockup', 3.0, ['title', 'accent'], 'Khung thiết bị di động nghiêng nhẹ trình diễn giao diện ứng dụng.'),
  makeFx('fx-ui-toast-notify', 'tech_ui', 'Thông báo trượt góc trên', 'Slide-In Toast Notification', 2.2, ['title', 'message', 'status'], 'Thẻ thông báo nhỏ trượt êm vào góc trên báo trạng thái.'),
  makeFx('fx-ui-chat-bubble-flow', 'tech_ui', 'Luồng tin nhắn hội thoại', 'Messaging Bubble Sequence', 3.4, ['messages'], 'Chuỗi bong bóng hỏi đáp hiện tuần tự như đoạn chat thật.'),
  makeFx('fx-ui-search-bar-type', 'tech_ui', 'Thanh tìm kiếm gõ từ khóa', 'Search Bar Auto-Type', 2.6, ['query', 'result_count'], 'Ô tìm kiếm tự gõ truy vấn và bật số lượng kết quả khớp.'),
  makeFx('fx-ui-cursor-click', 'tech_ui', 'Con trỏ di chuyển bấm nút', 'Animated Cursor Click Ripple', 2.0, ['button_label', 'x', 'y'], 'Con trỏ trượt tới nút hành động kèm vòng sóng nhấn rõ nét.'),
  makeFx('fx-ui-workflow-nodes', 'tech_ui', 'Sơ đồ nút quy trình nối dây', 'Connected Workflow Nodes', 3.6, ['nodes', 'accent'], 'Các khối bước tự động nối nhau bằng đường tín hiệu chạy sáng.'),
  makeFx('fx-ui-api-packet', 'tech_ui', 'Luồng gói tin API chuyển động', 'API Request-Response Flow', 2.8, ['method', 'endpoint', 'status'], 'Gói tin chạy giữa máy khách và máy chủ kèm mã phản hồi 200.'),
  makeFx('fx-ui-toggle-switch', 'tech_ui', 'Công tắc bật tắt trạng thái', 'State Toggle Switch Flip', 1.6, ['label', 'state'], 'Công tắc gạt mượt minh họa bật chế độ tối ưu mới.'),
  makeFx('fx-ui-kbd-shortcut', 'tech_ui', 'Tổ hợp phím tắt nổi', 'Keyboard Shortcut Keycaps', 1.8, ['keys', 'action'], 'Các phím bấm nổi khối 3D minh họa phím tắt thao tác nhanh.'),
  makeFx('fx-ui-file-tree-reveal', 'tech_ui', 'Cây thư mục mở nhánh', 'Expandable File Tree', 3.0, ['paths'], 'Cấu trúc thư mục dự án xổ từng dòng làm rõ kiến trúc.'),
  makeFx('fx-ui-prompt-box', 'tech_ui', 'Ô nhập lệnh AI chạy kết quả', 'Prompt Input-to-Output Box', 3.2, ['prompt', 'result'], 'Khung nhập chỉ dẫn chuyển mượt sang thẻ kết quả đầu ra.'),
  makeFx('fx-ui-status-pill', 'tech_ui', 'Nhãn trạng thái trực tuyến', 'Live Status Indicator Pill', 2.0, ['label', 'color'], 'Viên thuốc có chấm đèn nhấp nháy báo tiến trình đang chạy.'),
  makeFx('fx-ui-loading-skeleton', 'tech_ui', 'Khung tải dữ liệu chuyển sáng', 'Shimmer Skeleton Loader', 2.0, ['rows'], 'Hiệu ứng ánh sáng quét ngang chuyển từ chờ tải sang nội dung.'),
  makeFx('fx-ui-magnifier-loupe', 'tech_ui', 'Kính lúp phóng đại chi tiết', 'UI Magnifier Zoom Loupe', 2.6, ['focus_x', 'focus_y', 'zoom'], 'Vòng tròn phóng đại nổi bật đúng nút hoặc số nhỏ trên màn hình.'),
  makeFx('fx-ui-modal-dialog', 'tech_ui', 'Hộp thoại xác nhận bật lên', 'Crisp Modal Dialog Pop', 2.4, ['heading', 'cta_text'], 'Hộp thoại nổi ở tâm màn hình nhấn mạnh quyết định quan trọng.'),
  makeFx('fx-ui-metric-dashboard', 'tech_ui', 'Thẻ bảng điều khiển mini', 'Mini Dashboard Tile Grid', 3.2, ['tiles'], 'Lưới 4 ô số liệu thời gian thực theo phong cách điều hành.'),
  makeFx('fx-ui-badge-verified', 'tech_ui', 'Tem xác thực hoàn tất', 'Verified Check Badge Pop', 1.6, ['label', 'accent'], 'Huy hiệu dấu tích xác minh nảy gọn sau bước kiểm thử.'),

  // --- 5. map_spatial (14) ---
  makeFx('fx-map-pin-drop', 'map_spatial', 'Thả ghim định vị địa điểm', 'Location Pin Bounce Drop', 2.0, ['place', 'lat', 'lon'], 'Ghim định vị rơi nảy kèm vòng tròn lan tỏa tại điểm đến.'),
  makeFx('fx-map-route-trace', 'map_spatial', 'Vẽ tuyến đường di chuyển', 'Animated Route Path Trace', 3.2, ['from', 'to', 'distance'], 'Đường nối nét đứt chạy dần từ điểm xuất phát đến đích.'),
  makeFx('fx-map-radar-pulse', 'map_spatial', 'Sóng ra-đa quét vùng', 'Concentric Radar Pulse', 2.6, ['center_label', 'radius_km'], 'Vòng sóng đồng tâm quét phạm vi phủ sóng hoặc khu vực mục tiêu.'),
  makeFx('fx-map-distance-arc', 'map_spatial', 'Cung nối hai thành phố', 'Great-Circle Flight Arc', 2.8, ['origin', 'destination'], 'Đường cong cao nối hai điểm địa lý xa nhau đầy chiều sâu.'),
  makeFx('fx-map-zone-highlight', 'map_spatial', 'Tô sáng khu vực bản đồ', 'Region Polygon Highlight', 2.6, ['region', 'accent'], 'Vùng đa giác sáng nổi tách biệt khu vực đang phân tích.'),
  makeFx('fx-map-coord-ticker', 'map_spatial', 'Thanh tọa độ kinh vĩ tuyến', 'Geo Coordinate HUD Ticker', 2.4, ['lat', 'lon', 'altitude'], 'Dải thông số tọa độ địa lý kiểu màn hình chỉ huy.'),
  makeFx('fx-map-compass-spin', 'map_spatial', 'La bàn định hướng xoay', 'Directional Compass Dial', 2.2, ['bearing', 'label'], 'Mặt số la bàn xoay mượt chỉ đúng hướng mục tiêu.'),
  makeFx('fx-map-radius-ring', 'map_spatial', 'Vòng tròn bán kính phục vụ', 'Service Radius Ring', 2.5, ['radius', 'unit'], 'Vòng tròn bán kính mở rộng minh họa phạm vi giao hàng hoặc phủ sóng.'),
  makeFx('fx-map-grid-zoom', 'map_spatial', 'Phóng to lưới địa lý', 'Spatial Grid Zoom-In', 2.4, ['sector', 'zoom'], 'Lưới tọa độ phóng cận nhanh xuống đúng ô khu vực cần soi.'),
  makeFx('fx-map-multi-hub', 'map_spatial', 'Mạng lưới nhiều điểm kết nối', 'Multi-Hub Network Nodes', 3.4, ['hubs'], 'Nhiều điểm chi nhánh bật sáng và kết nối về trung tâm điều phối.'),
  makeFx('fx-map-elevation-band', 'map_spatial', 'Dải cao độ địa hình', 'Terrain Elevation Profile', 3.0, ['peaks', 'unit'], 'Mặt cắt cao độ chạy ngang minh họa địa hình hoặc quy mô.'),
  makeFx('fx-map-storefront-card', 'map_spatial', 'Thẻ địa chỉ cửa hàng', 'Storefront Location Card', 2.8, ['name', 'address', 'hours'], 'Thẻ thông tin địa điểm gọn đẹp gắn kèm ghim bản đồ.'),
  makeFx('fx-map-timezone-strip', 'map_spatial', 'Dải múi giờ toàn cầu', 'Global Timezone Strip', 2.8, ['cities'], 'Thanh so sánh giờ địa phương giữa các thị trường quốc tế.'),
  makeFx('fx-map-heatmap-cluster', 'map_spatial', 'Cụm điểm mật độ khu vực', 'Spatial Density Cluster', 2.8, ['clusters'], 'Các cụm nhiệt tỏa sáng thể hiện mật độ khách hàng theo vùng.'),

  // --- 6. transitions_rhythm (18) ---
  makeFx('fx-tr-whip-pan-left', 'transitions_rhythm', 'Lia máy nhanh sang trái', 'Whip-Pan Left Blur', 0.45, ['blur_strength'], 'Quét ngang cực nhanh sang trái kèm nhòe chuyển động.'),
  makeFx('fx-tr-whip-pan-right', 'transitions_rhythm', 'Lia máy nhanh sang phải', 'Whip-Pan Right Blur', 0.45, ['blur_strength'], 'Quét ngang cực nhanh sang phải chuyển cảnh dứt khoát.'),
  makeFx('fx-tr-punch-zoom-in', 'transitions_rhythm', 'Đẩy ống kính bật cận', 'Beat Punch Zoom-In', 0.4, ['scale_factor'], 'Phóng cận đột ngột đúng phách nhấn tăng nhịp kể chuyện.'),
  makeFx('fx-tr-punch-zoom-out', 'transitions_rhythm', 'Kéo ống kính mở rộng', 'Beat Punch Zoom-Out', 0.4, ['scale_factor'], 'Kéo rộng khung hình nhanh trả lại toàn cảnh thoáng mắt.'),
  makeFx('fx-tr-iris-circle', 'transitions_rhythm', 'Mở vòng tròn tâm khung', 'Iris Circle Wipe', 0.7, ['origin_x', 'origin_y'], 'Vòng tròn giãn nở từ tâm hé lộ cảnh tiếp theo.'),
  makeFx('fx-tr-diagonal-slash', 'transitions_rhythm', 'Chém chéo chuyển cảnh', 'Diagonal Slash Wipe', 0.55, ['angle', 'accent'], 'Đường cắt chéo sắc nét quét qua toàn khung hình.'),
  makeFx('fx-tr-curtain-split', 'transitions_rhythm', 'Rèm mở hai phía', 'Center Curtain Split', 0.65, ['direction'], 'Khung tách đôi từ giữa mở ra cảnh mới ở lớp dưới.'),
  makeFx('fx-tr-flash-exposure', 'transitions_rhythm', 'Lóe sáng chuyển nhịp', 'Exposure Flash Cut', 0.35, ['peak_opacity'], 'Chớp sáng ngắn gọn tạo cảm giác cắt cảnh giàu năng lượng.'),
  makeFx('fx-tr-film-burn', 'transitions_rhythm', 'Cháy phim ánh ấm', 'Warm Light-Leak Sweep', 0.75, ['tint'], 'Vệt sáng cam ấm quét ngang mang chất tư liệu điện ảnh.'),
  makeFx('fx-tr-glitch-slice', 'transitions_rhythm', 'Lệch sóng kỹ thuật số', 'RGB Slice Glitch Cut', 0.4, ['slices'], 'Tách dải màu nhẹ trong tích tắc hợp chủ đề công nghệ.'),
  makeFx('fx-tr-blinds-slat', 'transitions_rhythm', 'Mành sọc lật cảnh', 'Venetian Blinds Reveal', 0.7, ['bands'], 'Các dải sọc song song đồng loạt xoay lộ khung mới.'),
  makeFx('fx-tr-card-flip-3d', 'transitions_rhythm', 'Lật thẻ không gian 3D', '3D Perspective Card Flip', 0.65, ['axis'], 'Toàn khung xoay 180 độ theo trục đứng hoặc ngang.'),
  makeFx('fx-tr-slide-push-up', 'transitions_rhythm', 'Đẩy khung trượt lên', 'Vertical Slide Push-Up', 0.5, ['easing'], 'Cảnh mới đẩy cảnh cũ trượt lên trên tự nhiên như lướt điện thoại.'),
  makeFx('fx-tr-clock-sweep', 'transitions_rhythm', 'Quét kim đồng hồ chuyển cảnh', 'Radial Clock Sweep', 0.75, ['direction'], 'Chuyển cảnh quét vòng tròn 360 độ kiểu mặt đồng hồ.'),
  makeFx('fx-tr-grid-mosaic', 'transitions_rhythm', 'Vỡ ô lưới ghép cảnh', 'Tile Mosaic Assemble', 0.8, ['cols', 'rows'], 'Các ô vuông lật nối tiếp ghép thành hình mới sắc sảo.'),
  makeFx('fx-tr-zoom-blur-hit', 'transitions_rhythm', 'Đập nhịp nhòe tâm', 'Radial Zoom-Blur Hit', 0.4, ['intensity'], 'Cú giật nhòe hướng tâm ăn khớp tiếng trống rơi.'),
  makeFx('fx-tr-ink-bleed', 'transitions_rhythm', 'Loang mực chuyển nền', 'Organic Ink Matte Reveal', 0.85, ['edge_softness'], 'Mảng mực lan mềm tự nhiên hợp video kể chuyện sâu lắng.'),
  makeFx('fx-tr-beat-flash-frame', 'transitions_rhythm', 'Nháy viền đúng phách nhạc', 'Rhythm Frame Pulse', 0.5, ['border_color', 'bpm'], 'Đường viền khung sáng nhẹ nhịp nhàng theo BPM bản nhạc.'),

  // --- 7. cta_social (16) ---
  makeFx('fx-cta-follow-pill', 'cta_social', 'Nút theo dõi bật nháy', 'Follow Action Pill', 2.4, ['handle', 'cta_text'], 'Nút theo dõi bo tròn nảy nhẹ nhắc người xem bấm ngay.'),
  makeFx('fx-cta-subscribe-bell', 'cta_social', 'Nút đăng ký rung chuông', 'Subscribe & Bell Ring', 2.6, ['channel_name'], 'Nút đăng ký đổi màu kèm biểu tượng chuông lắc nhẹ.'),
  makeFx('fx-cta-comment-keyword', 'cta_social', 'Gợi ý bình luận từ khóa', 'Comment Keyword Prompt', 2.8, ['keyword', 'reward'], 'Thẻ kêu gọi để lại từ khóa nhận tài liệu hoặc kịch bản.'),
  makeFx('fx-cta-save-bookmark', 'cta_social', 'Nhắc lưu bài xem lại', 'Save Bookmark Pulse', 2.2, ['label'], 'Biểu tượng đánh dấu sáng lên nhắc lưu video dùng về sau.'),
  makeFx('fx-cta-share-arrow', 'cta_social', 'Mũi tên chia sẻ bạn bè', 'Share Arrow Bounce', 2.2, ['prompt'], 'Mũi tên cong nhún nhịp hướng về nút chia sẻ.'),
  makeFx('fx-cta-link-bio-card', 'cta_social', 'Thẻ dẫn liên kết hồ sơ', 'Link-in-Bio Spotlight Card', 2.8, ['label', 'url_hint'], 'Khung hướng dẫn bấm vào đường dẫn trên trang cá nhân.'),
  makeFx('fx-cta-qr-scan-box', 'cta_social', 'Khung quét mã QR góc khung', 'Corner QR Scan Frame', 3.5, ['label', 'caption'], 'Khung mã QR gọn gàng kèm tia quét nhẹ ở góc an toàn.'),
  makeFx('fx-cta-countdown-timer', 'cta_social', 'Đồng hồ đếm ngược ưu đãi', 'Urgency Countdown Pill', 3.0, ['seconds', 'label'], 'Nhãn đếm ngược thời gian tạo động lực hành động ngay.'),
  makeFx('fx-cta-poll-bar', 'cta_social', 'Thanh bình chọn hai phương án', 'Interactive Poll Bar', 3.0, ['option_a', 'option_b'], 'Thẻ khảo sát hai lựa chọn kích thích bình luận tranh luận.'),
  makeFx('fx-cta-rating-stars', 'cta_social', 'Đánh giá 5 sao tỏa sáng', 'Five-Star Review Pop', 2.2, ['rating', 'count'], 'Năm ngôi sao bật tuần tự tăng độ tin cậy xã hội.'),
  makeFx('fx-cta-testimonial-quote', 'cta_social', 'Thẻ phản hồi khách hàng', 'Customer Proof Card', 3.4, ['quote', 'customer'], 'Khung đánh giá thực tế từ khách hàng kèm điểm nhấn nổi.'),
  makeFx('fx-cta-free-gift-tag', 'cta_social', 'Nhãn quà tặng miễn phí', 'Free Resource Tag', 2.4, ['gift_name'], 'Nhãn nổi bật quà tặng đi kèm khi tương tác bài viết.'),
  makeFx('fx-cta-handle-clean-tag', 'cta_social', 'Thẻ tên kênh gọn sạch', 'Clean Creator Handle Tag', 3.0, ['handle', 'platform'], 'Thẻ định danh kênh tối giản không đóng dấu nước.'),
  makeFx('fx-cta-next-part-teaser', 'cta_social', 'Thẻ hẹn phần tiếp theo', 'Next-Episode Teaser Bar', 2.6, ['next_title'], 'Thanh giới thiệu tập sau giữ chân người xem quay lại.'),
  makeFx('fx-cta-dm-inbox-prompt', 'cta_social', 'Nhắc nhắn tin nhận tài liệu', 'Direct Message Prompt', 2.6, ['keyword'], 'Bong bóng hướng dẫn gửi tin nhắn trực tiếp nhận bộ mẫu.'),
  makeFx('fx-cta-end-card-dual', 'cta_social', 'Khung kết hai điểm bấm', 'Dual End-Screen Action Card', 4.0, ['left_title', 'right_title'], 'Bố cục kết video hai ô đề xuất xem tiếp và hành động chính.'),
]);

export const FX_CATEGORIES = Object.freeze([
  'typography',
  'data_charts',
  'compare_debate',
  'tech_ui',
  'map_spatial',
  'transitions_rhythm',
  'cta_social',
]);

const FX_MAP = new Map(FX_CATALOG.map((item) => [item.id, item]));

// 35 Clean-Room Explainer Styles with Vietnamese typography, color palettes, BPM & pacing
function makeStyle(id, name_vi, palette, bpm, font_vi, transition, pacing, best_for) {
  return Object.freeze({
    id,
    name_vi,
    palette: Object.freeze({ ...palette }),
    bpm,
    font_vi,
    transition,
    pacing,
    best_for,
  });
}

export const EXPLAINER_STYLES = Object.freeze([
  makeStyle('editorial-dark', 'Biên tập tối sang trọng', { bg: '#0b0f17', surface: '#151d2e', primary: '#f59e0b', accent: '#38bdf8', text: '#f8fafc' }, 104, 'Be Vietnam Pro', 'fx-tr-curtain-split', 'medium', 'Phân tích chuyên sâu, bình luận chiến lược'),
  makeStyle('swiss-grid', 'Lưới Thụy Sĩ chuẩn mực', { bg: '#f8f7f4', surface: '#ffffff', primary: '#dc2626', accent: '#111827', text: '#111827' }, 112, 'Be Vietnam Pro', 'fx-tr-slide-push-up', 'crisp', 'Trình bày khung tư duy, bảng so sánh rõ ràng'),
  makeStyle('whiteboard-clean', 'Bảng trắng giải thích nhanh', { bg: '#ffffff', surface: '#f1f5f9', primary: '#2563eb', accent: '#f97316', text: '#0f172a' }, 108, 'Lexend', 'fx-tr-iris-circle', 'steady', 'Giảng dạy khái niệm, bài học từng bước'),
  makeStyle('neon-terminal', 'Dòng lệnh lập trình tối', { bg: '#070b12', surface: '#0f172a', primary: '#22d3ee', accent: '#a855f7', text: '#e2e8f0' }, 122, 'JetBrains Mono', 'fx-tr-glitch-slice', 'fast', 'Kỹ thuật phần mềm, tự động hóa, AI Agent'),
  makeStyle('paper-cutout', 'Cắt giấy thủ công ấm áp', { bg: '#f5efe6', surface: '#fffaf2', primary: '#ea580c', accent: '#0d9488', text: '#1c1917' }, 100, 'Plus Jakarta Sans', 'fx-tr-card-flip-3d', 'relaxed', 'Kể chuyện thương hiệu, kiến thức đời sống'),
  makeStyle('blueprint-tech', 'Bản vẽ kỹ thuật xanh lam', { bg: '#0a1e3d', surface: '#112c56', primary: '#38bdf8', accent: '#facc15', text: '#f0f9ff' }, 114, 'Space Grotesk', 'fx-tr-diagonal-slash', 'crisp', 'Kiến trúc hệ thống, cơ khí, quy trình kỹ thuật'),
  makeStyle('kinetic-bold', 'Chữ động nhịp mạnh', { bg: '#111111', surface: '#1f1f1f', primary: '#facc15', accent: '#fb7185', text: '#ffffff' }, 128, 'Montserrat', 'fx-tr-punch-zoom-in', 'fast', 'Video ngắn 30 giây, mở đầu kéo giữ chân'),
  makeStyle('cinematic-doc', 'Tài liệu điện ảnh sâu lắng', { bg: '#0c0d10', surface: '#181a20', primary: '#d97706', accent: '#94a3b8', text: '#f1f5f9' }, 92, 'Merriweather', 'fx-tr-film-burn', 'slow', 'Phim tài liệu ngắn, chân dung nhân vật'),
  makeStyle('minimal-studio', 'Tối giản phòng trưng bày', { bg: '#fafafa', surface: '#f4f4f5', primary: '#18181b', accent: '#2563eb', text: '#09090b' }, 106, 'Inter', 'fx-tr-punch-zoom-out', 'steady', 'Ra mắt sản phẩm tinh gọn, công nghệ tiêu dùng'),
  makeStyle('warm-documentary', 'Phóng sự ánh nắng ấm', { bg: '#1c1510', surface: '#2b2119', primary: '#f59e0b', accent: '#fb923c', text: '#fef3c7' }, 96, 'Lora', 'fx-tr-ink-bleed', 'slow', 'Du lịch, ẩm thực địa phương, câu chuyện con người'),
  makeStyle('fintech-pro', 'Tài chính số chuẩn xác', { bg: '#06121e', surface: '#0e2236', primary: '#10b981', accent: '#38bdf8', text: '#f8fafc' }, 116, 'Be Vietnam Pro', 'fx-tr-slide-push-up', 'medium', 'Chứng khoán, dòng tiền, báo cáo doanh thu'),
  makeStyle('isometric-3d', 'Khối nổi đẳng cự 3D', { bg: '#101426', surface: '#1b2240', primary: '#6366f1', accent: '#2dd4bf', text: '#f8fafc' }, 118, 'Plus Jakarta Sans', 'fx-tr-card-flip-3d', 'medium', 'Giải thích hạ tầng đám mây, chuỗi cung ứng'),
  makeStyle('comic-pop', 'Truyện tranh tương phản cao', { bg: '#fffbeb', surface: '#fef08a', primary: '#ef4444', accent: '#2563eb', text: '#111827' }, 130, 'Montserrat', 'fx-tr-whip-pan-left', 'fast', 'Giải trí giáo dục, châm biếm nhẹ, phản biện vui'),
  makeStyle('retro-crt', 'Màn hình hoài niệm CRT', { bg: '#0c120c', surface: '#142114', primary: '#4ade80', accent: '#f59e0b', text: '#dcfce7' }, 118, 'JetBrains Mono', 'fx-tr-glitch-slice', 'fast', 'Lịch sử công nghệ, văn hóa mạng, công cụ cổ điển'),
  makeStyle('glass-modern', 'Kính mờ ánh sáng hiện đại', { bg: '#0f172a', surface: '#1e293b', primary: '#38bdf8', accent: '#f472b6', text: '#f8fafc' }, 115, 'Inter', 'fx-tr-iris-circle', 'medium', 'Giới thiệu ứng dụng, tính năng phần mềm mới'),
  makeStyle('chalkboard-edu', 'Bảng phấn lớp học', { bg: '#14261c', surface: '#1d3628', primary: '#fde047', accent: '#93c5fd', text: '#f8fafc' }, 102, 'Lexend', 'fx-tr-blinds-slat', 'steady', 'Toán học, bài giảng ngắn, ôn tập nhanh'),
  makeStyle('magazine-editorial', 'Tạp chí thời trang ấn phẩm', { bg: '#faf8f5', surface: '#f0ebe1', primary: '#1c1917', accent: '#b45309', text: '#1c1917' }, 104, 'Playfair Display', 'fx-tr-curtain-split', 'medium', 'Thẩm mỹ, phong cách sống, bình phẩm thiết kế'),
  makeStyle('news-broadcast', 'Bản tin thời sự tốc độ', { bg: '#0b162c', surface: '#16284c', primary: '#ef4444', accent: '#facc15', text: '#ffffff' }, 124, 'Be Vietnam Pro', 'fx-tr-diagonal-slash', 'fast', 'Điểm tin thị trường, cập nhật xu hướng nóng'),
  makeStyle('code-walkthrough', 'Hướng dẫn từng dòng mã', { bg: '#0d1117', surface: '#161b22', primary: '#58a6ff', accent: '#3fb950', text: '#e6edf3' }, 110, 'JetBrains Mono', 'fx-tr-slide-push-up', 'steady', 'Hướng dẫn lập trình, soi lỗi và tối ưu hiệu năng'),
  makeStyle('data-story', 'Kể chuyện bằng dữ liệu', { bg: '#0f172a', surface: '#1e293b', primary: '#06b6d4', accent: '#fbbf24', text: '#f8fafc' }, 108, 'Be Vietnam Pro', 'fx-tr-clock-sweep', 'steady', 'Báo cáo thị trường, khảo sát ngành, thống kê'),
  makeStyle('luxury-gold', 'Đen tuyền ánh kim sang trọng', { bg: '#0a0908', surface: '#1a1714', primary: '#d4af37', accent: '#f3e5ab', text: '#fafaf9' }, 96, 'Playfair Display', 'fx-tr-film-burn', 'slow', 'Bất động sản cao cấp, đồng hồ, dịch vụ VIP'),
  makeStyle('eco-organic', 'Xanh tự nhiên bền vững', { bg: '#f2f7f2', surface: '#e4efe4', primary: '#15803d', accent: '#ca8a04', text: '#14291a' }, 100, 'Plus Jakarta Sans', 'fx-tr-ink-bleed', 'relaxed', 'Nông sản sạch, sức khỏe, lối sống xanh'),
  makeStyle('medical-clean', 'Y tế khoa học tin cậy', { bg: '#f4f9fc', surface: '#ffffff', primary: '#0284c7', accent: '#0d9488', text: '#0f172a' }, 104, 'Inter', 'fx-tr-iris-circle', 'steady', 'Sức khỏe cộng đồng, dinh dưỡng, phòng khám'),
  makeStyle('startup-pitch', 'Trình bày gọi vốn gọn sắc', { bg: '#090d1a', surface: '#141c33', primary: '#818cf8', accent: '#34d399', text: '#ffffff' }, 120, 'Be Vietnam Pro', 'fx-tr-punch-zoom-in', 'fast', 'Giới thiệu mô hình kinh doanh, demo giải pháp'),
  makeStyle('story-book', 'Sách kể chuyện dịu mắt', { bg: '#fdf6ec', surface: '#f7ead7', primary: '#c2410c', accent: '#7c3aed', text: '#292524' }, 94, 'Lora', 'fx-tr-card-flip-3d', 'relaxed', 'Bài học cuộc sống, truyện ngụ ngôn kinh doanh'),
  makeStyle('noir-mystery', 'Trinh thám đen trắng kịch tính', { bg: '#09090b', surface: '#18181b', primary: '#e4e4e7', accent: '#dc2626', text: '#fafafa' }, 98, 'Merriweather', 'fx-tr-flash-exposure', 'slow', 'Bóc tách vụ việc, giải mã ẩn số, cảnh báo lừa đảo'),
  makeStyle('podcast-wave', 'Sóng âm phòng thu trò chuyện', { bg: '#13111c', surface: '#1f1b2e', primary: '#f43f5e', accent: '#38bdf8', text: '#f8fafc' }, 106, 'Be Vietnam Pro', 'fx-tr-beat-flash-frame', 'steady', 'Cắt đoạn podcast, trích dẫn phỏng vấn chuyên gia'),
  makeStyle('arcade-pixel', 'Trò chơi điểm ảnh sôi động', { bg: '#120826', surface: '#221145', primary: '#facc15', accent: '#22d3ee', text: '#ffffff' }, 132, 'Space Grotesk', 'fx-tr-grid-mosaic', 'fast', 'Nội dung game, thử thách nhanh, đố vui tương tác'),
  makeStyle('vapor-pastel', 'Màu phấn mềm hiện đại', { bg: '#fdf2f8', surface: '#fce7f3', primary: '#ec4899', accent: '#6366f1', text: '#1f2937' }, 114, 'Plus Jakarta Sans', 'fx-tr-whip-pan-right', 'medium', 'Làm đẹp, thời trang trẻ, sản phẩm sáng tạo'),
  makeStyle('brutalist-zine', 'Ấn phẩm phá cách thô mộc', { bg: '#f4f4f0', surface: '#e5e5dc', primary: '#111111', accent: '#ff4d00', text: '#111111' }, 126, 'Space Grotesk', 'fx-tr-diagonal-slash', 'fast', 'Quan điểm mạnh, sáng tạo nghệ thuật, thời trang đường phố'),
  makeStyle('product-studio', 'Phòng chụp sản phẩm sắc nét', { bg: '#111827', surface: '#1f2937', primary: '#fb923c', accent: '#38bdf8', text: '#f9fafb' }, 118, 'Inter', 'fx-tr-zoom-blur-hit', 'medium', 'Đánh giá thiết bị, video bán hàng thương mại điện tử'),
  makeStyle('infographic-flat', 'Đồ họa phẳng trực quan', { bg: '#f8fafc', surface: '#e2e8f0', primary: '#0f766e', accent: '#f97316', text: '#0f172a' }, 110, 'Be Vietnam Pro', 'fx-tr-blinds-slat', 'steady', 'Tóm tắt sách, hướng dẫn quy trình nhiều bước'),
  makeStyle('architectural-line', 'Đường nét kiến trúc tinh xảo', { bg: '#f5f5f4', surface: '#e7e5e4', primary: '#292524', accent: '#0369a1', text: '#1c1917' }, 100, 'Space Grotesk', 'fx-tr-curtain-split', 'steady', 'Nội thất, quy hoạch không gian, thiết kế công trình'),
  makeStyle('cyber-hud', 'Giao diện chỉ huy tương lai', { bg: '#040814', surface: '#0b1630', primary: '#00f5d4', accent: '#ff2e88', text: '#e2f1ff' }, 126, 'JetBrains Mono', 'fx-tr-zoom-blur-hit', 'fast', 'Công nghệ AI, phần cứng, phân tích hiệu năng'),
  makeStyle('studio-coral', 'San hô rực rỡ giàu cảm xúc', { bg: '#181014', surface: '#281820', primary: '#ff6b57', accent: '#fbbf24', text: '#fff7f5' }, 118, 'Be Vietnam Pro', 'fx-tr-whip-pan-left', 'medium', 'Thương hiệu cá nhân, bán hàng truyền cảm hứng'),
  makeStyle('watercolour-art', 'Màu nước nghệ thuật loang mềm', { bg: '#fbf8f3', surface: '#f2eadf', primary: '#2563eb', accent: '#ec4899', text: '#1e293b' }, 96, 'Lora', 'fx-tr-ink-bleed', 'relaxed', 'Kể chuyện giàu cảm xúc, giáo dục, thương hiệu thủ công'),
  makeStyle('origami-fold', 'Gấp giấy Origami hình khối', { bg: '#f8fafc', surface: '#e2e8f0', primary: '#e11d48', accent: '#0284c7', text: '#0f172a' }, 112, 'Plus Jakarta Sans', 'fx-tr-card-flip-3d', 'crisp', 'Giải thích quy trình gọn, sản phẩm sáng tạo, kỹ năng'),
  makeStyle('3d-exploded-view', 'Bóc tách 3D từng linh kiện', { bg: '#0b101b', surface: '#162033', primary: '#38bdf8', accent: '#f97316', text: '#f8fafc' }, 116, 'Space Grotesk', 'fx-tr-punch-zoom-in', 'medium', 'Đánh giá thiết bị, kiến trúc phần cứng, sản phẩm công nghiệp'),
  makeStyle('thermal-vision', 'Camera ảnh nhiệt độ tương phản', { bg: '#09061a', surface: '#1b0d3d', primary: '#f97316', accent: '#fde047', text: '#ffffff' }, 124, 'JetBrains Mono', 'fx-tr-flash-exposure', 'fast', 'Khoa học, thể thao, phân tích điểm nóng dữ liệu'),
  makeStyle('tarot-mystic', 'Thẻ bài cổ điển viền vàng', { bg: '#120d1a', surface: '#211730', primary: '#d4af37', accent: '#c084fc', text: '#fef3c7' }, 94, 'Playfair Display', 'fx-tr-card-flip-3d', 'slow', 'Tâm lý học, triết lý sống, kể chuyện bí ẩn'),
  makeStyle('brick-build', 'Xếp gạch lắp ghép sáng tạo', { bg: '#fefce8', surface: '#fef08a', primary: '#dc2626', accent: '#2563eb', text: '#111827' }, 126, 'Montserrat', 'fx-tr-grid-mosaic', 'fast', 'Giải thích mô-đun hệ thống, xây dựng từng bước'),
  makeStyle('lidar-scan', 'Quét tia LiDAR đám mây điểm', { bg: '#030812', surface: '#09182e', primary: '#06b6d4', accent: '#a855f7', text: '#e0f2fe' }, 120, 'JetBrains Mono', 'fx-tr-diagonal-slash', 'medium', 'Bất động sản 3D, bản đồ không gian, công nghệ tự lái'),
  makeStyle('topographic-map', 'Bản đồ địa hình đường đồng mức', { bg: '#111815', surface: '#1b2822', primary: '#34d399', accent: '#fbbf24', text: '#ecfdf5' }, 102, 'Space Grotesk', 'fx-tr-curtain-split', 'steady', 'Du lịch khám phá, địa lý, chiến lược thị trường'),
  makeStyle('sand-art', 'Tranh cát kể chuyện ấm áp', { bg: '#1c150e', surface: '#2e2216', primary: '#f59e0b', accent: '#fde68a', text: '#fef3c7' }, 90, 'Lora', 'fx-tr-ink-bleed', 'slow', 'Cảm xúc gia đình, đám cưới, câu chuyện truyền cảm hứng'),
  makeStyle('led-matrix', 'Bảng đèn LED ma trận nổi bật', { bg: '#050507', surface: '#121218', primary: '#22c55e', accent: '#ef4444', text: '#f8fafc' }, 130, 'JetBrains Mono', 'fx-tr-beat-flash-frame', 'fast', 'Chứng khoán, số đếm trực tiếp, bảng tin tốc độ'),
  makeStyle('sketchnote-ink', 'Ghi chép vẽ tay mực đen', { bg: '#fffdf7', surface: '#f5f0e1', primary: '#1e293b', accent: '#ea580c', text: '#0f172a' }, 106, 'Lexend', 'fx-tr-iris-circle', 'steady', 'Bài giảng, tóm tắt sách, sơ đồ tư duy nhanh'),
  makeStyle('clay-3d-soft', 'Đất sét 3D bo tròn thân thiện', { bg: '#eef2ff', surface: '#e0e7ff', primary: '#6366f1', accent: '#f43f5e', text: '#1e1b4b' }, 114, 'Plus Jakarta Sans', 'fx-tr-punch-zoom-out', 'medium', 'Ứng dụng tiêu dùng, giáo dục thiếu nhi, minh họa vui'),
  makeStyle('lacquer-craft', 'Sơn mài thủ công ánh vàng', { bg: '#1c0b09', surface: '#33120e', primary: '#d97706', accent: '#fde047', text: '#fffbeb' }, 96, 'Playfair Display', 'fx-tr-film-burn', 'slow', 'Văn hóa, lịch sử Việt Nam, sản phẩm cao cấp'),
  makeStyle('spotlight-stage', 'Đèn rọi sân khấu trọng tâm', { bg: '#07070a', surface: '#15151f', primary: '#facc15', accent: '#38bdf8', text: '#ffffff' }, 108, 'Be Vietnam Pro', 'fx-tr-iris-circle', 'medium', 'Diễn thuyết, bài giảng cao điểm, ra mắt tính năng'),
  makeStyle('engraving-vintage', 'Tranh khắc nét cổ điển', { bg: '#f4eedf', surface: '#e8dec6', primary: '#292524', accent: '#991b1b', text: '#1c1917' }, 94, 'Merriweather', 'fx-tr-film-burn', 'slow', 'Lịch sử, tài liệu cổ điển, kinh tế học vĩ mô'),
]);

const STYLE_MAP = new Map(EXPLAINER_STYLES.map((s) => [s.id, s]));

// 6 Built-In Zero-Token Live Param Studio Color Themes (HTML CSS + FFmpeg eq/colorbalance)
export const COLOR_THEMES = Object.freeze({
  'coral-gradient': Object.freeze({
    id: 'coral-gradient',
    name_vi: 'San hô chuyển sắc rực rỡ',
    bg: '#1b1014',
    gradient: 'linear-gradient(135deg, #2d141b 0%, #8c2d3b 52%, #ff6b57 100%)',
    primary: '#ff6b57',
    accent: '#fbbf24',
    text: '#fff7f5',
    muted: '#f3b7ad',
    ffmpeg_eq: 'eq=contrast=1.06:saturation=1.14:brightness=0.01,colorbalance=rs=0.05:gs=-0.01:bs=-0.04:rh=0.07:gh=0.02:bh=-0.04',
  }),
  'rose-gradient': Object.freeze({
    id: 'rose-gradient',
    name_vi: 'Hồng phấn ánh trầm hiện đại',
    bg: '#1c0f1b',
    gradient: 'linear-gradient(135deg, #241029 0%, #7e2256 50%, #f43f5e 100%)',
    primary: '#f43f5e',
    accent: '#f9a8d4',
    text: '#fff1f5',
    muted: '#e6b8cb',
    ffmpeg_eq: 'eq=contrast=1.05:saturation=1.12:brightness=0.01,colorbalance=rs=0.06:gs=-0.03:bs=0.03:rh=0.06:gh=-0.02:bh=0.04',
  }),
  'cobalt-pro': Object.freeze({
    id: 'cobalt-pro',
    name_vi: 'Xanh cô-ban chuyên gia',
    bg: '#081224',
    gradient: 'linear-gradient(135deg, #071327 0%, #103266 55%, #2563eb 100%)',
    primary: '#3b82f6',
    accent: '#38bdf8',
    text: '#f8fafc',
    muted: '#94a3b8',
    ffmpeg_eq: 'eq=contrast=1.08:saturation=1.08:brightness=0.0,colorbalance=rs=-0.05:gs=0.01:bs=0.08:rh=-0.03:gh=0.02:bh=0.06',
  }),
  'emerald-dark': Object.freeze({
    id: 'emerald-dark',
    name_vi: 'Ngọc lục bảo nền sâu',
    bg: '#061512',
    gradient: 'linear-gradient(135deg, #051814 0%, #0d4a3a 55%, #10b981 100%)',
    primary: '#10b981',
    accent: '#6ee7b7',
    text: '#ecfdf5',
    muted: '#99c2b5',
    ffmpeg_eq: 'eq=contrast=1.10:saturation=1.06:brightness=-0.02,colorbalance=rs=-0.04:gs=0.06:bs=0.01:rh=-0.02:gh=0.05:bh=0.01',
  }),
  'warm-editorial': Object.freeze({
    id: 'warm-editorial',
    name_vi: 'Biên tập ánh hổ phách ấm',
    bg: '#17120d',
    gradient: 'linear-gradient(135deg, #1b140d 0%, #4d3219 55%, #d97706 100%)',
    primary: '#f59e0b',
    accent: '#fde68a',
    text: '#fffbeb',
    muted: '#d6c1a3',
    ffmpeg_eq: 'eq=contrast=1.04:saturation=1.05:gamma=1.02,colorbalance=rs=0.04:gs=0.02:bs=-0.04:rh=0.06:gh=0.03:bh=-0.05',
  }),
  'neon-cyber': Object.freeze({
    id: 'neon-cyber',
    name_vi: 'Ánh quang công nghệ tương phản',
    bg: '#060816',
    gradient: 'linear-gradient(135deg, #07091c 0%, #241354 50%, #06b6d4 100%)',
    primary: '#22d3ee',
    accent: '#e879f9',
    text: '#f0f9ff',
    muted: '#a5b4fc',
    ffmpeg_eq: 'eq=contrast=1.14:saturation=1.22:brightness=-0.01,colorbalance=rs=0.03:gs=-0.04:bs=0.09:rh=0.05:gh=0.02:bh=0.08',
  }),
});

function foldSearch(str) {
  return String(str || '')
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildCategoryCounts() {
  const counts = {};
  for (const cat of FX_CATEGORIES) counts[cat] = 0;
  for (const item of FX_CATALOG) {
    counts[item.category] = (counts[item.category] || 0) + 1;
  }
  return counts;
}

function buildLiveThemeCss(themeSpec, params) {
  const textX = Number(params.text_x ?? 50);
  const textY = Number(params.text_y ?? 50);
  const fontScale = Number(params.font_scale ?? 1.0);
  const accent = params.accent || themeSpec.accent;
  return [
    ':root {',
    `  --rs-bg: ${themeSpec.bg};`,
    `  --rs-gradient: ${themeSpec.gradient};`,
    `  --rs-primary: ${themeSpec.primary};`,
    `  --rs-accent: ${accent};`,
    `  --rs-text: ${themeSpec.text};`,
    `  --rs-muted: ${themeSpec.muted};`,
    `  --rs-text-x: ${textX}%;`,
    `  --rs-text-y: ${textY}%;`,
    `  --rs-font-scale: ${fontScale};`,
    '}',
    'body { background: var(--rs-gradient); color: var(--rs-text); }',
    '[data-reels-text-layer] {',
    '  left: var(--rs-text-x);',
    '  top: var(--rs-text-y);',
    '  transform: translate(-50%, -50%) scale(var(--rs-font-scale));',
    '}',
    '[data-reels-accent], .rs-accent { color: var(--rs-accent); }',
    '.rs-badge { border-color: var(--rs-accent); color: var(--rs-accent); }',
  ].join('\n');
}

function buildCategoryPreviewWidget(item) {
  switch (item.category) {
    case 'data_charts':
      return `<div class="rs-widget rs-chart-bars" aria-label="Biểu đồ mẫu">
        <div class="rs-bar" style="--h:42%;--d:0.1s"><span>42%</span></div>
        <div class="rs-bar" style="--h:68%;--d:0.25s"><span>68%</span></div>
        <div class="rs-bar rs-bar-hot" style="--h:94%;--d:0.4s"><span>94%</span></div>
        <div class="rs-bar" style="--h:76%;--d:0.55s"><span>76%</span></div>
      </div>`;
    case 'compare_debate':
      return `<div class="rs-widget rs-compare">
        <div class="rs-card rs-left"><strong>Cách cũ</strong><span>Thủ công · Chậm nhịp</span></div>
        <div class="rs-vs">VS</div>
        <div class="rs-card rs-right"><strong>Cách mới</strong><span>Tự động · Sắc nét</span></div>
      </div>`;
    case 'tech_ui':
      return `<div class="rs-widget rs-terminal">
        <div class="rs-dots"><i></i><i></i><i></i><span>reels-studio · ${escapeHtml(item.id)}</span></div>
        <code>$ reels-studio fx show ${escapeHtml(item.id)}<br><span class="rs-accent">✓ ready · 0 token · 0 watermark</span></code>
      </div>`;
    case 'map_spatial':
      return `<div class="rs-widget rs-map">
        <div class="rs-radar"></div>
        <div class="rs-pin"></div>
        <div class="rs-coord">10.7769° N · 106.7009° E</div>
      </div>`;
    case 'transitions_rhythm':
      return `<div class="rs-widget rs-trans-stage">
        <div class="rs-wipe-band"></div>
        <span>${escapeHtml(item.name_vi)} · ${item.duration_sec}s</span>
      </div>`;
    case 'cta_social':
      return `<div class="rs-widget rs-cta-box">
        <span class="rs-cta-btn">${escapeHtml(item.name_vi)} →</span>
      </div>`;
    default:
      return `<div class="rs-widget rs-type-demo">
        <span class="rs-marker">${escapeHtml(item.name_en)}</span>
      </div>`;
  }
}

function buildFxPreviewHtml(item, themeSpec, titleText) {
  const safeTitle = escapeHtml(titleText || item.name_vi);
  const safeSub = escapeHtml(`${item.description_vi} (${item.id} · ${item.duration_sec}s)`);
  const liveCss = buildLiveThemeCss(themeSpec, {
    text_x: 50,
    text_y: 44,
    font_scale: 1,
    accent: themeSpec.accent,
  });

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="reels-live-theme" content="${escapeHtml(themeSpec.id)}">
  <meta name="reels-fx-id" content="${escapeHtml(item.id)}">
  <title>${safeTitle} — Reels Studio FX Preview</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; font-family: 'Be Vietnam Pro', 'Inter', system-ui, sans-serif; }
    .rs-stage { position: relative; width: 100vw; height: 100vh; overflow: hidden; }
    .rs-grid-bg {
      position: absolute; inset: 0; opacity: 0.14;
      background-image: linear-gradient(rgba(255,255,255,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.22) 1px, transparent 1px);
      background-size: 48px 48px;
    }
    .rs-text-layer {
      position: absolute; width: min(86vw, 880px); text-align: center;
      display: flex; flex-direction: column; align-items: center; gap: 18px;
      animation: rsReveal ${Math.max(0.6, item.duration_sec)}s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .rs-badge {
      display: inline-flex; align-items: center; gap: 8px; padding: 6px 14px;
      border-radius: 999px; border: 1px solid var(--rs-accent);
      background: rgba(0,0,0,0.28); font-size: 13px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase;
    }
    h1[data-reels-title] {
      font-size: clamp(32px, 5.4vw, 68px); line-height: 1.12; font-weight: 800;
      text-shadow: 0 12px 32px rgba(0,0,0,0.35);
    }
    p[data-reels-subtitle] {
      font-size: clamp(16px, 2vw, 22px); color: var(--rs-muted); max-width: 680px; line-height: 1.5;
    }
    .rs-widget { margin-top: 12px; width: min(92%, 620px); }
    .rs-type-demo .rs-marker {
      display: inline-block; padding: 10px 22px; border-radius: 12px; font-weight: 700; font-size: 20px;
      background: linear-gradient(90deg, var(--rs-primary), var(--rs-accent)); color: #0b0f17;
      animation: rsPulse 2.2s ease-in-out infinite;
    }
    .rs-chart-bars {
      display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; align-items: end;
      height: 170px; padding: 18px; border-radius: 18px; background: rgba(0,0,0,0.28); border: 1px solid rgba(255,255,255,0.14);
    }
    .rs-bar {
      height: var(--h); border-radius: 10px 10px 4px 4px; background: rgba(255,255,255,0.28);
      display: flex; align-items: flex-start; justify-content: center; padding-top: 8px; font-weight: 700; font-size: 14px;
      transform-origin: bottom; animation: rsGrow 1s var(--d) cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .rs-bar-hot { background: linear-gradient(180deg, var(--rs-accent), var(--rs-primary)); color: #0b0f17; }
    .rs-compare { display: grid; grid-template-columns: 1fr auto 1fr; gap: 14px; align-items: center; }
    .rs-card {
      padding: 18px; border-radius: 16px; background: rgba(0,0,0,0.32); border: 1px solid rgba(255,255,255,0.15);
      display: flex; flex-direction: column; gap: 6px;
    }
    .rs-card.rs-right { border-color: var(--rs-accent); }
    .rs-vs {
      width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center;
      background: var(--rs-primary); color: #0b0f17; font-weight: 900; animation: rsPulse 1.8s infinite;
    }
    .rs-terminal {
      text-align: left; padding: 16px 20px; border-radius: 14px; background: rgba(6,10,18,0.82);
      border: 1px solid rgba(255,255,255,0.16); font-family: ui-monospace, 'SFMono-Regular', monospace; font-size: 14px; line-height: 1.7;
    }
    .rs-dots { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; font-size: 12px; color: var(--rs-muted); }
    .rs-dots i { width: 10px; height: 10px; border-radius: 50%; background: var(--rs-primary); opacity: 0.75; }
    .rs-map {
      position: relative; height: 150px; border-radius: 16px; background: rgba(0,0,0,0.34);
      border: 1px solid rgba(255,255,255,0.16); display: grid; place-items: center; overflow: hidden;
    }
    .rs-radar {
      position: absolute; width: 110px; height: 110px; border-radius: 50%; border: 2px solid var(--rs-accent);
      animation: rsRadar 2s ease-out infinite;
    }
    .rs-pin { width: 18px; height: 18px; border-radius: 50%; background: var(--rs-primary); box-shadow: 0 0 0 6px rgba(255,255,255,0.2); }
    .rs-coord { position: absolute; bottom: 12px; font-size: 12px; letter-spacing: 0.08em; color: var(--rs-muted); }
    .rs-trans-stage {
      position: relative; height: 96px; border-radius: 16px; background: rgba(0,0,0,0.34);
      border: 1px solid rgba(255,255,255,0.16); display: grid; place-items: center; overflow: hidden; font-weight: 700;
    }
    .rs-wipe-band {
      position: absolute; inset: 0; background: linear-gradient(90deg, transparent, var(--rs-accent), transparent);
      opacity: 0.45; animation: rsSweep 1.6s ease-in-out infinite;
    }
    .rs-cta-btn {
      display: inline-block; padding: 14px 28px; border-radius: 999px; font-weight: 800; font-size: 18px;
      background: linear-gradient(90deg, var(--rs-primary), var(--rs-accent)); color: #0b0f17;
      box-shadow: 0 10px 28px rgba(0,0,0,0.35); animation: rsPulse 1.8s ease-in-out infinite;
    }
    .rs-footer {
      position: absolute; bottom: 22px; left: 50%; transform: translateX(-50%);
      font-size: 12px; color: var(--rs-muted); opacity: 0.8; letter-spacing: 0.04em;
    }
    @keyframes rsReveal { from { opacity: 0; filter: blur(8px); } to { opacity: 1; filter: blur(0); } }
    @keyframes rsGrow { from { transform: scaleY(0); } to { transform: scaleY(1); } }
    @keyframes rsPulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.045); } }
    @keyframes rsRadar { from { transform: scale(0.35); opacity: 0.95; } to { transform: scale(1.85); opacity: 0; } }
    @keyframes rsSweep { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
  </style>
  <style id="reels-live-theme">
${liveCss}
  </style>
</head>
<body>
  <main class="rs-stage ${escapeHtml(item.css_class)}" data-reels-stage="${escapeHtml(item.id)}">
    <div class="rs-grid-bg"></div>
    <section class="rs-text-layer" data-reels-text-layer>
      <div class="rs-badge">${escapeHtml(item.category)} · ${escapeHtml(item.id)}</div>
      <h1 data-reels-title>${safeTitle}</h1>
      <p data-reels-subtitle>${safeSub}</p>
      ${buildCategoryPreviewWidget(item)}
    </section>
    <footer class="rs-footer">Reels Studio v${VERSION} · MIT · Zero Watermark · Theme: ${escapeHtml(themeSpec.id)}</footer>
  </main>
</body>
</html>
`;
}

function applyLiveParamsToHtml(htmlText, themeSpec, params) {
  let out = String(htmlText || '');
  const styleBlock = `<style id="reels-live-theme">\n${buildLiveThemeCss(themeSpec, params)}\n</style>`;

  if (/<style\b[^>]*\bid=["']reels-live-theme["'][^>]*>[\s\S]*?<\/style>/i.test(out)) {
    out = out.replace(/<style\b[^>]*\bid=["']reels-live-theme["'][^>]*>[\s\S]*?<\/style>/i, () => styleBlock);
  } else if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, () => `  ${styleBlock}\n</head>`);
  } else {
    out = `${styleBlock}\n${out}`;
  }

  const themeMeta = `<meta name="reels-live-theme" content="${escapeHtml(themeSpec.id)}">`;
  if (/<meta\b[^>]*\bname=["']reels-live-theme["'][^>]*>/i.test(out)) {
    out = out.replace(/<meta\b[^>]*\bname=["']reels-live-theme["'][^>]*>/i, () => themeMeta);
  } else if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, () => `  ${themeMeta}\n</head>`);
  }

  if (params.title !== undefined && params.title !== null && String(params.title).length > 0) {
    const safeTitle = escapeHtml(params.title);
    out = out.replace(
      /(<([a-z0-9-]+)\b[^>]*\bdata-reels-title\b[^>]*>)([\s\S]*?)(<\/\2>)/gi,
      (_m, open, _tag, _inner, close) => `${open}${safeTitle}${close}`,
    );
    const titleMeta = `<meta name="reels-live-title" content="${safeTitle}">`;
    if (/<meta\b[^>]*\bname=["']reels-live-title["'][^>]*>/i.test(out)) {
      out = out.replace(/<meta\b[^>]*\bname=["']reels-live-title["'][^>]*>/i, () => titleMeta);
    } else if (/<\/head>/i.test(out)) {
      out = out.replace(/<\/head>/i, () => `  ${titleMeta}\n</head>`);
    }
  }

  if (params.subtitle !== undefined && params.subtitle !== null && String(params.subtitle).length > 0) {
    const safeSub = escapeHtml(params.subtitle);
    out = out.replace(
      /(<([a-z0-9-]+)\b[^>]*\bdata-reels-subtitle\b[^>]*>)([\s\S]*?)(<\/\2>)/gi,
      (_m, open, _tag, _inner, close) => `${open}${safeSub}${close}`,
    );
    const subMeta = `<meta name="reels-live-subtitle" content="${safeSub}">`;
    if (/<meta\b[^>]*\bname=["']reels-live-subtitle["'][^>]*>/i.test(out)) {
      out = out.replace(/<meta\b[^>]*\bname=["']reels-live-subtitle["'][^>]*>/i, () => subMeta);
    } else if (/<\/head>/i.test(out)) {
      out = out.replace(/<\/head>/i, () => `  ${subMeta}\n</head>`);
    }
  }

  return out;
}

export async function applyThemeSwap({
  projectDir,
  theme,
  title,
  subtitle,
  textX,
  textY,
  fontScale,
  accent,
  applyHtml,
  applyVideo,
  outVideo,
} = {}) {
  if (!projectDir || !String(projectDir).trim()) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--project <dir> is required');
  }

  const absProject = ensureDirSafe(String(projectDir));
  const liveParamsPath = ensureContainedNonSymlink('live-params.json', absProject);

  let prev = {};
  if (fs.existsSync(liveParamsPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(liveParamsPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        prev = parsed.params && typeof parsed.params === 'object' ? parsed.params : parsed;
      }
    } catch {
      prev = {};
    }
  }

  const themeId = String(theme || prev.theme || 'coral-gradient').trim().toLowerCase();
  const baseTheme = COLOR_THEMES[themeId];
  if (!baseTheme) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown --theme "${themeId}" (valid: ${Object.keys(COLOR_THEMES).join(', ')})`,
    );
  }

  const resolvedTextX = textX !== undefined && textX !== null && String(textX).trim() !== ''
    ? Number(textX)
    : (prev.text_x ?? 50);
  if (!Number.isFinite(resolvedTextX) || resolvedTextX < 0 || resolvedTextX > 100) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--text-x must be within [0, 100] (got "${textX}")`);
  }

  const resolvedTextY = textY !== undefined && textY !== null && String(textY).trim() !== ''
    ? Number(textY)
    : (prev.text_y ?? 50);
  if (!Number.isFinite(resolvedTextY) || resolvedTextY < 0 || resolvedTextY > 100) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--text-y must be within [0, 100] (got "${textY}")`);
  }

  const resolvedFontScale = fontScale !== undefined && fontScale !== null && String(fontScale).trim() !== ''
    ? Number(fontScale)
    : (prev.font_scale ?? 1.0);
  if (!Number.isFinite(resolvedFontScale) || resolvedFontScale < 0.5 || resolvedFontScale > 2.5) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--font-scale must be within [0.5, 2.5] (got "${fontScale}")`);
  }

  let resolvedAccent = baseTheme.accent;
  if (accent !== undefined && accent !== null && String(accent).trim() !== '') {
    const cleanAccent = String(accent).trim();
    if (!HEX_COLOR_RE.test(cleanAccent)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--accent must be a valid hex color like #ff6b57 (got "${accent}")`);
    }
    resolvedAccent = cleanAccent;
  } else if (!theme && prev.accent && HEX_COLOR_RE.test(String(prev.accent))) {
    resolvedAccent = String(prev.accent);
  }

  const resolvedTitle = title !== undefined && title !== null ? String(title) : (prev.title ?? '');
  const resolvedSubtitle = subtitle !== undefined && subtitle !== null ? String(subtitle) : (prev.subtitle ?? '');

  const effectiveTheme = {
    ...baseTheme,
    accent: resolvedAccent,
  };

  const params = {
    theme: baseTheme.id,
    title: resolvedTitle,
    subtitle: resolvedSubtitle,
    text_x: Number(resolvedTextX.toFixed(2)),
    text_y: Number(resolvedTextY.toFixed(2)),
    font_scale: Number(resolvedFontScale.toFixed(3)),
    accent: resolvedAccent,
  };

  const livePayload = {
    reels_studio_version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    tokens_used: 0,
    llm_calls: 0,
    updated_at: new Date().toISOString(),
    theme: effectiveTheme,
    params,
  };

  safeWriteText(liveParamsPath, `${JSON.stringify(livePayload, null, 2)}\n`, { rootDir: absProject });

  // Zero-token HTML live patch (--apply-html or auto <project>/scene.html)
  let htmlUpdated = null;
  let targetHtml = null;
  let htmlRoot = null;
  if (applyHtml && String(applyHtml).trim()) {
    targetHtml = path.resolve(String(applyHtml));
    if (!fs.existsSync(targetHtml) || !fs.statSync(targetHtml).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `HTML file not found: ${applyHtml}`);
    }
  } else {
    const defaultScene = ensureContainedNonSymlink('scene.html', absProject);
    if (fs.existsSync(defaultScene) && fs.statSync(defaultScene).isFile()) {
      targetHtml = defaultScene;
      htmlRoot = absProject;
    }
  }

  if (targetHtml) {
    const originalHtml = fs.readFileSync(targetHtml, 'utf8');
    const updatedHtml = applyLiveParamsToHtml(originalHtml, effectiveTheme, params);
    safeWriteText(targetHtml, updatedHtml, htmlRoot ? { rootDir: htmlRoot } : {});
    htmlUpdated = targetHtml;
  }

  // Zero-token FFmpeg color grade + optional title banner (via subtitle-burner, NEVER raw drawtext/ass)
  let videoOut = null;
  if (applyVideo && String(applyVideo).trim()) {
    if (!outVideo || !String(outVideo).trim()) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required when using --apply-video');
    }
    const absInVideo = path.resolve(String(applyVideo));
    if (!fs.existsSync(absInVideo) || !fs.statSync(absInVideo).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${applyVideo}`);
    }
    const absOutVideo = guardNotOverwriteSource(String(outVideo), [absInVideo]);
    const info = await probeMedia(absInVideo);
    if (!info.videoStream) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video stream: ${applyVideo}`);
    }

    const width = Math.max(2, Math.floor((info.width || 1080) / 2) * 2);
    const height = Math.max(2, Math.floor((info.height || 1920) / 2) * 2);
    const duration = Number(Math.max(0.2, info.videoDuration || info.duration || 3).toFixed(3));
    const hasAudio = Boolean(info.audioStream);

    await withSafeTempDir('reels-studio-theme-swap', async (tmpDir) => {
      const ext = path.extname(absOutVideo).toLowerCase() || '.mp4';
      const tmpOut = path.join(tmpDir, `themed${ext}`);
      const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absInVideo];
      const vFilters = [`[0:v]${baseTheme.ffmpeg_eq},format=yuv420p[v_graded]`];
      let outTag = 'v_graded';

      if (resolvedTitle.trim()) {
        const assText = buildAssContent([], {
          width,
          height,
          style: 'clean',
          position: 'bottom_safe',
          title: resolvedTitle.trim(),
          titleDuration: duration,
        });
        const assPath = path.join(tmpDir, 'theme-title.ass');
        fs.writeFileSync(assPath, assText, 'utf8');
        const burned = appendSubtitleBurnFilter({
          assPath,
          escapeFilterPath: escapeFfmpegFilterPath,
          ffArgs,
          vFilters,
          curV: outTag,
          outTag: 'v_themed',
          width,
          height,
          duration,
          tmpDir,
        });
        outTag = burned.outTag;
      }

      ffArgs.push('-filter_complex', vFilters.join(';'), '-map', `[${outTag}]`);
      if (hasAudio) {
        ffArgs.push('-map', '0:a:0', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k');
      } else {
        ffArgs.push('-an');
      }
      ffArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p');
      if (ext === '.mp4' || ext === '.mov') {
        ffArgs.push('-movflags', '+faststart');
      }
      ffArgs.push(tmpOut);

      await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000, errorCode: ERROR_CODES.RENDER_FAILED });
      if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
        throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'theme-swap failed to render output video');
      }

      publishStagedFile(tmpOut, absOutVideo, { sources: [absInVideo] });
      videoOut = absOutVideo;
    });
  }

  return {
    ok: true,
    command: 'theme-swap',
    tokens_used: 0,
    llm_calls: 0,
    theme: baseTheme.id,
    theme_spec: effectiveTheme,
    params,
    live_params_path: liveParamsPath,
    html_updated: htmlUpdated,
    video_out: videoOut,
    zero_watermark: ZERO_WATERMARK,
  };
}

export default {
  name: 'fx-studio',
  version: '3.0.0',
  provides: ['fx-studio'],
  needs: ['env', 'video'],

  register(api) {
    api.registerService('fx-studio', {
      FX_CATALOG,
      FX_CATEGORIES,
      EXPLAINER_STYLES,
      COLOR_THEMES,
      applyThemeSwap,
    });

    api.registerCommand({
      name: 'fx',
      summary: 'Browse, inspect and preview 132 built-in talking-head and motion FX cards',
      usage: 'reels-studio fx <ls [--category <cat>] [--search <q>] | show <fx-id> | preview <fx-id> --out <file.html> [--theme <theme>] [--title "..."]>',
      async run({ args, flags }) {
        const action = String(args[0] || 'ls').toLowerCase();

        if (action === 'ls') {
          let items = [...FX_CATALOG];
          if (flags.category) {
            const cat = String(flags.category).trim().toLowerCase();
            if (!FX_CATEGORIES.includes(cat)) {
              throw new ReelsStudioError(
                ERROR_CODES.INPUT_INVALID,
                `Unknown --category "${cat}" (valid: ${FX_CATEGORIES.join(', ')})`,
              );
            }
            items = items.filter((it) => it.category === cat);
          }
          if (flags.search) {
            const q = foldSearch(flags.search);
            items = items.filter((it) =>
              foldSearch(`${it.id} ${it.category} ${it.name_vi} ${it.name_en} ${it.description_vi}`).includes(q),
            );
          }
          return {
            action: 'ls',
            total: FX_CATALOG.length,
            count: items.length,
            categories: buildCategoryCounts(),
            items,
          };
        }

        if (action === 'show') {
          const fxId = String(args[1] || flags.id || '').trim();
          const item = FX_MAP.get(fxId);
          if (!item) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown FX card "${fxId}"`,
              { hint: 'Run "reels-studio fx ls" to view all 132 FX IDs.' },
            );
          }
          return { action: 'show', item };
        }

        if (action === 'preview') {
          const fxId = String(args[1] || flags.id || '').trim();
          const item = FX_MAP.get(fxId);
          if (!item) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown FX card "${fxId}"`,
              { hint: 'Run "reels-studio fx ls" to view all 132 FX IDs.' },
            );
          }
          const outArg = flags.out ? String(flags.out) : '';
          if (!outArg) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.html> is required for fx preview');
          }
          const themeId = String(flags.theme || 'coral-gradient').trim().toLowerCase();
          const themeSpec = COLOR_THEMES[themeId];
          if (!themeSpec) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown --theme "${themeId}" (valid: ${Object.keys(COLOR_THEMES).join(', ')})`,
            );
          }
          const absOut = guardNotOverwriteSource(outArg, []);
          const html = buildFxPreviewHtml(item, themeSpec, flags.title ? String(flags.title) : item.name_vi);
          safeWriteText(absOut, html);
          return {
            ok: true,
            action: 'preview',
            fx: item.id,
            category: item.category,
            theme: themeSpec.id,
            out: absOut,
            zero_watermark: ZERO_WATERMARK,
          };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown fx subcommand "${action}" (use ls, show, or preview)`,
        );
      },
    });

    api.registerCommand({
      name: 'styles',
      summary: 'Browse and inspect 35 clean-room Explainer visual styles with palettes, BPM and pacing',
      usage: 'reels-studio styles <ls [--search <q>] | show <style-id>>',
      async run({ args, flags }) {
        const action = String(args[0] || 'ls').toLowerCase();

        if (action === 'ls') {
          let items = [...EXPLAINER_STYLES];
          if (flags.search) {
            const q = foldSearch(flags.search);
            items = items.filter((s) =>
              foldSearch(`${s.id} ${s.name_vi} ${s.font_vi} ${s.pacing} ${s.transition} ${s.best_for}`).includes(q),
            );
          }
          return {
            action: 'ls',
            total: EXPLAINER_STYLES.length,
            count: items.length,
            items,
          };
        }

        if (action === 'show') {
          const styleId = String(args[1] || flags.id || '').trim();
          const style = STYLE_MAP.get(styleId);
          if (!style) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown Explainer style "${styleId}"`,
              { hint: 'Run "reels-studio styles ls" to view all 35 style IDs.' },
            );
          }
          return { action: 'show', style };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown styles subcommand "${action}" (use ls or show)`,
        );
      },
    });

    api.registerCommand({
      name: 'theme-swap',
      summary: 'Zero-Token Live Param Studio: swap color theme, title, coordinates & font scale directly on HTML/video with 0 LLM tokens',
      usage: 'reels-studio theme-swap --project <dir> [--theme coral-gradient|rose-gradient|cobalt-pro|emerald-dark|warm-editorial|neon-cyber] [--title "..."] [--subtitle "..."] [--text-x <0..100>] [--text-y <0..100>] [--font-scale <0.5..2.5>] [--accent <#hex>] [--apply-html <scene.html>] [--apply-video <in.mp4> --out <out.mp4>]',
      async run({ flags }) {
        return applyThemeSwap({
          projectDir: flags.project ? String(flags.project) : '',
          theme: flags.theme ? String(flags.theme) : undefined,
          title: flags.title !== undefined ? String(flags.title) : undefined,
          subtitle: flags.subtitle !== undefined ? String(flags.subtitle) : undefined,
          textX: flags['text-x'],
          textY: flags['text-y'],
          fontScale: flags['font-scale'],
          accent: flags.accent ? String(flags.accent) : undefined,
          applyHtml: flags['apply-html'] ? String(flags['apply-html']) : undefined,
          applyVideo: flags['apply-video'] ? String(flags['apply-video']) : undefined,
          outVideo: flags.out ? String(flags.out) : undefined,
        });
      },
    });

    api.registerMcpTool({
      name: 'reels_fx_catalog',
      description: 'List, inspect, or generate standalone HTML previews for the 132 built-in talking-head and motion FX cards',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'ls | show | preview (default ls)' },
          category: { type: 'string', description: 'Filter by category: typography, data_charts, compare_debate, tech_ui, map_spatial, transitions_rhythm, cta_social' },
          search: { type: 'string', description: 'Search keyword (Vietnamese or English)' },
          fx_id: { type: 'string', description: 'FX card ID for show/preview (e.g., fx-type-kinetic-slam)' },
          out: { type: 'string', description: 'Output HTML file path for preview' },
          theme: { type: 'string', description: 'Theme ID for preview (default coral-gradient)' },
          title: { type: 'string', description: 'Custom headline for preview' },
        },
      },
      handler: (args = {}) => {
        const action = String(args.action || 'ls').toLowerCase();
        const pos = [action];
        if (args.fx_id) pos.push(String(args.fx_id));
        const flags = {};
        if (args.category) flags.category = String(args.category);
        if (args.search) flags.search = String(args.search);
        if (args.out) flags.out = String(args.out);
        if (args.theme) flags.theme = String(args.theme);
        if (args.title) flags.title = String(args.title);
        return api.kernel.runCommand('fx', pos, flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_styles_list',
      description: 'List or inspect the 35 built-in clean-room Explainer visual styles with palettes, BPM and pacing',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'ls | show (default ls)' },
          search: { type: 'string', description: 'Optional search keyword' },
          style_id: { type: 'string', description: 'Style ID when action=show' },
        },
      },
      handler: (args = {}) => {
        const action = String(args.action || 'ls').toLowerCase();
        const pos = [action];
        if (args.style_id) pos.push(String(args.style_id));
        const flags = {};
        if (args.search) flags.search = String(args.search);
        return api.kernel.runCommand('styles', pos, flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_theme_swap',
      description: 'Zero-Token Live Param Studio: update color theme, title, subtitle, coordinates and font scale in live-params.json and apply to HTML or video using 0 LLM tokens',
      inputSchema: {
        type: 'object',
        required: ['project'],
        properties: {
          project: { type: 'string', description: 'Project directory where live-params.json is stored' },
          theme: { type: 'string', description: 'coral-gradient | rose-gradient | cobalt-pro | emerald-dark | warm-editorial | neon-cyber' },
          title: { type: 'string', description: 'Live title override' },
          subtitle: { type: 'string', description: 'Live subtitle override' },
          text_x: { type: 'number', description: 'Horizontal anchor percentage [0..100]' },
          text_y: { type: 'number', description: 'Vertical anchor percentage [0..100]' },
          font_scale: { type: 'number', description: 'Font scale multiplier [0.5..2.5]' },
          accent: { type: 'string', description: 'Custom hex accent color (e.g., #ff6b57)' },
          apply_html: { type: 'string', description: 'Optional HTML file path to update in place' },
          apply_video: { type: 'string', description: 'Optional source MP4 to color-grade with theme' },
          out: { type: 'string', description: 'Output MP4 path when apply_video is provided' },
        },
      },
      handler: (args = {}) => {
        const flags = { project: args.project };
        if (args.theme) flags.theme = String(args.theme);
        if (args.title !== undefined) flags.title = String(args.title);
        if (args.subtitle !== undefined) flags.subtitle = String(args.subtitle);
        if (args.text_x !== undefined) flags['text-x'] = String(args.text_x);
        if (args.text_y !== undefined) flags['text-y'] = String(args.text_y);
        if (args.font_scale !== undefined) flags['font-scale'] = String(args.font_scale);
        if (args.accent) flags.accent = String(args.accent);
        if (args.apply_html) flags['apply-html'] = String(args.apply_html);
        if (args.apply_video) flags['apply-video'] = String(args.apply_video);
        if (args.out) flags.out = String(args.out);
        return api.kernel.runCommand('theme-swap', [], flags);
      },
    });
  },
};
