// Reels Studio v3.1 — Viral pattern bank (dữ liệu thuần, 0 token AI)
// Nguồn: quét outlier Instagram/TikTok VN do vidIQ trả về ngày 2026-12-10 (xem docs/VIRAL-LEARNINGS-2026-12-10.md).
// Mỗi mục ghi "evidence" = handle + hệ số outlier (views / median của chính kênh đó).

export const PATTERN_SOURCE = Object.freeze({
  scanned_at: '2026-12-10',
  tool: 'vidIQ outlier search (Instagram + TikTok, VN)',
  caveat: 'Heuristic từ mẫu nhỏ (~30 video). Mỗi mẫu là giả thuyết cần thử, không phải luật.',
});

// Khuôn nội dung. {topic} = chủ đề, {pain} = nỗi đau cụ thể, {tool} = tên công cụ/agent.
export const CONCEPTS = Object.freeze([
  {
    id: 'ho-so-chu-dn',
    name: 'Tính từng đồng: số liệu thật của chủ DN nhỏ',
    layout: 'talking-head-captions',
    beats: ['Câu nói ngược số đông', 'Con số thật (giờ/tiền)', 'Cách agent làm thay', 'Chốt 1 hành động nhỏ'],
    duration_sec: 30,
    value: 'education',
    evidence: [{ handle: '@hanhpham.daily', outlier: 105, views: 969200 }],
    effort: 'thấp: 1 người nói + phụ đề',
  },
  {
    id: 'hau-truong-quyet-dinh',
    name: 'Hậu trường + quyết định khó của chủ shop',
    layout: 'broll-voiceover',
    beats: ['Cảnh hậu trường nhanh', 'Kỳ vọng ban đầu', 'Thực tế khó', 'Quyết định + bài học'],
    duration_sec: 35,
    value: 'relatability',
    evidence: [
      { handle: '@dedi.accessories', outlier: 235, views: 80600 },
      { handle: '@nguyenmotvuonhoa_dalat', outlier: 3, views: 60500 },
    ],
    effort: 'vừa: cần cảnh thật của khách hàng/đối tác (có xin phép)',
  },
  {
    id: 'cot-moc-1-nam',
    name: 'Cột mốc: trước và sau khi có trợ lý AI',
    layout: 'montage-before-after',
    beats: ['Mở cửa/mở máy', 'Giai đoạn vật lộn', 'Điểm ngoặt', 'Hiện tại + con số'],
    duration_sec: 40,
    value: 'aspiration',
    evidence: [{ handle: '@matmatchodalat', outlier: 143, views: 101300 }],
    effort: 'vừa: cần số liệu trước/sau thật',
  },
  {
    id: 'man-hinh-chia-doi',
    name: 'Chia đôi: người nói + màn hình kết quả (comment nhận mẫu lệnh)',
    layout: 'split-screen',
    beats: ['Câu hỏi gây tò mò', 'Lệnh → kết quả (x3)', 'Kêu gọi comment từ khoá'],
    duration_sec: 30,
    value: 'education',
    evidence: [
      { handle: '@hieuaianca', outlier: 341, views: 3300000 },
      { handle: '@danghadaplus', outlier: 101, views: 1100000 },
      { handle: '@mikelikedesign', outlier: 43, views: 57600 },
    ],
    effort: 'thấp: quay màn hình + giọng',
  },
  {
    id: 'khoanh-khac-thoi-diem',
    name: 'Một khoảnh khắc trong ngày của chủ DN (mốc giờ)',
    layout: 'talking-head-greenscreen',
    beats: ['Mốc giờ + nỗi đau', 'Agent chạy thay', 'Kết quả đo được', 'Bước đầu tiên'],
    duration_sec: 45,
    value: 'education',
    evidence: [{ handle: '@tonyhocai1111', outlier: 24, views: 71600 }],
    effort: 'vừa',
  },
  {
    id: 'hoat-hinh-nhan-vat',
    name: 'Nhân vật hoạt hình + chữ nhảy theo nhịp',
    layout: 'character-animation',
    beats: ['Câu mở chữ nhảy', 'Nhân vật chỉ từng ý', 'Ví dụ 1', 'Chốt'],
    duration_sec: 35,
    value: 'education',
    evidence: [{ handle: '@hoclom_nhungkhonglom', outlier: 44, views: 46000 }],
    effort: 'cao nếu vẽ tay; thấp nếu dùng linh vật AgentSea sẵn có',
  },
  {
    id: 'skit-danh-lac-huong',
    name: 'Tiểu phẩm đánh lạc hướng rồi lộ sản phẩm (bait-and-switch)',
    layout: 'skit',
    beats: ['Cảnh đời thường lạ mắt', 'Bẻ lái', 'Lộ giải pháp', 'Kêu gọi nhẹ'],
    duration_sec: 40,
    value: 'entertainment',
    evidence: [
      { handle: '@angelaphuongtrinh1995', outlier: 5, views: 1200000 },
      { handle: '@nguyn.ngt.cng.bng', outlier: 176, views: 117100 },
    ],
    effort: 'vừa: cần kịch bản + diễn',
  },
  {
    id: 'hoai-nghi-hai-huoc',
    name: 'Người hoài nghi hài hước: tôi test thử xem có đúng không',
    layout: 'talking-head-captions',
    beats: ['Câu hoài nghi', 'Thử thật', 'Kết quả bất ngờ', 'Kết luận trung thực'],
    duration_sec: 30,
    value: 'entertainment',
    evidence: [
      { handle: '@thephonghuynh98', outlier: 324, views: 612700 },
      { handle: '@nalie.lan', outlier: 17, views: 140400 },
    ],
    effort: 'thấp: cần người có duyên nói',
  },
  {
    id: 'ke-chuyen-roi-long-san-pham',
    name: 'Kể chuyện dài, sản phẩm là nhân vật phụ',
    layout: 'broll-voiceover',
    beats: ['Câu chuyện mở', 'Nút thắt', 'Sản phẩm giải nút thắt', 'Kết'],
    duration_sec: 60,
    value: 'entertainment',
    evidence: [{ handle: '@audio.makeup1', outlier: 3, views: 187700 }],
    effort: 'vừa: cần kịch bản hay',
  },
  {
    id: 'tin-nong-chinh-sach',
    name: 'Tin nóng chính sách ảnh hưởng chủ DN nhỏ',
    layout: 'talking-head-captions',
    beats: ['TIN + ai bị ảnh hưởng', 'Điểm chính (1-2 ý)', 'Việc cần làm ngay', 'Nguồn'],
    duration_sec: 30,
    value: 'education',
    evidence: [{ handle: '@thuethucchien', outlier: 296, views: 107500 }],
    effort: 'thấp, nhưng bắt buộc dẫn nguồn chính thức, không phỏng đoán luật',
  },
]);

