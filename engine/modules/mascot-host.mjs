// Reels Studio v3.1 — Audio-Reactive & Loop 3D Clay Mascot Host Module
// MIT License · Pure Node.js >= 20 ESM
// Zero external npm runtime deps, deterministic window.seek(t), default brand: Reels Studio

import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { REPO_ROOT, VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  atomicWriteFile,
  guardNotOverwriteSource,
  publishStagedFile,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { probeMedia } from './video.mjs';

export const DEFAULT_MASCOT_BRAND = 'Reels Studio';

// Phoneme viseme map aligned with standard mouth shapes (A..H, X)
export const RHUBARB_VISEME_MAP = Object.freeze({
  X: { open: 0.02, width: 0.72, shape: 'rest' },
  A: { open: 0.05, width: 0.80, shape: 'closed' },
  B: { open: 0.24, width: 0.86, shape: 'slightly_open' },
  C: { open: 0.56, width: 0.94, shape: 'open' },
  D: { open: 0.92, width: 1.00, shape: 'wide_open' },
  E: { open: 0.62, width: 0.70, shape: 'rounded' },
  F: { open: 0.34, width: 0.56, shape: 'puckered' },
  G: { open: 0.28, width: 0.78, shape: 'teeth_lip' },
  H: { open: 0.44, width: 0.82, shape: 'tongue_open' },
});

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function safeJsonForScript(obj) {
  const json = JSON.stringify(obj === undefined ? null : obj) ?? 'null';
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function assertStrictHexColor(raw, label = 'color') {
  if (typeof raw !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid ${label}: expected strict #RRGGBB hex string`);
  }
  const s = raw.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(s)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid ${label} "${raw}": expected strict #RRGGBB hex`);
  }
  return s.toUpperCase();
}

export function assertCssHexColor(raw, label = 'color') {
  if (typeof raw !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid ${label}: expected #RGB/#RRGGBB hex string`);
  }
  const s = raw.trim();
  if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid ${label} "${raw}": expected #RGB/#RRGGBB/#RRGGBBAA hex`);
  }
  return s.toUpperCase();
}

export function assertDimensionInt(raw, label = 'dimension', min = 64, max = 4096, requireEven = true) {
  if (typeof raw === 'boolean' || raw === null || raw === undefined || String(raw).trim() === '') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid ${label} "${raw}": expected integer in ${min}..${max}`);
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max || (requireEven && n % 2 !== 0)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid ${label} "${raw}": expected ${requireEven ? 'even ' : ''}integer in ${min}..${max}`,
    );
  }
  return n;
}

export function assertFpsRange(raw, min = 1, max = 120) {
  if (typeof raw === 'boolean' || raw === null || raw === undefined || String(raw).trim() === '') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid fps "${raw}": expected number in ${min}..${max}`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid fps "${raw}": expected number in ${min}..${max}`);
  }
  return n;
}

export function assertDurationValue(raw, { allowZero = false, max = 600, label = 'duration' } = {}) {
  if (typeof raw === 'boolean' || raw === null || raw === undefined || String(raw).trim() === '') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid ${label} "${raw}": expected finite number`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || (!allowZero && n <= 0) || n > max) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid ${label} "${raw}": expected finite number ${allowZero ? '>= 0' : '> 0'} and <= ${max}`,
    );
  }
  return n;
}

