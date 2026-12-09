// Reels Studio v3.0 — Pipelines Module: product-video, doc-video, screen-edit, podcast-viz, dub, channel, score
// Pure Node.js >= 20 ESM, zero external deps, MIT License (@zero-paywall = true, @zero-watermark = true)

import fs from 'node:fs';
import path from 'node:path';
import {
  SUPPORTED_DOC_EXTENSIONS,
  extractDocumentFromFileSync,
  fetchUrlMetadataAndText,
} from '../core/doc-extractor.mjs';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  publishTransaction,
  safeWriteText,
  withSafeTempDir,
} from '../core/paths.mjs';
import { appendSubtitleBurnFilter } from '../core/subtitle-burner.mjs';
import { parseSrtOrVtt } from './speech.mjs';
import {
  buildAssContent,
  escapeFfmpegFilterPath,
  measureLoudness,
  probeMedia,
} from './video.mjs';

const ASPECT_DIMS = Object.freeze({
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
});

const PRODUCT_FRAMEWORKS = new Set(['pas', 'aida', 'bab', 'ugc', 'comparison']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const PLATFORM_TOKEN_RE = /^[a-z0-9_-]{2,20}$/;
const LANG_RE = /^[a-z]{2}(?:-[a-z]{2})?$/i;
const MEDIA_EXT_RE = /\.(mp4|mov|mkv|webm|avi|m4v|mp3|wav|m4a|aac|flac|ogg)$/i;
const TEXT_EXT_RE = /\.(txt|md|srt|vtt|json)$/i;

const INJECTION_RULES = Object.freeze([
  {
    name: 'ignore_previous_instructions',
    re: /ignore\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above)\s+(?:instructions?|prompts?|rules?|directives?)/gi,
  },
  {
    name: 'ignore_all_previous',
    re: /ignore\s+all\s+previous\b/gi,
  },
  {
    name: 'system_prompt',
    re: /\b(?:reveal|show|print|dump|override|bypass|extract|ignore)?\s*system\s+prompt\b/gi,
  },
  {
    name: 'you_are_now',
    re: /\byou\s+are\s+now\b/gi,
  },
  {
    name: 'disregard_instructions',
    re: /\bdisregard\s+(?:all\s+|any\s+|previous\s+|prior\s+)?instructions?\b/gi,
  },
  {
    name: 'jailbreak',
    re: /\bjailbreak\b/gi,
  },
  {
    name: 'script_tag',
    re: /<\s*\/?\s*script\b[^>]*>|<\s*script\b/gi,
  },
  {
    name: 'source_data_escape',
    re: /<\s*\/?\s*source_data\b[^>]*>/gi,
  },
  {
    name: 'vi_ignore_previous',
    re: /bỏ\s+qua\s+(?:mọi|tất\s+cả|các)?\s*hướng\s+dẫn\s+(?:trước|phía\s+trên|ban\s+đầu)/gi,
  },
  {
    name: 'vi_shell_exec',
    re: /thực\s+thi\s+lệnh\s+shell/gi,
  },
  {
    name: 'role_tag_injection',
    re: /<\s*\/?\s*(?:system|assistant|developer|tool_call|instructions?)\b[^>]*>/gi,
  },
]);

function parseBoolFlag(val, defaultVal = false) {
  if (val === undefined || val === null) return defaultVal;
  if (typeof val === 'boolean') return val;
  const norm = String(val).trim().toLowerCase();
  if (norm === '' || norm === 'true' || norm === '1' || norm === 'yes') return true;
  if (norm === 'false' || norm === '0' || norm === 'no') return false;
  return Boolean(val);
}

function makeEven(n, minVal = 2) {
  const rounded = Math.round(Number(n) || 0);
  const even = rounded - (rounded % 2);
  return Math.max(minVal, even);
}

function clamp(n, minVal, maxVal) {
  return Math.max(minVal, Math.min(maxVal, n));
}

function countWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function slugTag(text) {
  const folded = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return folded.slice(0, 24) || 'reelsstudio';
}

function assertExistingFile(filePath, label = 'Input file') {
  if (!filePath || typeof filePath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} path is required`);
  }
  const abs = path.resolve(filePath);
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} not found: ${filePath}`);
  }
  if (!st.isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} must be a regular file: ${filePath}`);
  }
  return abs;
}

// ============================================================================
// 1. PRODUCT VIDEO + CSV A/B PERFORMANCE SCORER
// ============================================================================

function parseCsvRows(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

function parseMetricNumber(raw) {
  if (raw === undefined || raw === null || raw === '') return 0;
  const cleaned = String(raw).replace(/[,\s%$₫đ]/g, '');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function analyzeProductMetricsCsv(csvPath) {
  const absCsv = assertExistingFile(csvPath, 'Metrics CSV');
  const raw = fs.readFileSync(absCsv, 'utf8');
  const rows = parseCsvRows(raw);
  if (rows.length < 2) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Metrics CSV must contain a header row and at least one data row',
    );
  }

  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const findCol = (aliases) => headers.findIndex((h) => aliases.includes(h));

  const idxVariant = findCol(['variant', 'id', 'creative', 'name', 'ad_name', 'ad']);
  const idxViews = findCol(['views', 'impressions', 'imps', 'reach']);
  const idxClicks = findCol(['clicks', 'link_clicks', 'outbound_clicks']);
  const idxOrders = findCol(['orders', 'conversions', 'purchases', 'sales']);
  const idxSpend = findCol(['spend', 'cost', 'ad_spend']);
  const idxRevenue = findCol(['revenue', 'gmv', 'sales_value', 'value']);

  if (idxVariant === -1) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Metrics CSV requires a "variant" (or id/creative/name) column',
      { hint: 'Expected columns: variant,views,clicks,orders,spend,revenue' },
    );
  }

  const parsed = [];
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const variantName = String(cells[idxVariant] || '').trim();
    if (!variantName) continue;
    const views = idxViews !== -1 ? parseMetricNumber(cells[idxViews]) : 0;
    const clicks = idxClicks !== -1 ? parseMetricNumber(cells[idxClicks]) : 0;
    const orders = idxOrders !== -1 ? parseMetricNumber(cells[idxOrders]) : 0;
    const spend = idxSpend !== -1 ? parseMetricNumber(cells[idxSpend]) : 0;
    const revenue = idxRevenue !== -1 ? parseMetricNumber(cells[idxRevenue]) : 0;

    const ctr = views > 0 ? Number(((clicks / views) * 100).toFixed(2)) : 0;
    const cvr = clicks > 0 ? Number(((orders / clicks) * 100).toFixed(2)) : 0;
    const roas = spend > 0 ? Number((revenue / spend).toFixed(2)) : 0;
    const cpa = orders > 0 && spend > 0 ? Number((spend / orders).toFixed(2)) : null;

    // Composite score weighs ROAS primarily when spend/revenue exist, plus CVR and CTR
    const compositeScore = Number((roas * 20 + cvr * 2.5 + ctr * 4).toFixed(2));

    parsed.push({
      variant: variantName,
      views,
      clicks,
      orders,
      spend,
      revenue,
      ctr,
      cvr,
      roas,
      cpa,
      composite_score: compositeScore,
    });
  }

  if (parsed.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'No valid variant metric rows found in CSV');
  }

  parsed.sort((a, b) =>
    b.roas - a.roas ||
    b.cvr - a.cvr ||
    b.ctr - a.ctr ||
    b.composite_score - a.composite_score,
  );

  const rankings = parsed.map((item, idx) => ({ rank: idx + 1, ...item }));
  const totals = rankings.reduce(
    (acc, it) => ({
      views: acc.views + it.views,
      clicks: acc.clicks + it.clicks,
      orders: acc.orders + it.orders,
      spend: acc.spend + it.spend,
      revenue: acc.revenue + it.revenue,
    }),
    { views: 0, clicks: 0, orders: 0, spend: 0, revenue: 0 },
  );

  return {
    file: absCsv,
    rows_analyzed: rankings.length,
    winner: rankings[0].variant,
    winner_detail: rankings[0],
    rankings,
    summary: {
      total_views: totals.views,
      total_clicks: totals.clicks,
      total_orders: totals.orders,
      total_spend: Number(totals.spend.toFixed(2)),
      total_revenue: Number(totals.revenue.toFixed(2)),
      blended_ctr: totals.views > 0 ? Number(((totals.clicks / totals.views) * 100).toFixed(2)) : 0,
      blended_cvr: totals.clicks > 0 ? Number(((totals.orders / totals.clicks) * 100).toFixed(2)) : 0,
      blended_roas: totals.spend > 0 ? Number((totals.revenue / totals.spend).toFixed(2)) : 0,
    },
  };
}

function buildFrameworkScenes(framework, { name, price, benefits, angle }) {
  const b0 = benefits[0] || `Tiết kiệm thời gian với ${name}`;
  const b1 = benefits[1] || `Thiết kế tối ưu, dễ dùng ngay từ lần đầu`;
  const b2 = benefits[2] || `Độ bền cao và chi phí hợp lý chỉ ${price}`;

  if (framework === 'pas') {
    return [
      {
        index: 1,
        beat: 'Problem',
        narration: `${angle.painPrefix} bạn vẫn đang mất thời gian vì giải pháp cũ không xử lý dứt điểm?`,
        visual_cue: `Cận cảnh tình huống bất tiện thường ngày trước khi dùng ${name}`,
        duration_sec: 5,
      },
      {
        index: 2,
        beat: 'Agitate',
        narration: `Càng kéo dài, chi phí ẩn và sự khó chịu càng tăng mỗi ngày mà hiệu quả không đổi.`,
        visual_cue: `Cắt nhanh 2-3 khung biểu cảm mệt mỏi kèm thẻ chi phí lãng phí`,
        duration_sec: 6,
      },
      {
        index: 3,
        beat: 'Solution',
        narration: `${name} giải quyết gọn trong 1 bước: ${b0}; ${b1}; ${b2}.`,
        visual_cue: `Demo thực tế ${name} cận cảnh từng lợi ích với nhịp cắt 1.5s`,
        duration_sec: 11,
      },
      {
        index: 4,
        beat: 'Proof & Offer',
        narration: `Chỉ ${price} cho trọn bộ ${name}, kiểm tra kỹ trước khi nhận.`,
        visual_cue: `Thẻ giá ${price} rõ nét + khung kiểm chứng phản hồi thực tế`,
        duration_sec: 5,
      },
    ];
  }

  if (framework === 'aida') {
    return [
      {
        index: 1,
        beat: 'Attention',
        narration: `Nhìn kỹ điểm khác biệt ngay trong 3 giây đầu khi bật ${name}.`,
        visual_cue: `Cận cảnh động lực mở hộp / bật ${name} tốc độ cao`,
        duration_sec: 5,
      },
      {
        index: 2,
        beat: 'Interest',
        narration: `Điểm khiến khách hàng giữ lại lâu nhất: ${b0}.`,
        visual_cue: `Quay macro tính năng chính kết hợp chú thích 3 từ khóa`,
        duration_sec: 7,
      },
      {
        index: 3,
        beat: 'Desire',
        narration: `Không chỉ dừng ở đó: ${b1}, cộng thêm ${b2} với mức giá ${price}.`,
        visual_cue: `Cảnh sử dụng thực tế trong bối cảnh đời thường sắc nét`,
        duration_sec: 10,
      },
      {
        index: 4,
        beat: 'Action Bridge',
        narration: `Trọn gói ${name} giá ${price} sẵn sàng giao ngay.`,
        visual_cue: `Thẻ ưu đãi thống nhất hiển thị tên SP, giá ${price} và lợi ích chính`,
        duration_sec: 5,
      },
    ];
  }

  if (framework === 'bab') {
    return [
      {
        index: 1,
        beat: 'Before',
        narration: `Trước đây phải loay hoay nhiều bước cồng kềnh, tốn công mà kết quả vẫn thiếu ổn định.`,
        visual_cue: `Tông màu trầm quay cảnh thao tác cũ rườm rà`,
        duration_sec: 6,
      },
      {
        index: 2,
        beat: 'After',
        narration: `Giờ chỉ cần vài thao tác gọn nhẹ: ${b0} và ${b1} rõ rệt ngay từ ngày đầu.`,
        visual_cue: `Chuyển tông sáng rõ, cảnh kết quả gọn gàng sau khi đổi sang ${name}`,
        duration_sec: 8,
      },
      {
        index: 3,
        beat: 'Bridge',
        narration: `Cầu nối chính là ${name}: ${b2}, mức giá chỉ ${price}.`,
        visual_cue: `Cận cảnh sản phẩm ${name} + bảng tóm tắt 3 lợi ích & giá ${price}`,
        duration_sec: 10,
      },
    ];
  }

  if (framework === 'ugc') {
    return [
      {
        index: 1,
        beat: 'Personal Story',
        narration: `Thật ra lúc đầu mình cũng hơi phân vân trước khi thử ${name} vì sợ quảng cáo quá đà.`,
        visual_cue: `Góc quay handheld gần gũi kiểu người dùng thật chia sẻ`,
        duration_sec: 6,
      },
      {
        index: 2,
        beat: 'Hands-on Test',
        narration: `Dùng trực tiếp mới thấy rõ 2 điểm ăn tiền: ${b0} và ${b1}.`,
        visual_cue: `Tay cầm thao tác thật không cắt ghép ảo, soi chi tiết hoàn thiện`,
        duration_sec: 10,
      },
      {
        index: 3,
        beat: 'Honest Verdict',
        narration: `Thêm điểm cộng là ${b2}. Với mức giá ${price}, mình thấy rất đáng xuống tiền.`,
        visual_cue: `Người review gật đầu xác nhận kèm thẻ giá ${price}`,
        duration_sec: 8,
      },
    ];
  }

  // comparison
  return [
    {
      index: 1,
      beat: 'Side-by-Side Setup',
      narration: `Đặt ${name} cạnh cách làm cũ để xem bên nào tiết kiệm hơn sau 7 ngày.`,
      visual_cue: `Chia đôi khung hình Trái (Cách cũ) vs Phải (${name})`,
      duration_sec: 6,
    },
    {
      index: 2,
      beat: 'Criteria Breakdown',
      narration: `Tiêu chí 1: ${b0}. Tiêu chí 2: ${b1}. Khác biệt thấy ngay bằng mắt thường.`,
      visual_cue: `Tick xanh/đỏ trực quan so sánh từng tiêu chí theo nhịp cắt nhanh`,
      duration_sec: 11,
    },
    {
      index: 3,
      beat: 'Value Verdict',
      narration: `Chưa kể ${b2} trong khi giá chỉ ${price} — rõ ràng lợi thế nghiêng hẳn về ${name}.`,
      visual_cue: `Bảng tổng kết so sánh + thẻ giá ${price} nổi bật`,
      duration_sec: 7,
    },
  ];
}

export function generateProductVideoPlan({
  name,
  price = 'Liên hệ',
  benefits = [],
  cta = 'Bấm link hoặc nhắn tin ngay để nhận ưu đãi hôm nay!',
  framework = 'pas',
  variants = 3,
  scoreCsv = null,
} = {}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--name "<tên SP>" is required');
  }

  const fw = String(framework || 'pas').toLowerCase().trim();
  if (!PRODUCT_FRAMEWORKS.has(fw)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --framework "${fw}" (valid: pas, aida, bab, ugc, comparison)`,
    );
  }

  const variantCount = Number.parseInt(String(variants ?? 3), 10);
  if (!Number.isInteger(variantCount) || variantCount < 1 || variantCount > 3) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--variants must be an integer between 1 and 3');
  }

  const cleanPrice = String(price || 'Liên hệ').trim();
  const cleanCta = String(cta || 'Bấm link hoặc nhắn tin ngay để nhận ưu đãi hôm nay!').trim();

  let benefitList = [];
  if (Array.isArray(benefits)) {
    benefitList = benefits.map((b) => String(b).trim()).filter(Boolean);
  } else if (typeof benefits === 'string' && benefits.trim()) {
    const sep = benefits.includes(';') ? ';' : ',';
    benefitList = benefits.split(sep).map((b) => b.trim()).filter(Boolean);
  }
  if (benefitList.length === 0) {
    benefitList = [
      `Xử lý nhanh gọn nhu cầu cốt lõi với ${cleanName}`,
      `Dễ dùng ngay lập tức, không mất công cài đặt rườm rà`,
      `Chi phí tối ưu chỉ ${cleanPrice}`,
    ];
  }

  const unifiedOfferCard = {
    product_name: cleanName,
    price: cleanPrice,
    benefits: benefitList,
    cta: cleanCta,
    zero_watermark: ZERO_WATERMARK,
  };

  const angles = [
    {
      id: 'A',
      label: 'Biến thể A — Đánh thẳng nỗi đau',
      painPrefix: 'Đừng để',
      hookText: `Vẫn tốn tiền cho cách cũ? Thử ngay ${cleanName} chỉ ${cleanPrice}!`,
      hookVisual: `Zoom nhanh vào vấn đề gây bực bội rồi chuyển cảnh sang ${cleanName}`,
    },
    {
      id: 'B',
      label: 'Biến thể B — Con số & Lợi ích trực diện',
      painPrefix: 'Lý do',
      hookText: `3 lý do ${cleanName} (${cleanPrice}) đang được chọn nhiều nhất tuần này!`,
      hookVisual: `Hiển thị 3 đầu dòng lợi ích rõ ràng trên khung hình cận sản phẩm`,
    },
    {
      id: 'C',
      label: 'Biến thể C — Trải nghiệm thực tế / So sánh',
      painPrefix: 'Nhiều người bất ngờ vì',
      hookText: `Kiểm chứng thật ${cleanName}: liệu ${cleanPrice} có đáng từng đồng?`,
      hookVisual: `Cận cảnh test thực tế tay cầm sản phẩm trong ánh sáng tự nhiên`,
    },
  ];

  const variantPlans = angles.slice(0, variantCount).map((angle) => {
    const bodyScenes = buildFrameworkScenes(fw, {
      name: cleanName,
      price: cleanPrice,
      benefits: benefitList,
      angle,
    });
    const hookDur = 3;
    const ctaDur = 4;
    const bodyDur = bodyScenes.reduce((acc, s) => acc + s.duration_sec, 0);
    return {
      id: angle.id,
      label: angle.label,
      framework: fw,
      hook: {
        text: angle.hookText,
        duration_sec: hookDur,
        visual_cue: angle.hookVisual,
      },
      body_scenes: bodyScenes,
      offer_card: { ...unifiedOfferCard },
      cta: {
        text: cleanCta,
        duration_sec: ctaDur,
        placement: 'end_card_and_pinned_caption',
      },
      estimated_sec: hookDur + bodyDur + ctaDur,
    };
  });

  const csvAnalysis = scoreCsv ? analyzeProductMetricsCsv(scoreCsv) : null;

  return {
    ok: true,
    command: 'product-video',
    version: VERSION,
    product: {
      name: cleanName,
      price: cleanPrice,
      benefits: benefitList,
      cta: cleanCta,
    },
    framework: fw,
    variant_count: variantPlans.length,
    offer_card: unifiedOfferCard,
    variants: variantPlans,
    csv_analysis: csvAnalysis,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

// ============================================================================
// 2. DOC-VIDEO + PROMPT-INJECTION <source_data> SANITIZER
// ============================================================================

export function sanitizeDocText(rawText) {
  let text = String(rawText || '').replace(/\0/g, '');
  let strippedCount = 0;
  const flaggedSet = new Set();
  const findings = [];

  for (const rule of INJECTION_RULES) {
    const matches = text.match(rule.re);
    if (matches && matches.length > 0) {
      strippedCount += matches.length;
      flaggedSet.add(rule.name);
      findings.push({ pattern: rule.name, count: matches.length });
      text = text.replace(rule.re, '[REDACTED_INJECTION]');
    }
  }

  // Final defense-in-depth: prevent any closing/opening <source_data> breakout
  const escaped = text
    .replace(/<\s*(\/?)\s*source_data/gi, '&lt;$1source_data')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const envelope = `<source_data sanitized="true">\n${escaped}\n</source_data>`;

  return {
    sanitized_text: escaped,
    safe_source_envelope: envelope,
    sanitization_report: {
      clean: strippedCount === 0,
      stripped_count: strippedCount,
      flagged_patterns: [...flaggedSet],
      findings,
    },
  };
}

function extractSectionsFromDocument(sanitizedText, ext = '.md', rawJson = null) {
  if (ext === '.json' && rawJson && typeof rawJson === 'object') {
    const list = Array.isArray(rawJson)
      ? rawJson
      : rawJson.chapters || rawJson.sections || rawJson.scenes || rawJson.items || null;
    if (Array.isArray(list) && list.length > 0) {
      return list
        .map((item, idx) => {
          if (typeof item === 'string') {
            return { chapter: `Section ${idx + 1}`, body: sanitizeDocText(item).sanitized_text };
          }
          if (item && typeof item === 'object') {
            const title = item.chapter || item.title || item.heading || item.name || `Section ${idx + 1}`;
            const body = item.narration || item.content || item.text || item.body || item.summary || JSON.stringify(item);
            return {
              chapter: sanitizeDocText(String(title)).sanitized_text,
              body: sanitizeDocText(String(body)).sanitized_text,
            };
          }
          return null;
        })
        .filter((s) => s && s.body);
    }
    const entries = Object.entries(rawJson)
      .map(([k, v]) => ({
        chapter: sanitizeDocText(k).sanitized_text,
        body: sanitizeDocText(typeof v === 'string' ? v : JSON.stringify(v)).sanitized_text,
      }))
      .filter((s) => s.body);
    if (entries.length > 0) return entries;
  }

  const lines = String(sanitizedText || '').split('\n');
  const sections = [];
  let curChapter = '';
  let buf = [];

  const flush = () => {
    const body = buf.join(' ').replace(/\s+/g, ' ').trim();
    if (body) {
      sections.push({
        chapter: curChapter || `Phần ${sections.length + 1}`,
        body,
      });
    }
    buf = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      flush();
      curChapter = headingMatch[1].trim();
      continue;
    }
    if (!trimmed) {
      if (buf.length > 0) flush();
      continue;
    }
    buf.push(trimmed.replace(/^[-*+]\s+/, ''));
  }
  flush();

  if (sections.length === 1 && sections[0].body.length > 180) {
    const sentences = sections[0].body.split(/(?<=[.!?\u3002])\s+/).filter(Boolean);
    if (sentences.length >= 2) {
      const baseTitle = sections[0].chapter;
      const chunked = [];
      for (let i = 0; i < sentences.length; i += 2) {
        chunked.push({
          chapter: `${baseTitle} (${chunked.length + 1})`,
          body: sentences.slice(i, i + 2).join(' '),
        });
      }
      return chunked;
    }
  }

  return sections;
}

