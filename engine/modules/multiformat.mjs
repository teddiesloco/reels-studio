// Reels Studio v3.0 — Multi-Format Exporter, Voice-Anchored B-Roll & Conservative Safe-Cut
// MIT License | @zero-paywall = true | @zero-watermark = true | Pure Node.js >= 20 ESM (0 external deps)

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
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
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { appendSubtitleBurnFilter } from '../core/subtitle-burner.mjs';
import { computeSpeechSegments, parseSilencesWithEof } from './postprod.mjs';
import { buildSrtFromSegments, parseSrtOrVtt } from './speech.mjs';
import { buildAssContent, escapeFfmpegFilterPath, probeMedia } from './video.mjs';

export const MULTI_ASPECTS = Object.freeze({
  '9:16': Object.freeze({ width: 1080, height: 1920, slug: '9x16', label: 'Vertical 9:16 (Short-form)' }),
  '16:9': Object.freeze({ width: 1920, height: 1080, slug: '16x9', label: 'Landscape 16:9 (Full HD)' }),
  '16:9-4k': Object.freeze({ width: 3840, height: 2160, slug: '16x9-4k', label: 'Landscape 16:9 (4K UHD)' }),
  '1:1': Object.freeze({ width: 1080, height: 1080, slug: '1x1', label: 'Square 1:1 (Feed)' }),
  '4:5': Object.freeze({ width: 1080, height: 1350, slug: '4x5', label: 'Portrait 4:5 (Feed)' }),
});

const VALID_FITS = new Set(['crop', 'pad-blur']);
const VALID_FORMATS = new Set(['mp4', 'webm', 'srt', 'ass', 'capcut', 'zip']);
const VALID_BROLL_MODES = new Set(['full', 'pip']);
const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp|bmp)$/i;
const ALREADY_COMPRESSED_RE = /\.(mp4|webm|mov|mkv|jpg|jpeg|png|webp|zip|gz|mp3|aac|opus)$/i;

// Standalone filler tokens (Vietnamese & English hesitation markers)
const ACCENTED_FILLER_TOKENS = new Set([
  'ừm', 'ừmm', 'ờm', 'ờmm', 'à', 'àh', 'ờ', 'ừ', 'ơ', 'ơh',
  'uh', 'uhm', 'um', 'umm', 'erm', 'hm', 'hmm', 'hmmm', 'ah', 'ahh',
]);
const FOLDED_FILLER_TOKENS = new Set([
  'um', 'umm', 'uh', 'uhm', 'erm', 'hm', 'hmm', 'hmmm',
]);

// Intentional Vietnamese reduplicative words (tu lay) preserved against false stutter cuts
const VI_REDUPLICATIVES = new Set([
  'luon', 'deu', 'nhe', 'tu', 'nhanh', 'cham', 'xanh', 'do', 'vui', 'hay',
  'kha', 'ngay', 'nha', 'nguoi', 'doi', 'may', 'lau', 'xa', 'gan', 'sau',
  'cao', 'nho', 'lon', 'dep', 'tot', 'dung', 'sai', 'chac', 'ro', 'ngan',
  'dai', 'moi', 'cu', 'thang', 'nam', 'gio', 'phut', 'giay', 'buoc', 'tung',
]);

