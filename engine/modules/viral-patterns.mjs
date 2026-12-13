// Reels Studio v4.2 — Viral Pattern Bank (MIT, deterministic 0-token content templates)
// Configurable concept & hook patterns for short-form video, carousel, and multi-channel copy workflows.

export const PATTERN_SOURCE = Object.freeze({
  scanned_at: '2026-12-10',
  tool: 'Short-form creator pattern taxonomy (Reels / TikTok / Shorts)',
  caveat: 'Các khuôn mẫu là giả thuyết khởi điểm để thử nghiệm A/B, không phải quy tắc cố định.',
});

// Khuôn nội dung. {topic} = chủ đề, {pain} = nỗi đau cụ thể, {tool} = tên công cụ/trợ lý.
export const CONCEPTS = Object.freeze([
  {
    id: 'ho-so-chu-dn',
    name: 'Tính từng đồng: số liệu thật của chủ doanh nghiệp nhỏ',
    layout: 'talking-head-captions',
    beats: ['Câu nói ngược số đông', 'Con số thật (giờ/tiền)', 'Cách công cụ làm thay', 'Chốt 1 hành động nhỏ'],
    duration_sec: 30,
    value: 'education',
    evidence: [{ pattern: 'contrarian-metrics-talking-head', benchmark: 'high-retention' }],
    effort: 'thấp: 1 người nói + phụ đề',
  },
  {
    id: 'hau-truong-quyet-dinh',
    name: 'Hậu trường + quyết định khó của người làm nghề',
    layout: 'broll-voiceover',
    beats: ['Cảnh hậu trường nhanh', 'Kỳ vọng ban đầu', 'Thực tế khó', 'Quyết định + bài học'],
    duration_sec: 35,
    value: 'relatability',
    evidence: [{ pattern: 'behind-the-scenes-decision', benchmark: 'high-share' }],
    effort: 'vừa: cần cảnh thật của quy trình làm việc (có xin phép)',
  },
  {
    id: 'cot-moc-1-nam',
    name: 'Cột mốc: trước và sau khi cải thiện quy trình',
    layout: 'montage-before-after',
    beats: ['Mở cửa/mở máy', 'Giai đoạn vật lộn', 'Điểm ngoặt', 'Hiện tại + con số'],
    duration_sec: 40,
    value: 'aspiration',
    evidence: [{ pattern: 'before-after-milestone', benchmark: 'high-save' }],
    effort: 'vừa: cần số liệu trước/sau thật',
  },
  {
    id: 'man-hinh-chia-doi',
    name: 'Chia đôi: người nói + màn hình kết quả thực tế',
    layout: 'split-screen',
    beats: ['Câu hỏi gây tò mò', 'Thao tác → kết quả (x3)', 'Kêu gọi bình luận nhận mẫu'],
    duration_sec: 30,
    value: 'education',
    evidence: [{ pattern: 'split-screen-demo-x3', benchmark: 'high-comment' }],
    effort: 'thấp: quay màn hình + giọng',
  },
  {
    id: 'khoanh-khac-thoi-diem',
    name: 'Một khoảnh khắc trong ngày (mốc giờ cụ thể)',
    layout: 'talking-head-greenscreen',
    beats: ['Mốc giờ + nỗi đau', 'Quy trình chạy thay', 'Kết quả đo được', 'Bước đầu tiên'],
    duration_sec: 45,
    value: 'education',
    evidence: [{ pattern: 'timestamp-hook-story', benchmark: 'high-hold3s' }],
    effort: 'vừa',
  },
  {
    id: 'hoat-hinh-nhan-vat',
    name: 'Nhân vật hoạt hình + chữ nhảy theo nhịp',
    layout: 'character-animation',
    beats: ['Câu mở chữ nhảy', 'Nhân vật chỉ từng ý', 'Ví dụ 1', 'Chốt'],
    duration_sec: 35,
    value: 'education',
    evidence: [{ pattern: 'mascot-kinetic-typography', benchmark: 'high-completion' }],
    effort: 'thấp nếu dùng mô-đun mascot-host có sẵn trong Reels Studio',
  },
  {
    id: 'skit-danh-lac-huong',
    name: 'Tiểu phẩm đánh lạc hướng rồi lộ giải pháp (bait-and-switch)',
    layout: 'skit',
    beats: ['Cảnh đời thường lạ mắt', 'Bẻ lái', 'Lộ giải pháp', 'Kêu gọi nhẹ'],
    duration_sec: 40,
    value: 'entertainment',
    evidence: [{ pattern: 'skit-pattern-interrupt', benchmark: 'high-reach' }],
    effort: 'vừa: cần kịch bản + diễn',
  },
  {
    id: 'hoai-nghi-hai-huoc',
    name: 'Người hoài nghi hài hước: tôi thử kiểm chứng xem có đúng không',
    layout: 'talking-head-captions',
    beats: ['Câu hoài nghi', 'Thử thật', 'Kết quả bất ngờ', 'Kết luận trung thực'],
    duration_sec: 30,
    value: 'entertainment',
    evidence: [{ pattern: 'skeptic-live-test', benchmark: 'high-watch-time' }],
    effort: 'thấp: cần giọng tự nhiên, trung thực',
  },
  {
    id: 'ke-chuyen-roi-long-san-pham',
    name: 'Kể chuyện dài, sản phẩm là nhân vật phụ',
    layout: 'broll-voiceover',
    beats: ['Câu chuyện mở', 'Nút thắt', 'Sản phẩm giải nút thắt', 'Kết'],
    duration_sec: 60,
    value: 'entertainment',
    evidence: [{ pattern: 'narrative-soft-integration', benchmark: 'high-completion' }],
    effort: 'vừa: cần kịch bản mạch lạc',
  },
  {
    id: 'tin-nong-chinh-sach',
    name: 'Tin mới cập nhật ảnh hưởng người xem mục tiêu',
    layout: 'talking-head-captions',
    beats: ['TIN + ai bị ảnh hưởng', 'Điểm chính (1-2 ý)', 'Việc cần làm ngay', 'Nguồn chính thức'],
    duration_sec: 30,
    value: 'education',
    evidence: [{ pattern: 'timely-update-brief', benchmark: 'high-share' }],
    effort: 'thấp, bắt buộc dẫn nguồn chính thức, không phỏng đoán',
  },
]);