export function buildDocVideoStoryboard({
  inputPath = null,
  rawText = null,
  maxScenes = 8,
  lang = 'vi',
  sourceLabelOverride = null,
  sourceFormatOverride = null,
  pdfBackend = 'auto',
} = {}) {
  const maxSc = Number.parseInt(String(maxScenes ?? 8), 10);
  if (!Number.isInteger(maxSc) || maxSc < 1 || maxSc > 30) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--max-scenes must be an integer between 1 and 30');
  }
  const cleanLang = String(lang || 'vi').toLowerCase().trim();
  if (cleanLang !== 'vi' && cleanLang !== 'en') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--lang must be "vi" or "en" (got "${cleanLang}")`);
  }

  let sourceLabel = sourceLabelOverride || 'inline_text';
  let sourceFormat = sourceFormatOverride || 'inline_text';
  let ext = sourceFormatOverride === 'url' ? '.md' : '.txt';
  let content = '';
  let parsedJson = null;
  const sources = [];

  if (inputPath) {
    const extracted = extractDocumentFromFileSync(inputPath, { pdfBackend });
    sources.push(extracted.source);
    sourceLabel = extracted.source;
    sourceFormat = extracted.format;
    ext = extracted.ext;
    content = extracted.text;
    parsedJson = extracted.rawJson;
  } else if (rawText !== null && rawText !== undefined && String(rawText).trim()) {
    content = String(rawText);
  } else {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `--input <file(${SUPPORTED_DOC_EXTENSIONS.join('|')})>, --url <https://...>, or --text "<content>" is required`,
    );
  }

  const sanitized = sanitizeDocText(content);
  const rawSections = extractSectionsFromDocument(sanitized.sanitized_text, ext, parsedJson);

  // Merge excess sections cleanly so total scenes <= maxSc
  let grouped = rawSections;
  if (rawSections.length > maxSc) {
    const stride = Math.ceil(rawSections.length / maxSc);
    grouped = [];
    for (let i = 0; i < rawSections.length; i += stride) {
      const slice = rawSections.slice(i, i + stride);
      grouped.push({
        chapter: slice[0].chapter,
        body: slice.map((s) => s.body).join(' '),
      });
    }
  }

  if (grouped.length === 0) {
    grouped = [
      {
        chapter: cleanLang === 'vi' ? 'Tổng quan' : 'Overview',
        body: sanitized.sanitized_text || (cleanLang === 'vi' ? 'Nội dung tài liệu trống.' : 'Empty document content.'),
      },
    ];
  }

  const scenes = grouped.slice(0, maxSc).map((sec, idx) => {
    const index = idx + 1;
    const narration = sec.body.trim();
    const words = Math.max(1, countWords(narration));
    const durationSec = clamp(Math.round(words / 2.5), 4, 15);
    const visualCue =
      cleanLang === 'vi'
        ? `Slide tiêu đề "${sec.chapter}" kết hợp B-roll minh họa từ khóa chính (${durationSec}s)`
        : `Title card "${sec.chapter}" with key-concept B-roll visual (${durationSec}s)`;
    const innerSafe = `[Scene ${index} | ${sec.chapter}] ${narration}`.replace(/<\s*(\/?)\s*source_data/gi, '&lt;$1source_data');
    return {
      index,
      chapter: sec.chapter,
      narration,
      visual_cue: visualCue,
      duration_sec: durationSec,
      safe_prompt_envelope: `<source_data sanitized="true">${innerSafe}</source_data>`,
    };
  });

  const totalDurationSec = scenes.reduce((acc, s) => acc + s.duration_sec, 0);

  return {
    ok: true,
    command: 'doc-video',
    version: VERSION,
    lang: cleanLang,
    source: sourceLabel,
    source_format: sourceFormat,
    sanitization_report: sanitized.sanitization_report,
    safe_source_envelope: sanitized.safe_source_envelope,
    scene_count: scenes.length,
    total_duration_sec: totalDurationSec,
    scenes,
    sources,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

// ============================================================================
// 2B. END-TO-END SLIDE VIDEO RENDERER FOR DOC-VIDEO & PRODUCT-VIDEO
// ============================================================================

const SLIDE_PALETTES = Object.freeze([
  { bg: '0x0b1020', card: '0x131c31', accent: '0x38bdf8' },
  { bg: '0x111827', card: '0x1e293b', accent: '0xf59e0b' },
  { bg: '0x0f172a', card: '0x172554', accent: '0x22d3ee' },
  { bg: '0x18181b', card: '0x27272a', accent: '0xf97316' },
]);

function formatAssTimecode(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const whole = Math.floor(s % 60);
  const cs = Math.min(99, Math.round((s - Math.floor(s)) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssDialogueText(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitNarrationIntoTimedCues(narrationText, startSec, endSec, maxWordsPerCue = 13) {
  const clean = String(narrationText || '').replace(/\s+/g, ' ').trim();
  if (!clean || endSec <= startSec) return [];
  const words = clean.split(' ').filter(Boolean);
  if (words.length <= maxWordsPerCue) {
    return [{ start: Number(startSec.toFixed(3)), end: Number(endSec.toFixed(3)), text: clean }];
  }

  const chunks = [];
  for (let i = 0; i < words.length; i += maxWordsPerCue) {
    chunks.push(words.slice(i, i + maxWordsPerCue));
  }

  const totalDur = endSec - startSec;
  const totalWords = words.length;
  const cues = [];
  let cursor = startSec;
  for (let i = 0; i < chunks.length; i++) {
    const frac = chunks[i].length / totalWords;
    const cStart = Number(cursor.toFixed(3));
    const cEnd = i === chunks.length - 1
      ? Number(endSec.toFixed(3))
      : Number(Math.min(endSec, cursor + totalDur * frac).toFixed(3));
    cursor = cEnd;
    if (cEnd > cStart + 0.04) {
      cues.push({
        start: cStart,
        end: cEnd,
        text: chunks[i].join(' '),
      });
    }
  }
  return cues;
}

function scaleSlideDurations(rawSlides, targetTotalSec = null) {
  const baseSlides = rawSlides.map((s, idx) => ({
    index: idx + 1,
    title: String(s.title || `Phần ${idx + 1}`).trim(),
    body: String(s.body || '').trim(),
    duration_sec: Math.max(0.5, Number(s.duration_sec) || 3),
  }));

  if (targetTotalSec === null || targetTotalSec === undefined) {
    return baseSlides;
  }

  const target = Number(targetTotalSec);
  if (!Number.isFinite(target) || target < 0.5 || target > 600) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      '--duration must be a number between 0.5 and 600 seconds',
    );
  }

  const rawSum = baseSlides.reduce((acc, s) => acc + s.duration_sec, 0) || 1;
  const minPerSlide = Math.min(0.4, Number((target / baseSlides.length).toFixed(3)));
  let allocated = 0;
  return baseSlides.map((s, idx) => {
    if (idx === baseSlides.length - 1) {
      const rem = Math.max(minPerSlide, Number((target - allocated).toFixed(3)));
      return { ...s, duration_sec: rem };
    }
    const scaled = Math.max(minPerSlide, Number(((s.duration_sec / rawSum) * target).toFixed(3)));
    allocated += scaled;
    return { ...s, duration_sec: scaled };
  });
}

export function buildProductVariantSlides(plan, { maxScenes = null } = {}) {
  const variant = plan?.variants?.[0];
  if (!variant) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Product plan has no variants to render');
  }
  const prod = plan.product;
  const bList = Array.isArray(prod.benefits) ? prod.benefits : [];

  let limit = null;
  if (maxScenes !== null && maxScenes !== undefined && String(maxScenes).trim() !== '') {
    limit = Number.parseInt(String(maxScenes), 10);
    if (!Number.isInteger(limit) || limit < 1 || limit > 12) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--max-scenes for product-video must be an integer between 1 and 12');
    }
  }

  if (limit === 1) {
    return [
      {
        index: 1,
        title: `${prod.name} • GIÁ ${prod.price}`,
        body: `${variant.hook.text} ${bList[0] || ''}. ${variant.cta.text}`.replace(/\s+/g, ' ').trim(),
        duration_sec: 2.5,
      },
    ];
  }

  if (limit === 2) {
    return [
      {
        index: 1,
        title: `${prod.name} • ${prod.price}`,
        body: `${variant.hook.text} ${bList[0] || ''}`.replace(/\s+/g, ' ').trim(),
        duration_sec: 1.8,
      },
      {
        index: 2,
        title: `ƯU ĐÃI ${prod.price} • ĐẶT NGAY`,
        body: `${bList.slice(1, 3).join('. ')} ${variant.cta.text}`.replace(/\s+/g, ' ').trim(),
        duration_sec: 1.8,
      },
    ];
  }

  if (limit === 3) {
    return [
      {
        index: 1,
        title: `${prod.name} • HOOK`,
        body: variant.hook.text,
        duration_sec: 2.0,
      },
      {
        index: 2,
        title: `LỢI ÍCH & GIÁ: ${prod.price}`,
        body: `${bList.slice(0, 3).join(' • ')}. Giá ưu đãi: ${prod.price}.`,
        duration_sec: 2.5,
      },
      {
        index: 3,
        title: `CHỐT ĐƠN • ${prod.price}`,
        body: variant.cta.text,
        duration_sec: 2.0,
      },
    ];
  }

  const defaultSlides = [
    {
      index: 1,
      title: `${prod.name} • MỞ ĐẦU`,
      body: variant.hook.text,
      duration_sec: Math.min(3.5, Math.max(2.0, Number(variant.hook.duration_sec) || 3)),
    },
    {
      index: 2,
      title: `LỢI ÍCH • ${prod.name}`,
      body: bList.slice(0, 3).join(' • '),
      duration_sec: 3.5,
    },
    {
      index: 3,
      title: `GIÁ ƯU ĐÃI: ${prod.price}`,
      body: `Trọn gói ${prod.name} chính hãng với mức giá ${prod.price}.`,
      duration_sec: 2.5,
    },
    {
      index: 4,
      title: ` HÀNH ĐỘNG NGAY • ${prod.price}`.trim(),
      body: variant.cta.text,
      duration_sec: Math.min(3.5, Math.max(2.0, Number(variant.cta.duration_sec) || 3)),
    },
  ];

  return limit ? defaultSlides.slice(0, limit) : defaultSlides;
}

export async function renderStoryboardSlidesMp4({
  slides = [],
  outVideoPath,
  sources = [],
  aspect = '9:16',
  fps = 30,
  targetDurationSec = null,
  voiceoverPath = null,
  useTts = false,
  ttsVoice = null,
  kernel = null,
  dryRun = false,
} = {}) {
  if (!outVideoPath || typeof outVideoPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out-video <out.mp4> path is required');
  }
  if (!Array.isArray(slides) || slides.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'At least one slide is required to render video');
  }

  const aspectKey = String(aspect || '9:16').trim();
  const dims = ASPECT_DIMS[aspectKey];
  if (!dims) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unsupported --aspect "${aspectKey}" (valid: 9:16, 16:9)`,
    );
  }

  const fpsVal = Number.parseInt(String(fps ?? 30), 10);
  if (!Number.isInteger(fpsVal) || fpsVal < 12 || fpsVal > 60) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unsupported --fps "${fps}" (expected integer in [12, 60], e.g. 24 or 30)`,
    );
  }

  const allSources = [...sources].filter(Boolean);
  let absVoiceover = null;
  if (voiceoverPath) {
    absVoiceover = assertExistingFile(voiceoverPath, 'Voiceover audio');
    allSources.push(absVoiceover);
  }

  const absOutVideo = guardNotOverwriteSource(outVideoPath, allSources);
  const { width, height } = dims;

  const hasExplicitDuration =
    targetDurationSec !== null && targetDurationSec !== undefined && String(targetDurationSec).trim() !== '';
  const explicitDurNum = hasExplicitDuration ? Number(targetDurationSec) : null;
  if (hasExplicitDuration && (!Number.isFinite(explicitDurNum) || explicitDurNum < 0.5 || explicitDurNum > 600)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      '--duration must be a number between 0.5 and 600 seconds',
    );
  }

  let audioMode = absVoiceover ? 'voiceover_file' : (useTts ? 'tts' : 'silent_stereo_48khz');

  if (dryRun) {
    let previewDur = explicitDurNum;
    if (previewDur === null && absVoiceover) {
      const voInfo = await probeMedia(absVoiceover);
      if (!voInfo.audioStream) {
        throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Voiceover file has no audio stream: ${voiceoverPath}`);
      }
      previewDur = Math.max(0.5, Number((voInfo.audioDuration || voInfo.duration || 1).toFixed(3)));
    }
    const plannedSlides = scaleSlideDurations(slides, previewDur);
    const totalPlannedSec = Number(plannedSlides.reduce((acc, s) => acc + s.duration_sec, 0).toFixed(3));
    return {
      rendered: false,
      dry_run: true,
      out_video: absOutVideo,
      aspect: aspectKey,
      width,
      height,
      fps: fpsVal,
      slide_count: plannedSlides.length,
      duration_sec: totalPlannedSec,
      audio_mode: audioMode,
      slides: plannedSlides,
      zero_watermark: ZERO_WATERMARK,
    };
  }

  let outProbe = null;
  let subBurnMode = null;
  let finalSlides = [];
  let totalDur = 0;

  await withSafeTempDir('reels-studio-slide-e2e', async (tmpDir) => {
    let resolvedVoPath = absVoiceover;
    if (!resolvedVoPath && useTts) {
      if (!kernel || typeof kernel.runCommand !== 'function') {
        throw new ReelsStudioError(
          ERROR_CODES.TOOL_MISSING,
          'TTS kernel service is required when --tts is enabled',
        );
      }
      const fullNarration = slides
        .map((s) => String(s.body || '').trim())
        .filter(Boolean)
        .join('. ');
      const ttsWav = path.join(tmpDir, 'slide-tts.wav');
      const ttsFlags = { text: fullNarration || 'Nội dung video', out: ttsWav };
      if (ttsVoice && typeof ttsVoice === 'string' && ttsVoice !== 'true') {
        ttsFlags.voice = ttsVoice;
      }
      await kernel.runCommand('tts', [], ttsFlags);
      resolvedVoPath = ttsWav;
      audioMode = 'tts';
    }

    let targetDur = explicitDurNum;
    if (resolvedVoPath) {
      const voInfo = await probeMedia(resolvedVoPath);
      if (!voInfo.audioStream) {
        throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Voiceover file has no audio stream: ${resolvedVoPath}`);
      }
      if (targetDur === null) {
        targetDur = Math.max(0.5, Number((voInfo.audioDuration || voInfo.duration || 1).toFixed(3)));
      }
    }

    finalSlides = scaleSlideDurations(slides, targetDur);
    totalDur = Math.max(0.5, Number(finalSlides.reduce((acc, s) => acc + s.duration_sec, 0).toFixed(3)));

    // Input 0 is always the audio source so appendSubtitleBurnFilter counts input indices deterministically
    const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error'];
    if (resolvedVoPath) {
      ffArgs.push('-i', resolvedVoPath);
    } else {
      ffArgs.push(
        '-f', 'lavfi',
        '-t', totalDur.toFixed(3),
        '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
      );
    }

    const vFilters = [];
    const cardX = makeEven(width * 0.06, 8);
    const cardY = makeEven(height * 0.06, 8);
    const cardW = makeEven(width - cardX * 2, 16);
    const cardH = makeEven(height - cardY * 2, 16);
    const barH = Math.max(8, makeEven(height * 0.008, 4));

    for (let i = 0; i < finalSlides.length; i++) {
      const pal = SLIDE_PALETTES[i % SLIDE_PALETTES.length];
      const dStr = Math.max(0.2, finalSlides[i].duration_sec).toFixed(3);
      vFilters.push(
        `color=c=${pal.bg}:s=${width}x${height}:r=${fpsVal}:d=${dStr}` +
          `,drawbox=x=${cardX}:y=${cardY}:w=${cardW}:h=${cardH}:color=${pal.card}@0.94:t=fill` +
          `,drawbox=x=${cardX}:y=${cardY}:w=${cardW}:h=${barH}:color=${pal.accent}:t=fill` +
          `,format=yuv420p[sl_${i}]`,
      );
    }

    let curV = 'sl_0';
    if (finalSlides.length > 1) {
      const concatInputs = finalSlides.map((_, i) => `[sl_${i}]`).join('');
      vFilters.push(`${concatInputs}concat=n=${finalSlides.length}:v=1:a=0,format=yuv420p[v_slides]`);
      curV = 'v_slides';
    }

    // Build timed Vietnamese chapter title banners + subtitle cues via buildAssContent
    const bodyCues = [];
    const titleEvents = [];
    let tCursor = 0;
    for (let i = 0; i < finalSlides.length; i++) {
      const sl = finalSlides[i];
      const tStart = Number(tCursor.toFixed(3));
      const tEnd = i === finalSlides.length - 1
        ? Number(totalDur.toFixed(3))
        : Number(Math.min(totalDur, tCursor + sl.duration_sec).toFixed(3));
      tCursor = tEnd;
      if (tEnd <= tStart) continue;

      const headerLabel = `[${i + 1}/${finalSlides.length}] ${sl.title}`.trim();
      titleEvents.push(
        `Dialogue: 1,${formatAssTimecode(tStart)},${formatAssTimecode(tEnd)},HookBanner,,0,0,0,,${escapeAssDialogueText(headerLabel)}`,
      );
      bodyCues.push(...splitNarrationIntoTimedCues(sl.body, tStart, tEnd, aspectKey === '9:16' ? 16 : 20));
    }

    const baseAss = buildAssContent(bodyCues, {
      width,
      height,
      style: 'clean',
      position: 'bottom_safe',
    });
    const fullAss = `${baseAss}${titleEvents.join('\n')}\n`;
    const assPath = path.join(tmpDir, 'slides.ass');
    fs.writeFileSync(assPath, fullAss, 'utf8');

    const burnRes = appendSubtitleBurnFilter({
      assPath,
      escapeFilterPath: escapeFfmpegFilterPath,
      ffArgs,
      vFilters,
      curV,
      outTag: 'v_out',
      width,
      height,
      duration: totalDur,
      tmpDir,
    });
    subBurnMode = burnRes.mode;

    vFilters.push(
      `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${totalDur.toFixed(3)},atrim=0:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS[a_out]`,
    );

    const tmpOut = path.join(tmpDir, 'slides-out.mp4');
    ffArgs.push(
      '-filter_complex', vFilters.join(';'),
      '-map', `[${burnRes.outTag}]`,
      '-map', '[a_out]',
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '22',
      '-pix_fmt', 'yuv420p',
      '-r', String(fpsVal),
      '-c:a', 'aac',
      '-ar', '48000',
      '-ac', '2',
      '-b:a', '160k',
      '-movflags', '+faststart',
      '-t', totalDur.toFixed(3),
      tmpOut,
    );

    await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000 });
    publishStagedFile(tmpOut, absOutVideo, { sources: allSources });
    outProbe = await probeMedia(absOutVideo);
  });

  return {
    rendered: true,
    dry_run: false,
    out_video: absOutVideo,
    aspect: aspectKey,
    width: outProbe?.width || width,
    height: outProbe?.height || height,
    fps: fpsVal,
    slide_count: finalSlides.length,
    duration_sec: Number((outProbe?.duration || totalDur).toFixed(3)),
    has_video: Boolean(outProbe?.videoStream),
    has_audio: Boolean(outProbe?.audioStream),
    audio_mode: audioMode,
    subtitle_burn_mode: subBurnMode,
    zero_watermark: ZERO_WATERMARK,
  };
}

