// Reels Studio v2.0 — Video Module: compose, split-podcast, sub, 2-pass linear loudnorm, ASS subtitles

import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  guardNotOverwriteSource,
  publishStagedFile,
  redactText,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { parseSrtOrVtt } from './speech.mjs';
import { appendSubtitleBurnFilter } from '../core/subtitle-burner.mjs';

const ASPECT_MAP = Object.freeze({
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '16:9-4k': { width: 3840, height: 2160 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
});

const SUB_STYLES = new Set(['karaoke', 'hormozi', 'editorial', 'clean']);
const SUB_POSITIONS = new Set(['bottom_safe', 'center_seam']);
const PODCAST_LAYOUTS = new Set(['split-2face', 'active-speaker', 'single-center']);
const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp|bmp)$/i;

export const DEFAULT_TARGET_LUFS = -14;
export const MIN_TARGET_LUFS = -24;
export const MAX_TARGET_LUFS = -9;

export function validateTargetLufs(rawVal = DEFAULT_TARGET_LUFS) {
  const num = Number(rawVal);
  if (!Number.isFinite(num) || num < MIN_TARGET_LUFS || num > MAX_TARGET_LUFS) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid target LUFS "${rawVal}": must be within [${MIN_TARGET_LUFS}, ${MAX_TARGET_LUFS}]`,
      { exitCode: 2, hint: 'Recommended target is -14 LUFS.' },
    );
  }
  return num;
}

export async function probeMedia(filePath) {
  const abs = path.resolve(filePath);
  const res = await runCmd(
    'ffprobe',
    ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_format', '-show_streams', '-of', 'json', abs],
    { timeoutMs: 20_000, errorCode: ERROR_CODES.SOURCE_INVALID },
  );
  let parsed;
  try {
    parsed = JSON.parse(res.stdout);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Cannot parse ffprobe output for ${filePath}`);
  }
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video') || null;
  const audioStream = streams.find((s) => s.codec_type === 'audio') || null;
  const formatDur = Number.parseFloat(parsed.format?.duration || '0') || 0;
  const videoDur = Number.parseFloat(videoStream?.duration || String(formatDur)) || formatDur;
  const audioDur = audioStream ? (Number.parseFloat(audioStream.duration || String(formatDur)) || formatDur) : 0;

  let fps = null;
  const rateStr = videoStream?.avg_frame_rate || videoStream?.r_frame_rate;
  if (rateStr && rateStr.includes('/')) {
    const [n, d] = rateStr.split('/').map(Number);
    if (Number.isFinite(n) && Number.isFinite(d) && d > 0) fps = Number((n / d).toFixed(3));
  }

  return {
    file: abs,
    duration: formatDur || videoDur || audioDur,
    videoDuration: videoDur,
    audioDuration: audioDur,
    videoStream,
    audioStream,
    width: videoStream ? Number(videoStream.width) : null,
    height: videoStream ? Number(videoStream.height) : null,
    fps,
    format: parsed.format || {},
  };
}

export function parseLoudnormStderr(stderrText) {
  const matches = [...String(stderrText || '').matchAll(/\{[\s\S]*?"input_i"[\s\S]*?\}/g)];
  if (!matches.length) return null;
  try {
    return JSON.parse(matches[matches.length - 1][0]);
  } catch {
    return null;
  }
}

export async function measureLoudness(filePath, opts = {}) {
  const { targetLufs = DEFAULT_TARGET_LUFS, truePeak = -1.5, lra = 11, runCmdImpl = runCmd } = opts;
  const safeLufs = validateTargetLufs(targetLufs);

  const res = await runCmdImpl(
    'ffmpeg',
    [
      '-hide_banner', '-nostats',
      '-i', path.resolve(filePath),
      '-af', `loudnorm=I=${safeLufs}:TP=${truePeak}:LRA=${lra}:print_format=json`,
      '-f', 'null', '-',
    ],
    { timeoutMs: 90_000, allowFail: true },
  );

  if (!res || !res.ok) {
    const safeDiag = redactText(String(res?.stderr || '')).trim().slice(-400);
    throw new ReelsStudioError(
      ERROR_CODES.RENDER_FAILED,
      `FFmpeg loudness measurement failed (exit ${res?.code ?? 'unknown'}): ${safeDiag}`,
      { exitCode: 1 },
    );
  }

  const raw = parseLoudnormStderr(res.stderr);
  if (!raw || typeof raw !== 'object' || raw.input_i === undefined) {
    throw new ReelsStudioError(
      ERROR_CODES.RENDER_FAILED,
      'FFmpeg loudnorm did not emit a valid JSON measurement block',
      { exitCode: 1 },
    );
  }

  const rawI = raw.input_i === undefined || raw.input_i === null ? '' : String(raw.input_i).trim().toLowerCase();
  const rawTp = raw.input_tp === undefined || raw.input_tp === null ? '' : String(raw.input_tp).trim().toLowerCase();
  const parsedI = Number(raw.input_i);
  const parsedTp = rawTp !== '' ? Number(rawTp) : Number.NaN;
  const parsedLra = Number(raw.input_lra);
  const parsedThresh = Number(raw.input_thresh);
  const parsedOffset = Number(raw.target_offset);

  // Only valid "-inf" / "-infinity" input_i is treated as gated/silent; "NaN", "+inf", or invalid tokens MUST fail closed.
  if (rawI === '-inf' || rawI === '-infinity') {
    const tpInf = rawTp === '-inf' || rawTp === '-infinity';
    const hasFiniteTp = !tpInf && rawTp !== '' && Number.isFinite(parsedTp);
    if (!tpInf && rawTp !== '' && !hasFiniteTp) {
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        `FFmpeg loudnorm emitted invalid non-finite input_tp: "${raw.input_tp}"`,
        { exitCode: 1 },
      );
    }
    return {
      silent: true,
      invalid: false,
      i_inf: true,
      input_i: null,
      input_tp: hasFiniteTp ? parsedTp : null,
      tp_inf: tpInf,
      tp_missing: !tpInf && !hasFiniteTp,
      input_lra: Number.isFinite(parsedLra) ? parsedLra : null,
      input_thresh: Number.isFinite(parsedThresh) ? parsedThresh : null,
      target_offset: Number.isFinite(parsedOffset) ? parsedOffset : null,
    };
  }

  if (!Number.isFinite(parsedI)) {
    throw new ReelsStudioError(
      ERROR_CODES.RENDER_FAILED,
      `FFmpeg loudnorm emitted invalid non-finite input_i: "${raw.input_i}"`,
      { exitCode: 1 },
    );
  }

  if (!Number.isFinite(parsedTp) || !Number.isFinite(parsedThresh)) {
    throw new ReelsStudioError(
      ERROR_CODES.RENDER_FAILED,
      'FFmpeg loudnorm emitted incomplete numeric fields',
      { exitCode: 1 },
    );
  }

  return {
    silent: false,
    invalid: false,
    i_inf: false,
    input_i: parsedI,
    input_tp: parsedTp,
    tp_inf: false,
    tp_missing: false,
    input_lra: Number.isFinite(parsedLra) ? parsedLra : 0,
    input_thresh: parsedThresh,
    target_offset: Number.isFinite(parsedOffset) ? parsedOffset : 0,
  };
}

