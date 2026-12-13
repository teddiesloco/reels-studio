// Reels Studio v3.1 — Viral Lab: vòng thử-sai tất định cho concept/hook/kênh (0 token AI)
// Lệnh: viral-plan, viral-record, viral-report, brand-check. KHÔNG đăng bài, KHÔNG tự động comment/reaction.

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { safeWriteText } from '../core/paths.mjs';
import {
  BRAND_KIT,
  BRAND_RULES,
  CHANNELS,
  CONCEPTS,
  GLOBAL_CHANNELS,
  COMMENT_KINDS,
  FORMAT_CHANNELS,
  HOOK_PATTERNS,
  IMAGE_CONCEPTS,
  PATTERN_SOURCE,
  TEXT_FORMATS,
  REQUIRED_HANDLE,
  TIERS,
  TREND_PLATFORMS,
} from './viral-patterns.mjs';

const bad = (msg, hint = '') => new ReelsStudioError(ERROR_CODES.INPUT_INVALID, msg, { hint });

// ---------- helpers tất định ----------
function hashSeed(str) {
  let h = 2166136261;
  for (const c of String(str)) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(arr, rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function wordCount(s) {
  return String(s).trim().split(/\s+/).filter(Boolean).length;
}

function fill(tpl, slots) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => slots[k] ?? '');
}

function loadExp(file) {
  if (!file) throw bad('--exp <experiment.json> là bắt buộc');
  let data;
  try {
    data = JSON.parse(fs.readFileSync(path.resolve(String(file)), 'utf8'));
  } catch (e) {
    throw bad(`Không đọc được experiment: ${e.message}`);
  }
  if (!data || !Array.isArray(data.variants) || !Array.isArray(data.records)) {
    throw bad('experiment.json sai cấu trúc (cần variants[] và records[])');
  }
  return data;
}

function saveExp(file, data) {
  safeWriteText(path.resolve(String(file)), `${JSON.stringify(data, null, 2)}\n`);
}

function num(v, name, { min = 0, max = Infinity, required = false } = {}) {
  if (v === undefined || v === null || v === true) {
    if (required) throw bad(`--${name} là bắt buộc`);
    return undefined;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`--${name} phải trong [${min}, ${max}] (nhận "${v}")`);
  return n;
}

// ---------- brand lint ----------
export function lintText(text, { channel = 'fb-reels' } = {}) {
  const t = String(text || '');
  const findings = [];
  const hit = (level, rule, re, msg) => {
    const m = t.match(re);
    if (m) findings.push({ level, rule, match: m[0], message: msg });
  };
  for (const re of BRAND_RULES.slop) hit('block', 'ai-slop', re, 'Văn mẫu AI, viết lại giọng người thật');
  for (const re of BRAND_RULES.income_claims) hit('block', 'income-claim', re, 'Cam kết thu nhập/kết quả: không được hứa');
  for (const re of BRAND_RULES.forbidden_product) hit('block', 'restricted-offer', re, 'Nội dung chứa định dạng sản phẩm bị hạn chế theo quy tắc kiểm duyệt');
  for (const re of BRAND_RULES.course_words) hit('warn', 'course-word', re, 'Từ khóa khóa học/đào tạo: cần kiểm duyệt trước khi xuất bản');
  for (const re of BRAND_RULES.price_figure) hit('warn', 'price', re, 'Có con số giá: cần kiểm duyệt kỹ trước khi xuất bản');
  if (channel !== 'github') for (const re of BRAND_RULES.icp_banned) hit('block', 'audience-jargon', re, 'Từ ngữ dễ gây xa cách với khán giả đại chúng, nên viết tự nhiên hơn');
  for (const re of BRAND_RULES.wrong_handle) hit('block', 'wrong-handle', re, `Chỉ dùng đúng handle thương hiệu ${REQUIRED_HANDLE}`);
  if (channel !== 'github') {
    for (const re of BRAND_RULES.dev_jargon) hit('block', 'dev-jargon', re, 'Khán giả không chuyên kỹ thuật: tránh thuật ngữ lập trình');
  }
  if (GLOBAL_CHANNELS.includes(channel)) {
    for (const re of BRAND_RULES.global_leak) hit('block', 'global-leak', re, 'Kênh quốc tế không nên gắn tên miền địa phương .vn');
  }
  if (/[^\u0000-\u007f]/.test(t) === false && /[a-z]/i.test(t) && !GLOBAL_CHANNELS.includes(channel)) {
    findings.push({ level: 'warn', rule: 'diacritics', match: '', message: 'Văn bản không có dấu tiếng Việt: kiểm lại' });
  }
  return { ok: !findings.some((f) => f.level === 'block'), findings };
}

// ---------- plan ----------
function buildCaption(variant, channel, topic) {
  const spec = CHANNELS[channel];
  const body = `${variant.hook}\n\n${variant.concept_name}. Ý chính: ${variant.beats.join(' → ')}.`;
  const tags = ['#chudoanhnghiep', '#kinhdoanhnho', '#trolyAI', '#reelsstudio', '#banhang'].slice(0, spec.hashtags[1]);
  const caption = `${body}${tags.length ? `\n\n${tags.join(' ')}` : ''}`.slice(0, spec.caption_max);
  const out = { channel, label: spec.label, caption, status: 'DRAFT-PENDING-REVIEW' };
  if (spec.title_max) out.title = variant.hook.slice(0, spec.title_max);
  return out;
}