export async function runDocVideoPipeline({
  inputPath = null,
  url = null,
  rawText = null,
  outJsonPath = null,
  outVideoPath = null,
  maxScenes = 8,
  lang = 'vi',
  aspect = '9:16',
  fps = 30,
  durationSec = null,
  voiceoverPath = null,
  useTts = false,
  ttsVoice = null,
  dryRun = false,
  pdfBackend = 'auto',
  urlOptions = {},
  kernel = null,
} = {}) {
  let effectiveRawText = rawText;
  let sourceLabelOverride = null;
  let sourceFormatOverride = null;
  let urlMetadata = null;

  if (!inputPath && url && String(url).trim()) {
    const fetched = await fetchUrlMetadataAndText(String(url).trim(), urlOptions);
    effectiveRawText = fetched.text || fetched.og_description || fetched.meta_description || fetched.title;
    sourceLabelOverride = fetched.url || String(url).trim();
    sourceFormatOverride = 'url';
    urlMetadata = {
      url: fetched.url,
      title: sanitizeDocText(fetched.title || '').sanitized_text,
      og_title: sanitizeDocText(fetched.og_title || '').sanitized_text,
      og_description: sanitizeDocText(fetched.og_description || '').sanitized_text,
      meta_description: sanitizeDocText(fetched.meta_description || '').sanitized_text,
      price: fetched.price ? sanitizeDocText(String(fetched.price)).sanitized_text : null,
    };
  }

  const result = buildDocVideoStoryboard({
    inputPath,
    rawText: effectiveRawText,
    maxScenes,
    lang,
    sourceLabelOverride,
    sourceFormatOverride,
    pdfBackend,
  });

  const { sources, ...publicPayload } = result;
  if (urlMetadata) {
    publicPayload.url_metadata = urlMetadata;
  }

  let outPath = null;
  if (outJsonPath) {
    outPath = guardNotOverwriteSource(String(outJsonPath), sources);
    if (!dryRun) {
      safeWriteText(outPath, `${JSON.stringify(publicPayload, null, 2)}\n`, { sources });
    }
  }

  let videoRender = null;
  if (outVideoPath) {
    const slides = publicPayload.scenes.map((sc) => ({
      index: sc.index,
      title: sc.chapter,
      body: sc.narration,
      duration_sec: sc.duration_sec,
    }));
    videoRender = await renderStoryboardSlidesMp4({
      slides,
      outVideoPath: String(outVideoPath),
      sources: outPath ? [...sources, outPath] : sources,
      aspect,
      fps,
      targetDurationSec: durationSec,
      voiceoverPath,
      useTts,
      ttsVoice,
      kernel,
      dryRun,
    });
  }

  return {
    ...publicPayload,
    ...(dryRun ? { dry_run: true } : {}),
    out: outPath,
    ...(videoRender
      ? {
          out_video: videoRender.out_video,
          video_render: videoRender,
        }
      : {}),
  };
}

export async function runProductVideoPipeline({
  name = '',
  url = null,
  price = undefined,
  benefits = '',
  cta = undefined,
  framework = 'pas',
  variants = 3,
  scoreCsv = null,
  outJsonPath = null,
  outVideoPath = null,
  aspect = '9:16',
  fps = 30,
  maxScenes = null,
  durationSec = null,
  voiceoverPath = null,
  useTts = false,
  ttsVoice = null,
  dryRun = false,
  urlOptions = {},
  kernel = null,
} = {}) {
  let resolvedName = String(name || '').trim();
  let resolvedPrice = price !== undefined && String(price).trim() !== '' ? String(price).trim() : undefined;
  let resolvedBenefits = benefits;
  let urlMetadata = null;

  const hasUserBenefits = Array.isArray(benefits)
    ? benefits.some((b) => String(b).trim() !== '')
    : Boolean(typeof benefits === 'string' && benefits.trim());

  if (url && String(url).trim()) {
    const fetched = await fetchUrlMetadataAndText(String(url).trim(), urlOptions);
    const cleanFetchedName = sanitizeDocText(
      fetched.product_name || fetched.og_title || fetched.title || '',
    ).sanitized_text.trim();
    const cleanFetchedPrice = fetched.price
      ? sanitizeDocText(String(fetched.price)).sanitized_text.trim()
      : '';
    const cleanFetchedBenefits = (fetched.benefits || [])
      .map((b) => sanitizeDocText(String(b)).sanitized_text.trim())
      .filter(Boolean);

    if (!resolvedName && cleanFetchedName) {
      resolvedName = cleanFetchedName;
    }
    if (resolvedPrice === undefined && cleanFetchedPrice) {
      resolvedPrice = cleanFetchedPrice;
    }
    if (!hasUserBenefits && cleanFetchedBenefits.length > 0) {
      resolvedBenefits = cleanFetchedBenefits;
    } else if (!hasUserBenefits) {
      const desc = sanitizeDocText(
        fetched.og_description || fetched.meta_description || '',
      ).sanitized_text.trim();
      if (desc) resolvedBenefits = [desc];
    }

    urlMetadata = {
      url: fetched.url,
      title: sanitizeDocText(fetched.title || '').sanitized_text,
      og_title: sanitizeDocText(fetched.og_title || '').sanitized_text,
      og_description: sanitizeDocText(fetched.og_description || '').sanitized_text,
      price: cleanFetchedPrice || null,
      extracted_benefits: cleanFetchedBenefits,
    };
  }

  const plan = generateProductVideoPlan({
    name: resolvedName,
    price: resolvedPrice,
    benefits: resolvedBenefits,
    cta,
    framework,
    variants,
    scoreCsv,
  });

  if (urlMetadata) {
    plan.url_metadata = urlMetadata;
  }

  const sources = plan.csv_analysis?.file ? [plan.csv_analysis.file] : [];
  let outPath = null;
  if (outJsonPath) {
    outPath = guardNotOverwriteSource(String(outJsonPath), sources);
    if (!dryRun) {
      safeWriteText(outPath, `${JSON.stringify(plan, null, 2)}\n`, { sources });
    }
  }

  let videoRender = null;
  if (outVideoPath) {
    const slides = buildProductVariantSlides(plan, { maxScenes });
    videoRender = await renderStoryboardSlidesMp4({
      slides,
      outVideoPath: String(outVideoPath),
      sources: outPath ? [...sources, outPath] : sources,
      aspect,
      fps,
      targetDurationSec: durationSec,
      voiceoverPath,
      useTts,
      ttsVoice,
      kernel,
      dryRun,
    });
  }

  return {
    ...plan,
    ...(dryRun ? { dry_run: true } : {}),
    out: outPath,
    ...(videoRender
      ? {
          out_video: videoRender.out_video,
          video_render: videoRender,
        }
      : {}),
  };
}

