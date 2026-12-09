// Reels Studio v3.0 — Tonal Auto-SFX Engine (80% Waveform + 20% Visual · 24 Musical Keys · 10 Tonal DSP SFX)
// Pure Node.js >= 20 ESM, zero external runtime dependencies, MIT License (@zero-paywall = true, @zero-watermark = true)

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  atomicWriteFile,
  guardNotOverwriteSource,
  publishStagedFile,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { probeMedia } from './video.mjs';
import {
  assertDurationValue,
  assertFpsRange,
  assertRegularFileNoSymlink,
} from './mascot-host.mjs';

const SAMPLE_RATE = 48_000;
const CHANNELS = 2;
const ANALYSIS_SR = 22_050;
const ANALYSIS_MAX_SEC = 300;

const NOTE_NAMES = Object.freeze(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']);
const NOTE_ALIAS = Object.freeze({
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4,
  F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
});

// Krumhansl-Schmuckler tonal key profiles (music theory standard)
const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const CAMELOT_MAJOR = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
const CAMELOT_MINOR = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export const TONAL_KEYS = Object.freeze(
  NOTE_NAMES.flatMap((note, idx) => [
    Object.freeze({
      key: note,
      root: note,
      semitone: idx,
      mode: 'major',
      root_hz: Number(midiToHz(48 + idx).toFixed(2)),
      camelot: CAMELOT_MAJOR[idx],
      scale_semitones: Object.freeze([0, 2, 4, 5, 7, 9, 11]),
    }),
    Object.freeze({
      key: `${note}m`,
      root: note,
      semitone: idx,
      mode: 'minor',
      root_hz: Number(midiToHz(48 + idx).toFixed(2)),
      camelot: CAMELOT_MINOR[idx],
      scale_semitones: Object.freeze([0, 2, 3, 5, 7, 8, 10]),
    }),
  ]),
);

const TONAL_KEY_MAP = new Map(TONAL_KEYS.map((k) => [k.key, k]));

export const TONAL_SFX_TYPES = Object.freeze([
  { id: 'tonal-riser', name_vi: 'Đẩy cao trào đúng cung nhạc', category: 'transition', default_dur: 1.8, anchor: 'end' },
  { id: 'tonal-whoosh', name_vi: 'Quét chuyển cảnh hòa âm', category: 'transition', default_dur: 0.75, anchor: 'center' },
  { id: 'tonal-hit', name_vi: 'Cú đánh điện ảnh đúng nốt gốc', category: 'impact', default_dur: 1.4, anchor: 'start' },
  { id: 'tonal-swell', name_vi: 'Swell dây cảm xúc (Đám cưới / Vlog)', category: 'emotion', default_dur: 2.4, anchor: 'center' },
  { id: 'tonal-drop', name_vi: 'Sub-bass kéo trầm đúng cung', category: 'impact', default_dur: 1.5, anchor: 'start' },
  { id: 'tonal-sparkle', name_vi: 'Chuông rải hợp âm highlight', category: 'accent', default_dur: 1.1, anchor: 'start' },
  { id: 'tonal-braam', name_vi: 'Kèn trầm điện ảnh (Cinematic Braam)', category: 'impact', default_dur: 2.0, anchor: 'start' },
  { id: 'tonal-reverse', name_vi: 'Hút ngược chuẩn bị điểm cắt', category: 'transition', default_dur: 1.1, anchor: 'end' },
  { id: 'tonal-pulse', name_vi: 'Nhịp bass căng thẳng khớp cung', category: 'rhythm', default_dur: 1.6, anchor: 'start' },
  { id: 'tonal-drone', name_vi: 'Nền không gian lót khoảng lặng', category: 'atmosphere', default_dur: 2.6, anchor: 'center' },
]);

const TONAL_SFX_MAP = new Map(TONAL_SFX_TYPES.map((s) => [s.id, s]));

export const UI_MICRO_SFX_TYPES = Object.freeze([
  { id: 'ui-click', name_vi: 'Click chuột gọn sạch', category: 'interaction', default_dur: 0.08, lead_frames_default: 2 },
  { id: 'ui-pop', name_vi: 'Pop hiện thẻ nổi', category: 'card', default_dur: 0.14, lead_frames_default: 2 },
  { id: 'ui-reticle-lock', name_vi: 'Khóa khung ngắm dữ liệu', category: 'focus', default_dur: 0.16, lead_frames_default: 2 },
  { id: 'ui-chapter-tick', name_vi: 'Gõ chuyển chương Header', category: 'chapter', default_dur: 0.11, lead_frames_default: 2 },
  { id: 'ui-bookmark-snap', name_vi: 'Bấm nút Lưu lại', category: 'cta', default_dur: 0.18, lead_frames_default: 2 },
  { id: 'ui-follow-chime', name_vi: 'Chuông Theo dõi kênh', category: 'cta', default_dur: 0.28, lead_frames_default: 2 },
  { id: 'ui-keystroke', name_vi: 'Phím cơ Terminal', category: 'typing', default_dur: 0.06, lead_frames_default: 1 },
  { id: 'ui-notify-ping', name_vi: 'Ping thông báo mới', category: 'alert', default_dur: 0.22, lead_frames_default: 2 },
  { id: 'ui-whoosh-soft', name_vi: 'Lướt chuyển cảnh nhẹ', category: 'transition', default_dur: 0.24, lead_frames_default: 3 },
  { id: 'ui-success-bell', name_vi: 'Chuông hoàn tất tác vụ', category: 'status', default_dur: 0.30, lead_frames_default: 2 },
  { id: 'ui-toggle-on', name_vi: 'Gạt bật công tắc', category: 'control', default_dur: 0.12, lead_frames_default: 2 },
  { id: 'ui-toggle-off', name_vi: 'Gạt tắt công tắc', category: 'control', default_dur: 0.12, lead_frames_default: 2 },
  { id: 'ui-hover-tap', name_vi: 'Chạm nhẹ qua nút', category: 'interaction', default_dur: 0.07, lead_frames_default: 2 },
  { id: 'ui-card-flip', name_vi: 'Lật thẻ giao diện', category: 'card', default_dur: 0.20, lead_frames_default: 2 },
  { id: 'ui-scan-sweep', name_vi: 'Tia quét dòng bảng', category: 'focus', default_dur: 0.26, lead_frames_default: 2 },
  { id: 'ui-badge-unlock', name_vi: 'Bật nhãn trạng thái', category: 'status', default_dur: 0.19, lead_frames_default: 2 },
  { id: 'ui-error-thud', name_vi: 'Gạt bỏ tin nhắn nhiễu', category: 'alert', default_dur: 0.15, lead_frames_default: 2 },
  { id: 'ui-countdown-beep', name_vi: 'Nhịp đếm quỹ đạo', category: 'rhythm', default_dur: 0.10, lead_frames_default: 2 },
  { id: 'ui-slide-in', name_vi: 'Trượt bảng điều khiển', category: 'transition', default_dur: 0.22, lead_frames_default: 3 },
  { id: 'ui-ripple-drop', name_vi: 'Sóng lan sau cú bấm', category: 'interaction', default_dur: 0.24, lead_frames_default: 2 },
]);

const UI_MICRO_SFX_MAP = new Map(UI_MICRO_SFX_TYPES.map((s) => [s.id, s]));

export const TONAL_PRESETS = Object.freeze({
  wedding: Object.freeze({
    id: 'wedding',
    name_vi: 'Đám cưới & Phóng sự cảm xúc',
    sfx_gain_db: -15,
    min_gap_sec: 2.2,
    max_cues_per_min: 14,
    valley_sfx: 'tonal-swell',
    surge_sfx: 'tonal-sparkle',
    scene_sfx: 'tonal-riser',
    accent_sfx: 'tonal-whoosh',
  }),
  podcast: Object.freeze({
    id: 'podcast',
    name_vi: 'Podcast & Chia sẻ chuyên gia',
    sfx_gain_db: -18,
    min_gap_sec: 2.8,
    max_cues_per_min: 10,
    valley_sfx: 'tonal-drone',
    surge_sfx: 'tonal-sparkle',
    scene_sfx: 'tonal-whoosh',
    accent_sfx: 'tonal-riser',
  }),
  vlog: Object.freeze({
    id: 'vlog',
    name_vi: 'Vlog, Reels & TikTok nhịp nhanh',
    sfx_gain_db: -14,
    min_gap_sec: 1.5,
    max_cues_per_min: 22,
    valley_sfx: 'tonal-reverse',
    surge_sfx: 'tonal-hit',
    scene_sfx: 'tonal-whoosh',
    accent_sfx: 'tonal-riser',
  }),
  cinematic: Object.freeze({
    id: 'cinematic',
    name_vi: 'Điện ảnh, Trailer & Bất động sản',
    sfx_gain_db: -13,
    min_gap_sec: 2.0,
    max_cues_per_min: 16,
    valley_sfx: 'tonal-riser',
    surge_sfx: 'tonal-braam',
    scene_sfx: 'tonal-drop',
    accent_sfx: 'tonal-hit',
  }),
  sales: Object.freeze({
    id: 'sales',
    name_vi: 'Video bán hàng & Quảng cáo chuyển đổi',
    sfx_gain_db: -14,
    min_gap_sec: 1.6,
    max_cues_per_min: 20,
    valley_sfx: 'tonal-riser',
    surge_sfx: 'tonal-hit',
    scene_sfx: 'tonal-whoosh',
    accent_sfx: 'tonal-sparkle',
  }),
});

export function normalizeMusicalKey(rawKey) {
  const str = String(rawKey || 'Am').trim();
  const m = str.match(/^([A-Ga-g])([#b]?)(m?)$/);
  if (!m) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid musical key "${rawKey}" (valid examples: C, Am, D#, Fm, Bb)`,
    );
  }
  const noteRaw = m[1].toUpperCase() + m[2];
  const semitone = NOTE_ALIAS[noteRaw];
  if (semitone === undefined) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown note "${noteRaw}" in key "${rawKey}"`);
  }
  const canonical = `${NOTE_NAMES[semitone]}${m[3] === 'm' ? 'm' : ''}`;
  return TONAL_KEY_MAP.get(canonical);
}

function compatibleKeysFor(keyObj) {
  const s = keyObj.semitone;
  const fifth = (s + 7) % 12;
  const fourth = (s + 5) % 12;
  if (keyObj.mode === 'minor') {
    const relMajor = NOTE_NAMES[(s + 3) % 12];
    return [keyObj.key, relMajor, `${NOTE_NAMES[fourth]}m`, `${NOTE_NAMES[fifth]}m`];
  }
  const relMinor = `${NOTE_NAMES[(s + 9) % 12]}m`;
  return [keyObj.key, relMinor, NOTE_NAMES[fourth], NOTE_NAMES[fifth]];
}

function createPrng(seedText) {
  const digest = crypto.createHash('sha256').update(String(seedText || 'reels-tonal')).digest();
  let state = digest.readUInt32LE(0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function encodeStereoWav(left, right, sampleRate = SAMPLE_RATE) {
  const numSamples = left.length;
  const dataBytes = numSamples * CHANNELS * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0, 4, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 4, 'ascii');
  buf.write('fmt ', 12, 4, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(CHANNELS, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * CHANNELS * 2, 28);
  buf.writeUInt16LE(CHANNELS * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 4, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  // Soft saturation with -2.2 dBFS headroom + 8ms edge fade prevents digital clipping & click pops
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.008), Math.floor(numSamples / 4));
  for (let i = 0; i < numSamples; i++) {
    let env = 1.0;
    if (fadeSamples > 0) {
      if (i < fadeSamples) env = i / fadeSamples;
      else if (i >= numSamples - fadeSamples) env = (numSamples - 1 - i) / fadeSamples;
    }
    const l = Math.tanh(left[i] * 0.78) * 0.85 * env;
    const r = Math.tanh(right[i] * 0.78) * 0.85 * env;
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(l * 32767))), offset);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(r * 32767))), offset + 2);
    offset += 4;
  }
  return buf;
}

function pearsonCorrelation(a, b) {
  const n = a.length;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= n;
  meanB /= n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  if (denA <= 1e-12 || denB <= 1e-12) return 0;
  return num / Math.sqrt(denA * denB);
}

function goertzelPower(samples, offset, len, targetHz, sampleRate) {
  const omega = (2 * Math.PI * targetHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  const end = Math.min(samples.length, offset + len);
  for (let i = offset; i < end; i++) {
    // Hann-like lightweight windowing
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - offset)) / Math.max(1, len - 1));
    s0 = samples[i] * w + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return Math.max(0, power);
}

async function decodeMonoPcm(inputPath, maxSec = ANALYSIS_MAX_SEC) {
  const abs = path.resolve(inputPath);
  return new Promise((resolve, reject) => {
    const chunks = [];
    // Use runCmd-safe binary path check through child_process spawn via node:child_process directly?
    // Keep strictly aligned with core/exec.mjs (shell: false) by using a temp raw PCM file via runCmd.
    withSafeTempDir('reels-tonal-pcm', async (tmpDir) => {
      const pcmPath = path.join(tmpDir, 'mono.f32');
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-t', String(maxSec),
          '-i', abs,
          '-vn', '-ac', '1', '-ar', String(ANALYSIS_SR),
          '-f', 'f32le', pcmPath,
        ],
        { timeoutMs: 45_000, errorCode: ERROR_CODES.SOURCE_INVALID },
      );
      const raw = fs.readFileSync(pcmPath);
      const count = Math.floor(raw.byteLength / 4);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        samples[i] = raw.readFloatLE(i * 4);
      }
      return samples;
    })
      .then(resolve)
      .catch(reject);
    void chunks;
  });
}

export function analyzePcmKeyAndWaveform(samples, sampleRate = ANALYSIS_SR) {
  const totalSamples = samples.length;
  const durationSec = totalSamples / sampleRate;
  const chroma = new Float64Array(12);

  // Sample up to 16 evenly spaced analysis windows of 4096 samples (~185ms) for fast & accurate chromagram
  const winLen = Math.min(4096, Math.max(512, totalSamples));
  const maxWindows = 16;
  const step = totalSamples > winLen ? Math.max(winLen, Math.floor((totalSamples - winLen) / maxWindows)) : winLen;
  const offsets = [];
  for (let off = 0; off + winLen <= totalSamples && offsets.length < maxWindows; off += step) {
    offsets.push(off);
  }
  if (offsets.length === 0 && totalSamples > 0) offsets.push(0);

  for (const off of offsets) {
    // Check RMS first to ignore pure silence frames
    let e = 0;
    for (let i = off; i < Math.min(totalSamples, off + winLen); i++) e += samples[i] * samples[i];
    if (e / winLen < 1e-8) continue;

    // 4 octaves: MIDI 36 (C2) .. 83 (B5)
    for (let midi = 36; midi <= 83; midi++) {
      const hz = midiToHz(midi);
      const pwr = goertzelPower(samples, off, winLen, hz, sampleRate);
      chroma[midi % 12] += Math.sqrt(pwr);
    }
  }

  let chromaSum = 0;
  for (let i = 0; i < 12; i++) chromaSum += chroma[i];
  const normChroma = Array.from(chroma, (v) => (chromaSum > 0 ? Number((v / chromaSum).toFixed(4)) : 0));

  let bestKey = TONAL_KEY_MAP.get('Am');
  let bestCorr = -2;
  let secondCorr = -2;
  let pureToneBoostUsed = false;

  // If the input is dominated by a single strong pitch class (e.g. solo sine/synth), favor its root
  const maxBinVal = Math.max(...normChroma);
  const maxBinIdx = normChroma.indexOf(maxBinVal);

  if (chromaSum > 0) {
    for (let shift = 0; shift < 12; shift++) {
      const rotated = new Array(12);
      for (let i = 0; i < 12; i++) rotated[i] = normChroma[(i + shift) % 12];
      const corrMaj = pearsonCorrelation(rotated, KS_MAJOR);
      const corrMin = pearsonCorrelation(rotated, KS_MINOR);
      for (const [mode, corr] of [
        ['major', corrMaj],
        ['minor', corrMin],
      ]) {
        const keyName = `${NOTE_NAMES[shift]}${mode === 'minor' ? 'm' : ''}`;
        if (corr > bestCorr) {
          secondCorr = bestCorr;
          bestCorr = corr;
          bestKey = TONAL_KEY_MAP.get(keyName);
        } else if (corr > secondCorr) {
          secondCorr = corr;
        }
      }
    }

    if (maxBinVal >= 0.45 && bestKey.semitone !== maxBinIdx) {
      bestKey = TONAL_KEY_MAP.get(`${NOTE_NAMES[maxBinIdx]}m`);
      pureToneBoostUsed = true;
    }
  }

  const confidence = chromaSum <= 0
    ? 0.25
    : Number(Math.max(0.35, Math.min(0.99, pureToneBoostUsed ? 0.82 : 0.5 + bestCorr * 0.45 + Math.max(0, bestCorr - secondCorr) * 0.2)).toFixed(3));

  // Waveform 50ms RMS energy curve (80% backbone of Tonal Auto-SFX!)
  const hop = Math.max(1, Math.round(sampleRate * 0.05));
  const curve = [];
  let rmsSum = 0;
  let rmsMax = 0;
  for (let off = 0; off < totalSamples; off += hop) {
    const end = Math.min(totalSamples, off + hop);
    let sq = 0;
    for (let i = off; i < end; i++) sq += samples[i] * samples[i];
    const rms = Math.sqrt(sq / Math.max(1, end - off));
    rmsSum += rms;
    if (rms > rmsMax) rmsMax = rms;
    curve.push({ t: Number((off / sampleRate).toFixed(3)), rms });
  }
  const avgRms = curve.length > 0 ? rmsSum / curve.length : 0;

  // Detect waveform valleys (energy drops / suspension pauses) & surges (onsets / climax peaks)
  const valleys = [];
  const surges = [];
  const onsetTimes = [];
  const valleyThresh = Math.max(1e-4, avgRms * 0.42);
  const surgeThresh = Math.max(1e-3, Math.max(avgRms * 1.35, rmsMax * 0.58));

  let inValleyStart = null;
  for (let i = 1; i < curve.length - 1; i++) {
    const prev = curve[i - 1].rms;
    const cur = curve[i].rms;
    const next = curve[i + 1].rms;

    // Valley detection (quiet gap between phrases/tracks)
    if (cur <= valleyThresh) {
      if (inValleyStart === null) inValleyStart = curve[i].t;
    } else if (inValleyStart !== null) {
      const vDur = curve[i].t - inValleyStart;
      if (vDur >= 0.18) {
        valleys.push({
          start: Number(inValleyStart.toFixed(3)),
          end: Number(curve[i].t.toFixed(3)),
          t: Number((inValleyStart + vDur * 0.5).toFixed(3)),
          duration: Number(vDur.toFixed(3)),
          score: Number(Math.min(1, 0.55 + vDur * 0.35).toFixed(3)),
        });
      }
      inValleyStart = null;
    }

    // Surge / onset peak detection
    const delta = cur - prev;
    if (cur >= surgeThresh && cur >= prev && cur >= next && delta >= avgRms * 0.15) {
      const lastSurge = surges[surges.length - 1];
      if (!lastSurge || curve[i].t - lastSurge.t >= 0.35) {
        const relStrength = rmsMax > 0 ? cur / rmsMax : 0.5;
        surges.push({
          t: curve[i].t,
          rms: Number(cur.toFixed(4)),
          score: Number(Math.min(1, 0.5 + relStrength * 0.5).toFixed(3)),
        });
        onsetTimes.push(curve[i].t);
      }
    }
  }

  // Estimate BPM from inter-onset intervals
  let bpm = 112;
  if (onsetTimes.length >= 3) {
    const intervals = [];
    for (let i = 1; i < onsetTimes.length; i++) {
      const dt = onsetTimes[i] - onsetTimes[i - 1];
      if (dt >= 0.3 && dt <= 1.2) intervals.push(dt);
    }
    if (intervals.length >= 2) {
      intervals.sort((a, b) => a - b);
      const medianDt = intervals[Math.floor(intervals.length / 2)];
      let est = Math.round(60 / medianDt);
      while (est < 75) est *= 2;
      while (est > 165) est = Math.round(est / 2);
      bpm = est;
    }
  }

  return {
    duration_sec: Number(durationSec.toFixed(3)),
    key: bestKey.key,
    root: bestKey.root,
    mode: bestKey.mode,
    root_hz: bestKey.root_hz,
    camelot: bestKey.camelot,
    confidence,
    compatible_keys: compatibleKeysFor(bestKey),
    bpm,
    chroma_bins: Object.fromEntries(NOTE_NAMES.map((n, i) => [n, normChroma[i]])),
    waveform_stats: {
      frames: curve.length,
      avg_rms: Number(avgRms.toFixed(5)),
      max_rms: Number(rmsMax.toFixed(5)),
      valleys_count: valleys.length,
      surges_count: surges.length,
    },
    valleys,
    surges,
  };
}

export async function detectKeyAndWaveform(inputPath) {
  const abs = path.resolve(inputPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Media file not found: ${inputPath}`);
  }
  const info = await probeMedia(abs);
  if (!info.audioStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `No audio stream found in "${inputPath}" for key/waveform analysis`);
  }
  const samples = await decodeMonoPcm(abs);
  const analysis = analyzePcmKeyAndWaveform(samples, ANALYSIS_SR);
  return {
    input: abs,
    has_video: Boolean(info.videoStream),
    total_duration_sec: Number((info.duration || analysis.duration_sec).toFixed(3)),
    ...analysis,
  };
}