export function buildPlan({ topic, pain, tool, old, n, concepts = 3, hooks = 3, channels = ['fb-reels', 'tiktok', 'ig-reels', 'yt-shorts', 'threads', 'fb-post'], seed }) {
  if (!String(topic || '').trim()) throw bad('--topic "<chủ đề>" là bắt buộc');
  const nConcepts = Math.min(Math.max(Math.trunc(concepts), 1), CONCEPTS.length);
  const nHooks = Math.min(Math.max(Math.trunc(hooks), 1), HOOK_PATTERNS.length);
  for (const c of channels) if (!CHANNELS[c]) throw bad(`Kênh không hợp lệ "${c}" (hợp lệ: ${Object.keys(CHANNELS).join(', ')})`);

  const slots = {
    topic: String(topic).trim(),
    pain: String(pain || 'trả lời khách').trim(),
    tool: String(tool || 'AI agent').trim(),
    old: String(old || 'Trả lời khách bằng tay').trim(),
    n: String(n || 3),
  };
  const planSeed = seed ?? hashSeed(`${slots.topic}|${slots.pain}`);
  const rand = rng(planSeed);
  const pickedConcepts = shuffled(CONCEPTS, rand).slice(0, nConcepts);
  const pickedHooks = shuffled(HOOK_PATTERNS, rand).slice(0, nHooks);

  const variants = [];
  let i = 1;
  for (const c of pickedConcepts) {
    for (const h of pickedHooks) {
      const hook = fill(h.text, slots);
      const v = {
        id: `V${String(i++).padStart(3, '0')}`,
        concept_id: c.id,
        concept_name: c.name,
        hook_pattern: h.id,
        hook,
        hook_words: wordCount(hook),
        hook_ok_12_words: wordCount(hook) <= 12,
        layout: c.layout,
        beats: c.beats,
        duration_sec: c.duration_sec,
        value: c.value,
        evidence: c.evidence,
        hook_evidence: h.evidence,
      };
      v.brand_lint = lintText(`${v.hook} ${v.beats.join(' ')}`, { channel: channels[0] });
      v.drafts = channels.map((ch) => buildCaption(v, ch, slots.topic));
      variants.push(v);
    }
  }

  return {
    ok: true,
    command: 'viral-plan',
    version: 1,
    created: new Date().toISOString(),
    seed: planSeed,
    topic: slots.topic,
    slots,
    channels,
    objective: 'reach',
    pattern_source: PATTERN_SOURCE,
    brand: BRAND_KIT,
    rules: {
      publish: 'KHÔNG tự đăng. Mọi bản nháp cần người kiểm duyệt trước khi xuất bản.',
      no_fake_engagement: 'Không tự động comment/reaction dạo giả người; chỉ trả lời comment của chính kênh, do người duyệt.',
    },
    variants,
    records: [],
  };
}

// ---------- record / report ----------
export const SCORE_WEIGHTS = Object.freeze({
  hold3s: 30, // tỉ lệ giữ qua 3 giây (0-1) * 30
  avg_watch_pct: 25, // % xem trung bình (0-1) * 25
  share_rate: 3000, // shares/views
  save_rate: 2000,
  comment_rate: 1000,
  follow_rate: 4000, // người theo dõi mới / views
  lead_rate: 0, // bán hàng tính sau: mặc định 0, bật bằng --lead-weight
});

function rates(r) {
  const v = r.views || 0;
  const div = (x) => (v > 0 && x !== undefined ? x / v : 0);
  return {
    hold3s: r.hold3s ?? 0,
    avg_watch_pct: r.avg_watch_pct ?? 0,
    share_rate: div(r.shares),
    save_rate: div(r.saves),
    comment_rate: div(r.comments),
    follow_rate: div(r.follows),
    lead_rate: div(r.leads),
  };
}

export function scoreRecords(records, leadWeight = 0) {
  const views = records.reduce((s, r) => s + (r.views || 0), 0);
  if (views === 0) return { views: 0, score: 0, rates: rates({ views: 0 }) };
  const w = { ...SCORE_WEIGHTS, lead_rate: leadWeight };
  // gộp có trọng số theo views
  const agg = { views, hold3s: 0, avg_watch_pct: 0, shares: 0, saves: 0, comments: 0, follows: 0, leads: 0 };
  for (const r of records) {
    agg.hold3s += (r.hold3s ?? 0) * (r.views || 0);
    agg.avg_watch_pct += (r.avg_watch_pct ?? 0) * (r.views || 0);
    for (const k of ['shares', 'saves', 'comments', 'follows', 'leads']) agg[k] += r[k] || 0;
  }
  agg.hold3s /= views;
  agg.avg_watch_pct /= views;
  const rt = rates(agg);
  let score = 0;
  for (const k of Object.keys(w)) score += w[k] * rt[k];
  return { views, score: Number(score.toFixed(2)), rates: rt };
}