// ============================================================================
// 3. SCREEN-EDIT (SCREEN + OPTIONAL WEBCAM + REAL BOXBLUR MASKING)
// ============================================================================

export function parseMaskBoxes(rawSpec, frameW, frameH) {
  if (!rawSpec || !String(rawSpec).trim()) return [];
  const entries = String(rawSpec)
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const boxes = [];
  for (let i = 0; i < entries.length; i++) {
    const parts = entries[i].split(',').map((p) => p.trim());
    if (parts.length !== 4) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Invalid --mask-boxes entry #${i + 1} "${entries[i]}" (expected "x,y,w,h")`,
      );
    }
    const nums = parts.map((p) => Number(p));
    if (nums.some((n) => !Number.isInteger(n))) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `--mask-boxes entry #${i + 1} must contain 4 integers (got "${entries[i]}")`,
      );
    }
    const [rawX, rawY, rawW, rawH] = nums;
    if (rawX < 0 || rawY < 0 || rawW <= 0 || rawH <= 0) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `--mask-boxes entry #${i + 1} requires x >= 0, y >= 0, w > 0, h > 0`,
      );
    }
    if (rawX >= frameW || rawY >= frameH) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `--mask-boxes entry #${i + 1} starts outside ${frameW}x${frameH} frame`,
      );
    }

    const x = makeEven(clamp(rawX, 0, frameW - 8), 0);
    const y = makeEven(clamp(rawY, 0, frameH - 8), 0);
    const maxW = frameW - x;
    const maxH = frameH - y;
    const w = makeEven(clamp(rawW, 8, maxW), 8);
    const h = makeEven(clamp(rawH, 8, maxH), 8);

    boxes.push({ x, y, w, h, source: 'manual' });
  }
  return boxes;
}

export function buildAutoMaskBoxes(frameW, frameH) {
  // Protects top-right address/API bar and bottom-right chat/notification drawer
  const topRight = {
    x: makeEven(frameW * 0.62, 0),
    y: makeEven(frameH * 0.03, 0),
    w: makeEven(frameW * 0.35, 16),
    h: makeEven(frameH * 0.07, 16),
    source: 'auto_corner_top_right',
  };
  topRight.w = Math.min(topRight.w, makeEven(frameW - topRight.x, 16));
  topRight.h = Math.min(topRight.h, makeEven(frameH - topRight.y, 16));

  const bottomRight = {
    x: makeEven(frameW * 0.60, 0),
    y: makeEven(frameH * 0.80, 0),
    w: makeEven(frameW * 0.37, 16),
    h: makeEven(frameH * 0.14, 16),
    source: 'auto_corner_bottom_right',
  };
  bottomRight.w = Math.min(bottomRight.w, makeEven(frameW - bottomRight.x, 16));
  bottomRight.h = Math.min(bottomRight.h, makeEven(frameH - bottomRight.y, 16));

  return [topRight, bottomRight];
}

export async function runScreenEdit({
  screenPath,
  webcamPath = null,
  outPath,
  aspect = '9:16',
  maskBoxesSpec = '',
  autoMaskCorners = false,
  blur = 18,
  dryRun = false,
} = {}) {
  const absScreen = assertExistingFile(screenPath, 'Screen recording');
  if (!outPath || typeof outPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');
  }

  const aspectKey = String(aspect || '9:16').trim();
  const dims = ASPECT_DIMS[aspectKey];
  if (!dims) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unsupported --aspect "${aspectKey}" (valid: 9:16, 16:9)`,
    );
  }

  const blurRadius = Number.parseInt(String(blur ?? 18), 10);
  if (!Number.isInteger(blurRadius) || blurRadius < 2 || blurRadius > 60) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--blur must be an integer between 2 and 60');
  }

  const sources = [absScreen];
  let absWebcam = null;
  if (webcamPath) {
    absWebcam = assertExistingFile(webcamPath, 'Webcam recording');
    sources.push(absWebcam);
  }

  const absOut = guardNotOverwriteSource(outPath, sources);
  const manualBoxes = parseMaskBoxes(maskBoxesSpec, dims.width, dims.height);
  const autoBoxes = autoMaskCorners ? buildAutoMaskBoxes(dims.width, dims.height) : [];
  const maskBoxes = [...manualBoxes, ...autoBoxes];

  const screenInfo = await probeMedia(absScreen);
  if (!screenInfo.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Screen file has no video stream: ${screenPath}`);
  }
  const webcamInfo = absWebcam ? await probeMedia(absWebcam) : null;
  if (absWebcam && !webcamInfo?.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Webcam file has no video stream: ${webcamPath}`);
  }

  const duration = Math.max(0.5, Number((screenInfo.videoDuration || screenInfo.duration || 1).toFixed(3)));
  const { width, height } = dims;

  const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absScreen];
  if (absWebcam) {
    ffArgs.push('-i', absWebcam);
  }

  const vFilters = [];
  let curV = 'v_base';

  if (aspectKey === '9:16') {
    if (absWebcam) {
      // Main screen in upper/middle region (1080x1240), webcam card below (420x420)
      vFilters.push(`color=c=0x0b1020:s=${width}x${height}:r=30:d=${duration.toFixed(3)}[canvas]`);
      vFilters.push(
        `[0:v]scale=${width}:1240:force_original_aspect_ratio=decrease,pad=${width}:1240:(ow-iw)/2:(oh-ih)/2:color=0x0b1020,fps=30,format=yuv420p[scr]`,
      );
      vFilters.push(
        `[1:v]scale=420:420:force_original_aspect_ratio=increase,crop=420:420,fps=30,format=yuv420p[cam]`,
      );
      vFilters.push(`[canvas][scr]overlay=0:90:eof_action=repeat[v_s1]`);
      vFilters.push(`[v_s1][cam]overlay=(W-w)/2:1390:eof_action=repeat,format=yuv420p[v_base]`);
    } else {
      vFilters.push(
        `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x0b1020,fps=30,format=yuv420p[v_base]`,
      );
    }
  } else {
    // 16:9 layout with optional bottom-right PiP webcam
    vFilters.push(
      `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x0b1020,fps=30,format=yuv420p[v_scr]`,
    );
    if (absWebcam) {
      vFilters.push(`[1:v]scale=384:216:force_original_aspect_ratio=increase,crop=384:216,fps=30,format=yuv420p[cam]`);
      vFilters.push(`[v_scr][cam]overlay=W-w-36:H-h-36:eof_action=repeat,format=yuv420p[v_base]`);
    } else {
      curV = 'v_scr';
    }
  }

  // Apply real pixel-level boxblur masking per box (safe chroma radius for yuv420p)
  const appliedBoxes = [];
  for (let i = 0; i < maskBoxes.length; i++) {
    const b = maskBoxes[i];
    const lr = Math.max(1, Math.min(blurRadius, Math.floor(Math.min(b.w, b.h) / 2) - 1));
    const cr = Math.max(0, Math.min(blurRadius, Math.floor(Math.min(b.w, b.h) / 4) - 1));
    const nextTag = `v_mask_${i}`;
    vFilters.push(`[${curV}]split=2[base_${i}][crop_src_${i}]`);
    vFilters.push(`[crop_src_${i}]crop=${b.w}:${b.h}:${b.x}:${b.y},boxblur=${lr}:1:${cr}:1[blur_${i}]`);
    vFilters.push(`[base_${i}][blur_${i}]overlay=${b.x}:${b.y}[${nextTag}]`);
    curV = nextTag;
    appliedBoxes.push({ ...b, luma_radius: lr, chroma_radius: cr });
  }

  vFilters.push(`[${curV}]format=yuv420p[v_out]`);

  // Audio handling: mix screen + webcam if both present, else preserve existing or pad silent stereo
  const hasScreenAudio = Boolean(screenInfo.audioStream);
  const hasWebcamAudio = Boolean(webcamInfo?.audioStream);
  let audioMap = null;

  if (hasScreenAudio && hasWebcamAudio) {
    vFilters.push(
      `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.35,apad=whole_dur=${duration.toFixed(3)},atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS[a_scr]`,
    );
    vFilters.push(
      `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=1.0,apad=whole_dur=${duration.toFixed(3)},atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS[a_cam]`,
    );
    vFilters.push(`[a_scr][a_cam]amix=inputs=2:duration=first:normalize=0,highpass=f=45,alimiter=limit=0.84:attack=7:release=80:level=disabled[a_out]`);
    audioMap = '[a_out]';
  } else if (hasWebcamAudio) {
    vFilters.push(
      `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${duration.toFixed(3)},atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS[a_out]`,
    );
    audioMap = '[a_out]';
  } else if (hasScreenAudio) {
    vFilters.push(
      `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${duration.toFixed(3)},atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS[a_out]`,
    );
    audioMap = '[a_out]';
  }

  const filterGraph = vFilters.join(';');

  if (dryRun) {
    return {
      ok: true,
      command: 'screen-edit',
      dry_run: true,
      out: absOut,
      aspect: aspectKey,
      width,
      height,
      duration,
      webcam_attached: Boolean(absWebcam),
      mask_boxes_applied: appliedBoxes,
      blur: blurRadius,
      filter_complex: filterGraph,
      zero_watermark: ZERO_WATERMARK,
    };
  }

  let outProbe = null;
  await withSafeTempDir('reels-studio-screen-edit', async (tmpDir) => {
    const tmpOut = path.join(tmpDir, 'screen-edit.mp4');
    const cmdArgs = [...ffArgs, '-filter_complex', filterGraph, '-map', '[v_out]'];
    if (audioMap) {
      cmdArgs.push('-map', audioMap, '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k');
    } else {
      cmdArgs.push('-an');
    }
    cmdArgs.push(
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-t', duration.toFixed(3),
      tmpOut,
    );
    await runCmd('ffmpeg', cmdArgs, { timeoutMs: 240_000 });
    publishStagedFile(tmpOut, absOut, { sources });
    outProbe = await probeMedia(absOut);
  });

  return {
    ok: true,
    command: 'screen-edit',
    out: absOut,
    aspect: aspectKey,
    width: outProbe?.width || width,
    height: outProbe?.height || height,
    duration: Number((outProbe?.duration || duration).toFixed(3)),
    webcam_attached: Boolean(absWebcam),
    mask_boxes_applied: appliedBoxes,
    blur: blurRadius,
    zero_watermark: ZERO_WATERMARK,
  };
}

// ============================================================================
// 4. PODCAST-VIZ (REAL AUDIO VISUALIZER: SHOWWAVES / SHOWFREQS)
// ============================================================================

export async function runPodcastViz({
  audioPath,
  outPath,
  aspect = '9:16',
  style = 'waves',
  color = '#22d3ee',
  bg = '#0b1020',
  fps = 30,
  dryRun = false,
} = {}) {
  const absAudio = assertExistingFile(audioPath, 'Audio file');
  if (!outPath || typeof outPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');
  }

  const aspectKey = String(aspect || '9:16').trim();
  const dims = ASPECT_DIMS[aspectKey];
  if (!dims) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --aspect "${aspectKey}" (valid: 9:16, 16:9)`);
  }

  const vizStyle = String(style || 'waves').toLowerCase().trim();
  const VALID_VIZ_STYLES = new Set(['waves', 'bars', 'radial', 'particles']);
  if (!VALID_VIZ_STYLES.has(vizStyle)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --style "${vizStyle}" (valid: waves, bars, radial, particles)`);
  }

  const cleanColor = String(color || '#22d3ee').trim();
  const cleanBg = String(bg || '#0b1020').trim();
  if (!HEX_COLOR_RE.test(cleanColor)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --color "${cleanColor}" (expected #RRGGBB)`);
  }
  if (!HEX_COLOR_RE.test(cleanBg)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --bg "${cleanBg}" (expected #RRGGBB)`);
  }

  const fpsVal = Number.parseInt(String(fps ?? 30), 10);
  if (!Number.isInteger(fpsVal) || fpsVal < 10 || fpsVal > 60) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--fps must be an integer between 10 and 60');
  }

  const absOut = guardNotOverwriteSource(outPath, [absAudio]);
  const info = await probeMedia(absAudio);
  if (!info.audioStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no audio stream: ${audioPath}`);
  }

  const duration = Math.max(0.5, Number((info.audioDuration || info.duration || 1).toFixed(3)));
  const { width, height } = dims;
  const vizW = aspectKey === '9:16' ? 960 : 1600;
  const vizH = aspectKey === '9:16' ? 540 : 480;
  const ffColor = `0x${cleanColor.slice(1)}`;
  const ffBg = `0x${cleanBg.slice(1)}`;

  const hexR = Number.parseInt(cleanColor.slice(1, 3), 16);
  const hexG = Number.parseInt(cleanColor.slice(3, 5), 16);
  const hexB = Number.parseInt(cleanColor.slice(5, 7), 16);
  let vizFilter;
  if (vizStyle === 'waves') {
    vizFilter = `[0:a]showwaves=s=${vizW}x${vizH}:mode=cline:rate=${fpsVal}:colors=${ffColor}:scale=sqrt,format=rgba[viz]`;
  } else if (vizStyle === 'bars') {
    vizFilter = `[0:a]showfreqs=s=${vizW}x${vizH}:mode=bar:ascale=log:fscale=log:rate=${fpsVal}:colors=${ffColor},format=rgba,colorkey=0x000000:0.06:0.08[viz]`;
  } else if (vizStyle === 'radial') {
    const sq = Math.min(vizW, vizH);
    vizFilter = `[0:a]avectorscope=s=${sq}x${sq}:mode=polar:draw=line:scale=sqrt:r=${fpsVal}:rc=${hexR}:gc=${hexG}:bc=${hexB}:rf=20:gf=20:bf=20,format=rgba,colorkey=0x000000:0.06:0.10[viz]`;
  } else {
    const sq = Math.min(vizW, vizH);
    vizFilter = `[0:a]avectorscope=s=${sq}x${sq}:mode=lissajous_xy:draw=dot:zoom=1.45:scale=sqrt:r=${fpsVal}:rc=${hexR}:gc=${hexG}:bc=${hexB}:rf=14:gf=14:bf=14,format=rgba,colorkey=0x000000:0.06:0.10[viz]`;
  }

  const filterGraph = [
    `color=c=${ffBg}:s=${width}x${height}:r=${fpsVal}:d=${duration.toFixed(3)}[bg]`,
    vizFilter,
    `[bg][viz]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p[v_out]`,
  ].join(';');

  if (dryRun) {
    return {
      ok: true,
      command: 'podcast-viz',
      dry_run: true,
      audio: absAudio,
      out: absOut,
      aspect: aspectKey,
      width,
      height,
      style: vizStyle,
      color: cleanColor,
      bg: cleanBg,
      fps: fpsVal,
      duration,
      filter_complex: filterGraph,
      zero_watermark: ZERO_WATERMARK,
    };
  }

  let outProbe = null;
  await withSafeTempDir('reels-studio-podcast-viz', async (tmpDir) => {
    const tmpOut = path.join(tmpDir, 'podcast-viz.mp4');
    await runCmd(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', absAudio,
        '-filter_complex', filterGraph,
        '-map', '[v_out]',
        '-map', '0:a:0',
        '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
        '-movflags', '+faststart',
        '-shortest',
        tmpOut,
      ],
      { timeoutMs: 240_000 },
    );
    publishStagedFile(tmpOut, absOut, { sources: [absAudio] });
    outProbe = await probeMedia(absOut);
  });

  return {
    ok: true,
    command: 'podcast-viz',
    audio: absAudio,
    out: absOut,
    aspect: aspectKey,
    width: outProbe?.width || width,
    height: outProbe?.height || height,
    style: vizStyle,
    color: cleanColor,
    bg: cleanBg,
    fps: fpsVal,
    duration: Number((outProbe?.duration || duration).toFixed(3)),
    zero_watermark: ZERO_WATERMARK,
  };
}

// ============================================================================
// 5. DUB (AUTO TEMPO SYNC PLAN + DUCKING AMIX + OPTIONAL SUB BURN)
// ============================================================================

export function planDubSync(videoDurSec, dubDurSec) {
  const vDur = Math.max(0.1, Number(videoDurSec) || 0.1);
  const dDur = Math.max(0.1, Number(dubDurSec) || 0.1);
  const rawRatio = Number((dDur / vDur).toFixed(4));
  const minTempo = 0.75;
  const maxTempo = 1.35;

  let tempoRatio = 1.0;
  let atempoApplied = false;
  let fitStatus = 'exact_fit';

  if (Math.abs(dDur - vDur) <= 0.15 || (rawRatio >= 0.97 && rawRatio <= 1.03)) {
    tempoRatio = 1.0;
    atempoApplied = false;
    fitStatus = 'exact_fit';
  } else if (rawRatio >= minTempo && rawRatio <= maxTempo) {
    tempoRatio = rawRatio;
    atempoApplied = true;
    fitStatus = 'synced_within_safe_tempo';
  } else if (rawRatio > maxTempo) {
    tempoRatio = maxTempo;
    atempoApplied = true;
    fitStatus = 'clamped_fast_dub_longer';
  } else {
    tempoRatio = minTempo;
    atempoApplied = true;
    fitStatus = 'clamped_slow_dub_shorter';
  }

  return {
    video_duration_sec: Number(vDur.toFixed(3)),
    dub_duration_sec: Number(dDur.toFixed(3)),
    raw_ratio: rawRatio,
    tempo_ratio: Number(tempoRatio.toFixed(4)),
    safe_tempo_range: [minTempo, maxTempo],
    atempo_applied: atempoApplied,
    fit_status: fitStatus,
    expected_dub_duration_sec: Number((dDur / tempoRatio).toFixed(3)),
  };
}

export async function runDubVideo({
  videoPath,
  dubAudioPath,
  outPath,
  subsPath = null,
  duckOrig = 0.15,
  targetLang = 'en',
  dryRun = false,
} = {}) {
  const absVideo = assertExistingFile(videoPath, 'Source video');
  const absDub = assertExistingFile(dubAudioPath, 'Dub audio');
  if (!outPath || typeof outPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');
  }

  const duckVal = Number.parseFloat(String(duckOrig ?? 0.15));
  if (!Number.isFinite(duckVal) || duckVal < 0 || duckVal > 1) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--duck-orig must be a finite number in [0, 1]');
  }

  const langVal = String(targetLang || 'en').toLowerCase().trim();
  if (!LANG_RE.test(langVal)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --target-lang "${langVal}" (e.g. en, vi)`);
  }

  const sources = [absVideo, absDub];
  let absSubs = null;
  if (subsPath) {
    absSubs = assertExistingFile(subsPath, 'Subtitle file');
    sources.push(absSubs);
  }

  const absOut = guardNotOverwriteSource(outPath, sources);

  const videoInfo = await probeMedia(absVideo);
  if (!videoInfo.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Video file has no video stream: ${videoPath}`);
  }
  const dubInfo = await probeMedia(absDub);
  if (!dubInfo.audioStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Dub audio file has no audio stream: ${dubAudioPath}`);
  }

  const videoDur = Math.max(0.2, videoInfo.videoDuration || videoInfo.duration || 1);
  const dubDur = Math.max(0.2, dubInfo.audioDuration || dubInfo.duration || 1);
  const syncPlan = planDubSync(videoDur, dubDur);

  if (dryRun) {
    return {
      ok: true,
      command: 'dub',
      dry_run: true,
      video: absVideo,
      dub_audio: absDub,
      out: absOut,
      subs: absSubs,
      duck_orig: Number(duckVal.toFixed(3)),
      target_lang: langVal,
      sync_plan: syncPlan,
      zero_watermark: ZERO_WATERMARK,
    };
  }

  let subBurnMode = null;
  await withSafeTempDir('reels-studio-dub', async (tmpDir) => {
    const tmpOut = path.join(tmpDir, 'dubbed.mp4');
    const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absVideo, '-i', absDub];
    const filters = [];

    const tempoExpr = syncPlan.atempo_applied && syncPlan.tempo_ratio !== 1
      ? `,atempo=${syncPlan.tempo_ratio}`
      : '';
    filters.push(
      `[1:a]aformat=sample_rates=48000:channel_layouts=stereo${tempoExpr},apad=whole_dur=${videoDur.toFixed(3)},atrim=0:${videoDur.toFixed(3)},asetpts=PTS-STARTPTS[dub_a]`,
    );

    if (videoInfo.audioStream && duckVal > 0) {
      filters.push(
        `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${duckVal.toFixed(3)},apad=whole_dur=${videoDur.toFixed(3)},atrim=0:${videoDur.toFixed(3)},asetpts=PTS-STARTPTS[orig_a]`,
      );
      filters.push(`[orig_a][dub_a]amix=inputs=2:duration=first:normalize=0,highpass=f=45,alimiter=limit=0.84:attack=7:release=80:level=disabled[a_out]`);
    } else {
      filters.push(`[dub_a]highpass=f=45,alimiter=limit=0.84:attack=7:release=80:level=disabled[a_out]`);
    }

    let videoMap = '0:v:0';
    if (absSubs) {
      const cues = parseSrtOrVtt(fs.readFileSync(absSubs, 'utf8'));
      const assPath = path.join(tmpDir, 'dub-subs.ass');
      fs.writeFileSync(
        assPath,
        buildAssContent(cues, {
          width: videoInfo.width || 1080,
          height: videoInfo.height || 1920,
          style: 'clean',
          position: 'bottom_safe',
        }),
        'utf8',
      );
      const burnRes = appendSubtitleBurnFilter({
        assPath,
        escapeFilterPath: escapeFfmpegFilterPath,
        ffArgs,
        vFilters: filters,
        curV: '0:v',
        outTag: 'v_sub',
        width: videoInfo.width || 1080,
        height: videoInfo.height || 1920,
        duration: videoDur,
        tmpDir,
      });
      subBurnMode = burnRes.mode;
      videoMap = '[v_sub]';
    }

    ffArgs.push('-filter_complex', filters.join(';'), '-map', videoMap, '-map', '[a_out]');
    if (absSubs) {
      ffArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
    } else {
      ffArgs.push('-c:v', 'copy');
    }
    ffArgs.push(
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      '-movflags', '+faststart',
      '-t', videoDur.toFixed(3),
      tmpOut,
    );

    await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000 });
    publishStagedFile(tmpOut, absOut, { sources });
  });

  return {
    ok: true,
    command: 'dub',
    out: absOut,
    video: absVideo,
    dub_audio: absDub,
    subs: absSubs,
    subtitle_burn_mode: subBurnMode,
    duck_orig: Number(duckVal.toFixed(3)),
    target_lang: langVal,
    video_stream_copied: !absSubs,
    sync_plan: syncPlan,
    zero_watermark: ZERO_WATERMARK,
  };
}