// Khuôn hook (<= 12 từ sau khi điền). Placeholder: {topic} {pain} {n} {tool} {old}
export const HOOK_PATTERNS = Object.freeze([
  { id: 'old-is-dead', text: '{old} giờ xưa rồi', evidence: 'contrary-opener', type: 'contrary' },
  { id: 'time-stamp', text: '7 GIỜ SÁNG THỨ HAI, chủ shop vẫn {pain}', evidence: 'timestamp-scene', type: 'scene' },
  { id: 'cost-math', text: 'Cần bán bao nhiêu đơn để bù công {pain}?', evidence: 'cost-math-question', type: 'number' },
  { id: 'regret', text: 'Hối hận vì không làm {topic} sớm hơn', evidence: 'regret-emotion', type: 'emotion' },
  { id: 'rhetorical', text: '{tool} còn làm được điều này luôn hở???', evidence: 'curiosity-gap', type: 'curiosity' },
  { id: 'proverb', text: 'Làm ăn lâu bền là phải tính cả công {pain}', evidence: 'practical-wisdom', type: 'authority' },
  { id: 'news', text: 'TIN CHO CHỦ SHOP: {topic}', evidence: 'timely-news-alert', type: 'news' },
  { id: 'gap', text: 'Ai cũng nói {topic}, mà chẳng ai chỉ cách làm', evidence: 'execution-gap', type: 'contrary' },
  { id: 'pov', text: 'POV: chủ shop mà vẫn {pain}', evidence: 'pov-relatable', type: 'scene' },
  { id: 'hours-lost', text: 'Chủ shop mất {n} giờ mỗi ngày để {pain}', evidence: 'time-cost-stat', type: 'number' },
  { id: 'skeptic', text: 'Tôi không tin {topic} làm được. Thử xem', evidence: 'skeptic-test', type: 'skeptic' },
]);

