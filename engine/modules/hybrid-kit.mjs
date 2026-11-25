// Reels Studio v2.4 — Hybrid Marketing & Motion Bridge Module: hooks, marketing-kit, remotion-bridge

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishTransaction,
  safeWriteText,
  withSafeTempDir,
} from '../core/paths.mjs';

const ASPECT_DIMS = Object.freeze({
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
});

export const MARKETING_TEMPLATES = Object.freeze([
  {
    id: 'bds-review',
    name: 'Real Estate Property Walkthrough',
    industry: 'real-estate',
    aspect: '9:16',
    duration_sec: 45,
    bpm: 108,
    hook_formula: 'Price-to-value shock + location angle in first 3 seconds',
    palette: { bg: '#0c1220', surface: '#172033', primary: '#d97706', accent: '#38bdf8', text: '#f8fafc' },
    subtitle_style: 'editorial',
    scenes: [
      { index: 1, name: 'Hook Exterior', duration_sec: 3, visual: 'Wide entrance push-in with key spec badge', caption: 'Hook 3s', camera: 'ken-burns-in', sfx: 'whoosh' },
      { index: 2, name: 'Pain / Market Context', duration_sec: 5, visual: 'Quick cut comparing crowded alternatives', caption: 'Pain 3-8s', camera: 'pan-left', sfx: 'pop' },
      { index: 3, name: 'Living Space Walkthrough', duration_sec: 17, visual: '3 rapid room reveals (living, balcony, kitchen)', caption: 'Payoff 8-25s', camera: 'ken-burns-in', sfx: 'whoosh' },
      { index: 4, name: 'Numbers & Proof', duration_sec: 10, visual: 'Floor area, legal status & commute time card', caption: 'Proof 25-35s', camera: 'zoom-out', sfx: 'chime' },
      { index: 5, name: 'Direct CTA', duration_sec: 10, visual: 'Host closer + comment keyword prompt', caption: 'CTA 35-45s', camera: 'ken-burns-in', sfx: 'pop' },
    ],
  },
  {
    id: 'fnb-menu',
    name: 'F&B Signature Dish Showcase',
    industry: 'food-and-beverage',
    aspect: '9:16',
    duration_sec: 30,
    bpm: 122,
    hook_formula: 'Sizzle close-up + bold sensory claim in first 3 seconds',
    palette: { bg: '#1a0f0a', surface: '#2b1810', primary: '#f97316', accent: '#facc15', text: '#fffbeb' },
    subtitle_style: 'hormozi',
    scenes: [
      { index: 1, name: 'Macro Money Shot', duration_sec: 3, visual: 'Steam pour / cheese pull close-up', caption: 'Hook 3s', camera: 'ken-burns-in', sfx: 'boom' },
      { index: 2, name: 'Craving Trigger', duration_sec: 5, visual: 'Prep fire & fresh ingredients cut', caption: 'Pain 3-8s', camera: 'pan-left', sfx: 'whoosh' },
      { index: 3, name: 'Signature Combo Reveal', duration_sec: 12, visual: 'Top-down table spread with price tags', caption: 'Payoff 8-20s', camera: 'zoom-out', sfx: 'pop' },
      { index: 4, name: 'Social Proof Reaction', duration_sec: 5, visual: 'First bite reaction + full dining room', caption: 'Proof 20-25s', camera: 'ken-burns-in', sfx: 'chime' },
      { index: 5, name: 'Location & Offer CTA', duration_sec: 5, visual: 'Opening hours & save-this-spot card', caption: 'CTA 25-30s', camera: 'ken-burns-in', sfx: 'pop' },
    ],
  },
  {
    id: 'san-pham-ads',
    name: 'Direct-Response Product Conversion Ad',
    industry: 'ecommerce',
    aspect: '9:16',
    duration_sec: 40,
    bpm: 118,
    hook_formula: 'Before/After visual contrast + urgent pain question',
    palette: { bg: '#0f172a', surface: '#1e293b', primary: '#10b981', accent: '#38bdf8', text: '#f8fafc' },
    subtitle_style: 'hormozi',
    scenes: [
      { index: 1, name: 'Problem Interrupt', duration_sec: 3, visual: 'Frustrating daily problem demo', caption: 'Hook 3s', camera: 'ken-burns-in', sfx: 'boom' },
      { index: 2, name: 'Agitate Old Cost', duration_sec: 5, visual: 'Side-by-side comparison with clunky old tool', caption: 'Pain 3-8s', camera: 'pan-left', sfx: 'whoosh' },
      { index: 3, name: '3-Second Solution Demo', duration_sec: 16, visual: 'Hands-on demo highlighting 3 core benefits', caption: 'Payoff 8-24s', camera: 'ken-burns-in', sfx: 'pop' },
      { index: 4, name: 'Verified Proof & Guarantee', duration_sec: 9, visual: 'Real test metric + warranty badge', caption: 'Proof 24-33s', camera: 'zoom-out', sfx: 'chime' },
      { index: 5, name: 'Scarcity Offer CTA', duration_sec: 7, visual: 'Bundle card + link-in-bio arrow', caption: 'CTA 33-40s', camera: 'ken-burns-in', sfx: 'pop' },
    ],
  },
  {
    id: 'chuyen-gia-talk',
    name: 'Authority Talking-Head Breakdown',
    industry: 'education-consulting',
    aspect: '9:16',
    duration_sec: 45,
    bpm: 104,
    hook_formula: 'Contrarian expert claim + alternating punch-in cadence',
    palette: { bg: '#090d16', surface: '#131b2e', primary: '#6366f1', accent: '#22d3ee', text: '#f1f5f9' },
    subtitle_style: 'karaoke',
    scenes: [
      { index: 1, name: 'Contrarian Hook', duration_sec: 3, visual: 'Tight punch-in talking head + top hook card', caption: 'Hook 3s', camera: 'ken-burns-in', sfx: 'whoosh' },
      { index: 2, name: 'Hidden Bottleneck', duration_sec: 5, visual: 'Wide framing explaining root mistake', caption: 'Pain 3-8s', camera: 'zoom-out', sfx: 'pop' },
      { index: 3, name: '3-Step Framework', duration_sec: 17, visual: 'Split-top-card diagram + punch-in bullets', caption: 'Payoff 8-25s', camera: 'ken-burns-in', sfx: 'whoosh' },
      { index: 4, name: 'Client Case Metric', duration_sec: 10, visual: 'Before/After metric card overlay', caption: 'Proof 25-35s', camera: 'pan-left', sfx: 'chime' },
      { index: 5, name: 'Save & Follow CTA', duration_sec: 10, visual: 'Punch-in direct eye contact + checklist prompt', caption: 'CTA 35-45s', camera: 'ken-burns-in', sfx: 'pop' },
    ],
  },
  {
    id: 'livestream-gta',
    name: 'High-Retention Split-Screen Stream Clip',
    industry: 'creator-livestream',
    aspect: '9:16',
    duration_sec: 35,
    bpm: 126,
    hook_formula: 'Peak energy audio moment + continuous motion bottom loop',
    palette: { bg: '#0b1120', surface: '#172554', primary: '#0ea5e9', accent: '#f43f5e', text: '#ffffff' },
    subtitle_style: 'hormozi',
    scenes: [
      { index: 1, name: 'Peak Reaction Hook', duration_sec: 3, visual: '50/50 split with loud stream reaction + center seam subs', caption: 'Hook 3s', camera: 'ken-burns-in', sfx: 'boom' },
      { index: 2, name: 'Setup Tension', duration_sec: 5, visual: 'Facecam top crop + smooth bottom motion bed', caption: 'Pain 3-8s', camera: 'pan-left', sfx: 'whoosh' },
      { index: 3, name: 'Main Rant / Story', duration_sec: 15, visual: 'Rapid center-seam kinetic captions', caption: 'Payoff 8-23s', camera: 'ken-burns-in', sfx: 'pop' },
      { index: 4, name: 'Mic-Drop Punchline', duration_sec: 7, visual: 'Highlighted keyword emphasis on climax', caption: 'Proof 23-30s', camera: 'zoom-out', sfx: 'boom' },
      { index: 5, name: 'Debate Comment CTA', duration_sec: 5, visual: 'Polarizing question banner for comments', caption: 'CTA 30-35s', camera: 'ken-burns-in', sfx: 'pop' },
    ],
  },
  {
    id: 'ai-hybrid-launch',
    name: 'AI Hybrid Motion Product Launch',
    industry: 'saas-tech',
    aspect: '9:16',
    duration_sec: 45,
    bpm: 120,
    hook_formula: 'Speed benchmark shock + code-driven motion graphic overlays',
    palette: { bg: '#050816', surface: '#111827', primary: '#38bdf8', accent: '#a855f7', text: '#f8fafc' },
    subtitle_style: 'clean',
    scenes: [
      { index: 1, name: 'Launch Shock Hook', duration_sec: 3, visual: 'Kinetic typography stat splash over dark glass UI', caption: 'Hook 3s', camera: 'ken-burns-in', sfx: 'boom' },
      { index: 2, name: 'Legacy Friction', duration_sec: 5, visual: 'Old fragmented workflow timeline visual', caption: 'Pain 3-8s', camera: 'pan-left', sfx: 'whoosh' },
      { index: 3, name: '1-Command Demo', duration_sec: 17, visual: 'Live terminal + rendered vertical output side-by-side', caption: 'Payoff 8-25s', camera: 'ken-burns-in', sfx: 'pop' },
      { index: 4, name: 'Benchmark Proof', duration_sec: 10, visual: 'Animated count-up metrics (0 watermark, -14 LUFS)', caption: 'Proof 25-35s', camera: 'zoom-out', sfx: 'chime' },
      { index: 5, name: 'Open-Source CTA', duration_sec: 10, visual: 'Install command card + save prompt', caption: 'CTA 35-45s', camera: 'ken-burns-in', sfx: 'pop' },
    ],
  },
]);