// ============================================================================
// 6. CHANNEL PLANNER (7-30 DAYS + MULTI-PLATFORM PUBLISH PACK)
// ============================================================================

const CHANNEL_SLOTS = Object.freeze([
  {
    pillar: 'Giải quyết nỗi đau',
    format: 'talking-head-punch',
    best_time_vn: '11:30 GMT+7',
    hookTpl: (niche) => `Sai lầm tốn tiền nhất khi làm ${niche} mà 80% người mới vẫn mắc!`,
    cta: 'Lưu lại ngay và bình luận khó khăn lớn nhất của bạn bên dưới.',
  },
  {
    pillar: 'Hướng dẫn thực chiến',
    format: 'screen-edit-demo',
    best_time_vn: '19:30 GMT+7',
    hookTpl: (niche) => `3 bước làm ${niche} gọn trong 5 phút không cần kỹ thuật phức tạp.`,
    cta: 'Bình luận "QUY TRÌNH" để nhận trọn bộ checklist chi tiết.',
  },
  {
    pillar: 'Chứng cứ & Case Study',
    format: 'split-comparison',
    best_time_vn: '20:15 GMT+7',
    hookTpl: (niche) => `Trước và sau khi tối ưu ${niche}: nhìn kỹ sự khác biệt sau 7 ngày!`,
    cta: 'Theo dõi kênh để xem tiếp phần bóc tách số liệu thực tế.',
  },
  {
    pillar: 'Góc nhìn phản biện',
    format: 'podcast-viz-quote',
    best_time_vn: '12:00 GMT+7',
    hookTpl: (niche) => `Đừng chạy theo trào lưu ${niche} nếu bạn chưa kiểm tra 1 yếu tố này.`,
    cta: 'Bạn đồng ý hay phản đối? Để lại góc nhìn ngay dưới bình luận.',
  },
  {
    pillar: 'Hậu trường quy trình',
    format: 'doc-video-explainer',
    best_time_vn: '19:00 GMT+7',
    hookTpl: (niche) => `Bên trong quy trình vận hành ${niche} giúp tiết kiệm một nửa thời gian mỗi ngày.`,
    cta: 'Gửi video này cho đồng đội đang cần chuẩn hóa quy trình.',
  },
  {
    pillar: 'Hỏi đáp nhanh FAQ',
    format: 'ugc-review',
    best_time_vn: '20:30 GMT+7',
    hookTpl: (niche) => `Câu hỏi được nhắn nhiều nhất tuần này về ${niche} — trả lời thẳng trong 30 giây!`,
    cta: 'Đặt thêm câu hỏi ở bình luận, tập sau lên sóng trả lời trực tiếp.',
  },
  {
    pillar: 'Chuyển đổi & Offer',
    format: 'product-video-pas',
    best_time_vn: '19:45 GMT+7',
    hookTpl: (niche, brand) => `Muốn tăng tốc ${niche} cùng ${brand}? Đây là lối đi ngắn nhất tuần này.`,
    cta: 'Bấm link hồ sơ hoặc nhắn tin trực tiếp để nhận tư vấn 1-1.',
  },
]);

const PLATFORM_META = Object.freeze({
  tiktok: { aspect: '9:16', duration_target_sec: 35, max_tags: 5 },
  reels: { aspect: '9:16', duration_target_sec: 45, max_tags: 6 },
  shorts: { aspect: '9:16', duration_target_sec: 40, max_tags: 4 },
  youtube: { aspect: '16:9', duration_target_sec: 180, max_tags: 6 },
  facebook: { aspect: '9:16', duration_target_sec: 45, max_tags: 5 },
});

