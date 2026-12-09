// Reels Studio v4.1 — 25 Executable Motion-by-Code Templates & Multi-Style Restyle Engine (MIT)
// Deterministic window.seek(t) + window.__duration HTML/SVG/Rough.js/Three.js generators + 1-Brief-to-N-Styles Gallery
// Zero runtime npm deps · Zero external CDN · Zero watermark · Zero paywall

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { REPO_ROOT, VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import { ensureDirSafe, guardNotOverwriteSource, publishStagedFile, withSafeTempDir } from '../core/paths.mjs';

const VENDOR_DIR = path.join(REPO_ROOT, 'engine', 'web', 'vendor');

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonEmbed(val) {
  return JSON.stringify(val)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function normalizeViSearch(input) {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9&+#/-]+/g, ' ')
    .trim();
}

export function parsePointsInput(rawPoints) {
  if (rawPoints === undefined || rawPoints === null || rawPoints === false || rawPoints === true) {
    return [];
  }
  const chunks = Array.isArray(rawPoints) ? rawPoints : [String(rawPoints)];
  const out = [];
  for (const chunk of chunks) {
    if (chunk === undefined || chunk === null) continue;
    const parts = String(chunk).split(/[;\n]+/);
    for (const part of parts) {
      const cleaned = part.trim();
      if (cleaned) out.push(cleaned);
    }
  }
  return out;
}

function buildTimelineBootstrapJs(renderFnName = '__render', durExpr = 'D.dur') {
  return `window.__duration = ${durExpr};
window.DURATION = ${durExpr};
let __rafId = 0;
let __autoPlay = false;
function __stopAuto() {
  __autoPlay = false;
  if (__rafId) {
    cancelAnimationFrame(__rafId);
    __rafId = 0;
  }
}
window.seek = function(t) {
  __stopAuto();
  ${renderFnName}(t);
};
window.__play = function() {
  if (__autoPlay) return;
  __autoPlay = true;
  const __t0 = performance.now();
  const __d = Math.max(0.1, Number(${durExpr}) || 12);
  const __tick = function(now) {
    if (!__autoPlay) return;
    ${renderFnName}(((now - __t0) / 1000) % __d);
    __rafId = requestAnimationFrame(__tick);
  };
  __rafId = requestAnimationFrame(__tick);
};
${renderFnName}(0);
window.ready = true;
if (!(typeof navigator !== 'undefined' && navigator.webdriver) && !/[?&](static|paused)=1/.test(typeof location !== 'undefined' ? location.search : '')) {
  window.__play();
}`;
}

export const RESTYLE_PACKS = Object.freeze({
  business: Object.freeze(['elevated-editorial', 'saas-feature-bento', 'option-compare', 'vox-collage']),
  education: Object.freeze(['step-by-step-recipe', 'rough-whiteboard', 'paper-arxiv-walkthrough', 'papercut-reel']),
  ads: Object.freeze(['ecommerce-flash-sale', 'fnb-menu-promo', 'comic-hype', 'before-after-case']),
  realestate: Object.freeze(['realestate-roi-sheet', 'bds-map-3d', 'before-after-case', 'elevated-editorial']),
  creator: Object.freeze(['podcast-quote-audiogram', 'personal-brand-story', 'checklist-lead-magnet', 'news-breaking-digest']),
});

export const TEMPLATE_CATALOG = Object.freeze([
  // --- 13 Core v3.2 Templates (100% Backward Compatible) ---
  {
    id: 'papercut-reel',
    name: 'Hoạt Hình Cắt Giấy 9:16 (Papercut Layers)',
    category: 'explainer',
    vs: 'Paper Cutout Layered Explainer',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'HOẠT HÌNH CẮT GIẤY · 3D DEPTH',
      title: 'Lãi Suất Kép Hoạt Động Ra Sao?',
      subtitle: 'Hiệu ứng giấy cắt nhiều lớp bóng đổ sâu, dựng 100% bằng mã nguồn',
      accent: '#E11D48',
      duration: 12,
      slides: [
        { badge: 'BƯỚC 01 · HẠT GIỐNG', heading: 'Bắt đầu chỉ từ 1% mỗi ngày', detail: 'Những thay đổi nhỏ gần như vô hình trong 30 ngày đầu tiên.' },
        { badge: 'BƯỚC 02 · TÍCH LŨY', heading: 'Tầng giá trị xếp chồng lên nhau', detail: 'Mỗi lớp kiến thức và hệ thống tạo đòn bẩy cho lớp tiếp theo.' },
        { badge: 'BƯỚC 03 · BÙNG NỔ', heading: 'Sau 1 năm tăng gấp 37 lần', detail: 'Kiên trì đúng hệ thống đánh bại mọi cú chạy nước rút ngắn hạn.' },
      ],
    },
  },
  {
    id: 'vox-collage',
    name: 'Phóng Sự Cắt Dán Giấy Báo (Vox Halftone Collage)',
    category: 'documentary',
    vs: 'Editorial Collage & Highlighter',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'PHÓNG SỰ BIÊN TẬP · VOX COLLAGE',
      title: 'Vì Sao Video Ngắn 1 Người Làm Đang Thắng Lớn?',
      subtitle: 'Tờ báo cắt dán halftone + highlight bút dạ vàng + số liệu chứng thực',
      accent: '#FACC15',
      duration: 12,
      cards: [
        { tag: 'SỐ LIỆU #1', stat: '0Đ', text: 'Chi phí thuê phim trường & bản quyền phần mềm mỗi tháng' },
        { tag: 'SỐ LIỆU #2', stat: '30 FPS', text: 'Dựng trực tiếp từ code SVG, WebGL và giọng đọc cục bộ 48kHz' },
        { tag: 'KẾT LUẬN', stat: '10×', text: 'Tốc độ ra video sạch không watermark, không rè âm thanh' },
      ],
    },
  },
  {
    id: 'comic-hype',
    name: 'Quảng Cáo Truyện Tranh Starburst (Comic Hype Ads)',
    category: 'ads',
    vs: 'Kinetic Comic Motion',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'COMIC HYPE · BEAT DROP',
      title: 'BIẾN 1 LỆNH THÀNH VIDEO TRIỆU VIEW!',
      subtitle: 'Khung truyện tranh đậm nét + tia nổ starburst + punch nhịp nhanh',
      accent: '#F97316',
      duration: 10,
      panels: [
        { boom: 'CHẬM?!', line: 'Edit tay 4 tiếng mới xong 1 clip ngắn?' },
        { boom: 'BÙM!!', line: 'Reels Studio tự cắt vấp, bám mặt, thêm SFX 0 rè!' },
        { boom: '0 ĐỒNG!', line: 'Mã nguồn mở MIT · Chạy thẳng trên máy của bạn!' },
      ],
    },
  },
  {
    id: 'rough-whiteboard',
    name: 'Bảng Trắng Vẽ Tay Nét Mực (Rough.js Whiteboard)',
    category: 'education',
    vs: 'Hand-Drawn Whiteboard Ink',
    webgl: false,
    vendor: ['rough.min.js'],
    defaultData: {
      kicker: 'BẢNG TRẮNG VẼ TAY · ROUGH.JS MIT',
      title: '3 Bước Dựng Xưởng Nội Dung 1 Người',
      subtitle: 'Nét bút mực vẽ thật bằng Rough.js trên nền giấy kem',
      accent: '#1D4ED8',
      duration: 12,
      steps: [
        { label: '1. Kịch bản & Giọng 48kHz', note: 'VieNeu-TTS 25 giọng tự nhiên' },
        { label: '2. Hình ảnh 3D & Footage', note: 'Three.js + YuNet + Depth V2 ONNX' },
        { label: '3. Master -14 LUFS 0 Rè', note: 'Tonal SFX 80/20 + 0 Watermark' },
      ],
    },
  },
  {
    id: 'mindmap-pan',
    name: 'Sơ Đồ Tư Duy Tự Vẽ Nhánh (Mindmap Camera Pan)',
    category: 'education',
    vs: 'Radial Mindmap & Tree Diagram',
    webgl: false,
    vendor: ['rough.min.js'],
    defaultData: {
      kicker: 'SƠ ĐỒ TƯ DUY · TỰ VẼ NÉT',
      title: 'Hệ Sinh Thái Video AI 2026',
      root: 'REELS STUDIO V4',
      accent: '#059669',
      duration: 12,
      branches: [
        { title: '1. Giọng & ASR', leaf: 'VieNeu 48kHz · Whisper' },
        { title: '2. Thị Giác 3D', leaf: 'Blender 5.3 · Three.js' },
        { title: '3. Master Sạch', leaf: '-14 LUFS · TP ≤ -1.5' },
      ],
    },
  },
  {
    id: 'option-compare',
    name: 'Ma Trận So Sánh 4 Lựa Chọn (Option Compare Matrix)',
    category: 'comparison',
    vs: 'Side-by-Side Comparison & Myth vs Fact',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'SO SÁNH TRỰC DIỆN · OPTION COMPARE',
      title: 'Chọn Công Cụ Dựng Video Nào?',
      footer: 'Kiểm chứng thực tế · Số liệu rõ ràng · Không watermark',
      accent: '#38BDF8',
      duration: 12,
      rows: [
        { name: 'Phương án A', sub: 'Thuê ngoài / SaaS tháng', price: '5–10Tr/tháng', tag: 'Phụ thuộc cloud', winner: false },
        { name: 'Phương án B', sub: 'Tool khóa 1 máy', price: '2,9 Triệu', tag: '0 MCP · Khó mở rộng', winner: false },
        { name: 'Phương án C', sub: 'Edit thủ công CapCut', price: '4 giờ / clip', tag: 'Khó nhân bản', winner: false },
        { name: 'Reels Studio v4', sub: '36 Plugins · MIT Local', price: '0đ · MIT', tag: 'Tự động 100% · 0 Rè', winner: true },
      ],
    },
  },
  {
    id: 'kurzgesagt-science',
    name: 'Khoa Học Phẳng Vector (Kurzgesagt Space Style)',
    category: 'science',
    vs: 'Flat Vector Science Explainer',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'KHOA HỌC · FLAT VECTOR',
      title: 'Quy Luật Mở Rộng Không Giới Hạn',
      caption: 'Đồ họa phẳng sắc nét với ánh sáng 1 chiều và quỹ đạo chuyển động mượt',
      accent: '#38BDF8',
      duration: 12,
      nodes: [
        { name: 'Ý TƯỞNG', color: '#2563EB', r: 58 },
        { name: 'HỆ THỐNG', color: '#F59E0B', r: 74 },
        { name: 'TỰ ĐỘNG', color: '#10B981', r: 64 },
        { name: 'BÙNG NỔ', color: '#EC4899', r: 52 },
      ],
    },
  },
  {
    id: 'isometric-keynote',
    name: '3D Isometric + Keynote Device + Chart 0→100K (Three.js)',
    category: '3d-launch',
    vs: 'Isometric 3D Stage & Keynote Launch',
    webgl: true,
    vendor: ['three.module.min.js'],
    defaultData: {
      kicker: '3D ISOMETRIC · KEYNOTE LAUNCH',
      title: 'Ra Mắt Sản Phẩm Chuẩn Keynote',
      subtitle: 'Three.js WebGL 30fps Metal ANGLE · 0đ chi phí render',
      metricLabel: 'TĂNG TRƯỞNG LƯỢT XEM',
      metricTarget: 100000,
      metricUnit: 'LƯỢT XEM',
      deviceTitle: 'REELS STUDIO V4',
      deviceBullets: ['VieNeu 48kHz Local', 'MapLibre OSM 3D', '25 MIT Templates', 'Master 0 Rè MIT'],
      duration: 12,
    },
  },
  {
    id: 'elevated-editorial',
    name: 'Editorial Sáng ↔ Tối Chấm Bi (Minimalist)',
    category: 'editorial',
    vs: 'Minimalist Editorial Light/Dark',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'EDITORIAL MOTION · SÁNG ↔ TỐI',
      title: 'Kỷ Luật Là Đường Tắt Nhanh Nhất',
      subtitle: 'Nhịp chuyển Sáng ↔ Tối tương phản cao giúp giữ chân người xem đến giây cuối',
      accent: '#2563EB',
      duration: 12,
      beats: [
        { theme: 'light', tag: 'PHẦN 01 · TƯ DUY', heading: 'Đừng chờ cảm hứng mới bắt đầu', body: 'Người thắng cuộc dựa vào quy trình lặp lại đều đặn mỗi ngày.' },
        { theme: 'dark', tag: 'PHẦN 02 · HỆ THỐNG', heading: 'Tự động hóa những việc lặp lại', body: 'Dành 100% sức sáng tạo cho thông điệp và góc nhìn độc bản.' },
        { theme: 'light', tag: 'PHẦN 03 · KẾT QUẢ', heading: 'Tích lũy tạo ra sự áp đảo', body: 'Sau 90 ngày, khoảng cách chất lượng trở nên không thể san lấp.' },
      ],
    },
  },
  {
    id: 'bilingual-edu',
    name: 'Bài Giảng Song Ngữ & Luyện Nghe (E-Learning Bilingual)',
    category: 'education',
    vs: 'Bilingual Listening & Study Card',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'LUYỆN NGHE SONG NGỮ · E-LEARNING',
      title: '3 Cụm Từ Giao Tiếp Công Sở Chuẩn Tây',
      accent: '#0EA5E9',
      duration: 12,
      phrases: [
        { en: 'Cut to the chase', ipa: '/kʌt tu ðə tʃeɪs/', vi: 'Đi thẳng vào vấn đề chính' },
        { en: 'On the same page', ipa: '/ɒn ðə seɪm peɪdʒ/', vi: 'Cùng chung quan điểm, hiểu như nhau' },
        { en: 'Move the needle', ipa: '/muːv ðə ˈniː.dəl/', vi: 'Tạo ra khác biệt đo lường được' },
      ],
    },
  },
  {
    id: 'viral-skits',
    name: 'Kịch Bản Viral Đa Ngành (Phone Chat / Receipt ASMR)',
    category: 'viral',
    vs: 'Mobile Chat & Receipt Story',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'TIN NHẮN 23:47 · CHUYỆN THẬT',
      title: 'Khách Nhắn Hỏi Nửa Đêm',
      mode: 'chat',
      accent: '#22C55E',
      duration: 12,
      messages: [
        { side: 'left', sender: 'Khách hàng', text: 'Em ơi sáng mai 8h anh cần 3 video dọc giới thiệu dự án mới!' },
        { side: 'right', sender: 'Team 1 người', text: 'Dạ anh gửi em tọa độ + 5 dòng ý chính ngay bây giờ ạ.' },
        { side: 'left', sender: 'Khách hàng', text: 'Giờ này còn dựng kịp hả em??' },
        { side: 'right', sender: 'Team 1 người', text: 'Dạ 1 lệnh Reels Studio — 5 phút nữa anh nhận đủ 4 phong cách 48kHz 0 rè ạ!' },
      ],
    },
  },
  {
    id: 'bds-map-3d',
    name: 'BĐS Bản Đồ Kiến Trúc Nghiêng 3D (Offline Safe)',
    category: 'realestate',
    vs: '3D Vector Route & Infrastructure Map',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'TUYẾN HẠ TẦNG BĐS · 3D MAP',
      title: 'Kết Nối Trung Tâm Chỉ 4 Phút',
      accent: '#FACC15',
      duration: 12,
      stops: [
        { name: 'TRUNG TÂM Q.1', km: 0.0, min: 1, note: 'Khởi hành từ lõi tài chính trung tâm thành phố.' },
        { name: 'CÔNG VIÊN VEN SÔNG', km: 0.8, min: 2, note: 'Điểm dừng xanh đối diện toàn cảnh đường chân trời.' },
        { name: 'KHU ĐÔ THỊ MỚI', km: 1.6, min: 4, note: 'Kết nối thẳng trục đại lộ huyết mạch chỉ 1,6 km.' },
      ],
    },
  },
  {
    id: 'glb-showcase',
    name: 'Trình Diễn Mô Hình 3D GLB / Blender Bridge (Three.js WebGL)',
    category: '3d-blender',
    vs: 'Blender 5.3.0 Headless → Three.js Metal ANGLE 30fps',
    webgl: true,
    vendor: ['three.module.min.js', 'GLTFLoader.js', 'BufferGeometryUtils.js'],
    defaultData: {
      kicker: 'BLENDER 5.3.0 × THREE.JS WEBGL · MIT',
      title: 'Khối 3D Chuẩn Studio Từ Blender',
      subtitle: 'Xuất trực tiếp .GLB từ Blender headless → Render 30fps Metal ANGLE 0đ',
      badgeLeft: 'BLENDER 5.3.0 GLB',
      badgeRight: '30 FPS · 0 RÈ',
      accent: '#38BDF8',
      glbFile: null,
      bullets: [],
      duration: 10,
    },
  },

  // --- 12 New v4.1 Battle-Tested Templates (Total = 25) ---
  {
    id: 'fnb-menu-promo',
    name: 'Menu F&B / Combo Quán Ăn & Cà Phê (F&B Bistro Promo)',
    category: 'ads',
    vs: 'F&B Menu Card & Cafe Promo Reel',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'ƯU ĐÃI BỮA SÁNG · F&B COMBO',
      title: 'Combo Cà Phê Đặc Sản & Bánh Nướng Bơ Pháp',
      subtitle: 'Rang xay mới mỗi sáng · Giao nóng tận bàn trong 15 phút',
      badgeText: 'BEST-SELLER',
      comboLabel: 'GIÁ COMBO SÁNG NAY',
      comboPrice: '59.000đ',
      oldPrice: '89.000đ',
      cta: 'ĐẶT MÓN NGAY · GIẢM 34% TRƯỚC 11:00',
      accent: '#EA580C',
      duration: 12,
      items: [
        { name: 'Cà Phê Muối Ủ Lạnh 16 Giờ', desc: 'Hạt Arabica Cầu Đất phối kem muối biển mặn dịu', price: '39.000đ', badge: 'MÓN ĐINH' },
        { name: 'Bánh Sừng Bò Bơ Tươi Ngàn Lớp', desc: 'Nướng mẻ mới mỗi 2 tiếng, vỏ giòn rụm thơm bơ', price: '32.000đ', badge: 'MỚI RA LÒ' },
        { name: 'Trà Ô Long Cam Đào Tươi Mát', desc: 'Đào ngâm giòn tự nhiên, ít ngọt thanh cổ họng', price: '35.000đ', badge: 'ƯA CHUỘNG' },
      ],
    },
  },
  {
    id: 'saas-feature-bento',
    name: 'Bento Grid 4 Ô Tính Năng App / SaaS / AI Agent (SaaS Bento Launch)',
    category: '3d-launch',
    vs: 'SaaS Bento Grid Feature Launch',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'RA MẮT TÍNH NĂNG · BENTO GRID',
      title: 'Tự Động Hóa Vận Hành Với AI Agent Nội Bộ',
      subtitle: 'Triển khai trong 15 phút · Toàn bộ dữ liệu nằm trên máy chủ riêng',
      metricLabel: 'TỐC ĐỘ XỬ LÝ TĂNG TRƯỞNG',
      metricTarget: 340,
      metricPrefix: '+',
      metricSuffix: '%',
      accent: '#38BDF8',
      duration: 12,
      cards: [
        { tag: 'TÍNH NĂNG 01', title: 'Phản Hồi Khách 24/7', desc: 'Tự phân loại nhu cầu và báo giá chuẩn trong 5 giây', stat: '5 GIÂY' },
        { tag: 'TÍNH NĂNG 02', title: 'Đồng Bộ Sổ Sách Tức Thì', desc: 'Tự đối soát đơn hàng, công nợ và xuất biên lai sạch', stat: '0 SAI SÓT' },
        { tag: 'TÍNH NĂNG 03', title: 'Bảo Mật Máy Chủ Riêng', desc: 'Không rò rỉ dữ liệu khách hàng lên dịch vụ bên thứ ba', stat: '100% LOCAL' },
        { tag: 'TÍNH NĂNG 04', title: 'Chi Phí Cố Định Minh Bạch', desc: 'Không thu phí ẩn theo ghế người dùng hay lượt gọi lệnh', stat: '0Đ PHÍ ẨN' },
      ],
    },
  },
  {
    id: 'finance-ticker-chart',
    name: 'Bản Tin Tài Chính / Vàng / Chứng Khoán (Finance SVG Chart & Tickers)',
    category: 'comparison',
    vs: 'Vertical Market Digest & Ticker',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'BẢN TIN TÀI CHÍNH · KẾT PHIÊN',
      title: 'Dòng Tiền Lớn Đang Dịch Chuyển Đi Đâu?',
      subtitle: 'Tổng hợp biến động chỉ số chính · Dữ liệu trực quan dễ theo dõi',
      chartLabel: 'ĐỘNG LƯỢNG CHỈ SỐ CHÍNH (ĐIỂM)',
      series: [1242, 1249, 1246, 1258, 1265, 1262, 1278, 1291],
      accent: '#10B981',
      duration: 12,
      tickers: [
        { symbol: 'VN-INDEX', name: 'Cổ phiếu vốn hóa lớn dẫn dắt thanh khoản', price: '1.291,4', change: '+1,68%', up: true },
        { symbol: 'VÀNG NHẪN 9999', name: 'Lực cầu tích trữ giữ nhịp tăng ổn định', price: '84,6 Tr', change: '+0,75%', up: true },
        { symbol: 'TỶ GIÁ USD/VND', name: 'Áp lực tỷ giá hạ nhiệt cuối tuần giao dịch', price: '25.280', change: '-0,22%', up: false },
      ],
    },
  },
  {
    id: 'paper-arxiv-walkthrough',
    name: 'Bóc Tách Bài Báo Khoa Học & Báo Cáo Nghiên Cứu (arXiv Paper Walkthrough)',
    category: 'science',
    vs: 'Visual Research Paper Abstract',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'BÓC TÁCH NGHIÊN CỨU · PAPER WALKTHROUGH',
      paperId: 'BÁO CÁO KỸ THUẬT · ARXIV DIGEST',
      title: 'Nén Ngữ Cảnh Giúp Mô Hình Nhỏ Chạy Nhanh Gấp 4 Lần',
      subtitle: 'Tóm tắt 3 chặng cốt lõi: Vấn đề thực tế → Phương pháp → Kết quả đo đạc',
      accent: '#1D4ED8',
      duration: 12,
      sections: [
        { stage: '01 · VẤN ĐỀ', heading: 'Bộ nhớ phình to khi hội thoại kéo dài', detail: 'Chi phí tính toán tăng bậc hai khiến máy cá nhân bị tràn RAM khi đọc tài liệu dài.', metric: 'NGHẼN RAM' },
        { stage: '02 · PHƯƠNG PHÁP', heading: 'Giữ mỏ neo ngữ nghĩa & nén cửa sổ trượt', detail: 'Chọn lọc thẻ khóa quan trọng nhất ở từng đoạn thay vì nạp thô toàn bộ lịch sử.', metric: 'NÉN 78%' },
        { stage: '03 · KẾT QUẢ THỰC NGHIỆM', heading: 'Tốc độ phản hồi tăng 4,1× mà giữ 98% độ chính xác', detail: 'Vận hành mượt trên máy 8GB RAM mà không cần thuê cụm GPU đắt đỏ.', metric: '4,1× NHANH HƠN' },
      ],
    },
  },
  {
    id: 'ecommerce-flash-sale',
    name: 'Flash Sale Thương Mại Điện Tử & Affiliate (E-Commerce Deal Drop)',
    category: 'ads',
    vs: 'E-Commerce Flash Sale Deal Card',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'FLASH SALE KHUNG GIỜ VÀNG',
      title: 'Tai Nghe Chống Ồn Chủ Động Pin 48 Giờ',
      subtitle: 'Miễn phí vận chuyển toàn quốc · Mở hộp kiểm tra trước khi thanh toán',
      oldPrice: '1.290.000đ',
      salePrice: '619.000đ',
      discountBadge: 'GIẢM 52%',
      soldPercent: 86,
      cta: 'BẤM GIỎ HÀNG GÓC TRÁI · CHỐT ĐƠN TRƯỚC KHI HẾT SUẤT',
      accent: '#FF2E4C',
      duration: 12,
      perks: [
        'Chống ồn chủ động -42dB lọc êm tiếng xe cộ và quán cà phê đông người',
        'Sạc nhanh 10 phút nghe liên tục 6 tiếng, kháng mồ hôi chuẩn IPX5',
        'Bảo hành 1 đổi 1 chính hãng trong 12 tháng tận nhà trên toàn quốc',
      ],
    },
  },
  {
    id: 'podcast-quote-audiogram',
    name: 'Trích Dẫn Podcast & Chuyên Gia Sóng Âm (Podcast Quote Audiogram)',
    category: 'editorial',
    vs: 'Podcast Quote Audiogram',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'TRÍCH DẪN PODCAST · TẬP #42',
      speaker: 'Minh Trần',
      role: 'Nhà sáng lập · Cố vấn Vận hành Doanh nghiệp Tinh gọn',
      avatar: 'MT',
      title: 'Đừng Tuyển Thêm Người Chỉ Để Vá Một Quy Trình Hỏng',
      quote: 'Hãy viết rõ quy trình ra một trang giấy, gạch bỏ một nửa bước rườm rà, rồi mới giao phần lặp lại cho máy móc tự chạy.',
      highlights: [
        'Viết rõ quy trình ra đúng một trang giấy',
        'Cắt bỏ 50% bước trung gian không tạo giá trị',
        'Tự động hóa khâu lặp lại để giữ đội ngũ tinh gọn',
      ],
      subtitle: 'Nghe trọn bản thu 25 phút với âm thanh 48kHz chuẩn phòng thu',
      accent: '#F59E0B',
      duration: 12,
    },
  },
  {
    id: 'before-after-case',
    name: 'Case Study Trước & Sau Thanh Trượt Trực Quan (Before ↔ After Split Case)',
    category: 'comparison',
    vs: 'Before/After Wipe Case Study',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'CASE STUDY THỰC TẾ · TRƯỚC & SAU',
      title: 'Cải Tổ Quy Trình Chăm Khách Sau 30 Ngày',
      subtitle: 'Số liệu đối chiếu trực tiếp trước và sau khi chuẩn hóa kịch bản phản hồi',
      beforeLabel: 'TRƯỚC KHI TỐI ƯU',
      afterLabel: 'SAU 30 NGÀY',
      beforeSummary: 'Phản hồi chậm 4 tiếng · Rơi rụng 72% khách hỏi giá ngoài giờ hành chính',
      afterSummary: 'Phản hồi trong 15 giây · Tỷ lệ đặt lịch tư vấn tăng gấp 3,1 lần',
      accent: '#10B981',
      duration: 12,
      comparisons: [
        { label: 'Thời gian phản hồi tin nhắn đầu tiên', before: '4 giờ', after: '15 giây' },
        { label: 'Tỷ lệ khách để lại lịch hẹn', before: '9%', after: '28%' },
        { label: 'Chi phí trực ca mỗi tháng', before: '24 Triệu', after: '6 Triệu' },
      ],
    },
  },
  {
    id: 'step-by-step-recipe',
    name: 'Hướng Dẫn Quy Trình / SOP / Công Thức 4 Bước (Step-by-Step Progress SOP)',
    category: 'education',
    vs: 'Step-by-Step SOP Walkthrough',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'QUY TRÌNH CHUẨN SOP · 4 CHẶNG',
      title: 'Công Thức Viết Kịch Bản Video Giữ Chân 80%',
      subtitle: 'Áp dụng ngay cho mọi clip chia sẻ kiến thức từ 30 đến 60 giây',
      accent: '#2563EB',
      duration: 12,
      steps: [
        { step: 'BƯỚC 01', durationLabel: '0–3 GIÂY', title: 'Mở đầu bằng tình huống sát sườn', detail: 'Gọi đúng vấn đề khán giả đang loay hoay ngay câu nói đầu tiên.' },
        { step: 'BƯỚC 02', durationLabel: '3–15 GIÂY', title: 'Chỉ ra sai lầm ngốn thời gian', detail: 'Giải thích ngắn gọn vì sao cách làm cũ khiến họ tốn công gấp đôi.' },
        { step: 'BƯỚC 03', durationLabel: '15–45 GIÂY', title: 'Đưa giải pháp 3 bước làm được ngay', detail: 'Mỗi bước gắn với một thao tác cụ thể hoặc số liệu kiểm chứng thật.' },
        { step: 'BƯỚC 04', durationLabel: '45–60 GIÂY', title: 'Chốt lại bằng một lời mời rõ ràng', detail: 'Nhắc người xem lưu lại video để áp dụng ngay cho dự án tuần này.' },
      ],
    },
  },
  {
    id: 'news-breaking-digest',
    name: 'Điểm Tin Nhanh 60 Giây & Băng Chữ Ticker (Breaking News Digest)',
    category: 'documentary',
    vs: '60s Vertical Breaking News Ticker',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'ĐIỂM TIN NHANH 60 GIÂY',
      dateline: 'BẢN TIN SÁNG · CÔNG NGHỆ & KINH DOANH',
      title: '3 Chuyển Động Lớn Thay Đổi Cách Đội Ngũ Tinh Gọn Làm Việc',
      lead: 'Làn sóng công cụ mã nguồn mở chạy trực tiếp trên máy cá nhân giúp doanh nghiệp nhỏ cắt giảm mạnh chi phí thuê bao hàng tháng.',
      ticker: 'TIÊU ĐIỂM: Phần mềm mã nguồn mở chạy cục bộ lên ngôi năm 2026  •  Video ngắn 9:16 chiếm 68% hành trình khám phá sản phẩm mới  •  Doanh nghiệp ưu tiên tự chủ dữ liệu nội bộ',
      accent: '#DC2626',
      duration: 12,
      bullets: [
        { time: 'TIÊU ĐIỂM 01', text: 'Mô hình giọng nói tiếng Việt 48kHz chạy mượt ngay trên laptop không cần mạng' },
        { time: 'TIÊU ĐIỂM 02', text: 'Một nội dung gốc có thể tự động xuất ra 4 phong cách hình ảnh chỉ với 1 lệnh' },
        { time: 'TIÊU ĐIỂM 03', text: 'Chi phí sản xuất video giới thiệu sản phẩm giảm từ vài triệu xuống gần như 0 đồng' },
      ],
    },
  },
  {
    id: 'personal-brand-story',
    name: 'Kể Chuyện Nhân Hiệu / Hành Trình Founder 3 Hồi (3-Act Founder Story)',
    category: 'editorial',
    vs: 'Founder Journal 3-Act Story Card',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'NHẬT KÝ NGƯỜI SÁNG LẬP · 3 HỒI',
      author: 'Hành Trình Xây Xưởng Sản Phẩm Tự Chủ',
      title: 'Từ Đêm Trắng Cháy Tiến Độ Đến Hệ Thống Tự Vận Hành',
      subtitle: 'Ba bài học đắt giá sau 1.000 ngày rèn sản phẩm thực chiến',
      accent: '#D97706',
      duration: 12,
      acts: [
        { act: 'HỒI I · BIẾN CỐ', year: 'CHẶNG 01', heading: 'Ôm đồm thủ công và kiệt sức ở tháng thứ sáu', story: 'Mỗi video và báo cáo đều làm bằng tay khiến cả nhóm thức trắng mà vẫn trễ hẹn.' },
        { act: 'HỒI II · BƯỚC NGOẶT', year: 'CHẶNG 02', heading: 'Đóng gói mọi việc lặp lại thành quy trình tự động', story: 'Bất kỳ thao tác nào lặp lại quá ba lần đều được viết thành công cụ chạy một chạm.' },
        { act: 'HỒI III · BÀI HỌC', year: 'CHẶNG 03', heading: 'Tự do sáng tạo sinh ra từ kỷ luật hệ thống', story: 'Đội ngũ giữ quy mô gọn nhẹ nhưng sản lượng và độ chỉn chu tăng gấp bốn lần.' },
      ],
    },
  },
  {
    id: 'checklist-lead-magnet',
    name: 'Tặng Tài Liệu / Checklist Tích Xanh & Nhận Quà (Lead Magnet Checklist)',
    category: 'viral',
    vs: 'Interactive Checklist Lead Card',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'TÀI LIỆU THỰC CHIẾN MIỄN PHÍ',
      title: 'Checklist 4 Mục Kiểm Tra Trước Khi Xuất Video Ngắn',
      subtitle: 'Giúp video giữ trọn độ nét, âm thanh sạch và không bị giao diện che chữ',
      keyword: 'QUYTRINH',
      cta: 'BÌNH LUẬN "QUYTRINH" ĐỂ NHẬN TRỌN BỘ BIỂU MẪU MIỄN PHÍ',
      accent: '#16A34A',
      duration: 12,
      items: [
        { tag: 'MỤC 01', text: 'Câu mở đầu 3 giây đầu tiên đặt gọn trong vùng an toàn không bị che' },
        { tag: 'MỤC 02', text: 'Âm lượng giọng đọc chuẩn -14 LUFS, khử sạch tiếng rè và tiếng thở gắt' },
        { tag: 'MỤC 03', text: 'Chữ phụ đề tương phản cao, cỡ chữ từ 28px trở lên dễ đọc trên điện thoại' },
        { tag: 'MỤC 04', text: 'Khung kết thúc có đúng một lời kêu gọi hành động rõ ràng, dễ làm theo' },
      ],
    },
  },
  {
    id: 'realestate-roi-sheet',
    name: 'Bảng Phân Tích Dòng Tiền & Tiềm Năng BĐS (Real Estate ROI Deal Sheet)',
    category: 'realestate',
    vs: 'Property ROI & Cashflow Brief',
    webgl: false,
    vendor: [],
    defaultData: {
      kicker: 'PHÂN TÍCH DÒNG TIỀN BĐS · DEAL SHEET',
      location: 'TRỤC ĐÔ THỊ VEN SÔNG · TP.HCM',
      title: 'Căn Hộ 2 Phòng Ngủ Khai Thác Dòng Tiền Thuê Thực',
      subtitle: 'Tổng hợp vốn tự có, tỷ suất cho thuê ròng và biên độ tăng trưởng hạ tầng',
      accent: '#EAB308',
      duration: 12,
      metrics: [
        { label: 'VỊ TRÍ KẾT NỐI', value: '5 Phút → Q.1', note: 'Liền kề cầu huyết mạch & ga Metro', bar: 92 },
        { label: 'VỐN TỰ CÓ BAN ĐẦU', value: '2,4 Tỷ', note: 'Tương đương 35% giá trị tài sản', bar: 70 },
        { label: 'DÒNG TIỀN CHO THUÊ', value: '26 Tr/tháng', note: 'Tỷ suất khai thác ròng ~5,8%/năm', bar: 84 },
        { label: 'BIÊN ĐỘ TĂNG GIÁ', value: '+12–15%/năm', note: 'Động lực từ hạ tầng thương mại mới', bar: 88 },
      ],
      notes: [
        'Sổ hồng hoàn chỉnh, bàn giao nội thất cao cấp khai thác cho thuê ngay',
        'Tỷ lệ lấp đầy khách chuyên gia tại khu vực duy trì 92% xuyên suốt năm',
        'Lịch thanh toán giãn tiến độ giúp tối ưu tỷ suất sinh lời trên vốn tự có',
      ],
    },
  },
]);