export function assertRegularFileNoSymlink(filePath, label = 'File') {
  if (!filePath || typeof filePath !== 'string' || !filePath.trim()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} path is required`);
  }
  const abs = path.resolve(filePath);
  let lst;
  try {
    lst = fs.lstatSync(abs);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} not found: ${filePath}`);
  }
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} must be a regular non-symlink file: ${filePath}`);
  }
  return { abs, stat: lst };
}

export function parseRhubarbMouthCues(input) {
  if (!input) return [];
  let data = input;
  if (typeof input === 'string') {
    const { abs } = assertRegularFileNoSymlink(input, 'Rhubarb mouth cues JSON');
    try {
      data = JSON.parse(fs.readFileSync(abs, 'utf8'));
    } catch {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in mouth cues file: ${input}`);
    }
  }
  const rawCues = Array.isArray(data) ? data : data?.mouthCues;
  if (!Array.isArray(rawCues)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Mouth cues JSON must contain a mouthCues array');
  }
  return rawCues
    .map((c) => {
      const start = Number(c?.start);
      const end = Number(c?.end);
      const val = String(c?.value || 'X').trim().toUpperCase();
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
      const viseme = RHUBARB_VISEME_MAP[val] || RHUBARB_VISEME_MAP.X;
      return {
        start: Number(start.toFixed(4)),
        end: Number(end.toFixed(4)),
        value: RHUBARB_VISEME_MAP[val] ? val : 'X',
        open: viseme.open,
        width: viseme.width,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.start - b.start);
}

export function buildBlinkSchedule(durationSec, chapterStarts = [], enableBlink = true) {
  if (!enableBlink) return [];
  const dur = Math.max(0.5, Number(durationSec) || 2.0);
  if (dur <= 2.5) {
    return [Number((dur * 0.72).toFixed(3))];
  }
  const blinks = [];
  let cursor = 1.65;
  let stepIdx = 0;
  while (cursor < dur - 0.5) {
    const nearCut = (chapterStarts || []).some((cs) => Math.abs(cs - cursor) < 0.42);
    const candidate = nearCut ? cursor + 0.45 : cursor;
    if (candidate < dur - 0.4) {
      blinks.push(Number(candidate.toFixed(3)));
    }
    cursor += 3.05 + ((stepIdx % 3) * 0.25);
    stepIdx++;
  }
  return blinks;
}

export function analyzePcmRmsEnvelope(pcmInt16Buffer, {
  sampleRate = 48_000,
  fps = 30,
  durationSec = null,
  chapterStarts = [],
  enableBlink = true,
} = {}) {
  const totalSamples = Math.floor(pcmInt16Buffer.length / 2);
  const actualDur = totalSamples / sampleRate;
  const dur = Number.isFinite(Number(durationSec)) && Number(durationSec) > 0
    ? Number(durationSec)
    : Math.max(0.5, actualDur);
  const samplesPerFrame = Math.max(1, Math.round(sampleRate / fps));
  const frameCount = Math.max(1, Math.round(dur * fps));
  const rawRms = [];

  for (let f = 0; f < frameCount; f++) {
    const s0 = f * samplesPerFrame;
    const s1 = Math.min(totalSamples, s0 + samplesPerFrame);
    if (s0 >= totalSamples) {
      rawRms.push(0);
      continue;
    }
    let sumSq = 0;
    const count = s1 - s0;
    for (let i = s0; i < s1; i++) {
      const sample = pcmInt16Buffer.readInt16LE(i * 2) / 32768;
      sumSq += sample * sample;
    }
    rawRms.push(Math.sqrt(sumSq / Math.max(1, count)));
  }

  const activeVals = rawRms.filter((v) => v > 0.008).sort((a, b) => a - b);
  const peakRaw = rawRms.reduce((m, v) => Math.max(m, v), 0);
  const p95Raw = activeVals.length
    ? activeVals[Math.min(activeVals.length - 1, Math.floor(activeVals.length * 0.95))]
    : Math.max(0.05, peakRaw);
  const normBase = Math.max(0.02, p95Raw);

  // Asymmetric attack/release smoothing + noise gate < 0.045
  const frames = [];
  let env = 0;
  for (let i = 0; i < rawRms.length; i++) {
    let norm = clamp(rawRms[i] / normBase, 0, 1);
    if (norm < 0.045) norm = 0;
    const coef = norm > env ? 0.56 : 0.26;
    env = env + (norm - env) * coef;
    frames.push(Number(clamp(env, 0, 1).toFixed(3)));
  }

  const activeCount = frames.filter((v) => v > 0.08).length;
  const blinks = buildBlinkSchedule(dur, chapterStarts, enableBlink);
  const glances = (chapterStarts || [])
    .filter((t) => Number.isFinite(t) && t > 0.4 && t < dur - 0.5)
    .map((t) => Number(t.toFixed(3)));

  return {
    fps,
    duration: Number(dur.toFixed(3)),
    frame_count: frames.length,
    peak_rms_raw: Number(peakRaw.toFixed(5)),
    p95_rms_raw: Number(p95Raw.toFixed(5)),
    active_ratio: Number((activeCount / Math.max(1, frames.length)).toFixed(3)),
    frames,
    blinks,
    glances,
  };
}

export async function computeAudioRms30fps(audioPath, {
  fps = 30,
  chapterStarts = [],
  enableBlink = true,
} = {}) {
  const safeFps = assertFpsRange(fps);
  if (!audioPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Audio file path is required for RMS mode');
  }
  const { abs: absAudio } = assertRegularFileNoSymlink(audioPath, 'Audio file');
  const media = await probeMedia(absAudio);
  if (!media.audioStream || !Number.isFinite(media.duration) || media.duration <= 0.01) {
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      `Audio file has no playable audio stream or zero duration: ${audioPath}`,
    );
  }

  return withSafeTempDir('reels-mascot-rms', async (tmpDir) => {
    const pcmPath = path.join(tmpDir, 'mono_48k.s16');
    await runCmd(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', absAudio,
        '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le',
        pcmPath,
      ],
      { timeoutMs: 60_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );
    const pcmBuf = fs.readFileSync(pcmPath);
    if (pcmBuf.length < 32) {
      throw new ReelsStudioError(
        ERROR_CODES.SOURCE_INVALID,
        `Decoded audio stream is empty or unreadable: ${audioPath}`,
      );
    }
    return analyzePcmRmsEnvelope(pcmBuf, {
      sampleRate: 48_000,
      fps: safeFps,
      durationSec: media.duration,
      chapterStarts,
      enableBlink,
    });
  });
}