export const MARKETING_TEMPLATE_MAP = new Map(MARKETING_TEMPLATES.map((t) => [t.id, t]));

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

function buildHookEntries(topic, niche, lang, count) {
  const isVi = lang === 'vi';
  const t = String(topic || '').trim();
  const n = String(niche || '').trim();

  const raw = isVi
    ? [
        { type: 'problem', label: 'Problem', text: `Làm ${t} tốn 3 giờ mỗi tối?` },
        { type: 'contrarian', label: 'Contrarian', text: `Đừng làm ${t} theo cách cũ nữa.` },
        { type: 'data', label: 'Data', text: `3 bước cắt 80% thời gian làm ${t}.` },
        { type: 'pov', label: 'POV', text: `POV: Xong ${t} chỉ trong 5 phút.` },
        { type: 'before-after', label: 'Before/After', text: `Từ 4 giờ thủ công xuống 1 lệnh ${t}.` },
        { type: 'warning', label: 'Warning', text: `Cảnh báo: 90% người mới sai bước ${t}.` },
        { type: 'curiosity-gap', label: 'Curiosity Gap', text: `Bí quyết ${t} ít ai chịu nói thật.` },
        { type: 'social-proof', label: 'Social Proof', text: `Cách đội nhỏ xuất 30 clip ${t} mỗi tuần.` },
        { type: 'pain-question', label: 'Pain Question', text: `Sao clip ${t} của bạn mãi ít view?` },
        { type: 'lazy-shortcut', label: 'Lazy Shortcut', text: `Mẹo lười ${t}: làm 1 lần dùng cả tuần.` },
      ]
    : [
        { type: 'problem', label: 'Problem', text: `Still wasting 3 hours nightly on ${t}?` },
        { type: 'contrarian', label: 'Contrarian', text: `Stop doing ${t} the slow old way.` },
        { type: 'data', label: 'Data', text: `3 steps cut ${t} time by 80%.` },
        { type: 'pov', label: 'POV', text: `POV: You finish ${t} in 5 minutes.` },
        { type: 'before-after', label: 'Before/After', text: `From 4 manual hours to 1 ${t} command.` },
        { type: 'warning', label: 'Warning', text: `Warning: 90% fail the first ${t} step.` },
        { type: 'curiosity-gap', label: 'Curiosity Gap', text: `The ${t} shortcut almost nobody shares.` },
        { type: 'social-proof', label: 'Social Proof', text: `How small teams ship 30 ${t} clips weekly.` },
        { type: 'pain-question', label: 'Pain Question', text: `Why do your ${t} clips stall early?` },
        { type: 'lazy-shortcut', label: 'Lazy Shortcut', text: `Lazy ${t} hack: build once, post all week.` },
      ];

  return raw.slice(0, count).map((item, idx) => {
    const wc = countWords(item.text);
    return {
      index: idx + 1,
      type: item.type,
      label: item.label,
      text: item.text,
      niche_context: n,
      word_count: wc,
      within_12_words: wc <= 12,
    };
  });
}