export function synthesizeTonalSfxBuffers({ type = 'tonal-riser', key = 'Am', duration, seed = 'tonal-1' } = {}) {
  const sfxDef = TONAL_SFX_MAP.get(String(type || '').toLowerCase().trim());
  if (!sfxDef) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown tonal SFX type "${type}" (valid: ${TONAL_SFX_TYPES.map((s) => s.id).join(', ')})`,
    );
  }
  const keyObj = normalizeMusicalKey(key);
  const dur = Math.max(0.25, Math.min(8.0, Number(duration ?? sfxDef.default_dur) || sfxDef.default_dur));
  const numSamples = Math.max(1, Math.round(dur * SAMPLE_RATE));
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);
  const rand = createPrng(`${seed}:${sfxDef.id}:${keyObj.key}`);

  const rootHz = keyObj.root_hz; // octave 3 (~130..246Hz)
  const thirdInterval = keyObj.mode === 'minor' ? 3 : 4;
  const thirdHz = rootHz * Math.pow(2, thirdInterval / 12);
  const fifthHz = rootHz * Math.pow(2, 7 / 12);
  const octHz = rootHz * 2;
  const subHz = rootHz * 0.5;

  let lpL = 0;
  let lpR = 0;
  let phase1 = 0;
  let phase2 = 0;
  let phase3 = 0;

  for (let i = 0; i < numSamples; i++) {
    const t = i / SAMPLE_RATE;
    const p = i / numSamples; // 0..1
    const nL = rand() * 2 - 1;
    const nR = rand() * 2 - 1;

    let sL = 0;
    let sR = 0;

    if (sfxDef.id === 'tonal-riser') {
      const freq = subHz * Math.pow(4, p * p);
      phase1 += (2 * Math.PI * freq) / SAMPLE_RATE;
      phase2 += (2 * Math.PI * (freq * 1.498)) / SAMPLE_RATE;
      const env = Math.pow(p, 1.9) * (p > 0.96 ? (1 - p) / 0.04 : 1);
      const alpha = 0.02 + 0.32 * p;
      lpL += alpha * (nL - lpL);
      lpR += alpha * (nR - lpR);
      const tone = 0.45 * Math.sin(phase1) + 0.28 * Math.sin(phase2) + 0.14 * Math.sin(phase1 * 2);
      sL = env * (tone * 0.75 + lpL * 0.55);
      sR = env * (tone * 0.75 + lpR * 0.55);
    } else if (sfxDef.id === 'tonal-whoosh') {
      const env = Math.sin(Math.PI * p) ** 1.6;
      const panL = Math.cos(p * Math.PI * 0.5);
      const panR = Math.sin(p * Math.PI * 0.5);
      const alpha = 0.05 + 0.42 * env;
      lpL += alpha * (nL - lpL);
      lpR += alpha * (nR - lpR);
      const f = rootHz * (1.2 + 0.9 * Math.sin(Math.PI * p));
      phase1 += (2 * Math.PI * f) / SAMPLE_RATE;
      const body = 0.35 * Math.sin(phase1) + 0.2 * Math.sin(phase1 * 1.5);
      sL = env * (lpL * 0.7 + body * 0.5) * (0.45 + 0.55 * panL);
      sR = env * (lpR * 0.7 + body * 0.5) * (0.45 + 0.55 * panR);
    } else if (sfxDef.id === 'tonal-hit') {
      const hitEnv = Math.exp(-t * 3.2);
      const subEnv = Math.exp(-t * 2.1);
      const clickEnv = Math.exp(-t * 48);
      const subFreq = subHz * (1 + 0.85 * Math.exp(-t * 22));
      phase1 += (2 * Math.PI * subFreq) / SAMPLE_RATE;
      phase2 += (2 * Math.PI * rootHz) / SAMPLE_RATE;
      phase3 += (2 * Math.PI * fifthHz) / SAMPLE_RATE;
      const chord = 0.22 * Math.sin(phase2) + 0.18 * Math.sin(phase3) + 0.12 * Math.sin(2 * Math.PI * thirdHz * t);
      sL = subEnv * 0.75 * Math.sin(phase1) + hitEnv * chord + clickEnv * nL * 0.45;
      sR = subEnv * 0.75 * Math.sin(phase1 + 0.08) + hitEnv * chord + clickEnv * nR * 0.45;
    } else if (sfxDef.id === 'tonal-swell') {
      const env = Math.sin(Math.PI * p) ** 1.4;
      const padL =
        0.30 * Math.sin(2 * Math.PI * rootHz * t) +
        0.24 * Math.sin(2 * Math.PI * (thirdHz * 1.003) * t) +
        0.24 * Math.sin(2 * Math.PI * (fifthHz * 0.998) * t) +
        0.16 * Math.sin(2 * Math.PI * octHz * t);
      const padR =
        0.30 * Math.sin(2 * Math.PI * (rootHz * 0.999) * t + 0.4) +
        0.24 * Math.sin(2 * Math.PI * (thirdHz * 0.997) * t + 0.9) +
        0.24 * Math.sin(2 * Math.PI * (fifthHz * 1.002) * t + 1.2) +
        0.16 * Math.sin(2 * Math.PI * (octHz * 1.001) * t + 0.6);
      sL = env * padL * 0.85;
      sR = env * padR * 0.85;
    } else if (sfxDef.id === 'tonal-drop') {
      const env = Math.exp(-t * 1.8) * (p < 0.02 ? p / 0.02 : 1);
      const f = rootHz * (1.25 - 0.78 * Math.pow(p, 0.55));
      phase1 += (2 * Math.PI * Math.max(36, f)) / SAMPLE_RATE;
      sL = env * (0.85 * Math.sin(phase1) + 0.2 * Math.sin(phase1 * 2));
      sR = env * (0.85 * Math.sin(phase1 + 0.05) + 0.2 * Math.sin(phase1 * 2));
    } else if (sfxDef.id === 'tonal-sparkle') {
      const notes = [rootHz * 2, thirdHz * 2, fifthHz * 2, octHz * 2];
      const stepDur = dur / 5;
      for (let nIdx = 0; nIdx < notes.length; nIdx++) {
        const dt = t - nIdx * stepDur * 0.65;
        if (dt < 0) continue;
        const nEnv = Math.exp(-dt * 5.2);
        const bell = Math.sin(2 * Math.PI * notes[nIdx] * dt) + 0.35 * Math.sin(2 * Math.PI * notes[nIdx] * 2.01 * dt);
        const pan = nIdx % 2 === 0 ? 0.72 : 0.28;
        sL += nEnv * bell * 0.28 * pan;
        sR += nEnv * bell * 0.28 * (1 - pan);
      }
    } else if (sfxDef.id === 'tonal-braam') {
      const env = Math.min(1, t / 0.08) * Math.exp(-Math.max(0, t - 0.15) * 1.45);
      const saw = (hz, det) => {
        const ph = (t * hz * det) % 1;
        return ph * 2 - 1;
      };
      const rawL = 0.45 * saw(subHz, 1.0) + 0.3 * saw(subHz, 1.005) + 0.25 * saw(subHz * 1.498, 0.997);
      const rawR = 0.45 * saw(subHz, 0.996) + 0.3 * saw(subHz, 1.002) + 0.25 * saw(subHz * 1.498, 1.004);
      const alpha = 0.08 + 0.14 * env;
      lpL += alpha * (rawL - lpL);
      lpR += alpha * (rawR - lpR);
      sL = env * lpL * 1.4;
      sR = env * lpR * 1.4;
    } else if (sfxDef.id === 'tonal-reverse') {
      const env = Math.pow(p, 2.8) * (p > 0.97 ? (1 - p) / 0.03 : 1);
      const shimmer = 0.3 * Math.sin(2 * Math.PI * octHz * t) + 0.22 * Math.sin(2 * Math.PI * fifthHz * 2 * t);
      const alpha = 0.12 + 0.45 * p;
      lpL += alpha * (nL - lpL);
      lpR += alpha * (nR - lpR);
      sL = env * (lpL * 0.65 + shimmer * 0.55);
      sR = env * (lpR * 0.65 + shimmer * 0.55);
    } else if (sfxDef.id === 'tonal-pulse') {
      const pulses = 6;
      const beatPhase = (p * pulses) % 1;
      const pEnv = Math.exp(-beatPhase * 5.5) * Math.sin(Math.PI * p);
      const sig = 0.55 * Math.sin(2 * Math.PI * subHz * t) + 0.3 * Math.sin(2 * Math.PI * rootHz * t);
      sL = pEnv * sig;
      sR = pEnv * sig * 0.96;
    } else {
      // tonal-drone
      const env = Math.min(1, p / 0.25) * Math.min(1, (1 - p) / 0.25);
      const mod = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.7 * t);
      sL = env * (0.32 * Math.sin(2 * Math.PI * subHz * t) + 0.22 * Math.sin(2 * Math.PI * rootHz * t) + 0.14 * mod * Math.sin(2 * Math.PI * fifthHz * t));
      sR = env * (0.32 * Math.sin(2 * Math.PI * subHz * t + 0.3) + 0.22 * Math.sin(2 * Math.PI * (rootHz * 1.002) * t) + 0.14 * (1 - mod) * Math.sin(2 * Math.PI * fifthHz * t));
    }

    left[i] = sL;
    right[i] = sR;
  }

  return {
    type: sfxDef.id,
    key: keyObj.key,
    root_hz: keyObj.root_hz,
    duration_sec: Number(dur.toFixed(3)),
    wavBuffer: encodeStereoWav(left, right, SAMPLE_RATE),
  };
}

export function synthesizeTonalSfx({ type, key = 'Am', duration, seed = 'tonal-1', outPath } = {}) {
  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <sfx.wav> is required');
  }
  const absOut = guardNotOverwriteSource(outPath, []);
  const built = synthesizeTonalSfxBuffers({ type, key, duration, seed });
  atomicWriteFile(absOut, built.wavBuffer);
  return {
    ok: true,
    type: built.type,
    key: built.key,
    root_hz: built.root_hz,
    duration_sec: built.duration_sec,
    sample_rate: SAMPLE_RATE,
    channels: CHANNELS,
    out: absOut,
    sha256: sha256File(absOut),
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

async function detectVisualSceneCuts(inputPath, threshold = 0.22) {
  const res = await runCmd(
    'ffmpeg',
    [
      '-hide_banner', '-nostats',
      '-i', path.resolve(inputPath),
      '-vf', `select='gt(scene,${threshold})',showinfo`,
      '-an', '-f', 'null', '-',
    ],
    { timeoutMs: 45_000, allowFail: true },
  );
  const cuts = [];
  const text = `${res.stderr || ''}\n${res.stdout || ''}`;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/pts_time:\s*([0-9.]+)/);
    if (!m) continue;
    const t = Number.parseFloat(m[1]);
    if (Number.isFinite(t) && t > 0.15) {
      const prev = cuts[cuts.length - 1];
      if (!prev || t - prev.t >= 0.4) {
        cuts.push({ t: Number(t.toFixed(3)), score: 0.9 });
      }
    }
  }
  return cuts;
}

export function planTonalAutoCues({
  analysis,
  visualCuts = [],
  preset = 'vlog',
  keyOverride = null,
  waveformWeight = 0.8,
  visualWeight = 0.2,
  sfxGainDb,
}) {
  const presetObj = TONAL_PRESETS[String(preset || 'vlog').toLowerCase().trim()];
  if (!presetObj) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown tonal preset "${preset}" (valid: ${Object.keys(TONAL_PRESETS).join(', ')})`,
    );
  }
  const wWaveRaw = Number(waveformWeight);
  const wVisRaw = Number(visualWeight);
  if (!Number.isFinite(wWaveRaw) || !Number.isFinite(wVisRaw) || wWaveRaw < 0 || wVisRaw < 0 || wWaveRaw + wVisRaw <= 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Waveform and visual weights must be non-negative with positive sum');
  }
  const sumW = wWaveRaw + wVisRaw;
  const wWave = Number((wWaveRaw / sumW).toFixed(3));
  const wVis = Number((wVisRaw / sumW).toFixed(3));

  const targetKey = keyOverride && String(keyOverride).toLowerCase() !== 'auto'
    ? normalizeMusicalKey(keyOverride)
    : normalizeMusicalKey(analysis.key || 'Am');

  const gainDb = Number.isFinite(Number(sfxGainDb)) ? Number(sfxGainDb) : presetObj.sfx_gain_db;
  const totalDur = Math.max(0.5, Number(analysis.total_duration_sec || analysis.duration_sec || 3));

  // Build candidate events with 80% waveform + 20% visual fused scoring
  const candidates = [];
  for (const v of analysis.valleys || []) {
    const nearCut = visualCuts.find((c) => Math.abs(c.t - v.end) <= 0.45 || Math.abs(c.t - v.t) <= 0.45);
    const waveScore = v.score;
    const visScore = nearCut ? nearCut.score : 0;
    candidates.push({
      event_sec: v.end,
      kind: 'valley',
      sfx_type: presetObj.valley_sfx,
      wave_score: waveScore,
      vis_score: visScore,
      combined_score: Number((wWave * waveScore + wVis * visScore).toFixed(3)),
      reason: nearCut ? 'hybrid_80_20' : 'waveform_80',
    });
  }
  for (const s of analysis.surges || []) {
    const nearCut = visualCuts.find((c) => Math.abs(c.t - s.t) <= 0.4);
    const waveScore = s.score;
    const visScore = nearCut ? nearCut.score : 0;
    candidates.push({
      event_sec: s.t,
      kind: 'surge',
      sfx_type: presetObj.surge_sfx,
      wave_score: waveScore,
      vis_score: visScore,
      combined_score: Number((wWave * waveScore + wVis * visScore).toFixed(3)),
      reason: nearCut ? 'hybrid_80_20' : 'waveform_80',
    });
  }
  for (const c of visualCuts) {
    const alreadyNear = candidates.some((e) => Math.abs(e.event_sec - c.t) <= 0.4);
    if (!alreadyNear) {
      candidates.push({
        event_sec: c.t,
        kind: 'scene_cut',
        sfx_type: presetObj.scene_sfx,
        wave_score: 0.35,
        vis_score: c.score,
        combined_score: Number((wWave * 0.35 + wVis * c.score).toFixed(3)),
        reason: 'visual_20',
      });
    }
  }

  // Sort by combined_score desc and pick non-overlapping cues respecting preset min_gap_sec
  candidates.sort((a, b) => b.combined_score - a.combined_score);
  const maxCues = Math.max(2, Math.min(24, Math.ceil((totalDur / 60) * presetObj.max_cues_per_min) + 1));
  const selected = [];
  for (const cand of candidates) {
    if (selected.length >= maxCues) break;
    if (cand.event_sec < 0.1 || cand.event_sec > totalDur - 0.1) continue;
    if (selected.some((s) => Math.abs(s.event_sec - cand.event_sec) < presetObj.min_gap_sec)) continue;
    selected.push(cand);
  }

  // Guarantee meaningful tonal pacing even on short or constant-level demo clips
  if (selected.length === 0) {
    const midT = Number((totalDur * 0.5).toFixed(3));
    selected.push({
      event_sec: Math.min(totalDur - 0.2, Math.max(0.2, midT)),
      kind: 'cadence_anchor',
      sfx_type: presetObj.accent_sfx,
      wave_score: 0.65,
      vis_score: visualCuts.length > 0 ? 0.5 : 0,
      combined_score: Number((wWave * 0.65 + wVis * (visualCuts.length > 0 ? 0.5 : 0)).toFixed(3)),
      reason: 'waveform_80',
    });
  }

  selected.sort((a, b) => a.event_sec - b.event_sec);

  const cues = selected.map((ev, idx) => {
    const sfxDef = TONAL_SFX_MAP.get(ev.sfx_type) || TONAL_SFX_MAP.get('tonal-whoosh');
    const dur = Number(Math.min(sfxDef.default_dur, Math.max(0.45, totalDur * 0.45)).toFixed(3));
    let startSec = ev.event_sec;
    if (sfxDef.anchor === 'end') {
      startSec = Math.max(0, ev.event_sec - dur);
    } else if (sfxDef.anchor === 'center') {
      startSec = Math.max(0, ev.event_sec - dur * 0.5);
    }
    startSec = Number(Math.min(Math.max(0, totalDur - 0.2), startSec).toFixed(3));
    return {
      index: idx + 1,
      sfx_type: sfxDef.id,
      key: targetKey.key,
      event_sec: Number(ev.event_sec.toFixed(3)),
      start_sec: startSec,
      duration_sec: dur,
      gain_db: gainDb,
      kind: ev.kind,
      reason: ev.reason,
      waveform_score: ev.wave_score,
      visual_score: ev.vis_score,
      combined_score: ev.combined_score,
    };
  });

  return {
    preset: presetObj.id,
    preset_name_vi: presetObj.name_vi,
    detected_key: targetKey.key,
    root_hz: targetKey.root_hz,
    camelot: targetKey.camelot,
    weights: { waveform: wWave, visual: wVis },
    cues,
  };
}