export function encodeAvatarToDataUri(avatarPath) {
  if (!avatarPath) return null;
  const { abs, stat } = assertRegularFileNoSymlink(avatarPath, 'Avatar image');
  const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
  if (stat.size <= 0 || stat.size > MAX_AVATAR_BYTES) {
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      `Avatar file size out of range (1B..10MB): ${avatarPath} (${stat.size} bytes)`,
    );
  }
  const buf = fs.readFileSync(abs);
  let mime = null;
  if (
    buf.length >= 8
    && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47
    && buf[4] === 0x0D && buf[5] === 0x0A && buf[6] === 0x1A && buf[7] === 0x0A
  ) {
    mime = 'image/png';
  } else if (buf.length >= 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
    mime = 'image/jpeg';
  } else if (
    buf.length >= 12
    && buf.subarray(0, 4).toString('ascii') === 'RIFF'
    && buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    mime = 'image/webp';
  }
  if (!mime) {
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      `Avatar image must have valid PNG, JPEG, or WebP magic bytes: ${avatarPath}`,
    );
  }
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export function buildMascotSvgMarkup({
  brand = DEFAULT_MASCOT_BRAND,
  accent = '#E85A2A',
  bg = '#0D0C0B',
  avatarDataUri = null,
  showMouth = false,
  svgId = 'mascot-svg',
  idPrefix = 'mascot',
} = {}) {
  const safeAccent = assertStrictHexColor(accent, 'accent');
  const safeBg = assertStrictHexColor(bg, 'bg');
  const safeBrand = escapeHtml(brand || DEFAULT_MASCOT_BRAND);
  const safeSvgId = escapeHtml(String(svgId || 'mascot-svg').replace(/[^a-zA-Z0-9_-]/g, '') || 'mascot-svg');
  const p = String(idPrefix || 'mascot').replace(/[^a-zA-Z0-9_-]/g, '') || 'mascot';

  const mouthLayer = showMouth
    ? `<ellipse id="${p}-mouth" cx="210" cy="272" rx="18" ry="2.2" fill="${safeAccent}" fill-opacity="0.92" />`
    : '';

  if (avatarDataUri) {
    return `<svg id="${safeSvgId}" viewBox="0 0 420 420" fill="none" aria-label="${safeBrand} Mascot">
  <defs>
    <radialGradient id="${p}AuraGrad" cx="50%" cy="54%" r="50%">
      <stop offset="0%" stop-color="${safeAccent}" stop-opacity="0.42" />
      <stop offset="48%" stop-color="${safeAccent}" stop-opacity="0.14" />
      <stop offset="100%" stop-color="${safeBg}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="${p}ShadowGrad" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0.72" />
      <stop offset="100%" stop-color="#000000" stop-opacity="0" />
    </radialGradient>
  </defs>
  <g id="${p}-aura-g" transform="translate(210 232) scale(1)">
    <circle cx="0" cy="0" r="205" fill="url(#${p}AuraGrad)" />
  </g>
  <ellipse id="${p}-shadow" cx="210" cy="380" rx="124" ry="22" fill="url(#${p}ShadowGrad)" />
  <g id="${p}-head-g" transform="translate(210 236) rotate(0) scale(1 1) translate(-210 -236)">
    <g id="${p}-ant-g" transform="translate(210 106) rotate(0) translate(-210 -106)"></g>
    <image href="${escapeHtml(avatarDataUri)}" x="62" y="64" width="296" height="296" preserveAspectRatio="xMidYMid meet" />
    <g id="${p}-eyes-g" transform="translate(0 0)">
      <g id="${p}-eye-l" transform="translate(174 244) scale(1 1) translate(-174 -244)"></g>
      <g id="${p}-eye-r" transform="translate(246 244) scale(1 1) translate(-246 -244)"></g>
    </g>
    ${mouthLayer}
  </g>
</svg>`;
  }

  return `<svg id="${safeSvgId}" viewBox="0 0 420 420" fill="none" aria-label="${safeBrand} Mascot">
  <defs>
    <radialGradient id="${p}AuraGrad" cx="50%" cy="54%" r="50%">
      <stop offset="0%" stop-color="${safeAccent}" stop-opacity="0.44" />
      <stop offset="48%" stop-color="#B63712" stop-opacity="0.16" />
      <stop offset="100%" stop-color="${safeBg}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="${p}ShadowGrad" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0.72" />
      <stop offset="100%" stop-color="#000000" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="${p}ClayBodyGrad" cx="42%" cy="28%" r="72%">
      <stop offset="0%" stop-color="#F78552" />
      <stop offset="38%" stop-color="#E25426" />
      <stop offset="76%" stop-color="#B13010" />
      <stop offset="100%" stop-color="#691605" />
    </radialGradient>
    <radialGradient id="${p}ClayEarGrad" cx="40%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#EB6E3D" />
      <stop offset="68%" stop-color="#B03312" />
      <stop offset="100%" stop-color="#601505" />
    </radialGradient>
    <radialGradient id="${p}ClayInnerEarGrad" cx="45%" cy="40%" r="65%">
      <stop offset="0%" stop-color="#70200D" />
      <stop offset="100%" stop-color="#3B0D04" />
    </radialGradient>
    <radialGradient id="${p}ClayHighlightGrad" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#FFB996" stop-opacity="0.30" />
      <stop offset="100%" stop-color="#FFB996" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="${p}BrassBallGrad" cx="35%" cy="28%" r="70%">
      <stop offset="0%" stop-color="#FFF4B8" />
      <stop offset="38%" stop-color="#E5B246" />
      <stop offset="78%" stop-color="#9A6612" />
      <stop offset="100%" stop-color="#4A2D05" />
    </radialGradient>
    <linearGradient id="${p}VisorGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#090A0D" />
      <stop offset="55%" stop-color="#111419" />
      <stop offset="100%" stop-color="#1A1F26" />
    </linearGradient>
    <radialGradient id="${p}EyeCreamGrad" cx="42%" cy="38%" r="64%">
      <stop offset="0%" stop-color="#FFFFFF" />
      <stop offset="68%" stop-color="#FFF5DE" />
      <stop offset="100%" stop-color="#EAD8BA" />
    </radialGradient>
    <clipPath id="${p}VisorClip">
      <rect x="122" y="202" width="176" height="84" rx="42" />
    </clipPath>
  </defs>
  <g id="${p}-aura-g" transform="translate(210 232) scale(1)">
    <circle cx="0" cy="0" r="205" fill="url(#${p}AuraGrad)" />
  </g>
  <ellipse id="${p}-shadow" cx="210" cy="380" rx="124" ry="22" fill="url(#${p}ShadowGrad)" />
  <g id="${p}-head-g" transform="translate(210 236) rotate(0) scale(1 1) translate(-210 -236)">
    <g id="${p}-ant-g" transform="translate(210 106) rotate(0) translate(-210 -106)">
      <rect x="202" y="54" width="16" height="54" rx="8" fill="#171412" />
      <rect x="205" y="58" width="4" height="44" rx="2" fill="rgba(255,255,255,0.18)" />
      <circle cx="210" cy="46" r="23" fill="url(#${p}BrassBallGrad)" />
      <ellipse cx="202" cy="37" rx="8" ry="5.5" transform="rotate(-24 202 37)" fill="#FFFDF0" fill-opacity="0.72" />
    </g>
    <g id="${p}-ears-g">
      <circle cx="116" cy="122" r="36" fill="url(#${p}ClayEarGrad)" />
      <circle cx="116" cy="124" r="19" fill="url(#${p}ClayInnerEarGrad)" />
      <circle cx="304" cy="122" r="36" fill="url(#${p}ClayEarGrad)" />
      <circle cx="304" cy="124" r="19" fill="url(#${p}ClayInnerEarGrad)" />
    </g>
    <path d="M210 102 C298 102, 354 138, 354 234 C354 328, 304 366, 210 366 C116 366, 66 328, 66 234 C66 138, 122 102, 210 102 Z" fill="url(#${p}ClayBodyGrad)" />
    <ellipse cx="168" cy="148" rx="74" ry="38" transform="rotate(-14 168 148)" fill="url(#${p}ClayHighlightGrad)" />
    <path d="M118 118 C148 106, 272 106, 302 118" stroke="rgba(255, 218, 194, 0.34)" stroke-width="3" stroke-linecap="round" />
    <path d="M132 346 C174 358, 246 358, 288 346" stroke="rgba(255, 162, 114, 0.22)" stroke-width="4" stroke-linecap="round" />
    <rect x="119" y="199" width="182" height="90" rx="45" fill="rgba(66,14,4,0.45)" />
    <rect x="122" y="202" width="176" height="84" rx="42" fill="url(#${p}VisorGrad)" stroke="rgba(255,190,150,0.16)" stroke-width="2" />
    <path d="M148 212 C180 207, 240 207, 272 212" stroke="rgba(255,255,255,0.15)" stroke-width="2.5" stroke-linecap="round" />
    <g clip-path="url(#${p}VisorClip)">
      <g id="${p}-eyes-g" transform="translate(0 0)">
        <g id="${p}-eye-l" transform="translate(174 244) scale(1 1) translate(-174 -244)">
          <circle cx="174" cy="244" r="19" fill="url(#${p}EyeCreamGrad)" />
          <circle cx="168" cy="237" r="4.5" fill="#FFFFFF" fill-opacity="0.92" />
        </g>
        <g id="${p}-eye-r" transform="translate(246 244) scale(1 1) translate(-246 -244)">
          <circle cx="246" cy="244" r="19" fill="url(#${p}EyeCreamGrad)" />
          <circle cx="240" cy="237" r="4.5" fill="#FFFFFF" fill-opacity="0.92" />
        </g>
      </g>
      ${mouthLayer}
    </g>
  </g>
</svg>`;
}

