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
  HOOK_PATTERNS,
  PATTERN_SOURCE,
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
  for (const re of BRAND_RULES.forbidden_product) hit('warn', 'khung4-product', re, 'AgentSea chỉ bán gói phần mềm hoặc dịch vụ cài đặt (Khung 4)');
  for (const re of BRAND_RULES.course_words) hit('warn', 'khung4-course', re, 'Từ về khoá học: chỉ dùng nếu anh đã duyệt hướng B');
  for (const re of BRAND_RULES.price_figure) hit('warn', 'price', re, 'Có con số giá: giá phải do anh duyệt');
  if (GLOBAL_CHANNELS.includes(channel)) {
    for (const re of BRAND_RULES.global_leak) hit('block', 'global-leak', re, 'Kênh global không được nhắc .vn');
  }
  if (/[^\u0000-\u007f]/.test(t) === false && /[a-z]/i.test(t) && channel !== 'github') {
    findings.push({ level: 'warn', rule: 'diacritics', match: '', message: 'Văn bản không có dấu tiếng Việt: kiểm lại' });
  }
  return { ok: !findings.some((f) => f.level === 'block'), findings };
}

// ---------- plan ----------
function buildCaption(variant, channel, topic) {
  const spec = CHANNELS[channel];
  const body = `${variant.hook}\n\n${variant.concept_name}. Ý chính: ${variant.beats.join(' → ')}.`;
  const tags = ['#AIagent', '#chudoanhnghiep', '#tudonghoa', '#kinhdoanhnho', '#agentsea'].slice(0, spec.hashtags[1]);
  const caption = `${body}\n\n${tags.join(' ')}`.slice(0, spec.caption_max);
  const out = { channel, label: spec.label, caption, status: 'NHAP-CHO-ANH-DUYET' };
  if (spec.title_max) out.title = variant.hook.slice(0, spec.title_max);
  return out;
}

export function buildPlan({ topic, pain, tool, old, n, concepts = 3, hooks = 3, channels = ['fb-reels', 'tiktok', 'ig-reels', 'yt-shorts'], seed }) {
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
      publish: 'KHÔNG tự đăng. Mọi bản nháp chờ anh duyệt.',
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

// ---------- đăng ký lệnh ----------
export default {
  name: 'viral-lab',
  version: '3.1.0',
  provides: ['viral-lab'],
  needs: ['env'],

  register(api) {
    api.registerService('viral-lab', { buildPlan, buildReport, buildNextRound, scoreRecords, lintText, SCORE_WEIGHTS });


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
      usage: 'reels-studio viral-plan --topic "<chủ đề>" [--pain "<nỗi đau>"] [--tool "<tên>"] [--concepts 3] [--hooks 3] [--channels fb-reels,tiktok,ig-reels,yt-shorts] --out experiment.json',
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
      name: 'brand-check',
      summary: 'Kiểm nhãn hiệu: lint chữ (văn mẫu AI, hứa thu nhập, giá, Khung 4, rò .vn kênh global) và/hoặc thông số video 1080x1920',
      usage: 'reels-studio brand-check [--text "<nội dung>" | --file caption.txt] [--video out.mp4] [--channel fb-reels|tiktok|ig-reels|yt-shorts|github|agentsea.space]',
      async run({ flags }) {
        const result = { ok: true, command: 'brand-check' };
        let text = flags.text ? String(flags.text) : '';
        if (flags.file) text += `\n${fs.readFileSync(path.resolve(String(flags.file)), 'utf8')}`;
        if (text.trim()) {
          result.text = lintText(text, { channel: flags.channel ? String(flags.channel) : 'fb-reels' });
          if (!result.text.ok) result.ok = false;
        }
        if (flags.video) {
          result.video = await checkVideoBrand(flags.video);
          if (!result.video.ok) result.ok = false;
        }
        if (!text.trim() && !flags.video) throw bad('Cần --text, --file hoặc --video');
        return result;
      },
    });
  },
};