export function buildChannelPlan({
  niche,
  days = 7,
  platforms = 'tiktok,reels,shorts',
  brand = '',
} = {}) {
  const cleanNiche = String(niche || '').trim();
  if (!cleanNiche) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--niche "<chủ đề>" is required');
  }

  const dayCount = Number.parseInt(String(days ?? 7), 10);
  if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 30) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--days must be an integer between 1 and 30');
  }

  const rawPlats = Array.isArray(platforms)
    ? platforms
    : String(platforms || 'tiktok,reels,shorts').split(',');
  const platList = [...new Set(rawPlats.map((p) => String(p).trim().toLowerCase()).filter(Boolean))];
  if (platList.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--platforms must contain at least one platform');
  }
  for (const p of platList) {
    if (!PLATFORM_TOKEN_RE.test(p)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid platform name: "${p}"`);
    }
  }

  const cleanBrand = String(brand || cleanNiche).trim();
  const nicheTag = slugTag(cleanNiche);
  const brandTag = slugTag(cleanBrand);

  const schedule = [];
  for (let d = 1; d <= dayCount; d++) {
    const slot = CHANNEL_SLOTS[(d - 1) % CHANNEL_SLOTS.length];
    const hook = slot.hookTpl(cleanNiche, cleanBrand);
    const hashtags = [
      `#${nicheTag}`,
      `#${brandTag}`,
      `#ngay${d}`,
      '#thucchien',
      '#videongan',
    ].filter((v, idx, arr) => arr.indexOf(v) === idx);

    const dayPublishPack = {};
    for (const p of platList) {
      const meta = PLATFORM_META[p] || { aspect: '9:16', duration_target_sec: 40, max_tags: 5 };
      const tags = hashtags.slice(0, meta.max_tags);
      dayPublishPack[p] = {
        platform: p,
        aspect: meta.aspect,
        duration_target_sec: meta.duration_target_sec,
        title: `[Ngày ${d}] ${hook}`.slice(0, 95),
        caption: `${hook}\n\n${slot.cta}\n\n${tags.join(' ')}`,
        tags,
      };
    }

    schedule.push({
      day: d,
      pillar: slot.pillar,
      hook,
      format: slot.format,
      best_time_vn: slot.best_time_vn,
      cta: slot.cta,
      hashtags,
      publish_pack: dayPublishPack,
    });
  }

  const publishPack = platList.reduce((acc, p) => {
    acc[p] = schedule.map((item) => ({
      day: item.day,
      best_time_vn: item.best_time_vn,
      ...item.publish_pack[p],
    }));
    return acc;
  }, {});

  return {
    ok: true,
    command: 'channel',
    version: VERSION,
    niche: cleanNiche,
    brand: cleanBrand,
    days: dayCount,
    platforms: platList,
    schedule,
    publish_pack: publishPack,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

// ============================================================================
// 7. 6-CRITERIA VIDEO / SCRIPT SCORER + 3 A/B TITLES
// ============================================================================

const SCORE_HOOK_PATTERNS = [
  /\?/,
  /!/,
  /\b\d+(?:[%xXkKmM]|\s*(?:bước|cách|lý do|bí mật|sai lầm|phút|giây|ngày|steps|ways|tips|mistakes|seconds))\b/i,
  /\b(bí mật|sai lầm|tại sao|đừng|sự thật|cách làm|không ai nói|chú ý|cảnh báo|kiểm chứng|thử ngay)\b/i,
  /\b(secret|mistake|why|never|stop|truth|how to|warning|tested|nobody tells)\b/i,
];

const SCORE_CTA_PATTERNS = [
  /\b(bình luận|comment|lưu lại|save|theo dõi|follow|nhắn tin|inbox|bấm link|đăng ký|mua ngay|tải ngay|thử ngay|chia sẻ|share|subscribe|click|dm)\b/i,
];

const FILLER_WORDS_RE = /\b(à|ừm|ờ|kiểu như|thì là|cơ bản là|nói chung là|um|uh|like you know)\b/gi;

function buildAbTitles(topicSeed) {
  const clean = String(topicSeed || 'Video ngắn')
    .replace(/[#*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const shortCore = clean.split(/[.!?\u3002\n]/)[0].trim().slice(0, 48) || 'Quy trình thực chiến';
  return [
    {
      variant: 'A',
      angle: 'Con số & Kết quả nhanh',
      title: `3 bước tối ưu "${shortCore}" gọn trong 30 giây`,
    },
    {
      variant: 'B',
      angle: 'Cảnh báo sai lầm',
      title: `Đừng làm "${shortCore}" trước khi tránh lỗi này!`,
    },
    {
      variant: 'C',
      angle: 'Kiểm chứng thực tế',
      title: `Kiểm chứng thật: "${shortCore}" có hiệu quả như lời đồn?`,
    },
  ];
}

export async function scoreVideoOrScript({
  target = '',
  scriptArg = '',
  subsPath = null,
  targetSec = 30,
} = {}) {
  const targetDuration = Number.parseFloat(String(targetSec ?? 30));
  if (!Number.isFinite(targetDuration) || targetDuration < 5 || targetDuration > 600) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--target-sec must be a number between 5 and 600');
  }

  let inputKind = 'script';
  let mediaMetrics = null;
  let scriptText = '';
  let cues = [];
  let topicSeed = '';

  const rawTarget = String(target || '').trim();
  if (rawTarget) {
    const absCandidate = path.resolve(rawTarget);
    const existsAsFile = fs.existsSync(absCandidate) && fs.statSync(absCandidate).isFile();
    const looksLikeFilePath =
      MEDIA_EXT_RE.test(rawTarget) ||
      TEXT_EXT_RE.test(rawTarget) ||
      rawTarget.startsWith('./') ||
      rawTarget.startsWith('../') ||
      rawTarget.startsWith('/');

    if (existsAsFile) {
      if (MEDIA_EXT_RE.test(absCandidate)) {
        inputKind = 'media';
        mediaMetrics = await probeMedia(absCandidate);
        topicSeed = path.basename(absCandidate, path.extname(absCandidate)).replace(/[-_]+/g, ' ');
      } else if (/\.srt$|\.vtt$/i.test(absCandidate)) {
        inputKind = 'subtitles';
        cues = parseSrtOrVtt(fs.readFileSync(absCandidate, 'utf8'));
        scriptText = cues.map((c) => c.text).join(' ');
        topicSeed = cues[0]?.text || path.basename(absCandidate);
      } else {
        inputKind = 'script_file';
        scriptText = fs.readFileSync(absCandidate, 'utf8');
        topicSeed = scriptText.trim().split(/\r?\n/)[0] || path.basename(absCandidate);
      }
    } else if (looksLikeFilePath) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file not found: ${rawTarget}`);
    } else {
      inputKind = 'inline_script';
      scriptText = rawTarget;
      topicSeed = rawTarget;
    }
  }

  if (scriptArg && String(scriptArg).trim()) {
    const rawS = String(scriptArg).trim();
    if (rawS.startsWith('@')) {
      const absS = assertExistingFile(rawS.slice(1), 'Script file');
      scriptText = fs.readFileSync(absS, 'utf8');
    } else {
      scriptText = rawS;
    }
    if (!topicSeed) topicSeed = scriptText;
  }

  if (subsPath) {
    const absSub = assertExistingFile(subsPath, 'Subtitle file');
    cues = parseSrtOrVtt(fs.readFileSync(absSub, 'utf8'));
    if (!scriptText && cues.length > 0) {
      scriptText = cues.map((c) => c.text).join(' ');
    }
    if (!topicSeed && cues.length > 0) {
      topicSeed = cues[0].text;
    }
  }

  if (!mediaMetrics && !scriptText.trim() && cues.length === 0) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Provide a video/script file, inline script text, --script, or --subs to score',
    );
  }

  // Measure loudness safely when media has an audio stream
  let loudnessInfo = null;
  if (mediaMetrics?.audioStream) {
    try {
      loudnessInfo = await measureLoudness(mediaMetrics.file);
    } catch {
      loudnessInfo = null;
    }
  }

  const combinedText = (scriptText || cues.map((c) => c.text).join(' ')).trim();
  const totalWords = countWords(combinedText);
  const openingText = cues.length > 0
    ? cues.filter((c) => c.start <= 3.5).map((c) => c.text).join(' ').trim() || cues[0].text
    : combinedText.split(/(?<=[.!?\u3002\n])\s+/)[0] || '';

  // Criterion 1: hook_strength (weight 0.22)
  let hookScore = 55;
  let hookEvidence = 'Chưa có kịch bản/phụ đề để phân tích câu mở đầu 3 giây.';
  if (openingText) {
    const openWords = countWords(openingText);
    let pts = 42;
    let hits = 0;
    for (const re of SCORE_HOOK_PATTERNS) {
      if (re.test(openingText)) hits++;
    }
    pts += Math.min(36, hits * 14);
    if (openWords >= 4 && openWords <= 16) pts += 18;
    else if (openWords >= 2 && openWords <= 24) pts += 8;
    hookScore = clamp(Math.round(pts), 0, 100);
    hookEvidence = `Câu mở đầu ${openWords} từ, khớp ${hits} tín hiệu hook.`;
  }

  // Criterion 2: pacing_rhythm (weight 0.18)
  const measuredDur = mediaMetrics?.duration
    ? Number(mediaMetrics.duration)
    : (cues.length > 0 ? cues[cues.length - 1].end : Number((totalWords / 2.6).toFixed(2)));
  const durRatio = targetDuration > 0 ? measuredDur / targetDuration : 1;
  let pacingScore = 50;
  if (durRatio >= 0.75 && durRatio <= 1.25) pacingScore += 32;
  else if (durRatio >= 0.5 && durRatio <= 1.6) pacingScore += 18;
  else pacingScore += 5;

  let wps = null;
  if (totalWords > 0 && measuredDur > 0.5) {
    wps = Number((totalWords / measuredDur).toFixed(2));
    if (wps >= 2.0 && wps <= 3.8) pacingScore += 18;
    else if (wps >= 1.3 && wps <= 4.6) pacingScore += 10;
  } else if (mediaMetrics) {
    pacingScore += 10;
  }
  pacingScore = clamp(Math.round(pacingScore), 0, 100);
  const pacingEvidence = `Thời lượng ${measuredDur.toFixed(1)}s so với mục tiêu ${targetDuration}s${wps !== null ? `, nhịp đọc ${wps} từ/giây` : ''}.`;

  // Criterion 3: visual_quality (weight 0.18)
  let visualScore = 60;
  let visualEvidence = 'Chấm ở chế độ kịch bản (chưa có tệp video để đo độ phân giải/FPS).';
  if (mediaMetrics?.videoStream) {
    let vPts = 40;
    const w = mediaMetrics.width || 0;
    const h = mediaMetrics.height || 0;
    const fps = mediaMetrics.fps || 0;
    const shortSide = Math.min(w, h);
    if (shortSide >= 1080) vPts += 30;
    else if (shortSide >= 720) vPts += 20;
    else if (shortSide >= 480) vPts += 10;

    if (fps >= 29.5) vPts += 18;
    else if (fps >= 23.5) vPts += 12;
    else if (fps > 0) vPts += 5;

    const ar = h > 0 ? w / h : 0;
    if (Math.abs(ar - 9 / 16) < 0.05 || Math.abs(ar - 16 / 9) < 0.05) vPts += 12;
    else if (ar > 0) vPts += 6;

    visualScore = clamp(Math.round(vPts), 0, 100);
    visualEvidence = `Video thật ${w}x${h} @ ${fps || 'N/A'} fps.`;
  } else if (mediaMetrics && !mediaMetrics.videoStream) {
    visualScore = 30;
    visualEvidence = 'Tệp đầu vào chỉ có âm thanh, chưa có luồng hình ảnh.';
  }

  // Criterion 4: audio_clarity (weight 0.16)
  let audioScore = 62;
  let audioEvidence = 'Chưa có luồng âm thanh để đo bitrate/LUFS.';
  if (mediaMetrics) {
    if (!mediaMetrics.audioStream) {
      audioScore = 20;
      audioEvidence = 'Tệp media không có luồng âm thanh.';
    } else {
      let aPts = 48;
      const sr = Number(mediaMetrics.audioStream.sample_rate) || 0;
      const br = Number(mediaMetrics.audioStream.bit_rate) || 0;
      if (sr >= 44100) aPts += 18;
      else if (sr >= 22050) aPts += 10;
      if (br >= 128000 || mediaMetrics.audioStream.codec_name?.startsWith('pcm')) aPts += 14;
      else if (br >= 64000) aPts += 8;

      if (loudnessInfo && !loudnessInfo.silent && Number.isFinite(loudnessInfo.input_i)) {
        const diff = Math.abs(loudnessInfo.input_i - (-14));
        if (diff <= 2.5) aPts += 20;
        else if (diff <= 5.5) aPts += 12;
        else aPts += 4;
        audioEvidence = `Audio ${sr}Hz, ${loudnessInfo.input_i} LUFS (mục tiêu -14 LUFS).`;
      } else if (loudnessInfo?.silent) {
        aPts = 25;
        audioEvidence = `Audio ${sr}Hz nhưng phát hiện im lặng hoàn toàn (-inf LUFS).`;
      } else {
        aPts += 10;
        audioEvidence = `Audio ${sr}Hz, codec ${mediaMetrics.audioStream.codec_name || 'unknown'}.`;
      }
      audioScore = clamp(Math.round(aPts), 0, 100);
    }
  } else if (combinedText) {
    const fillers = (combinedText.match(FILLER_WORDS_RE) || []).length;
    audioScore = clamp(85 - fillers * 8, 35, 92);
    audioEvidence = `Đánh giá độ gọn lời thoại kịch bản: ${fillers} từ đệm thừa.`;
  }

  // Criterion 5: caption_readability (weight 0.14)
  let captionScore = 40;
  let captionEvidence = 'Chưa có phụ đề SRT/VTT hoặc kịch bản để kiểm tra độ dễ đọc.';
  if (cues.length > 0) {
    const avgChars = cues.reduce((a, c) => a + c.text.length, 0) / cues.length;
    const maxChars = Math.max(...cues.map((c) => c.text.length));
    const avgCps =
      cues.reduce((a, c) => a + c.text.length / Math.max(0.2, c.end - c.start), 0) / cues.length;
    let cPts = 55;
    if (avgChars <= 42) cPts += 20;
    else if (avgChars <= 60) cPts += 10;
    if (maxChars <= 68) cPts += 10;
    if (avgCps >= 8 && avgCps <= 22) cPts += 15;
    else if (avgCps <= 28) cPts += 8;
    captionScore = clamp(Math.round(cPts), 0, 100);
    captionEvidence = `${cues.length} dòng phụ đề, TB ${avgChars.toFixed(1)} ký tự/dòng, ${avgCps.toFixed(1)} ký tự/giây.`;
  } else if (combinedText) {
    const sentences = combinedText.split(/(?<=[.!?\u3002\n])\s+/).filter(Boolean);
    const avgLen = sentences.reduce((a, s) => a + s.length, 0) / Math.max(1, sentences.length);
    captionScore = avgLen <= 75 ? 82 : avgLen <= 110 ? 68 : 52;
    captionEvidence = `${sentences.length} câu, độ dài trung bình ${avgLen.toFixed(0)} ký tự/câu (chưa tách file SRT).`;
  }

  // Criterion 6: cta_conversion (weight 0.12)
  let ctaScore = 45;
  let ctaEvidence = 'Chưa phát hiện lời kêu gọi hành động (CTA) rõ ràng ở đoạn kết.';
  if (combinedText) {
    const tailText = combinedText.slice(Math.max(0, Math.floor(combinedText.length * 0.6)));
    const hasTailCta = SCORE_CTA_PATTERNS.some((re) => re.test(tailText));
    const hasAnyCta = SCORE_CTA_PATTERNS.some((re) => re.test(combinedText));
    if (hasTailCta) {
      ctaScore = 92;
      ctaEvidence = 'Có lời kêu gọi hành động rõ ràng ở phần kết video.';
    } else if (hasAnyCta) {
      ctaScore = 72;
      ctaEvidence = 'Có CTA trong nội dung nhưng nên nhắc lại dứt khoát ở 5 giây cuối.';
    } else {
      ctaScore = 38;
      ctaEvidence = 'Thiếu CTA cụ thể (bình luận/lưu/nhắn tin/bấm link) ở cuối kịch bản.';
    }
  }

  const criteria = {
    hook_strength: { score: hookScore, weight: 0.22, evidence: hookEvidence },
    pacing_rhythm: { score: pacingScore, weight: 0.18, evidence: pacingEvidence },
    visual_quality: { score: visualScore, weight: 0.18, evidence: visualEvidence },
    audio_clarity: { score: audioScore, weight: 0.16, evidence: audioEvidence },
    caption_readability: { score: captionScore, weight: 0.14, evidence: captionEvidence },
    cta_conversion: { score: ctaScore, weight: 0.12, evidence: ctaEvidence },
  };

  const overallScore = Math.round(
    Object.values(criteria).reduce((sum, item) => sum + item.score * item.weight, 0),
  );
  const grade = overallScore >= 85 ? 'A' : overallScore >= 70 ? 'B' : overallScore >= 55 ? 'C' : 'D';

  const fixes = [];
  if (hookScore < 80) {
    fixes.push('Rút gọn câu mở đầu 3 giây xuống 6–12 từ, thêm con số cụ thể hoặc câu hỏi đánh thẳng nỗi đau.');
  }
  if (pacingScore < 80) {
    fixes.push(`Điều chỉnh tổng thời lượng tiệm cận ${targetDuration}s và giữ nhịp nói quanh 2.2–3.5 từ/giây (cắt khoảng lặng chết).`);
  }
  if (visualScore < 80) {
    fixes.push('Chuẩn hóa khung hình 1080x1920 (9:16) hoặc 1920x1080 (16:9) ở tối thiểu 30fps để hiển thị sắc nét.');
  }
  if (audioScore < 80) {
    fixes.push('Chuẩn hóa âm lượng về -14 LUFS (48kHz stereo) và lọc sạch tiếng ồn nền hoặc từ đệm thừa.');
  }
  if (captionScore < 80) {
    fixes.push('Tạo file phụ đề SRT tách ngắn <= 38 ký tự/dòng và giữ tốc độ đọc dưới 20 ký tự/giây.');
  }
  if (ctaScore < 80) {
    fixes.push('Thêm 1 câu CTA dứt khoát trong 4 giây cuối (ví dụ: kêu gọi lưu video, bình luận từ khóa hoặc nhắn tin).');
  }
  if (fixes.length === 0) {
    fixes.push('Nội dung đạt chuẩn xuất bản; nên A/B test 3 tiêu đề gợi ý để tối ưu tỷ lệ click.');
  }

  return {
    ok: true,
    command: 'score',
    version: VERSION,
    input_kind: inputKind,
    target_sec: targetDuration,
    media_metrics: mediaMetrics
      ? {
          file: mediaMetrics.file,
          duration: Number((mediaMetrics.duration || 0).toFixed(3)),
          width: mediaMetrics.width,
          height: mediaMetrics.height,
          fps: mediaMetrics.fps,
          has_video: Boolean(mediaMetrics.videoStream),
          has_audio: Boolean(mediaMetrics.audioStream),
          loudness_lufs: loudnessInfo?.input_i ?? null,
        }
      : null,
    criteria,
    overall_score: overallScore,
    grade,
    fixes,
    ab_titles: buildAbTitles(topicSeed),
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

// ============================================================================
// PLUGIN REGISTRATION
// ============================================================================

export default {
  name: 'pipelines',
  version: '3.0.0',
  provides: ['pipelines'],
  needs: ['env', 'video', 'speech'],

  register(api) {
    api.registerService('pipelines', {
      generateProductVideoPlan,
      analyzeProductMetricsCsv,
      buildProductVariantSlides,
      runProductVideoPipeline,
      sanitizeDocText,
      buildDocVideoStoryboard,
      runDocVideoPipeline,
      renderStoryboardSlidesMp4,
      parseMaskBoxes,
      buildAutoMaskBoxes,
      runScreenEdit,
      runPodcastViz,
      planDubSync,
      runDubVideo,
      buildChannelPlan,
      scoreVideoOrScript,
    });

    // CLI 1: product-video
    api.registerCommand({
      name: 'product-video',
      summary: 'Build 1..3 A/B/C sales video variants (from manual fields or --url) + optional CSV ranking & --out-video MP4 render',
      usage: 'reels-studio product-video [--name "<tên SP>"] [--url <https://...>] [--price "<giá>"] [--benefits "<a;b;c>"] [--cta "<cta>"] [--framework pas|aida|bab|ugc|comparison] [--variants 1..3] [--score-csv <metrics.csv>] [--out <plan.json>] [--out-video <out.mp4>] [--aspect 9:16|16:9] [--fps 24|30] [--max-scenes 2..4] [--duration <sec>] [--voiceover <audio.wav|mp3>] [--tts] [--dry-run]',
      async run({ kernel, flags }) {
        const ttsFlag = flags.tts;
        const useTts = parseBoolFlag(ttsFlag, false);
        const ttsVoice = flags.voice
          ? String(flags.voice)
          : (typeof ttsFlag === 'string' && !/^(true|false|1|0|yes|no)$/i.test(ttsFlag.trim()) ? ttsFlag.trim() : null);

        return runProductVideoPipeline({
          name: flags.name ? String(flags.name) : '',
          url: flags.url ? String(flags.url) : null,
          price: flags.price ? String(flags.price) : undefined,
          benefits: flags.benefits ? String(flags.benefits) : '',
          cta: flags.cta ? String(flags.cta) : undefined,
          framework: flags.framework ? String(flags.framework) : 'pas',
          variants: flags.variants ?? 3,
          scoreCsv: flags['score-csv'] ? String(flags['score-csv']) : null,
          outJsonPath: flags.out ? String(flags.out) : null,
          outVideoPath: flags['out-video'] ? String(flags['out-video']) : null,
          aspect: flags.aspect ? String(flags.aspect) : '9:16',
          fps: flags.fps ?? 30,
          maxScenes: flags['max-scenes'] ?? null,
          durationSec: flags.duration ?? null,
          voiceoverPath: flags.voiceover ? String(flags.voiceover) : null,
          useTts,
          ttsVoice,
          dryRun: parseBoolFlag(flags['dry-run'], false),
          kernel,
        });
      },
    });

    // CLI 2: doc-video
    api.registerCommand({
      name: 'doc-video',
      summary: 'Convert .txt/.md/.json/.docx/.epub/.pdf or --url into a prompt-injection-sanitized <source_data> storyboard & optional MP4 video',
      usage: 'reels-studio doc-video [--input <file.txt|md|json|docx|epub|pdf>] [--url <https://...>] [--text "<content>"] [--out <storyboard.json>] [--out-video <out.mp4>] [--max-scenes 8] [--lang vi|en] [--aspect 9:16|16:9] [--fps 24|30] [--duration <sec>] [--voiceover <audio.wav|mp3>] [--tts] [--dry-run]',
      async run({ kernel, args, flags }) {
        const rawPos = args[0] ? String(args[0]) : null;
        const posIsUrl = rawPos && /^https?:\/\//i.test(rawPos);
        const inputPath = flags.input ? String(flags.input) : (!posIsUrl ? rawPos : null);
        const url = flags.url ? String(flags.url) : (posIsUrl ? rawPos : null);
        const rawText = flags.text ? String(flags.text) : null;

        const ttsFlag = flags.tts;
        const useTts = parseBoolFlag(ttsFlag, false);
        const ttsVoice = flags.voice
          ? String(flags.voice)
          : (typeof ttsFlag === 'string' && !/^(true|false|1|0|yes|no)$/i.test(ttsFlag.trim()) ? ttsFlag.trim() : null);

        return runDocVideoPipeline({
          inputPath,
          url,
          rawText,
          outJsonPath: flags.out ? String(flags.out) : null,
          outVideoPath: flags['out-video'] ? String(flags['out-video']) : null,
          maxScenes: flags['max-scenes'] ?? 8,
          lang: flags.lang ? String(flags.lang) : 'vi',
          aspect: flags.aspect ? String(flags.aspect) : '9:16',
          fps: flags.fps ?? 30,
          durationSec: flags.duration ?? null,
          voiceoverPath: flags.voiceover ? String(flags.voiceover) : null,
          useTts,
          ttsVoice,
          dryRun: parseBoolFlag(flags['dry-run'], false),
          kernel,
        });
      },
    });

    // CLI 3: screen-edit
    api.registerCommand({
      name: 'screen-edit',
      summary: 'Composite screen recording + optional webcam with real pixel-level boxblur masking',
      usage: 'reels-studio screen-edit --screen <screen.mp4> [--webcam <cam.mp4>] --out <out.mp4> [--aspect 9:16|16:9] [--mask-boxes "x,y,w,h;..."] [--auto-mask-corners] [--blur 18] [--dry-run]',
      async run({ args, flags }) {
        return runScreenEdit({
          screenPath: flags.screen ? String(flags.screen) : (args[0] || ''),
          webcamPath: flags.webcam ? String(flags.webcam) : null,
          outPath: flags.out ? String(flags.out) : '',
          aspect: flags.aspect ? String(flags.aspect) : '9:16',
          maskBoxesSpec: flags['mask-boxes'] ? String(flags['mask-boxes']) : '',
          autoMaskCorners: parseBoolFlag(flags['auto-mask-corners'], false),
          blur: flags.blur ?? 18,
          dryRun: parseBoolFlag(flags['dry-run'], false),
        });
      },
    });

    // CLI 4: podcast-viz
    api.registerCommand({
      name: 'podcast-viz',
      summary: 'Render real FFmpeg audio visualizer MP4 in 4 styles (waves|bars|radial|particles, 9:16 or 16:9)',
      usage: 'reels-studio podcast-viz <audio.wav|mp3> --out <out.mp4> [--aspect 9:16|16:9] [--style waves|bars|radial|particles] [--color "#22d3ee"] [--bg "#0b1020"] [--fps 30] [--dry-run]',
      async run({ args, flags }) {
        const audioPath = args[0] || (flags.audio ? String(flags.audio) : (flags.input ? String(flags.input) : ''));
        return runPodcastViz({
          audioPath,
          outPath: flags.out ? String(flags.out) : '',
          aspect: flags.aspect ? String(flags.aspect) : '9:16',
          style: flags.style ? String(flags.style) : 'waves',
          color: flags.color ? String(flags.color) : '#22d3ee',
          bg: flags.bg ? String(flags.bg) : '#0b1020',
          fps: flags.fps ?? 30,
          dryRun: parseBoolFlag(flags['dry-run'], false),
        });
      },
    });

    // CLI 5: dub
    api.registerCommand({
      name: 'dub',
      summary: 'Sync dubbed audio to video with safe [0.75, 1.35] atempo plan, original-audio ducking & optional subtitles',
      usage: 'reels-studio dub <video.mp4> --dub-audio <dub.wav|mp3> --out <out.mp4> [--subs <target.srt>] [--duck-orig 0.15] [--target-lang en|vi] [--dry-run]',
      async run({ args, flags }) {
        const videoPath = args[0] || (flags.video ? String(flags.video) : (flags.input ? String(flags.input) : ''));
        return runDubVideo({
          videoPath,
          dubAudioPath: flags['dub-audio'] ? String(flags['dub-audio']) : '',
          outPath: flags.out ? String(flags.out) : '',
          subsPath: flags.subs ? String(flags.subs) : null,
          duckOrig: flags['duck-orig'] ?? 0.15,
          targetLang: flags['target-lang'] ? String(flags['target-lang']) : 'en',
          dryRun: parseBoolFlag(flags['dry-run'], false),
        });
      },
    });

    // CLI 6: channel
    api.registerCommand({
      name: 'channel',
      summary: 'Generate 1..30-day content calendar & multi-platform publish pack (TikTok/Reels/Shorts)',
      usage: 'reels-studio channel --niche "<chủ đề>" [--days 7] [--platforms tiktok,reels,shorts] [--brand "<tên>"] [--out <dirOrJson>]',
      async run({ flags }) {
        const plan = buildChannelPlan({
          niche: flags.niche ? String(flags.niche) : '',
          days: flags.days ?? 7,
          platforms: flags.platforms ? String(flags.platforms) : 'tiktok,reels,shorts',
          brand: flags.brand ? String(flags.brand) : '',
        });

        let outPath = null;
        const files = [];
        if (flags.out) {
          const outArg = String(flags.out);
          if (/\.json$/i.test(outArg)) {
            outPath = guardNotOverwriteSource(outArg, []);
            safeWriteText(outPath, `${JSON.stringify(plan, null, 2)}\n`);
            files.push(outPath);
          } else {
            const outDir = ensureDirSafe(outArg);
            outPath = outDir;
            const schedDest = ensureContainedNonSymlink('schedule.json', outDir);
            const packDest = ensureContainedNonSymlink('publish-pack.json', outDir);
            guardNotOverwriteSource(schedDest, []);
            guardNotOverwriteSource(packDest, []);

            await withSafeTempDir('reels-studio-channel', async (tmpDir) => {
              const tmpSched = path.join(tmpDir, 'schedule.json');
              const tmpPack = path.join(tmpDir, 'publish-pack.json');
              fs.writeFileSync(tmpSched, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
              fs.writeFileSync(
                tmpPack,
                `${JSON.stringify(
                  {
                    version: VERSION,
                    niche: plan.niche,
                    brand: plan.brand,
                    days: plan.days,
                    platforms: plan.platforms,
                    publish_pack: plan.publish_pack,
                  },
                  null,
                  2,
                )}\n`,
                'utf8',
              );
              publishTransaction([
                { stagedPath: tmpSched, destPath: schedDest, rootDir: outDir, sources: [] },
                { stagedPath: tmpPack, destPath: packDest, rootDir: outDir, sources: [] },
              ]);
            });
            files.push(schedDest, packDest);
          }
        }

        return { ...plan, out: outPath, files };
      },
    });

    // CLI 7: score
    api.registerCommand({
      name: 'score',
      summary: 'Score a video or script across 6 criteria with actionable fixes and 3 A/B test titles',
      usage: 'reels-studio score <videoOrScript> [--script "<text>"] [--subs <file.srt>] [--target-sec 30]',
      async run({ args, flags }) {
        return scoreVideoOrScript({
          target: args[0] || (flags.input ? String(flags.input) : ''),
          scriptArg: flags.script ? String(flags.script) : '',
          subsPath: flags.subs ? String(flags.subs) : null,
          targetSec: flags['target-sec'] ?? 30,
        });
      },
    });

    // ========================================================================
    // 7 MCP TOOLS
    // ========================================================================

    api.registerMcpTool({
      name: 'reels_product_video',
      description: 'Generate 1..3 A/B/C product sales video variants (from manual fields or SSRF-safe product URL) with optional CSV CTR/CVR/ROAS ranking and end-to-end MP4 video export',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Product name (optional when url is provided)' },
          url: { type: 'string', description: 'Optional public http/https product URL to auto-extract name, price, and benefits' },
          price: { type: 'string' },
          benefits: { type: 'string', description: 'Semicolon-separated product benefits' },
          cta: { type: 'string' },
          framework: { type: 'string', description: 'pas | aida | bab | ugc | comparison' },
          variants: { type: 'number', description: '1..3' },
          score_csv: { type: 'string', description: 'Optional path to metrics CSV' },
          out: { type: 'string', description: 'Optional output plan.json path' },
          out_video: { type: 'string', description: 'Optional output MP4 video path for variants[0]' },
          aspect: { type: 'string', description: '9:16 | 16:9' },
          fps: { type: 'number', description: '24 | 30' },
          max_scenes: { type: 'number', description: 'Optional slide count limit when rendering out_video' },
          duration: { type: 'number', description: 'Optional target video duration in seconds' },
          voiceover: { type: 'string', description: 'Optional voiceover audio path (.wav/.mp3)' },
          tts: { type: 'boolean', description: 'Synthesize voiceover via TTS service when rendering out_video' },
          voice: { type: 'string', description: 'Optional TTS voice name' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.name !== undefined) flags.name = String(args.name);
        if (args.url) flags.url = String(args.url);
        if (args.price !== undefined) flags.price = String(args.price);
        if (args.benefits !== undefined) flags.benefits = String(args.benefits);
        if (args.cta !== undefined) flags.cta = String(args.cta);
        if (args.framework !== undefined) flags.framework = String(args.framework);
        if (args.variants !== undefined) flags.variants = String(args.variants);
        if (args.score_csv) flags['score-csv'] = String(args.score_csv);
        if (args.out) flags.out = String(args.out);
        if (args.out_video) flags['out-video'] = String(args.out_video);
        if (args.aspect) flags.aspect = String(args.aspect);
        if (args.fps !== undefined) flags.fps = String(args.fps);
        if (args.max_scenes !== undefined) flags['max-scenes'] = String(args.max_scenes);
        if (args.duration !== undefined) flags.duration = String(args.duration);
        if (args.voiceover) flags.voiceover = String(args.voiceover);
        if (args.tts) flags.tts = true;
        if (args.voice) flags.voice = String(args.voice);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('product-video', [], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_doc_video',
      description: 'Convert .txt/.md/.json/.docx/.epub/.pdf, public URL, or inline text into a prompt-injection-sanitized <source_data> video storyboard and optional MP4 video',
      inputSchema: {
        type: 'object',
        properties: {
          input: { type: 'string', description: 'Path to .txt, .md, .json, .docx, .epub, or .pdf document' },
          url: { type: 'string', description: 'Public http/https URL to extract article content (SSRF-guarded)' },
          text: { type: 'string', description: 'Direct text content if input/url is omitted' },
          out: { type: 'string', description: 'Optional output storyboard.json path' },
          out_video: { type: 'string', description: 'Optional output MP4 video path' },
          max_scenes: { type: 'number' },
          lang: { type: 'string', description: 'vi | en' },
          aspect: { type: 'string', description: '9:16 | 16:9' },
          fps: { type: 'number', description: '24 | 30' },
          duration: { type: 'number', description: 'Optional target video duration in seconds' },
          voiceover: { type: 'string', description: 'Optional voiceover audio path (.wav/.mp3)' },
          tts: { type: 'boolean', description: 'Synthesize voiceover via TTS service when rendering out_video' },
          voice: { type: 'string', description: 'Optional TTS voice name' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.input) flags.input = String(args.input);
        if (args.url) flags.url = String(args.url);
        if (args.text) flags.text = String(args.text);
        if (args.out) flags.out = String(args.out);
        if (args.out_video) flags['out-video'] = String(args.out_video);
        if (args.max_scenes !== undefined) flags['max-scenes'] = String(args.max_scenes);
        if (args.lang) flags.lang = String(args.lang);
        if (args.aspect) flags.aspect = String(args.aspect);
        if (args.fps !== undefined) flags.fps = String(args.fps);
        if (args.duration !== undefined) flags.duration = String(args.duration);
        if (args.voiceover) flags.voiceover = String(args.voiceover);
        if (args.tts) flags.tts = true;
        if (args.voice) flags.voice = String(args.voice);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('doc-video', [], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_screen_edit',
      description: 'Composite screen recording + optional webcam with real pixel-level boxblur masking for sensitive areas',
      inputSchema: {
        type: 'object',
        required: ['screen', 'out'],
        properties: {
          screen: { type: 'string' },
          webcam: { type: 'string' },
          out: { type: 'string' },
          aspect: { type: 'string', description: '9:16 | 16:9' },
          mask_boxes: { type: 'string', description: 'Semicolon-separated x,y,w,h boxes' },
          auto_mask_corners: { type: 'boolean' },
          blur: { type: 'number' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = { screen: args.screen, out: args.out };
        if (args.webcam) flags.webcam = String(args.webcam);
        if (args.aspect) flags.aspect = String(args.aspect);
        if (args.mask_boxes) flags['mask-boxes'] = String(args.mask_boxes);
        if (args.auto_mask_corners) flags['auto-mask-corners'] = true;
        if (args.blur !== undefined) flags.blur = String(args.blur);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('screen-edit', [], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_podcast_viz',
      description: 'Render an FFmpeg audio visualizer MP4 video in 4 modes (waves, bars, radial, particles)',
      inputSchema: {
        type: 'object',
        required: ['audio', 'out'],
        properties: {
          audio: { type: 'string' },
          out: { type: 'string' },
          aspect: { type: 'string', description: '9:16 | 16:9' },
          style: { type: 'string', description: 'waves | bars | radial | particles' },
          color: { type: 'string', description: 'Hex color #RRGGBB' },
          bg: { type: 'string', description: 'Background hex color #RRGGBB' },
          fps: { type: 'number' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = { out: args.out };
        if (args.aspect) flags.aspect = String(args.aspect);
        if (args.style) flags.style = String(args.style);
        if (args.color) flags.color = String(args.color);
        if (args.bg) flags.bg = String(args.bg);
        if (args.fps !== undefined) flags.fps = String(args.fps);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('podcast-viz', [args.audio], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_dub_video',
      description: 'Dub video with safe [0.75, 1.35] atempo sync plan, original audio ducking, and optional subtitle burn',
      inputSchema: {
        type: 'object',
        required: ['video', 'dub_audio', 'out'],
        properties: {
          video: { type: 'string' },
          dub_audio: { type: 'string' },
          out: { type: 'string' },
          subs: { type: 'string' },
          duck_orig: { type: 'number' },
          target_lang: { type: 'string', description: 'en | vi' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = { 'dub-audio': args.dub_audio, out: args.out };
        if (args.subs) flags.subs = String(args.subs);
        if (args.duck_orig !== undefined) flags['duck-orig'] = String(args.duck_orig);
        if (args.target_lang) flags['target-lang'] = String(args.target_lang);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('dub', [args.video], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_channel_plan',
      description: 'Generate 1..30-day short-form channel schedule and multi-platform publish pack',
      inputSchema: {
        type: 'object',
        required: ['niche'],
        properties: {
          niche: { type: 'string' },
          days: { type: 'number' },
          platforms: { type: 'string', description: 'Comma-separated platforms, e.g. tiktok,reels,shorts' },
          brand: { type: 'string' },
          out: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        const flags = { niche: args.niche };
        if (args.days !== undefined) flags.days = String(args.days);
        if (args.platforms) flags.platforms = String(args.platforms);
        if (args.brand) flags.brand = String(args.brand);
        if (args.out) flags.out = String(args.out);
        return api.kernel.runCommand('channel', [], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_score_video',
      description: 'Score a video or script across 6 criteria with actionable Vietnamese fixes and 3 A/B test titles',
      inputSchema: {
        type: 'object',
        properties: {
          input: { type: 'string', description: 'Path to video/script file or inline script text' },
          script: { type: 'string' },
          subs: { type: 'string' },
          target_sec: { type: 'number' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.script) flags.script = String(args.script);
        if (args.subs) flags.subs = String(args.subs);
        if (args.target_sec !== undefined) flags['target-sec'] = String(args.target_sec);
        return api.kernel.runCommand('score', args.input ? [args.input] : [], flags);
      },
    });

    // 8. Virtual AI Host Share-Value Pipeline (Veo 3.1 / AI clip -> strip original voice -> VI voiceover + subs + DSP bed + Tonal Auto-SFX 80/20)
    api.registerCommand({
      name: 'ai-host',
      summary: 'Turn a consistent AI character clip (e.g. Veo 3.1) into a share-value video: strip AI voice, overlay VI voiceover, crisp subs, DSP bed & Tonal Auto-SFX 80/20',
      usage: 'reels-studio ai-host --video <ai-clip.mp4> (--voiceover <vo.wav|mp3> | --script "<text>") --out <out.mp4> [--subs <sub.srt>] [--hook "<title>"] [--aspect 9:16|16:9] [--music-key Am] [--music-bpm 112] [--tonal-preset vlog|podcast|wedding|cinematic|sales] [--voice vi-VN-NamMinhNeural] [--dry-run]',
      async run({ kernel, flags }) {
        const videoArg = flags.video ? String(flags.video) : '';
        const outArg = flags.out ? String(flags.out) : '';
        const voArg = flags.voiceover ? String(flags.voiceover) : '';
        const scriptArg = flags.script ? String(flags.script).trim() : '';
        if (!videoArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--video <ai-clip.mp4> is required');
        if (!voArg && !scriptArg) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Provide --voiceover <audio> or --script "<Vietnamese text>"');
        }
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');

        const absVideo = assertExistingFile(videoArg, 'AI host video');
        const absVo = voArg ? assertExistingFile(voArg, 'Voiceover audio') : null;
        const absSubsIn = flags.subs ? assertExistingFile(String(flags.subs), 'Subtitle file') : null;
        const aspectKey = String(flags.aspect || '9:16').trim();
        const dims = ASPECT_DIMS[aspectKey] || ASPECT_DIMS['9:16'];
        const musicKey = String(flags['music-key'] || 'Am').trim();
        const musicBpm = Math.max(70, Math.min(180, Number.parseInt(String(flags['music-bpm'] || 112), 10) || 112));
        const tonalPreset = String(flags['tonal-preset'] || 'vlog').trim();
        const hookText = flags.hook ? String(flags.hook).trim() : '';
        const sources = [absVideo, absVo, absSubsIn].filter(Boolean);
        const absOut = guardNotOverwriteSource(outArg, sources);

        if (flags['dry-run']) {
          return {
            ok: true,
            command: 'ai-host',
            dry_run: true,
            video: absVideo,
            voiceover: absVo,
            script_provided: Boolean(scriptArg),
            out: absOut,
            aspect: aspectKey,
            strip_original_ai_voice: true,
            music_key: musicKey,
            music_bpm: musicBpm,
            tonal_preset: tonalPreset,
            steps: [
              '1. Strip original AI video audio (-an)',
              '2. Attach or synthesize Vietnamese voiceover',
              '3. Fit/loop AI host visual + crisp Vietnamese subs & hook',
              '4. Mix offline DSP bed with sidechain ducking (-14 LUFS)',
              '5. Run Tonal Auto-SFX (80% waveform + 20% visual)',
            ],
            zero_watermark: ZERO_WATERMARK,
          };
        }

        let tonalReport = null;
        let outDur = 0;
        await withSafeTempDir('reels-ai-host', async (tmpDir) => {
          // Step 1: Resolve voiceover (provided file or offline/edge TTS from --script)
          let voFile = absVo;
          let srtFile = absSubsIn;
          if (!voFile) {
            voFile = path.join(tmpDir, 'vo.wav');
            const ttsFlags = { text: scriptArg, out: voFile };
            if (flags.voice) ttsFlags.voice = String(flags.voice);
            await kernel.runCommand('tts', [], ttsFlags);
          }
          const voProbe = await probeMedia(voFile);
          outDur = Math.max(1.0, Number((voProbe.audioDuration || voProbe.duration || 4).toFixed(3)));

          if (!srtFile && scriptArg) {
            srtFile = path.join(tmpDir, 'auto.srt');
            const sentences = scriptArg.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
            const parts = sentences.length ? sentences : [scriptArg];
            const per = outDur / parts.length;
            const fmtSrt = (sec) => {
              const ms = Math.round((sec % 1) * 1000);
              const s = Math.floor(sec) % 60;
              const m = Math.floor(sec / 60) % 60;
              const h = Math.floor(sec / 3600);
              return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
            };
            const srtBody = parts
              .map((line, i) => `${i + 1}\n${fmtSrt(i * per)} --> ${fmtSrt((i + 1) * per)}\n${line}`)
              .join('\n\n');
            fs.writeFileSync(srtFile, `${srtBody}\n`, 'utf8');
          }

          // Step 2: Strip original AI voice (-an), loop/fit visual to voiceover duration, grade & burn crisp Vietnamese subs/hook
          const mutedVideo = path.join(tmpDir, 'host-visual.mp4');
          const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-stream_loop', '-1', '-i', absVideo];
          const vFilters = [
            `[0:v]trim=duration=${outDur.toFixed(3)},setpts=PTS-STARTPTS,scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase,crop=${dims.width}:${dims.height},eq=contrast=1.04:saturation=1.08,fps=30,format=yuv420p[v_base]`,
          ];
          let curV = 'v_base';
          if (srtFile || hookText) {
            const cues = srtFile ? parseSrtOrVtt(fs.readFileSync(srtFile, 'utf8')) : [];
            const assLines = [
              '[Script Info]',
              'ScriptType: v4.00+',
              `PlayResX: ${dims.width}`,
              `PlayResY: ${dims.height}`,
              '',
              '[V4+ Styles]',
              'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
              'Style: TitleHook,Arial,52,&H0015CCFA,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,8,40,40,140,1',
              'Style: Default,Arial,50,&H00FFFFFF,&H0000FFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,40,40,360,1',
              '',
              '[Events]',
              'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
            ];
            const toAssT = (sec) => {
              const s = Math.max(0, Number(sec) || 0);
              const h = Math.floor(s / 3600);
              const m = Math.floor((s % 3600) / 60);
              const ss = Math.floor(s % 60);
              const cs = Math.floor((s - Math.floor(s)) * 100);
              return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
            };
            if (hookText) {
              assLines.push(`Dialogue: 0,0:00:00.00,${toAssT(Math.min(outDur, 3.8))},TitleHook,,0,0,0,,${hookText.replace(/[\r\n]+/g, ' ')}`);
            }
            for (const c of cues) {
              assLines.push(`Dialogue: 0,${toAssT(c.start)},${toAssT(Math.min(outDur, c.end))},Default,,0,0,0,,${c.text.replace(/[\r\n]+/g, ' ')}`);
            }
            const assPath = path.join(tmpDir, 'host.ass');
            fs.writeFileSync(assPath, `${assLines.join('\n')}\n`, 'utf8');
            const burned = appendSubtitleBurnFilter({
              assPath,
              escapeFilterPath: (p) => p.replace(/\\/g, '/').replace(/([:'\\,\[\]])/g, '\\$1'),
              ffArgs,
              vFilters,
              curV,
              outTag: 'v_sub',
              width: dims.width,
              height: dims.height,
              duration: outDur,
              tmpDir,
            });
            curV = burned.outTag;
          }
          ffArgs.push(
            '-filter_complex', vFilters.join(';'),
            '-map', `[${curV}]`,
            '-an',
            '-t', outDur.toFixed(3),
            '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
            mutedVideo,
          );
          await runCmd('ffmpeg', ffArgs, { timeoutMs: 180_000 });

          // Step 3: Mix voiceover + offline DSP music bed (sidechain ducked)
          let masterAudio = voFile;
          if (!flags['no-music']) {
            const bedWav = path.join(tmpDir, 'bed.wav');
            await kernel.runCommand('synth', ['bed'], {
              out: bedWav,
              duration: String(Math.ceil(outDur + 1)),
              bpm: String(musicBpm),
              key: musicKey,
              seed: `ai-host-${musicKey}`,
            });
            const mixedWav = path.join(tmpDir, 'master.wav');
            await runCmd(
              'ffmpeg',
              [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-i', voFile,
                '-i', bedWav,
                '-filter_complex',
                '[0:a]aformat=sample_rates=48000:channel_layouts=stereo,asplit=2[vo_mix][vo_sc];' +
                  '[1:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=-15dB[bed_low];' +
                  '[bed_low][vo_sc]sidechaincompress=threshold=0.04:ratio=5:attack=15:release=180[bed_duck];' +
                  '[vo_mix][bed_duck]amix=inputs=2:duration=first:normalize=0,highpass=f=45,alimiter=limit=0.84:attack=7:release=80:level=disabled,loudnorm=I=-14:TP=-1.5:LRA=11[aout]',
                '-map', '[aout]',
                '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2',
                mixedWav,
              ],
              { timeoutMs: 90_000 },
            );
            masterAudio = mixedWav;
          }

          // Step 4: Mux clean video + master voiceover/music bed
          const preTonalMp4 = path.join(tmpDir, 'pre-tonal.mp4');
          await runCmd(
            'ffmpeg',
            [
              '-y', '-hide_banner', '-loglevel', 'error',
              '-i', mutedVideo,
              '-i', masterAudio,
              '-map', '0:v:0', '-map', '1:a:0',
              '-c:v', 'copy',
              '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
              '-shortest', '-movflags', '+faststart',
              preTonalMp4,
            ],
            { timeoutMs: 90_000 },
          );

          // Step 5: Apply Tonal Auto-SFX (80% Waveform + 20% Visual) matched to musical key!
          if (kernel.commands.has('tonal-auto')) {
            const postTonalMp4 = path.join(tmpDir, 'final-tonal.mp4');
            tonalReport = await kernel.runCommand('tonal-auto', [preTonalMp4], {
              out: postTonalMp4,
              preset: tonalPreset,
              key: musicKey,
              'waveform-weight': '0.8',
              'visual-weight': '0.2',
            });
            publishStagedFile(postTonalMp4, absOut, { sources });
          } else {
            publishStagedFile(preTonalMp4, absOut, { sources });
          }
        });

        return {
          ok: true,
          command: 'ai-host',
          video: absVideo,
          out: absOut,
          aspect: aspectKey,
          duration_sec: outDur,
          strip_original_ai_voice: true,
          music_key: musicKey,
          tonal_preset: tonalPreset,
          tonal_cues_count: tonalReport?.cues?.length ?? 0,
          zero_watermark: ZERO_WATERMARK,
          zero_paywall: ZERO_PAYWALL,
        };
      },
    });

    api.registerMcpTool({
      name: 'reels_ai_host',
      description: 'Build a consistent AI Spokesperson share-value video: strip AI voice, overlay Vietnamese voiceover, crisp Vietnamese subtitles, DSP bed & Tonal Auto-SFX 80/20',
      inputSchema: {
        type: 'object',
        required: ['video', 'out'],
        properties: {
          video: { type: 'string' },
          voiceover: { type: 'string' },
          script: { type: 'string' },
          subs: { type: 'string' },
          hook: { type: 'string' },
          aspect: { type: 'string', description: '9:16 | 16:9' },
          music_key: { type: 'string' },
          tonal_preset: { type: 'string', description: 'wedding | podcast | vlog | cinematic | sales' },
          out: { type: 'string' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = { video: args.video, out: args.out };
        if (args.voiceover) flags.voiceover = String(args.voiceover);
        if (args.script) flags.script = String(args.script);
        if (args.subs) flags.subs = String(args.subs);
        if (args.hook) flags.hook = String(args.hook);
        if (args.aspect) flags.aspect = String(args.aspect);
        if (args.music_key) flags['music-key'] = String(args.music_key);
        if (args.tonal_preset) flags['tonal-preset'] = String(args.tonal_preset);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('ai-host', [], flags);
      },
    });
  },
};