export function buildMascotSeekScript({
  mode = 'loop',
  duration = 2.0,
  rmsData = null,
  mouthCues = null,
  enableBlink = true,
} = {}) {
  const safeMode = mode === 'rms' ? 'rms' : 'loop';
  const payload = {
    mode: safeMode,
    duration: Number((duration || 2.0).toFixed(3)),
    enableBlink: Boolean(enableBlink),
    rms: rmsData || { fps: 30, frames: [0], blinks: enableBlink ? [1.45] : [], glances: [] },
    mouthCues: Array.isArray(mouthCues) ? mouthCues : [],
  };

  return `
const MASCOT_CFG = ${safeJsonForScript(payload)};
function updateMascotRig(tSec) {
  const headG = document.getElementById('mascot-head-g');
  const antG = document.getElementById('mascot-ant-g');
  const eyesG = document.getElementById('mascot-eyes-g');
  const eyeL = document.getElementById('mascot-eye-l');
  const eyeR = document.getElementById('mascot-eye-r');
  const auraG = document.getElementById('mascot-aura-g');
  const shadowEl = document.getElementById('mascot-shadow');
  const mouthEl = document.getElementById('mascot-mouth');
  if (!headG) return;

  let ty = 0;
  let sx = 1;
  let sy = 1;
  let tilt = 0;
  let antTilt = 0;
  let blinkScaleY = 1;
  let eyeGlanceY = 0;
  let auraScale = 1;
  let shadowRx = 124;

  const blinks = MASCOT_CFG.enableBlink ? (MASCOT_CFG.rms.blinks || []) : [];
  for (let i = 0; i < blinks.length; i++) {
    const d = tSec - blinks[i];
    if (d >= 0 && d <= 0.16) {
      blinkScaleY = 1 - 0.92 * Math.sin((d / 0.16) * Math.PI);
      break;
    }
  }

  if (MASCOT_CFG.mode === 'loop') {
    const period = 2.0;
    const phase = ((tSec % period) + period) % period;
    const w = (2 * Math.PI * phase) / period;
    // Exact 2.00s cycle: +/-5 deg rock + double-bounce (~24px) seamless at t=0 and t=2.0
    tilt = 5.0 * Math.sin(w);
    const doubleBounce = 0.5 * (1 - Math.cos(2 * w));
    ty = -24.0 * doubleBounce;
    sy = 1 + 0.032 * doubleBounce;
    sx = 1 - 0.016 * doubleBounce;
    antTilt = -tilt * 1.45 + 3.2 * Math.sin(w - 0.35);
    auraScale = 0.96 + 0.06 * doubleBounce;
    shadowRx = 124 - 10 * doubleBounce;
  } else {
    const frames = MASCOT_CFG.rms.frames || [0];
    const fps = MASCOT_CFG.rms.fps || 30;
    const f = Math.max(0, Math.min(frames.length - 1, tSec * fps));
    const i0 = Math.floor(f);
    const i1 = Math.min(frames.length - 1, i0 + 1);
    const frac = f - i0;
    const rms = frames[i0] * (1 - frac) + frames[i1] * frac;
    const breathe = Math.sin(tSec * 2.25);
    const speechBob = Math.abs(Math.sin(tSec * 14.5)) * rms;
    ty = -2.8 * breathe - 13.5 * rms - 3.5 * speechBob;
    sy = 1 + 0.048 * rms + 0.008 * breathe;
    sx = 1 - 0.022 * rms - 0.004 * breathe;
    tilt = Math.sin(tSec * 3.1) * (1.2 + 3.4 * rms);
    antTilt = -tilt * 1.45 + Math.sin(tSec * 5.2 - 0.4) * (1.4 + 4.8 * rms);
    const glances = MASCOT_CFG.rms.glances || [];
    for (let i = 0; i < glances.length; i++) {
      const d = tSec - glances[i];
      if (d >= 0 && d <= 1.25) {
        eyeGlanceY = -9.5 * Math.sin((d / 1.25) * Math.PI);
        break;
      }
    }
    eyeGlanceY -= 2.2 * rms;
    auraScale = 0.96 + 0.08 * breathe + 0.14 * rms;
    shadowRx = 124 - 11 * rms;
  }

  headG.setAttribute('transform', 'translate(210 ' + (236 + ty).toFixed(2) + ') rotate(' + tilt.toFixed(2) + ') scale(' + sx.toFixed(4) + ' ' + sy.toFixed(4) + ') translate(-210 -236)');
  if (antG) antG.setAttribute('transform', 'translate(210 106) rotate(' + antTilt.toFixed(2) + ') translate(-210 -106)');
  if (eyesG) eyesG.setAttribute('transform', 'translate(0 ' + eyeGlanceY.toFixed(2) + ')');
  if (eyeL) eyeL.setAttribute('transform', 'translate(174 244) scale(1 ' + blinkScaleY.toFixed(3) + ') translate(-174 -244)');
  if (eyeR) eyeR.setAttribute('transform', 'translate(246 244) scale(1 ' + blinkScaleY.toFixed(3) + ') translate(-246 -244)');
  if (auraG) auraG.setAttribute('transform', 'translate(210 232) scale(' + auraScale.toFixed(3) + ')');
  if (shadowEl) shadowEl.setAttribute('rx', shadowRx.toFixed(1));

  if (mouthEl && Array.isArray(MASCOT_CFG.mouthCues) && MASCOT_CFG.mouthCues.length) {
    let open = 0.04;
    let widthRatio = 0.75;
    for (let i = 0; i < MASCOT_CFG.mouthCues.length; i++) {
      const mc = MASCOT_CFG.mouthCues[i];
      if (tSec >= mc.start && tSec <= mc.end) {
        open = mc.open;
        widthRatio = mc.width;
        break;
      }
    }
    mouthEl.setAttribute('rx', (20 * widthRatio).toFixed(2));
    mouthEl.setAttribute('ry', (2.0 + 9.5 * open).toFixed(2));
  }
}
`;
}

