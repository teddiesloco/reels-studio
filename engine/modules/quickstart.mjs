// Reels Studio v4.1 — Quickstart Wizard & 30 Vietnamese Director Prompts Engine (MIT)
// Zero runtime npm deps · Zero watermark · Zero paywall · 100% Vietnamese diacritics · Zero CJK

import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import { ensureDirSafe, guardNotOverwriteSource, safeWriteText } from '../core/paths.mjs';

export const QUICK_GOALS = Object.freeze([
  'auto',
  'ban-hang',
  'chia-se',
  'bds',
  'fnb',
  'cong-nghe',
  'podcast',
  'hoc-thuat',
]);

export const GOAL_METADATA = Object.freeze({
  'ban-hang': {
    id: 'ban-hang',
    label_vi: 'Bán Hàng, E-Commerce & Chốt Đơn',
    candidate_templates: ['ecommerce-flash-sale', 'before-after-case', 'comic-hype', 'option-compare', 'viral-skits'],
  },
  'chia-se': {
    id: 'chia-se',
    label_vi: 'Chia Sẻ Giá Trị & Xây Kênh Cá Nhân',
    candidate_templates: ['elevated-editorial', 'personal-brand-story', 'checklist-lead-magnet', 'papercut-reel', 'vox-collage'],
  },
  bds: {
    id: 'bds',
    label_vi: 'Bất Động Sản, Quy Hoạch & Hạ Tầng 3D',
    candidate_templates: ['bds-map-3d', 'realestate-roi-sheet', 'isometric-keynote', 'elevated-editorial'],
  },
  fnb: {
    id: 'fnb',
    label_vi: 'F&B, Quán Cà Phê, Nhà Hàng & Cửa Hàng',
    candidate_templates: ['fnb-menu-promo', 'step-by-step-recipe', 'comic-hype', 'viral-skits', 'elevated-editorial'],
  },
  'cong-nghe': {
    id: 'cong-nghe',
    label_vi: 'Công Nghệ, Phần Mềm, AI & SaaS',
    candidate_templates: ['saas-feature-bento', 'isometric-keynote', 'news-breaking-digest', 'option-compare', 'mindmap-pan'],
  },
  podcast: {
    id: 'podcast',
    label_vi: 'Podcast, Tâm Sự & Góc Nhìn Chuyên Gia',
    candidate_templates: ['podcast-quote-audiogram', 'personal-brand-story', 'elevated-editorial', 'vox-collage', 'viral-skits'],
  },
  'hoc-thuat': {
    id: 'hoc-thuat',
    label_vi: 'Học Thuật, Bài Giảng, Ngoại Ngữ & Khoa Học',
    candidate_templates: ['paper-arxiv-walkthrough', 'bilingual-edu', 'finance-ticker-chart', 'rough-whiteboard', 'kurzgesagt-science', 'mindmap-pan'],
  },
});

export function stripVietnameseDiacritics(input) {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countPhraseHits(text, phrase) {
  const escaped = escapeRegex(phrase).replace(/\s+/g, '\\s+');
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'giu');
  const hits = [...text.matchAll(re)];
  return hits.length;
}

const GOAL_KEYWORD_RULES = Object.freeze([
  {
    goal: 'bds',
    diacritic_phrases: [
      ['bất động sản', 3],
      ['bđs', 3],
      ['căn hộ', 2.5],
      ['chung cư', 2.5],
      ['vành đai', 2.5],
      ['đất nền', 2.5],
      ['nhà phố', 2.5],
      ['biệt thự', 2.5],
      ['sổ hồng', 2.5],
      ['sổ đỏ', 2.5],
      ['quy hoạch', 2],
      ['khu đô thị', 2.5],
      ['phân khu', 2],
      ['mặt tiền', 2],
      ['thổ cư', 2],
      ['shophouse', 2.5],
      ['penthouse', 2.5],
      ['đất', 1.8],
    ],
    folded_phrases: [
      ['bat dong san', 2.5],
      ['bds', 2.5],
      ['can ho', 2],
      ['chung cu', 2],
      ['vanh dai', 2],
      ['dat nen', 2],
      ['nha pho', 2],
      ['biet thu', 2],
      ['so hong', 2],
      ['khu do thi', 2],
    ],
  },
  {
    goal: 'fnb',
    diacritic_phrases: [
      ['cà phê', 2.8],
      ['trà sữa', 2.8],
      ['quán ăn', 2.6],
      ['nhà hàng', 2.5],
      ['thực đơn', 2.4],
      ['món ngon', 2.4],
      ['món mới', 2.4],
      ['tiệm bánh', 2.4],
      ['ẩm thực', 2.2],
      ['ăn uống', 2.2],
      ['ăn vặt', 2.2],
      ['đồ uống', 2],
      ['cafe', 2.5],
      ['coffee', 2.5],
      ['menu', 2],
      ['combo', 1.9],
      ['quán', 1.9],
      ['món', 1.8],
      ['lẩu', 1.8],
      ['nướng', 1.8],
      ['phở', 1.8],
      ['ăn', 1.5],
    ],
    folded_phrases: [
      ['ca phe', 2.4],
      ['tra sua', 2.4],
      ['quan an', 2.2],
      ['nha hang', 2.2],
      ['thuc don', 2],
      ['tiem banh', 2],
      ['am thuc', 2],
    ],
  },
  {
    goal: 'ban-hang',
    diacritic_phrases: [
      ['chốt đơn', 2.8],
      ['giảm giá', 2.5],
      ['khuyến mãi', 2.4],
      ['bán hàng', 2.4],
      ['sản phẩm', 2.2],
      ['mua 1 tặng 1', 2.2],
      ['flash sale', 2.5],
      ['xả kho', 2.4],
      ['giỏ hàng', 2.4],
      ['đặt hàng', 2],
      ['cửa hàng', 1.8],
      ['ưu đãi', 1.6],
      ['freeship', 2.2],
      ['voucher', 2],
      ['mỹ phẩm', 2],
      ['thời trang', 1.8],
      ['đập hộp', 2],
      ['unbox', 2],
      ['shop', 2],
    ],
    folded_phrases: [
      ['chot don', 2.4],
      ['giam gia', 2.2],
      ['khuyen mai', 2],
      ['ban hang', 2],
      ['san pham', 1.9],
      ['xa kho', 2],
      ['gio hang', 2],
    ],
  },
  {
    goal: 'cong-nghe',
    diacritic_phrases: [
      ['phần mềm', 2.8],
      ['ai agent', 3],
      ['trí tuệ nhân tạo', 2.8],
      ['tự động hóa', 2.4],
      ['ứng dụng', 2.3],
      ['công nghệ', 2.2],
      ['lập trình', 2.5],
      ['mã nguồn', 2.4],
      ['công cụ ai', 2.6],
      ['dùng ai', 2.4],
      ['bằng ai', 2.4],
      ['agent', 2.4],
      ['saas', 2.6],
      ['app', 2.3],
      ['code', 2.3],
      ['api', 2.2],
      ['chatbot', 2.3],
      ['workflow', 2],
      ['developer', 2.2],
    ],
    folded_phrases: [
      ['phan mem', 2.4],
      ['tri tue nhan tao', 2.4],
      ['tu dong hoa', 2],
      ['ung dung', 2],
      ['cong nghe', 2],
      ['lap trinh', 2.2],
      ['ma nguon', 2],
    ],
  },
  {
    goal: 'podcast',
    diacritic_phrases: [
      ['podcast', 3],
      ['tâm sự', 2.6],
      ['chuyên gia', 2.4],
      ['talkshow', 2.6],
      ['phỏng vấn', 2.4],
      ['đối thoại', 2.3],
      ['trò chuyện', 2.2],
      ['khách mời', 2.2],
      ['livestream', 2],
    ],
    folded_phrases: [
      ['tam su', 2.3],
      ['chuyen gia', 2.1],
      ['phong van', 2.1],
      ['doi thoai', 2],
      ['tro chuyen', 1.9],
    ],
  },
  {
    goal: 'hoc-thuat',
    diacritic_phrases: [
      ['nghiên cứu', 2.8],
      ['bài giảng', 2.8],
      ['tiếng anh', 2.8],
      ['học thuật', 2.8],
      ['ngoại ngữ', 2.5],
      ['từ vựng', 2.5],
      ['ngữ pháp', 2.5],
      ['ôn thi', 2.4],
      ['toán học', 2.6],
      ['vật lý', 2.4],
      ['hóa học', 2.4],
      ['khoa học', 2.2],
      ['giáo trình', 2.3],
      ['ielts', 2.6],
      ['toeic', 2.6],
      ['toán', 2.2],
    ],
    folded_phrases: [
      ['nghien cuu', 2.4],
      ['bai giang', 2.4],
      ['tieng anh', 2.4],
      ['hoc thuat', 2.4],
      ['ngoai ngu', 2.2],
      ['tu vung', 2.2],
      ['on thi', 2],
    ],
  },
]);

const VIETNAMESE_PRONOUN_AI_RE = /(?<![\p{L}\p{N}_])(ai\s+cũng|không\s+ai|bất\s+kỳ\s+ai|bất\s+cứ\s+ai|là\s+ai|của\s+ai|cho\s+ai|với\s+ai)(?![\p{L}\p{N}_])/giu;