function buildFiveBeatScript(topic, niche, durationSec, lang) {
  const isVi = lang === 'vi';
  const dur = Math.max(15, Number(durationSec) || 45);
  const scale = dur / 45;
  const b1End = Math.min(3, Math.max(2, Math.round(3 * Math.min(1, scale))));
  const b2End = dur === 45 ? 8 : Math.max(b1End + 2, Math.round(8 * scale));
  const b3End = dur === 45 ? 25 : Math.max(b2End + 4, Math.round(25 * scale));
  const b4End = dur === 45 ? 35 : Math.max(b3End + 3, Math.round(35 * scale));
  const b5End = Math.round(dur);

  const ranges = [
    { id: 'hook', label: 'Hook', start_sec: 0, end_sec: b1End },
    { id: 'pain', label: 'Pain', start_sec: b1End, end_sec: b2End },
    { id: 'payoff', label: 'Payoff', start_sec: b2End, end_sec: b3End },
    { id: 'proof', label: 'Proof', start_sec: b3End, end_sec: b4End },
    { id: 'cta', label: 'CTA', start_sec: b4End, end_sec: b5End },
  ];

  const copy = isVi
    ? [
        {
          visual_cue: 'Cận cảnh + chữ lớn trên vùng an toàn 9:16',
          narration: `Đừng làm ${topic} theo cách cũ tốn 3 giờ mỗi tối nữa.`,
        },
        {
          visual_cue: 'Cắt nhanh cảnh làm thủ công rối mắt trong ngành ' + niche,
          narration: `Phần lớn người làm ${niche} kẹt vì dựng tay từng khâu, cắt khoảng lặng và cân tiếng mất sạch năng lượng.`,
        },
        {
          visual_cue: 'Demo 3 bước rõ ràng, nhịp cắt 3 giây đổi góc zoom',
          narration: `Hãy làm đúng 3 bước: chốt hook dưới 12 từ, cắt khoảng lặng kèm punch-zoom, rồi chuẩn hóa âm thanh -14 LUFS tự động cho ${topic}.`,
        },
        {
          visual_cue: 'Hiện bảng so sánh Trước/Sau và thông số kiểm chứng',
          narration: `Khi gom vào 1 quy trình chuẩn, thời gian sản xuất giảm từ 4 giờ xuống dưới 15 phút mà video vẫn sắc nét, không watermark.`,
        },
        {
          visual_cue: 'Nhìn thẳng ống kính + thanh kêu gọi lưu video',
          narration: `Lưu video này lại và bình luận từ khóa "${topic}" để áp dụng ngay cho tuần này.`,
        },
      ]
    : [
        {
          visual_cue: 'Tight close-up + bold safe-zone hook card',
          narration: `Stop spending three hours every night doing ${topic} the slow way.`,
        },
        {
          visual_cue: 'Fast cuts showing manual editing friction in ' + niche,
          narration: `Most teams in ${niche} burn out manually trimming dead air, fixing levels, and formatting captions from scratch.`,
        },
        {
          visual_cue: '3-step walkthrough with 3-second visual punch-in cuts',
          narration: `Use this 3-step loop instead: lock a sub-12-word hook, run silence-cut punch zooms, and normalize loudness to -14 LUFS automatically for ${topic}.`,
        },
        {
          visual_cue: 'Before/After timer metric card + clean output preview',
          narration: `Teams running one repeatable workflow drop turnaround from 4 hours to 15 minutes with broadcast audio and zero watermark.`,
        },
        {
          visual_cue: 'Direct eye contact + save/share CTA badge',
          narration: `Save this checklist and share it with one teammate building ${topic} this week.`,
        },
      ];

  return ranges.map((r, i) => ({
    ...r,
    range: `${r.start_sec}-${r.end_sec}s`,
    visual_cue: copy[i].visual_cue,
    narration: copy[i].narration,
  }));
}

