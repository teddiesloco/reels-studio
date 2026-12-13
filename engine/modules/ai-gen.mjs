// Reels Studio v4.1 — AI-Gen Module: 2026 Video Models Hub, AI Presenter Lip-Sync, Light-RAM Upscale & Storyboard
// MIT License | @zero-paywall = true | @zero-watermark = true | Pure Node.js >= 20 ESM (0 external deps)

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getKey } from '../core/config.mjs';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  publishTransaction,
  redactText,
  redactUrl,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { appendSubtitleBurnFilter } from '../core/subtitle-burner.mjs';
import { buildAssContent, escapeFfmpegFilterPath, probeMedia } from './video.mjs';

const ASPECT_DIMS = Object.freeze({
  '9:16': { width: 1080, height: 1920, openaiSize: '1024x1792' },
  '16:9': { width: 1920, height: 1080, openaiSize: '1792x1024' },
  '1:1': { width: 1080, height: 1080, openaiSize: '1024x1024' },
});

const LIPSYNC_ASPECT_DIMS = Object.freeze({
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
});

const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp|bmp)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|mkv|webm|m4v)$/i;
const FACE_MEDIA_EXT_RE = /\.(png|jpg|jpeg|webp|bmp|mp4|mov|mkv|webm|m4v)$/i;
const AUDIO_MEDIA_EXT_RE = /\.(wav|mp3|m4a|aac|ogg|flac|opus)$/i;
const UPSCALE_MEDIA_EXT_RE = /\.(mp4|mov|mkv|webm|m4v|png|jpg|jpeg|webp)$/i;
const HTTP_URL_RE = /^https?:\/\//i;

// Giới hạn đọc base64 an toàn cho máy 8GB RAM
const MAX_REF_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_LIPSYNC_MEDIA_BYTES = 32 * 1024 * 1024;
const MAX_UPSCALE_DIM = 4320;

const IMAGE_PROVIDERS = Object.freeze([
  {
    id: 'pollinations',
    requires_key: false,
    env_key: null,
    default_model: 'flux',
    description: 'Free public image generation endpoint (0 API key required)',
  },
  {
    id: 'openai-compat',
    requires_key: true,
    env_key: 'OPENAI_API_KEY',
    default_model: 'gpt-image-1',
    description: 'OpenAI Images API or custom OpenAI-compatible local/VPS gateway (--base-url)',
  },
  {
    id: 'gemini',
    requires_key: true,
    env_key: 'GEMINI_API_KEY',
    default_model: 'imagen-3.0-generate-002',
    recommended_models: ['imagen-3.0-generate-002', 'gemini-nano-banana-3'],
    description: 'Google Gemini / Imagen & Nano Banana 3 (native RGBA transparency) image generation API',
  },
  {
    id: 'fal',
    requires_key: true,
    env_key: 'FAL_KEY',
    default_model: 'fal-ai/flux/schnell',
    description: 'Fal fast Flux / SDXL image generation queue',
  },
  {
    id: 'openrouter',
    requires_key: true,
    env_key: 'OPENROUTER_API_KEY',
    default_model: 'google/gemini-2.5-flash-image-preview',
    description: 'OpenRouter multi-provider image model routing',
  },
]);

const VIDEO_PROVIDERS = Object.freeze([
  {
    id: 'veo',
    requires_key: true,
    env_key: 'GEMINI_API_KEY',
    default_model: 'veo-2.0-generate-001',
    description: 'Google Veo text/image-to-video generation API',
  },
  {
    id: 'fal',
    requires_key: true,
    env_key: 'FAL_KEY',
    default_model: 'fal-ai/kling-video/v1.6/standard/text-to-video',
    description: 'Fal multi-model AI video generation endpoint',
  },
  {
    id: 'openrouter',
    requires_key: true,
    env_key: 'OPENROUTER_API_KEY',
    default_model: 'minimax/video-01',
    description: 'OpenRouter multi-provider video generation router',
  },
  {
    id: 'openai-compat',
    requires_key: true,
    env_key: 'OPENAI_API_KEY',
    default_model: 'sora-2',
    description: 'OpenAI-compatible video endpoint or self-hosted gateway (--base-url)',
  },
]);

export const VIDEO_MODEL_PRESETS_2026 = Object.freeze([
  Object.freeze({
    id: 'veo-3.1',
    provider: 'veo',
    model: 'veo-3.1-generate-preview',
    env_key: 'GEMINI_API_KEY',
    supports_ref_image: true,
    category: 'video-generation',
    description: 'Google Veo 3.1 dựng video điện ảnh độ nét cao từ văn bản và ảnh tham chiếu',
  }),
  Object.freeze({
    id: 'kling-o3',
    provider: 'fal',
    model: 'fal-ai/kling-video/o1/reference-to-video',
    alt_model: 'fal-ai/kling-video/v2/master/image-to-video',
    env_key: 'FAL_KEY',
    supports_ref_image: true,
    category: 'video-generation',
    description: 'Kling O3 / v2 Master giữ nhân vật nhất quán qua ảnh tham chiếu và chuyển động mượt',
  }),
  Object.freeze({
    id: 'vidu-q3',
    provider: 'fal',
    model: 'fal-ai/vidu/q3/reference-to-video',
    env_key: 'FAL_KEY',
    supports_ref_image: true,
    category: 'video-generation',
    description: 'Vidu Q3 dựng cảnh đa chủ thể đồng bộ từ ảnh tham chiếu tốc độ cao',
  }),
  Object.freeze({
    id: 'seedance-2.0',
    provider: 'fal',
    model: 'fal-ai/bytedance/seedance/v2/image-to-video',
    env_key: 'FAL_KEY',
    supports_ref_image: true,
    category: 'video-generation',
    description: 'ByteDance Seedance 2.0 chuyển động máy quay tự nhiên từ ảnh tham chiếu sang video',
  }),
  Object.freeze({
    id: 'omnihuman',
    provider: 'fal',
    model: 'fal-ai/bytedance/omnihuman',
    env_key: 'FAL_KEY',
    supports_ref_image: true,
    supports_audio_lipsync: true,
    category: 'ai-presenter-lipsync',
    description: 'ByteDance OmniHuman diễn giả AI khớp khẩu hình và biểu cảm tự nhiên từ ảnh và giọng đọc',
  }),
]);

export const LIPSYNC_PROVIDERS = Object.freeze([
  Object.freeze({
    id: 'local-card',
    requires_key: false,
    env_key: null,
    default_model: 'studio-card-v1',
    description: 'Dựng khung AI Presenter Studio Card 100% offline bằng FFmpeg showwaves nhẹ RAM 8GB (0 API key)',
  }),
  Object.freeze({
    id: 'fal',
    requires_key: true,
    env_key: 'FAL_KEY',
    default_model: 'omnihuman',
    description: 'Đồng bộ khẩu hình đám mây qua Fal (OmniHuman, Kling LipSync, Sync.so)',
  }),
  Object.freeze({
    id: 'openai-compat',
    requires_key: true,
    env_key: 'OPENAI_API_KEY',
    default_model: 'omnihuman',
    description: 'Cổng lip-sync tương thích OpenAI hoặc máy chủ tự vận hành (--base-url)',
  }),
]);

const LIPSYNC_CLOUD_MODELS = Object.freeze({
  omnihuman: 'fal-ai/bytedance/omnihuman',
  'kling-lipsync': 'fal-ai/kling-video/lipsync',
  'sync-so': 'fal-ai/sync-lipsync',
});

export const UPSCALE_MODES = Object.freeze([
  Object.freeze({
    id: 'anime4k-fast',
    description: 'Khử nhiễu giữ biên sắc + nội suy Lanczos + làm nét đường viền hoạt hình/motion/2D nhẹ RAM 8GB',
  }),
  Object.freeze({
    id: 'crisp-cas',
    description: 'Khử nhiễu nhẹ + nội suy Lanczos + làm nét tương phản thích ứng cho gương mặt người thật không bị gai da',
  }),
  Object.freeze({
    id: 'cinema-denoise',
    description: 'Khử hạt nhiễu quay thiếu sáng sâu + cân bằng độ trong trẻo + nội suy Lanczos',
  }),
]);

const CAMERA_MOTIONS = ['ken-burns-in', 'pan-left', 'zoom-out', 'ken-burns-in', 'zoom-out'];
const SFX_CUES = ['whoosh', 'pop', 'riser', 'boom', 'chime'];

let cachedHasCasFilter = null;

async function probeHasCasFilter() {
  if (cachedHasCasFilter !== null) return cachedHasCasFilter;
  const res = await runCmd('ffmpeg', ['-hide_banner', '-filters'], {
    timeoutMs: 8000,
    allowFail: true,
  });
  cachedHasCasFilter = Boolean(res?.ok && /\bcas\s+V->V\b/.test(String(res.stdout || '')));
  return cachedHasCasFilter;
}

function guessMimeFromExt(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  const table = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.webm': 'video/webm',
    '.m4v': 'video/x-m4v',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.opus': 'audio/opus',
  };
  return table[ext] || 'application/octet-stream';
}

function normalizeHexAccent(rawColor, flagLabel = '--accent') {
  const trimmed = String(rawColor ?? '#6366f1').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  throw new ReelsStudioError(
    ERROR_CODES.INPUT_INVALID,
    `Giá trị ${flagLabel} không hợp lệ: "${redactText(trimmed)}" (yêu cầu mã màu hex #RRGGBB, ví dụ #6366f1)`,
  );
}