// Zero-dependency CRC-32 table (IEEE 802.3) for pure Node.js ZIP builder
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = date.getSeconds();
  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | ((seconds >> 1) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

export function createZipBuffer(entries = []) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const { dosTime, dosDate } = toDosDateTime();

  for (const entry of entries) {
    const cleanName = String(entry.name || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (!cleanName) continue;

    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data ?? ''), 'utf8');
    const checksum = crc32(rawBuf);

    let method = 0; // STORE
    let payloadBuf = rawBuf;
    if (rawBuf.length >= 64 && !ALREADY_COMPRESSED_RE.test(cleanName)) {
      const deflated = zlib.deflateRawSync(rawBuf, { level: 6 });
      if (deflated.length < rawBuf.length) {
        method = 8; // DEFLATE
        payloadBuf = deflated;
      }
    }

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payloadBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra field length

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payloadBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // Extra length
    centralHeader.writeUInt16LE(0, 32); // Comment length
    centralHeader.writeUInt16LE(0, 34); // Disk number start
    centralHeader.writeUInt16LE(0, 36); // Internal attrs
    centralHeader.writeUInt32LE(0, 38); // External attrs
    centralHeader.writeUInt32LE(offset, 42); // Relative offset of local header

    localParts.push(localHeader, nameBuf, payloadBuf);
    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payloadBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  eocd.writeUInt16LE(0, 4); // Disk number
  eocd.writeUInt16LE(0, 6); // Central directory start disk
  eocd.writeUInt16LE(centralParts.length / 2, 8);
  eocd.writeUInt16LE(centralParts.length / 2, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // Comment length

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

export function foldVietnamese(str) {
  return String(str || '')
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function editDistanceAtMostOne(a, b) {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1 || Math.min(la, lb) < 4) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (la > lb) i++;
      else if (lb > la) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < la || j < lb) edits++;
  return edits <= 1;
}

function scorePhraseCandidate(foldedQuery, queryTokens, candFolded, candTokens) {
  if (!foldedQuery || !candFolded || queryTokens.length === 0 || candTokens.length === 0) {
    return 0;
  }
  if (candFolded === foldedQuery) {
    return 1.0;
  }
  if (candFolded.includes(foldedQuery)) {
    const tightness = foldedQuery.length / Math.max(foldedQuery.length, candFolded.length);
    return Number((0.90 + 0.09 * tightness).toFixed(4));
  }
  if (candTokens.length >= 2 && foldedQuery.includes(candFolded)) {
    const ratio = candFolded.length / foldedQuery.length;
    if (ratio >= 0.55) {
      return Number((0.76 + 0.12 * ratio).toFixed(4));
    }
  }

  let matchedWeight = 0;
  const matchedCandIdx = new Set();
  const matchedOrder = [];

  for (const qt of queryTokens) {
    let bestIdx = -1;
    let bestW = 0;
    for (let ci = 0; ci < candTokens.length; ci++) {
      const ct = candTokens[ci];
      if (ct === qt) {
        bestIdx = ci;
        bestW = 1.0;
        break;
      }
      if (bestW < 0.8 && (editDistanceAtMostOne(qt, ct) || (qt.length >= 4 && (ct.startsWith(qt) || qt.startsWith(ct))))) {
        bestIdx = ci;
        bestW = 0.8;
      }
    }
    if (bestIdx !== -1) {
      matchedWeight += bestW;
      matchedCandIdx.add(bestIdx);
      matchedOrder.push(bestIdx);
    }
  }

  if (matchedWeight <= 0) return 0;

  const coverage = matchedWeight / queryTokens.length;
  const precision = matchedCandIdx.size / candTokens.length;

  let inOrderPairs = 0;
  for (let k = 1; k < matchedOrder.length; k++) {
    if (matchedOrder[k] > matchedOrder[k - 1]) inOrderPairs++;
  }
  const orderBonus = matchedOrder.length > 1
    ? (inOrderPairs / (matchedOrder.length - 1)) * 0.08
    : 0;

  const raw = coverage * 0.78 + precision * 0.14 + orderBonus;
  return Number(Math.min(0.89, raw).toFixed(4));
}

export function findPhraseAnchor(cues, phrase, opts = {}) {
  const rawPhrase = String(phrase || '').trim();
  const foldedQuery = foldVietnamese(rawPhrase);
  if (!foldedQuery) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      '--phrase must contain searchable text',
      { hint: 'Pass a Vietnamese or English spoken phrase present in the subtitle file.' },
    );
  }

  if (!Array.isArray(cues) || cues.length === 0) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Subtitle file contains no valid cues to match --phrase against',
      { hint: 'Provide a non-empty .srt or .vtt subtitle file.' },
    );
  }

  const queryTokens = foldedQuery.split(' ').filter(Boolean);
  const minScore = Number.isFinite(Number(opts.minScore))
    ? Number(opts.minScore)
    : (queryTokens.length === 1 ? 0.75 : 0.45);

  const candidates = [];
  for (let i = 0; i < cues.length; i++) {
    const c1 = cues[i];
    const f1 = foldVietnamese(c1.text);
    const t1 = f1 ? f1.split(' ') : [];
    const s1 = scorePhraseCandidate(foldedQuery, queryTokens, f1, t1);
    candidates.push({
      span: 1,
      cue_indices: [i],
      matched_cue: c1.text,
      start_sec: Number(Number(c1.start).toFixed(3)),
      end_sec: Number(Number(c1.end).toFixed(3)),
      match_score: s1,
      folded_match: f1,
    });

    if (i + 1 < cues.length) {
      const c2 = cues[i + 1];
      const mergedText = `${c1.text} ${c2.text}`.trim();
      const f2 = foldVietnamese(mergedText);
      const t2 = f2 ? f2.split(' ') : [];
      const s2 = scorePhraseCandidate(foldedQuery, queryTokens, f2, t2);
      candidates.push({
        span: 2,
        cue_indices: [i, i + 1],
        matched_cue: mergedText,
        start_sec: Number(Number(c1.start).toFixed(3)),
        end_sec: Number(Number(c2.end).toFixed(3)),
        match_score: s2,
        folded_match: f2,
      });
    }
  }

  candidates.sort((a, b) => {
    if (b.match_score !== a.match_score) return b.match_score - a.match_score;
    if (a.span !== b.span) return a.span - b.span;
    return a.start_sec - b.start_sec;
  });

  const best = candidates[0];
  if (!best || best.match_score < minScore) {
    const suggestions = cues.slice(0, 8).map((c) => ({
      id: c.id,
      start: c.start,
      end: c.end,
      text: c.text,
    }));
    const preview = suggestions.slice(0, 4).map((s) => `"${s.text}"`).join(', ');
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Phrase "${rawPhrase}" did not match any subtitle cue above threshold (${minScore})`,
      {
        hint: `Try a phrase from available cues: ${preview}`,
        detail: {
          phrase: rawPhrase,
          best_score: best ? best.match_score : 0,
          threshold: minScore,
          available_cues: suggestions,
        },
      },
    );
  }

  return {
    matched_cue: best.matched_cue,
    cue_indices: best.cue_indices,
    start_sec: best.start_sec,
    end_sec: best.end_sec,
    match_score: best.match_score,
    folded_phrase: foldedQuery,
    folded_match: best.folded_match,
  };
}

function detectCueStutter(cue, prevCue = null) {
  const raw = String(cue?.text || '').trim();
  if (!raw) return null;

  const lowerWords = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const folded = foldVietnamese(raw);
  const foldedWords = folded ? folded.split(' ').filter(Boolean) : [];
  if (lowerWords.length === 0 || foldedWords.length === 0) return null;

  const isFillerWord = (accW, foldW) =>
    ACCENTED_FILLER_TOKENS.has(accW) || FOLDED_FILLER_TOKENS.has(foldW);

  // Case 1: Entire cue consists solely of filler/hesitation words (e.g., "ừm", "ờm à", "uh um")
  const allFillers = lowerWords.every((w, idx) => isFillerWord(w, foldedWords[idx] || ''));
  if (allFillers) {
    return {
      kind: 'stutter',
      reason: 'pure_filler_cue',
      text: raw,
      start: Number(Number(cue.start).toFixed(3)),
      end: Number(Number(cue.end).toFixed(3)),
      duration: Number(Math.max(0, cue.end - cue.start).toFixed(3)),
      confidence: lowerWords.length === 1 ? 0.92 : 0.90,
    };
  }

  // Case 2: Adjacent repeated word stutter (e.g., "cái cái", "thì thì", "tôi tôi")
  const repeatedWords = [];
  for (let i = 1; i < foldedWords.length; i++) {
    const cur = foldedWords[i];
    const prev = foldedWords[i - 1];
    if (cur === prev && cur.length >= 2 && !VI_REDUPLICATIVES.has(cur)) {
      repeatedWords.push(lowerWords[i] || cur);
    }
  }

  if (repeatedWords.length > 0) {
    const nonFillerUnique = new Set(
      foldedWords.filter((fw, idx) => !isFillerWord(lowerWords[idx] || '', fw)),
    );
    // Only assign high cut confidence when the cue has no other substantial speech content
    const isIsolatedRepeat = nonFillerUnique.size <= 1 && foldedWords.length <= 4;
    return {
      kind: 'stutter',
      reason: isIsolatedRepeat ? 'isolated_word_stutter' : 'inline_stutter_preserved_speech',
      repeated_tokens: repeatedWords,
      text: raw,
      start: Number(Number(cue.start).toFixed(3)),
      end: Number(Number(cue.end).toFixed(3)),
      duration: Number(Math.max(0, cue.end - cue.start).toFixed(3)),
      confidence: isIsolatedRepeat ? 0.89 : 0.68,
    };
  }

  // Case 3: Immediate short duplicate cue back-to-back (false start repeat)
  if (prevCue && foldedWords.length <= 3) {
    const prevFolded = foldVietnamese(prevCue.text);
    const gap = Number(cue.start) - Number(prevCue.end);
    if (prevFolded === folded && gap >= -0.05 && gap <= 0.6) {
      return {
        kind: 'stutter',
        reason: 'repeated_short_cue',
        text: raw,
        start: Number(Number(prevCue.start).toFixed(3)),
        end: Number(Number(prevCue.end).toFixed(3)),
        duration: Number(Math.max(0, prevCue.end - prevCue.start).toFixed(3)),
        confidence: 0.88,
      };
    }
  }

  return null;
}

export function planSafeCuts({
  silences = [],
  cues = [],
  totalDuration = 0,
  cutConfidence = 0.85,
  minSilence = 0.5,
  pad = 0.12,
} = {}) {
  const conf = Number(cutConfidence);
  if (!Number.isFinite(conf) || conf < 0.5 || conf > 0.99) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `--cut-confidence must be within [0.5, 0.99] (got "${cutConfidence}")`,
      { hint: 'Recommended conservative default is 0.85.' },
    );
  }

  const maxDur = Number(Math.max(0.05, Number(totalDuration) || 0).toFixed(3));
  const safeMinSil = Math.max(0.05, Number(minSilence) || 0.5);
  const safePad = Math.max(0, Number(pad) || 0);

  const silenceCandidates = [];
  for (const s of silences || []) {
    const start = Math.max(0, Math.min(maxDur, Number(s.start) || 0));
    const end = Math.max(0, Math.min(maxDur, Number(s.end) || 0));
    const dur = Number((end - start).toFixed(3));
    if (dur <= 0) continue;

    let score;
    let reason;
    if (dur >= safeMinSil * 2) {
      score = 0.95;
      reason = 'extended_silence_2x';
    } else if (dur >= safeMinSil * 1.4) {
      score = 0.88;
      reason = 'clear_silence_1.4x';
    } else if (dur >= safeMinSil) {
      const ratio = (dur - safeMinSil) / Math.max(0.05, safeMinSil * 0.4);
      score = Number(Math.min(0.80, 0.58 + ratio * 0.22).toFixed(3));
      reason = 'short_pause_conservative';
    } else {
      score = 0.52;
      reason = 'micro_pause_below_threshold';
    }

    silenceCandidates.push({
      kind: 'silence',
      reason,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      duration: dur,
      confidence: score,
    });
  }

  const stutterCandidates = [];
  for (let i = 0; i < (cues || []).length; i++) {
    const hit = detectCueStutter(cues[i], i > 0 ? cues[i - 1] : null);
    if (hit && hit.duration > 0) {
      stutterCandidates.push(hit);
    }
  }

  const allCandidates = [...silenceCandidates, ...stutterCandidates].sort((a, b) => a.start - b.start);
  const approvedCuts = [];
  const preservedCandidates = [];

  for (const cand of allCandidates) {
    if (cand.confidence >= conf) {
      approvedCuts.push({ ...cand, decision: 'cut' });
    } else {
      preservedCandidates.push({ ...cand, decision: 'preserve' });
    }
  }

  const fullClipSeg = [{ start: 0, end: maxDur, duration: maxDur }];
  let keepSegments = fullClipSeg;
  let noCutNeeded = approvedCuts.length === 0;

  if (!noCutNeeded) {
    const computed = computeSpeechSegments(approvedCuts, maxDur, safePad);
    const coversWhole =
      computed.length === 1 &&
      computed[0].start <= 0.02 &&
      computed[0].end >= maxDur - 0.02;
    if (computed.length === 0 || coversWhole) {
      noCutNeeded = true;
      keepSegments = fullClipSeg;
    } else {
      keepSegments = computed;
    }
  }

  const projectedDuration = noCutNeeded
    ? maxDur
    : Number(
        Math.min(
          maxDur,
          keepSegments.reduce((acc, seg) => acc + seg.duration, 0),
        ).toFixed(3),
      );
  const savedSec = Number(Math.max(0, maxDur - projectedDuration).toFixed(3));

  return {
    cut_confidence: conf,
    min_silence: safeMinSil,
    pad: safePad,
    no_cut_needed: noCutNeeded,
    silence_candidates: silenceCandidates,
    stutter_candidates: stutterCandidates,
    approved_cuts: approvedCuts,
    preserved_candidates: preservedCandidates,
    keep_segments: keepSegments,
    original_duration: maxDur,
    projected_duration: projectedDuration,
    saved_sec: savedSec,
  };
}

let cachedWebmEncoders = null;

async function detectWebmEncoders() {
  if (cachedWebmEncoders) return cachedWebmEncoders;
  const res = await runCmd('ffmpeg', ['-hide_banner', '-encoders'], { timeoutMs: 10_000, allowFail: true });
  const text = String(res?.stdout || '');
  const hasVp9 = /^\s*V\S*\s+libvpx-vp9\b/m.test(text);
  const hasVp8 = /^\s*V\S*\s+libvpx\b/m.test(text);
  const hasLibopus = /^\s*A\S*\s+libopus\b/m.test(text);
  const hasLibvorbis = /^\s*A\S*\s+libvorbis\b/m.test(text);
  const hasNativeOpus = /^\s*A\S*\s+opus\b/m.test(text);

  const videoEncoder = hasVp9 ? 'libvpx-vp9' : (hasVp8 ? 'libvpx' : null);
  const audioEncoder = hasLibopus ? 'libopus' : (hasLibvorbis ? 'libvorbis' : (hasNativeOpus ? 'opus' : null));
  cachedWebmEncoders = { videoEncoder, audioEncoder };
  return cachedWebmEncoders;
}

function buildAspectFilterGraph({ width, height, fit, fps, inputLabel = '0:v', outLabel = 'vout' }) {
  if (fit === 'pad-blur') {
    return [
      `[${inputLabel}]split=2[bg_src][fg_src]`,
      `[bg_src]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=20:2[bg]`,
      `[fg_src]scale=${width}:${height}:force_original_aspect_ratio=decrease[fg]`,
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,fps=${fps},format=yuv420p[${outLabel}]`,
    ].join(';');
  }
  return `[${inputLabel}]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},format=yuv420p[${outLabel}]`;
}