function buildSevenDayCalendar(topic, niche, hooks, lang) {
  const isVi = lang === 'vi';
  const pickHook = (i) => hooks[i % Math.max(1, hooks.length)]?.text || topic;

  // 40/30/20/10 weekly distribution across 7 publishing slots (3 Educational, 2 Trend, 1 Product, 1 Social Proof)
  const slots = [
    { day: 1, pillar: 'educational', share_target_pct: 40, format: 'talking-head (punch)', hook_idx: 2, angle_vi: `Hướng dẫn 3 bước làm ${topic} gọn cho người bận`, angle_en: `3-step actionable ${topic} framework`, cta_vi: 'Lưu để áp dụng ngay', cta_en: 'Save for later' },
    { day: 2, pillar: 'trend', share_target_pct: 30, format: 'split-gta (50/50)', hook_idx: 3, angle_vi: `Bắt trend POV thực tế ngành ${niche}`, angle_en: `Relatable POV trend in ${niche}`, cta_vi: 'Gửi cho đồng đội', cta_en: 'Send to a teammate' },
    { day: 3, pillar: 'educational', share_target_pct: 40, format: 'talking-head (split-top-card)', hook_idx: 5, angle_vi: `Phân tích sai lầm phổ biến nhất khi làm ${topic}`, angle_en: `Top beginner mistake in ${topic}`, cta_vi: 'Bình luận lỗi bạn hay gặp', cta_en: 'Comment your biggest hurdle' },
    { day: 4, pillar: 'product', share_target_pct: 20, format: 'marketing-kit (san-pham-ads)', hook_idx: 4, angle_vi: `Demo Trước/Sau trực diện quy trình ${topic}`, angle_en: `Direct Before/After demo of ${topic}`, cta_vi: 'Nhấn link nhận bộ mẫu', cta_en: 'Grab the starter kit' },
    { day: 5, pillar: 'trend', share_target_pct: 30, format: 'talking-head (pip)', hook_idx: 1, angle_vi: `Góc nhìn trái chiều đang gây tranh luận về ${topic}`, angle_en: `Contrarian hot take on ${topic}`, cta_vi: 'Bạn đồng ý hay phản đối?', cta_en: 'Agree or disagree below?' },
    { day: 6, pillar: 'educational', share_target_pct: 40, format: 'talking-head (punch)', hook_idx: 9, angle_vi: `Checklist rút gọn 15 phút xử lý ${topic}`, angle_en: `15-minute shortcut checklist for ${topic}`, cta_vi: 'Lưu lại cuối tuần làm', cta_en: 'Bookmark for weekend prep' },
    { day: 7, pillar: 'social_proof', share_target_pct: 10, format: 'talking-head (split-top-card)', hook_idx: 7, angle_vi: `Case thực tế kết quả sau 7 ngày áp dụng ${topic}`, angle_en: `7-day real results breakdown for ${topic}`, cta_vi: 'Nhắn tin nhận quy trình chi tiết', cta_en: 'DM for the full breakdown' },
  ];

  return {
    strategy: '40/30/20/10',
    mix_ratio: {
      educational_pct: 40,
      trend_pct: 30,
      product_pct: 20,
      social_proof_pct: 10,
    },
    days: slots.map((s) => ({
      day: s.day,
      pillar: s.pillar,
      format: s.format,
      hook: pickHook(s.hook_idx),
      angle: isVi ? s.angle_vi : s.angle_en,
      cta: isVi ? s.cta_vi : s.cta_en,
    })),
  };
}