// Khuôn hook (≤12 từ sau khi điền). Placeholder: {topic} {pain} {n} {tool} {old}
export const HOOK_PATTERNS = Object.freeze([
  { id: 'old-is-dead', text: '{old} giờ xưa rồi', evidence: '@tony.ai.artist 78x', type: 'contrary' },
  { id: 'time-stamp', text: '7 GIỜ SÁNG THỨ HAI, chủ shop vẫn {pain}', evidence: '@tonyhocai1111 24x', type: 'scene' },
  { id: 'cost-math', text: 'Cần bán bao nhiêu đơn để bù công {pain}?', evidence: '@nguyenmotvuonhoa_dalat 3x', type: 'number' },
  { id: 'regret', text: 'Hối hận vì không làm {topic} sớm hơn', evidence: '@nalie.lan 17x', type: 'emotion' },
  { id: 'rhetorical', text: '{tool} còn làm được điều này luôn hở???', evidence: '@mikelikedesign 43x', type: 'curiosity' },
  { id: 'proverb', text: 'Làm ăn lâu bền là phải tính cả công {pain}', evidence: '@hanhpham.daily 105x', type: 'authority' },
  { id: 'news', text: 'TIN CHO CHỦ SHOP: {topic}', evidence: '@thuethucchien 296x', type: 'news' },
  { id: 'gap', text: 'Ai cũng nói {topic}, mà chẳng ai chỉ cách làm', evidence: '@hoclom_nhungkhonglom 44x', type: 'contrary' },
  { id: 'pov', text: 'POV: chủ shop mà vẫn {pain}', evidence: '@nguyn.ngt.cng.bng 176x', type: 'scene' },
  { id: 'hours-lost', text: 'Chủ shop mất {n} giờ mỗi ngày để {pain}', evidence: '@hieuaianca 341x (hook dạng con số + lệnh)', type: 'number' },
  { id: 'skeptic', text: 'Tôi không tin {topic} làm được. Thử xem', evidence: '@thephonghuynh98 324x', type: 'skeptic' },
]);