function inspectSafeLocalFile(rawPath, label, allowedExtRe, maxBytes = null) {
  const rawStr = String(rawPath || '').trim();
  if (!rawStr) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Thiếu đường dẫn cho ${label}`);
  }
  const abs = path.resolve(rawStr);
  let lst;
  try {
    lst = fs.lstatSync(abs);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} không tồn tại: ${redactText(rawStr)}`);
    }
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Không thể kiểm tra ${label}: ${redactText(err?.message || String(err))}`);
  }

  if (lst.isSymbolicLink()) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Từ chối sử dụng symlink cho ${label}: ${redactText(rawStr)}`,
      { hint: 'Hãy truyền đường dẫn tệp thật, không qua liên kết tượng trưng (symlink).' },
    );
  }

  const parentDir = path.dirname(abs);
  if (parentDir !== '/tmp' && parentDir !== '/var') {
    try {
      const parentLst = fs.lstatSync(parentDir);
      if (parentLst.isSymbolicLink()) {
        throw new ReelsStudioError(
          ERROR_CODES.PATH_FORBIDDEN,
          `Từ chối thư mục cha là symlink cho ${label}: ${redactText(rawStr)}`,
          { hint: 'Hãy đặt tệp đầu vào trong thư mục thật, không đi qua symlink.' },
        );
      }
    } catch (err) {
      if (err instanceof ReelsStudioError) throw err;
    }
  }

  if (!lst.isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} phải là một tệp thông thường: ${redactText(rawStr)}`);
  }
  if (lst.size <= 0) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} rỗng (0 byte): ${redactText(rawStr)}`);
  }
  if (allowedExtRe && !allowedExtRe.test(abs)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Định dạng tệp ${label} không được hỗ trợ: "${path.extname(abs) || '(không có phần mở rộng)'}"`,
    );
  }
  if (maxBytes && lst.size > maxBytes) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `${label} vượt ngưỡng an toàn bộ nhớ 8GB RAM (${lst.size} > ${maxBytes} bytes)`,
    );
  }

  return {
    absPath: abs,
    size: lst.size,
    ext: path.extname(abs).toLowerCase(),
    mime: guessMimeFromExt(abs),
  };
}

function encodeLocalFileToDataUri(fileInfo) {
  const buf = fs.readFileSync(fileInfo.absPath);
  return {
    base64: buf.toString('base64'),
    dataUri: `data:${fileInfo.mime};base64,${buf.toString('base64')}`,
  };
}

const OFFICIAL_PROVIDER_HOSTS = Object.freeze({
  gemini: new Set(['generativelanguage.googleapis.com']),
  veo: new Set(['generativelanguage.googleapis.com']),
  fal: new Set(['fal.run', 'queue.fal.run']),
  openrouter: new Set(['openrouter.ai']),
});

function isLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '[::1]' || h === '::1';
}

export function validateHttpBaseUrl(rawUrl, label = '--base-url') {
  let u;
  try {
    u = new URL(String(rawUrl));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid ${label}: ${redactText(String(rawUrl))}`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} must use http:// or https://`);
  }
  if (u.protocol === 'http:' && !isLoopbackHost(u.hostname)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `${label} must use https:// (plain http:// is only permitted for loopback 127.0.0.1/localhost)`,
    );
  }
  return u.toString().replace(/\/+$/, '');
}

function rejectCustomBaseUrlForOfficialProvider(providerId, baseUrl) {
  if (baseUrl !== undefined && baseUrl !== null && String(baseUrl).trim() !== '' && providerId !== 'openai-compat') {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Custom --base-url is only permitted for --provider openai-compat (rejected for "${providerId}" to prevent API key exfiltration)`,
    );
  }
}

export function assertAllowlistedCredentialHost(providerId, endpointUrl) {
  let u;
  try {
    u = new URL(String(endpointUrl));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid endpoint URL: ${redactText(String(endpointUrl))}`);
  }
  if (u.protocol === 'http:' && !isLoopbackHost(u.hostname)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Refusing to send API credentials over unencrypted http:// to non-loopback host "${redactText(u.hostname)}"`,
    );
  }
  const allowSet = OFFICIAL_PROVIDER_HOSTS[providerId];
  if (allowSet) {
    const host = String(u.hostname || '').toLowerCase();
    if (u.protocol !== 'https:' || u.username || u.password || !allowSet.has(host)) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Refusing to attach official "${providerId}" API key to non-allowlisted endpoint host "${redactText(host)}"`,
      );
    }
  }
}

function isGeminiNanoBananaModel(model) {
  return /^gemini-nano-banana/i.test(String(model || '').trim());
}

// Họ "Nano Banana" (gemini-*-flash-image*, gemini-*-image-preview) dùng generateContent; Imagen dùng predict.
export function isGeminiNativeImageModel(model) {
  return /^gemini-.*image/i.test(String(model || ''));
}

const GEMINI_BACKGROUNDS = new Set(['auto', 'transparent', 'opaque']);
const GEMINI_THINKING_LEVELS = new Set(['minimal', 'medium', 'high']);
const GEMINI_IMAGE_SIZES = new Set(['1K', '2K', '4K']);

export function resolveProviderImageRequestSpec(providerId, model, { dims, imageSize = '' }) {
  const isNanoBanana = providerId === 'gemini' && isGeminiNanoBananaModel(model);
  if (providerId === 'openai-compat') {
    const [reqW, reqH] = String(dims.openaiSize).split('x').map((n) => Number.parseInt(n, 10));
    return {
      design_width: dims.width,
      design_height: dims.height,
      requested_width: Number.isFinite(reqW) ? reqW : null,
      requested_height: Number.isFinite(reqH) ? reqH : null,
      requested_size: dims.openaiSize,
    };
  }
  if (providerId === 'pollinations' || providerId === 'fal') {
    return {
      design_width: dims.width,
      design_height: dims.height,
      requested_width: dims.width,
      requested_height: dims.height,
      requested_size: `${dims.width}x${dims.height}`,
    };
  }
  if (isNanoBanana) {
    return {
      design_width: dims.width,
      design_height: dims.height,
      requested_width: null,
      requested_height: null,
      requested_size: imageSize || '4K',
    };
  }
  // Gemini native generateContent, Imagen (:predict), and OpenRouter do not accept exact pixel dimensions in the request body.
  return {
    design_width: dims.width,
    design_height: dims.height,
    requested_width: null,
    requested_height: null,
    requested_size: null,
  };
}

export function buildImageProvenanceSettings({
  providerId,
  model,
  aspect,
  reqSpec,
  actualDims,
  isNanoBanana,
  background,
  imageSize,
  thinkingLevel,
  refCount,
  endpoint,
}) {
  return {
    provider: providerId,
    model,
    aspect,
    design_width: reqSpec.design_width,
    design_height: reqSpec.design_height,
    requested_width: reqSpec.requested_width,
    requested_height: reqSpec.requested_height,
    requested_size: reqSpec.requested_size,
    actual_width: actualDims?.width ?? null,
    actual_height: actualDims?.height ?? null,
    width: actualDims?.width ?? reqSpec.requested_width ?? null,
    height: actualDims?.height ?? reqSpec.requested_height ?? null,
    ...(isNanoBanana
      ? { background, image_size: imageSize || '4K', thinking_level: thinkingLevel, ref_count: refCount }
      : {}),
    endpoint: redactUrl(endpoint),
  };
}

export function resolveImageEndpoint(providerId, { prompt, model, dims, baseUrl }) {
  rejectCustomBaseUrlForOfficialProvider(providerId, baseUrl);
  if (providerId === 'pollinations') {
    const q = new URLSearchParams({
      width: String(dims.width),
      height: String(dims.height),
      model,
      nologo: 'true',
    });
    return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${q.toString()}`;
  }
  if (providerId === 'openai-compat') {
    const root = validateHttpBaseUrl(baseUrl || process.env.REELS_STUDIO_IMAGE_BASE_URL || 'https://api.openai.com/v1');
    return `${root}/images/generations`;
  }
  if (providerId === 'gemini') {
    const root = validateHttpBaseUrl('https://generativelanguage.googleapis.com/v1beta');
    if (isGeminiNanoBananaModel(model)) {
      return `${root}/interactions`;
    }
    return `${root}/models/${encodeURIComponent(model)}:${isGeminiNativeImageModel(model) ? 'generateContent' : 'predict'}`;
  }
  if (providerId === 'fal') {
    const root = validateHttpBaseUrl('https://fal.run');
    return `${root}/${model.replace(/^\/+/, '')}`;
  }
  if (providerId === 'openrouter') {
    const root = validateHttpBaseUrl('https://openrouter.ai/api/v1');
    return `${root}/chat/completions`;
  }
  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown image provider: "${providerId}"`);
}

function resolveVideoEndpoint(providerId, { model, baseUrl }) {
  rejectCustomBaseUrlForOfficialProvider(providerId, baseUrl);
  if (providerId === 'veo') {
    const root = validateHttpBaseUrl('https://generativelanguage.googleapis.com/v1beta');
    return `${root}/models/${encodeURIComponent(model)}:predictLongRunning`;
  }
  if (providerId === 'fal') {
    const root = validateHttpBaseUrl('https://queue.fal.run');
    return `${root}/${model.replace(/^\/+/, '')}`;
  }
  if (providerId === 'openrouter') {
    const root = validateHttpBaseUrl('https://openrouter.ai/api/v1');
    return `${root}/chat/completions`;
  }
  if (providerId === 'openai-compat') {
    const root = validateHttpBaseUrl(baseUrl || process.env.REELS_STUDIO_VIDEO_BASE_URL || 'https://api.openai.com/v1');
    return `${root}/videos/generations`;
  }
  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown video-ai provider: "${providerId}"`);
}

function resolveLipSyncModelAndEndpoint(providerId, rawModel, baseUrl) {
  rejectCustomBaseUrlForOfficialProvider(providerId, baseUrl);
  const modelKey = String(rawModel || 'omnihuman').trim();
  if (providerId === 'fal') {
    let resolvedSlug = LIPSYNC_CLOUD_MODELS[modelKey];
    if (!resolvedSlug && modelKey.startsWith('fal-ai/')) {
      resolvedSlug = modelKey;
    }
    if (!resolvedSlug) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Model lip-sync không hợp lệ cho fal: "${redactText(modelKey)}" (hỗ trợ: ${Object.keys(LIPSYNC_CLOUD_MODELS).join(', ')})`,
      );
    }
    const root = validateHttpBaseUrl('https://queue.fal.run');
    return {
      modelAlias: modelKey,
      resolvedModel: resolvedSlug,
      endpoint: `${root}/${resolvedSlug.replace(/^\/+/, '')}`,
    };
  }

  if (providerId === 'openai-compat') {
    const resolvedSlug = LIPSYNC_CLOUD_MODELS[modelKey] ? modelKey : modelKey;
    const root = validateHttpBaseUrl(baseUrl || process.env.REELS_STUDIO_VIDEO_BASE_URL || 'https://api.openai.com/v1');
    return {
      modelAlias: modelKey,
      resolvedModel: resolvedSlug,
      endpoint: `${root}/videos/lipsync`,
    };
  }

  return {
    modelAlias: 'studio-card-v1',
    resolvedModel: 'ffmpeg-presenter-studio-card',
    endpoint: null,
  };
}

function resolveProviderKey(p) {
  if (!p?.requires_key || !p.env_key) return null;
  return getKey(p.env_key) || (p.id === 'gemini' ? getKey('GOOGLE_API_KEY') : null);
}

function pickImageProvider(requested) {
  if (!requested || requested === 'auto') {
    for (const p of IMAGE_PROVIDERS) {
      if (p.requires_key && resolveProviderKey(p)) {
        return p;
      }
    }
    return IMAGE_PROVIDERS[0]; // free pollinations fallback
  }
  const found = IMAGE_PROVIDERS.find((p) => p.id === requested);
  if (!found) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown --provider "${requested}" (valid: auto, ${IMAGE_PROVIDERS.map((p) => p.id).join(', ')})`,
    );
  }
  return found;
}

