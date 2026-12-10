// Reels Studio v2.1 — AI-Gen Module: Multi-Model Image, Video-AI & Deterministic Storyboard Hub

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getKey } from '../core/config.mjs';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishTransaction,
  redactText,
  redactUrl,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';

const ASPECT_DIMS = Object.freeze({
  '9:16': { width: 1080, height: 1920, openaiSize: '1024x1792' },
  '16:9': { width: 1920, height: 1080, openaiSize: '1792x1024' },
  '1:1': { width: 1080, height: 1080, openaiSize: '1024x1024' },
});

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
    description: 'Google Gemini / Imagen image generation API',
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

const CAMERA_MOTIONS = ['ken-burns-in', 'pan-left', 'zoom-out', 'ken-burns-in', 'zoom-out'];
const SFX_CUES = ['whoosh', 'pop', 'riser', 'boom', 'chime'];

function validateHttpBaseUrl(rawUrl, label = '--base-url') {
  let u;
  try {
    u = new URL(String(rawUrl));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid ${label}: ${redactText(String(rawUrl))}`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} must use http:// or https://`);
  }
  return u.toString().replace(/\/+$/, '');
}

// Họ "Nano Banana" (gemini-*-flash-image*, gemini-*-image-preview) dùng generateContent; Imagen dùng predict.
export function isGeminiNativeImageModel(model) {
  return /^gemini-.*image/i.test(String(model || ''));
}

export function resolveImageEndpoint(providerId, { prompt, model, dims, baseUrl }) {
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
    const root = validateHttpBaseUrl(baseUrl || 'https://generativelanguage.googleapis.com/v1beta');
    return `${root}/models/${encodeURIComponent(model)}:${isGeminiNativeImageModel(model) ? 'generateContent' : 'predict'}`;
  }
  if (providerId === 'fal') {
    const root = validateHttpBaseUrl(baseUrl || 'https://fal.run');
    return `${root}/${model.replace(/^\/+/, '')}`;
  }
  if (providerId === 'openrouter') {
    const root = validateHttpBaseUrl(baseUrl || 'https://openrouter.ai/api/v1');
    return `${root}/chat/completions`;
  }
  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown image provider: "${providerId}"`);
}

function resolveVideoEndpoint(providerId, { model, baseUrl }) {
  if (providerId === 'veo') {
    const root = validateHttpBaseUrl(baseUrl || 'https://generativelanguage.googleapis.com/v1beta');
    return `${root}/models/${encodeURIComponent(model)}:predictLongRunning`;
  }
  if (providerId === 'fal') {
    const root = validateHttpBaseUrl(baseUrl || 'https://queue.fal.run');
    return `${root}/${model.replace(/^\/+/, '')}`;
  }
  if (providerId === 'openrouter') {
    const root = validateHttpBaseUrl(baseUrl || 'https://openrouter.ai/api/v1');
    return `${root}/chat/completions`;
  }
  if (providerId === 'openai-compat') {
    const root = validateHttpBaseUrl(baseUrl || process.env.REELS_STUDIO_VIDEO_BASE_URL || 'https://api.openai.com/v1');
    return `${root}/videos/generations`;
  }
  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown video-ai provider: "${providerId}"`);
}