// Quy tắc nhãn hiệu (lint). level: block = chặn, warn = cảnh báo cho người duyệt.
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
  global_leak: [/\.vn\b/i, /agentsea\.vn/i],
  // Luật 06/12: reels chỉ ghi nhãn Teddy100x
  wrong_handle: [/teddy\s*đây/i, /teddy\s*day\b/i, /solobiz/i],
  // ICP v2 mục 7: chữ KHÔNG dùng trong thân bài (khách không nói như vậy)
  icp_banned: [/một mình/i, /\bphễu\b/i, /\bfunnel\b/i, /\binbox\b/i, /\bn8n\b/i, /tự động hoá|tự động hóa/i, /khoá học|khóa học/i, /học viên/i],
  // Luật 09/12: 100% Non-Tech CEO/SME, cấm content cho dev
  dev_jargon: [/\bcli\b/i, /\bjson\b/i, /\bapi\b/i, /\bsdk\b/i, /\brepo\b/i, /\bgithub\b/i, /\bterminal\b/i, /\bdocker\b/i, /\bwebhook\b/i, /\bmcp\b/i, /\bdeploy\b/i, /\bpull request\b/i],
});

export const REQUIRED_HANDLE = 'Teddy100x';

// Ma trận 3 mẫu xoay vòng (Teddy chốt 09/12 04:02).
export const TIERS = Object.freeze([
  { id: 'b-roll-hook-10s', label: '10s B-roll + hook', min_sec: 8, max_sec: 12, voice: 'không hoặc nhạc', captions: 'chữ hook lớn', notes: 'Pool B-roll không trùng giữa các video' },
  { id: 'giong-en-phu-de-vang', label: '22-32s giọng EN + phụ đề vàng', min_sec: 22, max_sec: 32, voice: 'EN', captions: 'vàng, ≤24 ký tự/dòng', notes: 'Phụ đề cho người xem VN: kiểm lại bản dịch đủ dấu' },
  { id: 'ke-chuyen-60-120s', label: '60-120s kể chuyện', min_sec: 60, max_sec: 120, voice: 'VI', captions: 'karaoke từng cụm', notes: 'Kể chuyện, sản phẩm là nhân vật phụ' },
]);

export const TREND_PLATFORMS = Object.freeze(['instagram', 'tiktok', 'youtube', 'facebook']);
export const REFERENCE_REELS = Object.freeze([{ platform: 'instagram', shortcode: 'DgH57d2hhvK', note: 'Teddy chốt làm mẫu 06/12' }]);

export const BRAND_KIT = Object.freeze({
  name: 'AgentSea',
  source_note:
    'Màu lấy từ skill agentvid-motion-comic-hype-9x16 trong mcp-code-mode (--brand-primary/--brand-secondary). Chưa có bộ nhận diện chính thức trong repo: anh duyệt lại trước khi khoá.',
  palette: { ink: '#0d0a1a', paper: '#fff6e5', primary: '#ff7a1a', secondary: '#ffc21a', accent: '#ff4d2e', cyan: '#19d3ff' },
  fonts: { head: 'Anton / Be Vietnam Pro', body: 'Be Vietnam Pro' },
  canvas: { width: 1080, height: 1920, fps: 30 },
  safe_zone: { x_min: 60, x_max: 950, y_min: 220, y_max: 1500, note: 'Tránh nút TikTok/Reels ở mép phải và caption ở đáy' },
  handle_slot: { position: 'bottom-left', y: 1420, max_chars: 24, note: 'Tên kênh nhỏ, không logo to, không watermark lạ' },
  captions: { max_chars_per_line: 24, max_lines: 2, style: 'karaoke-từng-cụm', must_have_diacritics: true },
  audio: { lufs_target: -14, lufs_tolerance: 1.5 },
  duration: { min_sec: 7, max_sec: 60, sweet_spot_sec: [20, 45] },
});