export async function runTonalAuto({
  input,
  outPath,
  preset = 'vlog',
  key = 'auto',
  waveformWeight = 0.8,
  visualWeight = 0.2,
  sfxGainDb,
  dryRun = false,
} = {}) {
  if (!input) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '<input> video or audio file is required');
  }
  const absInput = path.resolve(input);
  const analysis = await detectKeyAndWaveform(absInput);
  const visualCuts = analysis.has_video ? await detectVisualSceneCuts(absInput) : [];
  const plan = planTonalAutoCues({
    analysis,
    visualCuts,
    preset,
    keyOverride: key,
    waveformWeight,
    visualWeight,
    sfxGainDb,
  });

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      input: absInput,
      has_video: analysis.has_video,
      duration_sec: analysis.total_duration_sec,
      bpm: analysis.bpm,
      key_confidence: analysis.confidence,
      compatible_keys: analysis.compatible_keys,
      waveform_events: {
        valleys: analysis.valleys.length,
        surges: analysis.surges.length,
      },
      visual_cuts_count: visualCuts.length,
      ...plan,
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
    };
  }

  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <output.mp4|wav> is required when not using --dry-run');
  }
  const absOut = guardNotOverwriteSource(outPath, [absInput]);
  const cueSheetPath = guardNotOverwriteSource(`${absOut}.tonal-cues.json`, [absInput, absOut]);
  const outExt = path.extname(absOut).toLowerCase();
  const isAudioOnlyOut = outExt === '.wav' || outExt === '.mp3' || !analysis.has_video;

  await withSafeTempDir('reels-tonal-auto', async (tmpDir) => {
    const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absInput];
    const filterParts = ['[0:a]aformat=sample_rates=48000:channel_layouts=stereo[a0]'];
    const mixInputs = ['[a0]'];

    for (let i = 0; i < plan.cues.length; i++) {
      const cue = plan.cues[i];
      const wavPath = path.join(tmpDir, `cue_${i + 1}_${cue.sfx_type}.wav`);
      const built = synthesizeTonalSfxBuffers({
        type: cue.sfx_type,
        key: cue.key,
        duration: cue.duration_sec,
        seed: `auto-${plan.preset}-${i + 1}`,
      });
      fs.writeFileSync(wavPath, built.wavBuffer);
      ffArgs.push('-i', wavPath);
      const inputIdx = i + 1;
      const delayMs = Math.max(0, Math.round(cue.start_sec * 1000));
      filterParts.push(
        `[${inputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,highpass=f=130,lowpass=f=11000,volume=${cue.gain_db}dB,adelay=${delayMs}|${delayMs}[sfx${inputIdx}]`,
      );
      mixInputs.push(`[sfx${inputIdx}]`);
    }

    filterParts.push(
      `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,highpass=f=45,lowpass=f=18500,alimiter=limit=0.84:attack=7:release=80:level=disabled[aout]`,
    );

    const stagedOut = path.join(tmpDir, path.basename(absOut));
    ffArgs.push('-filter_complex', filterParts.join(';'));
    if (isAudioOnlyOut) {
      ffArgs.push('-map', '[aout]');
      if (outExt === '.mp3') {
        ffArgs.push('-c:a', 'libmp3lame', '-b:a', '192k');
      } else if (outExt === '.mp4' || outExt === '.m4a') {
        ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart');
      } else {
        ffArgs.push('-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2');
      }
    } else {
      ffArgs.push('-map', '0:v:0', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart');
    }
    ffArgs.push(stagedOut);

    await runCmd('ffmpeg', ffArgs, { timeoutMs: 120_000 });
    publishStagedFile(stagedOut, absOut, { sources: [absInput] });
  });

  const cueSheetPayload = {
    schema: 'reels-studio.tonal-cues.v1',
    input: absInput,
    output: absOut,
    bpm: analysis.bpm,
    key_confidence: analysis.confidence,
    compatible_keys: analysis.compatible_keys,
    ...plan,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
  safeWriteText(cueSheetPath, `${JSON.stringify(cueSheetPayload, null, 2)}\n`, { sources: [absInput, absOut] });

  return {
    ok: true,
    input: absInput,
    out: absOut,
    out_sha256: sha256File(absOut),
    cue_sheet: cueSheetPath,
    has_video: analysis.has_video,
    duration_sec: analysis.total_duration_sec,
    bpm: analysis.bpm,
    key_confidence: analysis.confidence,
    compatible_keys: analysis.compatible_keys,
    waveform_events: {
      valleys: analysis.valleys.length,
      surges: analysis.surges.length,
    },
    visual_cuts_count: visualCuts.length,
    ...plan,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

export function synthesizeUiSfxBuffers({ type = 'ui-click', duration, seed = 'uisfx-1' } = {}) {
  const sfxDef = UI_MICRO_SFX_MAP.get(String(type || '').trim().toLowerCase());
  if (!sfxDef) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown UI Micro-SFX type "${type}" (valid: ${UI_MICRO_SFX_TYPES.map((s) => s.id).join(', ')})`,
    );
  }
  const dur = duration !== undefined && duration !== null
    ? Math.max(0.04, Math.min(1.5, assertDurationValue(duration, { allowZero: false, max: 5, label: 'duration' })))
    : sfxDef.default_dur;
  const totalSamples = Math.round(dur * SAMPLE_RATE);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);
  const rand = createPrng(`ui-sfx:${sfxDef.id}:${seed}`);

  let lpState = 0;
  let phaseA = 0;
  let phaseB = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / SAMPLE_RATE;
    const p = i / Math.max(1, totalSamples - 1);
    const white = rand() * 2 - 1;
    lpState = lpState * 0.82 + white * 0.18;

    let sampleL = 0;
    let sampleR = 0;

    switch (sfxDef.id) {
      case 'ui-click': {
        const env = Math.exp(-t * 92) * Math.min(1, t / 0.002);
        const f = 1480 - 920 * Math.pow(p, 0.45);
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.65 + lpState * 0.35) * env;
        sampleR = sampleL * 0.94;
        break;
      }
      case 'ui-pop': {
        const env = Math.exp(-t * 28) * Math.min(1, t / 0.004);
        const f = 260 + 520 * (1 - Math.exp(-t * 55));
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = Math.sin(phaseA) * 0.85 * env;
        sampleR = Math.sin(phaseA * 1.004) * 0.85 * env;
        break;
      }
      case 'ui-reticle-lock': {
        const env = Math.exp(-t * 24) * Math.min(1, t / 0.003);
        const f1 = t < dur * 0.45 ? 880 : 1320;
        phaseA += (2 * Math.PI * f1) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.62 + Math.sin(phaseA * 2) * 0.16) * env;
        sampleR = sampleL * 0.98;
        break;
      }
      case 'ui-chapter-tick': {
        const env = Math.exp(-t * 52) * Math.min(1, t / 0.002);
        phaseA += (2 * Math.PI * 1050) / SAMPLE_RATE;
        phaseB += (2 * Math.PI * 1580) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.55 + Math.sin(phaseB) * 0.22 + lpState * 0.20) * env;
        sampleR = sampleL;
        break;
      }
      case 'ui-bookmark-snap': {
        const env = Math.exp(-t * 22) * Math.min(1, t / 0.003);
        const f = 540 + 480 * Math.pow(p, 0.35);
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        phaseB += (2 * Math.PI * f * 1.5) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.65 + Math.sin(phaseB) * 0.25) * env;
        sampleR = (Math.sin(phaseA + 0.18) * 0.65 + Math.sin(phaseB) * 0.25) * env;
        break;
      }
      case 'ui-follow-chime': {
        const env1 = Math.exp(-t * 14) * Math.min(1, t / 0.005);
        const env2 = t > 0.08 ? Math.exp(-(t - 0.08) * 14) * Math.min(1, (t - 0.08) / 0.005) : 0;
        phaseA += (2 * Math.PI * 659.25) / SAMPLE_RATE; // E5
        phaseB += (2 * Math.PI * 987.77) / SAMPLE_RATE; // B5
        sampleL = Math.sin(phaseA) * 0.45 * env1 + Math.sin(phaseB) * 0.45 * env2;
        sampleR = Math.sin(phaseA + 0.12) * 0.45 * env1 + Math.sin(phaseB - 0.12) * 0.45 * env2;
        break;
      }
      case 'ui-keystroke': {
        const env = Math.exp(-t * 115) * Math.min(1, t / 0.0015);
        const f = 1950 - 1100 * p;
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.42 + lpState * 0.52) * env;
        sampleR = sampleL * 0.92;
        break;
      }
      case 'ui-notify-ping': {
        const env = Math.exp(-t * 16) * Math.min(1, t / 0.004);
        phaseA += (2 * Math.PI * 1046.5) / SAMPLE_RATE; // C6
        phaseB += (2 * Math.PI * 1567.98) / SAMPLE_RATE; // G6
        sampleL = (Math.sin(phaseA) * 0.6 + Math.sin(phaseB) * 0.25) * env;
        sampleR = (Math.sin(phaseA + 0.2) * 0.6 + Math.sin(phaseB) * 0.25) * env;
        break;
      }
      case 'ui-whoosh-soft': {
        const bell = Math.sin(Math.PI * p);
        const env = bell * bell;
        const mod = 0.55 + 0.45 * Math.sin(Math.PI * p);
        sampleL = lpState * env * mod * 0.95;
        sampleR = (lpState * 0.82 + white * 0.05) * env * mod * 0.95;
        break;
      }
      case 'ui-success-bell': {
        const env = Math.exp(-t * 11) * Math.min(1, t / 0.004);
        phaseA += (2 * Math.PI * 587.33) / SAMPLE_RATE; // D5
        phaseB += (2 * Math.PI * 880.0) / SAMPLE_RATE;  // A5
        const third = Math.sin(2 * Math.PI * 1174.66 * t);
        sampleL = (Math.sin(phaseA) * 0.42 + Math.sin(phaseB) * 0.34 + third * 0.18) * env;
        sampleR = (Math.sin(phaseA + 0.1) * 0.42 + Math.sin(phaseB - 0.1) * 0.34 + third * 0.18) * env;
        break;
      }
      case 'ui-toggle-on': {
        const env = Math.exp(-t * 36) * Math.min(1, t / 0.002);
        const f = 520 + 420 * p;
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = Math.sin(phaseA) * 0.72 * env;
        sampleR = sampleL;
        break;
      }
      case 'ui-toggle-off': {
        const env = Math.exp(-t * 38) * Math.min(1, t / 0.002);
        const f = 840 - 380 * p;
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = Math.sin(phaseA) * 0.72 * env;
        sampleR = sampleL;
        break;
      }
      case 'ui-hover-tap': {
        const env = Math.exp(-t * 95) * Math.min(1, t / 0.002);
        phaseA += (2 * Math.PI * 1240) / SAMPLE_RATE;
        sampleL = Math.sin(phaseA) * 0.55 * env;
        sampleR = sampleL;
        break;
      }
      case 'ui-card-flip': {
        const env = Math.sin(Math.PI * p) * Math.exp(-t * 8);
        const f = 340 + 280 * Math.sin(Math.PI * p);
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.45 + lpState * 0.45) * env;
        sampleR = (Math.sin(phaseA + 0.25) * 0.45 + lpState * 0.42) * env;
        break;
      }
      case 'ui-scan-sweep': {
        const env = Math.sin(Math.PI * p);
        const f = 420 + 780 * p;
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.52 + lpState * 0.18) * env;
        sampleR = Math.sin(phaseA + 0.3 * p) * 0.52 * env;
        break;
      }
      case 'ui-badge-unlock': {
        const env = Math.exp(-t * 18) * Math.min(1, t / 0.003);
        const f = t < dur * 0.4 ? 784 : 1174.66;
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.62 + Math.sin(phaseA * 1.5) * 0.20) * env;
        sampleR = sampleL;
        break;
      }
      case 'ui-error-thud': {
        const env = Math.exp(-t * 30) * Math.min(1, t / 0.002);
        const f = 220 - 110 * p;
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.72 + lpState * 0.20) * env;
        sampleR = sampleL;
        break;
      }
      case 'ui-countdown-beep': {
        const env = Math.exp(-t * 42) * Math.min(1, t / 0.002);
        phaseA += (2 * Math.PI * 987.77) / SAMPLE_RATE;
        sampleL = Math.sin(phaseA) * 0.64 * env;
        sampleR = sampleL;
        break;
      }
      case 'ui-slide-in': {
        const env = Math.sin(Math.PI * p) * Math.exp(-t * 6);
        const f = 240 + 360 * p;
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = (Math.sin(phaseA) * 0.35 + lpState * 0.55) * env;
        sampleR = (Math.sin(phaseA + 0.15) * 0.35 + lpState * 0.55) * env;
        break;
      }
      case 'ui-ripple-drop':
      default: {
        const env = Math.exp(-t * 16) * Math.min(1, t / 0.004);
        const f = 440 + 460 * (1 - Math.exp(-t * 28));
        phaseA += (2 * Math.PI * f) / SAMPLE_RATE;
        sampleL = Math.sin(phaseA) * 0.72 * env;
        sampleR = Math.sin(phaseA + 0.22) * 0.72 * env;
        break;
      }
    }

    left[i] = sampleL;
    right[i] = sampleR;
  }

  return {
    type: sfxDef.id,
    name_vi: sfxDef.name_vi,
    category: sfxDef.category,
    duration_sec: Number(dur.toFixed(3)),
    lead_frames_default: sfxDef.lead_frames_default,
    wavBuffer: encodeStereoWav(left, right, SAMPLE_RATE),
  };
}

export function synthesizeUiSfx({ type = 'ui-click', duration, seed = 'uisfx-1', outPath } = {}) {
  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <sfx.wav> is required');
  }
  const absOut = guardNotOverwriteSource(outPath, []);
  const built = synthesizeUiSfxBuffers({ type, duration, seed });
  atomicWriteFile(absOut, built.wavBuffer);
  return {
    ok: true,
    type: built.type,
    name_vi: built.name_vi,
    category: built.category,
    duration_sec: built.duration_sec,
    sample_rate: SAMPLE_RATE,
    channels: CHANNELS,
    out: absOut,
    sha256: sha256File(absOut),
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

export function scheduleUiSfxEvents(events = [], { leadFrames = 2, fps = 30, defaultGainDb = -14 } = {}) {
  if (!Array.isArray(events)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'UI SFX events must be an array');
  }
  const safeFps = assertFpsRange(fps);
  if (typeof leadFrames === 'boolean' || leadFrames === null || leadFrames === undefined || String(leadFrames).trim() === '') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid leadFrames "${leadFrames}": expected integer 0..10`);
  }
  const safeLead = Number(leadFrames);
  if (!Number.isInteger(safeLead) || safeLead < 0 || safeLead > 10) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid leadFrames "${leadFrames}": expected integer 0..10`);
  }
  const safeGainDb = Number(defaultGainDb);
  if (typeof defaultGainDb === 'boolean' || !Number.isFinite(safeGainDb)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid defaultGainDb "${defaultGainDb}"`);
  }
  const leadSec = safeLead / safeFps;

  const scheduled = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object' || Array.isArray(ev)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `UI SFX event at index ${i} must be an object`);
    }
    const type = String(ev.type || ev.kind || 'ui-click').trim().toLowerCase();
    const def = UI_MICRO_SFX_MAP.get(type);
    if (!def) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Unknown UI SFX event type "${type}" at index ${i}`,
      );
    }
    const eventSec = Number(ev.t ?? ev.time ?? ev.event_sec ?? 0);
    if (!Number.isFinite(eventSec) || eventSec < 0) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid timestamp "${ev.t}" at event index ${i}`);
    }
    const evLead = ev.lead_frames !== undefined
      ? (Number.isInteger(Number(ev.lead_frames)) && Number(ev.lead_frames) >= 0 && Number(ev.lead_frames) <= 10
        ? Number(ev.lead_frames)
        : (() => { throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid event lead_frames at index ${i}`); })())
      : safeLead;
    const evLeadSec = evLead / safeFps;
    const scheduledSec = Math.max(0, Number((eventSec - evLeadSec).toFixed(4)));
    const gainDb = ev.gain_db !== undefined ? Number(ev.gain_db) : safeGainDb;
    if (!Number.isFinite(gainDb)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid event gain_db at index ${i}`);
    }
    const evDur = ev.duration !== undefined
      ? Math.max(0.04, Math.min(1.5, assertDurationValue(ev.duration, { allowZero: false, max: 5, label: `events[${i}].duration` })))
      : def.default_dur;
    scheduled.push({
      index: i + 1,
      type: def.id,
      event_sec: Number(eventSec.toFixed(4)),
      scheduled_sec: scheduledSec,
      lead_frames: evLead,
      lead_ms: Number(((evLead / safeFps) * 1000).toFixed(1)),
      duration_sec: evDur,
      gain_db: gainDb,
    });
  }
  scheduled.sort((a, b) => a.scheduled_sec - b.scheduled_sec);
  return {
    lead_frames: safeLead,
    lead_ms: Number((leadSec * 1000).toFixed(1)),
    fps: safeFps,
    count: scheduled.length,
    events: scheduled,
  };
}