function buildCleanCapcutDraft({ projectName, outDir, videoPath, width, height, aspect, fps, durationSec, cues }) {
  const toUs = (sec) => Math.max(0, Math.round(Number(sec || 0) * 1_000_000));
  const newId = () => crypto.randomUUID().toUpperCase();
  const draftId = newId();
  const nowUs = Date.now() * 1000;
  const totalDurUs = Math.max(toUs(1), toUs(durationSec));
  const videoMatId = newId();

  const videoMaterials = [
    {
      id: videoMatId,
      type: 'video',
      path: videoPath,
      material_name: path.basename(videoPath),
      width,
      height,
      duration: totalDurUs,
      has_audio: true,
    },
  ];
  const videoSegments = [
    {
      id: newId(),
      material_id: videoMatId,
      target_timerange: { start: 0, duration: totalDurUs },
      source_timerange: { start: 0, duration: totalDurUs },
      clip: {
        alpha: 1,
        flip: { horizontal: false, vertical: false },
        rotation: 0,
        scale: { x: 1, y: 1 },
        transform: { x: 0, y: 0 },
      },
      common_keyframes: [],
      volume: 1,
      speed: 1,
    },
  ];

  const textMaterials = [];
  const textSegments = [];
  for (const cue of cues || []) {
    const startUs = toUs(cue.start);
    const durUs = Math.max(100_000, toUs(cue.end - cue.start));
    if (startUs >= totalDurUs) continue;
    const matId = newId();
    textMaterials.push({
      id: matId,
      type: 'subtitle',
      content: JSON.stringify({
        text: cue.text,
        styles: [
          {
            fill: { content: { solid: { color: [1, 1, 1] } } },
            strokes: [{ content: { solid: { color: [0, 0, 0] } }, width: 0.08 }],
            size: 11,
            bold: true,
            range: [0, cue.text.length],
          },
        ],
      }),
      alignment: 1,
      font_size: 11,
      global_alpha: 1,
      text_color: '#FFFFFF',
    });
    textSegments.push({
      id: newId(),
      material_id: matId,
      target_timerange: { start: startUs, duration: Math.min(durUs, totalDurUs - startUs) },
      clip: { alpha: 1, rotation: 0, scale: { x: 1, y: 1 }, transform: { x: 0, y: -0.42 } },
    });
  }

  const tracks = [{ id: newId(), type: 'video', attribute: 0, segments: videoSegments }];
  if (textSegments.length > 0) {
    tracks.push({ id: newId(), type: 'text', attribute: 0, segments: textSegments });
  }

  const draftContent = {
    id: draftId,
    version: 360000,
    generator: `reels-studio/${VERSION}`,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    name: projectName,
    fps,
    duration: totalDurUs,
    canvas_config: { width, height, ratio: aspect },
    materials: { videos: videoMaterials, audios: [], texts: textMaterials },
    tracks,
  };

  const draftMetaInfo = {
    draft_id: draftId,
    draft_name: projectName,
    draft_fold_path: outDir,
    draft_root_path: path.dirname(outDir),
    draft_cover: '',
    tm_duration: totalDurUs,
    tm_draft_create: nowUs,
    tm_draft_modified: nowUs,
    draft_materials: [
      {
        type: 0,
        value: videoMaterials.map((v) => ({
          id: v.id,
          file_Path: v.path,
          extra_info: v.material_name,
          duration: v.duration,
          width: v.width,
          height: v.height,
        })),
      },
    ],
  };

  return { draftContent, draftMetaInfo };
}