async function safeFetchBuffer(url, init = {}, timeoutMs = 60_000, fetchImpl = fetch) {
  const safeUrl = redactUrl(url);
  const hasCredentialHeader = Boolean(
    init.headers && (init.headers.Authorization || init.headers['x-goog-api-key']),
  );
  let resp;
  try {
    resp = await fetchImpl(url, {
      ...(hasCredentialHeader ? { redirect: 'error' } : {}),
      ...init,
      headers: { 'User-Agent': 'ReelsStudio/4.1 (MIT)', ...(init.headers || {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `Network error calling ${safeUrl}: ${redactText(err?.message || String(err))}`,
      { exitCode: 1 },
    );
  }
  if (!resp || !resp.ok) {
    let bodySnippet = '';
    try {
      bodySnippet = redactText(await resp.text()).slice(0, 240);
    } catch {}
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `API HTTP ${resp?.status ?? 'error'} from ${safeUrl}${bodySnippet ? `: ${bodySnippet}` : ''}`,
      { exitCode: 1 },
    );
  }
  try {
    const ab = await resp.arrayBuffer();
    return {
      buffer: Buffer.from(ab),
      contentType: String(resp.headers?.get?.('content-type') || ''),
    };
  } catch (err) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `Response stream read failed for ${safeUrl}: ${redactText(err?.message || String(err))}`,
      { exitCode: 1 },
    );
  }
}

function extractInteractionImageBase64(json) {
  if (typeof json?.output_image?.data === 'string' && json.output_image.data.length > 0) {
    return json.output_image.data;
  }
  for (const step of json?.steps || []) {
    if (step?.type !== 'model_output') continue;
    for (const block of step.content || []) {
      if (block?.type === 'image' && typeof block?.data === 'string' && block.data.length > 0) {
        return block.data;
      }
    }
  }
  return null;
}

export function inspectImageBufferDims(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  // PNG: 8-byte signature + IHDR chunk (width BE @ 16, height BE @ 20)
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a &&
    buf.toString('ascii', 12, 16) === 'IHDR'
  ) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return width > 0 && height > 0 ? { format: 'png', width, height } : null;
  }
  // WebP: RIFF....WEBP
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { format: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      return { format: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
  }
  // JPEG: SOI (FF D8) + SOF0/SOF1/SOF2 markers (handles 0xFF fill bytes & standalone markers)
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      while (i < buf.length && buf[i] === 0xff) i++;
      if (i >= buf.length) break;
      const marker = buf[i++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (i + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(i);
      if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && i + 7 <= buf.length) {
        const height = buf.readUInt16BE(i + 3);
        const width = buf.readUInt16BE(i + 5);
        return width > 0 && height > 0 ? { format: 'jpeg', height, width } : null;
      }
      if (segLen < 2) break;
      i += segLen;
    }
  }
  return null;
}

export async function decodeImageResponse(
  providerId,
  endpoint,
  {
    prompt,
    model,
    dims,
    apiKey,
    aspect = '9:16',
    background = 'auto',
    imageSize = '4K',
    thinkingLevel = 'medium',
    refImages = [],
    fetchImpl = fetch,
  },
) {
  if (providerId === 'pollinations') {
    const res = await safeFetchBuffer(endpoint, { method: 'GET' }, 60_000, fetchImpl);
    return res.buffer;
  }

  assertAllowlistedCredentialHost(providerId, endpoint);
  const headers = { 'Content-Type': 'application/json' };
  let body;

  if (providerId === 'openai-compat') {
    headers.Authorization = `Bearer ${apiKey}`;
    body = JSON.stringify({ model, prompt, size: dims.openaiSize, response_format: 'b64_json' });
  } else if (providerId === 'gemini') {
    headers['x-goog-api-key'] = apiKey;
    const aspectRatio = aspect || (dims.width === dims.height ? '1:1' : dims.width < dims.height ? '9:16' : '16:9');
    if (isGeminiNanoBananaModel(model)) {
      const input = [];
      for (const ref of refImages) {
        input.push({ type: 'image', mime_type: ref.mime, data: ref.base64 });
      }
      input.push({ type: 'text', text: prompt });
      body = JSON.stringify({
        model,
        input,
        generation_config: { thinking_level: thinkingLevel },
        response_format: {
          type: 'image',
          background,
          mime_type: 'image/png',
          aspect_ratio: aspectRatio,
          image_size: imageSize,
        },
      });
    } else if (isGeminiNativeImageModel(model)) {
      body = JSON.stringify({
        contents: [{ parts: [{ text: `${prompt}\n\nAspect ratio ${aspectRatio}.` }] }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio } },
      });
    } else {
      body = JSON.stringify({
        instances: [{ prompt }],
        parameters: { sampleCount: 1, aspectRatio },
      });
    }
  } else if (providerId === 'fal') {
    headers.Authorization = `Key ${apiKey}`;
    body = JSON.stringify({ prompt, image_size: { width: dims.width, height: dims.height } });
  } else {
    headers.Authorization = `Bearer ${apiKey}`;
    body = JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], modalities: ['image', 'text'] });
  }

  const timeoutMs = providerId === 'gemini' && isGeminiNanoBananaModel(model) ? 300_000 : 90_000;
  const res = await safeFetchBuffer(endpoint, { method: 'POST', headers, body }, timeoutMs, fetchImpl);
  let json;
  try {
    json = JSON.parse(res.buffer.toString('utf8'));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, `Invalid JSON returned from ${redactUrl(endpoint)}`);
  }

  const b64 =
    extractInteractionImageBase64(json) ||
    json?.data?.[0]?.b64_json ||
    json?.predictions?.[0]?.bytesBase64Encoded ||
    json?.images?.[0]?.b64_json ||
    json?.candidates?.[0]?.content?.parts?.find((x) => x?.inlineData?.data)?.inlineData?.data ||
    null;
  if (typeof b64 === 'string' && b64.length > 0) {
    return Buffer.from(b64, 'base64');
  }

  const imgUrl =
    json?.data?.[0]?.url ||
    json?.images?.[0]?.url ||
    json?.choices?.[0]?.message?.images?.[0]?.image_url?.url ||
    null;
  if (typeof imgUrl === 'string' && imgUrl.startsWith('data:image/')) {
    const comma = imgUrl.indexOf(',');
    return Buffer.from(imgUrl.slice(comma + 1), 'base64');
  }
  if (typeof imgUrl === 'string' && /^https?:\/\//i.test(imgUrl)) {
    const dl = await safeFetchBuffer(imgUrl, { method: 'GET' }, 60_000, fetchImpl);
    return dl.buffer;
  }

  throw new ReelsStudioError(
    ERROR_CODES.NETWORK_OR_REMOTE,
    `Provider "${providerId}" response did not contain image bytes or URL`,
  );
}

function buildPresenterCardLayout(aspect, cleanAccent) {
  const ffAccent = `0x${cleanAccent.slice(1)}`;
  if (aspect === '16:9') {
    return {
      width: 1920,
      height: 1080,
      faceW: 960,
      faceH: 620,
      faceX: 480,
      faceY: 64,
      borderX: 476,
      borderY: 60,
      borderW: 968,
      borderH: 628,
      waveBoxX: 260,
      waveBoxY: 736,
      waveBoxW: 1400,
      waveBoxH: 264,
      waveW: 1344,
      waveH: 204,
      waveX: 288,
      waveY: 766,
      baseLineX: 288,
      baseLineY: 867,
      baseLineW: 1344,
      ffAccent,
    };
  }
  // Mặc định 9:16 (1080x1920): khung Presenter phía trên cân tâm, dải sóng âm showwaves phía dưới
  return {
    width: 1080,
    height: 1920,
    faceW: 920,
    faceH: 1120,
    faceX: 80,
    faceY: 140,
    borderX: 76,
    borderY: 136,
    borderW: 928,
    borderH: 1128,
    waveBoxX: 80,
    waveBoxY: 1340,
    waveBoxW: 920,
    waveBoxH: 360,
    waveW: 872,
    waveH: 260,
    waveX: 104,
    waveY: 1390,
    baseLineX: 104,
    baseLineY: 1519,
    baseLineW: 872,
    ffAccent,
  };
}

function buildLocalPresenterFilterGraph(layout, durationSec, fps = 30) {
  const durStr = durationSec.toFixed(3);
  const {
    width,
    height,
    faceW,
    faceH,
    faceX,
    faceY,
    borderX,
    borderY,
    borderW,
    borderH,
    waveBoxX,
    waveBoxY,
    waveBoxW,
    waveBoxH,
    waveW,
    waveH,
    waveX,
    waveY,
    baseLineX,
    baseLineY,
    baseLineW,
    ffAccent,
  } = layout;

  return [
    `color=c=0x0B1020:s=${width}x${height}:r=${fps}:d=${durStr},` +
      `drawbox=x=${borderX}:y=${borderY}:w=${borderW}:h=${borderH}:color=${ffAccent}@0.88:t=fill,` +
      `drawbox=x=${waveBoxX - 2}:y=${waveBoxY - 2}:w=${waveBoxW + 4}:h=${waveBoxH + 4}:color=${ffAccent}@0.38:t=fill,` +
      `drawbox=x=${waveBoxX}:y=${waveBoxY}:w=${waveBoxW}:h=${waveBoxH}:color=0x11182E@0.96:t=fill,` +
      `drawbox=x=${baseLineX}:y=${baseLineY}:w=${baseLineW}:h=2:color=${ffAccent}@0.28:t=fill[stage_bg]`,
    `[0:v]scale=${faceW}:${faceH}:force_original_aspect_ratio=increase:flags=lanczos,` +
      `crop=${faceW}:${faceH}:(iw-${faceW})/2:(ih-${faceH})/2,setsar=1,format=yuv420p[face_crop]`,
    `[stage_bg][face_crop]overlay=${faceX}:${faceY}:shortest=1[with_face]`,
    `[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit=2[a_wave][a_out]`,
    `[a_wave]showwaves=s=${waveW}x${waveH}:mode=cline:rate=${fps}:colors=${ffAccent}:scale=sqrt,format=rgba[waves]`,
    `[with_face][waves]overlay=${waveX}:${waveY}:shortest=1:format=auto,format=yuv420p[v_card]`,
  ];
}

function resolveUpscaleDimensions({ srcWidth, srcHeight, scaleFlag, targetFlag, isVideoOut }) {
  if (targetFlag !== undefined && targetFlag !== null && String(targetFlag).trim() !== '') {
    const rawTarget = String(targetFlag).trim();
    const m = rawTarget.match(/^(\d{2,5})x(\d{2,5})$/i);
    if (!m) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Giá trị --target không hợp lệ: "${redactText(rawTarget)}" (ví dụ: 1080x1920, 1920x1080, 2160x3840)`,
      );
    }
    const tw = Number.parseInt(m[1], 10);
    const th = Number.parseInt(m[2], 10);
    if (tw < 64 || th < 64 || tw > MAX_UPSCALE_DIM || th > MAX_UPSCALE_DIM) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Kích thước --target phải nằm trong khoảng 64..${MAX_UPSCALE_DIM} px mỗi chiều để bảo vệ RAM 8GB`,
      );
    }
    if (isVideoOut && (tw % 2 !== 0 || th % 2 !== 0)) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Kích thước --target cho video yuv420p phải là số chẵn: "${rawTarget}"`,
      );
    }
    return {
      targetWidth: tw,
      targetHeight: th,
      effectiveScale: Number((tw / srcWidth).toFixed(3)),
      useTargetBox: true,
    };
  }

  const scale = Number.parseFloat(String(scaleFlag ?? '2'));
  if (!Number.isFinite(scale) || scale < 1 || scale > 4) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--scale phải là số trong khoảng từ 1 đến 4');
  }
  let tw = Math.round(srcWidth * scale);
  let th = Math.round(srcHeight * scale);
  if (isVideoOut) {
    tw = Math.max(2, Math.round(tw / 2) * 2);
    th = Math.max(2, Math.round(th / 2) * 2);
  }
  if (tw > MAX_UPSCALE_DIM || th > MAX_UPSCALE_DIM) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Kích thước đích ${tw}x${th} vượt ngưỡng an toàn ${MAX_UPSCALE_DIM}px trên máy 8GB RAM`,
    );
  }
  return {
    targetWidth: tw,
    targetHeight: th,
    effectiveScale: scale,
    useTargetBox: false,
  };
}