const CATALOG_BY_ID = new Map(TEMPLATE_CATALOG.map((t) => [t.id, t]));

export function filterTemplates({ category = '', search = '' } = {}) {
  const catNorm = String(category ?? '').trim().toLowerCase();
  const searchNorm = normalizeViSearch(search);
  const tokens = searchNorm ? searchNorm.split(/\s+/).filter(Boolean) : [];

  return TEMPLATE_CATALOG.filter((tpl) => {
    if (catNorm && tpl.category.toLowerCase() !== catNorm) {
      return false;
    }
    if (tokens.length > 0) {
      const haystack = normalizeViSearch(`${tpl.id} ${tpl.name} ${tpl.category} ${tpl.vs}`);
      for (const tok of tokens) {
        if (!haystack.includes(tok)) return false;
      }
    }
    return true;
  });
}

export function mapBriefToTemplateData(templateId, brief = {}) {
  const spec = CATALOG_BY_ID.get(templateId);
  if (!spec) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown template "${templateId}" (valid: ${TEMPLATE_CATALOG.map((t) => t.id).join(', ')})`,
    );
  }
  const def = spec.defaultData;
  const out = {};

  // Carry over extra custom keys from brief (except raw points array handled below)
  for (const [k, v] of Object.entries(brief || {})) {
    if (k === 'points' || v === undefined) continue;
    out[k] = v;
  }

  if (brief.title) out.title = String(brief.title);
  if (brief.kicker) out.kicker = String(brief.kicker);
  if (brief.accent) out.accent = String(brief.accent);
  if (brief.duration !== undefined && Number.isFinite(Number(brief.duration)) && Number(brief.duration) > 0) {
    out.duration = Number(brief.duration);
  }
  if (brief.subtitle) {
    out.subtitle = String(brief.subtitle);
    if ('footer' in def && !brief.footer) out.footer = String(brief.subtitle);
    if ('caption' in def && !brief.caption) out.caption = String(brief.subtitle);
    if ('lead' in def && !brief.lead) out.lead = String(brief.subtitle);
  }

  const points = parsePointsInput(brief.points);
  if (points.length === 0) {
    return out;
  }

  switch (templateId) {
    case 'papercut-reel': {
      const base = def.slides || [];
      out.slides = points.map((pt, i) => ({
        badge: base[i]?.badge || `BƯỚC 0${i + 1}`,
        heading: pt,
        detail: brief.subtitle || base[i]?.detail || `Trọng tâm triển khai chặng 0${i + 1}.`,
      }));
      break;
    }
    case 'vox-collage': {
      const base = def.cards || [];
      out.cards = points.map((pt, i) => ({
        tag: base[i]?.tag || `ĐIỂM CHÍNH #${i + 1}`,
        stat: base[i]?.stat || `0${i + 1}`,
        text: pt,
      }));
      break;
    }
    case 'comic-hype': {
      const base = def.panels || [];
      const booms = ['CHÚ Ý!', 'BÙM!!', 'ĐỈNH!', 'CHỐT!'];
      out.panels = points.map((pt, i) => ({
        boom: base[i]?.boom || booms[i % booms.length],
        line: pt,
      }));
      break;
    }
    case 'rough-whiteboard': {
      const base = def.steps || [];
      out.steps = points.map((pt, i) => ({
        label: `${i + 1}. ${pt}`,
        note: base[i]?.note || brief.subtitle || `Bước thực thi 0${i + 1}`,
      }));
      break;
    }
    case 'mindmap-pan': {
      const base = def.branches || [];
      if (brief.kicker && !brief.root) out.root = String(brief.kicker);
      out.branches = points.map((pt, i) => ({
        title: pt,
        leaf: base[i]?.leaf || `Nhánh 0${i + 1}`,
      }));
      break;
    }
    case 'option-compare': {
      const base = def.rows || [];
      out.rows = points.map((pt, i) => ({
        name: pt,
        sub: base[i]?.sub || (i === points.length - 1 ? 'Lựa chọn tối ưu hiệu suất' : `Tiêu chí đối chiếu 0${i + 1}`),
        price: base[i]?.price || `#0${i + 1}`,
        tag: base[i]?.tag || (i === points.length - 1 ? 'Khuyên dùng' : 'Đối chiếu'),
        winner: i === points.length - 1,
      }));
      break;
    }
    case 'kurzgesagt-science': {
      const palette = ['#2563EB', '#F59E0B', '#10B981', '#EC4899', '#8B5CF6'];
      const base = def.nodes || [];
      out.nodes = points.map((pt, i) => ({
        name: pt,
        color: base[i]?.color || palette[i % palette.length],
        r: base[i]?.r || 62,
      }));
      break;
    }
    case 'isometric-keynote': {
      out.deviceBullets = [...points];
      break;
    }
    case 'elevated-editorial': {
      const base = def.beats || [];
      out.beats = points.map((pt, i) => ({
        theme: i % 2 === 0 ? 'light' : 'dark',
        tag: `PHẦN 0${i + 1}`,
        heading: pt,
        body: base[i]?.body || brief.subtitle || `Luận điểm cốt lõi số 0${i + 1}.`,
      }));
      break;
    }
    case 'bilingual-edu': {
      const base = def.phrases || [];
      out.phrases = points.map((pt, i) => ({
        en: pt,
        ipa: base[i]?.ipa || `MỤC 0${i + 1}`,
        vi: base[i]?.vi || brief.subtitle || '',
      }));
      break;
    }
    case 'viral-skits': {
      out.messages = points.map((pt, i) => ({
        side: i % 2 === 0 ? 'left' : 'right',
        sender: i % 2 === 0 ? 'Tình huống' : 'Giải pháp',
        text: pt,
      }));
      break;
    }
    case 'bds-map-3d': {
      const base = def.stops || [];
      out.stops = points.map((pt, i) => ({
        name: pt,
        km: Number((i * 0.8).toFixed(1)),
        min: 1 + i * 2,
        note: base[i]?.note || brief.subtitle || `Điểm kết nối 0${i + 1}`,
      }));
      break;
    }
    case 'glb-showcase': {
      out.bullets = [...points];
      break;
    }
    case 'fnb-menu-promo': {
      const base = def.items || [];
      out.items = points.map((pt, i) => ({
        name: pt,
        desc: base[i]?.desc || 'Chế biến tươi mới trong ngày, giữ trọn hương vị',
        price: base[i]?.price || `${39 + i * 10}.000đ`,
        badge: i === 0 ? 'BEST-SELLER' : `MÓN 0${i + 1}`,
      }));
      break;
    }
    case 'saas-feature-bento': {
      const base = def.cards || [];
      out.cards = points.map((pt, i) => ({
        tag: `TÍNH NĂNG 0${i + 1}`,
        title: pt,
        desc: base[i]?.desc || 'Triển khai gọn nhẹ, vận hành ổn định trên hạ tầng sẵn có',
        stat: base[i]?.stat || `MỤC 0${i + 1}`,
      }));
      break;
    }
    case 'finance-ticker-chart': {
      const base = def.tickers || [];
      out.tickers = points.map((pt, i) => ({
        symbol: base[i]?.symbol || `CHỈ SỐ 0${i + 1}`,
        name: pt,
        price: base[i]?.price || `${1250 + i * 25}`,
        change: base[i]?.change || `+${(1.2 + i * 0.4).toFixed(2).replace('.', ',')}%`,
        up: base[i]?.up ?? true,
      }));
      break;
    }
    case 'paper-arxiv-walkthrough': {
      const base = def.sections || [];
      const stageLabels = ['01 · VẤN ĐỀ', '02 · PHƯƠNG PHÁP', '03 · KẾT QUẢ THỰC NGHIỆM', '04 · ỨNG DỤNG'];
      out.sections = points.map((pt, i) => ({
        stage: stageLabels[i] || `0${i + 1} · LUẬN ĐIỂM`,
        heading: pt,
        detail: base[i]?.detail || brief.subtitle || 'Kiểm chứng định lượng rõ ràng, tái lập được ngay.',
        metric: base[i]?.metric || `MỐC 0${i + 1}`,
      }));
      break;
    }
    case 'ecommerce-flash-sale': {
      out.perks = [...points];
      break;
    }
    case 'podcast-quote-audiogram': {
      out.highlights = [...points];
      if (!brief.quote) {
        out.quote = points.join(' · ');
      }
      break;
    }
    case 'before-after-case': {
      const base = def.comparisons || [];
      out.comparisons = points.map((pt, i) => ({
        label: pt,
        before: base[i]?.before || 'Thủ công chậm',
        after: base[i]?.after || 'Tối ưu vượt trội',
      }));
      break;
    }
    case 'step-by-step-recipe': {
      const base = def.steps || [];
      out.steps = points.map((pt, i) => ({
        step: `BƯỚC 0${i + 1}`,
        durationLabel: base[i]?.durationLabel || `CHẶNG 0${i + 1}`,
        title: pt,
        detail: base[i]?.detail || brief.subtitle || `Thực hiện chuẩn xác bước 0${i + 1}.`,
      }));
      break;
    }
    case 'news-breaking-digest': {
      out.bullets = points.map((pt, i) => ({
        time: `TIÊU ĐIỂM 0${i + 1}`,
        text: pt,
      }));
      if (!brief.ticker) {
        out.ticker = `ĐIỂM TIN: ${points.join('  •  ')}`;
      }
      break;
    }
    case 'personal-brand-story': {
      const base = def.acts || [];
      const actNames = ['HỒI I · BIẾN CỐ', 'HỒI II · BƯỚC NGOẶT', 'HỒI III · BÀI HỌC', 'HỒI IV · ĐÚC KẾT'];
      out.acts = points.map((pt, i) => ({
        act: actNames[i] || `HỒI 0${i + 1}`,
        year: base[i]?.year || `CHẶNG 0${i + 1}`,
        heading: pt,
        story: base[i]?.story || brief.subtitle || `Dấu mốc chuyển mình quan trọng ở chặng 0${i + 1}.`,
      }));
      break;
    }
    case 'checklist-lead-magnet': {
      out.items = points.map((pt, i) => ({
        tag: `MỤC 0${i + 1}`,
        text: pt,
      }));
      break;
    }
    case 'realestate-roi-sheet': {
      out.notes = [...points];
      break;
    }
    default:
      break;
  }

  return out;
}