function buildCutFilterGraph(segments, hasAudio) {
  const parts = [];
  const concatInputs = [];
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i].start.toFixed(3);
    const e = segments[i].end.toFixed(3);
    parts.push(`[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS[v${i}]`);
    if (hasAudio) {
      parts.push(`[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS[a${i}]`);
      concatInputs.push(`[v${i}][a${i}]`);
    } else {
      concatInputs.push(`[v${i}]`);
    }
  }
  if (hasAudio) {
    parts.push(`${concatInputs.join('')}concat=n=${segments.length}:v=1:a=1[vout][aout]`);
  } else {
    parts.push(`${concatInputs.join('')}concat=n=${segments.length}:v=1:a=0[vout]`);
  }
  return parts.join(';');
}

function parseCsvList(raw, fallback) {
  const src = raw !== undefined && raw !== null && String(raw).trim() !== '' ? String(raw) : fallback;
  const items = src.split(',').map((s) => s.trim()).filter(Boolean);
  return [...new Set(items)];
}

async function runExportMulti({ inputPath, outDirPath, ratiosRaw, fitRaw, formatsRaw, subsPath, fpsRaw, dryRun = false, burnSubs = false }) {
  if (!inputPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video path is required');
  }
  if (!outDirPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out-dir <dir> is required');
  }

  const absInput = path.resolve(inputPath);
  if (!fs.existsSync(absInput) || !fs.statSync(absInput).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input media not found: ${inputPath}`);
  }

  const ratios = parseCsvList(ratiosRaw, '9:16,16:9,1:1,4:5');
  if (ratios.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--ratios must contain at least one aspect ratio');
  }
  for (const r of ratios) {
    if (!MULTI_ASPECTS[r]) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Unsupported ratio "${r}" (valid: ${Object.keys(MULTI_ASPECTS).join(', ')})`,
      );
    }
  }

  const fit = String(fitRaw || 'crop').toLowerCase().trim();
  if (!VALID_FITS.has(fit)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --fit "${fit}" (valid: crop, pad-blur)`);
  }

  const formats = parseCsvList(formatsRaw, 'mp4').map((f) => f.toLowerCase());
  if (formats.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--formats must contain at least one output format');
  }
  for (const fmt of formats) {
    if (!VALID_FORMATS.has(fmt)) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Unsupported format "${fmt}" (valid: ${[...VALID_FORMATS].join(', ')})`,
      );
    }
  }

  const fps = fpsRaw === undefined ? 30 : Number(fpsRaw);
  if (!Number.isFinite(fps) || fps < 1 || fps > 120) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--fps must be within [1, 120] (got "${fpsRaw}")`);
  }

  const sources = [absInput];
  let cues = [];
  let absSubs = null;
  if (subsPath) {
    absSubs = path.resolve(String(subsPath));
    if (!fs.existsSync(absSubs) || !fs.statSync(absSubs).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${subsPath}`);
    }
    sources.push(absSubs);
    cues = parseSrtOrVtt(fs.readFileSync(absSubs, 'utf8'));
  }

  const info = await probeMedia(absInput);
  if (!info.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video stream: ${inputPath}`);
  }

  const absOutDir = path.resolve(outDirPath);
  const hasAudio = Boolean(info.audioStream);
  const durationSec = Number(Math.max(0.1, info.videoDuration || info.duration || 1).toFixed(3));
  const stem = path.basename(absInput, path.extname(absInput)).replace(/[^A-Za-z0-9_-]/g, '_') || 'video';
  const formatSet = new Set(formats);
  const includeSubsFiles = Boolean(absSubs) || formatSet.has('srt') || formatSet.has('ass');
  const wantSrt = Boolean(absSubs) || formatSet.has('srt');
  const wantAss = Boolean(absSubs) || formatSet.has('ass');
  const webmEnc = formatSet.has('webm') ? await detectWebmEncoders() : null;

  if (formatSet.has('webm') && !webmEnc?.videoEncoder) {
    throw new ReelsStudioError(
      ERROR_CODES.TOOL_MISSING,
      'FFmpeg has neither libvpx-vp9 nor libvpx enabled for WebM export',
      { hint: 'Install FFmpeg with libvpx support or omit "webm" from --formats.' },
    );
  }

  const plannedFiles = [];
  for (const r of ratios) {
    const spec = MULTI_ASPECTS[r];
    if (formatSet.has('mp4')) {
      plannedFiles.push({
        relative_path: `${stem}_${spec.slug}.mp4`,
        format: 'mp4',
        ratio: r,
        width: spec.width,
        height: spec.height,
        encoder: 'libx264',
      });
    }
    if (formatSet.has('webm')) {
      plannedFiles.push({
        relative_path: `${stem}_${spec.slug}.webm`,
        format: 'webm',
        ratio: r,
        width: spec.width,
        height: spec.height,
        encoder: webmEnc.videoEncoder,
      });
    }
  }
  if (includeSubsFiles && wantSrt) {
    plannedFiles.push({ relative_path: `${stem}.srt`, format: 'srt', ratio: null });
  }
  if (includeSubsFiles && wantAss) {
    plannedFiles.push({ relative_path: `${stem}.ass`, format: 'ass', ratio: ratios[0] });
  }
  if (formatSet.has('capcut')) {
    plannedFiles.push({ relative_path: 'capcut-draft/draft_content.json', format: 'capcut', ratio: ratios[0] });
    plannedFiles.push({ relative_path: 'capcut-draft/draft_meta_info.json', format: 'capcut', ratio: ratios[0] });
  }
  if (formatSet.has('zip')) {
    plannedFiles.push({ relative_path: 'bundle.zip', format: 'zip', ratio: null });
  }

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      command: 'export-multi',
      input: absInput,
      out_dir: absOutDir,
      fit,
      fps,
      ratios,
      formats,
      duration_sec: durationSec,
      has_audio: hasAudio,
      webm_encoders: webmEnc,
      planned_files: plannedFiles.map((f) => ({
        ...f,
        path: path.join(absOutDir, f.relative_path),
      })),
      manifest_path: path.join(absOutDir, 'export-manifest.json'),
      zero_watermark: ZERO_WATERMARK,
    };
  }

  ensureDirSafe(absOutDir);
  const manifestDest = ensureContainedNonSymlink('export-manifest.json', absOutDir);
  guardNotOverwriteSource(manifestDest, sources);

  const exportedRecords = [];

  await withSafeTempDir('reels-studio-export-multi', async (tmpDir) => {
    const txEntries = [];
    const zipEntries = [];
    let primaryVideoExportPath = absInput;

    for (const r of ratios) {
      const spec = MULTI_ASPECTS[r];
      const baseFilter = buildAspectFilterGraph({
        width: spec.width,
        height: spec.height,
        fit,
        fps,
        inputLabel: '0:v',
        outLabel: 'v_base',
      });

      const renderVariant = async (fmt) => {
        const relName = `${stem}_${spec.slug}.${fmt}`;
        const destPath = ensureContainedNonSymlink(relName, absOutDir);
        guardNotOverwriteSource(destPath, sources);
        const stagedPath = path.join(tmpDir, relName);

        const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absInput];
        const vFilters = [baseFilter];
        let finalVTag = 'v_base';

        if (burnSubs && cues.length > 0) {
          const subAss = path.join(tmpDir, `burn_${spec.slug}.ass`);
          fs.writeFileSync(
            subAss,
            buildAssContent(cues, { width: spec.width, height: spec.height, style: 'clean', position: 'bottom_safe' }),
            'utf8',
          );
          const burned = appendSubtitleBurnFilter({
            assPath: subAss,
            escapeFilterPath: escapeFfmpegFilterPath,
            ffArgs,
            vFilters,
            curV: finalVTag,
            outTag: 'v_burned',
            width: spec.width,
            height: spec.height,
            duration: durationSec,
            tmpDir,
          });
          finalVTag = burned.outTag;
        }

        ffArgs.push('-filter_complex', vFilters.join(';'), '-map', `[${finalVTag}]`);
        if (hasAudio) {
          ffArgs.push('-map', '0:a:0');
        }

        let videoEncUsed = 'libx264';
        if (fmt === 'mp4') {
          ffArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p');
          if (hasAudio) {
            ffArgs.push('-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k');
          } else {
            ffArgs.push('-an');
          }
          ffArgs.push('-movflags', '+faststart', stagedPath);
        } else {
          videoEncUsed = webmEnc.videoEncoder;
          if (videoEncUsed === 'libvpx-vp9') {
            ffArgs.push(
              '-c:v', 'libvpx-vp9',
              '-b:v', '0',
              '-crf', '33',
              '-deadline', 'realtime',
              '-cpu-used', '5',
              '-row-mt', '1',
              '-pix_fmt', 'yuv420p',
            );
          } else {
            ffArgs.push(
              '-c:v', 'libvpx',
              '-b:v', '1200k',
              '-deadline', 'realtime',
              '-cpu-used', '4',
              '-pix_fmt', 'yuv420p',
            );
          }
          if (hasAudio && webmEnc.audioEncoder) {
            if (webmEnc.audioEncoder === 'opus') {
              ffArgs.push('-c:a', 'opus', '-strict', '-2', '-b:a', '128k');
            } else {
              ffArgs.push('-c:a', webmEnc.audioEncoder, '-b:a', '128k');
            }
          } else {
            ffArgs.push('-an');
          }
          ffArgs.push(stagedPath);
        }

        await runCmd('ffmpeg', ffArgs, { timeoutMs: 300_000, errorCode: ERROR_CODES.RENDER_FAILED });
        if (!fs.existsSync(stagedPath) || fs.statSync(stagedPath).size === 0) {
          throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Failed to render ${relName}`);
        }

        if (primaryVideoExportPath === absInput && fmt === 'mp4') {
          primaryVideoExportPath = destPath;
        }

        const hash = sha256File(stagedPath);
        const sizeBytes = fs.statSync(stagedPath).size;
        txEntries.push({ stagedPath, destPath, rootDir: absOutDir, sources });
        zipEntries.push({ name: relName, data: fs.readFileSync(stagedPath) });
        exportedRecords.push({
          path: destPath,
          relative_path: relName,
          format: fmt,
          ratio: r,
          width: spec.width,
          height: spec.height,
          encoder: videoEncUsed,
          size_bytes: sizeBytes,
          sha256: hash,
        });
      };

      if (formatSet.has('mp4')) await renderVariant('mp4');
      if (formatSet.has('webm')) await renderVariant('webm');
    }

    if (includeSubsFiles && wantSrt) {
      const relSrt = `${stem}.srt`;
      const destSrt = ensureContainedNonSymlink(relSrt, absOutDir);
      guardNotOverwriteSource(destSrt, sources);
      const stagedSrt = path.join(tmpDir, relSrt);
      const srtContent = buildSrtFromSegments(cues);
      fs.writeFileSync(stagedSrt, srtContent, 'utf8');
      txEntries.push({ stagedPath: stagedSrt, destPath: destSrt, rootDir: absOutDir, sources });
      zipEntries.push({ name: relSrt, data: Buffer.from(srtContent, 'utf8') });
      exportedRecords.push({
        path: destSrt,
        relative_path: relSrt,
        format: 'srt',
        ratio: null,
        cues_count: cues.length,
        size_bytes: fs.statSync(stagedSrt).size,
        sha256: sha256File(stagedSrt),
      });
    }

    if (includeSubsFiles && wantAss) {
      const primarySpec = MULTI_ASPECTS[ratios[0]];
      const relAss = `${stem}.ass`;
      const destAss = ensureContainedNonSymlink(relAss, absOutDir);
      guardNotOverwriteSource(destAss, sources);
      const stagedAss = path.join(tmpDir, relAss);
      const assContent = buildAssContent(cues, {
        width: primarySpec.width,
        height: primarySpec.height,
        style: 'karaoke',
        position: 'bottom_safe',
      });
      fs.writeFileSync(stagedAss, assContent, 'utf8');
      txEntries.push({ stagedPath: stagedAss, destPath: destAss, rootDir: absOutDir, sources });
      zipEntries.push({ name: relAss, data: Buffer.from(assContent, 'utf8') });
      exportedRecords.push({
        path: destAss,
        relative_path: relAss,
        format: 'ass',
        ratio: ratios[0],
        width: primarySpec.width,
        height: primarySpec.height,
        cues_count: cues.length,
        size_bytes: fs.statSync(stagedAss).size,
        sha256: sha256File(stagedAss),
      });
    }

    if (formatSet.has('capcut')) {
      const primaryRatio = ratios[0];
      const primarySpec = MULTI_ASPECTS[primaryRatio];
      const capcutDir = ensureContainedNonSymlink('capcut-draft', absOutDir);
      const destContent = ensureContainedNonSymlink('capcut-draft/draft_content.json', absOutDir);
      const destMeta = ensureContainedNonSymlink('capcut-draft/draft_meta_info.json', absOutDir);
      guardNotOverwriteSource(destContent, sources);
      guardNotOverwriteSource(destMeta, sources);

      const { draftContent, draftMetaInfo } = buildCleanCapcutDraft({
        projectName: `${stem}-${primarySpec.slug}`,
        outDir: capcutDir,
        videoPath: primaryVideoExportPath,
        width: primarySpec.width,
        height: primarySpec.height,
        aspect: primaryRatio,
        fps,
        durationSec,
        cues,
      });

      const stagedContent = path.join(tmpDir, 'draft_content.json');
      const stagedMeta = path.join(tmpDir, 'draft_meta_info.json');
      const contentStr = `${JSON.stringify(draftContent, null, 2)}\n`;
      const metaStr = `${JSON.stringify(draftMetaInfo, null, 2)}\n`;
      fs.writeFileSync(stagedContent, contentStr, 'utf8');
      fs.writeFileSync(stagedMeta, metaStr, 'utf8');

      txEntries.push({ stagedPath: stagedContent, destPath: destContent, rootDir: absOutDir, sources });
      txEntries.push({ stagedPath: stagedMeta, destPath: destMeta, rootDir: absOutDir, sources });
      zipEntries.push({ name: 'capcut-draft/draft_content.json', data: Buffer.from(contentStr, 'utf8') });
      zipEntries.push({ name: 'capcut-draft/draft_meta_info.json', data: Buffer.from(metaStr, 'utf8') });

      exportedRecords.push({
        path: destContent,
        relative_path: 'capcut-draft/draft_content.json',
        format: 'capcut',
        ratio: primaryRatio,
        size_bytes: fs.statSync(stagedContent).size,
        sha256: sha256File(stagedContent),
      });
      exportedRecords.push({
        path: destMeta,
        relative_path: 'capcut-draft/draft_meta_info.json',
        format: 'capcut',
        ratio: primaryRatio,
        size_bytes: fs.statSync(stagedMeta).size,
        sha256: sha256File(stagedMeta),
      });
    }

    if (formatSet.has('zip')) {
      const relZip = 'bundle.zip';
      const destZip = ensureContainedNonSymlink(relZip, absOutDir);
      guardNotOverwriteSource(destZip, sources);
      const stagedZip = path.join(tmpDir, relZip);
      const zipBuf = createZipBuffer(zipEntries);
      fs.writeFileSync(stagedZip, zipBuf);
      txEntries.push({ stagedPath: stagedZip, destPath: destZip, rootDir: absOutDir, sources });
      exportedRecords.push({
        path: destZip,
        relative_path: relZip,
        format: 'zip',
        ratio: null,
        entries_count: zipEntries.length,
        size_bytes: zipBuf.length,
        sha256: sha256File(stagedZip),
      });
    }

    const manifestPayload = {
      reels_studio_version: VERSION,
      license: 'MIT',
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
      command: 'export-multi',
      created_at: new Date().toISOString(),
      input: absInput,
      input_sha256: sha256File(absInput),
      out_dir: absOutDir,
      fit,
      fps,
      ratios,
      formats,
      files: exportedRecords,
    };
    const stagedManifest = path.join(tmpDir, 'export-manifest.json');
    fs.writeFileSync(stagedManifest, `${JSON.stringify(manifestPayload, null, 2)}\n`, 'utf8');
    txEntries.push({ stagedPath: stagedManifest, destPath: manifestDest, rootDir: absOutDir, sources });

    publishTransaction(txEntries);
  });

  return {
    ok: true,
    dry_run: false,
    command: 'export-multi',
    input: absInput,
    out_dir: absOutDir,
    manifest: manifestDest,
    fit,
    fps,
    ratios,
    formats,
    files_count: exportedRecords.length,
    files: exportedRecords,
    zero_watermark: ZERO_WATERMARK,
  };
}