export function buildLinearLoudnormFilter(measured, opts = {}) {
  const { targetLufs = DEFAULT_TARGET_LUFS, truePeak = -1.5, lra = 11 } = opts;
  const safeLufs = validateTargetLufs(targetLufs);
  if (!measured || measured.silent || !Number.isFinite(measured.input_i)) {
    return null;
  }
  return [
    `loudnorm=I=${safeLufs}`,
    `TP=${truePeak}`,
    `LRA=${lra}`,
    `measured_I=${measured.input_i}`,
    `measured_TP=${measured.input_tp}`,
    `measured_LRA=${measured.input_lra}`,
    `measured_thresh=${measured.input_thresh}`,
    `offset=${measured.target_offset}`,
    `linear=true`,
    `print_format=json`,
  ].join(':');
}

export async function applyPass2Loudnorm(rawWav, normWav, totalDur, measured, opts = {}) {
  const { targetLufs = DEFAULT_TARGET_LUFS, truePeak = -1.5, lra = 11 } = opts;
  const safeLufs = validateTargetLufs(targetLufs);
  const lnFilter = buildLinearLoudnormFilter(measured, { targetLufs: safeLufs, truePeak, lra });
  if (!lnFilter) {
    return { applied: false, linear: false, normalization_type: null, reason: 'silent_audio' };
  }

  const res = await runCmd(
    'ffmpeg',
    [
      '-y', '-hide_banner', '-nostats',
      '-i', rawWav,
      '-af', `${lnFilter},atrim=0:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS`,
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      normWav,
    ],
    { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED },
  );

  const pass2 = parseLoudnormStderr(res.stderr);
  const normType = typeof pass2?.normalization_type === 'string' ? pass2.normalization_type.toLowerCase() : 'unknown';
  const outI = Number(pass2?.output_i);
  const outTp = Number(pass2?.output_tp);

  return {
    applied: true,
    linear: normType === 'linear',
    normalization_type: normType,
    target_lufs: safeLufs,
    measured_i: measured.input_i,
    output_i: Number.isFinite(outI) ? outI : null,
    output_tp: Number.isFinite(outTp) ? outTp : null,
  };
}

function formatAssTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const wholeSec = Math.floor(s % 60);
  const cs = Math.min(99, Math.round((s - Math.floor(s)) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

function formatHighlightedWords(text, highlightSet, styleName, durationSec) {
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return '';

  const totalChars = tokens.reduce((acc, w) => acc + Math.max(1, w.length), 0);
  const totalCs = Math.max(10, Math.round(durationSec * 100));
  const accentColor = styleName === 'hormozi' ? '&H0000F0FF&' : '&H0066FF99&';

  return tokens
    .map((tok) => {
      const escaped = escapeAssText(tok);
      const core = tok
        .replace(/^[\p{P}\p{S}]+/u, '')
        .replace(/[\p{P}\p{S}]+$/u, '')
        .toLowerCase();
      const isHit = core.length > 0 && highlightSet.has(core);
      const cs = Math.max(5, Math.round((Math.max(1, tok.length) / totalChars) * totalCs));

      if (styleName === 'karaoke') {
        return isHit
          ? `{\\kf${cs}\\c${accentColor}\\b1}${escaped}{\\r}`
          : `{\\kf${cs}}${escaped}`;
      }
      if (isHit) {
        return `{\\c${accentColor}\\b1}${escaped}{\\r}`;
      }
      return escaped;
    })
    .join(' ');
}

export function buildAssContent(cues, opts = {}) {
  const {
    width = 1080,
    height = 1920,
    style = 'karaoke',
    position = 'bottom_safe',
    highlightWords = [],
    title = '',
    titleDuration = 0,
  } = opts;

  const styleName = SUB_STYLES.has(style) ? style : 'karaoke';
  const posName = SUB_POSITIONS.has(position) ? position : 'bottom_safe';
  const alignment = posName === 'center_seam' ? 5 : 2;
  const marginV = posName === 'center_seam' ? 0 : Math.round(height * 0.165);
  const marginH = Math.round(width * 0.08);
  const fontSize = Math.round(
    (styleName === 'hormozi' ? 68 : styleName === 'editorial' ? 54 : styleName === 'clean' ? 50 : 60) *
      (width / 1080),
  );
  const outline = styleName === 'hormozi' ? 5 : styleName === 'clean' ? 2 : 3;
  const shadow = styleName === 'clean' ? 0 : 2;
  const bold = styleName === 'hormozi' || styleName === 'karaoke' ? -1 : 0;
  const primaryColor = styleName === 'karaoke' ? '&H0000E5FF&' : '&H00FFFFFF&';
  const secondaryColor = '&H00FFFFFF&';
  const backColor = styleName === 'editorial' ? '&H99000000&' : '&H64000000&';
  const borderStyle = styleName === 'editorial' ? 3 : 1;

  const titleSize = Math.round(52 * (width / 1080));
  const titleMarginV = Math.round(height * 0.075);

  const highlightSet = new Set(
    (highlightWords || []).map((w) => String(w).trim().toLowerCase()).filter(Boolean),
  );

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 1',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,DejaVu Sans,${fontSize},${primaryColor},${secondaryColor},&H00000000&,${backColor},${bold},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},${alignment},${marginH},${marginH},${marginV},1`,
    `Style: HookBanner,DejaVu Sans,${titleSize},&H0000F0FF&,&H00FFFFFF&,&H00000000&,&HAA101828&,-1,0,0,0,100,100,0,0,3,4,0,8,${marginH},${marginH},${titleMarginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events = [];
  if (title && title.trim()) {
    const endT = titleDuration > 0 ? titleDuration : Math.max(4, cues.length ? cues[cues.length - 1].end : 4);
    events.push(`Dialogue: 1,${formatAssTime(0)},${formatAssTime(endT)},HookBanner,,0,0,0,,${escapeAssText(title.trim())}`);
  }

  for (const cue of cues || []) {
    const start = Number(cue.start) || 0;
    const end = Number(cue.end) || start + 0.5;
    if (end <= start) continue;
    const body = formatHighlightedWords(cue.text, highlightSet, styleName, end - start);
    events.push(`Dialogue: 0,${formatAssTime(start)},${formatAssTime(end)},Default,,0,0,0,,${body}`);
  }

  return `${header.join('\n')}\n${events.join('\n')}\n`;
}

export function escapeFfmpegFilterPath(filePath) {
  return String(filePath)
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function atomicMoveToOutput(srcTmpFile, destPath, sources = []) {
  return publishStagedFile(srcTmpFile, destPath, { sources });
}

export function writeProvenance(outPath, { command, sources = [], settings = {} }) {
  const provPath = `${path.resolve(outPath)}.provenance.json`;
  const sourceEntries = [];
  const seen = new Set();
  for (const s of sources) {
    if (!s || seen.has(s)) continue;
    seen.add(s);
    const abs = path.resolve(s);
    sourceEntries.push({
      path: abs,
      sha256: fs.existsSync(abs) && fs.statSync(abs).isFile() ? sha256File(abs) : null,
    });
  }
  const payload = {
    reels_studio_version: VERSION,
    license: 'MIT',
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    created_at: new Date().toISOString(),
    command,
    output: path.resolve(outPath),
    output_sha256: sha256File(outPath),
    sources: sourceEntries,
    settings,
  };
  safeWriteText(provPath, `${JSON.stringify(payload, null, 2)}\n`, { sources });
  return provPath;
}

function validateHighlightWords(raw, label) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `${label} must be an array of strings (received ${raw === null ? 'null' : typeof raw})`,
    );
  }
  for (let i = 0; i < raw.length; i++) {
    if (typeof raw[i] !== 'string') {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label}[${i}] must be a string`);
    }
  }
  return raw;
}