// ============================================================================
// Core 13 Template HTML Generators
// ============================================================================

function renderPapercutHtml(data) {
  const slides = Array.isArray(data.slides) && data.slides.length ? data.slides : CATALOG_BY_ID.get('papercut-reel').defaultData.slides;
  const dur = Number(data.duration) || 12;
  const payload = safeJsonEmbed({ slides, dur, accent: data.accent || '#E11D48' });
  const hiddenStepsMarkup = slides
    .map((s) => `<li><strong>${esc(s.badge)}</strong> — ${esc(s.heading)}: ${esc(s.detail)}</li>`)
    .join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#F5EFE6;color:#1E1B18;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;overflow:hidden;background:#F3ECE1}
.paper-layer{position:absolute;left:-80px;right:-80px;border-radius:50% 50% 0 0 / 120px 120px 0 0;box-shadow:0 -26px 55px rgba(28,25,23,0.22)}
#l1{bottom:0;height:860px;background:#E8D8C3}
#l2{bottom:0;height:660px;background:#D4B895}
#l3{bottom:0;height:460px;background:#1E293B}
#sun{position:absolute;top:520px;left:50%;width:280px;height:280px;margin-left:-140px;border-radius:50%;background:${esc(data.accent || '#E11D48')};box-shadow:0 24px 60px rgba(225,29,72,0.35),inset -18px -18px 0 rgba(0,0,0,0.12)}
#hud{position:absolute;top:190px;left:64px;right:150px;z-index:20}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:#1E1B18;color:#FDE047;font-size:21px;font-weight:900;letter-spacing:.12em;margin-bottom:14px}
h1{font-family:Georgia,serif;font-style:italic;font-size:60px;line-height:1.08;color:#1E1B18}
.pills{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
.pill{padding:6px 14px;border-radius:999px;border:2px solid #1E1B18;background:rgba(255,253,249,0.82);font-size:19px;font-weight:800}
.pill.on{background:#1E1B18;color:#FDE047}
#card{position:absolute;left:64px;right:150px;bottom:420px;z-index:25;background:#FFFDF9;border:4px solid #1E1B18;border-radius:30px;padding:34px 36px;box-shadow:14px 16px 0 rgba(30,27,24,0.92)}
.c-badge{display:inline-block;padding:6px 16px;border-radius:999px;background:${esc(data.accent || '#E11D48')};color:#fff;font-size:20px;font-weight:900;letter-spacing:.08em;margin-bottom:14px}
#c-head{font-size:42px;font-weight:900;line-height:1.16;margin-bottom:12px}
#c-body{font-size:27px;line-height:1.38;color:#44403C;font-weight:600}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
</style></head><body><div id="stage">
<div id="sun"></div><div class="paper-layer" id="l1"></div><div class="paper-layer" id="l2"></div><div class="paper-layer" id="l3"></div>
<div id="hud"><div class="kicker">${esc(data.kicker)}</div><h1>${esc(data.title)}</h1><div class="pills" id="pills">${slides.map((s, i) => `<span class="pill" data-idx="${i}">0${i + 1}</span>`).join('')}</div></div>
<div id="card"><div class="c-badge" id="c-badge"></div><div id="c-head"></div><div id="c-body"></div></div>
<ul class="sr-only">${hiddenStepsMarkup}</ul>
</div><script>
const D=${payload};window.ready=false;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const sun=document.getElementById('sun'),l1=document.getElementById('l1'),l2=document.getElementById('l2'),l3=document.getElementById('l3');
const cb=document.getElementById('c-badge'),ch=document.getElementById('c-head'),cd=document.getElementById('c-body'),card=document.getElementById('card');
const pills=[...document.querySelectorAll('#pills .pill')];
function __render(t){
  const time=clamp(Number(t)||0,0,D.dur),p=time/D.dur;
  sun.style.transform='translateY('+(-140*p+Math.sin(time*2)*14).toFixed(1)+'px) scale('+(0.9+0.25*p).toFixed(3)+')';
  l1.style.transform='translateY('+(45*Math.sin(p*Math.PI)).toFixed(1)+'px) rotate('+(1.5*Math.sin(p*Math.PI*2)).toFixed(2)+'deg)';
  l2.style.transform='translateY('+(-35*Math.sin(p*Math.PI)).toFixed(1)+'px) rotate('+(-1.8*Math.sin(p*Math.PI*2)).toFixed(2)+'deg)';
  l3.style.transform='translateY('+(22*Math.cos(p*Math.PI)).toFixed(1)+'px)';
  const idx=Math.min(D.slides.length-1,Math.floor(p*D.slides.length));
  const localP=(p*D.slides.length)-idx;
  const s=D.slides[idx];
  cb.textContent=s.badge||('BƯỚC 0'+(idx+1));ch.textContent=s.heading||'';cd.textContent=s.detail||'';
  pills.forEach((el,i)=>el.classList.toggle('on',i===idx));
  const pop=clamp(localP/0.18,0,1);const ease=1-Math.pow(1-pop,3);
  card.style.transform='translateY('+((1-ease)*36).toFixed(1)+'px) rotate('+((idx%2===0?-1.2:1.2)*(1-ease)).toFixed(2)+'deg)';
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderVoxCollageHtml(data) {
  const cards = Array.isArray(data.cards) && data.cards.length ? data.cards : CATALOG_BY_ID.get('vox-collage').defaultData.cards;
  const dur = Number(data.duration) || 12;
  const payload = safeJsonEmbed({ cards, dur, accent: data.accent || '#FACC15' });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#EFECE4;color:#111827;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:185px 64px 405px;display:flex;flex-direction:column;justify-content:space-between;background-image:radial-gradient(rgba(17,24,39,0.14) 1.5px,transparent 1.5px);background-size:20px 20px}
.kicker{display:inline-block;background:#111827;color:#FACC15;font-size:22px;font-weight:900;letter-spacing:.14em;padding:9px 22px;margin-bottom:16px}
h1{font-family:Georgia,serif;font-size:58px;font-weight:900;line-height:1.08;background:linear-gradient(180deg,transparent 58%,${esc(data.accent || '#FACC15')} 58%,${esc(data.accent || '#FACC15')} 92%,transparent 92%);display:inline}
.stack{display:flex;flex-direction:column;gap:22px;margin-top:24px}
.clip{background:#FFFDF7;border:4px solid #111827;padding:26px 28px;box-shadow:12px 12px 0 #111827;display:grid;grid-template-columns:200px 1fr;gap:22px;align-items:center}
.stat{background:#111827;color:${esc(data.accent || '#FACC15')};font-size:48px;font-weight:900;text-align:center;padding:20px 10px;letter-spacing:-.02em}
.tag{font-size:19px;font-weight:900;color:#DC2626;letter-spacing:.1em;margin-bottom:6px}
.txt{font-size:28px;font-weight:700;line-height:1.3}
.foot{background:#111827;color:#fff;padding:18px 26px;font-size:24px;font-weight:800;text-align:center;letter-spacing:.04em}
</style></head><body><div id="stage">
<div><div class="kicker">${esc(data.kicker)}</div><br/><h1>${esc(data.title)}</h1></div>
<div class="stack" id="stack">${cards
    .map(
      (c) => `<div class="clip"><div class="stat">${esc(c.stat)}</div><div><div class="tag">${esc(c.tag)}</div><div class="txt">${esc(c.text)}</div></div></div>`,
    )
    .join('')}</div>
<div class="foot">${esc(data.subtitle)}</div>
</div><script>
const D=${payload};window.ready=false;
const els=[...document.querySelectorAll('#stack .clip')];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function __render(t){
  const time=clamp(Number(t)||0,0,D.dur);
  els.forEach((el,i)=>{
    const st=0.35+i*(D.dur*0.24);const p=clamp((time-st)/0.72,0,1);const e=1-Math.pow(1-p,3);
    const rot=(i%2===0?-1.8:1.6)*(0.35+0.65*(1-e));
    el.style.opacity=e.toFixed(3);
    el.style.transform='translateX('+((i%2===0?-1:1)*(1-e)*120).toFixed(1)+'px) rotate('+rot.toFixed(2)+'deg)';
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderComicHypeHtml(data) {
  const panels = Array.isArray(data.panels) && data.panels.length ? data.panels : CATALOG_BY_ID.get('comic-hype').defaultData.panels;
  const dur = Number(data.duration) || 10;
  const payload = safeJsonEmbed({ panels, dur, accent: data.accent || '#F97316' });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#FACC15;color:#0F172A;font-family:-apple-system,BlinkMacSystemFont,"Impact","Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:185px 64px 405px;display:flex;flex-direction:column;justify-content:space-between;background:repeating-conic-gradient(from 0deg at 50% 45%,#FACC15 0deg 12deg,#FDE047 12deg 24deg)}
.kicker{display:inline-block;background:#0F172A;color:#FFFFFF;font-size:24px;font-weight:900;padding:10px 24px;border:5px solid #0F172A;box-shadow:8px 8px 0 #EF4444;margin-bottom:16px}
h1{font-size:64px;font-weight:900;line-height:1.05;color:#FFFFFF;-webkit-text-stroke:3px #0F172A;text-shadow:8px 8px 0 #0F172A}
#panel{background:#FFFFFF;border:8px solid #0F172A;border-radius:28px;padding:42px 38px;box-shadow:18px 18px 0 #0F172A;text-align:center}
#boom{display:inline-block;background:#EF4444;color:#FEF08A;font-size:70px;font-weight:900;padding:14px 36px;border:6px solid #0F172A;transform:rotate(-5deg);box-shadow:10px 10px 0 #0F172A;margin-bottom:26px}
#line{font-size:42px;font-weight:900;line-height:1.22;color:#0F172A}
.mini-strip{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.mini-chip{background:#FFF;border:4px solid #0F172A;border-radius:14px;padding:8px 16px;font-size:20px;font-weight:900;box-shadow:5px 5px 0 #0F172A}
.mini-chip.active{background:#EF4444;color:#FEF08A}
.foot{background:#0F172A;color:#FACC15;padding:18px 28px;border-radius:16px;font-size:25px;font-weight:900;text-align:center}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
</style></head><body><div id="stage">
<div><div class="kicker">${esc(data.kicker)}</div><h1>${esc(data.title)}</h1></div>
<div id="panel"><div id="boom"></div><div id="line"></div></div>
<div class="mini-strip" id="strip">${panels.map((p, i) => `<span class="mini-chip" data-i="${i}">#${i + 1} ${esc(p.boom)}</span>`).join('')}</div>
<div class="foot">${esc(data.subtitle)}</div>
<ul class="sr-only">${panels.map((p) => `<li>${esc(p.boom)}: ${esc(p.line)}</li>`).join('')}</ul>
</div><script>
const D=${payload};window.ready=false;
const boom=document.getElementById('boom'),line=document.getElementById('line'),panel=document.getElementById('panel');
const chips=[...document.querySelectorAll('#strip .mini-chip')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  const idx=Math.min(D.panels.length-1,Math.floor(p*D.panels.length));
  const lp=(p*D.panels.length)-idx;
  const it=D.panels[idx];
  boom.textContent=it.boom;line.textContent=it.line;
  chips.forEach((c,i)=>c.classList.toggle('active',i===idx));
  const bounce=lp<0.2?0.75+0.32*(lp/0.2):1.07-0.07*Math.min(1,(lp-0.2)/0.25);
  panel.style.transform='scale('+bounce.toFixed(3)+') rotate('+(idx%2===0?-1.5:1.5)+'deg)';
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderRoughWhiteboardHtml(data) {
  const steps = Array.isArray(data.steps) && data.steps.length ? data.steps : CATALOG_BY_ID.get('rough-whiteboard').defaultData.steps;
  const dur = Number(data.duration) || 12;
  const payload = safeJsonEmbed({ steps, dur, accent: data.accent || '#1D4ED8' });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#FAF8F2;color:#0F172A;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:185px 64px 405px;display:flex;flex-direction:column;justify-content:space-between;background-image:radial-gradient(rgba(15,23,42,0.08) 1.3px,transparent 1.3px);background-size:26px 26px}
.kicker{display:inline-block;background:#0F172A;color:#FACC15;font-size:21px;font-weight:900;letter-spacing:.12em;padding:8px 20px;border-radius:999px;margin-bottom:14px}
h1{font-family:Georgia,serif;font-style:italic;font-size:56px;line-height:1.08}
#rc{width:952px;height:860px;display:block}
.foot{background:#0F172A;color:#fff;border-radius:20px;padding:18px 28px;font-size:24px;font-weight:800;text-align:center}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
</style></head><body><div id="stage">
<div><div class="kicker">${esc(data.kicker)}</div><h1>${esc(data.title)}</h1></div>
<canvas id="rc" width="952" height="860"></canvas>
<div class="foot">${esc(data.subtitle)}</div>
<ol class="sr-only">${steps.map((s) => `<li>${esc(s.label)} — ${esc(s.note)}</li>`).join('')}</ol>
</div><script src="./rough.min.js"></script><script>
const D=${payload};window.ready=false;
const canvas=document.getElementById('rc'),ctx=canvas.getContext('2d');
const rc=typeof rough!=='undefined'?rough.canvas(canvas):null;
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  ctx.clearRect(0,0,952,860);
  const cols=['#1D4ED8','#059669','#D97706','#7C3AED'];
  const n=Math.max(1,D.steps.length);
  const slotH=Math.min(260,Math.floor(820/n));
  const boxH=Math.max(135,slotH-48);
  D.steps.forEach((st,i)=>{
    const start=i*(0.72/n);
    const pr=Math.max(0,Math.min(1,(p-start)/0.22));
    if(pr<=0)return;
    const y=24+i*slotH;
    ctx.save();ctx.globalAlpha=pr;
    if(rc){
      rc.rectangle(24,y,904,boxH,{stroke:cols[i%cols.length],strokeWidth:4,fill:'#FFFFFF',fillStyle:'solid',roughness:1.8,seed:10+i});
      if(i<n-1&&pr>0.6){
        rc.line(476,y+boxH+4,476,y+slotH-6,{stroke:'#0F172A',strokeWidth:4,roughness:1.4,seed:40+i});
      }
    }else{
      ctx.fillStyle='#FFFFFF';ctx.strokeStyle=cols[i%cols.length];ctx.lineWidth=4;ctx.fillRect(24,y,904,boxH);ctx.strokeRect(24,y,904,boxH);
    }
    ctx.fillStyle=cols[i%cols.length];ctx.font='900 34px -apple-system,sans-serif';ctx.fillText(String(st.label||'').slice(0,46),56,y+Math.round(boxH*0.46));
    ctx.fillStyle='#334155';ctx.font='600 25px -apple-system,sans-serif';ctx.fillText(String(st.note||'').slice(0,58),56,y+Math.round(boxH*0.78));
    ctx.restore();
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderElevatedEditorialHtml(data) {
  const beats = Array.isArray(data.beats) && data.beats.length ? data.beats : CATALOG_BY_ID.get('elevated-editorial').defaultData.beats;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#2563EB';
  const payload = safeJsonEmbed({ beats, dur, accent });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:180px 68px 405px;display:flex;flex-direction:column;justify-content:space-between;transition:background-color .18s ease,color .18s ease}
#stage.light{background-color:#F7F4ED;color:#0F172A;background-image:radial-gradient(rgba(15,23,42,0.13) 1.5px,transparent 1.5px);background-size:24px 24px}
#stage.dark{background-color:#0B1120;color:#F8FAFC;background-image:radial-gradient(rgba(148,163,184,0.18) 1.5px,transparent 1.5px);background-size:24px 24px}
.prog-track{width:100%;height:8px;border-radius:999px;background:rgba(148,163,184,0.28);overflow:hidden;margin-bottom:22px}
#prog-bar{height:100%;width:0%;background:${esc(accent)};border-radius:999px}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:${esc(accent)};color:#FFFFFF;font-size:20px;font-weight:900;letter-spacing:.14em;margin-bottom:14px}
h1{font-family:Georgia,serif;font-style:italic;font-size:58px;line-height:1.08}
#hero-card{border-radius:30px;padding:38px 40px;border:2.5px solid currentColor;box-shadow:0 24px 55px rgba(0,0,0,0.14)}
#stage.light #hero-card{background:#FFFFFF;border-color:#0F172A}
#stage.dark #hero-card{background:#111C33;border-color:#38BDF8}
.b-tag{font-size:20px;font-weight:900;letter-spacing:.14em;color:${esc(accent)};margin-bottom:12px}
#stage.dark .b-tag{color:#7DD3FC}
#b-head{font-family:Georgia,serif;font-size:44px;font-weight:700;line-height:1.18;margin-bottom:14px}
#b-body{font-size:26px;line-height:1.42;opacity:.86;font-weight:500}
.beat-list{display:flex;flex-direction:column;gap:14px}
.beat-row{display:flex;align-items:center;gap:18px;padding:18px 22px;border-radius:20px;border:2px solid rgba(148,163,184,0.32);opacity:.58}
.beat-row.active{opacity:1;border-color:${esc(accent)};background:rgba(37,99,235,0.1)}
.beat-idx{width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:20px;background:${esc(accent)};color:#fff;flex-shrink:0}
.beat-txt{font-size:25px;font-weight:800;line-height:1.28}
.foot{font-size:22px;font-weight:700;letter-spacing:.04em;opacity:.8;text-align:center}
</style></head><body><div id="stage" class="light">
<div>
  <div class="prog-track"><div id="prog-bar"></div></div>
  <div class="kicker">${esc(data.kicker)}</div>
  <h1>${esc(data.title)}</h1>
</div>
<div id="hero-card">
  <div class="b-tag" id="b-tag"></div>
  <div id="b-head"></div>
  <div id="b-body"></div>
</div>
<div class="beat-list" id="beat-list">${beats
    .map(
      (b, i) => `<div class="beat-row" data-i="${i}"><div class="beat-idx">0${i + 1}</div><div class="beat-txt">${esc(b.heading)}</div></div>`,
    )
    .join('')}</div>
<div class="foot">${esc(data.subtitle || 'Editorial Motion · Sáng ↔ Tối tương phản cao')}</div>
</div><script>
const D=${payload};window.ready=false;
const stage=document.getElementById('stage'),bar=document.getElementById('prog-bar');
const bTag=document.getElementById('b-tag'),bHead=document.getElementById('b-head'),bBody=document.getElementById('b-body'),hero=document.getElementById('hero-card');
const rows=[...document.querySelectorAll('#beat-list .beat-row')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  bar.style.width=(p*100).toFixed(1)+'%';
  const idx=Math.min(D.beats.length-1,Math.floor(p*D.beats.length));
  const lp=(p*D.beats.length)-idx;
  const beat=D.beats[idx];
  stage.className=beat.theme==='dark'?'dark':'light';
  bTag.textContent=beat.tag||('PHẦN 0'+(idx+1));
  bHead.textContent=beat.heading||'';
  bBody.textContent=beat.body||'';
  const e=1-Math.pow(1-Math.min(1,lp/0.22),3);
  hero.style.transform='translateY('+((1-e)*26).toFixed(1)+'px) scale('+(0.97+0.03*e).toFixed(3)+')';
  rows.forEach((r,i)=>r.classList.toggle('active',i===idx));
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderIsometricKeynoteHtml(data) {
  const dur = Number(data.duration) || 12;
  const bullets = Array.isArray(data.deviceBullets) && data.deviceBullets.length
    ? data.deviceBullets
    : ['VieNeu 48kHz', 'MapLibre 3D', '25 MIT Templates', 'Master 0 Rè'];
  const payload = safeJsonEmbed({
    dur,
    title: data.title || 'Ra Mắt Sản Phẩm Chuẩn Keynote',
    subtitle: data.subtitle || 'Three.js WebGL 30fps',
    metricLabel: data.metricLabel || 'TĂNG TRƯỞNG LƯỢT XEM',
    metricTarget: Number(data.metricTarget) || 100000,
    metricUnit: data.metricUnit || 'LƯỢT XEM',
    deviceTitle: data.deviceTitle || 'REELS STUDIO V4',
    deviceBullets: bullets,
  });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#060B18;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;overflow:hidden}
canvas#gl{position:absolute;inset:0;width:1080px;height:1920px;display:block}
#hud{position:absolute;top:185px;left:64px;right:150px;z-index:20}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:rgba(56,189,248,.16);border:1.5px solid rgba(56,189,248,.45);color:#7DD3FC;font-size:21px;font-weight:800;letter-spacing:.13em;margin-bottom:14px}
h1{font-family:Georgia,serif;font-style:italic;font-size:60px;line-height:1.08;color:#fff}
.sub{margin-top:10px;font-size:25px;color:#CBD5E1;font-weight:600}
#panel{position:absolute;left:64px;right:150px;bottom:410px;z-index:25;background:rgba(11,20,40,.88);border:1.5px solid rgba(96,165,250,.4);border-radius:26px;padding:24px 30px;backdrop-filter:blur(16px)}
.ml{font-size:19px;font-weight:800;color:#93C5FD;letter-spacing:.1em}
.mv{font-size:56px;font-weight:900;color:#38BDF8;font-variant-numeric:tabular-nums}.mv span{font-size:28px;color:#FACC15;margin-left:8px}
.b-grid{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
.b-chip{padding:7px 14px;border-radius:12px;background:rgba(30,41,59,.88);border:1px solid rgba(125,211,252,.35);font-size:20px;font-weight:700;color:#E2E8F0}
</style></head><body><div id="stage">
<canvas id="gl" width="1080" height="1920"></canvas>
<div id="hud"><div class="kicker">${esc(data.kicker)}</div><h1>${esc(data.title)}</h1><div class="sub">${esc(data.subtitle)}</div></div>
<div id="panel"><div class="ml">${esc(data.metricLabel || 'TĂNG TRƯỞNG')}</div><div class="mv" id="mv">0<span>${esc(data.metricUnit || 'LƯỢT XEM')}</span></div><div class="b-grid">${bullets.map((b) => `<span class="b-chip">${esc(b)}</span>`).join('')}</div></div>
</div><script type="module">
import * as THREE from './three.module.min.js';
const D=${payload};window.ready=false;
const renderer=new THREE.WebGLRenderer({canvas:document.getElementById('gl'),antialias:true,preserveDrawingBuffer:true});
renderer.setSize(1080,1920,false);
const scene=new THREE.Scene();scene.background=new THREE.Color(0x060B18);
const cam=new THREE.PerspectiveCamera(35,1080/1920,0.1,100);
scene.add(new THREE.AmbientLight(0x93C5FD,0.8));
const dl=new THREE.DirectionalLight(0xFFFFFF,2.0);dl.position.set(8,14,10);scene.add(dl);
const grp=new THREE.Group();scene.add(grp);
const cols=[0x2563EB,0x0EA5E9,0x10B981,0xF59E0B];
[[-2.4,-2.2,2.1],[2.4,-2.2,2.8],[-2.4,2.2,2.3],[2.4,2.2,3.2]].forEach(([x,z,h],i)=>{
  const m=new THREE.Mesh(new THREE.BoxGeometry(1.3,h,1.3),new THREE.MeshStandardMaterial({color:cols[i],emissive:cols[i],emissiveIntensity:0.35,roughness:0.25}));
  m.position.set(x,h/2,z);grp.add(m);
});
const phone=new THREE.Mesh(new THREE.BoxGeometry(1.9,3.3,0.18),new THREE.MeshStandardMaterial({color:0x1E293B,metalness:0.8,roughness:0.2}));
phone.position.set(0,2.4,0);grp.add(phone);
const ring=new THREE.Mesh(new THREE.TorusGeometry(2.5,0.05,16,80),new THREE.MeshStandardMaterial({color:0x38BDF8,emissive:0x38BDF8,emissiveIntensity:1.3}));
ring.rotation.x=Math.PI*0.42;phone.add(ring);
const mv=document.getElementById('mv');
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  const a=0.7+p*Math.PI*1.1;cam.position.set(Math.cos(a)*13.5,8.4,Math.sin(a)*13.5);cam.lookAt(0,1.6,0);
  phone.rotation.y=time*0.8;ring.rotation.z=time*1.4;
  const val=Math.round(D.metricTarget*Math.pow(p,1.4));
  mv.textContent=(val>=1000?(val/1000).toFixed(1).replace('.',',')+'K':String(val));
  const sp=document.createElement('span');sp.textContent=D.metricUnit;mv.appendChild(sp);
  renderer.render(scene,cam);
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderGenericStructuredHtml(templateId, data) {
  const dur = Number(data.duration) || 12;
  const dark = ['kurzgesagt-science', 'bds-map-3d', 'viral-skits'].includes(templateId);
  const accent = data.accent || '#38BDF8';
  const items = data.rows || data.branches || data.beats || data.phrases || data.messages || data.nodes || data.stops || [];
  const payload = safeJsonEmbed({ templateId, dur, accent, items, data });
  const staticItemsHtml = items
    .map((it) => {
      const cls = `item${it.winner ? ' win' : ''}${it.side === 'right' ? ' right' : it.side === 'left' ? ' left' : ''}`;
      const title = it.name || it.title || it.heading || it.en || it.sender || '';
      const badge = it.price || it.tag || it.leaf || it.ipa || (it.km !== undefined ? `${it.km} km` : '');
      const sub = it.sub || it.body || it.vi || it.text || it.note || '';
      return `<div class="${cls}"><div class="it-top"><div class="it-t">${esc(title)}</div>${badge ? `<div class="it-b">${esc(String(badge))}</div>` : ''}</div>${sub ? `<div class="it-s">${esc(String(sub))}</div>` : ''}</div>`;
    })
    .join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:${dark ? '#090E21' : '#F6F2E9'};color:${dark ? '#F8FAFC' : '#0F172A'};font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:185px 64px 405px;display:flex;flex-direction:column;justify-content:space-between;background-image:radial-gradient(${dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.08)'} 1.4px,transparent 1.4px);background-size:26px 26px}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:${dark ? 'rgba(56,189,248,0.18)' : '#0F172A'};color:${dark ? '#7DD3FC' : '#FACC15'};font-size:21px;font-weight:900;letter-spacing:.12em;margin-bottom:14px}
h1{font-family:Georgia,serif;font-style:italic;font-size:56px;line-height:1.08}
#list{display:flex;flex-direction:column;gap:18px;width:100%}
.item{background:${dark ? 'rgba(15,23,42,0.9)' : '#FFFFFF'};border:3px solid ${dark ? 'rgba(148,163,184,0.28)' : '#E2E8F0'};border-radius:24px;padding:24px 28px;box-shadow:0 16px 36px rgba(0,0,0,${dark ? '0.35' : '0.08'})}
.item.win{background:linear-gradient(135deg,#0B1936,#172554);border-color:#38BDF8;color:#FFFFFF}
.item.right{margin-left:90px;background:#065F46;border-color:#34D399;color:#ECFDF5}
.item.left{margin-right:90px;background:#1E293B;border-color:#475569;color:#F8FAFC}
.it-top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:6px}
.it-t{font-size:31px;font-weight:900}
.it-b{font-size:20px;font-weight:800;padding:6px 14px;border-radius:999px;background:${esc(accent)};color:#0F172A;flex-shrink:0}
.it-s{font-size:24px;opacity:0.86;font-weight:600;line-height:1.35}
.foot{background:${dark ? 'rgba(30,41,59,0.9)' : '#0F172A'};color:#F8FAFC;border-radius:20px;padding:18px 28px;font-size:24px;font-weight:800;text-align:center}
</style></head><body><div id="stage">
<div><div class="kicker">${esc(data.kicker || templateId.toUpperCase())}</div><h1>${esc(data.title || templateId)}</h1></div>
<div id="list">${staticItemsHtml}</div>
<div class="foot">${esc(data.footer || data.caption || data.subtitle || `Reels Studio v${VERSION} · MIT Template`)}</div>
</div><script>
const D=${payload};window.ready=false;
const els=[...document.querySelectorAll('#list .item')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0));
  els.forEach((el,i)=>{
    const st=0.3+i*(D.dur*0.68/Math.max(1,els.length));
    const p=Math.max(0,Math.min(1,(time-st)/0.65));const e=1-Math.pow(1-p,3);
    el.style.opacity=e.toFixed(3);
    el.style.transform='translateY('+((1-e)*32).toFixed(1)+'px) scale('+(0.96+0.04*e).toFixed(3)+')';
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderGlbShowcaseHtml(data) {
  const dur = Number(data.duration) || 10;
  const bullets = Array.isArray(data.bullets) ? data.bullets : [];
  const payload = safeJsonEmbed({
    dur,
    glbFile: data.glbFile || null,
    accent: data.accent || '#38BDF8',
    badgeLeft: data.badgeLeft || 'BLENDER 5.3.0 GLB',
    badgeRight: data.badgeRight || '30 FPS · 0 RÈ',
  });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#050814;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;overflow:hidden}
canvas#gl{position:absolute;inset:0;width:1080px;height:1920px;display:block}
#hud{position:absolute;top:185px;left:64px;right:150px;z-index:20}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:rgba(56,189,248,.18);border:1.5px solid rgba(56,189,248,.52);color:#7DD3FC;font-size:21px;font-weight:900;letter-spacing:.12em;margin-bottom:14px}
h1{font-family:Georgia,serif;font-style:italic;font-size:60px;line-height:1.08;color:#FFFFFF;text-shadow:0 12px 34px rgba(0,0,0,.65)}
.sub{margin-top:12px;font-size:25px;color:#CBD5E1;font-weight:600;line-height:1.35}
.b-tags{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
.b-tag{padding:6px 14px;border-radius:999px;background:rgba(15,23,42,.85);border:1px solid rgba(56,189,248,.4);font-size:19px;font-weight:700;color:#E2E8F0}
#panel{position:absolute;left:64px;right:150px;bottom:415px;z-index:25;background:rgba(9,16,34,.86);border:1.5px solid rgba(56,189,248,.42);border-radius:26px;padding:24px 30px;backdrop-filter:blur(16px);display:flex;justify-content:space-between;align-items:center;gap:16px}
.b-pill{padding:10px 20px;border-radius:999px;font-size:21px;font-weight:900;letter-spacing:.06em}
.b-left{background:#0EA5E9;color:#050814}
.b-right{background:rgba(250,204,21,.16);border:1.5px solid rgba(250,204,21,.5);color:#FDE047}
#stat{font-size:22px;color:#93C5FD;font-weight:800;font-variant-numeric:tabular-nums}
</style></head><body><div id="stage">
<canvas id="gl" width="1080" height="1920"></canvas>
<div id="hud"><div class="kicker">${esc(data.kicker)}</div><h1>${esc(data.title)}</h1><div class="sub">${esc(data.subtitle)}</div>${bullets.length ? `<div class="b-tags">${bullets.map((b) => `<span class="b-tag">${esc(b)}</span>`).join('')}</div>` : ''}</div>
<div id="panel"><div class="b-pill b-left">${esc(data.badgeLeft || 'BLENDER 5.3.0 GLB')}</div><div id="stat">0° ORBIT</div><div class="b-pill b-right">${esc(data.badgeRight || '30 FPS · 0 RÈ')}</div></div>
</div><script type="module">
import * as THREE from './three.module.min.js';
import { GLTFLoader } from './GLTFLoader.js';
const D=${payload};window.__duration=D.dur;window.DURATION=D.dur;window.ready=false;
const canvas=document.getElementById('gl');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true});
renderer.setSize(1080,1920,false);
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.22;
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x050814);
scene.fog=new THREE.FogExp2(0x050814,0.042);
const cam=new THREE.PerspectiveCamera(36,1080/1920,0.1,120);
scene.add(new THREE.HemisphereLight(0x93C5FD,0x0F172A,1.1));
const key=new THREE.DirectionalLight(0xFFFBEB,2.6);key.position.set(7,12,9);scene.add(key);
const rim=new THREE.DirectionalLight(0x38BDF8,2.1);rim.position.set(-9,6,-7);scene.add(rim);
const fill=new THREE.PointLight(0xF59E0B,1.8,24);fill.position.set(0,4.5,6);scene.add(fill);

const pedestal=new THREE.Mesh(
  new THREE.CylinderGeometry(3.2,3.6,0.34,64),
  new THREE.MeshStandardMaterial({color:0x0F172A,metalness:0.75,roughness:0.25})
);
pedestal.position.y=-0.18;scene.add(pedestal);
const neonRing=new THREE.Mesh(
  new THREE.TorusGeometry(3.32,0.055,16,96),
  new THREE.MeshStandardMaterial({color:0x38BDF8,emissive:0x38BDF8,emissiveIntensity:1.5})
);
neonRing.rotation.x=Math.PI/2;neonRing.position.y=0.02;scene.add(neonRing);
const grid=new THREE.GridHelper(28,28,0x1E3A8A,0x0F172A);grid.position.y=-0.35;scene.add(grid);

const heroRoot=new THREE.Group();
scene.add(heroRoot);

function addProceduralFallback(){
  const mat1=new THREE.MeshStandardMaterial({color:0x38BDF8,metalness:0.82,roughness:0.18});
  const mat2=new THREE.MeshStandardMaterial({color:0xFACC15,metalness:0.9,roughness:0.15,emissive:0xCA8A04,emissiveIntensity:0.25});
  const core=new THREE.Mesh(new THREE.IcosahedronGeometry(1.45,1),mat1);core.position.y=2.1;heroRoot.add(core);
  const halo=new THREE.Mesh(new THREE.TorusGeometry(2.15,0.14,20,72),mat2);halo.position.y=2.1;halo.rotation.x=Math.PI*0.38;heroRoot.add(halo);
}

const statEl=document.getElementById('stat');
let __rafId=0,__autoPlay=false;
function __stopAuto(){__autoPlay=false;if(__rafId){cancelAnimationFrame(__rafId);__rafId=0;}}
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  const angle=0.55+p*Math.PI*2.0;
  const radius=11.0-Math.sin(p*Math.PI)*1.0;
  cam.position.set(Math.cos(angle)*radius,4.1+Math.sin(p*Math.PI*2)*0.45,Math.sin(angle)*radius);
  cam.lookAt(0,1.45,0);
  heroRoot.rotation.y=p*Math.PI*0.8;
  heroRoot.position.y=Math.sin(p*Math.PI*2)*0.12;
  neonRing.scale.setScalar(1+Math.sin(p*Math.PI*4)*0.025);
  statEl.textContent=Math.round(p*360)+'° ORBIT';
  renderer.render(scene,cam);
}
window.seek = function(t){__stopAuto();__render(t);};
window.__play = function(){
  if(__autoPlay)return;__autoPlay=true;
  const __t0=performance.now();
  const __tick=function(now){if(!__autoPlay)return;__render(((now-__t0)/1000)%Math.max(0.1,D.dur));__rafId=requestAnimationFrame(__tick);};
  __rafId=requestAnimationFrame(__tick);
};

async function init(){
  if(D.glbFile){
    try{
      const loader=new GLTFLoader();
      const gltf=await loader.loadAsync('./'+D.glbFile);
      const model=gltf.scene;
      const box=new THREE.Box3().setFromObject(model);
      const size=box.getSize(new THREE.Vector3());
      const center=box.getCenter(new THREE.Vector3());
      const maxDim=Math.max(size.x,size.y,size.z)||1;
      const scale=2.75/maxDim;
      model.scale.setScalar(scale);
      model.position.set(-center.x*scale,-box.min.y*scale+0.12,-center.z*scale);
      heroRoot.add(model);
    }catch(err){
      console.warn('GLB load fallback:',err);
      addProceduralFallback();
    }
  }else{
    addProceduralFallback();
  }
  __render(0);
  window.ready=true;
  if(!(typeof navigator!=='undefined'&&navigator.webdriver)&&!/[?&](static|paused)=1/.test(typeof location!=='undefined'?location.search:'')){
    window.__play();
  }
}
init();
</script></body></html>`;
}

// ============================================================================
// 12 New v4.1 Battle-Tested Template HTML Generators
// ============================================================================

function renderFnbMenuPromoHtml(data) {
  const def = CATALOG_BY_ID.get('fnb-menu-promo').defaultData;
  const items = Array.isArray(data.items) && data.items.length ? data.items : def.items;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#EA580C';
  const payload = safeJsonEmbed({ dur, count: items.length });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#1A0F0A;color:#FFF8EE;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:178px 64px 395px;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(circle at 75% 22%,rgba(234,88,12,0.28),transparent 52%),#1A0F0A}
.top-wrap{position:relative;padding-right:170px}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:#F59E0B;color:#1A0F0A;font-size:20px;font-weight:900;letter-spacing:.12em;margin-bottom:14px}
h1{font-family:Georgia,serif;font-size:56px;line-height:1.08;color:#FFF8EE}
.sub{margin-top:10px;font-size:24px;color:#FED7AA;font-weight:600}
#seal{position:absolute;top:4px;right:0;width:154px;height:154px;border-radius:50%;background:${esc(accent)};border:4px dashed #FDE68A;display:flex;align-items:center;justify-content:center;text-align:center;padding:14px;font-size:21px;font-weight:900;color:#FFFBEB;box-shadow:0 18px 40px rgba(234,88,12,0.45)}
.hero-combo{background:#FFF8EE;color:#1C100B;border-radius:30px;padding:28px 32px;border:4px solid #F59E0B;display:flex;align-items:center;justify-content:space-between;gap:24px;box-shadow:0 22px 50px rgba(0,0,0,0.45)}
.cup-svg{width:128px;height:128px;flex-shrink:0}
.price-box{flex:1}
.c-lbl{font-size:19px;font-weight:900;letter-spacing:.1em;color:${esc(accent)}}
.c-prices{display:flex;align-items:baseline;gap:18px;margin-top:4px}
.c-now{font-size:58px;font-weight:900;color:#1C100B;letter-spacing:-.02em}
.c-old{font-size:30px;font-weight:700;color:#9A8478;text-decoration:line-through}
.menu-card{display:flex;flex-direction:column;gap:16px}
.dish{background:rgba(255,248,238,0.08);border:2px solid rgba(253,230,138,0.26);border-radius:22px;padding:22px 26px;backdrop-filter:blur(8px)}
.dish-head{display:flex;align-items:baseline;gap:12px}
.dish-name{font-size:29px;font-weight:900;color:#FFFBEB}
.dish-dots{flex:1;border-bottom:2px dotted rgba(254,215,170,0.38);margin:0 8px}
.dish-price{font-size:29px;font-weight:900;color:#FBBF24}
.dish-meta{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:8px}
.dish-desc{font-size:22px;color:#FED7AA;font-weight:500;line-height:1.3}
.dish-badge{padding:5px 13px;border-radius:999px;background:${esc(accent)};color:#FFF;font-size:17px;font-weight:900;letter-spacing:.06em;flex-shrink:0}
#cta{background:linear-gradient(90deg,${esc(accent)},#F59E0B);color:#1A0F0A;border-radius:22px;padding:22px 28px;font-size:26px;font-weight:900;text-align:center;letter-spacing:.04em;box-shadow:0 16px 36px rgba(234,88,12,0.4)}
</style></head><body><div id="stage">
<div class="top-wrap">
  <div class="kicker">${esc(data.kicker)}</div>
  <h1>${esc(data.title)}</h1>
  <div class="sub">${esc(data.subtitle)}</div>
  <div id="seal">${esc(data.badgeText || 'BEST-SELLER')}</div>
</div>
<div class="hero-combo" id="combo">
  <svg class="cup-svg" viewBox="0 0 120 120" fill="none">
    <path id="st1" d="M42 30 C38 18, 48 14, 44 4" stroke="${esc(accent)}" stroke-width="4" stroke-linecap="round"/>
    <path id="st2" d="M60 28 C56 16, 66 12, 62 2" stroke="#F59E0B" stroke-width="4" stroke-linecap="round"/>
    <path id="st3" d="M78 30 C74 18, 84 14, 80 4" stroke="${esc(accent)}" stroke-width="4" stroke-linecap="round"/>
    <path d="M26 40 H90 L82 96 C81 103 75 108 68 108 H48 C41 108 35 103 34 96 Z" fill="#3E2013" stroke="#1C100B" stroke-width="5"/>
    <path d="M90 50 H99 C106 50 110 56 110 63 C110 70 105 76 98 76 H86" stroke="#1C100B" stroke-width="5" stroke-linecap="round"/>
    <rect x="20" y="108" width="76" height="7" rx="3.5" fill="#D97706"/>
  </svg>
  <div class="price-box">
    <div class="c-lbl">${esc(data.comboLabel || 'GIÁ COMBO ƯU ĐÃI')}</div>
    <div class="c-prices"><span class="c-now">${esc(data.comboPrice || '59.000đ')}</span><span class="c-old">${esc(data.oldPrice || '89.000đ')}</span></div>
  </div>
</div>
<div class="menu-card" id="menu">${items
    .map(
      (it) => `<div class="dish"><div class="dish-head"><span class="dish-name">${esc(it.name)}</span><span class="dish-dots"></span><span class="dish-price">${esc(it.price || '')}</span></div><div class="dish-meta"><span class="dish-desc">${esc(it.desc || '')}</span><span class="dish-badge">${esc(it.badge || 'MÓN NGON')}</span></div></div>`,
    )
    .join('')}</div>
<div id="cta">${esc(data.cta || 'ĐẶT MÓN NGAY HÔM NAY')}</div>
</div><script>
const D=${payload};window.ready=false;
const seal=document.getElementById('seal'),cta=document.getElementById('cta'),combo=document.getElementById('combo');
const dishes=[...document.querySelectorAll('#menu .dish')];
const steamers=[document.getElementById('st1'),document.getElementById('st2'),document.getElementById('st3')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  seal.style.transform='rotate('+(-10+Math.sin(time*1.8)*8).toFixed(2)+'deg) scale('+(0.96+0.06*Math.sin(time*2.6)).toFixed(3)+')';
  steamers.forEach((s,i)=>{
    if(!s)return;
    const dy=Math.sin(time*3.2+i*1.1)*5;
    s.style.transform='translateY('+dy.toFixed(1)+'px)';
    s.style.opacity=(0.55+0.45*Math.sin(time*2.8+i)).toFixed(2);
  });
  const ce=1-Math.pow(1-Math.min(1,time/0.55),3);
  combo.style.opacity=ce.toFixed(3);
  combo.style.transform='translateY('+((1-ce)*28).toFixed(1)+'px)';
  dishes.forEach((el,i)=>{
    const st=0.45+i*(D.dur*0.52/Math.max(1,dishes.length));
    const lp=Math.max(0,Math.min(1,(time-st)/0.6));const e=1-Math.pow(1-lp,3);
    el.style.opacity=e.toFixed(3);
    el.style.transform='translateX('+((1-e)*48).toFixed(1)+'px)';
  });
  const pulse=1+0.022*Math.sin(time*4.2);
  cta.style.transform='scale('+pulse.toFixed(3)+')';
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderSaasFeatureBentoHtml(data) {
  const def = CATALOG_BY_ID.get('saas-feature-bento').defaultData;
  const cards = Array.isArray(data.cards) && data.cards.length ? data.cards : def.cards;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#38BDF8';
  const payload = safeJsonEmbed({
    dur,
    target: Number(data.metricTarget) || 340,
    prefix: data.metricPrefix ?? '+',
    suffix: data.metricSuffix ?? '%',
    count: cards.length,
  });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#060A14;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:180px 64px 395px;display:flex;flex-direction:column;justify-content:space-between;background-image:radial-gradient(rgba(148,163,184,0.12) 1.2px,transparent 1.2px);background-size:24px 24px}
#glow{position:absolute;width:620px;height:620px;border-radius:50%;background:radial-gradient(circle,rgba(56,189,248,0.22),transparent 68%);top:360px;left:180px;pointer-events:none}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:rgba(56,189,248,0.14);border:1.5px solid rgba(56,189,248,0.45);color:#7DD3FC;font-size:20px;font-weight:900;letter-spacing:.13em;margin-bottom:14px}
h1{font-size:56px;font-weight:900;line-height:1.08;letter-spacing:-.02em;color:#FFFFFF}
.sub{margin-top:10px;font-size:24px;color:#94A3B8;font-weight:600}
.metric-banner{position:relative;z-index:2;background:linear-gradient(135deg,rgba(15,23,42,0.94),rgba(12,28,56,0.92));border:1.5px solid rgba(56,189,248,0.42);border-radius:28px;padding:24px 32px;display:flex;align-items:center;justify-content:space-between;gap:20px}
.m-lbl{font-size:19px;font-weight:800;color:#93C5FD;letter-spacing:.1em;margin-bottom:6px}
#m-val{font-size:62px;font-weight:900;color:${esc(accent)};font-variant-numeric:tabular-nums;line-height:1}
.spark{display:flex;align-items:flex-end;gap:8px;height:76px}
.sp-bar{width:16px;border-radius:6px 6px 2px 2px;background:linear-gradient(180deg,${esc(accent)},#1D4ED8)}
.bento{position:relative;z-index:2;display:grid;grid-template-columns:1fr 1fr;gap:20px}
.cell{background:rgba(15,23,42,0.88);border:2px solid rgba(148,163,184,0.2);border-radius:26px;padding:26px 26px;display:flex;flex-direction:column;justify-content:space-between;min-height:290px}
.cell.active{border-color:${esc(accent)};box-shadow:0 18px 44px rgba(56,189,248,0.22);background:rgba(15,30,58,0.95)}
.c-top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:14px}
.c-tag{font-size:17px;font-weight:900;color:#7DD3FC;letter-spacing:.08em}
.c-stat{padding:5px 12px;border-radius:999px;background:rgba(56,189,248,0.16);color:#FDE047;font-size:17px;font-weight:900}
.c-title{font-size:30px;font-weight:900;line-height:1.18;color:#FFFFFF;margin-bottom:10px}
.c-desc{font-size:22px;line-height:1.36;color:#CBD5E1;font-weight:500}
</style></head><body><div id="stage">
<div id="glow"></div>
<div style="position:relative;z-index:2">
  <div class="kicker">${esc(data.kicker)}</div>
  <h1>${esc(data.title)}</h1>
  <div class="sub">${esc(data.subtitle)}</div>
</div>
<div class="metric-banner">
  <div><div class="m-lbl">${esc(data.metricLabel || 'TỐC ĐỘ TĂNG TRƯỞNG')}</div><div id="m-val">+0%</div></div>
  <div class="spark" id="spark">${[24, 34, 30, 46, 54, 62, 70, 76].map((h) => `<span class="sp-bar" data-h="${h}" style="height:${h}px"></span>`).join('')}</div>
</div>
<div class="bento" id="bento">${cards
    .map(
      (c) => `<div class="cell"><div><div class="c-top"><span class="c-tag">${esc(c.tag || 'TÍNH NĂNG')}</span><span class="c-stat">${esc(c.stat || '')}</span></div><div class="c-title">${esc(c.title)}</div></div><div class="c-desc">${esc(c.desc || '')}</div></div>`,
    )
    .join('')}</div>
</div><script>
const D=${payload};window.ready=false;
const glow=document.getElementById('glow'),mVal=document.getElementById('m-val');
const cells=[...document.querySelectorAll('#bento .cell')];
const bars=[...document.querySelectorAll('#spark .sp-bar')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  glow.style.transform='translate('+(Math.sin(p*Math.PI*2)*80).toFixed(1)+'px,'+(Math.cos(p*Math.PI*2)*60).toFixed(1)+'px)';
  const countP=1-Math.pow(1-Math.min(1,p/0.7),3);
  mVal.textContent=D.prefix+Math.round(D.target*countP)+D.suffix;
  bars.forEach((b,i)=>{
    const bh=Number(b.getAttribute('data-h'))||40;
    const bp=Math.max(0.18,Math.min(1,(p*1.4)-i*0.08));
    b.style.height=Math.round(bh*bp)+'px';
  });
  const activeIdx=p>0.86?-1:Math.min(cells.length-1,Math.floor(p*cells.length/0.86));
  cells.forEach((el,i)=>{
    const st=0.2+i*0.35;const ep=Math.max(0,Math.min(1,(time-st)/0.55));const e=1-Math.pow(1-ep,3);
    el.style.opacity=e.toFixed(3);
    const isAct=activeIdx===-1||activeIdx===i;
    el.classList.toggle('active',isAct);
    el.style.transform='translateY('+((1-e)*28).toFixed(1)+'px) scale('+(activeIdx===i?1.02:1).toFixed(3)+')';
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderFinanceTickerChartHtml(data) {
  const def = CATALOG_BY_ID.get('finance-ticker-chart').defaultData;
  const tickers = Array.isArray(data.tickers) && data.tickers.length ? data.tickers : def.tickers;
  const series = Array.isArray(data.series) && data.series.length >= 2 ? data.series.map(Number) : def.series;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#10B981';
  const payload = safeJsonEmbed({ dur, series, count: tickers.length });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#050E1A;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:180px 64px 395px;display:flex;flex-direction:column;justify-content:space-between;background-image:linear-gradient(rgba(30,41,59,0.35) 1px,transparent 1px),linear-gradient(90deg,rgba(30,41,59,0.35) 1px,transparent 1px);background-size:48px 48px}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:rgba(16,185,129,0.16);border:1.5px solid rgba(16,185,129,0.5);color:#6EE7B7;font-size:20px;font-weight:900;letter-spacing:.12em;margin-bottom:14px}
h1{font-size:54px;font-weight:900;line-height:1.1;color:#FFFFFF}
.chart-box{background:rgba(10,22,40,0.92);border:2px solid rgba(56,189,248,0.28);border-radius:28px;padding:24px 28px;box-shadow:0 20px 50px rgba(0,0,0,0.4)}
.chart-top{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px}
.chart-lbl{font-size:19px;font-weight:800;color:#94A3B8;letter-spacing:.1em}
#chart-live{font-size:38px;font-weight:900;color:${esc(accent)};font-variant-numeric:tabular-nums}
svg#chart-svg{width:100%;height:340px;display:block;overflow:visible}
.tickers{display:flex;flex-direction:column;gap:16px}
.tk{background:rgba(15,23,42,0.92);border:2px solid rgba(148,163,184,0.22);border-radius:22px;padding:22px 26px;display:flex;justify-content:space-between;align-items:center;gap:18px}
.tk-sym{font-size:22px;font-weight:900;color:#93C5FD;letter-spacing:.08em;margin-bottom:4px}
.tk-name{font-size:25px;font-weight:700;color:#F1F5F9;line-height:1.28}
.tk-right{text-align:right;flex-shrink:0}
.tk-price{font-size:30px;font-weight:900;font-variant-numeric:tabular-nums;margin-bottom:6px}
.tk-chg{display:inline-block;padding:5px 14px;border-radius:999px;font-size:20px;font-weight:900}
.tk-chg.up{background:rgba(16,185,129,0.18);color:#34D399;border:1px solid rgba(52,211,153,0.4)}
.tk-chg.down{background:rgba(239,68,68,0.18);color:#F87171;border:1px solid rgba(248,113,113,0.4)}
.foot{font-size:22px;color:#94A3B8;font-weight:700;text-align:center}
</style></head><body><div id="stage">
<div><div class="kicker">${esc(data.kicker)}</div><h1>${esc(data.title)}</h1></div>
<div class="chart-box">
  <div class="chart-top"><span class="chart-lbl">${esc(data.chartLabel || 'BIỂU ĐỒ XU HƯỚNG')}</span><span id="chart-live">0</span></div>
  <svg id="chart-svg" viewBox="0 0 880 320">
    <defs>
      <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${esc(accent)}" stop-opacity="0.42"/>
        <stop offset="100%" stop-color="${esc(accent)}" stop-opacity="0.0"/>
      </linearGradient>
    </defs>
    <line x1="0" y1="80" x2="880" y2="80" stroke="rgba(148,163,184,0.18)" stroke-dasharray="6 6"/>
    <line x1="0" y1="160" x2="880" y2="160" stroke="rgba(148,163,184,0.18)" stroke-dasharray="6 6"/>
    <line x1="0" y1="240" x2="880" y2="240" stroke="rgba(148,163,184,0.18)" stroke-dasharray="6 6"/>
    <polygon id="area-poly" fill="url(#areaGrad)" points=""/>
    <polyline id="line-poly" fill="none" stroke="${esc(accent)}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" points=""/>
    <circle id="dot" cx="0" cy="160" r="11" fill="#FACC15" stroke="#050E1A" stroke-width="4"/>
  </svg>
</div>
<div class="tickers" id="tickers">${tickers
    .map((tk) => {
      const isUp = tk.up !== false && !String(tk.change || '').trim().startsWith('-');
      return `<div class="tk"><div><div class="tk-sym">${esc(tk.symbol)}</div><div class="tk-name">${esc(tk.name)}</div></div><div class="tk-right"><div class="tk-price">${esc(tk.price)}</div><span class="tk-chg ${isUp ? 'up' : 'down'}">${isUp ? '▲ ' : '▼ '}${esc(tk.change)}</span></div></div>`;
    })
    .join('')}</div>
<div class="foot">${esc(data.subtitle)}</div>
</div><script>
const D=${payload};window.ready=false;
const linePoly=document.getElementById('line-poly'),areaPoly=document.getElementById('area-poly'),dot=document.getElementById('dot'),live=document.getElementById('chart-live');
const tks=[...document.querySelectorAll('#tickers .tk')];
const minV=Math.min(...D.series),maxV=Math.max(...D.series),span=Math.max(1,maxV-minV);
const coords=D.series.map((v,i)=>({
  x:(i/(D.series.length-1))*860+10,
  y:285-((v-minV)/span)*235,
  v
}));
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  const drawP=Math.max(0.05,Math.min(1,p/0.78));
  const pos=drawP*(coords.length-1);
  const fullIdx=Math.floor(pos);
  const frac=pos-fullIdx;
  const pts=[];
  for(let i=0;i<=fullIdx;i++)pts.push(coords[i]);
  let cur=coords[fullIdx];
  if(fullIdx<coords.length-1&&frac>0){
    const nxt=coords[fullIdx+1];
    cur={x:cur.x+(nxt.x-cur.x)*frac,y:cur.y+(nxt.y-cur.y)*frac,v:cur.v+(nxt.v-cur.v)*frac};
    pts.push(cur);
  }
  const str=pts.map(pt=>pt.x.toFixed(1)+','+pt.y.toFixed(1)).join(' ');
  linePoly.setAttribute('points',str);
  areaPoly.setAttribute('points',pts[0].x.toFixed(1)+',305 '+str+' '+cur.x.toFixed(1)+',305');
  dot.setAttribute('cx',cur.x.toFixed(1));
  dot.setAttribute('cy',cur.y.toFixed(1));
  live.textContent=cur.v.toFixed(1).replace('.',',');
  tks.forEach((el,i)=>{
    const st=0.35+i*0.42;const lp=Math.max(0,Math.min(1,(time-st)/0.55));const e=1-Math.pow(1-lp,3);
    el.style.opacity=e.toFixed(3);
    el.style.transform='translateY('+((1-e)*26).toFixed(1)+'px)';
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderPaperArxivWalkthroughHtml(data) {
  const def = CATALOG_BY_ID.get('paper-arxiv-walkthrough').defaultData;
  const sections = Array.isArray(data.sections) && data.sections.length ? data.sections : def.sections;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#1D4ED8';
  const payload = safeJsonEmbed({ dur, count: sections.length });
  const stageColors = ['#DC2626', accent, '#059669', '#7C3AED'];
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#F7F4EC;color:#111827;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:178px 64px 395px;display:flex;flex-direction:column;justify-content:space-between;border:14px double rgba(17,24,39,0.12)}
.meta-bar{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #111827;padding-bottom:14px;margin-bottom:18px}
.kicker{font-size:20px;font-weight:900;letter-spacing:.12em;color:${esc(accent)}}
.pid{font-family:ui-monospace,Menlo,monospace;font-size:19px;font-weight:800;background:#111827;color:#F9FAFB;padding:6px 14px;border-radius:8px}
h1{font-family:Georgia,serif;font-size:54px;line-height:1.1;color:#111827}
.sub{margin-top:10px;font-size:24px;color:#4B5563;font-style:italic;font-family:Georgia,serif}
.flow-wrap{position:relative;padding-left:44px;display:flex;flex-direction:column;gap:22px}
.rail{position:absolute;left:14px;top:28px;bottom:28px;width:6px;background:#D1D5DB;border-radius:999px;overflow:hidden}
#rail-fill{width:100%;height:0%;background:${esc(accent)}}
.sec-card{position:relative;background:#FFFFFF;border:3px solid #111827;border-radius:22px;padding:24px 28px;box-shadow:8px 8px 0 rgba(17,24,39,0.9)}
.sec-top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px}
.sec-stage{font-size:19px;font-weight:900;letter-spacing:.1em;padding:5px 14px;border-radius:999px;color:#FFFFFF}
.sec-metric{font-family:ui-monospace,Menlo,monospace;font-size:20px;font-weight:900;color:#111827;background:#FEF3C7;border:2px solid #111827;padding:4px 12px;border-radius:10px}
.sec-h{font-family:Georgia,serif;font-size:31px;font-weight:700;line-height:1.2;margin-bottom:8px}
.sec-d{font-size:23px;color:#374151;line-height:1.36;font-weight:500}
.foot{border-top:2px solid #111827;padding-top:14px;font-size:22px;font-weight:800;text-align:center;color:#1F2937}
</style></head><body><div id="stage">
<div>
  <div class="meta-bar"><span class="kicker">${esc(data.kicker)}</span><span class="pid">${esc(data.paperId || 'ARXIV WALKTHROUGH')}</span></div>
  <h1>${esc(data.title)}</h1>
  <div class="sub">${esc(data.subtitle)}</div>
</div>
<div class="flow-wrap" id="flow">
  <div class="rail"><div id="rail-fill"></div></div>
  ${sections
    .map(
      (s, i) => `<div class="sec-card"><div class="sec-top"><span class="sec-stage" style="background:${stageColors[i % stageColors.length]}">${esc(s.stage || `0${i + 1}`)}</span><span class="sec-metric">${esc(s.metric || '')}</span></div><div class="sec-h">${esc(s.heading)}</div><div class="sec-d">${esc(s.detail || '')}</div></div>`,
    )
    .join('')}
</div>
<div class="foot">Tóm tắt học thuật trực quan · Kiểm chứng phương pháp &amp; số liệu thực nghiệm</div>
</div><script>
const D=${payload};window.ready=false;
const railFill=document.getElementById('rail-fill');
const cards=[...document.querySelectorAll('#flow .sec-card')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  railFill.style.height=Math.min(100,p*115).toFixed(1)+'%';
  const active=Math.min(cards.length-1,Math.floor(p*cards.length));
  cards.forEach((el,i)=>{
    const st=i*(D.dur*0.62/Math.max(1,cards.length));
    const lp=Math.max(0,Math.min(1,(time-st)/0.55));const e=1-Math.pow(1-lp,3);
    el.style.opacity=e.toFixed(3);
    const boost=i===active?1.018:1;
    el.style.transform='translateX('+((1-e)*36).toFixed(1)+'px) scale('+boost+')';
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderEcommerceFlashSaleHtml(data) {
  const def = CATALOG_BY_ID.get('ecommerce-flash-sale').defaultData;
  const perks = Array.isArray(data.perks) && data.perks.length ? data.perks : def.perks;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#FF2E4C';
  const soldTarget = Math.min(99, Math.max(20, Number(data.soldPercent) || 86));
  const payload = safeJsonEmbed({ dur, soldTarget, count: perks.length });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#14060A;color:#FFFFFF;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:178px 64px 395px;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(circle at 50% 30%,rgba(255,46,76,0.34),transparent 58%),#14060A}
.top-row{display:flex;justify-content:space-between;align-items:center;gap:14px;margin-bottom:16px}
.kicker{background:${esc(accent)};color:#FFF;padding:9px 22px;border-radius:999px;font-size:21px;font-weight:900;letter-spacing:.1em}
#timer{background:#FACC15;color:#14060A;padding:9px 20px;border-radius:14px;font-size:24px;font-weight:900;font-variant-numeric:tabular-nums}
h1{font-size:56px;font-weight:900;line-height:1.08}
.price-card{position:relative;background:linear-gradient(135deg,#250912,#3B0A18);border:4px solid #FACC15;border-radius:32px;padding:30px 34px;box-shadow:0 24px 60px rgba(255,46,76,0.35)}
#disc{position:absolute;top:-22px;right:26px;background:#FACC15;color:#14060A;font-size:30px;font-weight:900;padding:10px 24px;border-radius:18px;box-shadow:0 10px 24px rgba(0,0,0,0.4)}
.old-p{font-size:30px;color:#FDA4AF;text-decoration:line-through;font-weight:700}
.new-p{font-size:74px;font-weight:900;color:#FACC15;line-height:1.05;letter-spacing:-.02em;margin-top:4px}
.sold-track{margin-top:18px;height:28px;background:rgba(255,255,255,0.14);border-radius:999px;overflow:hidden;position:relative}
#sold-fill{height:100%;width:40%;background:linear-gradient(90deg,${esc(accent)},#F97316);border-radius:999px}
#sold-lbl{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:900;letter-spacing:.08em}
.perks{display:flex;flex-direction:column;gap:16px}
.perk{background:rgba(255,255,255,0.08);border:2px solid rgba(250,204,21,0.32);border-radius:22px;padding:22px 26px;display:flex;align-items:center;gap:18px}
.bolt{width:44px;height:44px;border-radius:14px;background:#FACC15;color:#14060A;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:900;flex-shrink:0}
.perk-txt{font-size:26px;font-weight:700;line-height:1.32;color:#FFF1F2}
#cta-box{background:#FACC15;color:#14060A;border-radius:24px;padding:24px 28px;text-align:center;font-size:26px;font-weight:900;letter-spacing:.04em;box-shadow:0 16px 40px rgba(250,204,21,0.35)}
</style></head><body><div id="stage">
<div>
  <div class="top-row"><span class="kicker">${esc(data.kicker)}</span><span id="timer">00:14:59</span></div>
  <h1>${esc(data.title)}</h1>
</div>
<div class="price-card">
  <div id="disc">${esc(data.discountBadge || 'GIẢM SÂU')}</div>
  <div class="old-p">Giá niêm yết: ${esc(data.oldPrice || '1.290.000đ')}</div>
  <div class="new-p">${esc(data.salePrice || '619.000đ')}</div>
  <div class="sold-track"><div id="sold-fill"></div><div id="sold-lbl">ĐÃ BÁN 0% SUẤT ƯU ĐÃI</div></div>
</div>
<div class="perks" id="perks">${perks
    .map((pk, i) => `<div class="perk"><div class="bolt">0${i + 1}</div><div class="perk-txt">${esc(pk)}</div></div>`)
    .join('')}</div>
<div id="cta-box">${esc(data.cta || 'CHỐT ĐƠN NGAY TRONG KHUNG GIỜ VÀNG')}</div>
</div><script>
const D=${payload};window.ready=false;
const timer=document.getElementById('timer'),disc=document.getElementById('disc'),fill=document.getElementById('sold-fill'),lbl=document.getElementById('sold-lbl'),cta=document.getElementById('cta-box');
const perkEls=[...document.querySelectorAll('#perks .perk')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  const rem=Math.max(0,899-Math.floor(time*17));
  const mm=String(Math.floor(rem/60)).padStart(2,'0'),ss=String(rem%60).padStart(2,'0');
  timer.textContent='00:'+mm+':'+ss;
  disc.style.transform='rotate('+(-3+Math.sin(time*4)*3.5).toFixed(2)+'deg) scale('+(1+0.04*Math.sin(time*5)).toFixed(3)+')';
  const curSold=Math.round(45+(D.soldTarget-45)*Math.min(1,p*1.25));
  fill.style.width=curSold+'%';
  lbl.textContent='ĐÃ BÁN '+curSold+'% SUẤT ƯU ĐÃI';
  perkEls.forEach((el,i)=>{
    const st=0.3+i*0.42;const lp=Math.max(0,Math.min(1,(time-st)/0.5));const e=1-Math.pow(1-lp,3);
    el.style.opacity=e.toFixed(3);
    el.style.transform='translateX('+((1-e)*44).toFixed(1)+'px)';
  });
  cta.style.transform='scale('+(1+0.025*Math.sin(time*4.8)).toFixed(3)+')';
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderPodcastQuoteAudiogramHtml(data) {
  const def = CATALOG_BY_ID.get('podcast-quote-audiogram').defaultData;
  const highlights = Array.isArray(data.highlights) && data.highlights.length ? data.highlights : def.highlights;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#F59E0B';
  const speaker = data.speaker || def.speaker;
  const initials = data.avatar || speaker.split(/\s+/).map((w) => w[0] || '').join('').slice(0, 2).toUpperCase() || 'VN';
  const barCount = 28;
  const payload = safeJsonEmbed({ dur, barCount });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#0D121F;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:180px 68px 395px;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(circle at 20% 20%,rgba(245,158,11,0.18),transparent 48%),#0D121F}
.speaker-row{display:flex;align-items:center;gap:24px}
.av-wrap{position:relative;width:108px;height:108px;display:flex;align-items:center;justify-content:center;flex-shrink:0}
#av-ring{position:absolute;inset:-8px;border-radius:50%;border:3px solid ${esc(accent)};opacity:.6}
.avatar{width:104px;height:104px;border-radius:50%;background:linear-gradient(135deg,${esc(accent)},#B45309);color:#0D121F;font-size:40px;font-weight:900;display:flex;align-items:center;justify-content:center}
.kicker{display:inline-block;font-size:19px;font-weight:900;color:${esc(accent)};letter-spacing:.13em;margin-bottom:6px}
.sp-name{font-size:34px;font-weight:900;color:#FFFFFF}
.sp-role{font-size:22px;color:#94A3B8;font-weight:600;margin-top:2px}
.quote-card{position:relative;background:rgba(17,24,39,0.92);border:2px solid rgba(245,158,11,0.38);border-radius:30px;padding:36px 38px;box-shadow:12px 14px 0 rgba(245,158,11,0.2)}
.q-mark{font-family:Georgia,serif;font-size:84px;line-height:.7;color:${esc(accent)};margin-bottom:10px}
h1{font-family:Georgia,serif;font-size:42px;line-height:1.2;color:#FFFFFF;margin-bottom:18px}
.q-body{font-size:27px;line-height:1.42;color:#E2E8F0;font-weight:500}
.hl-list{display:flex;flex-direction:column;gap:12px;margin-top:22px}
.hl-item{padding:14px 18px;border-radius:16px;background:rgba(245,158,11,0.1);border-left:5px solid ${esc(accent)};font-size:23px;font-weight:700;color:#FDE68A}
.wave-box{background:rgba(15,23,42,0.9);border:1.5px solid rgba(148,163,184,0.24);border-radius:24px;padding:22px 28px}
svg#wave{width:100%;height:96px;display:block}
.wave-meta{display:flex;justify-content:space-between;align-items:center;margin-top:12px;font-size:20px;color:#94A3B8;font-weight:700;font-variant-numeric:tabular-nums}
</style></head><body><div id="stage">
<div class="speaker-row">
  <div class="av-wrap"><div id="av-ring"></div><div class="avatar">${esc(initials)}</div></div>
  <div><div class="kicker">${esc(data.kicker)}</div><div class="sp-name">${esc(speaker)}</div><div class="sp-role">${esc(data.role || def.role)}</div></div>
</div>
<div class="quote-card" id="qcard">
  <div class="q-mark">&ldquo;</div>
  <h1>${esc(data.title)}</h1>
  <div class="q-body">${esc(data.quote || def.quote)}</div>
  <div class="hl-list" id="hls">${highlights.map((h) => `<div class="hl-item">${esc(h)}</div>`).join('')}</div>
</div>
<div class="wave-box">
  <svg id="wave" viewBox="0 0 840 96">${Array.from({ length: barCount }, (_, i) => {
    const x = 10 + i * 30;
    return `<rect class="wb" x="${x}" y="28" width="16" height="40" rx="8" fill="${i % 3 === 0 ? esc(accent) : '#FDE68A'}"/>`;
  }).join('')}</svg>
  <div class="wave-meta"><span>${esc(data.subtitle)}</span><span id="tc">00:00 / 00:${String(Math.round(dur)).padStart(2, '0')}</span></div>
</div>
</div><script>
const D=${payload};window.ready=false;
const bars=[...document.querySelectorAll('#wave .wb')];
const hls=[...document.querySelectorAll('#hls .hl-item')];
const ring=document.getElementById('av-ring'),tc=document.getElementById('tc');
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  const s=1+0.12*Math.sin(time*3.8);
  ring.style.transform='scale('+s.toFixed(3)+')';
  ring.style.opacity=(0.4+0.4*Math.sin(time*3.8)).toFixed(2);
  bars.forEach((b,i)=>{
    const w1=Math.sin(time*5.4+i*0.55),w2=Math.cos(time*3.1-i*0.35);
    const amp=0.22+0.78*Math.abs(0.6*w1+0.4*w2);
    const h=Math.round(14+amp*76);
    b.setAttribute('height',String(h));
    b.setAttribute('y',String(Math.round((96-h)/2)));
    b.setAttribute('opacity',(i/bars.length<=p+0.15)?'1':'0.38');
  });
  hls.forEach((el,i)=>{
    const st=0.35+i*0.45;const lp=Math.max(0,Math.min(1,(time-st)/0.5));
    el.style.opacity=lp.toFixed(3);
  });
  const curS=String(Math.floor(time)).padStart(2,'0'),totS=String(Math.round(D.dur)).padStart(2,'0');
  tc.textContent='00:'+curS+' / 00:'+totS;
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderBeforeAfterCaseHtml(data) {
  const def = CATALOG_BY_ID.get('before-after-case').defaultData;
  const comparisons = Array.isArray(data.comparisons) && data.comparisons.length ? data.comparisons : def.comparisons;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#10B981';
  const payload = safeJsonEmbed({ dur, count: comparisons.length });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#090D16;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:180px 64px 395px;display:flex;flex-direction:column;justify-content:space-between}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:rgba(16,185,129,0.18);border:1.5px solid rgba(16,185,129,0.5);color:#6EE7B7;font-size:20px;font-weight:900;letter-spacing:.12em;margin-bottom:14px}
h1{font-size:54px;font-weight:900;line-height:1.08}
.wipe-stage{position:relative;width:100%;height:460px;border-radius:30px;overflow:hidden;border:3px solid rgba(148,163,184,0.3);box-shadow:0 24px 55px rgba(0,0,0,0.45)}
.pane{position:absolute;inset:0;padding:34px 38px;display:flex;flex-direction:column;justify-content:space-between}
.pane-before{background:linear-gradient(135deg,#1F1720,#2D161E)}
.pane-after{background:linear-gradient(135deg,#063729,#065F46)}
.p-tag{display:inline-block;align-self:flex-start;padding:8px 18px;border-radius:999px;font-size:20px;font-weight:900;letter-spacing:.1em}
.pane-before .p-tag{background:#EF4444;color:#FFF}
.pane-after .p-tag{background:${esc(accent)};color:#042F2E}
.p-sum{font-size:36px;font-weight:900;line-height:1.24;max-width:860px}
#handle{position:absolute;top:0;bottom:0;width:6px;background:#FFFFFF;box-shadow:0 0 24px rgba(0,0,0,0.7);z-index:10}
.knob{position:absolute;top:50%;left:50%;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:#FFFFFF;color:#090D16;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:900;box-shadow:0 8px 24px rgba(0,0,0,0.45)}
.cmp-table{display:flex;flex-direction:column;gap:16px}
.cmp-row{background:rgba(15,23,42,0.92);border:2px solid rgba(148,163,184,0.22);border-radius:22px;padding:20px 26px;display:flex;justify-content:space-between;align-items:center;gap:16px}
.cmp-lbl{font-size:26px;font-weight:800;color:#E2E8F0;flex:1}
.cmp-vals{display:flex;align-items:center;gap:14px;flex-shrink:0}
.v-bef{padding:7px 14px;border-radius:12px;background:rgba(239,68,68,0.16);color:#FCA5A5;font-size:23px;font-weight:800;text-decoration:line-through}
.v-arr{font-size:24px;color:#94A3B8;font-weight:900}
.v-aft{padding:7px 16px;border-radius:12px;background:rgba(16,185,129,0.22);color:#6EE7B7;border:1.5px solid rgba(52,211,153,0.45);font-size:25px;font-weight:900}
.foot{font-size:22px;color:#94A3B8;font-weight:700;text-align:center}
</style></head><body><div id="stage">
<div><div class="kicker">${esc(data.kicker)}</div><h1>${esc(data.title)}</h1></div>
<div class="wipe-stage">
  <div class="pane pane-before">
    <span class="p-tag">${esc(data.beforeLabel || 'TRƯỚC')}</span>
    <div class="p-sum">${esc(data.beforeSummary || def.beforeSummary)}</div>
  </div>
  <div class="pane pane-after" id="after-pane">
    <span class="p-tag">${esc(data.afterLabel || 'SAU')}</span>
    <div class="p-sum">${esc(data.afterSummary || def.afterSummary)}</div>
  </div>
  <div id="handle"><div class="knob">&#8644;</div></div>
</div>
<div class="cmp-table" id="cmps">${comparisons
    .map(
      (c) => `<div class="cmp-row"><div class="cmp-lbl">${esc(c.label)}</div><div class="cmp-vals"><span class="v-bef">${esc(c.before)}</span><span class="v-arr">&rarr;</span><span class="v-aft">${esc(c.after)}</span></div></div>`,
    )
    .join('')}</div>
<div class="foot">${esc(data.subtitle)}</div>
</div><script>
const D=${payload};window.ready=false;
const afterPane=document.getElementById('after-pane'),handle=document.getElementById('handle');
const rows=[...document.querySelectorAll('#cmps .cmp-row')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  const pct=p<0.75?(14+78*(1-Math.pow(1-p/0.75,2.4))):(92-20*((p-0.75)/0.25));
  afterPane.style.clipPath='inset(0 '+(100-pct).toFixed(2)+'% 0 0)';
  handle.style.left=pct.toFixed(2)+'%';
  rows.forEach((el,i)=>{
    const st=0.3+i*0.4;const lp=Math.max(0,Math.min(1,(time-st)/0.55));const e=1-Math.pow(1-lp,3);
    el.style.opacity=e.toFixed(3);
    el.style.transform='translateY('+((1-e)*24).toFixed(1)+'px)';
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderStepByStepRecipeHtml(data) {
  const def = CATALOG_BY_ID.get('step-by-step-recipe').defaultData;
  const steps = Array.isArray(data.steps) && data.steps.length ? data.steps : def.steps;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#2563EB';
  const payload = safeJsonEmbed({ dur, count: steps.length });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#F4F7FB;color:#0F172A;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:180px 64px 395px;display:flex;flex-direction:column;justify-content:space-between}
.top-meta{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:#0F172A;color:#FACC15;font-size:20px;font-weight:900;letter-spacing:.12em}
#pct-pill{font-size:22px;font-weight:900;color:${esc(accent)};font-variant-numeric:tabular-nums}
.segs{display:grid;grid-template-columns:repeat(${steps.length},1fr);gap:12px;margin-bottom:18px}
.seg{height:12px;background:#CBD5E1;border-radius:999px;overflow:hidden}
.seg-fill{height:100%;width:0%;background:${esc(accent)};border-radius:999px}
h1{font-size:54px;font-weight:900;line-height:1.08;color:#0F172A}
.steps{display:flex;flex-direction:column;gap:18px}
.st-card{background:#FFFFFF;border:3px solid #E2E8F0;border-radius:26px;padding:24px 28px;display:flex;gap:22px;align-items:flex-start;box-shadow:0 12px 30px rgba(15,23,42,0.06)}
.st-card.active{border-color:${esc(accent)};box-shadow:0 20px 44px rgba(37,99,235,0.18)}
.st-card.done .st-num{background:#10B981;color:#FFFFFF}
.st-num{width:58px;height:58px;border-radius:18px;background:#E2E8F0;color:#0F172A;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:900;flex-shrink:0}
.st-card.active .st-num{background:${esc(accent)};color:#FFFFFF}
.st-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:6px}
.st-lbl{font-size:18px;font-weight:900;letter-spacing:.1em;color:${esc(accent)}}
.st-dur{font-size:18px;font-weight:800;padding:4px 12px;border-radius:999px;background:#EFF6FF;color:#1E40AF}
.st-title{font-size:30px;font-weight:900;line-height:1.2;margin-bottom:6px}
.st-detail{font-size:23px;color:#475569;line-height:1.36;font-weight:500}
.foot{background:#0F172A;color:#F8FAFC;border-radius:20px;padding:18px 26px;font-size:23px;font-weight:800;text-align:center}
</style></head><body><div id="stage">
<div>
  <div class="top-meta"><span class="kicker">${esc(data.kicker)}</span><span id="pct-pill">TIẾN ĐỘ 0%</span></div>
  <div class="segs" id="segs">${steps.map(() => '<div class="seg"><div class="seg-fill"></div></div>').join('')}</div>
  <h1>${esc(data.title)}</h1>
</div>
<div class="steps" id="steps">${steps
    .map(
      (s, i) => `<div class="st-card"><div class="st-num">0${i + 1}</div><div style="flex:1"><div class="st-head"><span class="st-lbl">${esc(s.step || `BƯỚC 0${i + 1}`)}</span><span class="st-dur">${esc(s.durationLabel || '')}</span></div><div class="st-title">${esc(s.title)}</div><div class="st-detail">${esc(s.detail || '')}</div></div></div>`,
    )
    .join('')}</div>
<div class="foot">${esc(data.subtitle)}</div>
</div><script>
const D=${payload};window.ready=false;
const fills=[...document.querySelectorAll('#segs .seg-fill')];
const cards=[...document.querySelectorAll('#steps .st-card')];
const pctPill=document.getElementById('pct-pill');
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  pctPill.textContent='TIẾN ĐỘ '+Math.round(p*100)+'%';
  const n=Math.max(1,cards.length);
  const active=Math.min(n-1,Math.floor(p*n));
  fills.forEach((f,i)=>{
    const segP=Math.max(0,Math.min(1,p*n-i));
    f.style.width=(segP*100).toFixed(1)+'%';
  });
  cards.forEach((c,i)=>{
    c.classList.toggle('active',i===active);
    c.classList.toggle('done',i<active);
    const scale=i===active?1.02:1;
    c.style.transform='scale('+scale+')';
    c.style.opacity=i<=active?'1':'0.58';
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderNewsBreakingDigestHtml(data) {
  const def = CATALOG_BY_ID.get('news-breaking-digest').defaultData;
  const bullets = Array.isArray(data.bullets) && data.bullets.length ? data.bullets : def.bullets;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#DC2626';
  const tickerText = data.ticker || def.ticker;
  const payload = safeJsonEmbed({ dur, count: bullets.length });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#0A0F1E;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:178px 64px 395px;display:flex;flex-direction:column;justify-content:space-between}
.mast{display:flex;justify-content:space-between;align-items:center;gap:14px}
.live-badge{display:inline-flex;align-items:center;gap:12px;background:${esc(accent)};color:#FFFFFF;padding:10px 22px;border-radius:12px;font-size:21px;font-weight:900;letter-spacing:.1em}
#live-dot{width:14px;height:14px;border-radius:50%;background:#FEF08A}
.date-txt{font-size:19px;font-weight:800;color:#94A3B8;letter-spacing:.08em}
.hero-news{background:#FFFFFF;color:#0F172A;border-radius:28px;padding:32px 36px;border-left:14px solid ${esc(accent)};box-shadow:0 22px 55px rgba(0,0,0,0.45)}
h1{font-family:Georgia,serif;font-size:48px;font-weight:900;line-height:1.12;margin-bottom:14px}
.lead{font-size:25px;color:#334155;line-height:1.38;font-weight:600}
.digest-list{display:flex;flex-direction:column;gap:16px}
.dg-item{background:rgba(15,23,42,0.92);border:2px solid rgba(148,163,184,0.24);border-radius:22px;padding:22px 26px;display:flex;gap:18px;align-items:flex-start}
.dg-time{padding:6px 14px;border-radius:10px;background:rgba(220,38,38,0.2);border:1px solid rgba(248,113,113,0.45);color:#FCA5A5;font-size:18px;font-weight:900;letter-spacing:.06em;flex-shrink:0}
.dg-txt{font-size:26px;font-weight:700;line-height:1.34;color:#F1F5F9}
.ticker-bar{background:#FACC15;color:#0A0F1E;border-radius:18px;overflow:hidden;display:flex;align-items:center;height:66px;border:3px solid #0A0F1E}
.tk-label{background:${esc(accent)};color:#FFFFFF;height:100%;display:flex;align-items:center;padding:0 22px;font-size:21px;font-weight:900;letter-spacing:.08em;flex-shrink:0;z-index:2}
.tk-viewport{overflow:hidden;flex:1;white-space:nowrap}
#tk-track{display:inline-block;font-size:24px;font-weight:900;padding-left:28px}
</style></head><body><div id="stage">
<div class="mast">
  <div class="live-badge"><span id="live-dot"></span><span>${esc(data.kicker)}</span></div>
  <div class="date-txt">${esc(data.dateline || def.dateline)}</div>
</div>
<div class="hero-news">
  <h1>${esc(data.title)}</h1>
  <div class="lead">${esc(data.lead || data.subtitle || def.lead)}</div>
</div>
<div class="digest-list" id="dlist">${bullets
    .map((b) => `<div class="dg-item"><span class="dg-time">${esc(b.time || 'TIN MỚI')}</span><div class="dg-txt">${esc(b.text)}</div></div>`)
    .join('')}</div>
<div class="ticker-bar">
  <div class="tk-label">TIN CHẠY</div>
  <div class="tk-viewport"><div id="tk-track">${esc(tickerText)} &nbsp;&bull;&nbsp; ${esc(tickerText)}</div></div>
</div>
</div><script>
const D=${payload};window.ready=false;
const dot=document.getElementById('live-dot'),track=document.getElementById('tk-track');
const items=[...document.querySelectorAll('#dlist .dg-item')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0));
  dot.style.opacity=(0.35+0.65*Math.abs(Math.sin(time*4.5))).toFixed(2);
  items.forEach((el,i)=>{
    const st=0.25+i*0.45;const lp=Math.max(0,Math.min(1,(time-st)/0.55));const e=1-Math.pow(1-lp,3);
    el.style.opacity=e.toFixed(3);
    el.style.transform='translateX('+((1-e)*42).toFixed(1)+'px)';
  });
  const shift=(time*110)%900;
  track.style.transform='translateX('+(-shift).toFixed(1)+'px)';
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderPersonalBrandStoryHtml(data) {
  const def = CATALOG_BY_ID.get('personal-brand-story').defaultData;
  const acts = Array.isArray(data.acts) && data.acts.length ? data.acts : def.acts;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#D97706';
  const payload = safeJsonEmbed({ dur, count: acts.length });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#161412;color:#FAF6EE;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:180px 68px 395px;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(circle at 80% 15%,rgba(217,119,6,0.2),transparent 50%),#161412}
.kicker{display:inline-block;padding:8px 20px;border-radius:999px;background:rgba(217,119,6,0.2);border:1.5px solid ${esc(accent)};color:#FCD34D;font-size:20px;font-weight:900;letter-spacing:.13em;margin-bottom:14px}
h1{font-family:Georgia,serif;font-style:italic;font-size:56px;line-height:1.1;color:#FFFBEB}
.author{margin-top:10px;font-size:23px;color:#D6D3D1;font-weight:600}
.timeline{position:relative;padding-left:52px;display:flex;flex-direction:column;gap:22px}
.tl-line{position:absolute;left:16px;top:24px;bottom:24px;width:4px;background:rgba(255,255,255,0.16)}
#tl-prog{width:100%;height:0%;background:${esc(accent)}}
.act-card{position:relative;background:#211E1B;border:2px solid rgba(250,246,238,0.16);border-radius:26px;padding:26px 30px}
.act-card.active{border-color:${esc(accent)};background:#29241E;box-shadow:0 18px 46px rgba(0,0,0,0.45)}
.act-dot{position:absolute;left:-46px;top:34px;width:24px;height:24px;border-radius:50%;background:#44403C;border:4px solid #161412}
.act-card.active .act-dot{background:#FBBF24;box-shadow:0 0 16px #F59E0B}
.act-meta{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.act-name{font-size:19px;font-weight:900;letter-spacing:.12em;color:#FBBF24}
.act-yr{font-size:18px;font-weight:800;color:#A8A29E}
.act-h{font-family:Georgia,serif;font-size:32px;font-weight:700;line-height:1.22;margin-bottom:8px;color:#FFFBEB}
.act-s{font-size:23px;line-height:1.38;color:#D6D3D1;font-weight:500}
.foot{border-top:1.5px solid rgba(250,246,238,0.18);padding-top:16px;font-size:23px;font-style:italic;font-family:Georgia,serif;color:#E7E5E4;text-align:center}
</style></head><body><div id="stage">
<div>
  <div class="kicker">${esc(data.kicker)}</div>
  <h1>${esc(data.title)}</h1>
  <div class="author">${esc(data.author || def.author)}</div>
</div>
<div class="timeline" id="tl">
  <div class="tl-line"><div id="tl-prog"></div></div>
  ${acts
    .map(
      (a) => `<div class="act-card"><span class="act-dot"></span><div class="act-meta"><span class="act-name">${esc(a.act)}</span><span class="act-yr">${esc(a.year || '')}</span></div><div class="act-h">${esc(a.heading)}</div><div class="act-s">${esc(a.story || '')}</div></div>`,
    )
    .join('')}
</div>
<div class="foot">${esc(data.subtitle)}</div>
</div><script>
const D=${payload};window.ready=false;
const prog=document.getElementById('tl-prog');
const cards=[...document.querySelectorAll('#tl .act-card')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  prog.style.height=Math.min(100,p*112).toFixed(1)+'%';
  const active=Math.min(cards.length-1,Math.floor(p*cards.length));
  cards.forEach((el,i)=>{
    el.classList.toggle('active',i===active);
    const st=i*(D.dur*0.58/Math.max(1,cards.length));
    const lp=Math.max(0,Math.min(1,(time-st)/0.55));
    el.style.opacity=(0.35+0.65*lp).toFixed(3);
    el.style.transform='translateX('+((1-lp)*28).toFixed(1)+'px)';
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderChecklistLeadMagnetHtml(data) {
  const def = CATALOG_BY_ID.get('checklist-lead-magnet').defaultData;
  const items = Array.isArray(data.items) && data.items.length ? data.items : def.items;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#16A34A';
  const payload = safeJsonEmbed({ dur, count: items.length });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#F2FBF5;color:#0F172A;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:178px 64px 395px;display:flex;flex-direction:column;justify-content:space-between}
.head-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}
.kicker{background:${esc(accent)};color:#FFFFFF;padding:8px 20px;border-radius:999px;font-size:20px;font-weight:900;letter-spacing:.1em}
#counter{background:#0F172A;color:#FACC15;padding:8px 18px;border-radius:999px;font-size:20px;font-weight:900}
h1{font-size:54px;font-weight:900;line-height:1.08;color:#0F172A}
.sub{margin-top:10px;font-size:24px;color:#475569;font-weight:600}
.cl-list{display:flex;flex-direction:column;gap:16px}
.cl-row{background:#FFFFFF;border:3px solid #CBD5E1;border-radius:24px;padding:22px 26px;display:flex;align-items:center;gap:20px;box-shadow:0 10px 24px rgba(15,23,42,0.05)}
.cl-row.checked{border-color:${esc(accent)};background:#ECFDF5}
.chk{width:52px;height:52px;border-radius:16px;border:3.5px solid #94A3B8;display:flex;align-items:center;justify-content:center;flex-shrink:0;background:#FFFFFF}
.cl-row.checked .chk{background:${esc(accent)};border-color:${esc(accent)}}
.chk svg{width:30px;height:30px;opacity:0}
.cl-row.checked .chk svg{opacity:1}
.cl-txt{font-size:27px;font-weight:800;line-height:1.3;color:#0F172A}
#magnet{background:#0F172A;color:#FFFFFF;border-radius:28px;padding:26px 30px;border:4px dashed #FACC15;text-align:center;box-shadow:0 18px 40px rgba(15,23,42,0.22)}
.kw-lbl{font-size:20px;color:#94A3B8;font-weight:800;letter-spacing:.08em;margin-bottom:8px}
.kw-cta{font-size:26px;font-weight:900;color:#FACC15;line-height:1.3}
</style></head><body><div id="stage">
<div>
  <div class="head-top"><span class="kicker">${esc(data.kicker)}</span><span id="counter">0 / ${items.length} ĐẠT CHUẨN</span></div>
  <h1>${esc(data.title)}</h1>
  <div class="sub">${esc(data.subtitle)}</div>
</div>
<div class="cl-list" id="clist">${items
    .map((it) => {
      const label = typeof it === 'string' ? it : it.text || '';
      return `<div class="cl-row"><div class="chk"><svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5 L10 17.5 L19.5 7" stroke="#FFFFFF" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div class="cl-txt">${esc(label)}</div></div>`;
    })
    .join('')}</div>
<div id="magnet">
  <div class="kw-lbl">TỪ KHÓA NHẬN BẢN ĐẦY ĐỦ: ${esc(data.keyword || 'CHECKLIST')}</div>
  <div class="kw-cta">${esc(data.cta || def.cta)}</div>
</div>
</div><script>
const D=${payload};window.ready=false;
const rows=[...document.querySelectorAll('#clist .cl-row')];
const counter=document.getElementById('counter'),magnet=document.getElementById('magnet');
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  let done=0;
  rows.forEach((el,i)=>{
    const thresh=(i+0.55)/(rows.length+0.8);
    const isChecked=p>=thresh;
    if(isChecked)done++;
    el.classList.toggle('checked',isChecked);
    const pop=isChecked?Math.max(0,1-Math.min(1,(p-thresh)/0.12))*0.03:0;
    el.style.transform='scale('+(1+pop).toFixed(3)+')';
  });
  counter.textContent=done+' / '+rows.length+' ĐẠT CHUẨN';
  const ctaBoost=p>0.72?(1+0.025*Math.sin(time*5)):1;
  magnet.style.transform='scale('+ctaBoost.toFixed(3)+')';
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

function renderRealestateRoiSheetHtml(data) {
  const def = CATALOG_BY_ID.get('realestate-roi-sheet').defaultData;
  const metrics = Array.isArray(data.metrics) && data.metrics.length ? data.metrics : def.metrics;
  const notes = Array.isArray(data.notes) && data.notes.length ? data.notes : def.notes;
  const dur = Number(data.duration) || 12;
  const accent = data.accent || '#EAB308';
  const payload = safeJsonEmbed({ dur, metricCount: metrics.length, noteCount: notes.length });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=1080,height=1920,initial-scale=1"/>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#061916;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
#stage{position:relative;width:1080px;height:1920px;padding:178px 64px 395px;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(circle at 80% 18%,rgba(234,179,8,0.18),transparent 48%),#061916}
.top-tags{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}
.kicker{background:rgba(234,179,8,0.18);border:1.5px solid ${esc(accent)};color:#FDE047;padding:8px 18px;border-radius:999px;font-size:19px;font-weight:900;letter-spacing:.11em}
.loc{font-size:19px;font-weight:800;color:#A7F3D0;letter-spacing:.08em}
h1{font-family:Georgia,serif;font-size:52px;line-height:1.1;color:#FFFFFF}
.roi-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.roi-box{background:rgba(9,36,31,0.92);border:2px solid rgba(234,179,8,0.32);border-radius:24px;padding:22px 24px}
.r-lbl{font-size:17px;font-weight:900;color:#A7F3D0;letter-spacing:.1em;margin-bottom:8px}
.r-val{font-size:38px;font-weight:900;color:${esc(accent)};margin-bottom:6px}
.r-note{font-size:20px;color:#CBD5E1;font-weight:500;line-height:1.3;margin-bottom:12px}
.r-track{height:8px;background:rgba(255,255,255,0.12);border-radius:999px;overflow:hidden}
.r-bar{height:100%;width:0%;background:linear-gradient(90deg,#10B981,${esc(accent)});border-radius:999px}
.thesis{background:rgba(4,18,15,0.9);border:2px solid rgba(167,243,208,0.24);border-radius:26px;padding:24px 28px;display:flex;flex-direction:column;gap:12px}
.th-head{font-size:19px;font-weight:900;color:#FDE047;letter-spacing:.12em}
.th-item{display:flex;gap:14px;align-items:flex-start;font-size:23px;font-weight:700;line-height:1.34;color:#ECFDF5}
.th-bullet{color:${esc(accent)};font-weight:900}
.foot{font-size:21px;color:#A7F3D0;font-weight:700;text-align:center}
</style></head><body><div id="stage">
<div>
  <div class="top-tags"><span class="kicker">${esc(data.kicker)}</span><span class="loc">${esc(data.location || def.location)}</span></div>
  <h1>${esc(data.title)}</h1>
</div>
<div class="roi-grid" id="rgrid">${metrics
    .map(
      (m) => `<div class="roi-box"><div class="r-lbl">${esc(m.label)}</div><div class="r-val">${esc(m.value)}</div><div class="r-note">${esc(m.note || '')}</div><div class="r-track"><div class="r-bar" data-w="${Number(m.bar) || 82}"></div></div></div>`,
    )
    .join('')}</div>
<div class="thesis" id="thesis">
  <div class="th-head">LUẬN ĐIỂM ĐẦU TƯ &amp; PHÁP LÝ</div>
  ${notes.map((n) => `<div class="th-item"><span class="th-bullet">&diams;</span><span>${esc(n)}</span></div>`).join('')}
</div>
<div class="foot">${esc(data.subtitle)}</div>
</div><script>
const D=${payload};window.ready=false;
const boxes=[...document.querySelectorAll('#rgrid .roi-box')];
const bars=[...document.querySelectorAll('#rgrid .r-bar')];
const thItems=[...document.querySelectorAll('#thesis .th-item')];
function __render(t){
  const time=Math.max(0,Math.min(D.dur,Number(t)||0)),p=time/D.dur;
  boxes.forEach((b,i)=>{
    const st=0.15+i*0.25;const lp=Math.max(0,Math.min(1,(time-st)/0.5));const e=1-Math.pow(1-lp,3);
    b.style.opacity=e.toFixed(3);
    b.style.transform='translateY('+((1-e)*24).toFixed(1)+'px)';
  });
  bars.forEach((bar,i)=>{
    const w=Number(bar.getAttribute('data-w'))||80;
    const bp=Math.max(0,Math.min(1,(p*1.5)-i*0.12));
    bar.style.width=(w*bp).toFixed(1)+'%';
  });
  thItems.forEach((it,i)=>{
    const st=0.6+i*0.35;const lp=Math.max(0,Math.min(1,(time-st)/0.45));
    it.style.opacity=lp.toFixed(3);
  });
}
${buildTimelineBootstrapJs('__render', 'D.dur')}
</script></body></html>`;
}

export function buildTemplateHtml(templateId, userData = {}) {
  const spec = CATALOG_BY_ID.get(templateId);
  if (!spec) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown template "${templateId}" (valid: ${TEMPLATE_CATALOG.map((t) => t.id).join(', ')})`,
    );
  }
  const merged = { ...spec.defaultData, ...userData };
  switch (templateId) {
    case 'papercut-reel':
      return { spec, data: merged, html: renderPapercutHtml(merged) };
    case 'vox-collage':
      return { spec, data: merged, html: renderVoxCollageHtml(merged) };
    case 'comic-hype':
      return { spec, data: merged, html: renderComicHypeHtml(merged) };
    case 'rough-whiteboard':
      return { spec, data: merged, html: renderRoughWhiteboardHtml(merged) };
    case 'elevated-editorial':
      return { spec, data: merged, html: renderElevatedEditorialHtml(merged) };
    case 'isometric-keynote':
      return { spec, data: merged, html: renderIsometricKeynoteHtml(merged) };
    case 'glb-showcase':
      return { spec, data: merged, html: renderGlbShowcaseHtml(merged) };
    case 'fnb-menu-promo':
      return { spec, data: merged, html: renderFnbMenuPromoHtml(merged) };
    case 'saas-feature-bento':
      return { spec, data: merged, html: renderSaasFeatureBentoHtml(merged) };
    case 'finance-ticker-chart':
      return { spec, data: merged, html: renderFinanceTickerChartHtml(merged) };
    case 'paper-arxiv-walkthrough':
      return { spec, data: merged, html: renderPaperArxivWalkthroughHtml(merged) };
    case 'ecommerce-flash-sale':
      return { spec, data: merged, html: renderEcommerceFlashSaleHtml(merged) };
    case 'podcast-quote-audiogram':
      return { spec, data: merged, html: renderPodcastQuoteAudiogramHtml(merged) };
    case 'before-after-case':
      return { spec, data: merged, html: renderBeforeAfterCaseHtml(merged) };
    case 'step-by-step-recipe':
      return { spec, data: merged, html: renderStepByStepRecipeHtml(merged) };
    case 'news-breaking-digest':
      return { spec, data: merged, html: renderNewsBreakingDigestHtml(merged) };
    case 'personal-brand-story':
      return { spec, data: merged, html: renderPersonalBrandStoryHtml(merged) };
    case 'checklist-lead-magnet':
      return { spec, data: merged, html: renderChecklistLeadMagnetHtml(merged) };
    case 'realestate-roi-sheet':
      return { spec, data: merged, html: renderRealestateRoiSheetHtml(merged) };
    default:
      return { spec, data: merged, html: renderGenericStructuredHtml(templateId, merged) };
  }
}

export function buildRestyleGalleryHtml({ title, subtitle, kicker, points = [], pack, styles = [], duration = 12 }) {
  const dur = Number(duration) || 12;
  const payload = safeJsonEmbed({ dur, count: styles.length });
  const heading = title || 'So Sánh Đa Phong Cách · Reels Studio Multi-Style Restyle';
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(heading)} — Reels Studio Gallery</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{background:#070B14;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;min-height:100vh;padding:32px 36px 56px}
.header{max-width:1440px;margin:0 auto 28px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:20px;padding-bottom:22px;border-bottom:1px solid rgba(148,163,184,0.2)}
.badge{display:inline-block;padding:6px 14px;border-radius:999px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.45);color:#7DD3FC;font-size:13px;font-weight:800;letter-spacing:.1em;margin-bottom:10px}
h1{font-size:30px;font-weight:900;line-height:1.2;color:#FFFFFF}
.sub{margin-top:6px;font-size:15px;color:#94A3B8}
.points-bar{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.pt-chip{padding:5px 12px;border-radius:999px;background:#111C33;border:1px solid rgba(148,163,184,0.25);font-size:13px;color:#E2E8F0;font-weight:600}
.controls{display:flex;align-items:center;gap:14px;background:#0F172A;border:1px solid rgba(148,163,184,0.25);padding:12px 18px;border-radius:16px}
button{background:#38BDF8;color:#070B14;border:0;border-radius:10px;padding:9px 16px;font-size:14px;font-weight:800;cursor:pointer}
button:hover{background:#7DD3FC}
input[type="range"]{width:210px;accent-color:#38BDF8;cursor:pointer}
#t-readout{font-size:14px;font-weight:800;color:#FACC15;font-variant-numeric:tabular-nums;min-width:92px;text-align:right}
.grid{max-width:1440px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(286px,1fr));gap:26px}
.card{background:#0F172A;border:1px solid rgba(148,163,184,0.24);border-radius:24px;padding:16px;display:flex;flex-direction:column;align-items:center;box-shadow:0 18px 42px rgba(0,0,0,0.38)}
.phone-frame{width:270px;height:480px;border-radius:20px;overflow:hidden;position:relative;background:#000;border:2px solid rgba(148,163,184,0.28)}
.phone-frame iframe{width:1080px;height:1920px;border:0;transform:scale(0.25);transform-origin:top left;display:block}
.card-meta{width:100%;margin-top:14px;display:flex;flex-direction:column;gap:6px}
.meta-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.cat-pill{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;padding:4px 10px;border-radius:999px;background:rgba(250,204,21,0.16);color:#FDE047}
.tpl-id{font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#94A3B8}
.tpl-name{font-size:16px;font-weight:800;color:#F8FAFC;line-height:1.3}
.links{display:flex;gap:10px;margin-top:6px}
.links a{flex:1;text-align:center;text-decoration:none;padding:8px 10px;border-radius:10px;background:#1E293B;color:#7DD3FC;font-size:13px;font-weight:700;border:1px solid rgba(56,189,248,0.25)}
.links a:hover{background:#334155}
</style></head><body>
<div class="header">
  <div>
    <div class="badge">1 NỘI DUNG &rarr; ${styles.length} PHONG CÁCH${pack ? ` · GÓI ${esc(String(pack).toUpperCase())}` : ''}${kicker ? ` · ${esc(kicker)}` : ''}</div>
    <h1>${esc(heading)}</h1>
    ${subtitle ? `<div class="sub">${esc(subtitle)}</div>` : ''}
    ${points.length ? `<div class="points-bar">${points.map((pt, i) => `<span class="pt-chip">#${i + 1} ${esc(pt)}</span>`).join('')}</div>` : ''}
  </div>
  <div class="controls">
    <button id="btn-toggle" type="button">Tạm dừng</button>
    <input id="scrubber" type="range" min="0" max="${dur}" step="0.05" value="0"/>
    <span id="t-readout">0.0s / ${dur}s</span>
  </div>
</div>
<div class="grid">
  ${styles
    .map(
      (s) => `<div class="card">
    <div class="phone-frame"><iframe class="preview-frame" src="./${esc(s.template)}/index.html" title="${esc(s.name)}"></iframe></div>
    <div class="card-meta">
      <div class="meta-top"><span class="cat-pill">${esc(s.category)}</span><span class="tpl-id">${esc(s.template)}</span></div>
      <div class="tpl-name">${esc(s.name)}</div>
      <div class="links">
        <a href="./${esc(s.template)}/index.html" target="_blank" rel="noopener">Mở toàn màn hình</a>
        ${s.mp4_rel ? `<a href="./${esc(s.mp4_rel)}" target="_blank" rel="noopener">Xem MP4</a>` : ''}
      </div>
    </div>
  </div>`,
    )
    .join('')}
</div>
<script>
const G=${payload};
const frames=[...document.querySelectorAll('iframe.preview-frame')];
const btn=document.getElementById('btn-toggle'),scrub=document.getElementById('scrubber'),readout=document.getElementById('t-readout');
let playing=true,t0=performance.now(),curT=0;
function broadcastSeek(t){
  curT=Math.max(0,Math.min(G.dur,Number(t)||0));
  scrub.value=curT.toFixed(2);
  readout.textContent=curT.toFixed(1)+'s / '+G.dur+'s';
  frames.forEach((f)=>{try{if(f.contentWindow&&typeof f.contentWindow.seek==='function')f.contentWindow.seek(curT);}catch{}});
}
function tick(now){
  if(playing){
    const elapsed=((now-t0)/1000)%Math.max(0.1,G.dur);
    broadcastSeek(elapsed);
  }
  requestAnimationFrame(tick);
}
btn.addEventListener('click',()=>{
  playing=!playing;
  if(playing){t0=performance.now()-curT*1000;btn.textContent='Tạm dừng';}
  else{btn.textContent='Phát đồng bộ';}
});
scrub.addEventListener('input',()=>{
  playing=false;
  btn.textContent='Phát đồng bộ';
  broadcastSeek(parseFloat(scrub.value));
});
requestAnimationFrame(tick);
</script></body></html>`;
}

function loadOptionalDataInput(rawDataFlag, sources) {
  if (!rawDataFlag || rawDataFlag === true) return {};
  const rawStr = String(rawDataFlag).trim();
  if (!rawStr) return {};
  const absCandidate = path.resolve(rawStr);
  if (fs.existsSync(absCandidate)) {
    if (fs.lstatSync(absCandidate).isSymbolicLink() || !fs.statSync(absCandidate).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Data JSON not found or invalid: ${rawStr}`);
    }
    sources.push(absCandidate);
    try {
      return JSON.parse(fs.readFileSync(absCandidate, 'utf8'));
    } catch (err) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in ${rawStr}: ${err.message}`);
    }
  }
  if (rawStr.startsWith('{')) {
    try {
      return JSON.parse(rawStr);
    } catch (err) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid inline --data JSON: ${err.message}`);
    }
  }
  throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Data JSON not found or invalid: ${rawStr}`);
}

async function writeTemplateFolder({ tplId, spec, data, html, absDir, sources, absGlbSrc = null }) {
  ensureDirSafe(absDir);
  const htmlPath = path.join(absDir, 'index.html');
  const dataOutPath = path.join(absDir, 'template-data.json');
  guardNotOverwriteSource(htmlPath, sources);
  guardNotOverwriteSource(dataOutPath, sources);

  await withSafeTempDir('reels-studio-tpl', async (tmpDir) => {
    const tmpHtml = path.join(tmpDir, 'index.html');
    const tmpJson = path.join(tmpDir, 'template-data.json');
    fs.writeFileSync(tmpHtml, html, 'utf8');
    fs.writeFileSync(tmpJson, `${JSON.stringify({ id: tplId, version: VERSION, data }, null, 2)}\n`, 'utf8');
    publishStagedFile(tmpHtml, htmlPath, { sources });
    publishStagedFile(tmpJson, dataOutPath, { sources });
    if (absGlbSrc) {
      const glbDest = path.join(absDir, 'model.glb');
      guardNotOverwriteSource(glbDest, sources);
      const tmpGlb = path.join(tmpDir, 'model.glb');
      fs.copyFileSync(absGlbSrc, tmpGlb);
      publishStagedFile(tmpGlb, glbDest, { sources });
    }
  });

  for (const vf of spec.vendor || []) {
    const src = path.join(VENDOR_DIR, vf);
    const dst = path.join(absDir, vf);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      guardNotOverwriteSource(dst, sources);
      fs.copyFileSync(src, dst);
    }
  }

  return { htmlPath, dataOutPath };
}

export default {
  name: 'templates',
  version: '4.1.0',
  provides: ['templates'],
  needs: ['scenes'],

  register(api) {
    api.registerService('templates', {
      TEMPLATE_CATALOG,
      RESTYLE_PACKS,
      buildTemplateHtml,
      filterTemplates,
      mapBriefToTemplateData,
      normalizeViSearch,
    });

    api.registerCommand({
      name: 'template',
      summary: 'List, search, inspect, render 25 executable MIT motion templates & restyle 1 content brief into N styles + gallery.html',
      usage:
        'reels-studio template <ls [--category <cat>] [--search <kw>] | search <kw> | show <id> | render <id> --out-dir <dir> [--data <file.json>] [--title "..."] [--points "A;B;C"] [--duration 12] [--render --out <file.mp4>] | restyle --out-dir <dir> [--title "..."] [--points "A;B;C"] [--pack business|education|ads|realestate|creator] [--styles "id1,id2"] [--duration 12] [--render]>',
      async run({ args, flags, run }) {
        const action = String(args[0] || 'ls').toLowerCase();

        if (action === 'ls' || action === 'list') {
          if (flags.category === true) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--category requires a category value');
          }
          if (flags.search === true) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--search requires a keyword value');
          }
          const category = flags.category ? String(flags.category).trim() : '';
          const search = flags.search ? String(flags.search).trim() : '';
          const matched = filterTemplates({ category, search });
          return {
            count: matched.length,
            total: TEMPLATE_CATALOG.length,
            ...(category ? { category } : {}),
            ...(search ? { search } : {}),
            packs: Object.keys(RESTYLE_PACKS),
            templates: matched.map(({ id, name, category: cat, vs, webgl }) => ({ id, name, category: cat, vs, webgl })),
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };
        }

        if (action === 'search') {
          const kw =
            flags.search && flags.search !== true
              ? String(flags.search).trim()
              : args.slice(1).join(' ').trim();
          if (!kw) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Keyword required for "template search <tu-khoa>"');
          }
          const category = flags.category && flags.category !== true ? String(flags.category).trim() : '';
          const matched = filterTemplates({ category, search: kw });
          return {
            count: matched.length,
            total: TEMPLATE_CATALOG.length,
            query: kw,
            ...(category ? { category } : {}),
            templates: matched.map(({ id, name, category: cat, vs, webgl }) => ({ id, name, category: cat, vs, webgl })),
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };
        }

        if (action === 'restyle') {
          const outDirArg = flags['out-dir'];
          if (!outDirArg || outDirArg === true) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out-dir <dir> is required for "template restyle"');
          }

          const sources = [];
          const baseData = loadOptionalDataInput(flags.data, sources);

          let styleIds = [];
          let usedPack = null;
          if (flags.styles !== undefined) {
            if (flags.styles === true) {
              throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--styles requires a comma-separated list of template IDs');
            }
            const rawList = Array.isArray(flags.styles) ? flags.styles.join(',') : String(flags.styles);
            const seen = new Set();
            for (const part of rawList.split(',')) {
              const id = part.trim();
              if (!id) continue;
              if (!CATALOG_BY_ID.has(id)) {
                throw new ReelsStudioError(
                  ERROR_CODES.INPUT_INVALID,
                  `Unknown template "${id}" in --styles (valid: ${TEMPLATE_CATALOG.map((t) => t.id).join(', ')})`,
                );
              }
              if (!seen.has(id)) {
                seen.add(id);
                styleIds.push(id);
              }
            }
            if (styleIds.length === 0) {
              throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--styles must include at least one valid template ID');
            }
          } else {
            const packName = String(flags.pack && flags.pack !== true ? flags.pack : 'business').trim().toLowerCase();
            const packIds = RESTYLE_PACKS[packName];
            if (!packIds) {
              throw new ReelsStudioError(
                ERROR_CODES.INPUT_INVALID,
                `Unknown restyle pack "${packName}" (valid: ${Object.keys(RESTYLE_PACKS).join(', ')})`,
              );
            }
            usedPack = packName;
            styleIds = [...packIds];
          }

          const parsedPoints = flags.points !== undefined ? parsePointsInput(flags.points) : parsePointsInput(baseData.points);
          const durationVal =
            flags.duration !== undefined
              ? Number.parseFloat(String(flags.duration))
              : baseData.duration !== undefined
                ? Number.parseFloat(String(baseData.duration))
                : 12;
          if (!Number.isFinite(durationVal) || durationVal <= 0) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--duration must be a positive number');
          }

          const brief = {
            ...baseData,
            ...(flags.title ? { title: String(flags.title) } : {}),
            ...(flags.subtitle ? { subtitle: String(flags.subtitle) } : {}),
            ...(flags.kicker ? { kicker: String(flags.kicker) } : {}),
            ...(flags.accent ? { accent: String(flags.accent) } : {}),
            duration: durationVal,
            points: parsedPoints,
          };

          const absOutDir = path.resolve(String(outDirArg));
          ensureDirSafe(absOutDir);

          const styleResults = [];
          for (const tplId of styleIds) {
            const spec = CATALOG_BY_ID.get(tplId);
            const mappedUserData = mapBriefToTemplateData(tplId, brief);
            const { data, html } = buildTemplateHtml(tplId, mappedUserData);
            const styleDir = path.join(absOutDir, tplId);
            const { htmlPath, dataOutPath } = await writeTemplateFolder({
              tplId,
              spec,
              data,
              html,
              absDir: styleDir,
              sources,
            });

            let rendered = null;
            if (flags.render) {
              const mp4Out = path.join(styleDir, `${tplId}.mp4`);
              guardNotOverwriteSource(mp4Out, sources);
              rendered = await run('motion-render', [htmlPath], {
                out: mp4Out,
                fps: String(flags.fps || 30),
                duration: String(data.duration || durationVal),
                ...(spec.webgl || flags.webgl ? { webgl: true } : {}),
              });
            }

            styleResults.push({
              template: tplId,
              name: spec.name,
              category: spec.category,
              webgl: spec.webgl,
              dir: styleDir,
              html: htmlPath,
              data_file: dataOutPath,
              duration: data.duration || durationVal,
              mp4_rel: rendered ? `${tplId}/${tplId}.mp4` : null,
              rendered: rendered ? { out: rendered.out, width: rendered.width, height: rendered.height, fps: rendered.fps } : null,
            });
          }

          const galleryPath = path.join(absOutDir, 'gallery.html');
          const manifestPath = path.join(absOutDir, 'restyle-manifest.json');
          guardNotOverwriteSource(galleryPath, sources);
          guardNotOverwriteSource(manifestPath, sources);

          const galleryHtml = buildRestyleGalleryHtml({
            title: brief.title,
            subtitle: brief.subtitle,
            kicker: brief.kicker,
            points: parsedPoints,
            pack: usedPack,
            styles: styleResults,
            duration: durationVal,
          });

          const manifestObj = {
            version: VERSION,
            mode: 'restyle',
            pack: usedPack,
            duration: durationVal,
            brief: {
              title: brief.title || null,
              subtitle: brief.subtitle || null,
              kicker: brief.kicker || null,
              points: parsedPoints,
            },
            styles: styleResults.map(({ mp4_rel, ...rest }) => rest),
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };

          await withSafeTempDir('reels-studio-restyle', async (tmpDir) => {
            const tmpGallery = path.join(tmpDir, 'gallery.html');
            const tmpManifest = path.join(tmpDir, 'restyle-manifest.json');
            fs.writeFileSync(tmpGallery, galleryHtml, 'utf8');
            fs.writeFileSync(tmpManifest, `${JSON.stringify(manifestObj, null, 2)}\n`, 'utf8');
            publishStagedFile(tmpGallery, galleryPath, { sources });
            publishStagedFile(tmpManifest, manifestPath, { sources });
          });

          return {
            mode: 'restyle',
            pack: usedPack,
            count: styleResults.length,
            out_dir: absOutDir,
            gallery: galleryPath,
            manifest: manifestPath,
            brief: manifestObj.brief,
            styles: manifestObj.styles,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };
        }

        const tplId = String(args[1] || flags.id || '').trim();
        if (!tplId) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Template ID required for "template ${action}"`);
        }
        const spec = CATALOG_BY_ID.get(tplId);
        if (!spec) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Unknown template "${tplId}" (valid: ${TEMPLATE_CATALOG.map((t) => t.id).join(', ')})`,
          );
        }

        if (action === 'show') {
          return { template: spec, zero_watermark: ZERO_WATERMARK };
        }

        if (action !== 'render') {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Unknown template subcommand "${action}" (valid: ls, search, show, render, restyle)`,
          );
        }

        const outDirArg = flags['out-dir'] || (flags.out ? path.dirname(String(flags.out)) : '');
        if (!outDirArg || outDirArg === true) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out-dir <dir> (or --out <file.mp4>) is required');
        }
        const sources = [];
        let userData = loadOptionalDataInput(flags.data, sources);
        if (flags.title) userData.title = String(flags.title);
        if (flags.kicker) userData.kicker = String(flags.kicker);
        if (flags.subtitle) userData.subtitle = String(flags.subtitle);
        if (flags.accent) userData.accent = String(flags.accent);
        if (flags.duration !== undefined) userData.duration = Number.parseFloat(String(flags.duration));
        if (flags.points !== undefined) {
          userData = mapBriefToTemplateData(tplId, { ...userData, points: flags.points });
        }

        let absGlbSrc = null;
        if (flags.glb) {
          absGlbSrc = path.resolve(String(flags.glb));
          if (!fs.existsSync(absGlbSrc) || fs.lstatSync(absGlbSrc).isSymbolicLink() || !fs.statSync(absGlbSrc).isFile()) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `GLB model not found or invalid: ${flags.glb}`);
          }
          sources.push(absGlbSrc);
          userData.glbFile = 'model.glb';
        }

        const { data, html } = buildTemplateHtml(tplId, userData);
        const absDir = path.resolve(String(outDirArg));
        const { htmlPath, dataOutPath } = await writeTemplateFolder({
          tplId,
          spec,
          data,
          html,
          absDir,
          sources,
          absGlbSrc,
        });

        let rendered = null;
        if (flags.render || flags.out) {
          const mp4Out = path.resolve(String(flags.out || path.join(absDir, `${tplId}.mp4`)));
          guardNotOverwriteSource(mp4Out, sources);
          rendered = await run('motion-render', [htmlPath], {
            out: mp4Out,
            fps: String(flags.fps || 30),
            duration: String(data.duration || 12),
            ...(spec.webgl || flags.webgl ? { webgl: true } : {}),
          });
        }

        return {
          template: tplId,
          name: spec.name,
          html: htmlPath,
          data_file: dataOutPath,
          duration: data.duration || 12,
          webgl: spec.webgl,
          rendered: rendered ? { out: rendered.out, width: rendered.width, height: rendered.height, fps: rendered.fps } : null,
          zero_watermark: ZERO_WATERMARK,
          zero_paywall: ZERO_PAYWALL,
        };
      },
    });

    api.registerMcpTool({
      name: 'reels_template_ls',
      description:
        'List or search all 25 executable MIT motion templates (Papercut, Vox, Comic, F&B Promo, SaaS Bento, Finance Chart, arXiv Paper, Flash Sale, Podcast Audiogram, Before/After, SOP Recipe, Breaking News, Founder Story, Checklist Magnet, BĐS ROI, Blender GLB, etc.).',
      inputSchema: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'Optional category filter (ads, education, editorial, comparison, science, realestate, viral, documentary, explainer, 3d-launch, 3d-blender)' },
          search: { type: 'string', description: 'Optional accent-insensitive Vietnamese/English keyword filter' },
        },
      },
      async handler(args = {}) {
        const flags = {};
        if (args.category) flags.category = String(args.category);
        if (args.search) flags.search = String(args.search);
        return api.kernel.runCommand('template', ['ls'], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_template_render',
      description: 'Generate deterministic 1080x1920 HTML and optionally render 30fps MP4 for any of the 25 built-in MIT templates.',
      inputSchema: {
        type: 'object',
        required: ['id', 'out_dir'],
        properties: {
          id: { type: 'string', description: 'Template ID from reels_template_ls' },
          out_dir: { type: 'string' },
          data: { type: 'string', description: 'Optional path to JSON data file or inline JSON object' },
          glb: { type: 'string', description: 'Optional path to .glb 3D model for glb-showcase' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          kicker: { type: 'string' },
          points: {
            oneOf: [
              { type: 'string', description: 'Semicolon-separated key points ("Ý 1;Ý 2;Ý 3")' },
              { type: 'array', items: { type: 'string' } },
            ],
          },
          duration: { type: 'number' },
          render: { type: 'boolean' },
          out: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('template', ['render', String(args.id)], {
          'out-dir': args.out_dir,
          ...(args.data !== undefined ? { data: args.data } : {}),
          ...(args.glb !== undefined ? { glb: args.glb } : {}),
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.subtitle !== undefined ? { subtitle: args.subtitle } : {}),
          ...(args.kicker !== undefined ? { kicker: args.kicker } : {}),
          ...(args.points !== undefined ? { points: args.points } : {}),
          ...(args.duration !== undefined ? { duration: args.duration } : {}),
          ...(args.render ? { render: true } : {}),
          ...(args.out !== undefined ? { out: args.out } : {}),
        });
      },
    });

    api.registerMcpTool({
      name: 'reels_template_restyle',
      description:
        'Multi-Style Restyle ("1 Nội Dung -> N Phong Cách"): map a single brief (title, subtitle, kicker, points) across a 4-style pack (business, education, ads, realestate, creator) or custom template list, generating each style HTML plus a side-by-side 9:16 comparison gallery.html.',
      inputSchema: {
        type: 'object',
        required: ['out_dir'],
        properties: {
          out_dir: { type: 'string', description: 'Target directory for per-style folders and gallery.html' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          kicker: { type: 'string' },
          points: {
            oneOf: [
              { type: 'string', description: 'Semicolon-separated points, e.g. "Ý 1;Ý 2;Ý 3"' },
              { type: 'array', items: { type: 'string' } },
            ],
          },
          data: { type: 'string', description: 'Optional path to JSON brief file or inline JSON object' },
          styles: {
            oneOf: [
              { type: 'string', description: 'Comma-separated template IDs, e.g. "elevated-editorial,vox-collage"' },
              { type: 'array', items: { type: 'string' } },
            ],
          },
          pack: {
            type: 'string',
            enum: ['business', 'education', 'ads', 'realestate', 'creator'],
            description: 'Preset 4-style pack when styles is omitted (default: business)',
          },
          accent: { type: 'string' },
          duration: { type: 'number' },
          render: { type: 'boolean', description: 'Optionally render 30fps MP4 for every generated style' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('template', ['restyle'], {
          'out-dir': args.out_dir,
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.subtitle !== undefined ? { subtitle: args.subtitle } : {}),
          ...(args.kicker !== undefined ? { kicker: args.kicker } : {}),
          ...(args.points !== undefined ? { points: args.points } : {}),
          ...(args.data !== undefined ? { data: args.data } : {}),
          ...(args.styles !== undefined ? { styles: args.styles } : {}),
          ...(args.pack !== undefined ? { pack: args.pack } : {}),
          ...(args.accent !== undefined ? { accent: args.accent } : {}),
          ...(args.duration !== undefined ? { duration: args.duration } : {}),
          ...(args.render ? { render: true } : {}),
        });
      },
    });
  },
};