// Quy tắc kiểm duyệt văn bản mặc định (lint). level: block = chặn, warn = cảnh báo cho người duyệt.
export const BRAND_RULES = Object.freeze({
  slop: [
    /bạn có biết rằng/i,
    /hãy cùng tìm hiểu/i,
    /trong thời đại (4\.0|số)/i,
    /cuộc cách mạng/i,
    /không thể bỏ lỡ/i,
    /bí quyết triệu đô/i,
  ],
  income_claims: [/kiếm\s*\d+[\d.,]*\s*(k|tr|triệu|tỷ|\$|usd)/i, /cam kết\s*(doanh thu|kiếm|lãi)/i, /100\s*%\s*(thành công|hiệu quả|có đơn)/i, /thu nhập thụ động/i],
  forbidden_product: [/\bpdf\b/i, /\bebook\b/i, /\bsaas\b/i, /(bán|mua|tặng|giá)\s+(cuốn\s+|quyển\s+)?sách(?![\p{L}\p{N}])/iu],
  course_words: [/khoá học|khóa học|lớp học|workshop/i],
  price_figure: [/(?<![\p{L}\p{N}])\d+[\d.,]*\s*(k|đ|vnđ|vnd|tr|triệu|nghìn|ngàn)(?![\p{L}\p{N}])/iu],
  global_leak: [/\.vn\b/i],
  wrong_handle: [],
  // Từ ngữ tiếp thị/kỹ thuật dễ gây xa cách với khán giả đại chúng (miễn trừ trên kênh kỹ thuật như github)
  icp_banned: [/một mình/i, /\bphễu\b/i, /\bfunnel\b/i, /\binbox\b/i, /\bn8n\b/i, /tự động hoá|tự động hóa/i, /khoá học|khóa học/i, /học viên/i],
  dev_jargon: [/\bcli\b/i, /\bjson\b/i, /\bapi\b/i, /\bsdk\b/i, /\brepo\b/i, /\bgithub\b/i, /\bterminal\b/i, /\bdocker\b/i, /\bwebhook\b/i, /\bmcp\b/i, /\bdeploy\b/i, /\bpull request\b/i],
});

export const REQUIRED_HANDLE = 'ReelsStudio';

// Ma trận 3 mẫu xoay vòng theo độ dài.
export const TIERS = Object.freeze([
  { id: 'b-roll-hook-10s', label: '10s B-roll + hook', min_sec: 8, max_sec: 12, voice: 'không hoặc nhạc', captions: 'chữ hook lớn', notes: 'Pool B-roll không trùng giữa các video' },
  { id: 'giong-en-phu-de-vang', label: '22-32s giọng EN + phụ đề vàng', min_sec: 22, max_sec: 32, voice: 'EN', captions: 'vàng, ≤24 ký tự/dòng', notes: 'Phụ đề tiếng Việt cần kiểm tra đủ dấu' },
  { id: 'ke-chuyen-60-120s', label: '60-120s kể chuyện', min_sec: 60, max_sec: 120, voice: 'VI', captions: 'karaoke từng cụm', notes: 'Kể chuyện, giải pháp là nhân vật phụ' },
]);

export const TREND_PLATFORMS = Object.freeze(['instagram', 'tiktok', 'youtube', 'facebook']);
export const REFERENCE_REELS = Object.freeze([
  { format: 'split-screen-comparison-15s', note: 'Khung chia đôi so sánh đối lập 2 cột, nhịp chuyển 2-3 giây' },
]);

export const BRAND_KIT = Object.freeze({
  name: 'Reels Studio',
  source_note: 'Bộ màu & thông số khung hình mặc định của Reels Studio (có thể tùy biến qua style-profile hoặc spec JSON).',
  palette: { ink: '#0d0a1a', paper: '#fff6e5', primary: '#ff7a1a', secondary: '#ffc21a', accent: '#ff4d2e', cyan: '#19d3ff' },
  fonts: { head: 'Anton / Be Vietnam Pro', body: 'Be Vietnam Pro' },
  canvas: { width: 1080, height: 1920, fps: 30 },
  safe_zone: { x_min: 60, x_max: 950, y_min: 220, y_max: 1500, note: 'Tránh nút TikTok/Reels ở mép phải và caption ở đáy' },
  handle_slot: { position: 'bottom-left', y: 1420, max_chars: 24, note: 'Tên kênh nhỏ, không logo to, không watermark lạ' },
  captions: { max_chars_per_line: 24, max_lines: 2, style: 'karaoke-từng-cụm', must_have_diacritics: true },
  audio: { lufs_target: -14, lufs_tolerance: 1.5 },
  duration: { min_sec: 7, max_sec: 60, sweet_spot_sec: [20, 45] },
});