function validateComposePlan(plan, baseDir, flags) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Timeline plan must be a JSON object');
  }

  // Strictly enforce @zero-watermark = true (BR-reels-studio-001)
  if (plan.watermark !== undefined && plan.watermark !== false && plan.watermark !== null) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Watermarking is permanently disabled in Reels Studio v2 (watermark: true is rejected).',
      { exitCode: 2, hint: 'Remove "watermark" or set it to false.' },
    );
  }

  const aspect = String(flags.aspect || plan.aspect || '9:16');
  const dims = ASPECT_MAP[aspect];
  if (!dims) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported aspect ratio: "${aspect}" (use 9:16, 16:9, or 1:1)`);
  }

  const fps = plan.fps === undefined ? 30 : Number(plan.fps);
  if (!Number.isFinite(fps) || fps < 1 || fps > 120) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'timeline.fps must be a finite number between 1 and 120');
  }

  if (!Array.isArray(plan.clips) || plan.clips.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'timeline.clips must be a non-empty array');
  }

  const clips = plan.clips.map((c, idx) => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}] must be an object`);
    }
    if (typeof c.src !== 'string' || !c.src.trim()) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}].src must be a non-empty string`);
    }
    const start = c.start === undefined ? 0 : Number(c.start);
    const end = c.end === undefined ? null : Number(c.end);
    const duration = c.duration === undefined ? null : Number(c.duration);
    if (!Number.isFinite(start) || start < 0) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}].start must be a finite number >= 0`);
    }
    if (end !== null && (!Number.isFinite(end) || end <= start)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}].end must be > start`);
    }
    if (duration !== null && (!Number.isFinite(duration) || duration <= 0)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}].duration must be > 0`);
    }
    return {
      src: path.resolve(baseDir, c.src),
      start,
      end,
      duration,
      ken_burns: Boolean(c.ken_burns),
    };
  });

  const topHighlights = validateHighlightWords(plan.highlight_words, 'highlight_words');

  let voiceover = null;
  if (plan.voiceover !== undefined && plan.voiceover !== null) {
    if (typeof plan.voiceover === 'string' && plan.voiceover.trim()) {
      voiceover = { src: path.resolve(baseDir, plan.voiceover), gain_db: 0 };
    } else if (typeof plan.voiceover === 'object' && typeof plan.voiceover.src === 'string' && plan.voiceover.src.trim()) {
      const g = plan.voiceover.gain_db === undefined ? 0 : Number(plan.voiceover.gain_db);
      if (!Number.isFinite(g)) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'voiceover.gain_db must be finite');
      voiceover = { src: path.resolve(baseDir, plan.voiceover.src), gain_db: g };
    } else {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'voiceover must be a path string or { src }');
    }
  }

  let music = null;
  if (plan.music !== undefined && plan.music !== null) {
    if (typeof plan.music === 'string' && plan.music.trim()) {
      music = { src: path.resolve(baseDir, plan.music), gain_db: -12 };
    } else if (typeof plan.music === 'object' && typeof plan.music.src === 'string' && plan.music.src.trim()) {
      const g = plan.music.gain_db === undefined ? -12 : Number(plan.music.gain_db);
      if (!Number.isFinite(g)) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'music.gain_db must be finite');
      music = { src: path.resolve(baseDir, plan.music.src), gain_db: g };
    } else {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'music must be a path string or { src }');
    }
  }

  let subtitles = null;
  if (plan.subtitles !== undefined && plan.subtitles !== null) {
    if (typeof plan.subtitles === 'string' && plan.subtitles.trim()) {
      subtitles = {
        src: path.resolve(baseDir, plan.subtitles),
        style: 'karaoke',
        position: 'bottom_safe',
        highlight_words: topHighlights,
      };
    } else if (typeof plan.subtitles === 'object' && typeof plan.subtitles.src === 'string' && plan.subtitles.src.trim()) {
      const st = String(plan.subtitles.style || 'karaoke');
      const pos = String(plan.subtitles.position || 'bottom_safe');
      if (!SUB_STYLES.has(st)) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown subtitle style: "${st}"`);
      if (!SUB_POSITIONS.has(pos)) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown subtitle position: "${pos}"`);
      const subHighlights =
        plan.subtitles.highlight_words !== undefined
          ? validateHighlightWords(plan.subtitles.highlight_words, 'subtitles.highlight_words')
          : topHighlights;
      subtitles = {
        src: path.resolve(baseDir, plan.subtitles.src),
        style: st,
        position: pos,
        highlight_words: subHighlights,
      };
    } else {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'subtitles must be a path string or { src, style?, highlight_words? }');
    }
  }

  let overlay = null;
  if (plan.overlay !== undefined && plan.overlay !== null) {
    if (typeof plan.overlay === 'string' && plan.overlay.trim()) {
      overlay = { src: path.resolve(baseDir, plan.overlay) };
    } else if (typeof plan.overlay === 'object' && typeof plan.overlay.src === 'string' && plan.overlay.src.trim()) {
      overlay = { src: path.resolve(baseDir, plan.overlay.src) };
    } else {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'overlay must be a path string or { src }');
    }
  }

  const title = flags.concept ? String(flags.concept) : typeof plan.title === 'string' ? plan.title : '';
  const targetLufs = validateTargetLufs(flags.lufs ?? plan.lufs ?? DEFAULT_TARGET_LUFS);

  return { aspect, width: dims.width, height: dims.height, fps, clips, voiceover, music, subtitles, overlay, title, targetLufs };
}