export function buildMascotHtml({
  mode = 'loop',
  brand = DEFAULT_MASCOT_BRAND,
  accent = '#E85A2A',
  bg = '#0D0C0B',
  width = 420,
  height = 420,
  fps = 30,
  duration = 2.0,
  rmsData = null,
  mouthCues = null,
  avatarDataUri = null,
  enableBlink = true,
} = {}) {
  const safeMode = mode === 'rms' ? 'rms' : 'loop';
  const safeWidth = assertDimensionInt(width, 'width', 64, 4096, true);
  const safeHeight = assertDimensionInt(height, 'height', 64, 4096, true);
  const safeFps = assertFpsRange(fps);
  const safeAccent = assertStrictHexColor(accent, 'accent');
  const safeBg = assertStrictHexColor(bg, 'bg');
  const durNum = assertDurationValue(duration, { allowZero: true, label: 'duration' });
  const safeDur = safeMode === 'loop'
    ? (durNum > 0 ? durNum : 2.0)
    : (durNum > 0 ? durNum : (rmsData?.duration || 4.0));
  const showMouth = Array.isArray(mouthCues) && mouthCues.length > 0;
  const svgMarkup = buildMascotSvgMarkup({ brand, accent: safeAccent, bg: safeBg, avatarDataUri, showMouth });
  const seekScript = buildMascotSeekScript({
    mode: safeMode,
    duration: safeDur,
    rmsData,
    mouthCues,
    enableBlink,
  });

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${safeWidth}, height=${safeHeight}" />
  <title>${escapeHtml(brand || DEFAULT_MASCOT_BRAND)} Mascot Host</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${safeWidth}px;
      height: ${safeHeight}px;
      background: ${safeBg};
      overflow: hidden;
      display: grid;
      place-items: center;
    }
    #mascot-svg {
      width: ${safeWidth}px;
      height: ${safeHeight}px;
      display: block;
    }
  </style>