// Giới hạn từng nền tảng (tham chiếu chung; kiểm tra lại trước khi xuất bản).
export const CHANNELS = Object.freeze({
  'fb-reels': { label: 'Facebook Reels', caption_max: 2200, hashtags: [3, 5], title_max: 0 },
  tiktok: { label: 'TikTok', caption_max: 2200, hashtags: [3, 5], title_max: 0 },
  'ig-reels': { label: 'Instagram Reels', caption_max: 2200, hashtags: [3, 5], title_max: 0 },
  'yt-shorts': { label: 'YouTube Shorts', caption_max: 5000, hashtags: [2, 3], title_max: 100 },
  threads: { label: 'Threads', caption_max: 500, hashtags: [0, 1], title_max: 0 },
  'fb-post': { label: 'Facebook bài viết/carousel', caption_max: 63206, hashtags: [0, 3], title_max: 0 },
});

export const GLOBAL_CHANNELS = Object.freeze(['github', 'global']);

// Danh mục khuôn nội dung đa định dạng: video / ảnh / text ngắn+dài / caption / comment.
export const IMAGE_CONCEPTS = Object.freeze([
  { id: 'truoc-sau', name: 'Trước / sau: 1 việc làm tay vs có trợ lý', slides: 2, layout_notes: 'chia đôi trái/phải, nhãn lớn, số giờ' },
  { id: 'checklist-5-viec', name: 'Checklist 5 việc nên giao cho trợ lý AI', slides: 6, layout_notes: 'tiêu đề + mỗi slide 1 việc + biểu tượng, slide cuối CTA' },
  { id: 'su-that-vs-lam-tuong', name: 'Sự thật vs lầm tưởng về AI cho chủ doanh nghiệp', slides: 5, layout_notes: 'mỗi slide 1 lầm tưởng gạch chéo + sự thật' },
  { id: 'con-so-lon', name: 'Một con số lớn (giờ/tiền) kèm 1 câu giải thích', slides: 1, layout_notes: 'số chiếm 60% khung, nền tương phản' },
  { id: 'demo-man-hinh', name: 'Ảnh chụp màn hình quy trình trợ lý (đã che thông tin cá nhân)', slides: 4, layout_notes: 'khung điện thoại, 3 tin nhắn, chú thích mũi tên' },
  { id: 'loi-chia-se', name: 'Trích dẫn phản hồi thực tế (có xin phép)', slides: 1, layout_notes: 'chữ trích lớn, tên + ngành nhỏ phía dưới' },
]);

export const TEXT_FORMATS = Object.freeze({
  short: { label: 'Ngắn', max_chars: 280, structure: ['Hook 1 câu', '1 ý chính', 'Câu hỏi mở để bình luận'] },
  long: { label: 'Dài', max_chars: 1800, structure: ['Hook', 'Câu chuyện/tình huống 3-5 dòng', '3 ý chính đánh số', 'Bài học', 'CTA dẫn về trang đích / cộng đồng'] },
});

export const COMMENT_KINDS = Object.freeze([
  { id: 'pinned-cta', label: 'Comment ghim của chính kênh', template: 'Muốn nhận mẫu {topic}? Bình luận "MẪU" để nhận hướng dẫn.' },
  { id: 'reply-hoi-gia', label: 'Trả lời người hỏi chi tiết', template: 'Cảm ơn bạn đã quan tâm! Bạn xem liên kết ở phần mô tả để chọn gói phù hợp nhé.' },
  { id: 'reply-cam-on', label: 'Trả lời lời khen', template: 'Cảm ơn bạn! Bạn đang gặp việc nào mất thời gian nhất mỗi ngày?' },
]);

// Định dạng → kênh được phân phối
export const FORMAT_CHANNELS = Object.freeze({
  video: ['fb-reels', 'tiktok', 'ig-reels', 'yt-shorts', 'threads'],
  image: ['fb-post', 'ig-reels', 'threads'],
  text: ['fb-post', 'threads'],
});