export function generateHooksPayload({ topic, niche = '', count = 10, duration = 45, lang = 'vi' }) {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--topic "<topic>" is required');
  }

  const parsedCount = Number.parseInt(String(count), 10);
  if (!Number.isFinite(parsedCount) || String(count).trim() !== String(parsedCount) || parsedCount < 1 || parsedCount > 10) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--count must be an integer within [1, 10] (got "${count}")`);
  }

  const parsedDuration = Number(duration);
  if (!Number.isFinite(parsedDuration) || parsedDuration < 15 || parsedDuration > 180) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--duration must be within [15, 180] seconds (got "${duration}")`);
  }

  const langKey = String(lang || 'vi').toLowerCase();
  if (langKey !== 'vi' && langKey !== 'en') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--lang must be "vi" or "en" (got "${lang}")`);
  }

  const resolvedNiche =
    String(niche || '').trim() ||
    (langKey === 'vi' ? 'kinh doanh & sáng tạo nội dung' : 'creators & digital business');

  const hooks = buildHookEntries(cleanTopic, resolvedNiche, langKey, parsedCount);
  const isVi = langKey === 'vi';

  const hook_3c_checklist = {
    casual: {
      criterion: 'casual',
      label: isVi ? 'Casual — Tự nhiên như nói chuyện trực tiếp' : 'Casual — Spoken conversational cadence',
      guidance: isVi
        ? 'Đọc thành tiếng dưới 3 giây không vấp, tránh văn phong quảng cáo khuôn mẫu.'
        : 'Reads aloud smoothly in under 3 seconds without stiff ad copy.',
      passed: hooks.every((h) => h.word_count <= 14),
    },
    concrete: {
      criterion: 'concrete',
      label: isVi ? 'Concrete — Cụ thể con số hoặc kết quả đo được' : 'Concrete — Specific numbers or tangible outcome',
      guidance: isVi
        ? 'Neo rõ chủ đề và con số/thời gian cụ thể ngay trong 3 giây đầu.'
        : 'Anchor the opening line with the topic plus a concrete number or timeframe.',
      passed: hooks.some((h) => /\d/.test(h.text)),
    },
    contrary: {
      criterion: 'contrary',
      label: isVi ? 'Contrary — Ngược số đông, ngắt nhịp lướt' : 'Contrary — Pattern interrupt challenging default habits',
      guidance: isVi
        ? 'Đánh thẳng vào thói quen cũ hoặc sai lầm phổ biến để giữ chân người xem.'
        : 'Challenge an outdated habit or expose a costly mistake immediately.',
      passed: hooks.some((h) => h.type === 'contrarian' || h.type === 'warning'),
    },
  };

  const script_beats = buildFiveBeatScript(cleanTopic, resolvedNiche, parsedDuration, langKey);
  const calendar_7d = buildSevenDayCalendar(cleanTopic, resolvedNiche, hooks, langKey);

  return {
    ok: true,
    command: 'hooks',
    topic: cleanTopic,
    niche: resolvedNiche,
    lang: langKey,
    duration_sec: parsedDuration,
    count: hooks.length,
    hooks,
    hook_3c_checklist,
    script_beats,
    calendar_7d,
  };
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeSlug(name) {
  const s = String(name || 'reels-project')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'reels-project';
}

function extractBridgeScenes(plan) {
  const aspect = String(plan.aspect || '9:16');
  const dims = ASPECT_DIMS[aspect] || ASPECT_DIMS['9:16'];
  const fps = Number.isFinite(Number(plan.fps)) && Number(plan.fps) >= 1 && Number(plan.fps) <= 120 ? Number(plan.fps) : 30;
  const projectTitle = typeof plan.title === 'string' && plan.title.trim() ? plan.title.trim() : (typeof plan.topic === 'string' ? plan.topic.trim() : 'Reels Studio Motion');

  const rawItems = Array.isArray(plan.clips) && plan.clips.length > 0
    ? plan.clips
    : Array.isArray(plan.scenes) && plan.scenes.length > 0
      ? plan.scenes
      : [];

  if (rawItems.length === 0) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Plan JSON must contain a non-empty "clips" or "scenes" array',
    );
  }

  let cursor = 0;
  const scenes = rawItems.map((item, idx) => {
    const startSec = Number.isFinite(Number(item.start)) ? Number(item.start) : cursor;
    const rawDur =
      Number.isFinite(Number(item.duration)) && Number(item.duration) > 0
        ? Number(item.duration)
        : Number.isFinite(Number(item.duration_sec)) && Number(item.duration_sec) > 0
          ? Number(item.duration_sec)
          : Number.isFinite(Number(item.end)) && Number(item.end) > startSec
            ? Number(item.end) - startSec
            : 3;
    const dur = Number(Math.max(0.5, rawDur).toFixed(3));
    const scene = {
      index: idx + 1,
      id: String(item.id || `scene-${String(idx + 1).padStart(2, '0')}`),
      start_sec: Number(cursor.toFixed(3)),
      duration_sec: dur,
      title: String(item.name || item.title || item.on_screen_hook || `${projectTitle} · Scene ${idx + 1}`),
      caption: String(item.caption || item.narration || item.on_screen_hook || item.text || `Beat ${idx + 1}`),
      src: typeof item.src === 'string' ? item.src : '',
      motion: item.camera_motion || (item.ken_burns ? 'ken-burns-in' : 'smooth-rise'),
    };
    cursor += dur;
    return scene;
  });

  return {
    aspect,
    width: dims.width,
    height: dims.height,
    fps,
    total_duration_sec: Number(cursor.toFixed(3)),
    title: projectTitle,
    scenes,
  };
}

function buildRemotionFiles({ name, bridge }) {
  const slug = sanitizeSlug(name);
  const compId = String(name || 'ReelsProject').replace(/[^A-Za-z0-9]/g, '') || 'ReelsProject';
  const totalFrames = Math.max(bridge.fps, Math.round(bridge.total_duration_sec * bridge.fps));

  const pkgJson = {
    name: slug,
    version: '1.0.0',
    private: true,
    license: 'MIT',
    description: `Hybrid motion-graphics project bridged from Reels Studio v${VERSION}`,
    scripts: {
      dev: 'remotion studio',
      build: 'remotion bundle',
      render: `remotion render ${compId} out/video.mp4`,
    },
    dependencies: {
      react: '^18.3.1',
      'react-dom': '^18.3.1',
      remotion: '^4.0.0',
    },
    devDependencies: {
      '@remotion/cli': '^4.0.0',
      typescript: '^5.6.0',
    },
  };

  const configTs = `import { Config } from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);
`;

  const indexTs = `import { registerRoot } from 'remotion';
import { RemotionRoot } from './Root';

registerRoot(RemotionRoot);
`;

  const scenesJsonLiteral = JSON.stringify(bridge.scenes, null, 2);

  const rootTsx = `import React from 'react';
import { Composition } from 'remotion';
import { ReelsComposition, type BridgeScene } from './ReelsComposition';

const DEFAULT_SCENES: BridgeScene[] = ${scenesJsonLiteral};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="${compId}"
        component={ReelsComposition}
        durationInFrames={${totalFrames}}
        fps={${bridge.fps}}
        width={${bridge.width}}
        height={${bridge.height}}
        defaultProps={{
          title: ${JSON.stringify(bridge.title)},
          showSafeZones: false,
          scenes: DEFAULT_SCENES,
        }}
      />
    </>
  );
};
`;

  const compTsx = `import React from 'react';
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