export function autoDetectGoal(topic) {
  const raw = String(topic ?? '').trim();
  if (!raw) return 'chia-se';
  const lower = raw.toLowerCase();
  const folded = stripVietnameseDiacritics(raw);

  const scores = new Map();
  for (const rule of GOAL_KEYWORD_RULES) {
    let total = 0;
    for (const [phrase, weight] of rule.diacritic_phrases) {
      const hits = countPhraseHits(lower, phrase);
      if (hits > 0) total += hits * weight;
    }
    if (total === 0) {
      for (const [phrase, weight] of rule.folded_phrases) {
        const hits = countPhraseHits(folded, phrase);
        if (hits > 0) total += hits * weight;
      }
    }
    if (rule.goal === 'cong-nghe') {
      // Detect standalone "AI" cleanly without misclassifying Vietnamese pronoun "ai cũng / không ai"
      const scrubbed = lower.replace(VIETNAMESE_PRONOUN_AI_RE, ' ');
      const upperAiHits = [...raw.matchAll(/(?<![\p{L}\p{N}_])AI(?![\p{L}\p{N}_])/gu)].length;
      const lowerAiHits = countPhraseHits(scrubbed, 'ai');
      if (upperAiHits > 0) total += upperAiHits * 2.5;
      else if (lowerAiHits > 0) total += lowerAiHits * 2.0;
    }
    if (total > 0) {
      scores.set(rule.goal, Number(total.toFixed(2)));
    }
  }

  if (scores.size === 0) return 'chia-se';

  let bestGoal = 'chia-se';
  let bestScore = 0;
  for (const [goal, sc] of scores.entries()) {
    if (sc > bestScore) {
      bestScore = sc;
      bestGoal = goal;
    }
  }
  return bestGoal;
}

export function chooseRecommendedTemplate(goal, availableTemplateIds = [], topic = '') {
  const availSet = new Set(availableTemplateIds);
  const folded = stripVietnameseDiacritics(topic);

  let candidates = [...(GOAL_METADATA[goal]?.candidate_templates || GOAL_METADATA['chia-se'].candidate_templates)];

  if (goal === 'hoc-thuat' && /(tieng anh|song ngu|ielts|toeic|tu vung|ipa)/.test(folded)) {
    candidates = ['bilingual-edu', ...candidates];
  } else if (goal === 'chia-se' && /(cat giay|ke chuyen|ngu ngon|hanh trinh)/.test(folded)) {
    candidates = ['papercut-reel', ...candidates];
  }

  for (const id of candidates) {
    if (availSet.size === 0 || availSet.has(id)) {
      return id;
    }
  }

  for (const fallback of ['elevated-editorial', 'bds-map-3d', 'comic-hype', 'isometric-keynote', 'bilingual-edu', 'papercut-reel']) {
    if (availSet.has(fallback)) return fallback;
  }
  return availableTemplateIds[0] || 'elevated-editorial';
}