export default {
  name: 'video',
  version: '2.0.0',
  provides: ['video'],
  needs: ['media', 'audio'],

  register(api) {
    api.registerService('video', {
      probeMedia,
      measureLoudness,
      buildLinearLoudnormFilter,
      applyPass2Loudnorm,
      validateTargetLufs,
      parseLoudnormStderr,
      buildAssContent,
      escapeFfmpegFilterPath,
      atomicMoveToOutput,
      writeProvenance,
    });

    api.registerCommand({
      name: 'compose',
      summary: 'Compile timeline.json into a 0-watermark MP4 with 2-pass linear -14 LUFS & provenance',
      usage: 'reels-studio compose --plan <timeline.json> --out <file.mp4> [--aspect 9:16|16:9|1:1] [--concept <text>] [--lufs -14] [--no-loudnorm]',
      async run({ flags }) {
        const planArg = flags.plan ? String(flags.plan) : '';
        const outArg = flags.out ? String(flags.out) : '';
        if (!planArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--plan <timeline.json> is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.mp4> is required');

        const absPlan = path.resolve(planArg);
        if (!fs.existsSync(absPlan) || !fs.statSync(absPlan).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Timeline plan not found: ${planArg}`);
        }
        let rawPlan;
        try {
          rawPlan = JSON.parse(fs.readFileSync(absPlan, 'utf8'));
        } catch {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Invalid JSON in timeline plan');
        }

        const cfg = validateComposePlan(rawPlan, path.dirname(absPlan), flags);
        const sources = [absPlan];
        for (const c of cfg.clips) {
          if (!fs.existsSync(c.src)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Clip not found: ${c.src}`);
          sources.push(c.src);
        }
        if (cfg.voiceover) {
          if (!fs.existsSync(cfg.voiceover.src)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Voiceover not found: ${cfg.voiceover.src}`);
          sources.push(cfg.voiceover.src);
        }
        if (cfg.music) {
          if (!fs.existsSync(cfg.music.src)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Music not found: ${cfg.music.src}`);
          sources.push(cfg.music.src);
        }
        if (cfg.subtitles) {
          if (!fs.existsSync(cfg.subtitles.src)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitles not found: ${cfg.subtitles.src}`);
          sources.push(cfg.subtitles.src);
        }
        if (cfg.overlay) {
          if (!fs.existsSync(cfg.overlay.src)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Overlay not found: ${cfg.overlay.src}`);
          sources.push(cfg.overlay.src);
        }

        const absOut = guardNotOverwriteSource(outArg, sources);
        guardNotOverwriteSource(`${absOut}.provenance.json`, sources);
        const noLoudnorm = Boolean(flags['no-loudnorm']);

        let totalDur = 0;
        let loudnormInfo = { applied: false, linear: false, reason: noLoudnorm ? 'disabled_by_flag' : 'not_run' };

        await withSafeTempDir('reels-studio-compose', async (tmpDir) => {
          const segNames = [];

          for (let i = 0; i < cfg.clips.length; i++) {
            const clip = cfg.clips[i];
            const segName = `seg-${String(i).padStart(3, '0')}.mp4`;
            const segPath = path.join(tmpDir, segName);
            const isImg = IMAGE_EXT_RE.test(clip.src);

            if (isImg) {
              const dur = clip.duration ?? (clip.end !== null ? clip.end - clip.start : 3);
              const frames = Math.max(1, Math.round(dur * cfg.fps));
              const vf = clip.ken_burns
                ? `scale=${Math.round(cfg.width * 1.15)}:${Math.round(cfg.height * 1.15)}:force_original_aspect_ratio=increase,crop=${Math.round(cfg.width * 1.15)}:${Math.round(cfg.height * 1.15)},zoompan=z='min(zoom+0.0012,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${cfg.width}x${cfg.height}:fps=${cfg.fps},format=yuv420p`
                : `scale=${cfg.width}:${cfg.height}:force_original_aspect_ratio=increase,crop=${cfg.width}:${cfg.height},fps=${cfg.fps},format=yuv420p`;

              await runCmd(
                'ffmpeg',
                [
                  '-y', '-hide_banner', '-loglevel', 'error',
                  '-loop', '1', '-t', dur.toFixed(3), '-i', clip.src,
                  '-f', 'lavfi', '-t', dur.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo',
                  '-vf', vf,
                  '-shortest',
                  '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
                  '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
                  segPath,
                ],
                { timeoutMs: 120_000 },
              );
            } else {
              const info = await probeMedia(clip.src);
              if (!info.videoStream) {
                throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Clip has no video stream: ${clip.src}`);
              }
              const args = ['-y', '-hide_banner', '-loglevel', 'error'];
              if (clip.start > 0) args.push('-ss', clip.start.toFixed(3));
              if (clip.end !== null) {
                args.push('-t', (clip.end - clip.start).toFixed(3));
              } else if (clip.duration !== null) {
                args.push('-t', clip.duration.toFixed(3));
              }
              args.push('-i', clip.src);

              const vf = `scale=${cfg.width}:${cfg.height}:force_original_aspect_ratio=increase,crop=${cfg.width}:${cfg.height},fps=${cfg.fps},format=yuv420p`;
              if (info.audioStream) {
                args.push(
                  '-vf', vf,
                  '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
                  '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
                  segPath,
                );
              } else {
                const segDur = clip.duration ?? (clip.end !== null ? clip.end - clip.start : info.videoDuration || 3);
                args.push(
                  '-f', 'lavfi', '-t', segDur.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo',
                  '-map', '0:v:0', '-map', '1:a:0',
                  '-vf', vf,
                  '-shortest',
                  '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
                  '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
                  segPath,
                );
              }
              await runCmd('ffmpeg', args, { timeoutMs: 180_000 });
            }
            segNames.push(segName);
          }

          const concatTxt = path.join(tmpDir, 'concat.txt');
          fs.writeFileSync(concatTxt, `${segNames.map((n) => `file '${n}'`).join('\n')}\n`, 'utf8');

          const concatMp4 = path.join(tmpDir, 'concat.mp4');
          await runCmd(
            'ffmpeg',
            [
              '-y', '-hide_banner', '-loglevel', 'error',
              '-f', 'concat', '-safe', '0', '-i', 'concat.txt',
              '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
              '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
              concatMp4,
            ],
            { cwd: tmpDir, timeoutMs: 180_000 },
          );

          const concatInfo = await probeMedia(concatMp4);
          totalDur = Number((concatInfo.videoDuration || concatInfo.duration || 1).toFixed(3));

          const rawAudioWav = path.join(tmpDir, 'audio-raw.wav');
          if (!cfg.voiceover && !cfg.music) {
            await runCmd(
              'ffmpeg',
              [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-i', concatMp4,
                '-af', `aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${totalDur.toFixed(3)},atrim=0:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS`,
                '-vn', '-c:a', 'pcm_s16le', rawAudioWav,
              ],
              { timeoutMs: 90_000 },
            );
          } else {
            const aInputs = [];
            const aFilters = [];
            const mixInputs = [];
            let idx = 0;

            if (cfg.voiceover) {
              const vIdx = idx++;
              aInputs.push('-i', cfg.voiceover.src);
              const g = cfg.voiceover.gain_db !== 0 ? `,volume=${cfg.voiceover.gain_db}dB` : '';
              aFilters.push(
                `[${vIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo${g},apad=whole_dur=${totalDur.toFixed(3)},atrim=0:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS[v_raw]`,
              );
              if (cfg.music) {
                aFilters.push('[v_raw]asplit=2[v_main][v_sc]');
                mixInputs.push('[v_main]');
              } else {
                mixInputs.push('[v_raw]');
              }
            } else {
              const cIdx = idx++;
              aInputs.push('-i', concatMp4);
              aFilters.push(
                `[${cIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${totalDur.toFixed(3)},atrim=0:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS[v_raw]`,
              );
              aFilters.push('[v_raw]asplit=2[v_main][v_sc]');
              mixInputs.push('[v_main]');
            }

            if (cfg.music) {
              const mIdx = idx++;
              aInputs.push('-stream_loop', '-1', '-i', cfg.music.src);
              aFilters.push(
                `[${mIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${cfg.music.gain_db}dB,atrim=0:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS[m_pre]`,
              );
              aFilters.push(
                `[m_pre][v_sc]sidechaincompress=threshold=0.03:ratio=6:attack=25:release=250:makeup=1[m_duck]`,
              );
              mixInputs.push('[m_duck]');
            }

            const fadeDur = Math.min(0.4, totalDur * 0.15);
            const fadeExpr = fadeDur > 0.05 ? `,afade=t=out:st=${Math.max(0, totalDur - fadeDur).toFixed(3)}:d=${fadeDur.toFixed(3)}` : '';
            if (mixInputs.length === 1) {
              aFilters.push(`${mixInputs[0]}highpass=f=45,alimiter=limit=0.84:attack=7:release=80:level=disabled${fadeExpr}[amix_out]`);
            } else {
              aFilters.push(`${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:normalize=0,highpass=f=45,alimiter=limit=0.84:attack=7:release=80:level=disabled${fadeExpr}[amix_out]`);
            }

            await runCmd(
              'ffmpeg',
              [
                '-y', '-hide_banner', '-loglevel', 'error',
                ...aInputs,
                '-filter_complex', aFilters.join(';'),
                '-map', '[amix_out]',
                '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
                rawAudioWav,
              ],
              { timeoutMs: 120_000 },
            );
          }

          let finalAudioWav = rawAudioWav;
          if (!noLoudnorm) {
            const measured = await measureLoudness(rawAudioWav, { targetLufs: cfg.targetLufs, truePeak: -1.5, lra: 11 });
            const normWav = path.join(tmpDir, 'audio-norm.wav');
            loudnormInfo = await applyPass2Loudnorm(rawAudioWav, normWav, totalDur, measured, {
              targetLufs: cfg.targetLufs,
              truePeak: -1.5,
              lra: 11,
            });
            if (loudnormInfo.applied) {
              finalAudioWav = normWav;
            }
          }

          let assPath = null;
          if (cfg.subtitles || cfg.title) {
            const cues = cfg.subtitles ? parseSrtOrVtt(fs.readFileSync(cfg.subtitles.src, 'utf8')) : [];
            const assText = buildAssContent(cues, {
              width: cfg.width,
              height: cfg.height,
              style: cfg.subtitles?.style || 'karaoke',
              position: cfg.subtitles?.position || 'bottom_safe',
              highlightWords: cfg.subtitles?.highlight_words || [],
              title: cfg.title,
              titleDuration: totalDur,
            });
            assPath = path.join(tmpDir, 'subs.ass');
            fs.writeFileSync(assPath, assText, 'utf8');
          }

          const finalTmpMp4 = path.join(tmpDir, 'final.mp4');
          const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', concatMp4, '-i', finalAudioWav];
          const vFilters = [];
          let curV = '0:v';

          if (cfg.overlay) {
            ffArgs.push('-i', cfg.overlay.src);
            vFilters.push(`[2:v]scale=${cfg.width}:${cfg.height}:force_original_aspect_ratio=decrease[ovr]`);
            vFilters.push(`[${curV}][ovr]overlay=0:0:eof_action=pass[v_ovr]`);
            curV = 'v_ovr';
          }

          if (assPath) {
            appendSubtitleBurnFilter({
              assPath,
              escapeFilterPath: escapeFfmpegFilterPath,
              ffArgs,
              vFilters,
              curV,
              outTag: 'v_sub',
              width: cfg.width,
              height: cfg.height,
              duration: totalDur,
              tmpDir,
            });
            curV = 'v_sub';
          }

          if (vFilters.length > 0) {
            ffArgs.push('-filter_complex', vFilters.join(';'), '-map', `[${curV}]`, '-map', '1:a:0');
          } else {
            ffArgs.push('-map', '0:v:0', '-map', '1:a:0');
          }

          ffArgs.push(
            '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
            '-movflags', '+faststart',
            '-t', totalDur.toFixed(3),
            finalTmpMp4,
          );
          await runCmd('ffmpeg', ffArgs, { timeoutMs: 180_000 });
          publishStagedFile(finalTmpMp4, absOut, { sources });
        });

        const provenance = writeProvenance(absOut, {
          command: 'compose',
          sources,
          settings: {
            aspect: cfg.aspect,
            width: cfg.width,
            height: cfg.height,
            fps: cfg.fps,
            duration: totalDur,
            loudnorm: loudnormInfo,
          },
        });

        return {
          out: absOut,
          provenance,
          aspect: cfg.aspect,
          width: cfg.width,
          height: cfg.height,
          fps: cfg.fps,
          duration: totalDur,
          watermark: false,
          loudnorm: loudnormInfo,
        };
      },
    });

    api.registerCommand({
      name: 'split-podcast',
      summary: 'Split horizontal podcast into vertical 1080x1920 2-face Shorts with center-seam subs & -14 LUFS',
      usage: 'reels-studio split-podcast <video> --out <file.mp4> [--start 0] [--end N] [--layout split-2face|active-speaker|single-center] [--subs <srt>] [--style hormozi] [--highlight <w1,w2>] [--title <text>] [--lufs -14] [--no-loudnorm]',
      async run({ args, flags }) {
        const videoArg = args[0];
        const outArg = flags.out ? String(flags.out) : '';
        if (!videoArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input podcast video is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.mp4> is required');

        const absVideo = path.resolve(videoArg);
        if (!fs.existsSync(absVideo) || !fs.statSync(absVideo).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Podcast video not found: ${videoArg}`);
        }

        const layout = String(flags.layout || 'split-2face');
        if (!PODCAST_LAYOUTS.has(layout)) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Invalid --layout "${layout}" (use split-2face, active-speaker, or single-center)`,
          );
        }

        const style = String(flags.style || 'hormozi');
        if (!SUB_STYLES.has(style)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --style "${style}"`);
        }

        const targetLufs = validateTargetLufs(flags.lufs ?? DEFAULT_TARGET_LUFS);

        const start = flags.start === undefined ? 0 : Number.parseFloat(String(flags.start));
        const end = flags.end === undefined ? null : Number.parseFloat(String(flags.end));
        if (!Number.isFinite(start) || start < 0) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--start must be a finite number >= 0');
        }
        if (end !== null && (!Number.isFinite(end) || end <= start)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--end must be greater than --start');
        }

        const sources = [absVideo];
        let subsPath = null;
        if (flags.subs) {
          subsPath = path.resolve(String(flags.subs));
          if (!fs.existsSync(subsPath)) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${flags.subs}`);
          }
          sources.push(subsPath);
        }

        const absOut = guardNotOverwriteSource(outArg, sources);
        guardNotOverwriteSource(`${absOut}.provenance.json`, sources);

        const info = await probeMedia(absVideo);
        if (!info.videoStream) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video stream: ${videoArg}`);
        }

        const highlightWords = flags.highlight
          ? String(flags.highlight).split(',').map((w) => w.trim()).filter(Boolean)
          : [];
        const title = flags.title ? String(flags.title) : '';
        const noLoudnorm = Boolean(flags['no-loudnorm']);

        let finalDur = 0;
        let loudnormInfo = { applied: false, linear: false, reason: noLoudnorm ? 'disabled_by_flag' : 'not_run' };

        await withSafeTempDir('reels-studio-podcast', async (tmpDir) => {
          const clipMp4 = path.join(tmpDir, 'slice.mp4');
          const sliceArgs = ['-y', '-hide_banner', '-loglevel', 'error'];
          if (start > 0) sliceArgs.push('-ss', start.toFixed(3));
          if (end !== null) sliceArgs.push('-t', (end - start).toFixed(3));
          sliceArgs.push('-i', absVideo);

          if (!info.audioStream) {
            const estDur = end !== null ? end - start : Math.max(1, info.videoDuration - start);
            sliceArgs.push(
              '-f', 'lavfi', '-t', estDur.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo',
              '-map', '0:v:0', '-map', '1:a:0', '-shortest',
            );
          }
          sliceArgs.push(
            '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
            clipMp4,
          );
          await runCmd('ffmpeg', sliceArgs, { timeoutMs: 180_000 });

          const sliceInfo = await probeMedia(clipMp4);
          finalDur = Number((sliceInfo.videoDuration || sliceInfo.duration || 1).toFixed(3));

          const rawWav = path.join(tmpDir, 'audio-raw.wav');
          await runCmd(
            'ffmpeg',
            [
              '-y', '-hide_banner', '-loglevel', 'error',
              '-i', clipMp4,
              '-af', `aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${finalDur.toFixed(3)},atrim=0:${finalDur.toFixed(3)},asetpts=PTS-STARTPTS`,
              '-vn', '-c:a', 'pcm_s16le', rawWav,
            ],
            { timeoutMs: 90_000 },
          );

          let audioWav = rawWav;
          if (!noLoudnorm) {
            const measured = await measureLoudness(rawWav, { targetLufs, truePeak: -1.5, lra: 11 });
            const normWav = path.join(tmpDir, 'audio-norm.wav');
            loudnormInfo = await applyPass2Loudnorm(rawWav, normWav, finalDur, measured, {
              targetLufs,
              truePeak: -1.5,
              lra: 11,
            });
            if (loudnormInfo.applied) {
              audioWav = normWav;
            }
          }

          const vFilters = [];
          let outTag = 'v_layout';
          if (layout === 'split-2face') {
            vFilters.push('[0:v]split=2[left_in][right_in]');
            vFilters.push('[left_in]crop=iw/2:ih:0:0,scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960[top_face]');
            vFilters.push('[right_in]crop=iw/2:ih:iw/2:0,scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960[bot_face]');
            vFilters.push('[top_face][bot_face]vstack=inputs=2,drawbox=x=0:y=958:w=1080:h=4:color=white@0.85:t=fill,fps=30,format=yuv420p[v_layout]');
          } else if (layout === 'active-speaker') {
            vFilters.push('[0:v]crop=iw/2:ih:0:0,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p[v_layout]');
          } else {
            vFilters.push('[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p[v_layout]');
          }

          const podFfArgs = [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-i', clipMp4,
            '-i', audioWav,
          ];
          if (subsPath || title) {
            let cues = subsPath ? parseSrtOrVtt(fs.readFileSync(subsPath, 'utf8')) : [];
            if (start > 0 && cues.length > 0) {
              cues = cues
                .map((c) => ({ ...c, start: Math.max(0, c.start - start), end: c.end - start }))
                .filter((c) => c.end > 0 && c.start < finalDur);
            }
            const assText = buildAssContent(cues, {
              width: 1080,
              height: 1920,
              style,
              position: layout === 'split-2face' ? 'center_seam' : 'bottom_safe',
              highlightWords,
              title,
              titleDuration: finalDur,
            });
            const assPath = path.join(tmpDir, 'podcast.ass');
            fs.writeFileSync(assPath, assText, 'utf8');
            appendSubtitleBurnFilter({
              assPath,
              escapeFilterPath: escapeFfmpegFilterPath,
              ffArgs: podFfArgs,
              vFilters,
              curV: outTag,
              outTag: 'v_sub',
              width: 1080,
              height: 1920,
              duration: finalDur,
              tmpDir,
            });
            outTag = 'v_sub';
          }

          const finalTmp = path.join(tmpDir, 'podcast-out.mp4');
          podFfArgs.push(
            '-filter_complex', vFilters.join(';'),
            '-map', `[${outTag}]`,
            '-map', '1:a:0',
            '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
            '-movflags', '+faststart',
            '-t', finalDur.toFixed(3),
            finalTmp,
          );
          await runCmd('ffmpeg', podFfArgs, { timeoutMs: 180_000 });
          publishStagedFile(finalTmp, absOut, { sources });
        });

        const provenance = writeProvenance(absOut, {
          command: 'split-podcast',
          sources,
          settings: { layout, style, start, end, width: 1080, height: 1920, duration: finalDur, loudnorm: loudnormInfo },
        });

        return {
          out: absOut,
          provenance,
          layout,
          width: 1080,
          height: 1920,
          fps: 30,
          duration: finalDur,
          watermark: false,
          face_tracking: 'fallback',
          face_tracking_detail: {
            mode: 'half-frame-crop',
            top_region: 'left_half_1080x960',
            bottom_region: 'right_half_1080x960',
            reason: 'no_face_detector_configured',
          },
          loudnorm: loudnormInfo,
        };
      },
    });

    api.registerCommand({
      name: 'sub',
      summary: 'Burn styled ASS subtitles (karaoke, hormozi, editorial, clean) onto a video',
      usage: 'reels-studio sub <video> --srt <file> --out <file.mp4> [--style karaoke|hormozi|editorial|clean] [--highlight <w1,w2>] [--position bottom_safe|center_seam] [--title <text>]',
      async run({ args, flags }) {
        const videoArg = args[0];
        const srtArg = flags.srt ? String(flags.srt) : '';
        const outArg = flags.out ? String(flags.out) : '';
        if (!videoArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
        if (!srtArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--srt <file> is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.mp4> is required');

        const absVideo = path.resolve(videoArg);
        const absSrt = path.resolve(srtArg);
        if (!fs.existsSync(absVideo)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Video not found: ${videoArg}`);
        if (!fs.existsSync(absSrt)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${srtArg}`);

        const style = String(flags.style || 'karaoke');
        const position = String(flags.position || 'bottom_safe');
        if (!SUB_STYLES.has(style)) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown style "${style}"`);
        if (!SUB_POSITIONS.has(position)) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown position "${position}"`);

        const sources = [absVideo, absSrt];
        const absOut = guardNotOverwriteSource(outArg, sources);
        guardNotOverwriteSource(`${absOut}.provenance.json`, sources);

        const info = await probeMedia(absVideo);
        if (!info.videoStream) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'Input file has no video stream');

        const cues = parseSrtOrVtt(fs.readFileSync(absSrt, 'utf8'));
        const highlightWords = flags.highlight
          ? String(flags.highlight).split(',').map((w) => w.trim()).filter(Boolean)
          : [];
        const title = flags.title ? String(flags.title) : '';

        await withSafeTempDir('reels-studio-sub', async (tmpDir) => {
          const assPath = path.join(tmpDir, 'burn.ass');
          fs.writeFileSync(
            assPath,
            buildAssContent(cues, {
              width: info.width || 1080,
              height: info.height || 1920,
              style,
              position,
              highlightWords,
              title,
              titleDuration: info.videoDuration,
            }),
            'utf8',
          );
          const tmpOut = path.join(tmpDir, 'subbed.mp4');
          const subFfArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absVideo];
          const subFilters = [];
          appendSubtitleBurnFilter({
            assPath,
            escapeFilterPath: escapeFfmpegFilterPath,
            ffArgs: subFfArgs,
            vFilters: subFilters,
            curV: '0:v',
            outTag: 'v_sub',
            width: info.width || 1080,
            height: info.height || 1920,
            duration: info.videoDuration || info.duration || 10,
            tmpDir,
          });
          subFfArgs.push(
            '-filter_complex', subFilters.join(';'),
            '-map', '[v_sub]',
            '-map', '0:a?',
            '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
            '-c:a', 'copy',
            '-movflags', '+faststart',
            tmpOut,
          );
          await runCmd('ffmpeg', subFfArgs, { timeoutMs: 180_000 });
          publishStagedFile(tmpOut, absOut, { sources });
        });

        const provenance = writeProvenance(absOut, {
          command: 'sub',
          sources,
          settings: { style, position, cues_count: cues.length },
        });

        return {
          out: absOut,
          provenance,
          style,
          position,
          cues_count: cues.length,
          watermark: false,
        };
      },
    });
  },
};