export interface BridgeScene {
  index: number;
  id: string;
  start_sec: number;
  duration_sec: number;
  title: string;
  caption: string;
  src: string;
  motion: string;
}

export interface ReelsCompositionProps {
  title: string;
  showSafeZones?: boolean;
  scenes: BridgeScene[];
}

const SceneCard: React.FC<{ scene: BridgeScene; totalScenes: number }> = ({ scene, totalScenes }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 16, stiffness: 140 } });
  const opacity = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: 'clamp' });
  const translateY = interpolate(enter, [0, 1], [48, 0]);
  const scale = interpolate(enter, [0, 1], [0.94, 1]);

  return (
    <AbsoluteFill
      style={{
        background: 'radial-gradient(circle at 20% 15%, #1e293b 0%, #090d16 70%)',
        color: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        padding: '180px 72px 320px 72px',
        justifyContent: 'space-between',
      }}
    >
      <div
        style={{
          opacity,
          transform: \`translateY(\${translateY}px) scale(\${scale})\`,
          background: 'rgba(15, 23, 42, 0.88)',
          border: '2px solid rgba(56, 189, 248, 0.7)',
          borderRadius: 28,
          padding: 44,
        }}
      >
        <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '0.12em', color: '#38bdf8', textTransform: 'uppercase' }}>
          SCENE {scene.index} / {totalScenes}
        </div>
        <h1 style={{ fontSize: 58, lineHeight: 1.15, margin: '18px 0 0 0', fontWeight: 800 }}>
          {scene.title}
        </h1>
      </div>

      <div
        style={{
          opacity,
          transform: \`translateY(\${translateY * 0.5}px)\`,
          background: 'rgba(2, 6, 23, 0.92)',
          borderLeft: '8px solid #facc15',
          borderRadius: 18,
          padding: '28px 34px',
        }}
      >
        <div style={{ fontSize: 44, fontWeight: 800, lineHeight: 1.25, color: '#fef08a' }}>
          {scene.caption}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const ReelsComposition: React.FC<ReelsCompositionProps> = ({
  showSafeZones = false,
  scenes,
}) => {
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill style={{ backgroundColor: '#050816' }}>
      {scenes.map((scene) => {
        const from = Math.max(0, Math.round(scene.start_sec * fps));
        const durationInFrames = Math.max(1, Math.round(scene.duration_sec * fps));
        return (
          <Sequence key={scene.id} from={from} durationInFrames={durationInFrames}>
            <SceneCard scene={scene} totalScenes={scenes.length} />
          </Sequence>
        );
      })}

      {showSafeZones ? (
        <AbsoluteFill style={{ pointerEvents: 'none' }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '11%', borderBottom: '2px dashed #f43f5e', background: 'rgba(244,63,94,0.12)' }} />
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '21%', borderTop: '2px dashed #f43f5e', background: 'rgba(244,63,94,0.12)' }} />
          <div style={{ position: 'absolute', top: '11%', bottom: '21%', right: 0, width: '15%', borderLeft: '2px dashed #f43f5e', background: 'rgba(244,63,94,0.12)' }} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};
`;

  const readmeMd = `# ${name}

Generated by Reels Studio v${VERSION} (\`remotion-bridge --format remotion\`).

- Canvas: \`${bridge.width}x${bridge.height}\` @ \`${bridge.fps}fps\`
- Scenes: \`${bridge.scenes.length}\` (\`${bridge.total_duration_sec}s\`)
- Zero watermark, MIT starter

## Quick Start

\`\`\`bash
npm install
npm run dev
npm run render
\`\`\`
`;

  return [
    { rel: 'package.json', content: `${JSON.stringify(pkgJson, null, 2)}\n` },
    { rel: 'remotion.config.ts', content: configTs },
    { rel: path.join('src', 'index.ts'), content: indexTs },
    { rel: path.join('src', 'Root.tsx'), content: rootTsx },
    { rel: path.join('src', 'ReelsComposition.tsx'), content: compTsx },
    { rel: 'README.md', content: readmeMd },
  ];
}

function buildHyperframesFiles({ name, bridge }) {
  const safeName = escapeHtml(name);
  const compJson = {
    reels_studio_version: VERSION,
    name,
    format: 'hyperframes',
    aspect: bridge.aspect,
    width: bridge.width,
    height: bridge.height,
    fps: bridge.fps,
    duration_sec: bridge.total_duration_sec,
    watermark: false,
    scenes: bridge.scenes,
  };

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${bridge.width},height=${bridge.height}" />
  <title>${safeName}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${bridge.width}px;
      height: ${bridge.height}px;
      background: transparent;
      color: #f8fafc;
      font-family: system-ui, -apple-system, sans-serif;
      overflow: hidden;
    }
    .stage {
      position: relative;
      width: 100%;
      height: 100%;
    }
    .scene-overlay {
      position: absolute;
      inset: 0;
      padding: ${Math.round(bridge.height * 0.11)}px ${Math.round(bridge.width * 0.15)}px ${Math.round(bridge.height * 0.21)}px ${Math.round(bridge.width * 0.05)}px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      opacity: 0;
      pointer-events: none;
    }
    .card {
      background: rgba(15, 23, 42, 0.86);
      border: 2px solid rgba(56, 189, 248, 0.85);
      border-radius: 24px;
      padding: 32px 36px;
      box-shadow: 0 20px 50px rgba(2, 6, 23, 0.45);
    }
    .kicker {
      font-size: 24px;
      font-weight: 700;
      letter-spacing: 0.14em;
      color: #38bdf8;
      text-transform: uppercase;
      margin-bottom: 12px;
    }
    .title {
      font-size: 52px;
      font-weight: 800;
      line-height: 1.15;
    }
    .caption-bar {
      background: rgba(2, 6, 23, 0.90);
      border-left: 8px solid #facc15;
      border-radius: 16px;
      padding: 24px 30px;
      font-size: 40px;
      font-weight: 800;
      color: #fef08a;
      line-height: 1.25;
    }
  </style>
</head>
<body>
  <div id="stage" class="stage" data-fps="${bridge.fps}" data-duration="${bridge.total_duration_sec}"></div>
  <script>
    const COMPOSITION = ${JSON.stringify(compJson)};
    const stage = document.getElementById('stage');
    const nodes = COMPOSITION.scenes.map((scene) => {
      const el = document.createElement('section');
      el.className = 'scene-overlay';
      el.dataset.sceneId = scene.id;
      el.innerHTML =
        '<div class="card"><div class="kicker">SCENE ' + scene.index + ' / ' + COMPOSITION.scenes.length + '</div><div class="title"></div></div>' +
        '<div class="caption-bar"></div>';
      el.querySelector('.title').textContent = scene.title;
      el.querySelector('.caption-bar').textContent = scene.caption;
      stage.appendChild(el);
      return { scene, el };
    });

    function clamp01(v) { return Math.max(0, Math.min(1, v)); }

    window.__hfSeek = function __hfSeek(sec) {
      const t = Math.max(0, Math.min(COMPOSITION.duration_sec, Number(sec) || 0));
      for (const item of nodes) {
        const start = item.scene.start_sec;
        const end = start + item.scene.duration_sec;
        const active = t >= start && (t < end || (end >= COMPOSITION.duration_sec && t <= end));
        if (!active) {
          item.el.style.opacity = '0';
          item.el.style.transform = 'translateY(28px)';
          continue;
        }
        const local = t - start;
        const fadeIn = clamp01(local / 0.25);
        const fadeOut = clamp01((end - t) / 0.2);
        const alpha = Math.min(fadeIn, end >= COMPOSITION.duration_sec ? 1 : fadeOut);
        const y = (1 - fadeIn) * 28;
        item.el.style.opacity = String(Number(alpha.toFixed(4)));
        item.el.style.transform = 'translateY(' + y.toFixed(2) + 'px)';
      }
      return t;
    };

    window.__hfSeek(0);
  </script>
</body>
</html>
`;

  return [
    { rel: 'index.html', content: html },
    { rel: 'composition.json', content: `${JSON.stringify(compJson, null, 2)}\n` },
  ];
}

export async function runRemotionBridge({
  planPath,
  outDirPath,
  format = 'remotion',
  name = 'ReelsProject',
}) {
  if (!planPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--plan <timeline.json> is required');
  }
  if (!outDirPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <dir> is required');
  }

  const fmt = String(format || 'remotion').toLowerCase();
  if (fmt !== 'remotion' && fmt !== 'hyperframes') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --format "${format}" (valid: remotion, hyperframes)`);
  }

  const absPlan = path.resolve(planPath);
  if (!fs.existsSync(absPlan) || !fs.statSync(absPlan).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Plan file not found: ${planPath}`);
  }

  let plan;
  try {
    plan = JSON.parse(fs.readFileSync(absPlan, 'utf8'));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in plan file: ${planPath}`);
  }
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Plan file must be a JSON object');
  }
  if (plan.watermark !== undefined && plan.watermark !== false && plan.watermark !== null) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Watermarking is permanently disabled in Reels Studio (watermark: true is rejected).',
      { exitCode: 2 },
    );
  }

  const bridge = extractBridgeScenes(plan);
  const projectName = String(name || 'ReelsProject').trim() || 'ReelsProject';
  const outDir = ensureDirSafe(outDirPath);

  const fileSpecs =
    fmt === 'remotion'
      ? buildRemotionFiles({ name: projectName, bridge })
      : buildHyperframesFiles({ name: projectName, bridge });

  const dests = fileSpecs.map((f) => ensureContainedNonSymlink(f.rel, outDir));
  for (const dest of dests) {
    guardNotOverwriteSource(dest, [absPlan]);
  }

  await withSafeTempDir('reels-studio-bridge', async (tmpDir) => {
    const tx = fileSpecs.map((f, idx) => {
      const staged = path.join(tmpDir, `file-${idx}.tmp`);
      fs.writeFileSync(staged, f.content, 'utf8');
      return { stagedPath: staged, destPath: dests[idx], rootDir: outDir, sources: [absPlan] };
    });
    publishTransaction(tx);
  });

  return {
    ok: true,
    command: 'remotion-bridge',
    format: fmt,
    out_dir: outDir,
    files: dests,
    scene_count: bridge.scenes.length,
  };
}