async function runInsertBroll({ inputPath, subsPath, phrase, brollPath, outPath, durationRaw, modeRaw, dryRun = false }) {
  if (!inputPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video path is required');
  }
  if (!subsPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--subs <file.srt> is required');
  }
  if (!phrase || !String(phrase).trim()) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--phrase "<spoken phrase>" is required');
  }
  if (!brollPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--broll <imgOrVideo> is required');
  }
  if (!outPath && !dryRun) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');
  }

  const mode = String(modeRaw || 'full').toLowerCase().trim();
  if (!VALID_BROLL_MODES.has(mode)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --mode "${mode}" (valid: full, pip)`);
  }

  let explicitDur = null;
  if (durationRaw !== undefined && durationRaw !== null && String(durationRaw).trim() !== '') {
    explicitDur = Number(durationRaw);
    if (!Number.isFinite(explicitDur) || explicitDur <= 0 || explicitDur > 3600) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--duration must be > 0 seconds (got "${durationRaw}")`);
    }
  }

  const absInput = path.resolve(inputPath);
  const absSubs = path.resolve(String(subsPath));
  const absBroll = path.resolve(String(brollPath));
  if (!fs.existsSync(absInput) || !fs.statSync(absInput).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${inputPath}`);
  }
  if (!fs.existsSync(absSubs) || !fs.statSync(absSubs).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${subsPath}`);
  }
  if (!fs.existsSync(absBroll) || !fs.statSync(absBroll).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `B-roll asset not found: ${brollPath}`);
  }

  const sources = [absInput, absSubs, absBroll];
  const absOut = outPath ? guardNotOverwriteSource(outPath, sources) : null;

  const mainInfo = await probeMedia(absInput);
  if (!mainInfo.videoStream || !mainInfo.width || !mainInfo.height) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no valid video stream: ${inputPath}`);
  }

  const isImg = IMAGE_EXT_RE.test(absBroll);
  if (!isImg) {
    const brollInfo = await probeMedia(absBroll);
    if (!brollInfo.videoStream) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `B-roll file has no video stream: ${brollPath}`);
    }
  }

  const cues = parseSrtOrVtt(fs.readFileSync(absSubs, 'utf8'));
  const anchor = findPhraseAnchor(cues, phrase);

  const mainDur = Number(Math.max(0.1, mainInfo.videoDuration || mainInfo.duration || 1).toFixed(3));
  const startSec = Number(Math.max(0, Math.min(Math.max(0, mainDur - 0.1), anchor.start_sec)).toFixed(3));
  const rawEnd = explicitDur !== null ? startSec + explicitDur : anchor.end_sec;
  const endSec = Number(Math.min(mainDur, Math.max(startSec + 0.1, rawEnd)).toFixed(3));

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      command: 'insert-broll',
      input: absInput,
      broll: absBroll,
      broll_type: isImg ? 'image' : 'video',
      out: absOut,
      matched_cue: anchor.matched_cue,
      start_sec: startSec,
      end_sec: endSec,
      match_score: anchor.match_score,
      mode,
      zero_watermark: ZERO_WATERMARK,
    };
  }

  const mainW = Math.max(2, Math.floor(mainInfo.width / 2) * 2);
  const mainH = Math.max(2, Math.floor(mainInfo.height / 2) * 2);
  const hasAudio = Boolean(mainInfo.audioStream);

  await withSafeTempDir('reels-studio-insert-broll', async (tmpDir) => {
    const ext = path.extname(absOut).toLowerCase() || '.mp4';
    const tmpOut = path.join(tmpDir, `broll-out${ext}`);
    const enableExpr = `between(t,${startSec.toFixed(3)},${endSec.toFixed(3)})`;

    let filterComplex;
    if (mode === 'pip') {
      const pipW = Math.max(64, Math.floor((mainW * 0.38) / 2) * 2);
      const pipH = Math.max(64, Math.floor(Math.min(mainH * 0.36, (pipW * 9) / 16) / 2) * 2);
      const marginX = Math.max(16, Math.round(mainW * 0.04));
      const marginY = Math.max(16, Math.round(mainH * 0.06));
      filterComplex = [
        `[0:v]scale=${mainW}:${mainH},setsar=1[base]`,
        `[1:v]scale=${pipW}:${pipH}:force_original_aspect_ratio=increase,crop=${pipW}:${pipH},setsar=1,pad=iw+8:ih+8:4:4:color=white@0.85[pip]`,
        `[base][pip]overlay=x=W-w-${marginX}:y=${marginY}:shortest=1:enable='${enableExpr}',format=yuv420p[vout]`,
      ].join(';');
    } else {
      filterComplex = [
        `[0:v]scale=${mainW}:${mainH},setsar=1[base]`,
        `[1:v]scale=${mainW}:${mainH}:force_original_aspect_ratio=increase,crop=${mainW}:${mainH},setsar=1[broll]`,
        `[base][broll]overlay=0:0:shortest=1:enable='${enableExpr}',format=yuv420p[vout]`,
      ].join(';');
    }

    const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absInput];
    if (isImg) {
      ffArgs.push('-loop', '1', '-i', absBroll);
    } else {
      ffArgs.push('-stream_loop', '-1', '-i', absBroll);
    }
    ffArgs.push('-filter_complex', filterComplex, '-map', '[vout]');
    if (hasAudio) {
      ffArgs.push('-map', '0:a:0', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k');
    } else {
      ffArgs.push('-an');
    }
    ffArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p');
    if (ext === '.mp4' || ext === '.mov') {
      ffArgs.push('-movflags', '+faststart');
    }
    ffArgs.push('-t', mainDur.toFixed(3), tmpOut);

    await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000, errorCode: ERROR_CODES.RENDER_FAILED });
    if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'insert-broll failed to produce output video');
    }

    publishStagedFile(tmpOut, absOut, { sources });
  });

  return {
    ok: true,
    dry_run: false,
    command: 'insert-broll',
    out: absOut,
    broll: absBroll,
    broll_type: isImg ? 'image' : 'video',
    matched_cue: anchor.matched_cue,
    start_sec: startSec,
    end_sec: endSec,
    match_score: anchor.match_score,
    mode,
    zero_watermark: ZERO_WATERMARK,
  };
}

async function runSafeCut({
  inputPath,
  outPath,
  subsPath,
  cutConfidenceRaw = 0.85,
  noiseRaw = -35,
  minSilenceRaw = 0.5,
  padRaw = 0.12,
  dryRun = false,
}) {
  if (!inputPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video path is required');
  }
  if (!outPath && !dryRun) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');
  }

  const cutConfidence = Number(cutConfidenceRaw);
  if (!Number.isFinite(cutConfidence) || cutConfidence < 0.5 || cutConfidence > 0.99) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `--cut-confidence must be within [0.5, 0.99] (got "${cutConfidenceRaw}")`,
    );
  }
  const noiseDb = Number(noiseRaw);
  if (!Number.isFinite(noiseDb) || noiseDb < -80 || noiseDb > -5) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--noise must be within [-80, -5] dB (got "${noiseRaw}")`);
  }
  const minSilence = Number(minSilenceRaw);
  if (!Number.isFinite(minSilence) || minSilence <= 0 || minSilence > 30) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--min-silence must be within (0, 30]s (got "${minSilenceRaw}")`);
  }
  const pad = Number(padRaw);
  if (!Number.isFinite(pad) || pad < 0 || pad > 5) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--pad must be within [0, 5]s (got "${padRaw}")`);
  }

  const absInput = path.resolve(inputPath);
  if (!fs.existsSync(absInput) || !fs.statSync(absInput).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${inputPath}`);
  }

  const sources = [absInput];
  let cues = [];
  if (subsPath) {
    const absSubs = path.resolve(String(subsPath));
    if (!fs.existsSync(absSubs) || !fs.statSync(absSubs).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${subsPath}`);
    }
    sources.push(absSubs);
    cues = parseSrtOrVtt(fs.readFileSync(absSubs, 'utf8'));
  }

  const absOut = outPath ? guardNotOverwriteSource(outPath, sources) : null;
  const info = await probeMedia(absInput);
  if (!info.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video stream: ${inputPath}`);
  }

  const originalDur = Number(Math.max(0.05, info.videoDuration || info.duration || 0).toFixed(3));
  const hasAudio = Boolean(info.audioStream);

  let silences = [];
  if (hasAudio) {
    const silRes = await runCmd(
      'ffmpeg',
      [
        '-hide_banner', '-nostats',
        '-i', absInput,
        '-af', `silencedetect=noise=${noiseDb}dB:d=${minSilence}`,
        '-f', 'null', '-',
      ],
      { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );
    silences = parseSilencesWithEof(silRes.stderr, originalDur, minSilence);
  }

  const plan = planSafeCuts({
    silences,
    cues,
    totalDuration: originalDur,
    cutConfidence,
    minSilence,
    pad,
  });

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      command: 'safe-cut',
      input: absInput,
      out: absOut,
      ...plan,
      zero_watermark: ZERO_WATERMARK,
    };
  }

  let actualDuration = originalDur;
  let actualSavedSec = 0;

  await withSafeTempDir('reels-studio-safe-cut', async (tmpDir) => {
    const ext = path.extname(absOut).toLowerCase() || '.mp4';
    const tmpOut = path.join(tmpDir, `safe-cut${ext}`);

    if (plan.no_cut_needed) {
      const copyArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absInput, '-c', 'copy'];
      if (ext === '.mp4' || ext === '.mov') copyArgs.push('-movflags', '+faststart');
      copyArgs.push(tmpOut);
      const copyRes = await runCmd('ffmpeg', copyArgs, { timeoutMs: 120_000, allowFail: true });
      if (!copyRes.ok || !fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
        const encArgs = [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', absInput,
          '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
        ];
        if (hasAudio) encArgs.push('-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k');
        if (ext === '.mp4' || ext === '.mov') encArgs.push('-movflags', '+faststart');
        encArgs.push(tmpOut);
        await runCmd('ffmpeg', encArgs, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });
      }
      actualDuration = originalDur;
      actualSavedSec = 0;
    } else {
      const filterGraph = buildCutFilterGraph(plan.keep_segments, hasAudio);
      const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absInput];
      if (filterGraph.length > 4096) {
        const scriptFile = path.join(tmpDir, 'safe-cut-filter.txt');
        fs.writeFileSync(scriptFile, filterGraph, 'utf8');
        ffArgs.push('-filter_complex_script', scriptFile);
      } else {
        ffArgs.push('-filter_complex', filterGraph);
      }
      ffArgs.push('-map', '[vout]');
      if (hasAudio) ffArgs.push('-map', '[aout]');
      ffArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
      if (hasAudio) ffArgs.push('-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k');
      if (ext === '.mp4' || ext === '.mov') ffArgs.push('-movflags', '+faststart');
      ffArgs.push(tmpOut);

      await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000, errorCode: ERROR_CODES.RENDER_FAILED });
      const outInfo = await probeMedia(tmpOut);
      actualDuration = Number((outInfo.videoDuration || outInfo.duration || 0).toFixed(3));
      actualSavedSec = Number(Math.max(0, originalDur - actualDuration).toFixed(3));
    }

    if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'safe-cut failed to produce a valid output video');
    }

    publishStagedFile(tmpOut, absOut, { sources });
  });

  return {
    ok: true,
    dry_run: false,
    command: 'safe-cut',
    input: absInput,
    out: absOut,
    ...plan,
    actual_duration: actualDuration,
    actual_saved_sec: actualSavedSec,
    zero_watermark: ZERO_WATERMARK,
  };
}

export default {
  name: 'multiformat',
  version: '3.0.0',
  provides: ['multiformat'],
  needs: ['env', 'video', 'speech', 'postprod'],

  register(api) {
    api.registerService('multiformat', {
      MULTI_ASPECTS,
      foldVietnamese,
      findPhraseAnchor,
      planSafeCuts,
      createZipBuffer,
    });

    api.registerCommand({
      name: 'export-multi',
      summary: 'Export one video to multiple aspect ratios and formats (mp4, webm, srt, ass, capcut, zip) with SHA-256 manifest',
      usage: 'reels-studio export-multi <input> --out-dir <dir> [--ratios 9:16,16:9,1:1,4:5] [--fit crop|pad-blur] [--formats mp4,webm,srt,ass,capcut,zip] [--subs <file.srt>] [--fps 30] [--dry-run]',
      async run({ args, flags }) {
        return runExportMulti({
          inputPath: args[0],
          outDirPath: flags['out-dir'] ? String(flags['out-dir']) : (flags.out ? String(flags.out) : ''),
          ratiosRaw: flags.ratios,
          fitRaw: flags.fit,
          formatsRaw: flags.formats,
          subsPath: flags.subs ? String(flags.subs) : '',
          fpsRaw: flags.fps,
          dryRun: Boolean(flags['dry-run']),
          burnSubs: Boolean(flags['burn-subs']),
        });
      },
    });

    api.registerCommand({
      name: 'insert-broll',
      summary: 'Insert image or video B-roll anchored to a spoken Vietnamese/English phrase matched fuzzily in SRT/VTT',
      usage: 'reels-studio insert-broll <input> --subs <file.srt> --phrase "<spoken phrase>" --broll <imgOrVideo> --out <out.mp4> [--duration <sec>] [--mode full|pip] [--dry-run]',
      async run({ args, flags }) {
        return runInsertBroll({
          inputPath: args[0],
          subsPath: flags.subs ? String(flags.subs) : '',
          phrase: flags.phrase ? String(flags.phrase) : '',
          brollPath: flags.broll ? String(flags.broll) : '',
          outPath: flags.out ? String(flags.out) : '',
          durationRaw: flags.duration,
          modeRaw: flags.mode,
          dryRun: Boolean(flags['dry-run']),
        });
      },
    });

    api.registerCommand({
      name: 'safe-cut',
      summary: 'Conservative confidence-gated silence and stutter cut that preserves speech whenever evidence is below threshold',
      usage: 'reels-studio safe-cut <input> --out <out.mp4> [--subs <file.srt>] [--cut-confidence 0.85] [--noise -35] [--min-silence 0.5] [--pad 0.12] [--dry-run]',
      async run({ args, flags }) {
        return runSafeCut({
          inputPath: args[0],
          outPath: flags.out ? String(flags.out) : '',
          subsPath: flags.subs ? String(flags.subs) : '',
          cutConfidenceRaw: flags['cut-confidence'] ?? 0.85,
          noiseRaw: flags.noise ?? flags['noise-db'] ?? -35,
          minSilenceRaw: flags['min-silence'] ?? 0.5,
          padRaw: flags.pad ?? 0.12,
          dryRun: Boolean(flags['dry-run']),
        });
      },
    });

    api.registerMcpTool({
      name: 'reels_export_multi',
      description: 'Export a video across multiple aspect ratios (9:16, 16:9, 16:9-4k, 1:1, 4:5) and formats (mp4, webm, srt, ass, capcut, zip) with SHA-256 manifest',
      inputSchema: {
        type: 'object',
        required: ['input', 'out_dir'],
        properties: {
          input: { type: 'string', description: 'Source video file path' },
          out_dir: { type: 'string', description: 'Output directory path' },
          ratios: { type: 'string', description: 'Comma-separated ratios: 9:16,16:9,16:9-4k,1:1,4:5' },
          fit: { type: 'string', description: 'crop | pad-blur' },
          formats: { type: 'string', description: 'Comma-separated formats: mp4,webm,srt,ass,capcut,zip' },
          subs: { type: 'string', description: 'Optional SRT/VTT subtitle file path' },
          fps: { type: 'number', description: 'Target FPS (1..120, default 30)' },
          dry_run: { type: 'boolean', description: 'Return full export plan without rendering' },
        },
      },
      handler: (args = {}) => {
        const flags = { 'out-dir': args.out_dir };
        if (args.ratios) flags.ratios = String(args.ratios);
        if (args.fit) flags.fit = String(args.fit);
        if (args.formats) flags.formats = String(args.formats);
        if (args.subs) flags.subs = String(args.subs);
        if (args.fps !== undefined) flags.fps = String(args.fps);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('export-multi', [args.input], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_insert_broll',
      description: 'Insert an image or video B-roll anchored to a spoken phrase matched accent-insensitively in an SRT/VTT file',
      inputSchema: {
        type: 'object',
        required: ['input', 'subs', 'phrase', 'broll', 'out'],
        properties: {
          input: { type: 'string', description: 'Main video path' },
          subs: { type: 'string', description: 'Subtitle (.srt or .vtt) file path' },
          phrase: { type: 'string', description: 'Spoken phrase to anchor B-roll timestamp' },
          broll: { type: 'string', description: 'Image or video B-roll asset path' },
          out: { type: 'string', description: 'Output MP4 path' },
          duration: { type: 'number', description: 'Optional override duration in seconds' },
          mode: { type: 'string', description: 'full | pip (default full)' },
          dry_run: { type: 'boolean', description: 'Match timestamp only without rendering' },
        },
      },
      handler: (args = {}) => {
        const flags = {
          subs: args.subs,
          phrase: args.phrase,
          broll: args.broll,
          out: args.out,
        };
        if (args.duration !== undefined) flags.duration = String(args.duration);
        if (args.mode) flags.mode = String(args.mode);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('insert-broll', [args.input], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_safe_cut',
      description: 'Conservative confidence-thresholded silence and stutter cutter that preserves uncertain speech',
      inputSchema: {
        type: 'object',
        required: ['input', 'out'],
        properties: {
          input: { type: 'string', description: 'Source video path' },
          out: { type: 'string', description: 'Output MP4 path' },
          subs: { type: 'string', description: 'Optional SRT/VTT file for stutter/filler detection' },
          cut_confidence: { type: 'number', description: 'Confidence threshold within [0.5, 0.99], default 0.85' },
          noise: { type: 'number', description: 'Silence threshold in dB, default -35' },
          min_silence: { type: 'number', description: 'Minimum silence duration in seconds, default 0.5' },
          pad: { type: 'number', description: 'Padding around speech in seconds, default 0.12' },
          dry_run: { type: 'boolean', description: 'Return cut plan without rendering' },
        },
      },
      handler: (args = {}) => {
        const flags = { out: args.out };
        if (args.subs) flags.subs = String(args.subs);
        if (args.cut_confidence !== undefined) flags['cut-confidence'] = String(args.cut_confidence);
        if (args.noise !== undefined) flags.noise = String(args.noise);
        if (args.min_silence !== undefined) flags['min-silence'] = String(args.min_silence);
        if (args.pad !== undefined) flags.pad = String(args.pad);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('safe-cut', [args.input], flags);
      },
    });
  },
};