</head>
<body data-duration="${safeDur.toFixed(3)}">
  ${svgMarkup}
  <script>
    window.DURATION = ${safeDur.toFixed(3)};
    window.FPS = ${safeFps};
    ${seekScript}
    window.seek = function(t) {
      updateMascotRig(Number(t) || 0);
    };
    window.seek(0);
    window.ready = true;
  </script>
</body>
</html>
`;
}

export async function renderMascotHost({
  mode = 'loop',
  audioPath = '',
  mouthCuesPath = '',
  brand = DEFAULT_MASCOT_BRAND,
  avatarPath = '',
  accent = '#E85A2A',
  bg = '#0D0C0B',
  width = 420,
  height = 420,
  fps = 30,
  duration = 0,
  enableBlink = true,
  outPath = '',
  dryRun = false,
} = {}) {
  const safeMode = String(mode || 'loop').toLowerCase().trim();
  if (safeMode !== 'loop' && safeMode !== 'rms') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown mascot-host mode "${mode}" (valid: loop, rms)`);
  }
  const safeWidth = assertDimensionInt(width, 'width', 64, 4096, true);
  const safeHeight = assertDimensionInt(height, 'height', 64, 4096, true);
  const safeFps = assertFpsRange(fps);
  const safeAccent = assertStrictHexColor(accent, 'accent');
  const safeBg = assertStrictHexColor(bg, 'bg');
  const durInput = assertDurationValue(duration, { allowZero: true, label: 'duration' });

  let rmsData = null;
  if (safeMode === 'rms') {
    if (!audioPath) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--audio <voice.wav> is required when --mode rms');
    }
    rmsData = await computeAudioRms30fps(audioPath, { fps: safeFps, enableBlink });
  } else {
    const loopDur = durInput > 0 ? durInput : 2.0;
    rmsData = {
      fps: safeFps,
      duration: loopDur,
      frame_count: Math.round(loopDur * safeFps),
      frames: new Array(Math.max(1, Math.round(loopDur * safeFps))).fill(0),
      blinks: enableBlink ? [Number((loopDur * 0.72).toFixed(3))] : [],
      glances: [],
    };
  }

  const mouthCues = mouthCuesPath ? parseRhubarbMouthCues(mouthCuesPath) : [];
  const avatarDataUri = avatarPath ? encodeAvatarToDataUri(avatarPath) : null;
  const resolvedDur = safeMode === 'loop'
    ? (durInput > 0 ? durInput : 2.0)
    : (durInput > 0 ? durInput : rmsData.duration);

  const html = buildMascotHtml({
    mode: safeMode,
    brand: brand || DEFAULT_MASCOT_BRAND,
    accent: safeAccent,
    bg: safeBg,
    width: safeWidth,
    height: safeHeight,
    fps: safeFps,
    duration: resolvedDur,
    rmsData,
    mouthCues,
    avatarDataUri,
    enableBlink,
  });

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      mode: safeMode,
      brand: brand || DEFAULT_MASCOT_BRAND,
      width: safeWidth,
      height: safeHeight,
      fps: safeFps,
      duration_sec: Number(resolvedDur.toFixed(3)),
      loop_frames: Math.round(resolvedDur * fps),
      rms_frames: rmsData.frames.length,
      mouth_cues_count: mouthCues.length,
      has_custom_avatar: Boolean(avatarDataUri),
      html_bytes: Buffer.byteLength(html, 'utf8'),
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
    };
  }

  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <mascot.mp4|html> is required');
  }
  const sources = [audioPath, mouthCuesPath, avatarPath].filter(Boolean).map((s) => path.resolve(s));
  const absOut = guardNotOverwriteSource(outPath, sources);
  const ext = path.extname(absOut).toLowerCase();

  if (ext === '.html' || ext === '.htm') {
    atomicWriteFile(absOut, html, { sources });
    return {
      ok: true,
      mode: safeMode,
      brand: brand || DEFAULT_MASCOT_BRAND,
      width: safeWidth,
      height: safeHeight,
      fps: safeFps,
      duration_sec: Number(resolvedDur.toFixed(3)),
      rms_frames: rmsData.frames.length,
      mouth_cues_count: mouthCues.length,
      out: absOut,
      sha256: sha256File(absOut),
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
    };
  }

  const pyBin = whichBin(['python3', 'python']);
  const rendererPath = path.join(REPO_ROOT, 'scripts', 'render-html-motion.py');
  if (!pyBin || !fs.existsSync(rendererPath)) {
    throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'python3 + render-html-motion.py required for MP4 mascot render', { exitCode: 2 });
  }

  await withSafeTempDir('reels-mascot-render', async (tmpDir) => {
    const htmlFile = path.join(tmpDir, 'mascot.html');
    const stagedMp4 = path.join(tmpDir, 'mascot.mp4');
    fs.writeFileSync(htmlFile, html, 'utf8');
    await runCmd(
      pyBin,
      [
        rendererPath,
        htmlFile,
        '--out', stagedMp4,
        '--width', String(safeWidth),
        '--height', String(safeHeight),
        '--fps', String(safeFps),
        '--duration', String(resolvedDur),
      ],
      { timeoutMs: 240_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );
    publishStagedFile(stagedMp4, absOut, { sources });
  });

  return {
    ok: true,
    mode: safeMode,
    brand: brand || DEFAULT_MASCOT_BRAND,
    width: safeWidth,
    height: safeHeight,
    fps: safeFps,
    duration_sec: Number(resolvedDur.toFixed(3)),
    rms_frames: rmsData.frames.length,
    mouth_cues_count: mouthCues.length,
    out: absOut,
    sha256: sha256File(absOut),
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

export default {
  name: 'mascot-host',
  version: VERSION,
  provides: ['mascot-host'],
  needs: ['env', 'video', 'scenes'],

  register(api) {
    api.registerService('mascot-host', {
      DEFAULT_MASCOT_BRAND,
      RHUBARB_VISEME_MAP,
      parseRhubarbMouthCues,
      buildBlinkSchedule,
      analyzePcmRmsEnvelope,
      computeAudioRms30fps,
      encodeAvatarToDataUri,
      buildMascotSvgMarkup,
      buildMascotSeekScript,
      buildMascotHtml,
      renderMascotHost,
    });

    api.registerCommand({
      name: 'mascot-host',
      summary: 'Render 3D Clay Mascot Host in 2.00s seamless loop or 30fps RMS + mouth-cue lip-sync mode',
      usage: 'reels-studio mascot-host [--mode loop|rms] [--audio voice.wav] [--mouth-cues cues.json] [--brand "Reels Studio"] [--avatar face.png] [--out mascot.mp4|html] [--dry-run]',
      async run({ flags }) {
        return renderMascotHost({
          mode: flags.mode ? String(flags.mode) : 'loop',
          audioPath: flags.audio ? String(flags.audio) : '',
          mouthCuesPath: flags['mouth-cues'] ? String(flags['mouth-cues']) : '',
          brand: flags.brand ? String(flags.brand) : DEFAULT_MASCOT_BRAND,
          avatarPath: flags.avatar ? String(flags.avatar) : '',
          accent: flags.accent !== undefined ? flags.accent : '#E85A2A',
          bg: flags.bg !== undefined ? flags.bg : '#0D0C0B',
          width: flags.width !== undefined ? flags.width : 420,
          height: flags.height !== undefined ? flags.height : 420,
          fps: flags.fps !== undefined ? flags.fps : 30,
          duration: flags.duration !== undefined ? flags.duration : 0,
          enableBlink: !flags['no-blink'],
          outPath: flags.out ? String(flags.out) : '',
          dryRun: Boolean(flags['dry-run']),
        });
      },
    });

    api.registerMcpTool({
      name: 'reels_mascot_host',
      description: 'Render 3D Clay Mascot Host (default brand Reels Studio) in loop (2.00s 60-frame seamless) or audio RMS + mouthCues mode',
      inputSchema: {
        type: 'object',
        properties: {
          mode: { type: 'string', description: 'loop | rms' },
          audio: { type: 'string' },
          mouth_cues: { type: 'string' },
          brand: { type: 'string' },
          avatar: { type: 'string' },
          accent: { type: 'string' },
          bg: { type: 'string' },
          width: { type: 'number' },
          height: { type: 'number' },
          fps: { type: 'number' },
          duration: { type: 'number' },
          out: { type: 'string' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.mode) flags.mode = String(args.mode);
        if (args.audio) flags.audio = String(args.audio);
        if (args.mouth_cues) flags['mouth-cues'] = String(args.mouth_cues);
        if (args.brand) flags.brand = String(args.brand);
        if (args.avatar) flags.avatar = String(args.avatar);
        if (args.accent) flags.accent = String(args.accent);
        if (args.bg) flags.bg = String(args.bg);
        if (args.width !== undefined) flags.width = String(args.width);
        if (args.height !== undefined) flags.height = String(args.height);
        if (args.fps !== undefined) flags.fps = String(args.fps);
        if (args.duration !== undefined) flags.duration = String(args.duration);
        if (args.out) flags.out = String(args.out);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('mascot-host', [], flags);
      },
    });
  },
};