export default {
  name: 'hybrid-kit',
  version: '2.4.0',
  provides: ['hybrid-kit'],
  needs: ['env'],

  register(api) {
    api.registerService('hybrid-kit', {
      MARKETING_TEMPLATES,
      MARKETING_TEMPLATE_MAP,
      generateHooksPayload,
      runRemotionBridge,
    });

    api.registerCommand({
      name: 'hooks',
      summary: 'Generate up to 10 A/B 3s hooks, 3C checklist, 5-beat script & 7-day 40/30/20/10 calendar',
      usage: 'reels-studio hooks --topic "<topic>" [--niche "<niche>"] [--count 10] [--duration 45] [--lang vi|en] [--out hooks.json]',
      async run({ flags }) {
        const outArg = flags.out ? String(flags.out) : null;
        const absOut = outArg ? guardNotOverwriteSource(outArg, []) : null;
        const payload = generateHooksPayload({
          topic: flags.topic ? String(flags.topic) : '',
          niche: flags.niche ? String(flags.niche) : '',
          count: flags.count ?? 10,
          duration: flags.duration ?? 45,
          lang: flags.lang ? String(flags.lang) : 'vi',
        });
        if (absOut) {
          safeWriteText(absOut, `${JSON.stringify(payload, null, 2)}\n`);
          payload.out = absOut;
        }
        return payload;
      },
    });

    api.registerCommand({
      name: 'marketing-kit',
      summary: 'List 6 industry marketing video templates or scaffold brief, script, timeline & hooks workspace',
      usage: 'reels-studio marketing-kit <ls|scaffold> [template] [--topic "<topic>"] [--out <dir>] [--lang vi|en]',
      async run({ args, flags }) {
        const action = String(args[0] || 'ls').toLowerCase();

        if (action === 'ls') {
          return {
            ok: true,
            command: 'marketing-kit',
            action: 'ls',
            count: MARKETING_TEMPLATES.length,
            templates: MARKETING_TEMPLATES,
          };
        }

        if (action === 'scaffold') {
          const tplId = String(args[1] || flags.template || '').trim();
          const tpl = MARKETING_TEMPLATE_MAP.get(tplId);
          if (!tpl) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown marketing template "${tplId}" (valid: ${MARKETING_TEMPLATES.map((t) => t.id).join(', ')})`,
            );
          }

          const topic = String(flags.topic || '').trim();
          const outArg = flags.out ? String(flags.out) : '';
          if (!topic) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--topic "<topic>" is required');
          if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <dir> is required');

          const lang = String(flags.lang || 'vi').toLowerCase();
          if (lang !== 'vi' && lang !== 'en') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--lang must be "vi" or "en" (got "${lang}")`);
          }

          const outDir = ensureDirSafe(outArg);
          const hooksPayload = generateHooksPayload({
            topic,
            niche: tpl.industry,
            count: 10,
            duration: tpl.duration_sec,
            lang,
          });

          const brief = {
            version: VERSION,
            template: tpl.id,
            name: tpl.name,
            industry: tpl.industry,
            topic,
            lang,
            aspect: tpl.aspect,
            duration_sec: tpl.duration_sec,
            bpm: tpl.bpm,
            hook_formula: tpl.hook_formula,
            palette: tpl.palette,
            subtitle_style: tpl.subtitle_style,
            scenes: tpl.scenes,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };

          const scriptLines = [
            `# ${tpl.name} — ${topic}`,
            `# Template: ${tpl.id} | Industry: ${tpl.industry} | ${tpl.aspect} | ${tpl.duration_sec}s | ${tpl.bpm} BPM`,
            '',
            ...hooksPayload.script_beats.map((b) => `[${b.range} · ${b.label}] (${b.visual_cue})\n${b.narration}\n`),
          ];

          const timelineTemplate = {
            aspect: tpl.aspect,
            fps: 30,
            watermark: false,
            title: hooksPayload.hooks[0]?.text || topic,
            clips: tpl.scenes.map((sc) => ({
              src: `./scene-${String(sc.index).padStart(2, '0')}.png`,
              duration: sc.duration_sec,
              ken_burns: sc.camera === 'ken-burns-in',
              title: sc.name,
              caption: sc.caption,
            })),
            music: { src: './bed.wav', gain_db: -12 },
            subtitles: { src: './subtitles.srt', style: tpl.subtitle_style, position: 'bottom_safe' },
          };

          const fileSpecs = [
            { name: 'brief.json', content: `${JSON.stringify(brief, null, 2)}\n` },
            { name: 'script.txt', content: `${scriptLines.join('\n')}` },
            { name: 'timeline-template.json', content: `${JSON.stringify(timelineTemplate, null, 2)}\n` },
            { name: 'hooks.json', content: `${JSON.stringify(hooksPayload, null, 2)}\n` },
          ];

          const dests = fileSpecs.map((f) => ensureContainedNonSymlink(f.name, outDir));
          for (const d of dests) {
            guardNotOverwriteSource(d, []);
          }

          await withSafeTempDir('reels-studio-mktkit', async (tmpDir) => {
            const tx = fileSpecs.map((f, idx) => {
              const staged = path.join(tmpDir, f.name);
              fs.writeFileSync(staged, f.content, 'utf8');
              return { stagedPath: staged, destPath: dests[idx], rootDir: outDir, sources: [] };
            });
            publishTransaction(tx);
          });

          return {
            ok: true,
            command: 'marketing-kit',
            action: 'scaffold',
            template: tpl.id,
            topic,
            lang,
            out: outDir,
            files: dests,
          };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown marketing-kit subcommand: "${action}" (use ls or scaffold)`,
        );
      },
    });

    api.registerCommand({
      name: 'remotion-bridge',
      summary: 'Generate a self-contained Remotion TSX or deterministic HyperFrames HTML motion project from timeline/storyboard JSON',
      usage: 'reels-studio remotion-bridge --plan <timeline.json> --out <dir> [--format remotion|hyperframes] [--name "ReelsProject"]',
      async run({ flags }) {
        return runRemotionBridge({
          planPath: flags.plan ? String(flags.plan) : '',
          outDirPath: flags.out ? String(flags.out) : '',
          format: flags.format ? String(flags.format) : 'remotion',
          name: flags.name ? String(flags.name) : 'ReelsProject',
        });
      },
    });
  },
};