function pickImageProvider(requested) {
  if (!requested || requested === 'auto') {
    for (const p of IMAGE_PROVIDERS) {
      if (p.requires_key && p.env_key && getKey(p.env_key)) {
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
  let resp;
  try {
    resp = await fetchImpl(url, {
      ...init,
      headers: { 'User-Agent': 'ReelsStudio/2.1 (MIT)', ...(init.headers || {}) },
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

export async function decodeImageResponse(providerId, endpoint, { prompt, model, dims, apiKey, fetchImpl = fetch }) {
  if (providerId === 'pollinations') {
    const res = await safeFetchBuffer(endpoint, { method: 'GET' }, 60_000, fetchImpl);
    return res.buffer;
  }

  let headers = { 'Content-Type': 'application/json' };
  let body;

  if (providerId === 'openai-compat') {
    headers.Authorization = `Bearer ${apiKey}`;
    body = JSON.stringify({ model, prompt, size: dims.openaiSize, response_format: 'b64_json' });
  } else if (providerId === 'gemini') {
    headers['x-goog-api-key'] = apiKey;
    const ratio = dims.width === dims.height ? '1:1' : dims.width < dims.height ? '9:16' : '16:9';
    body = isGeminiNativeImageModel(model)
      ? JSON.stringify({
          contents: [{ parts: [{ text: `${prompt}\n\nAspect ratio ${ratio}.` }] }],
          generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: ratio } },
        })
      : JSON.stringify({ instances: [{ prompt }], parameters: { sampleCount: 1, aspectRatio: ratio } });
  } else if (providerId === 'fal') {
    headers.Authorization = `Key ${apiKey}`;
    body = JSON.stringify({ prompt, image_size: { width: dims.width, height: dims.height } });
  } else {
    headers.Authorization = `Bearer ${apiKey}`;
    body = JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], modalities: ['image', 'text'] });
  }

  const res = await safeFetchBuffer(endpoint, { method: 'POST', headers, body }, 90_000, fetchImpl);
  let json;
  try {
    json = JSON.parse(res.buffer.toString('utf8'));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, `Invalid JSON returned from ${redactUrl(endpoint)}`);
  }

  const b64 =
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
  version: '2.1.0',
  provides: ['ai-gen'],
  needs: ['media'],

  register(api) {
    api.registerService('ai-gen', {
      IMAGE_PROVIDERS,
      VIDEO_PROVIDERS,
      buildStoryboardData,
    });

    api.registerCommand({
      name: 'image',
      summary: 'Multi-model AI image hub (ls | create via pollinations, openai-compat, gemini, fal, openrouter)',
      usage: 'reels-studio image [ls | create --prompt "<text>" --out <file.png|jpg> [--provider auto|...] [--model <id>] [--aspect 9:16|16:9|1:1] [--base-url <url>] [--dry-run]]',
      async run({ args, flags }) {
        const action = args[0] || 'ls';

        if (action === 'ls') {
          return {
            action: 'ls',
            zero_paywall: ZERO_PAYWALL,
            providers: IMAGE_PROVIDERS.map((p) => ({
              ...p,
              key_configured: p.requires_key ? Boolean(p.env_key && getKey(p.env_key)) : true,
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
          const baseUrl = flags['base-url'] ? String(flags['base-url']) : undefined;
          const endpoint = resolveImageEndpoint(provider.id, { prompt, model, dims, baseUrl });
          const apiKey = provider.env_key ? getKey(provider.env_key) : null;

          const absOut = guardNotOverwriteSource(outArg, []);
          const provPath = `${absOut}.provenance.json`;
          guardNotOverwriteSource(provPath, [absOut]);

          if (flags['dry-run']) {
            return {
              action: 'create',
              dry_run: true,
              provider: provider.id,
              model,
              aspect,
              width: dims.width,
              height: dims.height,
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

          const imgBytes = await decodeImageResponse(provider.id, endpoint, { prompt, model, dims, apiKey });
          if (!imgBytes || imgBytes.byteLength === 0) {
            throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, 'Image provider returned empty bytes');
          }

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
              settings: {
                provider: provider.id,
                model,
                aspect,
                width: dims.width,
                height: dims.height,
                endpoint: redactUrl(endpoint),
              },
            };
            fs.writeFileSync(stagedProv, `${JSON.stringify(provPayload, null, 2)}\n`, 'utf8');
            publishTransaction([
              { stagedPath: stagedImg, destPath: absOut, sources: [provPath] },
              { stagedPath: stagedProv, destPath: provPath, sources: [absOut] },
            ]);
          });

          return {
            action: 'create',
            provider: provider.id,
            model,
            aspect,
            width: dims.width,
            height: dims.height,
            endpoint: redactUrl(endpoint),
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
      summary: 'Multi-model AI video hub (ls | create via veo, fal, openrouter, openai-compat)',
      usage: 'reels-studio video-ai [ls | create --prompt "<text>" --out <file.mp4> [--provider veo|fal|openrouter|openai-compat] [--model <id>] [--duration 5] [--aspect 9:16|16:9|1:1] [--image <ref.png>] [--base-url <url>] [--dry-run]]',
      async run({ args, flags }) {
        const action = args[0] || 'ls';

        if (action === 'ls') {
          return {
            action: 'ls',
            zero_paywall: ZERO_PAYWALL,
            providers: VIDEO_PROVIDERS.map((p) => ({
              ...p,
              key_configured: Boolean(p.env_key && getKey(p.env_key)),
            })),
          };
        }

        if (action === 'create') {
          const prompt = String(flags.prompt || '').trim();
          const outArg = flags.out ? String(flags.out) : '';
          if (!prompt) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--prompt "<text>" is required');
          if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.mp4> is required');
          if (!/\.mp4$/i.test(outArg)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out must end in .mp4');
          }

          const providerId = String(flags.provider || 'veo');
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
          let refImage = null;
          if (flags.image) {
            refImage = path.resolve(String(flags.image));
            if (!fs.existsSync(refImage) || !fs.statSync(refImage).isFile()) {
              throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Reference image not found: ${flags.image}`);
            }
            sources.push(refImage);
          }

          const model = String(flags.model || provider.default_model);
          const baseUrl = flags['base-url'] ? String(flags['base-url']) : undefined;
          const endpoint = resolveVideoEndpoint(provider.id, { model, baseUrl });
          const apiKey = provider.env_key ? getKey(provider.env_key) : null;

          const absOut = guardNotOverwriteSource(outArg, sources);
          const provPath = `${absOut}.provenance.json`;
          guardNotOverwriteSource(provPath, [...sources, absOut]);

          if (flags['dry-run']) {
            return {
              action: 'create',
              dry_run: true,
              provider: provider.id,
              model,
              duration,
              aspect,
              width: dims.width,
              height: dims.height,
              reference_image: refImage,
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

          const headers = { 'Content-Type': 'application/json' };
          if (provider.id === 'veo') headers['x-goog-api-key'] = apiKey;
          else if (provider.id === 'fal') headers.Authorization = `Key ${apiKey}`;
          else headers.Authorization = `Bearer ${apiKey}`;

          const payload = {
            model,
            prompt,
            duration,
            aspect_ratio: aspect,
            ...(refImage ? { image_base64: fs.readFileSync(refImage).toString('base64') } : {}),
          };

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
                settings: { provider: provider.id, model, duration, aspect, endpoint: redactUrl(endpoint) },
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
            provider: provider.id,
            model,
            duration,
            aspect,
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
  },
};