// Giới hạn từng nền tảng (theo hiểu biết đến 2026-06; kiểm lại trước khi dùng thật).
export const CHANNELS = Object.freeze({
  'fb-reels': { label: 'Facebook Reels', caption_max: 2200, hashtags: [3, 5], title_max: 0 },
  tiktok: { label: 'TikTok', caption_max: 2200, hashtags: [3, 5], title_max: 0 },
  'ig-reels': { label: 'Instagram Reels', caption_max: 2200, hashtags: [3, 5], title_max: 0 },
  'yt-shorts': { label: 'YouTube Shorts', caption_max: 5000, hashtags: [2, 3], title_max: 100 },
  threads: { label: 'Threads', caption_max: 500, hashtags: [0, 1], title_max: 0 },
  'fb-post': { label: 'Facebook bài viết/carousel', caption_max: 63206, hashtags: [0, 3], title_max: 0 },
});

export const GLOBAL_CHANNELS = Object.freeze(['github', 'agentsea.space']);

// Danh mục xưởng nội dung (Teddy 10/12): video / ảnh / text ngắn+dài / caption / reels / comment.
export const IMAGE_CONCEPTS = Object.freeze([
  { id: 'truoc-sau', name: 'Trước / sau: 1 việc chủ shop làm tay vs có trợ lý', slides: 2, layout_notes: 'chia đôi trái/phải, nhãn lớn, số giờ' },
  { id: 'checklist-5-viec', name: 'Checklist 5 việc nên giao cho trợ lý AI', slides: 6, layout_notes: 'tiêu đề + mỗi slide 1 việc + biểu tượng, slide cuối CTA' },
  { id: 'su-that-vs-lam-tuong', name: 'Sự thật vs lầm tưởng về AI cho chủ DN', slides: 5, layout_notes: 'mỗi slide 1 lầm tưởng gạch chéo + sự thật' },
  { id: 'con-so-lon', name: 'Một con số lớn (giờ/tiền) kèm 1 câu giải thích', slides: 1, layout_notes: 'số chiếm 60% khung, nền tương phản' },
  { id: 'demo-man-hinh', name: 'Ảnh chụp màn hình cuộc trò chuyện với trợ lý (đã che thông tin khách)', slides: 4, layout_notes: 'khung điện thoại, 3 tin nhắn, chú thích mũi tên' },
  { id: 'loi-chia-se', name: 'Trích lời chủ shop thật (có xin phép)', slides: 1, layout_notes: 'chữ trích lớn, tên + ngành nhỏ phía dưới' },
]);

export const TEXT_FORMATS = Object.freeze({
  short: { label: 'Ngắn', max_chars: 280, structure: ['Hook 1 câu', '1 ý chính', 'Câu hỏi mở để comment'] },
  long: { label: 'Dài', max_chars: 1800, structure: ['Hook', 'Câu chuyện/tình huống 3-5 dòng', '3 ý chính đánh số', 'Bài học', 'CTA về /opc → nhóm Zalo'] },
});

export const COMMENT_KINDS = Object.freeze([
  { id: 'pinned-cta', label: 'Comment ghim của chính kênh', template: 'Muốn nhận mẫu {topic}? Bình luận "MẪU" để nhận hướng dẫn.' },
  { id: 'reply-hoi-gia', label: 'Trả lời người hỏi giá (chuyển sang nhóm)', template: 'Cảm ơn bạn đã quan tâm! Bạn vào nhóm Zalo để được tư vấn đúng nhu cầu nhé.' },
  { id: 'reply-cam-on', label: 'Trả lời lời khen', template: 'Cảm ơn bạn! Bạn đang gặp việc nào mất thời gian nhất ở shop?' },
]);

// Định dạng → kênh được phân phối
export const FORMAT_CHANNELS = Object.freeze({
  video: ['fb-reels', 'tiktok', 'ig-reels', 'yt-shorts', 'threads'],
  image: ['fb-post', 'ig-reels', 'threads'],
  text: ['fb-post', 'threads'],
});