function cleanFocusWords(topic, maxWords = 5) {
  const cleaned = String(topic ?? '')
    .replace(/[.!?…;:"'()[\]{}]+/g, ' ')
    .replace(/\b(?:à|ờ|ừm|ờm)\b/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (words.length === 0) return 'ý tưởng mới';
  return words.slice(0, maxWords).join(' ');
}

export function buildQuickStarterPack(topic, goal) {
  const focus = cleanFocusWords(topic, 5);
  const packs = {
    bds: {
      hook: `Tâm điểm mới: ${focus}.`,
      points: [
        'Vị trí kết nối trục giao thông rất thuận tiện.',
        'Tiện ích nội khu đồng bộ cho gia đình trẻ.',
        'Không gian thoáng đãng, pháp lý rõ ràng.',
      ],
      cta: 'Nhắn tin ngay để nhận sơ đồ vị trí.',
    },
    fnb: {
      hook: `Góc ngon mới: ${focus}.`,
      points: [
        'Nguyên liệu tươi chuẩn bị mới mỗi sáng sớm.',
        'Vị đậm đà, lên món nóng hổi vừa miệng.',
        'Không gian ấm cúng, hợp đi cùng bạn bè.',
      ],
      cta: 'Ghé quán thưởng thức hoặc đặt ngay hôm nay.',
    },
    'ban-hang': {
      hook: `Đáng thử ngay: ${focus}.`,
      points: [
        'Thiết kế tinh gọn, dùng tiện ngay mỗi ngày.',
        'Chất liệu bền đẹp, tiết kiệm nhiều thời gian.',
        'Đóng gói chỉn chu, đổi trả minh bạch.',
      ],
      cta: 'Bấm giỏ hàng góc trái nhận ưu đãi ngay.',
    },
    'cong-nghe': {
      hook: `Giải pháp mới: ${focus}.`,
      points: [
        'Tự động hóa việc lặp lại trong vài giây.',
        'Chạy mượt cục bộ, giữ an toàn dữ liệu.',
        'Giao diện trực quan, người mới dùng được ngay.',
      ],
      cta: 'Lưu video và trải nghiệm thử ngay hôm nay.',
    },
    podcast: {
      hook: `Góc nhìn thật: ${focus}.`,
      points: [
        'Nhiều người bận cả ngày nhưng vẫn giậm chân.',
        'Khác biệt nằm ở việc giữ đúng trọng tâm.',
        'Làm sâu mỗi ngày tạo kết quả bền vững.',
      ],
      cta: 'Theo dõi kênh để nghe trọn tập trò chuyện.',
    },
    'hoc-thuat': {
      hook: `Ghi nhớ nhanh: ${focus}.`,
      points: [
        'Hiểu rõ bản chất trước khi làm bài tập.',
        'Ghi lại ý chính bằng sơ đồ thật gọn.',
        'Áp dụng ngay vào một ví dụ cụ thể.',
      ],
      cta: 'Lưu bài học này để ôn lại khi cần.',
    },
    'chia-se': {
      hook: `Góc chia sẻ: ${focus}.`,
      points: [
        'Bắt đầu thật nhỏ để giữ nhịp đều đặn.',
        'Ghi lại kết quả giúp thấy rõ tiến bộ.',
        'Sự đều đặn luôn thắng cảm hứng ngắn hạn.',
      ],
      cta: 'Lưu lại áp dụng và chia sẻ cảm nhận nhé.',
    },
  };

  const chosen = packs[goal] || packs['chia-se'];
  const narration = [chosen.hook, ...chosen.points, chosen.cta].join(' ');
  return {
    hook: chosen.hook,
    points: chosen.points,
    cta: chosen.cta,
    narration,
  };
}

function buildNextStepsGuide({ absOutDir, scriptFile, htmlPath, narration }) {
  const safeOut = absOutDir;
  const voiceOut = path.join(safeOut, 'voice.wav');
  return [
    {
      step: 1,
      id: 'tts',
      title_vi: 'Bước 1: Thu hoặc lồng giọng đọc tiếng Việt 48kHz (reels tts)',
      description_vi: 'Sinh tệp giọng đọc tự nhiên từ kịch bản vừa tạo, tự động xuất kèm phụ đề .srt khớp câu.',
      command: `reels tts --text "@${scriptFile}" --out "${voiceOut}"`,
      inline_command: `reels tts --text "${narration.replace(/"/g, '\\"')}" --out "${voiceOut}"`,
    },
    {
      step: 2,
      id: 'theme-swap',
      title_vi: 'Bước 2: Đổi bảng màu thương hiệu tức thì tốn 0 token (reels theme-swap)',
      description_vi: 'Đổi màu chủ đạo (coral-gradient, cobalt-pro, emerald-fresh, neon-cyber...) trực tiếp vào trang xem trước mà không cần gọi lại AI.',
      command: `reels theme-swap --project "${safeOut}" --theme coral-gradient --apply-html "${htmlPath}"`,
    },
    {
      step: 3,
      id: 'studio',
      title_vi: 'Bước 3: Mở bàn dựng trực quan trên trình duyệt (reels studio)',
      description_vi: 'Xem thử khung dọc 9:16 kèm lưới vùng an toàn TikTok/Reels, ghim điểm cần sửa lên khung hình và kiểm định âm thanh -14 LUFS.',
      command: `reels studio --project "${safeOut}"`,
    },
  ];
}

// ============================================================================
// KHO 30 MẪU PROMPT ĐẠO DIỄN TIẾNG VIỆT THỰC CHIẾN (6 NHÓM × 5 MẪU)
// ============================================================================
export const PROMPT_CATEGORIES = Object.freeze([
  { id: 'ban-hang', label_vi: 'Bán hàng, E-Commerce & Quảng cáo chuyển đổi' },
  { id: 'xay-kenh', label_vi: 'Xây kênh chuyên gia, Giáo dục & Chia sẻ giá trị' },
  { id: 'bat-dong-san', label_vi: 'Bất động sản, Quy hoạch & Bản đồ hạ tầng' },
  { id: 'fnb-local', label_vi: 'F&B, Quán cà phê, Nhà hàng & Cửa hàng địa phương' },
  { id: 'cat-clip-podcast', label_vi: 'Cắt clip dài, Podcast, Talkshow & CapCut Draft' },
  { id: '3d-ban-do', label_vi: 'Hoạt hình 3D, Bản đồ bay & Đồ họa cắt giấy' },
]);

function makeDirectorPrompt({
  id,
  category,
  title_vi,
  best_for_vi,
  duration_sec,
  recommended_template,
  recommended_command,
  default_niche,
  default_cta,
  source_line,
  style_line,
  mood_line,
  output_line,
}) {
  return Object.freeze({
    id,
    category,
    title_vi,
    best_for_vi,
    duration_sec,
    recommended_command,
    recommended_template,
    variables: Object.freeze(['topic', 'niche', 'cta']),
    defaults: Object.freeze({
      niche: default_niche,
      cta: default_cta,
    }),
    prompt_template: [
      `Hãy đóng vai Đạo diễn Reels Studio dựng video dọc 9:16 (1080x1920) hoàn chỉnh cho chủ đề: "{{topic}}".`,
      `- [1. Nguồn & Khách hàng]: ${source_line} Nhắm đúng tệp {{niche}}.`,
      `- [2. Phong cách hình ảnh]: ${style_line} Ưu tiên mẫu "${recommended_template}" trong Reels Studio, bố cục thoáng, chữ không lấn vùng an toàn TikTok/Reels.`,
      `- [3. Cảm xúc & Nhịp âm thanh]: ${mood_line} Câu mở đầu tối đa 8 chữ, giọng đọc tiếng Việt 48kHz tự nhiên, chuẩn hóa âm lượng -14 LUFS sạch không rè.`,
      `- [4. Đầu ra bàn giao]: ${output_line} Kết thúc bằng lời kêu gọi: "{{cta}}". Không chèn watermark.`,
    ].join('\n'),
  });
}

export const DIRECTOR_PROMPTS = Object.freeze([
  // --- NHÓM 1: ban-hang (5 mẫu) ---
  makeDirectorPrompt({
    id: 'bh-01-pas-3s',
    category: 'ban-hang',
    title_vi: 'Quảng cáo Nỗi đau → Giải pháp 3 giây đầu (Công thức PAS)',
    best_for_vi: 'Chủ shop online, thương hiệu D2C cần video chuyển đổi nhanh',
    duration_sec: 15,
    recommended_template: 'comic-hype',
    recommended_command: 'reels quick "{{topic}}" --goal ban-hang --template comic-hype --duration 15 --out-dir ./out-pas',
    default_niche: 'người mua sắm online bận rộn',
    default_cta: 'Bấm giỏ hàng bên dưới để nhận ưu đãi hôm nay',
    source_line: 'Xoáy thẳng vào bất tiện thường gặp khi chưa dùng "{{topic}}" rồi đưa giải pháp trực diện ngay giây thứ 4.',
    style_line: 'Khung truyện tranh tương phản cao, thẻ chữ bật nảy rõ nét theo từng nhịp giải quyết vấn đề.',
    mood_line: 'Nhịp nhanh, dứt khoát, giàu năng lượng, có điểm nhấn SFX pop nhẹ khi chuyển ý.',
    output_line: 'Xuất bản xem trước HTML 9:16 kèm kịch bản thoại 40 từ đã kiểm qua vi-script và hướng dẫn thu giọng VieNeu.',
  }),
  makeDirectorPrompt({
    id: 'bh-02-so-sanh-4-lua-chon',
    category: 'ban-hang',
    title_vi: 'Bảng So sánh Trực diện 4 Phương án Chốt Ưu thế Sản phẩm',
    best_for_vi: 'Sản phẩm có ưu thế rõ về chi phí, tốc độ hoặc độ bền',
    duration_sec: 15,
    recommended_template: 'option-compare',
    recommended_command: 'reels template render option-compare --title "{{topic}}" --subtitle "{{cta}}" --duration 15 --out-dir ./out-compare',
    default_niche: 'khách hàng đang phân vân so sánh giá và chất lượng',
    default_cta: 'Nhắn tin nhận bảng báo giá chi tiết phù hợp nhu cầu',
    source_line: 'Đặt "{{topic}}" cạnh 3 cách làm cũ tốn kém để khách thấy ngay chênh lệch về thời gian và chi phí.',
    style_line: 'Ma trận 4 hàng rõ ràng, làm nổi bật hàng chiến thắng bằng viền sáng nổi bật.',
    mood_line: 'Thuyết phục bằng con số thực tế, giọng đọc điềm tĩnh, đáng tin cậy, không dùng từ cam kết quá đà.',
    output_line: 'Xuất giao diện so sánh 9:16 sắc nét kèm tệp dữ liệu JSON dễ sửa giá khi đổi chương trình.',
  }),
  makeDirectorPrompt({
    id: 'bh-03-tin-nhan-khach-that',
    category: 'ban-hang',
    title_vi: 'Kịch bản Tin nhắn Khách hỏi & Phản hồi Thực tế (Chat Story)',
    best_for_vi: 'Dịch vụ tư vấn, mỹ phẩm, phụ kiện, đồ gia dụng thông minh',
    duration_sec: 12,
    recommended_template: 'viral-skits',
    recommended_command: 'reels template render viral-skits --title "{{topic}}" --subtitle "{{cta}}" --duration 12 --out-dir ./out-chat',
    default_niche: 'khách hàng thích xem tình huống đời thực trước khi chốt đơn',
    default_cta: 'Để lại bình luận để shop tư vấn đúng mẫu cho bạn',
    source_line: 'Dựng đoạn hội thoại 4 tin nhắn ngắn giải đáp thắc mắc thật nhất về "{{topic}}".',
    style_line: 'Giao diện bong bóng chat 2 chiều hiện tuần tự khớp nhịp gõ tin nhắn.',
    mood_line: 'Gần gũi, chân thật như bạn bè tư vấn, không mang cảm giác quảng cáo cứng nhắc.',
    output_line: 'Xuất HTML hoạt cảnh chat 9:16 mượt 30fps kèm lời thoại ngắn gọn dễ lồng tiếng.',
  }),
  makeDirectorPrompt({
    id: 'bh-04-flash-sale-combo',
    category: 'ban-hang',
    title_vi: 'Video Mở bán Ưu đãi Giới hạn & Deal Combo Ngắn gọn',
    best_for_vi: 'Chiến dịch sale ngày đôi, xả kho cuối mùa, ra mắt combo tiết kiệm',
    duration_sec: 10,
    recommended_template: 'comic-hype',
    recommended_command: 'reels template render comic-hype --title "{{topic}}" --subtitle "{{cta}}" --duration 10 --out-dir ./out-flashsale',
    default_niche: 'khách săn ưu đãi dịp cuối tuần',
    default_cta: 'Chốt combo ngay trước khi hết suất ưu đãi',
    source_line: 'Tóm gọn giá trị quà tặng kèm và mức tiết kiệm thực tế của "{{topic}}" trong đúng 3 khung hình.',
    style_line: 'Màu vàng cam bắt mắt, hiệu ứng tia sáng nhấn mạnh mức ưu đãi rõ ngay trên màn hình điện thoại.',
    mood_line: 'Sôi động, khẩn trương vừa đủ, giữ nhịp đọc rõ chữ để người xem nắm trọn thông tin trong 10 giây.',
    output_line: 'Xuất khung hình 1080x1920 sẵn sàng render MP4 30fps để chạy quảng cáo chuyển đổi.',
  }),
  makeDirectorPrompt({
    id: 'bh-05-unbox-3-diem-khac-biet',
    category: 'ban-hang',
    title_vi: 'Đập hộp & 3 Điểm Khác biệt Đáng tiền Trong 15 Giây',
    best_for_vi: 'Đồ công nghệ, thời trang thiết kế, quà tặng cao cấp',
    duration_sec: 15,
    recommended_template: 'elevated-editorial',
    recommended_command: 'reels quick "{{topic}}" --goal ban-hang --template elevated-editorial --duration 15 --out-dir ./out-unbox',
    default_niche: 'người tiêu dùng kỹ tính ưu tiên chất lượng hoàn thiện',
    default_cta: 'Xem chi tiết thông số ở link ghim đầu trang',
    source_line: 'Chọn lọc 3 chi tiết thiết kế đắt giá nhất khiến "{{topic}}" vượt trội so với hàng đại trà.',
    style_line: 'Phong cách biên tập Sáng ↔ Tối sang trọng, tôn vinh chất liệu và độ hoàn thiện sản phẩm.',
    mood_line: 'Tinh tế, gãy gọn, tạo cảm giác cao cấp và an tâm về nguồn gốc xuất xứ.',
    output_line: 'Xuất bộ HTML + kịch bản 3 nhịp kèm hướng dẫn đổi màu thương hiệu bằng Zero-Token theme-swap.',
  }),

  // --- NHÓM 2: xay-kenh (5 mẫu) ---
  makeDirectorPrompt({
    id: 'xk-01-editorial-sang-toi',
    category: 'xay-kenh',
    title_vi: 'Video Chuyên gia Sáng ↔ Tối Chấm bi (Elevated Editorial)',
    best_for_vi: 'Founder, cố vấn kinh doanh, creator chia sẻ tư duy & kỹ năng',
    duration_sec: 15,
    recommended_template: 'elevated-editorial',
    recommended_command: 'reels quick "{{topic}}" --goal chia-se --template elevated-editorial --duration 15 --out-dir ./out-editorial',
    default_niche: 'người đi làm và chủ doanh nghiệp nhỏ muốn nâng cấp tư duy',
    default_cta: 'Lưu video này lại để áp dụng ngay trong tuần mới',
    source_line: 'Chắt lọc 1 góc nhìn sắc bén, đi ngược lối mòn phổ biến xoay quanh "{{topic}}".',
    style_line: 'Chuyển cảnh luân phiên nền giấy sáng và nền tối chấm bi, tiêu đề Serif nghiêng điểm xuyết thanh tiến độ.',
    mood_line: 'Điềm đạm, sâu sắc, ngắt nghỉ đúng phách để người xem kịp suy ngẫm và bấm lưu.',
    output_line: 'Xuất trọn bộ HTML xem trước, kịch bản đạt điểm cao trên vi-script và lệnh lồng giọng VieNeu 48kHz.',
  }),
  makeDirectorPrompt({
    id: 'xk-02-bang-trang-ve-tay',
    category: 'xay-kenh',
    title_vi: 'Giải thích Quy trình 3 Bước Trên Bảng trắng Vẽ tay (Rough.js)',
    best_for_vi: 'Giảng viên, coach, kỹ sư chia sẻ quy trình làm việc dễ hiểu',
    duration_sec: 15,
    recommended_template: 'rough-whiteboard',
    recommended_command: 'reels template render rough-whiteboard --title "{{topic}}" --subtitle "{{cta}}" --duration 15 --out-dir ./out-whiteboard',
    default_niche: 'người mới bắt đầu cần lộ trình từng bước rõ ràng',
    default_cta: 'Theo dõi kênh để nhận thêm sơ đồ thực hành mỗi tuần',
    source_line: 'Chia nhỏ "{{topic}}" thành 3 bước nối tiếp nhau mà bất kỳ người mới nào cũng làm theo được.',
    style_line: 'Nét bút mực vẽ tay Rough.js trên nền giấy kem ấm mắt, mũi tên nối từng khối rõ ràng.',
    mood_line: 'Thân thiện, mạch lạc như một người anh đi trước đang vẽ sơ đồ hướng dẫn trực tiếp.',
    output_line: 'Xuất trang HTML kèm thư viện rough.min.js chạy offline 100% và sẵn sàng render MP4.',
  }),
  makeDirectorPrompt({
    id: 'xk-03-so-do-tu-duy-mindmap',
    category: 'xay-kenh',
    title_vi: 'Sơ đồ Tư duy Tự vẽ nhánh Tóm tắt Kiến thức Cốt lõi',
    best_for_vi: 'Kênh tóm tắt sách, hệ thống hóa kiến thức, ôn tập kỹ năng',
    duration_sec: 12,
    recommended_template: 'mindmap-pan',
    recommended_command: 'reels template render mindmap-pan --title "{{topic}}" --subtitle "{{cta}}" --duration 12 --out-dir ./out-mindmap',
    default_niche: 'sinh viên và người tự học thích tóm tắt trực quan',
    default_cta: 'Chụp màn hình sơ đồ này để tra cứu nhanh khi cần',
    source_line: 'Tổ chức "{{topic}}" thành 1 gốc trung tâm và 3 nhánh kiến thức cốt lõi dễ nhớ nhất.',
    style_line: 'Sơ đồ nhánh cây xuất hiện tuần tự từ gốc ra lá với màu nhấn phân biệt từng nhóm ý.',
    mood_line: 'Gọn gàng, sáng sủa, truyền cảm giác làm chủ toàn cảnh vấn đề chỉ trong 12 giây.',
    output_line: 'Xuất hoạt cảnh Mindmap 9:16 tối ưu cho lượt Lưu (Saves) và Chia sẻ (Shares).',
  }),
  makeDirectorPrompt({
    id: 'xk-04-song-ngu-luyen-nghe',
    category: 'xay-kenh',
    title_vi: 'Bài giảng Song ngữ Anh - Việt Kèm Phiên âm Chuẩn',
    best_for_vi: 'Giáo viên tiếng Anh, kênh học ngoại ngữ giao tiếp công sở',
    duration_sec: 15,
    recommended_template: 'bilingual-edu',
    recommended_command: 'reels quick "{{topic}}" --goal hoc-thuat --template bilingual-edu --duration 15 --out-dir ./out-bilingual',
    default_niche: 'người đi làm muốn nói tiếng Anh tự nhiên nơi công sở',
    default_cta: 'Đọc to theo 3 lần và lưu lại để luyện mỗi sáng',
    source_line: 'Chọn 3 cụm từ thực tế nhất về "{{topic}}" kèm phiên âm IPA và nghĩa tiếng Việt sát ngữ cảnh.',
    style_line: 'Thẻ học từ vựng tương phản rõ giữa câu gốc, phiên âm IPA và dòng dịch tiếng Việt.',
    mood_line: 'Nhịp vừa phải, rõ từng âm tiết, khuyến khích người xem nhẩm đọc theo ngay khi xem.',
    output_line: 'Xuất thẻ bài giảng 9:16 sạch đẹp kèm kịch bản lời dẫn tiếng Việt không chứa từ đệm thừa.',
  }),
  makeDirectorPrompt({
    id: 'xk-05-phong-su-bao-chi-vox',
    category: 'xay-kenh',
    title_vi: 'Phóng sự Phân tích Số liệu Phong cách Báo chí (Vox Collage)',
    best_for_vi: 'Kênh phân tích kinh tế, xu hướng thị trường, case study kinh doanh',
    duration_sec: 15,
    recommended_template: 'vox-collage',
    recommended_command: 'reels template render vox-collage --title "{{topic}}" --subtitle "{{cta}}" --duration 15 --out-dir ./out-vox',
    default_niche: 'độc giả quan tâm phân tích thị trường và số liệu thực chứng',
    default_cta: 'Bình luận góc nhìn của bạn về xu hướng này bên dưới',
    source_line: 'Bóc tách "{{topic}}" qua 3 con số biết nói, có đối chiếu nguyên nhân và hệ quả rõ ràng.',
    style_line: 'Nền giấy báo halftone kết hợp vệt bút dạ vàng highlight tiêu đề và các ô thống kê đậm nét.',
    mood_line: 'Sắc sảo, khách quan, cuốn hút người xem từ con số bất ngờ đầu tiên đến kết luận cuối.',
    output_line: 'Xuất phóng sự đồ họa 9:16 chuẩn biên tập báo chí hiện đại, 0 watermark.',
  }),

  // --- NHÓM 3: bat-dong-san (5 mẫu) ---
  makeDirectorPrompt({
    id: 'bds-01-ban-do-ket-noi-3d',
    category: 'bat-dong-san',
    title_vi: 'Bản đồ 3D Tuyến Hạ tầng Kết nối Trung tâm Theo Phút Di chuyển',
    best_for_vi: 'Chuyên viên tư vấn BĐS, sàn phân phối dự án khu đô thị & căn hộ',
    duration_sec: 14,
    recommended_template: 'bds-map-3d',
    recommended_command: 'reels quick "{{topic}}" --goal bds --template bds-map-3d --duration 14 --out-dir ./out-bds-map',
    default_niche: 'gia đình trẻ và nhà đầu tư tìm bất động sản kết nối thuận tiện',
    default_cta: 'Nhắn tin nhận bản đồ lộ trình và bảng hàng thực tế',
    source_line: 'Trình bày 3 chặng kết nối thực tế từ "{{topic}}" tới các tiện ích trọng điểm kèm số km và số phút.',
    style_line: 'Bản đồ kiến trúc nghiêng 3D nền tối sang trọng, điểm dừng vàng rực nổi bật trên màn hình dọc.',
    mood_line: 'Chuyên nghiệp, minh bạch số liệu khoảng cách, tạo niềm tin vững chắc về vị trí thực tế.',
    output_line: 'Xuất HTML bản đồ 3D offline-safe kèm hướng dẫn nâng cấp lộ trình tọa độ thật bằng lệnh map-route.',
  }),
  makeDirectorPrompt({
    id: 'bds-02-tien-do-vanh-dai',
    category: 'bat-dong-san',
    title_vi: 'Phân tích Đòn bẩy Quy hoạch Tuyến Vành đai & Cầu Mới',
    best_for_vi: 'Kênh review hạ tầng đô thị, bất động sản đón sóng giao thông',
    duration_sec: 15,
    recommended_template: 'bds-map-3d',
    recommended_command: 'reels template render bds-map-3d --title "{{topic}}" --subtitle "{{cta}}" --duration 15 --out-dir ./out-infra',
    default_niche: 'nhà đầu tư trung và dài hạn theo dõi tiến độ hạ tầng',
    default_cta: 'Theo dõi kênh để cập nhật tiến độ thực địa hàng tháng',
    source_line: 'Làm rõ tuyến giao thông trong "{{topic}}" rút ngắn thời gian di chuyển giữa các khu vực ra sao.',
    style_line: 'Thẻ chặng đường hiện tuần tự theo mốc km với màu vàng kim trên nền xanh đêm đô thị.',
    mood_line: 'Rõ ràng, khách quan, dùng mốc địa danh thật thay vì lời quảng cáo hoa mỹ.',
    output_line: 'Xuất video đồ họa lộ trình hạ tầng 1080x1920 sắc nét để đăng Reels và gửi Zalo cho khách.',
  }),
  makeDirectorPrompt({
    id: 'bds-03-so-sanh-phan-khu',
    category: 'bat-dong-san',
    title_vi: 'Ma trận So sánh 4 Phân khu / Căn hộ Giúp Khách Dễ Chọn',
    best_for_vi: 'Môi giới chuyên sâu một đại đô thị hoặc khu vực có nhiều dự án cạnh nhau',
    duration_sec: 15,
    recommended_template: 'option-compare',
    recommended_command: 'reels template render option-compare --title "{{topic}}" --subtitle "{{cta}}" --duration 15 --out-dir ./out-bds-compare',
    default_niche: 'người mua ở thực đang cân đối tài chính và tiện ích trường học',
    default_cta: 'Gửi nhu cầu tài chính để nhận phiếu so sánh 1 trang',
    source_line: 'Đặt 4 lựa chọn xoay quanh "{{topic}}" lên bàn cân về mật độ, tiện ích, pháp lý và tầm giá.',
    style_line: 'Bảng đối chiếu 4 dòng gọn mắt, nhấn sáng phương án cân bằng tốt nhất cho người mua ở thực.',
    mood_line: 'Tư vấn tận tâm như cố vấn riêng của khách hàng, phân tích ưu nhược điểm công tâm.',
    output_line: 'Xuất bảng so sánh chuyển động 9:16 giúp khách dễ chụp màn hình gửi cho người thân bàn bạc.',
  }),
  makeDirectorPrompt({
    id: 'bds-04-review-can-ho-thuc-te',
    category: 'bat-dong-san',
    title_vi: 'Review Thiết kế Layout Căn hộ & 3 Điểm Cộng Công năng',
    best_for_vi: 'Kiến trúc sư nội thất, tư vấn căn hộ chung cư, homestay',
    duration_sec: 15,
    recommended_template: 'elevated-editorial',
    recommended_command: 'reels quick "{{topic}}" --goal bds --template elevated-editorial --duration 15 --out-dir ./out-layout',
    default_niche: 'vợ chồng trẻ tìm căn hộ thoáng gió và tối ưu diện tích',
    default_cta: 'Đặt lịch tham quan nhà mẫu thực tế cuối tuần này',
    source_line: 'Chỉ ra 3 điểm thông minh trong bố trí mặt bằng, hướng nắng gió và logia của "{{topic}}".',
    style_line: 'Editorial tối giản chuẩn tạp chí kiến trúc, chữ thanh lịch không che chi tiết không gian.',
    mood_line: 'Ấm áp, gợi mở cảm giác tổ ấm tiện nghi và đáng sống mỗi ngày.',
    output_line: 'Xuất gói kịch bản thuyết minh 40 từ kèm bản xem trước HTML và gợi ý phối nhạc cinematic.',
  }),
  makeDirectorPrompt({
    id: 'bds-05-bai-toan-dong-tien-bds',
    category: 'bat-dong-san',
    title_vi: 'Phóng sự Bài toán Dòng tiền Cho thuê & Tỷ suất Khai thác',
    best_for_vi: 'Cố vấn tài chính cá nhân, chuyên gia bất động sản dòng tiền',
    duration_sec: 15,
    recommended_template: 'vox-collage',
    recommended_command: 'reels template render vox-collage --title "{{topic}}" --subtitle "{{cta}}" --duration 15 --out-dir ./out-cashflow',
    default_niche: 'nhà đầu tư ưu tiên dòng tiền khai thác thực tế hàng tháng',
    default_cta: 'Nhắn tin nhận bảng tính dòng tiền Excel miễn phí',
    source_line: 'Bóc tách chi phí vốn, giá thuê thực tế và tỷ lệ lấp đầy của "{{topic}}" bằng 3 thẻ số liệu thật.',
    style_line: 'Phong cách báo chí tài chính Vox Halftone với ô thống kê lớn dễ đọc ngay trên điện thoại.',
    mood_line: 'Thận trọng, minh bạch, tuyệt đối tuân thủ kiểm duyệt không hứa hẹn lợi nhuận chắc chắn.',
    output_line: 'Xuất đồ họa tài chính BĐS 9:16 đạt chuẩn chính sách quảng cáo các nền tảng.',
  }),

  // --- NHÓM 4: fnb-local (5 mẫu) ---
  makeDirectorPrompt({
    id: 'fnb-01-khai-truong-quan-moi',
    category: 'fnb-local',
    title_vi: 'Khai trương Quán Cà phê / Quán ăn Hút Khách Bán kính 3km',
    best_for_vi: 'Chủ quán cà phê, trà sữa, tiệm bánh, quán ăn địa phương mới mở',
    duration_sec: 12,
    recommended_template: 'comic-hype',
    recommended_command: 'reels quick "{{topic}}" --goal fnb --duration 12 --out-dir ./out-fnb-open',
    default_niche: 'giới trẻ và dân văn phòng làm việc quanh khu vực quán',
    default_cta: 'Rủ bạn thân ghé quán nhận ưu đãi khai trương tuần này',
    source_line: 'Làm nổi bật món đặc trưng, góc ngồi đẹp và ưu đãi mừng mở cửa của "{{topic}}".',
    style_line: 'Màu sắc tươi tắn kích thích vị giác, nhịp cắt vui tươi thu hút ngay trong 2 giây đầu.',
    mood_line: 'Hào hứng, hiếu khách, tạo cảm giác muốn lưu địa chỉ đi thử ngay cuối tuần.',
    output_line: 'Xuất ngay trang video 9:16 kèm kịch bản thoại gọn gàng và hướng dẫn xuất bản nhẹ gửi Zalo.',
  }),
  makeDirectorPrompt({
    id: 'fnb-02-combo-trua-van-phong',
    category: 'fnb-local',
    title_vi: 'Giới thiệu Combo Bữa trưa Nhanh Gọn Cho Dân Văn phòng',
    best_for_vi: 'Bếp ăn văn phòng, quán cơm trưa, tiệm salad & đồ ăn healthy',
    duration_sec: 12,
    recommended_template: 'viral-skits',
    recommended_command: 'reels template render viral-skits --title "{{topic}}" --subtitle "{{cta}}" --duration 12 --out-dir ./out-lunch',
    default_niche: 'nhân viên văn phòng luôn đau đầu hỏi trưa nay ăn gì',
    default_cta: 'Đặt trước 10h30 để giao nóng tận sảnh tòa nhà',
    source_line: 'Dựng đoạn tin nhắn đồng nghiệp rủ nhau đặt "{{topic}}" vì lên món nhanh và đủ dinh dưỡng.',
    style_line: 'Khung chat sinh động điểm rõ mức giá combo và thời gian giao hàng đúng giờ nghỉ trưa.',
    mood_line: 'Nhẹ nhàng, dí dỏm đúng tâm lý dân công sở giờ nghỉ trưa.',
    output_line: 'Xuất video 9:16 12 giây cực gọn để chạy quảng cáo bán kính 2km quanh cụm cao ốc.',
  }),
  makeDirectorPrompt({
    id: 'fnb-03-hau-truong-bep-sach',
    category: 'fnb-local',
    title_vi: 'Câu chuyện Nguyên liệu Tươi Mỗi Sáng & Quy trình Bếp Sạch',
    best_for_vi: 'Nhà hàng gia đình, tiệm bánh thủ công, thương hiệu thực phẩm sạch',
    duration_sec: 15,
    recommended_template: 'papercut-reel',
    recommended_command: 'reels template render papercut-reel --title "{{topic}}" --subtitle "{{cta}}" --duration 15 --out-dir ./out-kitchen',
    default_niche: 'khách hàng gia đình coi trọng vệ sinh và nguyên liệu tự nhiên',
    default_cta: 'Ghé bếp thưởng thức mẻ mới ra lò mỗi sáng nhé',
    source_line: 'Kể hành trình 3 bước từ khâu chọn nguyên liệu lúc sáng sớm tới thành phẩm nóng hổi của "{{topic}}".',
    style_line: 'Hoạt hình cắt giấy nhiều lớp màu kem ấm áp, gợi nét thủ công tỉ mỉ và tận tâm.',
    mood_line: 'Ấm cúng, chân thành, khơi dậy sự tin tưởng vào tâm huyết của người đầu bếp.',
    output_line: 'Xuất hoạt cảnh cắt giấy 3 lớp 9:16 độc đáo giúp quán khác biệt hẳn giữa rừng video quay vội.',
  }),
  makeDirectorPrompt({
    id: 'fnb-04-top-3-mon-signature',
    category: 'fnb-local',
    title_vi: 'Điểm danh 3 Món Best-Seller Khách Lần đầu Ghé Quán Phải Thử',
    best_for_vi: 'Nhà hàng, quán nhậu lịch sự, quán cà phê specialty, tiệm chè',
    duration_sec: 15,
    recommended_template: 'elevated-editorial',
    recommended_command: 'reels quick "{{topic}}" --goal fnb --template elevated-editorial --duration 15 --out-dir ./out-signature',
    default_niche: 'thực khách lần đầu biết tới quán đang muốn chọn món ngon nhất',
    default_cta: 'Lưu thực đơn 3 món này cho buổi hẹn tối nay',
    source_line: 'Giới thiệu 3 món làm nên tên tuổi của "{{topic}}" kèm hương vị đặc trưng riêng có.',
    style_line: 'Thẻ giới thiệu thực đơn tinh tế như cẩm nang ẩm thực, chữ to rõ dễ đọc.',
    mood_line: 'Cuốn hút, gợi vị giác tự nhiên bằng từ ngữ tả hương vị cụ thể.',
    output_line: 'Xuất bộ HTML + kịch bản thuyết minh chuẩn nhịp 15 giây để ghép cùng cảnh quay cận món ăn.',
  }),
  makeDirectorPrompt({
    id: 'fnb-05-duong-den-quan-3d',
    category: 'fnb-local',
    title_vi: 'Bản đồ Chỉ đường 3D Tới Cửa hàng / Quán Trong Hẻm Không Sợ Lạc',
    best_for_vi: 'Quán cà phê ẩn mình trong hẻm, studio chụp ảnh, spa, salon tóc',
    duration_sec: 12,
    recommended_template: 'bds-map-3d',
    recommended_command: 'reels template render bds-map-3d --title "{{topic}}" --subtitle "{{cta}}" --duration 12 --out-dir ./out-store-map',
    default_niche: 'khách hàng mới muốn tìm đường tới cửa hàng nhanh không bị đi nhầm',
    default_cta: 'Lưu video chỉ đường này trước khi xuất phát nhé',
    source_line: 'Hướng dẫn 3 mốc rẽ dễ nhận biết nhất để đi từ trục đường lớn tới thẳng "{{topic}}".',
    style_line: 'Lộ trình 3 điểm dừng trực quan kèm khoảng cách cụ thể từng đoạn dễ theo dõi.',
    mood_line: 'Chu đáo, rõ ràng, xóa bỏ tâm lý ngại tìm đường của khách mới.',
    output_line: 'Xuất video bản đồ chỉ đường 9:16 để ghim cố định lên đầu trang TikTok, Fanpage và Google Maps.',
  }),

  // --- NHÓM 5: cat-clip-podcast (5 mẫu) ---
  makeDirectorPrompt({
    id: 'ccp-01-autoclip-capcut-draft',
    category: 'cat-clip-podcast',
    title_vi: 'Cắt Tự động Video Dài Ra Top Clip Ngắn 9:16 + Thư mục CapCut Draft',
    best_for_vi: 'Creator có sẵn video YouTube, webinar, bài giảng dài cần băm nhỏ thành Reels',
    duration_sec: 25,
    recommended_template: 'elevated-editorial',
    recommended_command: 'reels autoclip-vn ./input.mp4 --out-dir ./out-clips --top 3 --caption-style karaoke --title "{{topic}}" --capcut',
    default_niche: 'khán giả bận rộn thích xem trích đoạn đắt giá nhất trong 25 giây',
    default_cta: 'Xem bản đầy đủ trên kênh chính để nắm trọn quy trình',
    source_line: 'Quét phụ đề sẵn có hoặc thoại tiếng Việt của video về "{{topic}}", chấm điểm câu mở đầu và lọc bỏ khoảng lặng.',
    style_line: 'Khung dọc 9:16 phủ kín hoặc chia đôi, phụ đề Karaoke tiếng Việt không vỡ dấu kèm project CapCut Desktop.',
    mood_line: 'Giữ trọn cảm xúc tự nhiên của người nói, cắt gọn đoạn ngập ngừng mà không làm hụt hơi.',
    output_line: 'Xuất loạt MP4 9:16 kèm thư mục draft_content.json mở sửa tiếp được ngay trên CapCut máy tính.',
  }),
  makeDirectorPrompt({
    id: 'ccp-02-podcast-2-mat-hormozi',
    category: 'cat-clip-podcast',
    title_vi: 'Cắt Podcast Ngang 16:9 Thành Khung Dọc 2 Mặt Trên / Dưới',
    best_for_vi: 'Host podcast đối thoại 2 người, talkshow phỏng vấn khách mời',
    duration_sec: 30,
    recommended_template: 'elevated-editorial',
    recommended_command: 'reels split-podcast ./podcast.mp4 --out ./out-podcast-9x16.mp4 --layout split-2face --style hormozi --title "{{topic}}"',
    default_niche: 'người nghe podcast yêu thích các đoạn đối đáp sâu sắc',
    default_cta: 'Theo dõi kênh để không bỏ lỡ tập đối thoại tuần tới',
    source_line: 'Trích đoạn đối đáp gay cấn nhất về "{{topic}}" từ tệp quay ngang 2 khách mời.',
    style_line: 'Chia đôi 2 khuôn mặt 1080x960 trên/dưới cân đối, phụ đề Hormozi neo đúng khe giữa y=960 không che miệng.',
    mood_line: 'Tự nhiên, cuốn hút nhờ biểu cảm song song của cả người hỏi lẫn người trả lời.',
    output_line: 'Xuất MP4 1080x1920 đã cân bằng âm thanh 2-pass -14 LUFS kèm biên lai kiểm chứng nguồn.',
  }),
  makeDirectorPrompt({
    id: 'ccp-03-talking-head-punch-zoom',
    category: 'cat-clip-podcast',
    title_vi: 'Hậu kỳ Talking-Head Cắt Khoảng lặng + Phóng Khung 1.12x Luân phiên',
    best_for_vi: 'Chuyên gia tự quay điện thoại nói chuyện trực tiếp trước ống kính',
    duration_sec: 30,
    recommended_template: 'elevated-editorial',
    recommended_command: 'reels talking-head ./raw-talk.mp4 --out ./out-talking-head.mp4 --mode punch --punch-zoom 1.12 --lut crisp --hook "{{topic}}"',
    default_niche: 'người theo dõi kênh chuyên gia thích lối nói chuyện trực diện, gãy gọn',
    default_cta: 'Bình luận câu hỏi của bạn để mình giải đáp ở video sau',
    source_line: 'Lấy video quay thô chủ đề "{{topic}}", tự động cắt khoảng nghỉ thừa trên 0.35 giây.',
    style_line: 'Luân phiên góc chuẩn 1.0x và phóng nhẹ 1.12x giấu vết cắt mượt mắt, áp bộ màu SDR Crisp Social.',
    mood_line: 'Nhịp nói liền mạch, năng lượng cao, âm thanh qua chuỗi lọc phòng thu êm tai.',
    output_line: 'Xuất MP4 9:16 sạch khoảng lặng, màu trong trẻo, sẵn sàng đăng TikTok, Reels và Shorts.',
  }),
  makeDirectorPrompt({
    id: 'ccp-04-livestream-high-energy',
    category: 'cat-clip-podcast',
    title_vi: 'Bắt Đỉnh Cao trào Livestream & Ghép Khung Chia đôi Giữ chân',
    best_for_vi: 'Streamer, nhà bán hàng livestream, diễn giả sự kiện dài hàng giờ',
    duration_sec: 20,
    recommended_template: 'comic-hype',
    recommended_command: 'reels split-gta ./livestream.mp4 --out ./out-live-9x16.mp4 --ratio 50/50 --title "{{topic}}"',
    default_niche: 'người xem lướt nhanh cần khoảnh khắc cao trào ngay lập tức',
    default_cta: 'Bật thông báo lịch livestream tối thứ Sáu hàng tuần',
    source_line: 'Dò tự động 3 đoạn có năng lượng âm thanh bùng nổ nhất trong buổi phát trực tiếp về "{{topic}}".',
    style_line: 'Khung trên bám gương mặt người nói, khung dưới ghép cảnh minh họa chuyển động giữ mắt người xem.',
    mood_line: 'Sôi nổi, giàu tính tương tác như đang ngồi xem trực tiếp tại phiên live.',
    output_line: 'Xuất danh sách mốc giờ cao trào chính xác kèm tệp Short 9:16 hoàn chỉnh.',
  }),
  makeDirectorPrompt({
    id: 'ccp-05-thuyet-minh-vieneu-48khz',
    category: 'cat-clip-podcast',
    title_vi: 'Lọc Giọng Phòng thu & Lồng tiếng Việt VieNeu 48kHz Chuẩn -14 LUFS',
    best_for_vi: 'Kênh faceless thuyết minh tin tức, review phim, tóm tắt tài liệu',
    duration_sec: 20,
    recommended_template: 'vox-collage',
    recommended_command: 'reels tts --text "{{topic}}. {{cta}}" --out ./voice-48khz.wav',
    default_niche: 'khán giả thích nghe thuyết minh tiếng Việt ấm, rõ chữ khi đeo tai nghe',
    default_cta: 'Đăng ký kênh để nghe bản tin phân tích mới mỗi tối',
    source_line: 'Biên tập lời bình tiếng Việt gãy gọn cho chủ đề "{{topic}}", kiểm tra độ dài câu qua vi-script.',
    style_line: 'Kết hợp đồ họa minh họa sắc nét cùng phụ đề đồng bộ chính xác theo tệp âm thanh 48kHz.',
    mood_line: 'Giọng đọc truyền cảm, có trộn Tonal Auto-SFX 80/20 khớp cung nhạc nền mà không lấn tiếng nói.',
    output_line: 'Xuất tệp WAV 48kHz + SRT + bản ghép MP4 đạt đỉnh âm an toàn TP <= -1.5 dBTP, 0 rè.',
  }),

  // --- NHÓM 6: 3d-ban-do (5 mẫu) ---
  makeDirectorPrompt({
    id: 'td-01-hoat-hinh-cat-giay-3-lop',
    category: '3d-ban-do',
    title_vi: 'Hoạt hình Cắt giấy 3 Lớp Bóng đổ Sâu (Papercut Layers 9:16)',
    best_for_vi: 'Kênh kể chuyện ngụ ngôn kinh doanh, giải thích tâm lý học, thương hiệu thủ công',
    duration_sec: 12,
    recommended_template: 'papercut-reel',
    recommended_command: 'reels template render papercut-reel --title "{{topic}}" --subtitle "{{cta}}" --duration 12 --out-dir ./out-papercut',
    default_niche: 'người xem yêu thích phong cách mỹ thuật thủ công ấm áp, có chiều sâu',
    default_cta: 'Chia sẻ câu chuyện này tới người đang cần động lực hôm nay',
    source_line: 'Chuyển tải thông điệp cốt lõi của "{{topic}}" thành hành trình 3 lớp tiến hóa từ hạt giống đến bùng nổ.',
    style_line: 'Ba tầng giấy cắt xếp lớp có bóng đổ chiều sâu và chuyển động lượn sóng mềm mại theo thời gian.',
    mood_line: 'Trầm ấm, giàu chất thơ nhưng súc tích, giữ người xem xem trọn tới khung hình cuối.',
    output_line: 'Xuất hoạt cảnh HTML window.seek(t) tất định, render mượt ra MP4 30fps không cần phần mềm nặng.',
  }),
  makeDirectorPrompt({
    id: 'td-02-keynote-3d-isometric',
    category: '3d-ban-do',
    title_vi: 'Ra mắt Sản phẩm Công nghệ 3D Isometric + Số đếm Tăng trưởng (Three.js)',
    best_for_vi: 'Startup SaaS, đội ngũ kỹ thuật ra mắt tính năng mới, báo cáo cột mốc tăng trưởng',
    duration_sec: 12,
    recommended_template: 'isometric-keynote',
    recommended_command: 'reels quick "{{topic}}" --goal cong-nghe --template isometric-keynote --duration 12 --out-dir ./out-keynote3d',
    default_niche: 'cộng đồng công nghệ, nhà sáng lập và khách hàng doanh nghiệp B2B',
    default_cta: 'Trải nghiệm bản dùng thử ngay tại trang chủ dự án',
    source_line: 'Tôn vinh cột mốc ra mắt và chỉ số hiệu năng ấn tượng nhất của "{{topic}}".',
    style_line: 'Sân khấu Three.js WebGL 3D khối thiết bị xoay mượt kết hợp vòng sáng neon và bộ đếm số 0→100K.',
    mood_line: 'Hiện đại, chuẩn mực như buổi công bố sản phẩm công nghệ lớn.',
    output_line: 'Xuất trọn gói HTML + three.module.min.js cục bộ sẵn sàng render WebGL Metal ANGLE 30fps.',
  }),
  makeDirectorPrompt({
    id: 'td-03-maplibre-lo-trinh-3d',
    category: '3d-ban-do',
    title_vi: 'Bản đồ Bay 3D OpenFreeMap Có Đo Khoảng cách Km Thực tế',
    best_for_vi: 'Vlog du lịch hành trình, review cung đường phượt, quy hoạch giao thông liên vùng',
    duration_sec: 14,
    recommended_template: 'bds-map-3d',
    recommended_command: 'reels map-route --stops "Điểm xuất phát,10.7769,106.7009;Điểm giữa,10.7824,106.7093;Đích đến,10.7736,106.7215" --title "{{topic}}" --out-dir ./out-map3d --offline-only',
    default_niche: 'người mê xê dịch và khán giả thích xem bản đồ trực quan vị trí địa lý',
    default_cta: 'Lưu lại lộ trình này cho chuyến đi sắp tới của bạn',
    source_line: 'Vẽ đường bay nối các tọa độ thực tế trong hành trình "{{topic}}" kèm tổng quãng đường tính bằng Haversine.',
    style_line: 'Camera nghiêng góc nhìn chim bay bám theo đường dẫn phát sáng trên bản đồ MapLibre GL cục bộ.',
    mood_line: 'Phiêu lưu, rõ ràng từng chặng dừng chân và tổng số km di chuyển.',
    output_line: 'Xuất bộ HTML + route-meta.json + thư viện MapLibre chạy độc lập không phụ thuộc API trả phí.',
  }),
  makeDirectorPrompt({
    id: 'td-04-khoa-hoc-vector-kurzgesagt',
    category: '3d-ban-do',
    title_vi: 'Đồ họa Vector Phẳng Giải thích Cơ chế Khoa học & Hệ thống',
    best_for_vi: 'Kênh phổ biến khoa học, y học thường thức, giải thích kiến trúc hệ thống',
    duration_sec: 14,
    recommended_template: 'kurzgesagt-science',
    recommended_command: 'reels template render kurzgesagt-science --title "{{topic}}" --subtitle "{{cta}}" --duration 14 --out-dir ./out-science',
    default_niche: 'người xem tò mò muốn hiểu cơ chế hoạt động của thế giới xung quanh',
    default_cta: 'Gợi ý chủ đề khoa học bạn muốn giải mã tiếp theo ở phần bình luận',
    source_line: 'Biến khái niệm trừu tượng của "{{topic}}" thành 4 nút trực quan liên kết chặt chẽ với nhau.',
    style_line: 'Đồ họa phẳng nền vũ trụ xanh thẫm với các khối màu rực rỡ tương phản cao theo phong cách Kurzgesagt.',
    mood_line: 'Kỳ thú, khơi gợi trí tò mò ngay từ câu hỏi mở đầu ngắn gọn.',
    output_line: 'Xuất trang đồ họa vector 1080x1920 sắc nét không vỡ hình ở mọi độ phân giải.',
  }),
  makeDirectorPrompt({
    id: 'td-05-blender-glb-turntable',
    category: '3d-ban-do',
    title_vi: 'Trình diễn Mô hình 3D Blender (.GLB) Xoay 360° Ánh sáng Studio',
    best_for_vi: 'Nhà thiết kế công nghiệp, nghệ sĩ 3D Blender, thương hiệu đồng hồ / giày / phần cứng',
    duration_sec: 10,
    recommended_template: 'glb-showcase',
    recommended_command: 'reels template render glb-showcase --title "{{topic}}" --subtitle "{{cta}}" --duration 10 --out-dir ./out-glb3d',
    default_niche: 'khách hàng yêu cầu xem chi tiết ngoại hình sản phẩm ở mọi góc độ 3D',
    default_cta: 'Liên hệ đặt thiết kế hoặc tải tệp mẫu trong phần mô tả',
    source_line: 'Đặt mô hình 3D của "{{topic}}" lên bệ xoay ánh sáng 3 điểm (Key, Rim, Fill) tôn rõ khối vật liệu.',
    style_line: 'Sân khấu Three.js ACES Filmic Tone Mapping với vòng đế phát sáng neon và quỹ đạo camera 360 độ.',
    mood_line: 'Đẳng cấp, mượt mà 30 khung hình/giây, làm nổi bật từng đường vát kim loại và bề mặt sản phẩm.',
    output_line: 'Xuất bộ trình diễn WebGL kèm GLTFLoader cục bộ, hỗ trợ nạp thẳng tệp .glb từ Blender 5.x.',
  }),
]);

const PROMPTS_BY_ID = new Map(DIRECTOR_PROMPTS.map((p) => [p.id, p]));
const VALID_CATEGORY_IDS = new Set(PROMPT_CATEGORIES.map((c) => c.id));

function sanitizeShellDoubleQuoted(val) {
  return String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/`/g, "'")
    .replace(/\$/g, '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

export function fillDirectorPrompt(promptId, { topic, niche, cta } = {}) {
  const item = PROMPTS_BY_ID.get(String(promptId || '').trim());
  if (!item) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Không tìm thấy mẫu prompt "${promptId}" (chạy "reels prompts ls" để xem danh sách 30 mẫu)`,
    );
  }
  const cleanTopic = String(topic ?? '').trim();
  if (!cleanTopic) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Tham số --topic "<chủ đề>" là bắt buộc khi điền mẫu prompt (ví dụ: reels prompts fill bh-01-pas-3s --topic "Bình giữ nhiệt titan")',
    );
  }
  const cleanNiche = String(niche ?? '').trim() || item.defaults.niche;
  const cleanCta = String(cta ?? '').trim() || item.defaults.cta;

  const replaceTextVars = (str) =>
    String(str)
      .replaceAll('{{topic}}', cleanTopic)
      .replaceAll('{{niche}}', cleanNiche)
      .replaceAll('{{cta}}', cleanCta);

  const safeTopicCli = sanitizeShellDoubleQuoted(cleanTopic);
  const safeNicheCli = sanitizeShellDoubleQuoted(cleanNiche);
  const safeCtaCli = sanitizeShellDoubleQuoted(cleanCta);

  const cliCommand = String(item.recommended_command)
    .replaceAll('{{topic}}', safeTopicCli)
    .replaceAll('{{niche}}', safeNicheCli)
    .replaceAll('{{cta}}', safeCtaCli);

  return {
    ok: true,
    id: item.id,
    category: item.category,
    title_vi: item.title_vi,
    best_for_vi: item.best_for_vi,
    duration_sec: item.duration_sec,
    recommended_template: item.recommended_template,
    variables_used: {
      topic: cleanTopic,
      niche: cleanNiche,
      cta: cleanCta,
    },
    filled_prompt: replaceTextVars(item.prompt_template),
    cli_command: cliCommand,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

export function listDirectorPrompts({ category = '', search = '' } = {}) {
  const catNorm = String(category || '').trim().toLowerCase();
  if (catNorm && catNorm !== 'all' && !VALID_CATEGORY_IDS.has(catNorm)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Nhóm prompt không hợp lệ "${category}" (hợp lệ: ${[...VALID_CATEGORY_IDS].join(', ')})`,
    );
  }
  const searchFolded = stripVietnameseDiacritics(search);

  const items = DIRECTOR_PROMPTS.filter((p) => {
    if (catNorm && catNorm !== 'all' && p.category !== catNorm) return false;
    if (!searchFolded) return true;
    const haystack = stripVietnameseDiacritics(
      `${p.id} ${p.category} ${p.title_vi} ${p.best_for_vi} ${p.recommended_template} ${p.prompt_template}`,
    );
    return haystack.includes(searchFolded);
  });

  return {
    ok: true,
    total: DIRECTOR_PROMPTS.length,
    count: items.length,
    categories: PROMPT_CATEGORIES,
    filter: {
      category: catNorm || 'all',
      search: String(search || '').trim(),
    },
    prompts: items,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

export default {
  name: 'quickstart',
  version: '4.1.0',
  provides: ['quickstart'],
  needs: ['env', 'templates', 'script-qa'],

  register(api) {
    api.registerService('quickstart', {
      QUICK_GOALS,
      GOAL_METADATA,
      PROMPT_CATEGORIES,
      DIRECTOR_PROMPTS,
      stripVietnameseDiacritics,
      autoDetectGoal,
      chooseRecommendedTemplate,
      buildQuickStarterPack,
      listDirectorPrompts,
      fillDirectorPrompt,
    });

    api.registerCommand({
      name: 'quick',
      summary: 'Cửa vào 1 dòng siêu dễ cho người mới: tự nhận diện ngành, chọn template phù hợp, sinh kịch bản chuẩn nhịp đọc và xuất sẵn index.html + quick-guide.json',
      usage: 'reels-studio quick "<ý tưởng hoặc chủ đề tiếng Việt>" [--goal auto|ban-hang|chia-se|bds|fnb|cong-nghe|podcast|hoc-thuat] [--template <id>] [--out-dir <dir>] [--duration 12] [--render]',
      async run({ kernel, args, flags, run }) {
        const rawTopic = String(flags.topic || args.join(' ') || '').trim();
        if (!rawTopic) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            'Cần nhập ý tưởng hoặc chủ đề tiếng Việt (ví dụ: reels quick "Quán cà phê sân vườn mới mở ưu đãi mua 1 tặng 1")',
          );
        }

        const requestedGoal = String(flags.goal || 'auto').trim().toLowerCase();
        if (!QUICK_GOALS.includes(requestedGoal)) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Giá trị --goal không hợp lệ "${requestedGoal}" (hợp lệ: ${QUICK_GOALS.join(', ')})`,
          );
        }

        const duration = flags.duration !== undefined ? Number(flags.duration) : 12;
        if (!Number.isFinite(duration) || duration <= 0 || duration > 300) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `--duration phải nằm trong khoảng (0, 300] giây (nhận được "${flags.duration}")`,
          );
        }

        // 1. Auto-detect or resolve industry/goal
        const detectedGoal = requestedGoal === 'auto' ? autoDetectGoal(rawTopic) : requestedGoal;
        const goalMeta = GOAL_METADATA[detectedGoal] || GOAL_METADATA['chia-se'];

        // 2. Discover live templates list so both core 13 templates & newly added templates are supported
        let availableTemplateIds = [];
        try {
          const tplLs = await run('template', ['ls'], {});
          if (Array.isArray(tplLs?.templates)) {
            availableTemplateIds = tplLs.templates.map((t) => t.id);
          }
        } catch {
          const tplSvc = kernel.getService('templates');
          if (Array.isArray(tplSvc?.TEMPLATE_CATALOG)) {
            availableTemplateIds = tplSvc.TEMPLATE_CATALOG.map((t) => t.id);
          }
        }

        let chosenTemplate = '';
        if (flags.template && typeof flags.template === 'string') {
          const explicitTpl = flags.template.trim();
          if (availableTemplateIds.length > 0 && !availableTemplateIds.includes(explicitTpl)) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Template "${explicitTpl}" không tồn tại (hợp lệ: ${availableTemplateIds.join(', ')})`,
            );
          }
          chosenTemplate = explicitTpl;
        } else {
          chosenTemplate = chooseRecommendedTemplate(detectedGoal, availableTemplateIds, rawTopic);
        }

        // 3. Build clean Vietnamese starter script (hook <= 8 words, 3 crisp points, natural CTA, ~35-45 words) & validate
        const starter = buildQuickStarterPack(rawTopic, detectedGoal);
        const scriptQaSvc = kernel.getService('script-qa');
        const qaTargetSec = 16;
        const qaReport = scriptQaSvc?.validateScript
          ? scriptQaSvc.validateScript({
              rawText: starter.narration,
              targetSec: qaTargetSec,
              wpm: 155,
              maxHookWords: 8,
              lang: 'vi',
            })
          : await run('vi-script', ['validate'], {
              text: starter.narration,
              'target-sec': String(qaTargetSec),
              'max-hook-words': '8',
              lang: 'vi',
            });

        // 4. Optional --out-dir scaffold: render index.html + write script.txt & quick-guide.json
        let outputArtifacts = null;
        if (flags['out-dir']) {
          const absOutDir = path.resolve(String(flags['out-dir']));
          ensureDirSafe(absOutDir);
          const guidePath = path.join(absOutDir, 'quick-guide.json');
          const scriptPath = path.join(absOutDir, 'script.txt');
          guardNotOverwriteSource(guidePath, []);
          guardNotOverwriteSource(scriptPath, []);

          const tplRes = await kernel.runCommand('template', ['render', chosenTemplate], {
            'out-dir': absOutDir,
            title: rawTopic,
            subtitle: starter.cta,
            duration: String(duration),
            ...(flags.render ? { render: true } : {}),
          });

          safeWriteText(scriptPath, `${starter.narration}\n`, { rootDir: absOutDir });

          const nextSteps = buildNextStepsGuide({
            absOutDir,
            scriptFile: scriptPath,
            htmlPath: tplRes.html,
            narration: starter.narration,
          });

          const guidePayload = {
            schema: 'reels-studio.quick-guide.v1',
            version: VERSION,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
            topic: rawTopic,
            requested_goal: requestedGoal,
            detected_goal: detectedGoal,
            goal_label_vi: goalMeta.label_vi,
            recommended_template: chosenTemplate,
            duration_sec: duration,
            html: tplRes.html,
            template_data_file: tplRes.data_file,
            script_file: scriptPath,
            rendered_mp4: tplRes.rendered?.out || null,
            script: {
              hook: starter.hook,
              hook_word_count: qaReport.hook_word_count,
              points: starter.points,
              cta: starter.cta,
              narration: starter.narration,
              word_count: qaReport.word_count,
              estimated_sec: qaReport.estimated_sec,
              score: qaReport.score,
              verdict: qaReport.verdict,
            },
            next_steps_vi: nextSteps,
          };

          safeWriteText(guidePath, `${JSON.stringify(guidePayload, null, 2)}\n`, { rootDir: absOutDir });

          outputArtifacts = {
            out_dir: absOutDir,
            html: tplRes.html,
            data_file: tplRes.data_file,
            script_file: scriptPath,
            quick_guide: guidePath,
            rendered: tplRes.rendered || null,
            next_steps_vi: nextSteps,
          };
        }

        return {
          ok: true,
          command: 'quick',
          topic: rawTopic,
          requested_goal: requestedGoal,
          detected_goal: detectedGoal,
          goal_label_vi: goalMeta.label_vi,
          recommended_template: chosenTemplate,
          duration_sec: duration,
          script: {
            hook: starter.hook,
            hook_word_count: qaReport.hook_word_count,
            points: starter.points,
            cta: starter.cta,
            narration: starter.narration,
            word_count: qaReport.word_count,
            estimated_sec: qaReport.estimated_sec,
            qa_score: qaReport.score,
            qa_verdict: qaReport.verdict,
          },
          ...(outputArtifacts ? outputArtifacts : {}),
          zero_watermark: ZERO_WATERMARK,
          zero_paywall: ZERO_PAYWALL,
        };
      },
    });

    api.registerCommand({
      name: 'prompts',
      summary: 'Kho 30 mẫu Prompt Đạo diễn tiếng Việt thực chiến chia 6 nhóm (ls, show, fill) để copy giao việc cho AI hoặc lấy lệnh CLI chạy ngay',
      usage: 'reels-studio prompts <ls [--category <cat>] [--search <tu-khoa>] | show <id> | fill <id> --topic "<chủ đề>" [--niche "<khách hàng>"] [--cta "<kêu gọi>"]>',
      async run({ args, flags }) {
        const action = String(args[0] || 'ls').trim().toLowerCase();

        if (action === 'ls' || action === 'list') {
          return listDirectorPrompts({
            category: flags.category ? String(flags.category) : '',
            search: flags.search ? String(flags.search) : '',
          });
        }

        if (action === 'show') {
          const id = String(args[1] || flags.id || '').trim();
          if (!id) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Cần truyền mã mẫu cho lệnh "reels prompts show <id>"');
          }
          const item = PROMPTS_BY_ID.get(id);
          if (!item) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Không tìm thấy mẫu prompt "${id}" (chạy "reels prompts ls" để xem 30 mẫu có sẵn)`,
            );
          }
          return {
            ok: true,
            prompt: item,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };
        }

        if (action === 'fill') {
          const id = String(args[1] || flags.id || '').trim();
          if (!id) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Cần truyền mã mẫu cho lệnh "reels prompts fill <id> --topic \\"...\\""');
          }
          const topic = typeof flags.topic === 'string' ? flags.topic : String(args[2] || '');
          return fillDirectorPrompt(id, {
            topic,
            niche: typeof flags.niche === 'string' ? flags.niche : '',
            cta: typeof flags.cta === 'string' ? flags.cta : '',
          });
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Lệnh phụ không hợp lệ cho prompts: "${action}" (hợp lệ: ls, show, fill)`,
        );
      },
    });

    api.registerMcpTool({
      name: 'reels_quick',
      description: 'One-line Vietnamese quickstart wizard: auto-detects industry/goal, selects optimal motion template, builds a validated 35-45 word Vietnamese starter script (hook <= 8 words), and optionally scaffolds index.html + quick-guide.json.',
      inputSchema: {
        type: 'object',
        required: ['topic'],
        properties: {
          topic: { type: 'string', description: 'Ý tưởng hoặc chủ đề tiếng Việt của người dùng' },
          goal: {
            type: 'string',
            enum: [...QUICK_GOALS],
            description: 'Mục tiêu/ngành (mặc định: auto tự nhận diện từ khóa tiếng Việt)',
          },
          template: { type: 'string', description: 'ID template tùy chọn (nếu bỏ trống sẽ tự chọn template tối ưu)' },
          out_dir: { type: 'string', description: 'Thư mục xuất sẵn index.html xem trước và quick-guide.json' },
          duration: { type: 'number', description: 'Thời lượng video tính bằng giây (mặc định: 12)' },
          render: { type: 'boolean', description: 'Render luôn tệp MP4 30fps nếu đặt true' },
        },
      },
      async handler(toolArgs = {}) {
        return api.kernel.runCommand('quick', [String(toolArgs.topic || '')], {
          ...(toolArgs.goal ? { goal: String(toolArgs.goal) } : {}),
          ...(toolArgs.template ? { template: String(toolArgs.template) } : {}),
          ...(toolArgs.out_dir ? { 'out-dir': String(toolArgs.out_dir) } : {}),
          ...(toolArgs.duration !== undefined ? { duration: String(toolArgs.duration) } : {}),
          ...(toolArgs.render ? { render: true } : {}),
        });
      },
    });

    api.registerMcpTool({
      name: 'reels_prompts',
      description: 'Browse, search (accent-insensitive Vietnamese), inspect, or fill variables into 30 built-in Vietnamese Director Prompt templates across 6 categories.',
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['ls', 'show', 'fill'],
            description: 'Thao tác: ls (liệt kê/tìm kiếm), show (xem chi tiết 1 mẫu), fill (điền chủ đề ra prompt hoàn chỉnh + lệnh CLI)',
          },
          category: {
            type: 'string',
            enum: ['all', 'ban-hang', 'xay-kenh', 'bat-dong-san', 'fnb-local', 'cat-clip-podcast', '3d-ban-do'],
          },
          search: { type: 'string', description: 'Từ khóa tìm kiếm tiếng Việt có dấu hoặc không dấu' },
          id: { type: 'string', description: 'Mã mẫu prompt cho show hoặc fill' },
          topic: { type: 'string', description: 'Chủ đề cụ thể cần điền vào mẫu (bắt buộc khi action=fill)' },
          niche: { type: 'string', description: 'Tệp khách hàng mục tiêu tùy chọn' },
          cta: { type: 'string', description: 'Lời kêu gọi hành động tùy chọn' },
        },
      },
      async handler(toolArgs = {}) {
        const action = String(toolArgs.action || 'ls').toLowerCase();
        const pos = [action];
        if ((action === 'show' || action === 'fill') && toolArgs.id) {
          pos.push(String(toolArgs.id));
        }
        return api.kernel.runCommand('prompts', pos, {
          ...(toolArgs.category ? { category: String(toolArgs.category) } : {}),
          ...(toolArgs.search ? { search: String(toolArgs.search) } : {}),
          ...(toolArgs.id ? { id: String(toolArgs.id) } : {}),
          ...(toolArgs.topic ? { topic: String(toolArgs.topic) } : {}),
          ...(toolArgs.niche ? { niche: String(toolArgs.niche) } : {}),
          ...(toolArgs.cta ? { cta: String(toolArgs.cta) } : {}),
        });
      },
    });
  },
};