function buildUpscaleVideoFilter({ mode, targetWidth, targetHeight, useTargetBox, hasCas }) {
  const scaleStage = useTargetBox
    ? `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`
    : `scale=${targetWidth}:${targetHeight}:flags=lanczos,setsar=1`;

  if (mode === 'anime4k-fast') {
    return `hqdn3d=1.5:1.5:3:3,${scaleStage},unsharp=5:5:1.1:3:3:0.4`;
  }
  if (mode === 'crisp-cas') {
    const sharpenStage = hasCas ? 'cas=0.55' : 'unsharp=5:5:0.65:3:3:0.2';
    return `hqdn3d=1.0:1.0:2:2,${scaleStage},${sharpenStage}`;
  }
  if (mode === 'cinema-denoise') {
    return `hqdn3d=3.2:2.6:6:4.5,eq=contrast=1.04:brightness=0.01:saturation=1.03,${scaleStage},unsharp=3:3:0.45:3:3:0.0`;
  }
  throw new ReelsStudioError(
    ERROR_CODES.INPUT_INVALID,
    `Chế độ --mode không hợp lệ: "${redactText(String(mode))}" (hỗ trợ: anime4k-fast, crisp-cas, cinema-denoise)`,
  );
}

function clampHookWords(text, maxWords = 8) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  return words.slice(0, maxWords).join(' ');
}

export function buildStoryboardData({ topic, concept = 'illustrated-explainer', scenes = 5, aspect = '9:16', lang = 'vi' }) {
  const cleanTopic = String(topic || '').trim();
  const isVi = lang === 'vi';
  const seedHash = crypto.createHash('sha256').update(`${cleanTopic}|${concept}|${scenes}|${aspect}|${lang}`).digest('hex').slice(0, 12);

  const characterSheet = {
    version: VERSION,
    seed: seedHash,
    concept,
    aspect,
    language: lang,
    protagonist: {
      name: isVi ? 'Host Chính' : 'Main Narrator',
      visual_anchor: 'clean modern editorial portrait, crisp rim lighting, expressive face, sharp focus',
      wardrobe: 'minimal matte charcoal jacket, neutral studio styling',
      palette: ['#0B1220', '#38BDF8', '#F8FAFC', '#F59E0B'],
      camera_lens: '35mm cinematic shallow depth-of-field',
      consistency_rules: [
        'Keep identical subject framing, palette, and lighting across all scenes',
        'Leave clean negative space in top 210px and bottom 400px for 9:16 UI safe-zones',
        'Zero embedded watermarks, zero logos, zero garbled text inside generated plates',
      ],
    },
  };

  const roles = ['hook', 'problem', 'insight', 'proof', 'cta'];
  const sceneDur = Math.max(2.5, Number((24 / scenes).toFixed(2)));
  const shortTopic = clampHookWords(cleanTopic, 4);

  const sceneList = [];
  for (let i = 0; i < scenes; i++) {
    const role = roles[Math.min(i, roles.length - 1)];
    const motion = CAMERA_MOTIONS[i % CAMERA_MOTIONS.length];
    const sfx = SFX_CUES[i % SFX_CUES.length];

    let narration;
    let onScreenHook;
    let visualBrief;

    if (role === 'hook') {
      narration = isVi
        ? `Đa số mọi người hiểu sai hoàn toàn về ${cleanTopic} — đây là lý do.`
        : `Most people get ${cleanTopic} completely wrong — here is why.`;
      onScreenHook = clampHookWords(isVi ? `Sự thật về ${shortTopic}` : `Truth about ${shortTopic}`, 8);
      visualBrief = `dramatic opening close-up illustrating "${cleanTopic}", bold contrast, clean top safe space`;
    } else if (role === 'problem') {
      narration = isVi
        ? `Khi làm theo cách cũ với ${cleanTopic}, bạn mất hàng giờ mà kết quả vẫn dậm chân tại chỗ.`
        : `Doing ${cleanTopic} the old way wastes hours while results stall.`;
      onScreenHook = clampHookWords(isVi ? `Sai lầm tốn nhiều giờ nhất` : `The mistake costing hours`, 8);
      visualBrief = `tense moody editorial frame showing friction around "${cleanTopic}", cool slate tones`;
    } else if (role === 'insight') {
      narration = isVi
        ? `Điểm xoay chuyển nằm ở hệ thống gọn 3 bước cho ${cleanTopic} thay vì làm thủ công.`
        : `The turning point is a tight 3-step system for ${cleanTopic} instead of manual work.`;
      onScreenHook = clampHookWords(isVi ? `Hệ thống 3 bước gọn` : `3-step repeatable system`, 8);
      visualBrief = `bright structured visual metaphor for "${cleanTopic}", crisp cyan accent light`;
    } else if (role === 'proof') {
      narration = isVi
        ? `Chỉ sau 1 tuần áp dụng ${cleanTopic}, tốc độ ra sản phẩm tăng gấp 3 lần rõ rệt.`
        : `Within one week of applying ${cleanTopic}, output speed triples visibly.`;
      onScreenHook = clampHookWords(isVi ? `Nhanh gấp 3 sau 7 ngày` : `3x faster in 7 days`, 8);
      visualBrief = `clean before-and-after momentum visual proving "${cleanTopic}", warm amber highlight`;
    } else {
      narration = isVi
        ? `Lưu video này và gửi ngay cho đồng đội đang cần giải bài toán ${cleanTopic}.`
        : `Save this and send it to a teammate solving ${cleanTopic} right now.`;
      onScreenHook = clampHookWords(isVi ? `Lưu & gửi cho đồng đội` : `Save & share with team`, 8);
      visualBrief = `confident closing hero frame for "${cleanTopic}", clean centered framing for CTA`;
    }

    sceneList.push({
      index: i + 1,
      role,
      duration_sec: sceneDur,
      narration,
      on_screen_hook: onScreenHook,
      image_prompt: `${visualBrief}; ${characterSheet.protagonist.visual_anchor}; ${characterSheet.protagonist.camera_lens}; aspect ${aspect}`,
      camera_motion: motion,
      sfx_cue: sfx,
    });
  }

  const storyboard = {
    version: VERSION,
    seed: seedHash,
    topic: cleanTopic,
    concept,
    aspect,
    language: lang,
    total_duration_sec: Number((sceneDur * scenes).toFixed(2)),
    zero_watermark: ZERO_WATERMARK,
    scenes: sceneList,
  };

  return { storyboard, characterSheet };
}