function groupBy(records, variantsById, key) {
  const m = new Map();
  for (const r of records) {
    const v = variantsById.get(r.variant);
    if (!v) continue;
    const k = v[key];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

export function buildReport(exp, { minViews = 1000, margin = 0.15, leadWeight = 0 } = {}) {
  const byId = new Map(exp.variants.map((v) => [v.id, v]));
  const perVariant = exp.variants.map((v) => {
    const recs = exp.records.filter((r) => r.variant === v.id);
    const s = scoreRecords(recs, leadWeight);
    return { id: v.id, concept_id: v.concept_id, hook_pattern: v.hook_pattern, hook: v.hook, ...s, enough_data: s.views >= minViews };
  });
  const ranked = perVariant.filter((x) => x.enough_data).sort((a, b) => b.score - a.score);

  const rollup = (key) => {
    const g = groupBy(exp.records, byId, key);
    return [...g.entries()]
      .map(([k, recs]) => ({ key: k, ...scoreRecords(recs, leadWeight), enough_data: recs.reduce((s, r) => s + (r.views || 0), 0) >= minViews }))
      .sort((a, b) => b.score - a.score);
  };
  const perChannel = new Map();
  for (const r of exp.records) {
    if (!perChannel.has(r.channel)) perChannel.set(r.channel, []);
    perChannel.get(r.channel).push(r);
  }

  let verdict;
  if (ranked.length < 2) {
    verdict = { status: 'CHUA-DU-DU-LIEU', message: `Cần ít nhất 2 biến thể đạt ${minViews} lượt xem để so sánh.` };
  } else {
    const [a, b] = ranked;
    const lead = b.score > 0 ? (a.score - b.score) / b.score : 1;
    verdict =
      lead >= margin
        ? { status: 'CO-NGUOI-THANG', winner: a.id, lead_pct: Number((lead * 100).toFixed(1)), message: `${a.id} hơn ${b.id} ${(lead * 100).toFixed(1)}% (ngưỡng ${margin * 100}%).` }
        : { status: 'CHUA-PHAN-THANG-BAI', message: `${a.id} chỉ hơn ${b.id} ${(lead * 100).toFixed(1)}%, dưới ngưỡng ${margin * 100}%: chạy thêm.` };
  }

  return {
    ok: true,
    command: 'viral-report',
    objective: exp.objective || 'reach',
    thresholds: { min_views: minViews, margin, lead_weight: leadWeight },
    weights: { ...SCORE_WEIGHTS, lead_rate: leadWeight },
    caveat: 'Điểm là heuristic ưu tiên tầm với (giữ 3s, xem hết, chia sẻ, lưu, theo dõi). Mẫu nhỏ thì kết luận chỉ là giả thuyết.',
    verdict,
    variants: perVariant.sort((a, b) => b.score - a.score),
    by_concept: rollup('concept_id'),
    by_hook_pattern: rollup('hook_pattern'),
    by_channel: [...perChannel.entries()].map(([k, recs]) => ({ key: k, ...scoreRecords(recs, leadWeight) })).sort((a, b) => b.score - a.score),
  };
}

export function buildNextRound(exp, report, { seed } = {}) {
  const rand = rng(seed ?? hashSeed(`${exp.seed}|next|${exp.records.length}`));
  const topConcepts = report.by_concept.filter((x) => x.enough_data).slice(0, 1).map((x) => x.key);
  const topHooks = report.by_hook_pattern.filter((x) => x.enough_data).slice(0, 2).map((x) => x.key);
  const dropConcepts = new Set(report.by_concept.filter((x) => x.enough_data).slice(-1).map((x) => x.key));
  if (report.by_concept.filter((x) => x.enough_data).length < 2) dropConcepts.clear();

  const explore = shuffled(CONCEPTS.filter((c) => !exp.variants.some((v) => v.concept_id === c.id)), rand).slice(0, 1);
  const concepts = [...new Set([...topConcepts, ...explore.map((c) => c.id)])];
  const allHooks = shuffled(HOOK_PATTERNS, rand);
  const hookIds = [...new Set([...topHooks, ...allHooks.map((h) => h.id)])].slice(0, 3);

  const next = buildPlan({
    topic: exp.topic,
    pain: exp.slots?.pain,
    tool: exp.slots?.tool,
    old: exp.slots?.old,
    n: exp.slots?.n,
    concepts: Math.max(concepts.length, 1),
    hooks: hookIds.length,
    channels: exp.channels,
    seed: seed ?? hashSeed(`${exp.seed}|r2`),
  });
  // ép đúng tập concept/hook đã chọn (khai thác 1 + thăm dò 1)
  const cMap = new Map(CONCEPTS.map((c) => [c.id, c]));
  const hMap = new Map(HOOK_PATTERNS.map((h) => [h.id, h]));
  const variants = [];
  let i = 1;
  for (const cid of concepts.length ? concepts : [CONCEPTS[0].id]) {
    for (const hid of hookIds) {
      const c = cMap.get(cid);
      const h = hMap.get(hid);
      const hook = fill(h.text, next.slots);
      const v = {
        id: `V${String(i++).padStart(3, '0')}`,
        concept_id: c.id,
        concept_name: c.name,
        hook_pattern: h.id,
        hook,
        hook_words: wordCount(hook),
        hook_ok_12_words: wordCount(hook) <= 12,
        layout: c.layout,
        beats: c.beats,
        duration_sec: c.duration_sec,
        value: c.value,
        evidence: c.evidence,
        hook_evidence: h.evidence,
        role: topConcepts.includes(cid) ? 'khai-thac' : 'tham-do',
      };
      v.brand_lint = lintText(`${v.hook} ${v.beats.join(' ')}`, { channel: next.channels[0] });
      v.drafts = next.channels.map((ch) => buildCaption(v, ch, next.slots.topic));
      variants.push(v);
    }
  }
  next.variants = variants;
  next.round = (exp.round || 1) + 1;
  next.parent = { seed: exp.seed, dropped_concepts: [...dropConcepts] };
  return next;
}

// ---------- brand-check video ----------
async function probeVideo(file) {
  const res = await runCmd('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], {
    errorCode: ERROR_CODES.TOOL_MISSING,
  });
  return JSON.parse(res.stdout);
}

export async function checkVideoBrand(file) {
  const abs = path.resolve(String(file));
  if (!fs.existsSync(abs)) throw bad(`Không thấy video: ${abs}`);
  const info = await probeVideo(abs);
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  const dur = Number(info.format?.duration || 0);
  const [fn, fd] = String(v?.avg_frame_rate || '0/1').split('/').map(Number);
  const fps = fd ? fn / fd : 0;
  const checks = [
    { id: 'size', pass: v?.width === BRAND_KIT.canvas.width && v?.height === BRAND_KIT.canvas.height, got: `${v?.width}x${v?.height}`, want: '1080x1920' },
    { id: 'fps', pass: fps >= 29.5, got: Number(fps.toFixed(2)), want: '>=30' },
    { id: 'duration', pass: dur >= BRAND_KIT.duration.min_sec && dur <= BRAND_KIT.duration.max_sec, got: Number(dur.toFixed(1)), want: `${BRAND_KIT.duration.min_sec}-${BRAND_KIT.duration.max_sec}s` },
    { id: 'audio', pass: Boolean(a), got: a ? a.codec_name : 'none', want: 'có âm thanh' },
  ];
  return { ok: checks.every((c) => c.pass), file: abs, checks };
}


// ---------- ma trận 3 mẫu xoay vòng ----------
export function buildCalendar({ days = 7, perDay = 3, concepts, seed = 1 }) {
  if (!Number.isInteger(days) || days < 1 || days > 30) throw bad('--days phải là số nguyên 1-30');
  if (!Number.isInteger(perDay) || perDay < 1 || perDay > 6) throw bad('--per-day phải là số nguyên 1-6');
  const pool = concepts && concepts.length ? concepts : CONCEPTS.map((c) => c.id);
  const rand = rng(seed);
  const order = shuffled(pool, rand);
  const slots = [];
  let k = 0;
  for (let d = 1; d <= days; d++) {
    for (let s = 1; s <= perDay; s++) {
      const tier = TIERS[k % TIERS.length];
      slots.push({ day: d, slot: s, tier: tier.id, tier_label: tier.label, concept_id: order[k % order.length], status: 'CHUA-SAN-XUAT' });
      k++;
    }
  }
  const usedTiers = new Set(slots.map((x) => x.tier));
  return { ok: true, command: 'viral-calendar', days, per_day: perDay, total: slots.length, tiers: TIERS, covers_all_tiers: usedTiers.size === TIERS.length, slots, note: 'Chỉ là lịch sản xuất. Giờ đăng và việc đăng thuộc luồng pagebus, cần anh duyệt.' };
}

// ---------- lọc trend từ dữ liệu quét (dữ liệu do vidIQ/nguồn khác cấp; công cụ chỉ lọc, xếp hạng, báo thiếu) ----------
export function filterTrends(items, { minViews = 1000000, windowDays = 7, now = Date.now() } = {}) {
  if (!Array.isArray(items)) throw bad('Dữ liệu trend phải là mảng');
  const cutoff = now - windowDays * 86400000;
  const kept = [];
  const rejected = { low_views: 0, too_old: 0, bad_platform: 0, bad_row: 0 };
  for (const it of items) {
    if (!it || typeof it !== 'object' || !Number.isFinite(Number(it.views))) { rejected.bad_row++; continue; }
    const platform = String(it.platform || '').toLowerCase();
    if (!TREND_PLATFORMS.includes(platform)) { rejected.bad_platform++; continue; }
    const t = Date.parse(it.posted_at);
    if (!Number.isFinite(t) || t < cutoff) { rejected.too_old++; continue; }
    if (Number(it.views) < minViews) { rejected.low_views++; continue; }
    kept.push({ platform, url: it.url || '', handle: it.handle || '', title: it.title || '', views: Number(it.views), posted_at: it.posted_at, duration_sec: it.duration_sec });
  }
  kept.sort((a, b) => b.views - a.views);
  const coverage = Object.fromEntries(TREND_PLATFORMS.map((p) => [p, kept.filter((x) => x.platform === p).length]));
  const seen = new Set(items.map((i) => String(i?.platform || '').toLowerCase()));
  return {
    ok: true,
    command: 'trend-scan',
    thresholds: { min_views: minViews, window_days: windowDays },
    kept: kept.length,
    rejected,
    coverage,
    missing_platforms: TREND_PLATFORMS.filter((p) => !seen.has(p)),
    items: kept,
    caveat: 'Công cụ không tự cào mạng xã hội. Nó lọc dữ liệu quét được cấp vào (vidIQ outlier, xuất tay). Nền tảng thiếu dữ liệu được liệt kê ở missing_platforms.',
  };
}

// ---------- chuỗi dự phòng sinh ảnh ----------
export function parseChain(spec) {
  const chain = String(spec || '').split(',').map((s) => s.trim()).filter(Boolean).map((tok) => {
    const [provider, ...rest] = tok.split(':');
    return { provider, model: rest.join(':') || undefined };
  });
  if (!chain.length) throw bad('--chain rỗng (ví dụ: gemini:<model>,openai-compat,pollinations)');
  return chain;
}

export async function runFallbackChain(chain, tryOne) {
  const attempts = [];
  for (const step of chain) {
    try {
      const res = await tryOne(step);
      attempts.push({ ...step, ok: true });
      return { ok: true, used: step, attempts, result: res };
    } catch (e) {
      attempts.push({ ...step, ok: false, code: e?.code || 'ERR', error: String(e?.message || e).slice(0, 200) });
    }
  }
  return { ok: false, used: null, attempts };
}


// ---------- carousel / bài ảnh: dựng lại BỐ CỤC mẫu bằng tài sản của mình ----------
// layout = mô tả bố cục (do người/AI nhìn mẫu rồi ghi lại): chỉ học khung, KHÔNG sao chép chữ/ảnh/logo của bên khác.
export function buildCarousel({ layout, topic, slides, product, cta = '', funnel = {} }) {
  if (!layout || !Array.isArray(layout.slides) || !layout.slides.length) throw bad('layout.slides[] là bắt buộc (bố cục từng slide)');
  const copy = Array.isArray(slides) ? slides : [];
  const out = layout.slides.map((ls, i) => {
    const c = copy[i] || {};
    const headline = String(c.headline || '').trim();
    const body = String(c.body || '').trim();
    const lint = lintText(`${headline} ${body}`, { channel: 'fb-post' });
    return {
      index: i + 1,
      role: ls.role || (i === 0 ? 'hook' : i === layout.slides.length - 1 ? 'cta' : 'content'),
      layout_notes: ls.notes || '',
      headline,
      body,
      image_prompt: `Layout only (no third-party text/logo/brand): ${ls.notes || 'bố cục sạch'}. Vietnamese text "${headline}" in ${BRAND_KIT.palette.primary} on ${BRAND_KIT.palette.ink}. Product: ${product || BRAND_KIT.name}. Canvas 1080x1350.`,
      lint,
    };
  });
  const last = out[out.length - 1];
  const ctaPath = funnel.path || '';
  const ctaNext = funnel.destination || 'link bio / trang đích do người dùng cấu hình';
  const funnelNote = {
    path: ctaPath,
    then: ctaNext,
    note: ctaPath ? `Dẫn CTA tới ${ctaPath}` : 'Bổ sung liên kết đích trước khi xuất bản.',
  };
  const problems = [];
  if (out.some((s) => !s.headline)) problems.push('Thiếu headline ở một số slide (cần viết nội dung)');
  const lastText = `${last.headline} ${last.body} ${cta}`.trim();
  if (!/(bình luận|comment|bio|link|liên kết|nhận|xem|đăng ký|tham gia|tải|dùng thử)/i.test(lastText)) {
    problems.push('Slide cuối chưa có lời kêu gọi hành động (CTA) rõ ràng');
  }
  return {
    ok: out.every((s) => s.lint.ok) && problems.length === 0,
    command: 'carousel-plan',
    topic,
    source_layout: { id: layout.id || '', origin: layout.origin || '', copyright_rule: 'Chỉ học bố cục/concept; chữ, ảnh, logo, sản phẩm là của mình.' },
    slides: out,
    funnel: funnelNote,
    problems,
    status: 'DRAFT-PENDING-REVIEW',
  };
}


// ---------- gói nội dung đa định dạng ----------
export function buildContentPack({ topic, pain, perType = 2, seed }) {
  if (!String(topic || '').trim()) throw bad('--topic "<chủ đề>" là bắt buộc');
  const plan = buildPlan({ topic, pain, concepts: perType, hooks: 1, seed });
  const slots = plan.slots;
  const rand = rng(seed ?? hashSeed(`${slots.topic}|img`));
  const lintItem = (text, channel) => lintText(text, { channel });

  const video = plan.variants.map((v) => ({ id: v.id, concept: v.concept_name, hook: v.hook, beats: v.beats, duration_sec: v.duration_sec, channels: FORMAT_CHANNELS.video, lint: v.brand_lint }));

  const image = shuffled(IMAGE_CONCEPTS, rand).slice(0, perType).map((c) => ({
    id: c.id, concept: c.name, slides: c.slides, layout_notes: c.layout_notes, channels: FORMAT_CHANNELS.image,
    needs_ai_copy: true, next: 'carousel-plan (nhập chữ của mình) rồi GPT Image dựng',
  }));

  const hook = plan.variants[0].hook;
  const text = Object.entries(TEXT_FORMATS).map(([k, f]) => {
    const skeleton = f.structure.map((st, i) => (i === 0 ? `${st}: ${hook}` : `${st}: [cần viết]`));
    return { id: `text-${k}`, label: f.label, max_chars: f.max_chars, skeleton, channels: FORMAT_CHANNELS.text, needs_ai_copy: true, lint: lintItem(hook, 'fb-post') };
  });

  const caption = plan.variants[0].drafts.map((d) => ({ channel: d.channel, caption: d.caption, lint: lintItem(d.caption, d.channel) }));

  const comment = COMMENT_KINDS.map((c) => {
    const t = fill(c.template, slots);
    return { id: c.id, label: c.label, text: t, lint: lintItem(t, 'fb-post') };
  });

  const matrix = Object.fromEntries(Object.entries(FORMAT_CHANNELS).map(([f, chs]) => [f, chs]));
  const lints = [...video.map((x) => x.lint), ...text.map((x) => x.lint), ...caption.map((x) => x.lint), ...comment.map((x) => x.lint)];
  return {
    ok: lints.every((l) => l.ok),
    command: 'content-pack',
    topic: slots.topic,
    counts: { video: video.length, image: image.length, text: text.length, caption: caption.length, comment: comment.length },
    video, image, text, caption, comment,
    distribution_matrix: matrix,
    rules: {
      comment: 'Chỉ trả lời comment trên kênh của mình và comment ghim. KHÔNG đi comment/reaction dạo bằng bot.',
      publish: 'Mọi mục là bản nháp chờ người duyệt. Phần "needs_ai_copy" cần AI/người viết chữ thật.',
    },
    status: 'DRAFT-PENDING-REVIEW',
  };
}

// ---------- đăng ký lệnh ----------
export default {
  name: 'viral-lab',
  version: '3.1.0',
  provides: ['viral-lab'],
  needs: ['env'],

  register(api) {
    api.registerService('viral-lab', { buildContentPack, buildCarousel, buildCalendar, filterTrends, runFallbackChain, buildPlan, buildReport, buildNextRound, scoreRecords, lintText, SCORE_WEIGHTS });


    const mcp = (name, command, description, props, keys) =>
      api.registerMcpTool({
        name,
        description,
        inputSchema: { type: 'object', properties: props },
        handler: (args = {}) => {
          const flags = {};
          for (const k of keys) if (args[k] !== undefined) flags[k] = String(args[k]);
          return api.kernel.runCommand(command, [], flags);
        },
      });
    mcp('reels_viral_plan', 'viral-plan', 'Sinh ma trận thử nghiệm concept x hook + bản nháp caption từng kênh (không đăng)',
      { topic: { type: 'string' }, pain: { type: 'string' }, tool: { type: 'string' }, concepts: { type: 'number' }, hooks: { type: 'number' }, channels: { type: 'string' }, out: { type: 'string' } },
      ['topic', 'pain', 'tool', 'concepts', 'hooks', 'channels', 'out']);
    mcp('reels_viral_record', 'viral-record', 'Ghi số đo thật của 1 biến thể trên 1 kênh',
      { exp: { type: 'string' }, variant: { type: 'string' }, channel: { type: 'string' }, views: { type: 'number' }, hold3s: { type: 'number' }, 'avg-watch-pct': { type: 'number' }, shares: { type: 'number' }, saves: { type: 'number' }, comments: { type: 'number' }, follows: { type: 'number' }, leads: { type: 'number' } },
      ['exp', 'variant', 'channel', 'views', 'hold3s', 'avg-watch-pct', 'shares', 'saves', 'comments', 'follows', 'leads']);
    mcp('reels_viral_report', 'viral-report', 'Chấm điểm tầm với, chọn người thắng, sinh vòng tiếp theo',
      { exp: { type: 'string' }, 'min-views': { type: 'number' }, margin: { type: 'number' }, 'lead-weight': { type: 'number' }, 'next-out': { type: 'string' } },
      ['exp', 'min-views', 'margin', 'lead-weight', 'next-out']);
    mcp('reels_brand_check', 'brand-check', 'Lint chữ + kiểm thông số video theo nhãn hiệu',
      { text: { type: 'string' }, file: { type: 'string' }, video: { type: 'string' }, channel: { type: 'string' } },
      ['text', 'file', 'video', 'channel']);

    api.registerCommand({
      name: 'viral-plan',
      summary: 'Sinh ma trận thử nghiệm concept × hook từ kho mẫu viral, kèm bản nháp caption từng kênh (không đăng)',
      usage: 'reels-studio viral-plan --topic "<chủ đề>" [--pain "<nỗi đau>"] [--tool "<tên>"] [--concepts 3] [--hooks 3] [--channels fb-reels,tiktok,ig-reels,yt-shorts,threads] --out experiment.json',
      async run({ flags }) {
        const out = flags.out ? String(flags.out) : '';
        if (!out) throw bad('--out experiment.json là bắt buộc');
        const plan = buildPlan({
          topic: flags.topic,
          pain: flags.pain,
          tool: flags.tool,
          old: flags.old,
          n: flags.n,
          concepts: num(flags.concepts, 'concepts', { min: 1, max: CONCEPTS.length }) ?? 3,
          hooks: num(flags.hooks, 'hooks', { min: 1, max: HOOK_PATTERNS.length }) ?? 3,
          channels: flags.channels ? String(flags.channels).split(',').map((s) => s.trim()).filter(Boolean) : undefined,
          seed: num(flags.seed, 'seed'),
        });
        saveExp(out, plan);
        return { ok: true, command: 'viral-plan', out: path.resolve(out), variants: plan.variants.length, blocked: plan.variants.filter((v) => !v.brand_lint.ok).length };
      },
    });

    api.registerCommand({
      name: 'viral-record',
      summary: 'Ghi số đo thật của 1 biến thể trên 1 kênh vào sổ thử nghiệm',
      usage: 'reels-studio viral-record --exp experiment.json --variant V001 --channel tiktok --views N [--hold3s 0-1] [--avg-watch-pct 0-1] [--shares N] [--saves N] [--comments N] [--follows N] [--leads N]',
      async run({ flags }) {
        const exp = loadExp(flags.exp);
        const variant = String(flags.variant || '');
        if (!exp.variants.some((v) => v.id === variant)) throw bad(`Biến thể không tồn tại: "${variant}"`);
        const channel = String(flags.channel || '');
        if (!CHANNELS[channel]) throw bad(`Kênh không hợp lệ "${channel}" (hợp lệ: ${Object.keys(CHANNELS).join(', ')})`);
        const rec = {
          at: new Date().toISOString(),
          variant,
          channel,
          views: num(flags.views, 'views', { min: 0, required: true }),
          hold3s: num(flags['hold3s'], 'hold3s', { min: 0, max: 1 }),
          avg_watch_pct: num(flags['avg-watch-pct'], 'avg-watch-pct', { min: 0, max: 1 }),
          shares: num(flags.shares, 'shares'),
          saves: num(flags.saves, 'saves'),
          comments: num(flags.comments, 'comments'),
          follows: num(flags.follows, 'follows'),
          leads: num(flags.leads, 'leads'),
        };
        for (const k of Object.keys(rec)) if (rec[k] === undefined) delete rec[k];
        exp.records.push(rec);
        saveExp(flags.exp, exp);
        return { ok: true, command: 'viral-record', records: exp.records.length, recorded: rec };
      },
    });

    api.registerCommand({
      name: 'viral-report',
      summary: 'Chấm điểm tầm với, chọn concept/hook thắng (có ngưỡng dữ liệu) và sinh vòng thử tiếp theo',
      usage: 'reels-studio viral-report --exp experiment.json [--min-views 1000] [--margin 0.15] [--lead-weight 0] [--next-out round2.json]',
      async run({ flags }) {
        const exp = loadExp(flags.exp);
        const report = buildReport(exp, {
          minViews: num(flags['min-views'], 'min-views', { min: 1 }) ?? 1000,
          margin: num(flags.margin, 'margin', { min: 0, max: 5 }) ?? 0.15,
          leadWeight: num(flags['lead-weight'], 'lead-weight', { min: 0 }) ?? 0,
        });
        if (flags['next-out']) {
          const next = buildNextRound(exp, report);
          saveExp(flags['next-out'], next);
          report.next_round = { out: path.resolve(String(flags['next-out'])), variants: next.variants.length, round: next.round };
        }
        return report;
      },
    });


    api.registerCommand({
      name: 'viral-calendar',
      summary: 'Lịch sản xuất xoay vòng 3 mẫu (10s B-roll / 22-32s giọng EN phụ đề vàng / 60-120s kể chuyện)',
      usage: 'reels-studio viral-calendar [--days 7] [--per-day 3] [--seed N] [--out calendar.json]',
      async run({ flags }) {
        const cal = buildCalendar({ days: num(flags.days, 'days', { min: 1, max: 30 }) ?? 7, perDay: num(flags['per-day'], 'per-day', { min: 1, max: 6 }) ?? 3, seed: num(flags.seed, 'seed') ?? 1 });
        if (flags.out) saveExp(flags.out, cal);
        return cal;
      },
    });

    api.registerCommand({
      name: 'trend-scan',
      summary: 'Lọc dữ liệu quét trend (>1M view/tuần, 4 nền tảng), xếp hạng và báo nền tảng còn thiếu dữ liệu',
      usage: 'reels-studio trend-scan --in items.json [--min-views 1000000] [--window-days 7] [--out trends.json]',
      async run({ flags }) {
        if (!flags.in) throw bad('--in items.json là bắt buộc');
        let items;
        try { items = JSON.parse(fs.readFileSync(path.resolve(String(flags.in)), 'utf8')); } catch (e) { throw bad(`Không đọc được ${flags.in}: ${e.message}`); }
        const out = filterTrends(items, { minViews: num(flags['min-views'], 'min-views', { min: 1 }) ?? 1000000, windowDays: num(flags['window-days'], 'window-days', { min: 1, max: 90 }) ?? 7 });
        if (flags.out) saveExp(flags.out, out);
        return out;
      },
    });

    api.registerCommand({
      name: 'image-fallback',
      summary: 'Sinh ảnh với chuỗi dự phòng nhà cung cấp (hết quota/lỗi thì sang bước kế), ghi lại từng lần thử',
      usage: 'reels-studio image-fallback --prompt "<text>" --out img.png --chain "gemini:<model>,openai-compat,pollinations" [--aspect 9:16]',
      async run({ flags }) {
        if (!flags.prompt || !flags.out) throw bad('--prompt và --out là bắt buộc');
        const chain = parseChain(flags.chain || 'gemini:gemini-2.5-flash-image,openai-compat,pollinations');
        const r = await runFallbackChain(chain, (step) =>
          api.kernel.runCommand('image', ['create'], { prompt: String(flags.prompt), out: String(flags.out), provider: step.provider, ...(step.model ? { model: step.model } : {}), aspect: String(flags.aspect || '9:16') }),
        );
        if (!r.ok) {
          throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Mọi nhà cung cấp trong chuỗi đều lỗi: ${r.attempts.map((a) => `${a.provider}(${a.error || 'ok'})`).join(', ')}`, { exitCode: 1 });
        }
        return { command: 'image-fallback', ...r, result: undefined, out: path.resolve(String(flags.out)) };
      },
    });


    api.registerCommand({
      name: 'carousel-plan',
      summary: 'Dựng kế hoạch carousel/bài ảnh từ bố cục mẫu (layout.json) + nội dung của mình; sinh prompt ảnh từng slide, lint và kiểm CTA cuối',
      usage: 'reels-studio carousel-plan --layout layout.json --copy copy.json --topic "<chủ đề>" [--product "<tên>"] [--cta "<câu>"] --out carousel.json',
      async run({ flags }) {
        if (!flags.layout || !flags.copy || !flags.topic) throw bad('--layout, --copy và --topic là bắt buộc');
        const rd = (f) => { try { return JSON.parse(fs.readFileSync(path.resolve(String(f)), 'utf8')); } catch (e) { throw bad(`Không đọc được ${f}: ${e.message}`); } };
        const plan = buildCarousel({ layout: rd(flags.layout), slides: rd(flags.copy), topic: String(flags.topic), product: flags.product ? String(flags.product) : '', cta: flags.cta ? String(flags.cta) : '' });
        if (flags.out) saveExp(flags.out, plan);
        return plan;
      },
    });


    api.registerCommand({
      name: 'content-pack',
      summary: 'Gói nội dung đa định dạng từ 1 chủ đề: video, ảnh/carousel, text ngắn+dài, caption 6 kênh, comment (chỉ kênh mình) + ma trận phân phối',
      usage: 'reels-studio content-pack --topic "<chủ đề>" [--pain "<nỗi đau>"] [--per-type 2] [--out pack.json]',
      async run({ flags }) {
        const pack = buildContentPack({ topic: flags.topic, pain: flags.pain, perType: num(flags['per-type'], 'per-type', { min: 1, max: 6 }) ?? 2, seed: num(flags.seed, 'seed') });
        if (flags.out) saveExp(flags.out, pack);
        return pack;
      },
    });

    api.registerCommand({
      name: 'brand-check',
      summary: 'Kiểm nhãn hiệu: lint chữ (văn mẫu AI, hứa thu nhập, giá, quy tắc nội dung, rò .vn kênh quốc tế) và/hoặc thông số video 1080x1920',
      usage: 'reels-studio brand-check [--text "<nội dung>" | --file caption.txt] [--video out.mp4] [--handle @MyBrand] [--expected-handle MyBrand] [--channel fb-reels|tiktok|ig-reels|yt-shorts|github|global]',
      async run({ flags }) {
        const result = { ok: true, command: 'brand-check' };
        let text = flags.text ? String(flags.text) : '';
        if (flags.file) text += `\n${fs.readFileSync(path.resolve(String(flags.file)), 'utf8')}`;
        if (text.trim()) {
          result.text = lintText(text, { channel: flags.channel ? String(flags.channel) : 'fb-reels' });
          if (!result.text.ok) result.ok = false;
        }
        if (flags.handle !== undefined) {
          const h = String(flags.handle).replace(/^@/, '').trim();
          const want = flags['expected-handle']
            ? String(flags['expected-handle']).replace(/^@/, '').trim()
            : (process.env.REELS_STUDIO_BRAND_HANDLE ? String(process.env.REELS_STUDIO_BRAND_HANDLE).replace(/^@/, '').trim() : null);
          const validFormat = /^[A-Za-z0-9_.-]{1,40}$/.test(h);
          const ok = validFormat && (want ? h === want : true);
          result.handle = { ok, got: h, ...(want ? { want } : {}) };
          if (!result.handle.ok) result.ok = false;
        }
        if (flags.video) {
          result.video = await checkVideoBrand(flags.video);
          if (!result.video.ok) result.ok = false;
        }
        if (!text.trim() && !flags.video && flags.handle === undefined) throw bad('Cần --text, --file, --video hoặc --handle');
        if (!result.ok) {
          // vẫn in kết quả đầy đủ rồi thoát mã 1 để dùng được làm cổng trong script/CI
          if (!process.argv.includes('mcp')) process.exitCode = 1; // MCP server dùng chung tiến trình: không đổi mã thoát
        }
        return result;
      },
    });
  },
};