export async function applyUiSfx({
  input,
  events = [],
  outPath,
  leadFrames = 2,
  fps = 30,
  defaultGainDb = -14,
  dryRun = false,
  extraSources = [],
} = {}) {
  if (!input) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '<input> media path is required');
  }
  const { abs: absInput } = assertRegularFileNoSymlink(input, 'Input media');

  const plan = scheduleUiSfxEvents(events, { leadFrames, fps, defaultGainDb });
  const media = await probeMedia(absInput);
  const hasVideo = Boolean(media.videoStream);
  const hasAudio = Boolean(media.audioStream);

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      input: absInput,
      has_video: hasVideo,
      has_audio: hasAudio,
      duration_sec: media.duration,
      ...plan,
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
    };
  }

  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4|wav> is required when not using --dry-run');
  }
  const allSources = [absInput, ...(extraSources || []).filter(Boolean).map((p) => path.resolve(p))];
  const absOut = guardNotOverwriteSource(outPath, allSources);
  const cueSheetPath = guardNotOverwriteSource(`${absOut}.ui-sfx.json`, [...allSources, absOut]);
  const outExt = path.extname(absOut).toLowerCase();
  const isAudioOnlyOut = outExt === '.wav' || outExt === '.mp3' || outExt === '.m4a' || !hasVideo;

  await withSafeTempDir('reels-ui-sfx', async (tmpDir) => {
    const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absInput];
    const filterParts = [];
    const mixInputs = [];
    let nextInputIdx = 1;

    if (hasAudio) {
      filterParts.push('[0:a]aformat=sample_rates=48000:channel_layouts=stereo[a0]');
      mixInputs.push('[a0]');
    } else {
      const silWav = path.join(tmpDir, 'silence_base.wav');
      const totalSamples = Math.max(1, Math.round(Math.max(0.5, media.duration || 2) * SAMPLE_RATE));
      fs.writeFileSync(silWav, encodeStereoWav(new Float32Array(totalSamples), new Float32Array(totalSamples), SAMPLE_RATE));
      ffArgs.push('-i', silWav);
      filterParts.push(`[${nextInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo[a0]`);
      mixInputs.push('[a0]');
      nextInputIdx++;
    }

    const typeCache = new Map();
    for (let i = 0; i < plan.events.length; i++) {
      const ev = plan.events[i];
      let wavPath = typeCache.get(ev.type);
      if (!wavPath) {
        wavPath = path.join(tmpDir, `sfx_${ev.type}.wav`);
        const built = synthesizeUiSfxBuffers({ type: ev.type, duration: ev.duration_sec, seed: `apply-${ev.type}` });
        fs.writeFileSync(wavPath, built.wavBuffer);
        typeCache.set(ev.type, wavPath);
      }
      ffArgs.push('-i', wavPath);
      const inputIdx = nextInputIdx++;
      const delayMs = Math.max(0, Math.round(ev.scheduled_sec * 1000));
      filterParts.push(
        `[${inputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${ev.gain_db}dB,adelay=${delayMs}|${delayMs}[sfx${inputIdx}]`,
      );
      mixInputs.push(`[sfx${inputIdx}]`);
    }

    filterParts.push(
      `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,highpass=f=45,lowpass=f=18500,alimiter=limit=0.84:attack=7:release=80:level=disabled[aout]`,
    );

    const stagedOut = path.join(tmpDir, path.basename(absOut));
    ffArgs.push('-filter_complex', filterParts.join(';'));
    if (isAudioOnlyOut) {
      ffArgs.push('-map', '[aout]');
      if (outExt === '.mp3') {
        ffArgs.push('-c:a', 'libmp3lame', '-b:a', '192k');
      } else if (outExt === '.m4a' || outExt === '.mp4') {
        ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart');
      } else {
        ffArgs.push('-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2');
      }
    } else {
      ffArgs.push('-map', '0:v:0', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart');
    }
    ffArgs.push(stagedOut);

    await runCmd('ffmpeg', ffArgs, { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED });
    publishStagedFile(stagedOut, absOut, { sources: allSources });
  });

  safeWriteText(cueSheetPath, `${JSON.stringify({ schema: 'reels-studio.ui-sfx.v1', input: absInput, output: absOut, ...plan }, null, 2)}\n`, {
    sources: [...allSources, absOut],
  });

  return {
    ok: true,
    input: absInput,
    out: absOut,
    out_sha256: sha256File(absOut),
    cue_sheet: cueSheetPath,
    has_video: hasVideo,
    duration_sec: media.duration,
    ...plan,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

export default {
  name: 'tonal-sfx',
  version: '3.0.0',
  provides: ['tonal-sfx'],
  needs: ['env', 'video', 'audio'],

  register(api) {
    api.registerService('tonal-sfx', {
      TONAL_KEYS,
      TONAL_SFX_TYPES,
      TONAL_PRESETS,
      UI_MICRO_SFX_TYPES,
      normalizeMusicalKey,
      analyzePcmKeyAndWaveform,
      detectKeyAndWaveform,
      synthesizeTonalSfxBuffers,
      synthesizeTonalSfx,
      synthesizeUiSfxBuffers,
      synthesizeUiSfx,
      scheduleUiSfxEvents,
      applyUiSfx,
      planTonalAutoCues,
      runTonalAuto,
    });

    api.registerCommand({
      name: 'detect-key',
      summary: 'Detect musical key (24 Major/Minor + Camelot), BPM, and waveform energy valleys/surges',
      usage: 'reels-studio detect-key <input> [--out <analysis.json>]',
      async run({ args, flags }) {
        const input = args[0] || (flags.input ? String(flags.input) : '');
        if (!input) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '<input> audio/video path is required');
        }
        const res = await detectKeyAndWaveform(input);
        if (flags.out) {
          const absOut = guardNotOverwriteSource(String(flags.out), [res.input]);
          safeWriteText(absOut, `${JSON.stringify(res, null, 2)}\n`, { sources: [res.input] });
          res.out = absOut;
        }
        return res;
      },
    });

    api.registerCommand({
      name: 'tonal-synth',
      summary: 'Synthesize key-matched Tonal SFX WAVs (10 cinematic types across 24 musical keys, 0-dep DSP)',
      usage: 'reels-studio tonal-synth [ls | --type <tonal-riser|...> --key Am --out <sfx.wav> [--duration 1.6] [--seed tonal-1]]',
      async run({ args, flags }) {
        if (args[0] === 'ls' || (!flags.type && !flags.out)) {
          return {
            action: 'ls',
            sfx_count: TONAL_SFX_TYPES.length,
            keys_count: TONAL_KEYS.length,
            presets_count: Object.keys(TONAL_PRESETS).length,
            sfx_types: TONAL_SFX_TYPES,
            presets: Object.values(TONAL_PRESETS),
            keys: TONAL_KEYS.map((k) => ({ key: k.key, camelot: k.camelot, root_hz: k.root_hz })),
          };
        }
        return synthesizeTonalSfx({
          type: String(flags.type || args[0] || 'tonal-riser'),
          key: String(flags.key || 'Am'),
          duration: flags.duration !== undefined ? Number(flags.duration) : undefined,
          seed: flags.seed ? String(flags.seed) : 'tonal-1',
          outPath: flags.out ? String(flags.out) : '',
        });
      },
    });

    api.registerCommand({
      name: 'tonal-auto',
      summary: 'Auto-score & mix key-matched Tonal SFX using 80% waveform + 20% visual analysis (wedding/podcast/vlog/cinematic/sales)',
      usage: 'reels-studio tonal-auto <input> --out <out.mp4|wav> [--preset wedding|podcast|vlog|cinematic|sales] [--key auto|Am] [--sfx-gain -10] [--waveform-weight 0.8] [--visual-weight 0.2] [--dry-run]',
      async run({ args, flags }) {
        const input = args[0] || (flags.input ? String(flags.input) : '');
        return runTonalAuto({
          input,
          outPath: flags.out ? String(flags.out) : '',
          preset: flags.preset ? String(flags.preset) : 'vlog',
          key: flags.key ? String(flags.key) : 'auto',
          waveformWeight: flags['waveform-weight'] !== undefined ? Number(flags['waveform-weight']) : 0.8,
          visualWeight: flags['visual-weight'] !== undefined ? Number(flags['visual-weight']) : 0.2,
          sfxGainDb: flags['sfx-gain'] !== undefined ? Number(flags['sfx-gain']) : undefined,
          dryRun: Boolean(flags['dry-run']),
        });
      },
    });

    api.registerMcpTool({
      name: 'reels_detect_key',
      description: 'Detect musical key (24 Major/Minor + Camelot), BPM, and waveform valleys/surges from any audio or video file',
      inputSchema: {
        type: 'object',
        required: ['input'],
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.out) flags.out = String(args.out);
        return api.kernel.runCommand('detect-key', [String(args.input || '')], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_tonal_synth',
      description: 'List or synthesize key-matched 48kHz stereo Tonal SFX WAVs (10 types: tonal-riser, tonal-whoosh, tonal-hit, tonal-swell, tonal-drop, tonal-sparkle, tonal-braam, tonal-reverse, tonal-pulse, tonal-drone)',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'ls | create' },
          type: { type: 'string' },
          key: { type: 'string', description: 'Musical key e.g. Am, C, Fm, G#' },
          duration: { type: 'number' },
          seed: { type: 'string' },
          out: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        if (args.action === 'ls' || (!args.type && !args.out)) {
          return api.kernel.runCommand('tonal-synth', ['ls'], {});
        }
        const flags = { type: String(args.type || 'tonal-riser'), key: String(args.key || 'Am') };
        if (args.duration !== undefined) flags.duration = String(args.duration);
        if (args.seed) flags.seed = String(args.seed);
        if (args.out) flags.out = String(args.out);
        return api.kernel.runCommand('tonal-synth', [], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_tonal_auto',
      description: 'Automatically detect musical key, analyze 80% waveform + 20% visual cuts, and mix key-matched Tonal SFX for wedding, podcast, vlog, cinematic, or sales videos',
      inputSchema: {
        type: 'object',
        required: ['input'],
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
          preset: { type: 'string', description: 'wedding | podcast | vlog | cinematic | sales' },
          key: { type: 'string', description: 'auto or musical key e.g. Am, C' },
          sfx_gain: { type: 'number' },
          waveform_weight: { type: 'number' },
          visual_weight: { type: 'number' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.out) flags.out = String(args.out);
        if (args.preset) flags.preset = String(args.preset);
        if (args.key) flags.key = String(args.key);
        if (args.sfx_gain !== undefined) flags['sfx-gain'] = String(args.sfx_gain);
        if (args.waveform_weight !== undefined) flags['waveform-weight'] = String(args.waveform_weight);
        if (args.visual_weight !== undefined) flags['visual-weight'] = String(args.visual_weight);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('tonal-auto', [String(args.input || '')], flags);
      },
    });

    api.registerCommand({
      name: 'ui-sfx',
      summary: 'List, synthesize, or apply 20 copyright-free UI Micro-SFX (0-dep DSP, lead 2-3 frames before UI action)',
      usage: 'reels-studio ui-sfx <ls | synth --type ui-click --out sfx.wav | apply <media> --events <events.json> --out <out.mp4|wav> [--lead-frames 2] [--fps 30] [--dry-run]>',
      async run({ args, flags }) {
        const sub = String(args[0] || (flags.type ? 'synth' : 'ls')).toLowerCase();
        if (sub === 'ls' || sub === 'list') {
          return {
            action: 'ls',
            count: UI_MICRO_SFX_TYPES.length,
            sfx_types: UI_MICRO_SFX_TYPES,
          };
        }
        if (sub === 'synth') {
          return synthesizeUiSfx({
            type: String(flags.type || args[1] || 'ui-click'),
            duration: flags.duration !== undefined ? flags.duration : undefined,
            seed: flags.seed ? String(flags.seed) : 'uisfx-1',
            outPath: flags.out ? String(flags.out) : '',
          });
        }
        if (sub === 'apply') {
          const input = args[1] || (flags.input ? String(flags.input) : '');
          let events = [];
          let eventsSourcePath = '';
          if (flags.events !== undefined) {
            if (typeof flags.events === 'boolean' || !String(flags.events).trim()) {
              throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--events requires a JSON string or file path');
            }
            const evArg = String(flags.events).trim();
            let rawJson;
            if (evArg.startsWith('[') || evArg.startsWith('{')) {
              rawJson = evArg;
            } else {
              const { abs } = assertRegularFileNoSymlink(evArg, 'UI SFX events JSON');
              eventsSourcePath = abs;
              rawJson = fs.readFileSync(abs, 'utf8');
            }
            let parsed;
            try {
              parsed = JSON.parse(rawJson);
            } catch {
              throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in --events: ${evArg}`);
            }
            if (Array.isArray(parsed)) {
              events = parsed;
            } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.events)) {
              events = parsed.events;
            } else {
              throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--events JSON must be an array or { events: [...] }');
            }
          }
          return applyUiSfx({
            input,
            events,
            outPath: flags.out ? String(flags.out) : '',
            leadFrames: flags['lead-frames'] !== undefined ? flags['lead-frames'] : 2,
            fps: flags.fps !== undefined ? flags.fps : 30,
            defaultGainDb: flags['sfx-gain'] !== undefined ? flags['sfx-gain'] : -14,
            dryRun: Boolean(flags['dry-run']),
            extraSources: eventsSourcePath ? [eventsSourcePath] : [],
          });
        }
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown ui-sfx subcommand "${sub}" (valid: ls, synth, apply)`);
      },
    });

    api.registerMcpTool({
      name: 'reels_ui_sfx',
      description: 'List, synthesize, or schedule/apply 20 zero-dep UI Micro-SFX (ui-click, ui-pop, ui-reticle-lock, ui-chapter-tick, ui-bookmark-snap, ui-follow-chime...)',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'ls | synth | apply' },
          type: { type: 'string' },
          input: { type: 'string' },
          events: { type: 'array' },
          lead_frames: { type: 'number' },
          fps: { type: 'number' },
          sfx_gain: { type: 'number' },
          duration: { type: 'number' },
          out: { type: 'string' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const action = String(args.action || (args.input ? 'apply' : args.type ? 'synth' : 'ls')).toLowerCase();
        if (action === 'ls') {
          return api.kernel.runCommand('ui-sfx', ['ls'], {});
        }
        if (action === 'synth') {
          const flags = { type: String(args.type || 'ui-click') };
          if (args.duration !== undefined) flags.duration = String(args.duration);
          if (args.out) flags.out = String(args.out);
          return api.kernel.runCommand('ui-sfx', ['synth'], flags);
        }
        const flags = {};
        if (args.input) flags.input = String(args.input);
        if (Array.isArray(args.events)) flags.events = JSON.stringify(args.events);
        if (args.lead_frames !== undefined) flags['lead-frames'] = String(args.lead_frames);
        if (args.fps !== undefined) flags.fps = String(args.fps);
        if (args.sfx_gain !== undefined) flags['sfx-gain'] = String(args.sfx_gain);
        if (args.out) flags.out = String(args.out);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('ui-sfx', ['apply'], flags);
      },
    });
  },
};