export default {
  name: 'ai-gen',
  version: '4.1.0',
  provides: ['ai-gen'],
  needs: ['media'],

  register(api) {
    api.registerService('ai-gen', {
      IMAGE_PROVIDERS,
      VIDEO_PROVIDERS,
      VIDEO_MODEL_PRESETS_2026,
      LIPSYNC_PROVIDERS,
      UPSCALE_MODES,
      buildStoryboardData,
    });

    api.registerCommand({
      name: 'models',
      summary: 'Danh mục model AI 2026 (Veo 3.1, Kling O3, Vidu Q3, Seedance 2.0, OmniHuman), image, lip-sync & upscale',
      usage: 'reels-studio models [ls] [--category all|video-2026|image|video|lip-sync|upscale]',
      async run({ args, flags }) {
        const action = args[0] || 'ls';
        if (action !== 'ls') {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown models subcommand: "${action}" (use ls)`);
        }
        const category = String(flags.category || 'all').toLowerCase();
        const presets2026 = VIDEO_MODEL_PRESETS_2026.map((m) => ({
          ...m,
          key_configured: Boolean(m.env_key && getKey(m.env_key)),
        }));
        const imageProviders = IMAGE_PROVIDERS.map((p) => ({
          ...p,
          key_configured: p.requires_key ? Boolean(resolveProviderKey(p)) : true,
        }));
        const videoProviders = VIDEO_PROVIDERS.map((p) => ({
          ...p,
          key_configured: Boolean(p.env_key && getKey(p.env_key)),
        }));
        const lipsyncProviders = LIPSYNC_PROVIDERS.map((p) => ({
          ...p,
          key_configured: p.requires_key ? Boolean(p.env_key && getKey(p.env_key)) : true,
        }));

        return {
          action: 'ls',
          category,
          zero_paywall: ZERO_PAYWALL,
          zero_watermark: ZERO_WATERMARK,
          VIDEO_MODEL_PRESETS_2026: presets2026,
          video_presets_2026: presets2026,
          image_providers: imageProviders,
          video_providers: videoProviders,
          lipsync_providers: lipsyncProviders,
          upscale_modes: UPSCALE_MODES,
        };
      },
    });

    api.registerCommand({
      name: 'image',
      summary: 'Multi-model AI image hub (ls | create via pollinations, openai-compat, gemini / gemini-nano-banana-3, fal, openrouter)',
      usage: 'reels-studio image [ls | create --prompt "<text>" --out <file.png|jpg|webp> [--provider auto|...] [--model <id>] [--aspect 9:16|16:9|1:1] [--background auto|transparent|opaque] [--thinking minimal|medium|high] [--size 1K|2K|4K] [--ref <img.png>] [--base-url <url>] [--dry-run]]',
      async run({ args, flags }) {
        const action = args[0] || 'ls';

        if (action === 'ls') {
          return {
            action: 'ls',
            zero_paywall: ZERO_PAYWALL,
            providers: IMAGE_PROVIDERS.map((p) => ({
              ...p,
              key_configured: p.requires_key ? Boolean(resolveProviderKey(p)) : true,
            })),
          };
        }

        if (action === 'create') {
          const prompt = String(flags.prompt || '').trim();
          const outArg = flags.out ? String(flags.out) : '';
          if (!prompt) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--prompt "<text>" is required');
          if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.png|jpg> is required');
          if (!/\.(png|jpg|jpeg|webp)$/i.test(outArg)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out must end in .png, .jpg, .jpeg, or .webp');
          }

          const aspect = String(flags.aspect || '9:16');
          const dims = ASPECT_DIMS[aspect];
          if (!dims) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --aspect "${aspect}" (use 9:16, 16:9, or 1:1)`);
          }

          const provider = pickImageProvider(flags.provider ? String(flags.provider) : 'auto');
          const model = String(flags.model || provider.default_model);
          const isNanoBanana = provider.id === 'gemini' && isGeminiNanoBananaModel(model);
          const nanoOnlyFlags = ['background', 'thinking', 'size', 'ref'].filter((k) => flags[k] !== undefined);
          if (!isNanoBanana && nanoOnlyFlags.length > 0) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Option(s) ${nanoOnlyFlags.map((k) => `--${k}`).join(', ')} are only supported for --provider gemini --model gemini-nano-banana-* (got provider="${provider.id}", model="${model}")`,
            );
          }
          const background = String(flags.background || 'auto').toLowerCase();
          if (flags.background !== undefined && !GEMINI_BACKGROUNDS.has(background)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --background "${background}" (use auto, transparent, or opaque)`);
          }
          const thinkingLevel = String(flags.thinking || 'medium').toLowerCase();
          if (flags.thinking !== undefined && !GEMINI_THINKING_LEVELS.has(thinkingLevel)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --thinking "${thinkingLevel}" (use minimal, medium, or high)`);
          }
          const imageSize = String(flags.size || (isNanoBanana ? '4K' : '')).toUpperCase();
          if (flags.size !== undefined && !GEMINI_IMAGE_SIZES.has(imageSize)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --size "${flags.size}" (use 1K, 2K, or 4K)`);
          }

          const refListRaw = flags.ref !== undefined
            ? (Array.isArray(flags.ref) ? flags.ref : [flags.ref]).map(String)
            : [];
          const refInfos = refListRaw.map((rp) => inspectSafeLocalFile(rp, 'Reference image (--ref)', IMAGE_EXT_RE, MAX_REF_IMAGE_BYTES));
          const refSources = refInfos.map((info) => info.absPath);

          const reqSpec = resolveProviderImageRequestSpec(provider.id, model, { dims, imageSize });

          const baseUrl = flags['base-url'] ? String(flags['base-url']) : undefined;
          const endpoint = resolveImageEndpoint(provider.id, { prompt, model, dims, baseUrl });
          const apiKey = provider.env_key
            ? (getKey(provider.env_key) || (provider.id === 'gemini' ? getKey('GOOGLE_API_KEY') : null))
            : null;

          const absOut = guardNotOverwriteSource(outArg, refSources);
          const provPath = `${absOut}.provenance.json`;
          guardNotOverwriteSource(provPath, [...refSources, absOut]);

          if (flags['dry-run']) {
            return {
              action: 'create',
              dry_run: true,
              provider: provider.id,
              model,
              aspect,
              width: dims.width,
              height: dims.height,
              design_width: reqSpec.design_width,
              design_height: reqSpec.design_height,
              requested_width: reqSpec.requested_width,
              requested_height: reqSpec.requested_height,
              requested_size: reqSpec.requested_size,
              ...(isNanoBanana
                ? {
                    background,
                    image_size: imageSize || '4K',
                    thinking_level: thinkingLevel,
                    ref_count: refInfos.length,
                  }
                : {}),
              endpoint: redactUrl(endpoint),
              requires_key: provider.requires_key,
              key_configured: provider.requires_key ? Boolean(apiKey) : true,
              out: absOut,
              watermark: false,
            };
          }

          if (provider.requires_key && !apiKey) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Missing required API key "${provider.env_key}" for provider "${provider.id}"`,
              {
                exitCode: 2,
                hint: `Set via REELS_STUDIO_KEY_VALUE="..." reels-studio keys set ${provider.env_key}, or use free --provider pollinations.`,
              },
            );
          }

          const refImages = refInfos.map((info) => ({
            mime: info.mime,
            base64: encodeLocalFileToDataUri(info).base64,
          }));
          const imgBytes = await decodeImageResponse(provider.id, endpoint, {
            prompt,
            model,
            dims,
            apiKey,
            aspect,
            background,
            imageSize: imageSize || '4K',
            thinkingLevel,
            refImages,
          });
          if (!imgBytes || imgBytes.byteLength === 0) {
            throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, 'Image provider returned empty bytes');
          }
          const actualDims = inspectImageBufferDims(imgBytes);
          const provSettings = buildImageProvenanceSettings({
            providerId: provider.id,
            model,
            aspect,
            reqSpec,
            actualDims,
            isNanoBanana,
            background,
            imageSize: imageSize || '4K',
            thinkingLevel,
            refCount: refInfos.length,
            endpoint,
          });

          await withSafeTempDir('reels-studio-img', async (tmpDir) => {
            const stagedImg = path.join(tmpDir, `staged_image${path.extname(absOut).toLowerCase()}`);
            const stagedProv = path.join(tmpDir, 'provenance.json');
            try {
              fs.writeFileSync(stagedImg, imgBytes);
            } catch (err) {
              throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Failed to stage image: ${err.message}`);
            }
            const provPayload = {
              reels_studio_version: VERSION,
              license: 'MIT',
              zero_watermark: ZERO_WATERMARK,
              zero_paywall: ZERO_PAYWALL,
              created_at: new Date().toISOString(),
              command: 'image create',
              output: absOut,
              output_sha256: sha256File(stagedImg),
              settings: provSettings,
            };
            fs.writeFileSync(stagedProv, `${JSON.stringify(provPayload, null, 2)}\n`, 'utf8');
            publishTransaction([
              { stagedPath: stagedImg, destPath: absOut, sources: [...refSources, provPath] },
              { stagedPath: stagedProv, destPath: provPath, sources: [...refSources, absOut] },
            ]);
          });

          return {
            action: 'create',
            ...provSettings,
            out: absOut,
            provenance: provPath,
            bytes: imgBytes.byteLength,
            watermark: false,
          };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown image subcommand: "${action}" (use ls or create)`,
        );
      },
    });

    api.registerCommand({
      name: 'video-ai',
      summary: 'Multi-model AI video hub (ls | create via veo, fal, openrouter, openai-compat + 2026 presets veo-3.1, kling-o3, vidu-q3, seedance-2.0)',
      usage: 'reels-studio video-ai [ls | create --prompt "<text>" --out <file.mp4> [--preset veo-3.1|kling-o3|vidu-q3|seedance-2.0] [--ref-image <img.png|jpg|url>] [--provider veo|fal|openrouter|openai-compat] [--model <id>] [--duration 5] [--aspect 9:16|16:9|1:1] [--image <ref.png>] [--base-url <url>] [--dry-run]]',
      async run({ args, flags }) {
        const hasCreateFlags = Boolean(
          flags.prompt ||
            flags.out ||
            flags.preset ||
            flags['ref-image'] ||
            flags.image ||
            flags['dry-run'],
        );
        const action = args[0] || (hasCreateFlags ? 'create' : 'ls');

        if (action === 'ls') {
          return {
            action: 'ls',
            zero_paywall: ZERO_PAYWALL,
            providers: VIDEO_PROVIDERS.map((p) => ({
              ...p,
              key_configured: Boolean(p.env_key && getKey(p.env_key)),
            })),
            presets_2026: VIDEO_MODEL_PRESETS_2026.map((m) => ({
              ...m,
              key_configured: Boolean(m.env_key && getKey(m.env_key)),
            })),
          };
        }

        if (action === 'create') {
          let presetObj = null;
          if (flags.preset !== undefined && flags.preset !== null && String(flags.preset).trim() !== '') {
            const presetId = String(flags.preset).trim();
            presetObj = VIDEO_MODEL_PRESETS_2026.find((m) => m.id === presetId) || null;
            if (!presetObj) {
              throw new ReelsStudioError(
                ERROR_CODES.INPUT_INVALID,
                `Unknown video-ai --preset "${redactText(presetId)}" (valid: ${VIDEO_MODEL_PRESETS_2026.map((m) => m.id).join(', ')})`,
              );
            }
          }

          const rawPrompt = String(flags.prompt || '').trim();
          const prompt = rawPrompt || (flags['dry-run'] && presetObj ? 'Cinematic reference-guided motion shot' : '');
          const outArg = flags.out ? String(flags.out) : '';
          if (!prompt) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--prompt "<text>" is required');
          if (!outArg && !(flags['dry-run'] && presetObj)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.mp4> is required');
          }
          if (outArg && !/\.mp4$/i.test(outArg)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out must end in .mp4');
          }

          const providerId = flags.provider
            ? String(flags.provider)
            : (presetObj ? presetObj.provider : 'veo');
          const provider = VIDEO_PROVIDERS.find((p) => p.id === providerId);
          if (!provider) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown video-ai --provider "${providerId}" (valid: ${VIDEO_PROVIDERS.map((p) => p.id).join(', ')})`,
            );
          }

          const duration = Number.parseFloat(String(flags.duration ?? '5'));
          if (!Number.isFinite(duration) || duration <= 0 || duration > 30) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--duration must be > 0 and <= 30 seconds');
          }

          const aspect = String(flags.aspect || '9:16');
          const dims = ASPECT_DIMS[aspect];
          if (!dims) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --aspect "${aspect}"`);
          }

          const sources = [];
          let refImageDisplay = null;
          let refImageMode = 'none';
          let localRefInfo = null;
          let remoteRefUrl = null;

          const rawRefInput = flags['ref-image'] !== undefined
            ? String(flags['ref-image']).trim()
            : (flags.image !== undefined ? String(flags.image).trim() : '');

          if (rawRefInput) {
            if (HTTP_URL_RE.test(rawRefInput)) {
              remoteRefUrl = validateHttpBaseUrl(rawRefInput, '--ref-image');
              refImageDisplay = redactUrl(remoteRefUrl);
              refImageMode = 'remote_url';
            } else {
              localRefInfo = inspectSafeLocalFile(
                rawRefInput,
                'Reference image',
                IMAGE_EXT_RE,
                MAX_REF_IMAGE_BYTES,
              );
              refImageDisplay = localRefInfo.absPath;
              refImageMode = 'local_data_uri';
              sources.push(localRefInfo.absPath);
            }
          }

          // Nếu không truyền --preset thì giữ nguyên 100% default cũ của VIDEO_PROVIDERS
          const model = flags.model
            ? String(flags.model)
            : (presetObj ? presetObj.model : provider.default_model);
          const baseUrl = flags['base-url'] ? String(flags['base-url']) : undefined;
          const endpoint = resolveVideoEndpoint(provider.id, { model, baseUrl });
          const apiKey = provider.env_key ? getKey(provider.env_key) : null;

          let absOut = null;
          let provPath = null;
          if (outArg) {
            absOut = guardNotOverwriteSource(outArg, sources);
            provPath = `${absOut}.provenance.json`;
            guardNotOverwriteSource(provPath, [...sources, absOut]);
          }

          if (flags['dry-run']) {
            return {
              action: 'create',
              dry_run: true,
              ...(presetObj ? { preset: presetObj.id } : {}),
              provider: provider.id,
              model,
              duration,
              aspect,
              width: dims.width,
              height: dims.height,
              reference_image: refImageDisplay,
              ref_image_mode: refImageMode,
              ...(localRefInfo
                ? { ref_image_mime: localRefInfo.mime, ref_image_bytes: localRefInfo.size }
                : {}),
              endpoint: redactUrl(endpoint),
              requires_key: true,
              key_configured: Boolean(apiKey),
              out: absOut,
              watermark: false,
            };
          }

          if (!apiKey) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Missing required API key "${provider.env_key}" for video-ai provider "${provider.id}"`,
              {
                exitCode: 2,
                hint: `Set via REELS_STUDIO_KEY_VALUE="..." reels-studio keys set ${provider.env_key}.`,
              },
            );
          }

          assertAllowlistedCredentialHost(provider.id, endpoint);
          const headers = { 'Content-Type': 'application/json' };
          if (provider.id === 'veo') headers['x-goog-api-key'] = apiKey;
          else if (provider.id === 'fal') headers.Authorization = `Key ${apiKey}`;
          else headers.Authorization = `Bearer ${apiKey}`;

          let encodedRef = null;
          if (localRefInfo) {
            encodedRef = encodeLocalFileToDataUri(localRefInfo);
          }
          const resolvedRefUri = encodedRef ? encodedRef.dataUri : remoteRefUrl;

          let payload;
          if (provider.id === 'fal') {
            payload = {
              prompt,
              duration: String(duration),
              aspect_ratio: aspect,
              ...(resolvedRefUri
                ? {
                    image_url: resolvedRefUri,
                    ...(model.includes('reference-to-video')
                      ? { reference_image_urls: [resolvedRefUri] }
                      : {}),
                  }
                : {}),
            };
          } else if (provider.id === 'veo') {
            payload = {
              model,
              prompt,
              duration,
              aspect_ratio: aspect,
              ...(encodedRef
                ? {
                    image_base64: encodedRef.base64,
                    image_data_uri: encodedRef.dataUri,
                    image: { bytesBase64Encoded: encodedRef.base64, mimeType: localRefInfo.mime },
                  }
                : {}),
              ...(remoteRefUrl ? { image_url: remoteRefUrl } : {}),
            };
          } else {
            payload = {
              model,
              prompt,
              duration,
              aspect_ratio: aspect,
              ...(encodedRef ? { image_base64: encodedRef.base64, image_url: encodedRef.dataUri } : {}),
              ...(remoteRefUrl ? { image_url: remoteRefUrl } : {}),
            };
          }

          const res = await safeFetchBuffer(endpoint, { method: 'POST', headers, body: JSON.stringify(payload) }, 90_000);
          let parsed;
          try {
            parsed = JSON.parse(res.buffer.toString('utf8'));
          } catch {
            throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, `Invalid JSON returned from ${redactUrl(endpoint)}`);
          }

          const videoUrl = parsed?.video?.url || parsed?.data?.[0]?.url || parsed?.url || null;
          if (!videoUrl || !/^https?:\/\//i.test(videoUrl)) {
            throw new ReelsStudioError(
              ERROR_CODES.NETWORK_OR_REMOTE,
              `Provider "${provider.id}" did not return a downloadable video URL (async job may still be queued)`,
              { exitCode: 1 },
            );
          }

          const dl = await safeFetchBuffer(videoUrl, { method: 'GET' }, 120_000);
          await withSafeTempDir('reels-studio-vidai', async (tmpDir) => {
            const stagedVid = path.join(tmpDir, 'staged_video.mp4');
            const stagedProv = path.join(tmpDir, 'provenance.json');
            fs.writeFileSync(stagedVid, dl.buffer);
            fs.writeFileSync(
              stagedProv,
              `${JSON.stringify({
                reels_studio_version: VERSION,
                license: 'MIT',
                zero_watermark: ZERO_WATERMARK,
                zero_paywall: ZERO_PAYWALL,
                created_at: new Date().toISOString(),
                command: 'video-ai create',
                output: absOut,
                output_sha256: sha256File(stagedVid),
                settings: {
                  ...(presetObj ? { preset: presetObj.id } : {}),
                  provider: provider.id,
                  model,
                  duration,
                  aspect,
                  ref_image_mode: refImageMode,
                  endpoint: redactUrl(endpoint),
                },
              }, null, 2)}\n`,
              'utf8',
            );
            publishTransaction([
              { stagedPath: stagedVid, destPath: absOut, sources: [...sources, provPath] },
              { stagedPath: stagedProv, destPath: provPath, sources: [...sources, absOut] },
            ]);
          });

          return {
            action: 'create',
            ...(presetObj ? { preset: presetObj.id } : {}),
            provider: provider.id,
            model,
            duration,
            aspect,
            ref_image_mode: refImageMode,
            out: absOut,
            provenance: provPath,
            watermark: false,
          };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown video-ai subcommand: "${action}" (use ls or create)`,
        );
      },
    });

    api.registerCommand({
      name: 'lip-sync',
      summary: 'Đồng bộ diễn giả AI từ ảnh/video + giọng đọc (offline AI Presenter Studio Card nhẹ RAM 8GB hoặc Cloud OmniHuman/Kling)',
      usage: 'reels-studio lip-sync --face <anh-hoac-video> --audio <giong-doc.wav|mp3> --out <out.mp4> [--provider local-card|fal|openai-compat] [--model omnihuman|kling-lipsync|sync-so] [--aspect 9:16|16:9] [--title "..."] [--accent "#6366f1"] [--base-url <url>] [--dry-run]',
      async run({ args, flags }) {
        if (args[0] === 'ls') {
          return {
            action: 'ls',
            zero_paywall: ZERO_PAYWALL,
            zero_watermark: ZERO_WATERMARK,
            providers: LIPSYNC_PROVIDERS.map((p) => ({
              ...p,
              key_configured: p.requires_key ? Boolean(p.env_key && getKey(p.env_key)) : true,
            })),
            cloud_models: Object.entries(LIPSYNC_CLOUD_MODELS).map(([alias, slug]) => ({
              id: alias,
              fal_model: slug,
            })),
          };
        }

        const providerId = String(flags.provider || 'local-card').trim();
        const provider = LIPSYNC_PROVIDERS.find((p) => p.id === providerId);
        if (!provider) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Giá trị --provider không hợp lệ: "${redactText(providerId)}" (hỗ trợ: ${LIPSYNC_PROVIDERS.map((p) => p.id).join(', ')})`,
          );
        }

        const rawFace = flags.face !== undefined ? String(flags.face).trim() : '';
        const rawAudio = flags.audio !== undefined ? String(flags.audio).trim() : '';
        const outArg = flags.out !== undefined ? String(flags.out).trim() : '';

        if (!rawFace) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--face <anh-hoac-video> là bắt buộc');
        if (!rawAudio) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--audio <giong-doc.wav|mp3> là bắt buộc');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> là bắt buộc');
        if (!/\.mp4$/i.test(outArg)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out phải có phần mở rộng .mp4');
        }

        const aspect = String(flags.aspect || '9:16').trim();
        const dims = LIPSYNC_ASPECT_DIMS[aspect];
        if (!dims) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Tỉ lệ --aspect "${redactText(aspect)}" không được hỗ trợ cho lip-sync (chọn 9:16 hoặc 16:9)`,
          );
        }

        const cleanAccent = normalizeHexAccent(flags.accent ?? '#6366f1', '--accent');
        const cleanTitle = flags.title !== undefined && flags.title !== null ? String(flags.title).trim() : '';
        const baseUrl = flags['base-url'] ? String(flags['base-url']).trim() : undefined;

        const sources = [];
        let localFaceInfo = null;
        let remoteFaceUrl = null;
        if (HTTP_URL_RE.test(rawFace)) {
          if (providerId === 'local-card') {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              'Chế độ offline --provider local-card yêu cầu tệp --face có sẵn trên máy (không dùng URL từ xa)',
            );
          }
          remoteFaceUrl = validateHttpBaseUrl(rawFace, '--face');
        } else {
          localFaceInfo = inspectSafeLocalFile(rawFace, 'Tệp gương mặt (--face)', FACE_MEDIA_EXT_RE, MAX_LIPSYNC_MEDIA_BYTES);
          sources.push(localFaceInfo.absPath);
        }

        let localAudioInfo = null;
        let remoteAudioUrl = null;
        if (HTTP_URL_RE.test(rawAudio)) {
          if (providerId === 'local-card') {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              'Chế độ offline --provider local-card yêu cầu tệp --audio có sẵn trên máy (không dùng URL từ xa)',
            );
          }
          remoteAudioUrl = validateHttpBaseUrl(rawAudio, '--audio');
        } else {
          localAudioInfo = inspectSafeLocalFile(rawAudio, 'Tệp giọng đọc (--audio)', AUDIO_MEDIA_EXT_RE, MAX_LIPSYNC_MEDIA_BYTES);
          sources.push(localAudioInfo.absPath);
        }

        const absOut = guardNotOverwriteSource(outArg, sources);
        const { modelAlias, resolvedModel, endpoint } = resolveLipSyncModelAndEndpoint(
          providerId,
          flags.model,
          baseUrl,
        );

        // Nhánh Cloud: fal hoặc openai-compat
        if (providerId === 'fal' || providerId === 'openai-compat') {
          const apiKey = provider.env_key ? getKey(provider.env_key) : null;
          const faceMode = remoteFaceUrl ? 'remote_url' : 'local_data_uri';
          const audioMode = remoteAudioUrl ? 'remote_url' : 'local_data_uri';
          const isVideoFace = localFaceInfo ? VIDEO_EXT_RE.test(localFaceInfo.ext) : VIDEO_EXT_RE.test(remoteFaceUrl || '');

          if (flags['dry-run']) {
            return {
              action: 'lip-sync',
              dry_run: true,
              provider: providerId,
              model: modelAlias,
              resolved_model: resolvedModel,
              endpoint: redactUrl(endpoint),
              aspect,
              width: dims.width,
              height: dims.height,
              face: remoteFaceUrl ? redactUrl(remoteFaceUrl) : localFaceInfo.absPath,
              face_mode: faceMode,
              audio: remoteAudioUrl ? redactUrl(remoteAudioUrl) : localAudioInfo.absPath,
              audio_mode: audioMode,
              title: cleanTitle || null,
              accent: cleanAccent,
              requires_key: true,
              key_configured: Boolean(apiKey),
              request: {
                method: 'POST',
                endpoint: redactUrl(endpoint),
                headers: providerId === 'fal'
                  ? { 'Content-Type': 'application/json', Authorization: 'Key [REDACTED]' }
                  : { 'Content-Type': 'application/json', Authorization: 'Bearer [REDACTED]' },
                payload_preview: providerId === 'fal'
                  ? {
                      ...(isVideoFace ? { video_url: `[${faceMode}]` } : { image_url: `[${faceMode}]` }),
                      audio_url: `[${audioMode}]`,
                      aspect_ratio: aspect,
                    }
                  : {
                      model: resolvedModel,
                      face_url: `[${faceMode}]`,
                      audio_url: `[${audioMode}]`,
                      aspect_ratio: aspect,
                      ...(cleanTitle ? { title: cleanTitle } : {}),
                    },
              },
              out: absOut,
              zero_watermark: ZERO_WATERMARK,
              zero_paywall: ZERO_PAYWALL,
              watermark: false,
            };
          }

          if (!apiKey) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Thiếu khóa API "${provider.env_key}" cho lip-sync provider "${providerId}"`,
              {
                exitCode: 2,
                hint: `Cấu hình qua REELS_STUDIO_KEY_VALUE="..." reels-studio keys set ${provider.env_key}, hoặc dùng miễn phí 100% offline --provider local-card.`,
              },
            );
          }

          const faceUri = localFaceInfo ? encodeLocalFileToDataUri(localFaceInfo).dataUri : remoteFaceUrl;
          const audioUri = localAudioInfo ? encodeLocalFileToDataUri(localAudioInfo).dataUri : remoteAudioUrl;

          assertAllowlistedCredentialHost(providerId, endpoint);
          const headers = {
            'Content-Type': 'application/json',
            Authorization: providerId === 'fal' ? `Key ${apiKey}` : `Bearer ${apiKey}`,
          };

          let payload;
          if (providerId === 'fal') {
            if (resolvedModel.includes('omnihuman')) {
              payload = {
                image_url: faceUri,
                ...(isVideoFace ? { video_url: faceUri } : {}),
                audio_url: audioUri,
                aspect_ratio: aspect,
              };
            } else {
              payload = {
                video_url: faceUri,
                image_url: faceUri,
                audio_url: audioUri,
                aspect_ratio: aspect,
              };
            }
          } else {
            payload = {
              model: resolvedModel,
              face_url: faceUri,
              audio_url: audioUri,
              aspect_ratio: aspect,
              ...(cleanTitle ? { title: cleanTitle } : {}),
            };
          }

          const res = await safeFetchBuffer(
            endpoint,
            { method: 'POST', headers, body: JSON.stringify(payload) },
            120_000,
          );
          let parsed;
          try {
            parsed = JSON.parse(res.buffer.toString('utf8'));
          } catch {
            throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, `Phản hồi JSON không hợp lệ từ ${redactUrl(endpoint)}`);
          }

          const videoUrl =
            parsed?.video?.url ||
            parsed?.output?.video_url ||
            parsed?.data?.[0]?.url ||
            parsed?.url ||
            null;
          if (!videoUrl || !HTTP_URL_RE.test(videoUrl)) {
            throw new ReelsStudioError(
              ERROR_CODES.NETWORK_OR_REMOTE,
              `Provider "${providerId}" chưa trả về URL video tải được (tác vụ hàng đợi có thể vẫn đang xử lý)`,
              { exitCode: 1 },
            );
          }

          const dl = await safeFetchBuffer(videoUrl, { method: 'GET' }, 150_000);
          if (!dl.buffer || dl.buffer.byteLength === 0) {
            throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, 'Tệp MP4 tải về từ dịch vụ lip-sync rỗng');
          }

          let outSha256 = null;
          await withSafeTempDir('reels-studio-lipsync-cloud', async (tmpDir) => {
            const stagedMp4 = path.join(tmpDir, 'lipsync-cloud.mp4');
            fs.writeFileSync(stagedMp4, dl.buffer);
            publishStagedFile(stagedMp4, absOut, { sources });
            outSha256 = sha256File(absOut);
          });

          return {
            action: 'lip-sync',
            provider: providerId,
            model: modelAlias,
            resolved_model: resolvedModel,
            endpoint: redactUrl(endpoint),
            aspect,
            width: dims.width,
            height: dims.height,
            out: absOut,
            bytes: dl.buffer.byteLength,
            sha256: outSha256,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
            watermark: false,
          };
        }

        // Nhánh Offline nhẹ RAM 8GB: --provider local-card (AI Presenter Studio Card + FFmpeg showwaves, 0 elip miệng giả)
        const layout = buildPresenterCardLayout(aspect, cleanAccent);
        const isImageFace = IMAGE_EXT_RE.test(localFaceInfo.ext);
        const fps = 30;

        if (flags['dry-run']) {
          const previewFilters = buildLocalPresenterFilterGraph(layout, 3.0, fps);
          return {
            action: 'lip-sync',
            dry_run: true,
            provider: 'local-card',
            model: modelAlias,
            resolved_model: resolvedModel,
            aspect,
            width: layout.width,
            height: layout.height,
            face: localFaceInfo.absPath,
            face_type: isImageFace ? 'image' : 'video',
            audio: localAudioInfo.absPath,
            title: cleanTitle || null,
            accent: cleanAccent,
            audio_codec: 'aac',
            audio_sample_rate: 48000,
            audio_channels: 2,
            pix_fmt: 'yuv420p',
            requires_key: false,
            key_configured: true,
            filter_preview: previewFilters.join(';'),
            out: absOut,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
            watermark: false,
          };
        }

        const audioProbe = await probeMedia(localAudioInfo.absPath);
        if (!audioProbe.audioStream) {
          throw new ReelsStudioError(
            ERROR_CODES.SOURCE_INVALID,
            `Tệp --audio không chứa luồng âm thanh hợp lệ: ${redactText(rawAudio)}`,
          );
        }
        const durationSec = Number(Math.max(0.25, audioProbe.audioDuration || audioProbe.duration || 1.5).toFixed(3));
        const durStr = durationSec.toFixed(3);

        let outSha256 = null;
        await withSafeTempDir('reels-studio-lipsync-card', async (tmpDir) => {
          const stagedMp4 = path.join(tmpDir, 'presenter-card.mp4');
          const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error'];

          if (isImageFace) {
            ffArgs.push('-loop', '1', '-framerate', String(fps), '-t', durStr, '-i', localFaceInfo.absPath);
          } else {
            ffArgs.push('-stream_loop', '-1', '-t', durStr, '-i', localFaceInfo.absPath);
          }
          ffArgs.push('-t', durStr, '-i', localAudioInfo.absPath);

          const filterParts = buildLocalPresenterFilterGraph(layout, durationSec, fps);
          let finalVideoTag = 'v_card';

          if (cleanTitle) {
            const assText = buildAssContent([], {
              width: layout.width,
              height: layout.height,
              style: 'clean',
              position: 'bottom_safe',
              title: cleanTitle,
              titleDuration: durationSec,
            });
            const assPath = path.join(tmpDir, 'presenter-title.ass');
            fs.writeFileSync(assPath, assText, 'utf8');
            const burned = appendSubtitleBurnFilter({
              assPath,
              escapeFilterPath: escapeFfmpegFilterPath,
              ffArgs,
              vFilters: filterParts,
              curV: finalVideoTag,
              outTag: 'v_titled',
              width: layout.width,
              height: layout.height,
              duration: durationSec,
              tmpDir,
              accentColor: cleanAccent,
            });
            finalVideoTag = burned.outTag;
          }

          ffArgs.push(
            '-filter_complex',
            filterParts.join(';'),
            '-map',
            `[${finalVideoTag}]`,
            '-map',
            '[a_out]',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '20',
            '-pix_fmt',
            'yuv420p',
            '-r',
            String(fps),
            '-c:a',
            'aac',
            '-ar',
            '48000',
            '-ac',
            '2',
            '-b:a',
            '192k',
            '-movflags',
            '+faststart',
            '-t',
            durStr,
            stagedMp4,
          );

          await runCmd('ffmpeg', ffArgs, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });
          if (!fs.existsSync(stagedMp4) || fs.statSync(stagedMp4).size === 0) {
            throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'FFmpeg không tạo được tệp MP4 cho AI Presenter Studio Card');
          }
          publishStagedFile(stagedMp4, absOut, { sources });
          outSha256 = sha256File(absOut);
        });

        return {
          action: 'lip-sync',
          provider: 'local-card',
          model: modelAlias,
          resolved_model: resolvedModel,
          aspect,
          width: layout.width,
          height: layout.height,
          duration_sec: durationSec,
          face: localFaceInfo.absPath,
          audio: localAudioInfo.absPath,
          title: cleanTitle || null,
          accent: cleanAccent,
          audio_codec: 'aac',
          audio_sample_rate: 48000,
          audio_channels: 2,
          pix_fmt: 'yuv420p',
          out: absOut,
          sha256: outSha256,
          zero_watermark: ZERO_WATERMARK,
          zero_paywall: ZERO_PAYWALL,
          watermark: false,
        };
      },
    });

    api.registerCommand({
      name: 'upscale',
      summary: 'Nâng cấp độ phân giải video/ảnh chất lượng cao siêu nhẹ RAM 8GB (anime4k-fast | crisp-cas | cinema-denoise)',
      usage: 'reels-studio upscale <input.mp4|png|jpg> --out <out.mp4|png|jpg> [--mode anime4k-fast|crisp-cas|cinema-denoise] [--scale 2] [--target 1080x1920|1920x1080|2160x3840] [--crf 18] [--dry-run]',
      async run({ args, flags }) {
        if (args[0] === 'ls') {
          return {
            action: 'ls',
            zero_paywall: ZERO_PAYWALL,
            zero_watermark: ZERO_WATERMARK,
            modes: UPSCALE_MODES,
          };
        }

        const rawInput = args[0] ? String(args[0]).trim() : (flags.input ? String(flags.input).trim() : '');
        const outArg = flags.out ? String(flags.out).trim() : '';
        if (!rawInput) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Thiếu tệp đầu vào cho lệnh upscale (<input.mp4|png|jpg>)');
        }
        if (!outArg) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4|png|jpg> là bắt buộc');
        }
        if (!UPSCALE_MEDIA_EXT_RE.test(outArg)) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            'Đuôi tệp --out của upscale phải là .mp4, .mov, .mkv, .webm, .png, .jpg, .jpeg hoặc .webp',
          );
        }

        const mode = String(flags.mode || 'anime4k-fast').trim();
        if (!UPSCALE_MODES.some((m) => m.id === mode)) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Chế độ --mode không hợp lệ: "${redactText(mode)}" (hỗ trợ: ${UPSCALE_MODES.map((m) => m.id).join(', ')})`,
          );
        }

        const crf = Number.parseFloat(String(flags.crf ?? '18'));
        if (!Number.isFinite(crf) || crf < 0 || crf > 51) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--crf phải nằm trong khoảng 0..51');
        }

        const inputInfo = inspectSafeLocalFile(rawInput, 'Tệp đầu vào upscale', UPSCALE_MEDIA_EXT_RE, null);
        const absOut = guardNotOverwriteSource(outArg, [inputInfo.absPath]);

        const isImageIn = IMAGE_EXT_RE.test(inputInfo.ext);
        const outExt = path.extname(absOut).toLowerCase();
        const isImageOut = IMAGE_EXT_RE.test(outExt);
        if (isImageIn && !isImageOut) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            'Đầu vào là ảnh tĩnh thì --out phải là định dạng ảnh (.png, .jpg, .jpeg, .webp)',
          );
        }

        const mediaInfo = await probeMedia(inputInfo.absPath);
        if (!mediaInfo.width || !mediaInfo.height) {
          throw new ReelsStudioError(
            ERROR_CODES.SOURCE_INVALID,
            `Không đọc được kích thước khung hình từ tệp đầu vào: ${redactText(rawInput)}`,
          );
        }

        const { targetWidth, targetHeight, effectiveScale, useTargetBox } = resolveUpscaleDimensions({
          srcWidth: mediaInfo.width,
          srcHeight: mediaInfo.height,
          scaleFlag: flags.scale,
          targetFlag: flags.target,
          isVideoOut: !isImageOut,
        });

        const hasCas = await probeHasCasFilter();
        const videoFilter = buildUpscaleVideoFilter({
          mode,
          targetWidth,
          targetHeight,
          useTargetBox,
          hasCas,
        });

        if (flags['dry-run']) {
          return {
            action: 'upscale',
            dry_run: true,
            input: inputInfo.absPath,
            out: absOut,
            mode,
            crf,
            scale: effectiveScale,
            src_width: mediaInfo.width,
            src_height: mediaInfo.height,
            width: targetWidth,
            height: targetHeight,
            has_audio: Boolean(mediaInfo.audioStream),
            video_filter: videoFilter,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
            watermark: false,
          };
        }

        let outSha256 = null;
        await withSafeTempDir('reels-studio-upscale', async (tmpDir) => {
          const stagedOut = path.join(tmpDir, `upscaled${outExt}`);
          const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', inputInfo.absPath, '-vf', videoFilter];

          if (isImageOut) {
            ffArgs.push('-frames:v', '1');
            if (outExt === '.jpg' || outExt === '.jpeg') {
              ffArgs.push('-q:v', '2');
            }
            ffArgs.push(stagedOut);
          } else {
            ffArgs.push('-map', '0:v:0');
            if (mediaInfo.audioStream) {
              ffArgs.push('-map', '0:a:0');
              const srcCodec = String(mediaInfo.audioStream.codec_name || '').toLowerCase();
              const srcRate = Number(mediaInfo.audioStream.sample_rate || 0);
              if (srcCodec === 'aac' && srcRate === 48000) {
                ffArgs.push('-c:a', 'copy');
              } else {
                ffArgs.push('-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k');
              }
            } else {
              ffArgs.push('-an');
            }
            ffArgs.push(
              '-c:v',
              'libx264',
              '-preset',
              'veryfast',
              '-crf',
              String(crf),
              '-pix_fmt',
              'yuv420p',
            );
            if (outExt === '.mp4' || outExt === '.mov' || outExt === '.m4v') {
              ffArgs.push('-movflags', '+faststart');
            }
            ffArgs.push(stagedOut);
          }

          await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000, errorCode: ERROR_CODES.RENDER_FAILED });
          if (!fs.existsSync(stagedOut) || fs.statSync(stagedOut).size === 0) {
            throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'FFmpeg upscale không tạo được tệp đầu ra');
          }
          publishStagedFile(stagedOut, absOut, { sources: [inputInfo.absPath] });
          outSha256 = sha256File(absOut);
        });

        return {
          action: 'upscale',
          input: inputInfo.absPath,
          out: absOut,
          mode,
          crf,
          scale: effectiveScale,
          src_width: mediaInfo.width,
          src_height: mediaInfo.height,
          width: targetWidth,
          height: targetHeight,
          has_audio: Boolean(mediaInfo.audioStream),
          video_filter: videoFilter,
          sha256: outSha256,
          zero_watermark: ZERO_WATERMARK,
          zero_paywall: ZERO_PAYWALL,
          watermark: false,
        };
      },
    });

    api.registerCommand({
      name: 'storyboard',
      summary: 'Generate deterministic storyboard.json & character-sheet.json for AI agents and compose pipelines',
      usage: 'reels-studio storyboard --topic "<text>" --out <dir> [--concept <name>] [--scenes 5] [--aspect 9:16|16:9] [--lang vi|en]',
      async run({ flags }) {
        const topic = String(flags.topic || '').trim();
        const outArg = flags.out ? String(flags.out) : '';
        if (!topic) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--topic "<text>" is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <dir> is required');

        const scenes = Number.parseInt(String(flags.scenes ?? '5'), 10);
        if (!Number.isFinite(scenes) || scenes < 2 || scenes > 12) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--scenes must be an integer between 2 and 12');
        }
        const aspect = String(flags.aspect || '9:16');
        if (!ASPECT_DIMS[aspect]) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --aspect "${aspect}" (use 9:16, 16:9, or 1:1)`);
        }
        const lang = String(flags.lang || 'vi').toLowerCase();
        if (lang !== 'vi' && lang !== 'en') {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--lang must be "vi" or "en"');
        }
        const concept = String(flags.concept || 'illustrated-explainer');

        const outDir = ensureDirSafe(outArg);
        const sbDest = ensureContainedNonSymlink('storyboard.json', outDir);
        const csDest = ensureContainedNonSymlink('character-sheet.json', outDir);
        guardNotOverwriteSource(sbDest, [csDest]);
        guardNotOverwriteSource(csDest, [sbDest]);

        const { storyboard, characterSheet } = buildStoryboardData({ topic, concept, scenes, aspect, lang });

        await withSafeTempDir('reels-studio-sb', async (tmpDir) => {
          const tmpSb = path.join(tmpDir, 'storyboard.json');
          const tmpCs = path.join(tmpDir, 'character-sheet.json');
          fs.writeFileSync(tmpSb, `${JSON.stringify(storyboard, null, 2)}\n`, 'utf8');
          fs.writeFileSync(tmpCs, `${JSON.stringify(characterSheet, null, 2)}\n`, 'utf8');
          publishTransaction([
            { stagedPath: tmpSb, destPath: sbDest, rootDir: outDir, sources: [csDest] },
            { stagedPath: tmpCs, destPath: csDest, rootDir: outDir, sources: [sbDest] },
          ]);
        });

        return {
          out: outDir,
          storyboard: sbDest,
          character_sheet: csDest,
          scenes_count: storyboard.scenes.length,
          aspect,
          lang,
          concept,
        };
      },
    });

    // MCP Tools cho danh mục 2026 Models, Lip-Sync và Upscale
    api.registerMcpTool({
      name: 'reels_models',
      description: 'Liệt kê danh mục model AI 2026 (veo-3.1, kling-o3, vidu-q3, seedance-2.0, omnihuman), image, lip-sync và chế độ upscale nhẹ RAM.',
      inputSchema: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: ['all', 'video-2026', 'image', 'video', 'lip-sync', 'upscale'] },
        },
      },
      async handler(toolArgs = {}) {
        const flags = {};
        if (toolArgs.category) flags.category = String(toolArgs.category);
        return api.kernel.runCommand('models', ['ls'], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_lip_sync',
      description: 'Tạo video diễn giả AI từ ảnh/video gương mặt và giọng đọc (offline AI Presenter Studio Card nhẹ RAM 8GB với sóng âm FFmpeg showwaves, hoặc Cloud OmniHuman/Kling/Sync.so).',
      inputSchema: {
        type: 'object',
        required: ['face', 'audio', 'out'],
        properties: {
          face: { type: 'string', description: 'Đường dẫn ảnh/video gương mặt hoặc URL hợp lệ (khi chạy cloud)' },
          audio: { type: 'string', description: 'Đường dẫn tệp giọng đọc (.wav, .mp3, .m4a)' },
          out: { type: 'string', description: 'Đường dẫn tệp đầu ra .mp4' },
          provider: { type: 'string', enum: ['local-card', 'fal', 'openai-compat'] },
          model: { type: 'string', enum: ['omnihuman', 'kling-lipsync', 'sync-so'] },
          aspect: { type: 'string', enum: ['9:16', '16:9'] },
          title: { type: 'string' },
          accent: { type: 'string', description: 'Mã màu hex #RRGGBB cho viền thẻ và sóng âm (mặc định #6366f1)' },
          base_url: { type: 'string' },
          dry_run: { type: 'boolean' },
        },
      },
      async handler(toolArgs = {}) {
        const flags = {
          face: toolArgs.face,
          audio: toolArgs.audio,
          out: toolArgs.out,
        };
        if (toolArgs.provider) flags.provider = String(toolArgs.provider);
        if (toolArgs.model) flags.model = String(toolArgs.model);
        if (toolArgs.aspect) flags.aspect = String(toolArgs.aspect);
        if (toolArgs.title !== undefined) flags.title = String(toolArgs.title);
        if (toolArgs.accent) flags.accent = String(toolArgs.accent);
        const baseUrl = toolArgs.base_url ?? toolArgs['base-url'];
        if (baseUrl) flags['base-url'] = String(baseUrl);
        if (toolArgs.dry_run || toolArgs['dry-run']) flags['dry-run'] = true;
        return api.kernel.runCommand('lip-sync', [], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_upscale',
      description: 'Nâng cấp độ phân giải video hoặc ảnh siêu nhẹ trên Apple Silicon 8GB RAM (anime4k-fast, crisp-cas, cinema-denoise) có chống ghi đè nguồn và bảo toàn âm thanh.',
      inputSchema: {
        type: 'object',
        required: ['input', 'out'],
        properties: {
          input: { type: 'string', description: 'Tệp video hoặc ảnh đầu vào (.mp4, .png, .jpg)' },
          out: { type: 'string', description: 'Tệp đầu ra (.mp4, .png, .jpg)' },
          mode: { type: 'string', enum: ['anime4k-fast', 'crisp-cas', 'cinema-denoise'] },
          scale: { type: 'number', description: 'Hệ số phóng đại (1..4, mặc định 2)' },
          target: { type: 'string', description: 'Kích thước đích cụ thể như 1080x1920, 1920x1080, 2160x3840' },
          crf: { type: 'number', description: 'Chất lượng nén x264 (0..51, mặc định 18)' },
          dry_run: { type: 'boolean' },
        },
      },
      async handler(toolArgs = {}) {
        const flags = { out: toolArgs.out };
        if (toolArgs.mode) flags.mode = String(toolArgs.mode);
        if (toolArgs.scale !== undefined) flags.scale = String(toolArgs.scale);
        if (toolArgs.target) flags.target = String(toolArgs.target);
        if (toolArgs.crf !== undefined) flags.crf = String(toolArgs.crf);
        if (toolArgs.dry_run || toolArgs['dry-run']) flags['dry-run'] = true;
        const pos = toolArgs.input ? [String(toolArgs.input)] : [];
        return api.kernel.runCommand('upscale', pos, flags);
      },
    });
  },
};
