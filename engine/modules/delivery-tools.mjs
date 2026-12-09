// Reels Studio v4.2 — Agent Visual/Audio Perception, Text-Based Multi-Window Cutter,
// Speed Ramp (Pitch-Preserved), 18-Platform Upload Limits + Exact Target-MB Compressor & Paid-Social Ad Variants
// MIT License · Pure Node.js >= 20 ESM · Zero runtime deps · shell: false ONLY · Zero watermark · Zero paywall

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  assertSafeLocalFile,
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  publishTransaction,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { parseSrtOrVtt } from './speech.mjs';
import { probeMedia } from './video.mjs';

const MAX_KEEP_WINDOWS = 80;
const SAFE_HEX_RE = /^#[0-9a-fA-F]{3,8}$/;

export const PLATFORM_UPLOAD_LIMITS = Object.freeze({
  github: Object.freeze({
    id: 'github',
    name: 'GitHub PR / Issues',
    category: 'code',
    max_mb: 10,
    paid_max_mb: 100,
    max_duration_sec: null,
    recommended_container: 'mp4',
    recommended_max_height: 720,
    recommended_fps: 30,
    notes_vi: 'Tài khoản miễn phí giới hạn 10 MB/video khi kéo thả vào PR/Issue (gói trả phí 100 MB).',
  }),
  discord: Object.freeze({
    id: 'discord',
    name: 'Discord',
    category: 'messaging',
    max_mb: 20,
    paid_max_mb: 500,
    max_duration_sec: null,
    recommended_container: 'mp4',
    recommended_max_height: 720,
    recommended_fps: 30,
    notes_vi: 'Tài khoản miễn phí giới hạn 20 MB (Nitro Basic 50 MB, Nitro 500 MB–1 GB).',
  }),
  gmail: Object.freeze({
    id: 'gmail',
    name: 'Gmail',
    category: 'email',
    max_mb: 25,
    paid_max_mb: 25,
    max_duration_sec: null,
    recommended_container: 'mp4',
    recommended_max_height: 720,
    recommended_fps: 30,
    notes_vi: 'Đính kèm trực tiếp tối đa 25 MB; tệp lớn hơn tự chuyển sang liên kết Google Drive.',
  }),
  outlook: Object.freeze({
    id: 'outlook',
    name: 'Outlook.com',
    category: 'email',
    max_mb: 25,
    paid_max_mb: 25,
    max_duration_sec: null,
    recommended_container: 'mp4',
    recommended_max_height: 720,
    recommended_fps: 30,
    notes_vi: 'Đính kèm email tối đa 25 MB; lớn hơn phải gửi qua OneDrive.',
  }),
  whatsapp: Object.freeze({
    id: 'whatsapp',
    name: 'WhatsApp (Video)',
    category: 'messaging',
    max_mb: 100,
    paid_max_mb: 100,
    max_duration_sec: 90,
    recommended_container: 'mp4',
    recommended_max_height: 720,
    recommended_fps: 30,
    notes_vi: 'Video thường tối đa 100 MB (64 MB mạng chậm); WhatsApp Status tối đa 90 giây.',
  }),
  'whatsapp-doc': Object.freeze({
    id: 'whatsapp-doc',
    name: 'WhatsApp (Document)',
    category: 'messaging',
    max_mb: 2048,
    paid_max_mb: 2048,
    max_duration_sec: null,
    recommended_container: 'mp4',
    recommended_max_height: 1080,
    recommended_fps: 30,
    notes_vi: 'Gửi dạng Tài liệu giữ nguyên chất lượng gốc tối đa 2 GB.',
  }),
  telegram: Object.freeze({
    id: 'telegram',
    name: 'Telegram',
    category: 'messaging',
    max_mb: 2048,
    paid_max_mb: 4096,
    max_duration_sec: null,
    recommended_container: 'mp4',
    recommended_max_height: 1080,
    recommended_fps: 30,
    notes_vi: 'Tối đa 2 GB miễn phí (4 GB với Telegram Premium).',
  }),
  slack: Object.freeze({
    id: 'slack',
    name: 'Slack',
    category: 'messaging',
    max_mb: 1024,
    paid_max_mb: 1024,
    max_duration_sec: null,
    recommended_container: 'mp4',
    recommended_max_height: 1080,
    recommended_fps: 30,
    notes_vi: 'Giới hạn 1 GB mỗi tệp; nên nén dưới 25–50 MB để đồng đội mở xem nhanh trên di động.',
  }),
  teams: Object.freeze({
    id: 'teams',
    name: 'Microsoft Teams (Chat)',
    category: 'messaging',
    max_mb: 100,
    paid_max_mb: 100,
    max_duration_sec: null,
    recommended_container: 'mp4',
    recommended_max_height: 1080,
    recommended_fps: 30,
    notes_vi: 'Tối đa 100 MB mỗi tệp đính kèm trong khung trò chuyện (tối đa 10 tệp/tin nhắn).',
  }),
  tiktok: Object.freeze({
    id: 'tiktok',
    name: 'TikTok',
    category: 'social',
    max_mb: 287,
    paid_max_mb: 287,
    max_duration_sec: 3600,
    recommended_width: 1080,
    recommended_height: 1920,
    recommended_container: 'mp4',
    recommended_max_height: 1920,
    recommended_fps: 30,
    safe_zone_top_pct: 14,
    safe_zone_bottom_pct: 25,
    notes_vi: 'Khuyến nghị 1080×1920 (9:16), tải lên tối đa 60 phút, giữ sạch 14% trên / 25% dưới.',
  }),
  'instagram-reels': Object.freeze({
    id: 'instagram-reels',
    name: 'Instagram Reels',
    category: 'social',
    max_mb: 250,
    paid_max_mb: 250,
    max_duration_sec: 1200,
    recommended_width: 1080,
    recommended_height: 1920,
    recommended_container: 'mp4',
    recommended_max_height: 1920,
    recommended_fps: 30,
    safe_zone_top_pct: 14,
    safe_zone_bottom_pct: 25,
    notes_vi: 'Tối thiểu 720p 30fps, khuyến nghị 1080×1920, giữ vùng an toàn tránh che nút tương tác.',
  }),
  'youtube-shorts': Object.freeze({
    id: 'youtube-shorts',
    name: 'YouTube Shorts',
    category: 'social',
    max_mb: 512,
    paid_max_mb: 512,
    max_duration_sec: 180,
    recommended_width: 1080,
    recommended_height: 1920,
    recommended_container: 'mp4',
    recommended_max_height: 1920,
    recommended_fps: 30,
    safe_zone_top_pct: 14,
    safe_zone_bottom_pct: 25,
    notes_vi: 'Khung dọc 9:16 hoặc vuông 1:1, thời lượng tối đa 3 phút (180 giây).',
  }),
  youtube: Object.freeze({
    id: 'youtube',
    name: 'YouTube',
    category: 'social',
    max_mb: 262144,
    paid_max_mb: 262144,
    max_duration_sec: 43200,
    recommended_width: 1920,
    recommended_height: 1080,
    recommended_container: 'mp4',
    recommended_max_height: 2160,
    recommended_fps: 30,
    notes_vi: 'Tối đa 256 GB hoặc 12 giờ (tài khoản chưa xác minh tối đa 15 phút).',
  }),
  x: Object.freeze({
    id: 'x',
    name: 'X (Twitter)',
    category: 'social',
    max_mb: 512,
    paid_max_mb: 16384,
    max_duration_sec: 140,
    recommended_width: 1920,
    recommended_height: 1080,
    recommended_container: 'mp4',
    recommended_max_height: 1080,
    recommended_fps: 30,
    notes_vi: 'Tài khoản miễn phí tối đa 512 MB và 140 giây; Premium tối đa 16 GB.',
  }),
  linkedin: Object.freeze({
    id: 'linkedin',
    name: 'LinkedIn',
    category: 'social',
    max_mb: 5120,
    paid_max_mb: 5120,
    max_duration_sec: 900,
    recommended_width: 1080,
    recommended_height: 1350,
    recommended_container: 'mp4',
    recommended_max_height: 1350,
    recommended_fps: 30,
    notes_vi: 'Tối đa 5 GB và 15 phút; định dạng 4:5 hoặc 1:1 hiển thị nổi bật trên bảng tin.',
  }),
  pinterest: Object.freeze({
    id: 'pinterest',
    name: 'Pinterest Video Pin',
    category: 'social',
    max_mb: 2048,
    paid_max_mb: 2048,
    max_duration_sec: 300,
    recommended_width: 1080,
    recommended_height: 1920,
    recommended_container: 'mp4',
    recommended_max_height: 1920,
    recommended_fps: 30,
    safe_zone_top_pct: 14,
    safe_zone_bottom_pct: 25,
    notes_vi: 'Khuyến nghị 1080×1920 (9:16), thời lượng từ 4 giây đến 5 phút.',
  }),
  'appstore-iphone': Object.freeze({
    id: 'appstore-iphone',
    name: 'Apple App Store Preview (iPhone)',
    category: 'appstore',
    max_mb: 500,
    paid_max_mb: 500,
    min_duration_sec: 15,
    max_duration_sec: 30,
    recommended_width: 886,
    recommended_height: 1920,
    recommended_container: 'mov',
    recommended_max_height: 1920,
    recommended_fps: 30,
    notes_vi: 'Chuẩn iPhone Face ID/Dynamic Island: đúng 886×1920 dọc (hoặc 1920×886 ngang), 15–30s, tối đa 30fps và 500 MB.',
  }),
  'appstore-ipad': Object.freeze({
    id: 'appstore-ipad',
    name: 'Apple App Store Preview (iPad)',
    category: 'appstore',
    max_mb: 500,
    paid_max_mb: 500,
    min_duration_sec: 15,
    max_duration_sec: 30,
    recommended_width: 1200,
    recommended_height: 1600,
    recommended_container: 'mov',
    recommended_max_height: 1600,
    recommended_fps: 30,
    notes_vi: 'Chuẩn iPad App Store: đúng 1200×1600, 15–30s, tối đa 30fps và 500 MB.',
  }),
});

function round3(n) {
  return Number((Number(n) || 0).toFixed(3));
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHex(val, fallback) {
  const s = String(val ?? '').trim();
  return SAFE_HEX_RE.test(s) ? s : fallback;
}

function formatTimecode(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function buildAtempoChain(rate) {
  const r = Number(rate);
  if (!Number.isFinite(r) || r < 0.25 || r > 4.0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Speed rate "${rate}" out of supported range [0.25, 4.0].`);
  }
  const filters = [];
  let rem = r;
  while (rem > 2.0 + 1e-6) {
    filters.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5 - 1e-6) {
    filters.push('atempo=0.5');
    rem /= 0.5;
  }
  const finalVal = Number(rem.toFixed(4));
  filters.push(`atempo=${Number.isInteger(finalVal) ? finalVal.toFixed(1) : finalVal}`);
  return filters.join(',');
}

export function parseTimeWindowsSpec(raw, maxDuration = Infinity) {
  if (raw === undefined || raw === null || raw === '') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Missing --windows specification.');
  }
  let items = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else {
    const str = String(raw).trim();
    if (str.startsWith('[')) {
      try {
        items = JSON.parse(str);
      } catch (err) {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON --windows: ${err.message}`);
      }
    } else if (fs.existsSync(path.resolve(str))) {
      const safeWinFile = assertSafeLocalFile(str, 'Windows JSON file');
      try {
        items = JSON.parse(fs.readFileSync(safeWinFile, 'utf8'));
      } catch (err) {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON file for --windows: ${err.message}`);
      }
    } else {
      items = str
        .split(/[,;\n]+/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((chunk) => {
          const m = chunk.match(/^([0-9]+(?:\.[0-9]+)?)\s*[-:]\s*([0-9]+(?:\.[0-9]+)?)$/);
          if (!m) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid window span "${chunk}". Use "start-end" (e.g. "0.5-3.2,5.0-8.5").`);
          }
          return { start: Number.parseFloat(m[1]), end: Number.parseFloat(m[2]) };
        });
    }
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Windows list must contain at least 1 span.');
  }
  if (items.length > MAX_KEEP_WINDOWS) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Too many windows (${items.length} > max ${MAX_KEEP_WINDOWS}).`);
  }

  const parsed = items.map((w, i) => {
    const s = Number(w?.start);
    const e = Number(w?.end);
    if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e <= s) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid window #${i + 1}: start=${w?.start}, end=${w?.end}`);
    }
    const clampedS = Math.max(0, Math.min(maxDuration, s));
    const clampedE = Math.max(0, Math.min(maxDuration, e));
    if (clampedE - clampedS < 0.06) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Window #${i + 1} is shorter than 0.06s after clamping to media duration.`);
    }
    return { start: round3(clampedS), end: round3(clampedE) };
  });

  // Sort & merge overlapping spans
  parsed.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const w of parsed) {
    const prev = merged[merged.length - 1];
    if (prev && w.start <= prev.end + 0.01) {
      prev.end = round3(Math.max(prev.end, w.end));
    } else {
      merged.push({ ...w });
    }
  }
  return merged;
}

export function invertCutWindows(cutWindows, totalDuration) {
  const maxDur = Math.max(0, Number(totalDuration) || 0);
  const keep = [];
  let cursor = 0;
  for (const w of cutWindows) {
    if (w.start > cursor + 0.06) {
      keep.push({ start: round3(cursor), end: round3(w.start) });
    }
    cursor = Math.max(cursor, w.end);
  }
  if (maxDur > cursor + 0.06) {
    keep.push({ start: round3(cursor), end: round3(maxDur) });
  }
  return keep;
}

export function snapWindowsToTranscript(windows, transcriptUnits, totalDuration) {
  if (!Array.isArray(transcriptUnits) || transcriptUnits.length === 0) {
    return { windows, remaining_lines: [] };
  }
  const snapped = [];
  const keptLines = [];
  for (const w of windows) {
    const overlapping = transcriptUnits.filter((u) => {
      const uStart = Number(u.start) || 0;
      const uEnd = Number(u.end) || uStart;
      const uDur = Math.max(0.001, uEnd - uStart);
      const mid = (uStart + uEnd) / 2;
      const overlap = Math.max(0, Math.min(w.end, uEnd) - Math.max(w.start, uStart));
      return (mid >= w.start && mid <= w.end) || overlap / uDur >= 0.5;
    });
    if (overlapping.length > 0) {
      const ns = Math.max(0, Math.min(w.start, overlapping[0].start));
      const ne = Math.min(totalDuration, Math.max(w.end, overlapping[overlapping.length - 1].end));
      snapped.push({ start: round3(ns), end: round3(ne) });
      for (const u of overlapping) {
        if (u.text) keptLines.push({ start: round3(u.start), end: round3(u.end), text: String(u.text).trim() });
      }
    } else {
      snapped.push({ ...w });
    }
  }
  return { windows: snapped, remaining_lines: keptLines };
}

function loadTranscriptUnits(transcriptPath) {
  if (!transcriptPath) return [];
  const abs = assertSafeLocalFile(transcriptPath, 'Transcript file');
  const raw = fs.readFileSync(abs, 'utf8');
  if (abs.toLowerCase().endsWith('.json')) {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.words)) return parsed.words;
    if (Array.isArray(parsed?.segments)) return parsed.segments;
    return [];
  }
  return parseSrtOrVtt(raw);
}

export function computeTargetBitrateKbps({ durationSec, targetMb, audioKbps = 96 }) {
  const dur = Math.max(0.5, Number(durationSec) || 1);
  const mb = Number(targetMb);
  if (!Number.isFinite(mb) || mb <= 0.1 || mb > 300000) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid target_mb: "${targetMb}"`, {
      detail: { spec_error_code: 'E-reels-studio-v42-004', target_mb: targetMb },
    });
  }
  const safeAudio = Math.max(32, Math.min(256, Number(audioKbps) || 96));
  const totalBits = mb * 1024 * 1024 * 8 * 0.90; // 10% muxing/container overhead safety margin
  const totalKbps = totalBits / dur / 1000;
  const videoKbps = Math.max(120, Math.floor(totalKbps - safeAudio));
  return {
    target_bytes: Math.floor(mb * 1024 * 1024),
    total_kbps: Math.floor(totalKbps),
    video_kbps: videoKbps,
    audio_kbps: safeAudio,
  };
}

export function parseSpeedSegmentsSpec(raw, totalDuration) {
  const parts = String(raw || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Empty --segments specification.');
  }
  const segments = [];
  for (const part of parts) {
    const m = part.match(/^([0-9]+(?:\.[0-9]+)?)\s*-\s*([0-9]+(?:\.[0-9]+)?)\s*:\s*([0-9]+(?:\.[0-9]+)?)$/);
    if (!m) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Invalid speed segment "${part}". Expected "start-end:rate" (e.g. "0-2:1,2-6:4,6-8:1").`,
      );
    }
    const start = Math.max(0, Math.min(totalDuration, Number.parseFloat(m[1])));
    const end = Math.max(0, Math.min(totalDuration, Number.parseFloat(m[2])));
    const rate = Number.parseFloat(m[3]);
    if (end - start < 0.05) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Speed segment "${part}" is empty or outside video duration.`);
    }
    buildAtempoChain(rate); // validates range [0.25, 4.0]
    segments.push({ start: round3(start), end: round3(end), rate: Number(rate.toFixed(3)) });
  }
  return segments;
}

async function handleFilmstrip(args, flags) {
  const input = args[0] || flags.input || flags.source;
  const out = flags.out || args[1];
  if (!input || !out) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'filmstrip requires <video> and --out <contact.jpg>.');
  }
  const absIn = assertSafeLocalFile(input, 'Input video');
  const absOut = path.resolve(String(out));
  guardNotOverwriteSource(absOut, [absIn]);

  const probe = await probeMedia(absIn);
  const totalDur = Math.max(0.1, Number(probe.duration) || 1);
  const start = Math.max(0, Math.min(totalDur - 0.05, Number(flags.start) || 0));
  const end = flags.end !== undefined ? Math.max(start + 0.05, Math.min(totalDur, Number(flags.end))) : totalDur;
  const span = Math.max(0.05, end - start);
  const frameCount = Math.max(1, Math.min(24, Number.parseInt(String(flags.frames || 12), 10) || 12));
  const cols = Math.max(1, Math.min(6, Number.parseInt(String(flags.cols || 4), 10) || 4));
  const rows = Math.ceil(frameCount / cols);
  const tileWidth = Math.max(160, Math.min(640, Number.parseInt(String(flags['tile-width'] || 320), 10) || 320));
  const dedup = Boolean(flags.dedup);

  const tiles = [];
  for (let i = 0; i < frameCount; i++) {
    const frac = frameCount === 1 ? 0.5 : i / (frameCount - 1);
    const srcSec = round3(start + frac * Math.max(0, span - 0.04));
    tiles.push({
      index: i,
      row: Math.floor(i / cols),
      col: i % cols,
      src_sec: srcSec,
      label: formatTimecode(srcSec),
    });
  }

  return withSafeTempDir('reels-filmstrip-', async (tmpDir) => {
    const tmpOut = path.join(tmpDir, 'filmstrip.jpg');
    const fpsSample = Math.max(0.05, frameCount / span);
    const vfParts = [
      `fps=${fpsSample.toFixed(4)}`,
      ...(dedup ? ['mpdecimate=hi=768:lo=320:frac=0.25'] : []),
      `scale=${tileWidth}:-2`,
      `tile=${cols}x${rows}:padding=6:margin=8:color=#0B1120`,
    ];

    const runRes = await runCmd(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-protocol_whitelist', 'file,pipe',
        '-ss', start.toFixed(3),
        '-t', span.toFixed(3),
        '-i', absIn,
        '-vf', vfParts.join(','),
        '-frames:v', '1',
        '-q:v', '3',
        tmpOut,
      ],
      { timeoutMs: 90_000, allowFail: true },
    );

    if (!runRes.ok || !fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
      // Fallback without mpdecimate if all frames were near-static
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-protocol_whitelist', 'file,pipe',
          '-ss', start.toFixed(3),
          '-t', span.toFixed(3),
          '-i', absIn,
          '-vf', `fps=${fpsSample.toFixed(4)},scale=${tileWidth}:-2,tile=${cols}x${rows}:padding=6:margin=8:color=#0B1120`,
          '-frames:v', '1',
          '-q:v', '3',
          tmpOut,
        ],
        { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
    }

    const digest = sha256File(tmpOut);
    const sizeBytes = fs.statSync(tmpOut).size;
    publishStagedFile(tmpOut, absOut, { sources: [absIn] });

    return {
      source: absIn,
      out: absOut,
      sha256: digest,
      size_bytes: sizeBytes,
      duration_sec: round3(totalDur),
      window: { start: round3(start), end: round3(end) },
      grid: { cols, rows, frames: frameCount, tile_width: tileWidth, dedup },
      tiles,
      zero_watermark: ZERO_WATERMARK,
    };
  });
}

async function handleAudioLevels(args, flags) {
  const input = args[0] || flags.input || flags.source;
  if (!input) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'audio-levels requires <media> path.');
  }
  const absIn = assertSafeLocalFile(input, 'Media file');
  const probe = await probeMedia(absIn);
  const totalDur = Math.max(0.05, Number(probe.duration) || 0.1);
  if (!probe.audioStream) {
    return {
      source: absIn,
      has_audio: false,
      duration_sec: round3(totalDur),
      bins: [],
      silent_spans: [{ start: 0, end: round3(totalDur), duration: round3(totalDur) }],
      summary: {
        peak_dbfs: -96,
        rms_dbfs: -96,
        clipping_risk: false,
        too_quiet_for_social: true,
        speech_ratio_pct: 0,
        note: 'Tệp không có luồng âm thanh (video-only).',
      },
    };
  }

  const start = Math.max(0, Math.min(totalDur - 0.02, Number(flags.start) || 0));
  const end = flags.end !== undefined ? Math.max(start + 0.02, Math.min(totalDur, Number(flags.end))) : totalDur;
  const span = Math.max(0.02, end - start);
  const binMs = Math.max(20, Math.min(1000, Number.parseInt(String(flags['bin-ms'] || 100), 10) || 100));
  const silenceDb = Number.isFinite(Number(flags['silence-db'])) ? Number(flags['silence-db']) : -35;
  const minSilenceSec = Math.max(0.1, Number(flags['min-silence']) || 0.35);
  const sampleRate = 16000;

  return withSafeTempDir('reels-audio-levels-', async (tmpDir) => {
    const pcmPath = path.join(tmpDir, 'mono.pcm');
    await runCmd(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-protocol_whitelist', 'file,pipe',
        '-ss', start.toFixed(3),
        '-t', span.toFixed(3),
        '-i', absIn,
        '-vn', '-ac', '1', '-ar', String(sampleRate),
        '-f', 's16le', pcmPath,
      ],
      { timeoutMs: 60_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );

    const buf = fs.readFileSync(pcmPath);
    const totalSamples = Math.floor(buf.length / 2);
    const samplesPerBin = Math.max(1, Math.round((sampleRate * binMs) / 1000));
    const bins = [];
    let globalSumSq = 0;
    let globalPeak = 0;

    for (let offset = 0; offset < totalSamples; offset += samplesPerBin) {
      const count = Math.min(samplesPerBin, totalSamples - offset);
      let sumSq = 0;
      let peak = 0;
      for (let i = 0; i < count; i++) {
        const val = buf.readInt16LE((offset + i) * 2) / 32768;
        const absV = Math.abs(val);
        if (absV > peak) peak = absV;
        sumSq += val * val;
      }
      globalSumSq += sumSq;
      if (peak > globalPeak) globalPeak = peak;
      const rms = Math.sqrt(sumSq / count);
      const rmsDb = rms > 1e-6 ? Number((20 * Math.log10(rms)).toFixed(2)) : -96;
      const peakDb = peak > 1e-6 ? Number((20 * Math.log10(peak)).toFixed(2)) : -96;
      const binStart = round3(start + offset / sampleRate);
      const binEnd = round3(start + (offset + count) / sampleRate);
      bins.push({
        start: binStart,
        end: binEnd,
        rms_dbfs: rmsDb,
        peak_dbfs: peakDb,
        silent: rmsDb <= silenceDb,
      });
    }

    const silentSpans = [];
    let silStart = null;
    let silDbAcc = 0;
    let silCount = 0;
    for (const b of bins) {
      if (b.silent) {
        if (silStart === null) silStart = b.start;
        silDbAcc += b.rms_dbfs;
        silCount++;
      } else if (silStart !== null) {
        const dur = round3(b.start - silStart);
        if (dur >= minSilenceSec) {
          silentSpans.push({
            start: silStart,
            end: b.start,
            duration: dur,
            avg_dbfs: Number((silDbAcc / Math.max(1, silCount)).toFixed(2)),
          });
        }
        silStart = null;
        silDbAcc = 0;
        silCount = 0;
      }
    }
    if (silStart !== null && bins.length > 0) {
      const lastEnd = bins[bins.length - 1].end;
      const dur = round3(lastEnd - silStart);
      if (dur >= minSilenceSec) {
        silentSpans.push({
          start: silStart,
          end: lastEnd,
          duration: dur,
          avg_dbfs: Number((silDbAcc / Math.max(1, silCount)).toFixed(2)),
        });
      }
    }

    const globalRms = totalSamples > 0 ? Math.sqrt(globalSumSq / totalSamples) : 0;
    const globalRmsDb = globalRms > 1e-6 ? Number((20 * Math.log10(globalRms)).toFixed(2)) : -96;
    const globalPeakDb = globalPeak > 1e-6 ? Number((20 * Math.log10(globalPeak)).toFixed(2)) : -96;
    const silentBins = bins.filter((b) => b.silent).length;
    const speechRatio = bins.length > 0 ? Number((((bins.length - silentBins) / bins.length) * 100).toFixed(1)) : 0;
    const clippingRisk = globalPeakDb >= -1.0;
    const tooQuiet = globalRmsDb < -26;
    let note = 'Âm lượng nằm trong ngưỡng nghe rõ cho mạng xã hội (chuẩn giao hàng -14 LUFS, TP <= -1.5 dBTP).';
    if (clippingRisk) note = 'Cảnh báo nguy cơ vỡ tiếng (peak >= -1.0 dBFS): hãy chạy `reels check` và chuẩn hóa -14 LUFS.';
    else if (tooQuiet) note = 'Âm lượng trung bình khá nhỏ (RMS < -26 dBFS): nên chạy `reels audio-enhance` hoặc nâng chuẩn -14 LUFS.';

    return {
      source: absIn,
      has_audio: true,
      duration_sec: round3(totalDur),
      window: { start: round3(start), end: round3(end), bin_ms: binMs, silence_threshold_db: silenceDb },
      bins_count: bins.length,
      bins,
      silent_spans: silentSpans,
      summary: {
        peak_dbfs: globalPeakDb,
        rms_dbfs: globalRmsDb,
        clipping_risk: clippingRisk,
        too_quiet_for_social: tooQuiet,
        speech_ratio_pct: speechRatio,
        note,
      },
    };
  });
}

async function handleKeepWindows(args, flags) {
  const input = args[0] || flags.input || flags.source;
  const out = flags.out || args[1];
  if (!input || !out) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'keep-windows requires <video>, --windows <spec>, and --out <mp4>.');
  }
  const absIn = assertSafeLocalFile(input, 'Input video');
  const absOut = path.resolve(String(out));
  const allSources = [absIn];
  if (typeof flags.windows === 'string') {
    const winTrim = flags.windows.trim();
    if (winTrim && !winTrim.startsWith('[') && fs.existsSync(path.resolve(winTrim))) {
      allSources.push(assertSafeLocalFile(winTrim, 'Windows JSON file'));
    }
  }
  if (flags.transcript) {
    allSources.push(assertSafeLocalFile(flags.transcript, 'Transcript file'));
  }
  const provDestPre = `${absOut}.provenance.json`;
  guardNotOverwriteSource(absOut, allSources);
  guardNotOverwriteSource(provDestPre, allSources);

  const policy = String(flags.policy || 'keep').trim().toLowerCase();
  if (!['keep', 'cut'].includes(policy)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --policy "${policy}". Use "keep" or "cut".`, {
      detail: { spec_error_code: 'E-reels-studio-v42-003' },
    });
  }

  const probe = await probeMedia(absIn);
  const totalDur = Math.max(0.1, Number(probe.duration) || 1);
  const rawWindows = parseTimeWindowsSpec(flags.windows, totalDur);
  let keepWindows = policy === 'cut' ? invertCutWindows(rawWindows, totalDur) : rawWindows;
  if (keepWindows.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Cutting those windows would leave 0 seconds of video.');
  }

  let remainingLines = [];
  if (flags.transcript) {
    const units = loadTranscriptUnits(flags.transcript);
    const snapped = snapWindowsToTranscript(keepWindows, units, totalDur);
    keepWindows = snapped.windows;
    remainingLines = snapped.remaining_lines;
  }

  const hasAudio = Boolean(probe.audioStream);
  return withSafeTempDir('reels-keep-windows-', async (tmpDir) => {
    const tmpOut = path.join(tmpDir, 'kept.mp4');
    const filterParts = [];
    const concatParts = [];
    const joinPoints = [];
    let cursor = 0;

    for (let i = 0; i < keepWindows.length; i++) {
      const w = keepWindows[i];
      if (i > 0) joinPoints.push(round3(cursor));
      cursor += w.end - w.start;
      filterParts.push(`[0:v]trim=start=${w.start.toFixed(3)}:end=${w.end.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
      if (hasAudio) {
        filterParts.push(`[0:a]atrim=start=${w.start.toFixed(3)}:end=${w.end.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
        concatParts.push(`[v${i}][a${i}]`);
      } else {
        concatParts.push(`[v${i}]`);
      }
    }

    if (hasAudio) {
      filterParts.push(`${concatParts.join('')}concat=n=${keepWindows.length}:v=1:a=1[vout][aout]`);
    } else {
      filterParts.push(`${concatParts.join('')}concat=n=${keepWindows.length}:v=1:a=0[vout]`);
    }

    const ffArgs = [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-protocol_whitelist', 'file,pipe',
      '-i', absIn,
      '-filter_complex', filterParts.join(';'),
      '-map', '[vout]',
      ...(hasAudio ? ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : ['-an']),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart',
      tmpOut,
    ];
    await runCmd('ffmpeg', ffArgs, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });

    const outProbe = await probeMedia(tmpOut);
    const durAfter = round3(outProbe.duration || cursor);
    const removedSec = round3(Math.max(0, totalDur - durAfter));
    const digest = sha256File(tmpOut);
    const provTmp = path.join(tmpDir, 'provenance.json');
    const provDest = `${absOut}.provenance.json`;
    guardNotOverwriteSource(absOut, allSources);
    guardNotOverwriteSource(provDest, allSources);
    fs.writeFileSync(
      provTmp,
      `${JSON.stringify({
        reels_studio_version: VERSION,
        license: 'MIT',
        zero_watermark: ZERO_WATERMARK,
        command: 'keep-windows',
        policy,
        source: absIn,
        source_sha256: sha256File(absIn),
        auxiliary_sources: allSources.slice(1),
        output: absOut,
        output_sha256: digest,
        windows_applied: keepWindows,
        join_points_sec: joinPoints,
      }, null, 2)}\n`,
      'utf8',
    );
    publishTransaction([
      { stagedPath: tmpOut, destPath: absOut, sources: allSources },
      { stagedPath: provTmp, destPath: provDest, sources: allSources },
    ], { sources: allSources });

    return {
      source: absIn,
      out: absOut,
      provenance: provDest,
      sha256: digest,
      policy,
      duration_before: round3(totalDur),
      duration_after: durAfter,
      removed_sec: removedSec,
      windows_applied: keepWindows,
      join_points_sec: joinPoints,
      remaining_lines: remainingLines,
      zero_watermark: ZERO_WATERMARK,
    };
  });
}

async function handleReviewJoin(args, flags) {
  const input = args[0] || flags.input || flags.source;
  const atRaw = flags.at ?? args[1];
  const outDir = flags['out-dir'] || flags.out;
  if (!input || atRaw === undefined || !outDir) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'review-join requires <video>, --at <sec>, and --out-dir <dir>.');
  }
  const absIn = assertSafeLocalFile(input, 'Input video');
  const probe = await probeMedia(absIn);
  const totalDur = Math.max(0.1, Number(probe.duration) || 1);
  const atSec = Number(atRaw);
  if (!Number.isFinite(atSec) || atSec < 0 || atSec > totalDur) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Join time --at ${atRaw} is outside [0, ${totalDur.toFixed(3)}].`);
  }
  const win = Math.max(0.3, Math.min(4.0, Number(flags.window) || 1.2));
  const absOutDir = path.resolve(String(outDir));
  ensureDirSafe(absOutDir, absOutDir);

  const beforeSec = Math.max(0, round3(atSec - 0.12));
  const afterSec = Math.min(round3(totalDur - 0.04), round3(atSec + 0.12));
  const audioStart = Math.max(0, round3(atSec - win));
  const audioDur = round3(Math.min(totalDur, atSec + win) - audioStart);

  const beforeImg = ensureContainedNonSymlink('before.jpg', absOutDir);
  const afterImg = ensureContainedNonSymlink('after.jpg', absOutDir);
  const pairImg = ensureContainedNonSymlink('join-pair.jpg', absOutDir);
  const joinWav = ensureContainedNonSymlink('join-audio.wav', absOutDir);
  guardNotOverwriteSource(beforeImg, [absIn]);
  guardNotOverwriteSource(afterImg, [absIn]);
  guardNotOverwriteSource(pairImg, [absIn]);
  guardNotOverwriteSource(joinWav, [absIn]);

  return withSafeTempDir('reels-review-join-', async (tmpDir) => {
    const tmpBefore = path.join(tmpDir, 'before.jpg');
    const tmpAfter = path.join(tmpDir, 'after.jpg');
    const tmpPair = path.join(tmpDir, 'join-pair.jpg');
    const tmpWav = path.join(tmpDir, 'join-audio.wav');

    await runCmd('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe', '-ss', beforeSec.toFixed(3), '-i', absIn, '-frames:v', '1', '-q:v', '3', tmpBefore], { timeoutMs: 30_000, errorCode: ERROR_CODES.RENDER_FAILED });
    await runCmd('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe', '-ss', afterSec.toFixed(3), '-i', absIn, '-frames:v', '1', '-q:v', '3', tmpAfter], { timeoutMs: 30_000, errorCode: ERROR_CODES.RENDER_FAILED });
    await runCmd(
      'ffmpeg',
      ['-y', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe', '-i', tmpBefore, '-protocol_whitelist', 'file,pipe', '-i', tmpAfter, '-filter_complex', '[0:v]scale=480:-2[a];[1:v]scale=480:-2[b];[a][b]hstack=inputs=2[out]', '-map', '[out]', '-frames:v', '1', '-q:v', '3', tmpPair],
      { timeoutMs: 30_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );

    const tx = [
      { stagedPath: tmpBefore, destPath: beforeImg, rootDir: absOutDir, sources: [absIn] },
      { stagedPath: tmpAfter, destPath: afterImg, rootDir: absOutDir, sources: [absIn] },
      { stagedPath: tmpPair, destPath: pairImg, rootDir: absOutDir, sources: [absIn] },
    ];
    let audioClip = null;
    if (probe.audioStream && audioDur > 0.05) {
      await runCmd(
        'ffmpeg',
        ['-y', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe', '-ss', audioStart.toFixed(3), '-t', audioDur.toFixed(3), '-i', absIn, '-vn', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', tmpWav],
        { timeoutMs: 30_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
      tx.push({ stagedPath: tmpWav, destPath: joinWav, rootDir: absOutDir, sources: [absIn] });
      audioClip = joinWav;
    }

    publishTransaction(tx, { sources: [absIn] });
    return {
      source: absIn,
      at_sec: round3(atSec),
      before_sec: beforeSec,
      after_sec: afterSec,
      before_image: beforeImg,
      after_image: afterImg,
      pair_image: pairImg,
      audio_clip: audioClip,
      audio_window: audioClip ? { start: audioStart, duration: audioDur } : null,
    };
  });
}

async function handleSpeedRamp(args, flags) {
  const input = args[0] || flags.input || flags.source;
  const out = flags.out || args[1];
  if (!input || !out) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'speed-ramp requires <video>, --out <mp4>, and either --rate <0.25..4> or --segments "0-2:1,2-6:4".');
  }
  const absIn = assertSafeLocalFile(input, 'Input video');
  const absOut = path.resolve(String(out));
  guardNotOverwriteSource(absOut, [absIn]);

  const probe = await probeMedia(absIn);
  const totalDur = Math.max(0.1, Number(probe.duration) || 1);
  const hasAudio = Boolean(probe.audioStream);
  const keepPitch = flags['keep-pitch'] === false || flags['keep-pitch'] === 'false' ? false : true;

  let segments;
  if (flags.segments) {
    segments = parseSpeedSegmentsSpec(flags.segments, totalDur);
  } else if (flags.rate !== undefined) {
    const rate = Number(flags.rate);
    buildAtempoChain(rate);
    segments = [{ start: 0, end: round3(totalDur), rate: Number(rate.toFixed(3)) }];
  } else {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Provide --rate <0.25..4.0> or --segments "0-2:1,2-6:4,6-8:1".');
  }

  return withSafeTempDir('reels-speed-ramp-', async (tmpDir) => {
    const tmpOut = path.join(tmpDir, 'ramped.mp4');
    const filterParts = [];
    const concatParts = [];

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const ptsMul = Number((1 / seg.rate).toFixed(6));
      filterParts.push(
        `[0:v]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=(PTS-STARTPTS)*${ptsMul}[v${i}]`,
      );
      if (hasAudio) {
        const audioFilter = keepPitch
          ? buildAtempoChain(seg.rate)
          : `asetrate=${Math.round(48000 * seg.rate)},aresample=48000`;
        filterParts.push(
          `[0:a]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS,${audioFilter},aresample=48000,aformat=channel_layouts=stereo[a${i}]`,
        );
        concatParts.push(`[v${i}][a${i}]`);
      } else {
        concatParts.push(`[v${i}]`);
      }
    }

    if (hasAudio) {
      filterParts.push(`${concatParts.join('')}concat=n=${segments.length}:v=1:a=1[vout][aout]`);
    } else {
      filterParts.push(`${concatParts.join('')}concat=n=${segments.length}:v=1:a=0[vout]`);
    }

    await runCmd(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-protocol_whitelist', 'file,pipe',
        '-i', absIn,
        '-filter_complex', filterParts.join(';'),
        '-map', '[vout]',
        ...(hasAudio ? ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : ['-an']),
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart',
        tmpOut,
      ],
      { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );

    const outProbe = await probeMedia(tmpOut);
    const digest = sha256File(tmpOut);
    publishStagedFile(tmpOut, absOut, { sources: [absIn] });

    return {
      source: absIn,
      out: absOut,
      sha256: digest,
      keep_pitch: keepPitch,
      segments,
      duration_before: round3(totalDur),
      duration_after: round3(outProbe.duration || 0),
      zero_watermark: ZERO_WATERMARK,
    };
  });
}

function handlePlatformLimits(args, flags) {
  const target = String(args[0] || flags.platform || '').trim().toLowerCase();
  if (target) {
    const item = PLATFORM_UPLOAD_LIMITS[target];
    if (!item) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Unknown platform "${target}". Available: ${Object.keys(PLATFORM_UPLOAD_LIMITS).join(', ')}.`,
      );
    }
    return { platform: item, total: 1 };
  }
  const cat = String(flags.category || '').trim().toLowerCase();
  const list = Object.values(PLATFORM_UPLOAD_LIMITS).filter((p) => !cat || p.category === cat);
  return {
    total: list.length,
    categories: ['code', 'messaging', 'email', 'social', 'appstore'],
    platforms: list,
  };
}

async function handleCompressTarget(args, flags) {
  const input = args[0] || flags.input || flags.source;
  const out = flags.out || args[1];
  if (!input || !out) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'compress-target requires <video>, --out <file>, and --platform <id> or --target-mb <N>.');
  }
  const absIn = assertSafeLocalFile(input, 'Input video');
  const absOut = path.resolve(String(out));
  guardNotOverwriteSource(absOut, [absIn]);

  const platformId = flags.platform ? String(flags.platform).trim().toLowerCase() : null;
  const preset = platformId ? PLATFORM_UPLOAD_LIMITS[platformId] : null;
  if (platformId && !preset) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown --platform "${platformId}". Valid: ${Object.keys(PLATFORM_UPLOAD_LIMITS).join(', ')}.`,
    );
  }

  const targetMb = flags['target-mb'] !== undefined ? Number(flags['target-mb']) : preset?.max_mb;
  if (!Number.isFinite(targetMb) || targetMb <= 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Specify --target-mb <MB> or a valid --platform preset.');
  }
  if (preset && preset.max_mb && targetMb > preset.max_mb) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Explicit --target-mb (${targetMb} MB) exceeds platform "${platformId}" maximum (${preset.max_mb} MB).`,
      { hint: `Use --target-mb <= ${preset.max_mb} or omit --target-mb to use the platform limit.` },
    );
  }

  const extContainer = path.extname(absOut).slice(1).toLowerCase();
  const container = String(flags.container || (['mp4', 'webm', 'mov'].includes(extContainer) ? extContainer : preset?.recommended_container || 'mp4')).toLowerCase();
  if (!['mp4', 'webm', 'mov'].includes(container)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported container "${container}". Use mp4, webm, or mov.`);
  }

  const probe = await probeMedia(absIn);
  const sizeBefore = fs.statSync(absIn).size;
  const dur = Math.max(0.5, Number(probe.duration) || 1);
  const hasAudio = Boolean(probe.audioStream);
  const maxHeight = Number.parseInt(String(flags['max-height'] || preset?.recommended_max_height || 1080), 10) || 1080;
  const targetFps = flags.fps ? Math.max(15, Math.min(60, Number(flags.fps))) : (preset?.recommended_fps || null);
  const forceExactDims = Boolean(preset?.category === 'appstore' && preset.recommended_width && preset.recommended_height);

  const calc = computeTargetBitrateKbps({ durationSec: dur, targetMb, audioKbps: hasAudio ? (Number(flags['audio-kbps']) || 96) : 0 });

  return withSafeTempDir('reels-compress-', async (tmpDir) => {
    const tmpOut = path.join(tmpDir, `compressed.${container}`);

    const buildVf = (capH) => {
      const filters = [];
      if (forceExactDims) {
        filters.push(
          `scale=${preset.recommended_width}:${preset.recommended_height}:force_original_aspect_ratio=decrease`,
          `pad=${preset.recommended_width}:${preset.recommended_height}:(ow-iw)/2:(oh-ih)/2:color=#0B1120`,
          'setsar=1',
        );
      } else {
        filters.push(`scale=-2:'min(${capH},ih)'`);
      }
      if (targetFps) filters.push(`fps=${targetFps}`);
      return filters.join(',');
    };

    const nullSink = process.platform === 'win32' ? 'NUL' : '/dev/null';
    const encodeTwoPassAttempt = async (videoKbps, audioKbps, capH, attemptIdx) => {
      const passLog = path.join(tmpDir, `ffmpeg2pass-${attemptIdx}`);
      const vfStr = buildVf(capH);
      const videoArgs = container === 'webm'
        ? [
            '-c:v', 'libvpx', '-b:v', `${videoKbps}k`, '-maxrate', `${videoKbps}k`, '-bufsize', `${videoKbps * 2}k`,
            '-deadline', 'good', '-cpu-used', '4',
          ]
        : [
            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast',
            '-b:v', `${videoKbps}k`, '-maxrate', `${videoKbps}k`, '-bufsize', `${Math.max(240, videoKbps * 2)}k`,
          ];

      // Pass 1: collect true first-pass rate-control statistics (written to passLog in tmpDir)
      const pass1Args = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-protocol_whitelist', 'file,pipe',
        '-i', absIn,
        '-vf', vfStr,
        ...videoArgs,
        '-pass', '1',
        '-passlogfile', passLog,
        '-an',
        '-f', 'null',
        nullSink,
      ];
      await runCmd('ffmpeg', pass1Args, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });

      // Pass 2: encode using first-pass statistics
      const pass2Args = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-protocol_whitelist', 'file,pipe',
        '-i', absIn,
        '-vf', vfStr,
        ...videoArgs,
        '-pass', '2',
        '-passlogfile', passLog,
      ];
      if (container !== 'webm') {
        pass2Args.push('-movflags', '+faststart');
      }
      if (hasAudio) {
        if (container === 'webm') {
          pass2Args.push('-c:a', 'libopus', '-b:a', `${Math.max(48, audioKbps)}k`);
        } else {
          pass2Args.push('-c:a', 'aac', '-b:a', `${Math.max(48, audioKbps)}k`, '-ar', '48000', '-ac', '2');
        }
      } else {
        pass2Args.push('-an');
      }
      pass2Args.push(tmpOut);
      await runCmd('ffmpeg', pass2Args, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });
      return fs.statSync(tmpOut).size;
    };

    let usedVideoKbps = calc.video_kbps;
    let usedAudioKbps = calc.audio_kbps;
    let usedHeight = maxHeight;
    let attempts = 1;
    let passes = 2;
    let sizeAfter = await encodeTwoPassAttempt(usedVideoKbps, usedAudioKbps, usedHeight, attempts);

    if (sizeAfter > calc.target_bytes) {
      // Tighten bitrate proportionally and drop height cap if needed for a second 2-pass cycle
      attempts = 2;
      passes = 4;
      const ratio = Math.max(0.25, (calc.target_bytes / sizeAfter) * 0.85);
      usedVideoKbps = Math.max(80, Math.floor(usedVideoKbps * ratio));
      usedAudioKbps = Math.max(48, Math.floor(usedAudioKbps * 0.75));
      if (!forceExactDims && usedHeight > 480) usedHeight = Math.min(usedHeight, 720);
      sizeAfter = await encodeTwoPassAttempt(usedVideoKbps, usedAudioKbps, usedHeight, attempts);
    }

    if (sizeAfter > calc.target_bytes) {
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        `Compressed output (${(sizeAfter / (1024 * 1024)).toFixed(3)} MB) still exceeds target cap (${targetMb} MB / ${calc.target_bytes} bytes) after ${attempts} two-pass cycle(s) (${passes} passes); refusing to publish oversized file.`,
        { detail: { spec_error_code: 'E-reels-studio-v42-004', size_after_bytes: sizeAfter, target_bytes: calc.target_bytes, target_mb: targetMb, passes, attempts, two_pass: true } },
      );
    }

    const outProbe = await probeMedia(tmpOut);
    const digest = sha256File(tmpOut);
    publishStagedFile(tmpOut, absOut, { sources: [absIn] });

    const savedPct = sizeBefore > 0 ? Number((((sizeBefore - sizeAfter) / sizeBefore) * 100).toFixed(2)) : 0;
    return {
      source: absIn,
      out: absOut,
      sha256: digest,
      platform: platformId,
      container,
      target_mb: targetMb,
      target_bytes: calc.target_bytes,
      size_before_bytes: sizeBefore,
      size_after_bytes: sizeAfter,
      saved_pct: savedPct,
      fits_limit: sizeAfter <= calc.target_bytes,
      two_pass: true,
      attempts,
      passes,
      video_kbps: usedVideoKbps,
      audio_kbps: hasAudio ? usedAudioKbps : 0,
      width: outProbe.width,
      height: outProbe.height,
      duration_sec: round3(outProbe.duration || dur),
      zero_watermark: ZERO_WATERMARK,
    };
  });
}

const AD_STRUCTURES = Object.freeze([
  {
    id: 'brand-collage-card',
    label: 'Brand Collage Card + Starburst Badge',
    hookPrefix: 'NỔI BẬT',
    kicker: 'ƯU ĐÃI ĐỘC QUYỀN · KHÔNG QUA TRUNG GIAN',
  },
  {
    id: 'split-before-after',
    label: 'Split Contrast — Trước vs Sau',
    hookPrefix: 'SO SÁNH THẬT',
    kicker: 'CÙNG MỘT ĐẦU VÀO · KHÁC BIỆT HIỆU SUẤT',
  },
  {
    id: 'stat-hero-proof',
    label: 'Oversized Metric Hero + Rating Pill',
    hookPrefix: 'SỐ LIỆU ĐO THẬT',
    kicker: 'KIỂM CHỨNG HIỆU QUẢ · MINH BẠCH 100%',
  },
  {
    id: 'ugc-framed-plate',
    label: 'Framed Visual Stage + Lower Brand Plate (Zero-Face-Overlap)',
    hookPrefix: 'TRẢI NGHIỆM THỰC TẾ',
    kicker: 'KHUNG HÌNH TRÊN SẠCH · TẤM CHỮ DƯỚI TƯƠNG PHẢN CAO',
  },
  {
    id: 'checklist-ticket',
    label: '3-Point Value Stack + Notched Offer Ticket',
    hookPrefix: 'TRỌN BỘ GIÁ TRỊ',
    kicker: '3 LÝ DO CHỌN NGAY HÔM NAY',
  },
]);

function renderAdVariantHtml({ structure, index, brand, offer, audience, cta, proof, metric, palette, width, height, duration }) {
  const safeTopPx = Math.round(height * 0.145); // >= 14% top safe zone
  const safeBottomPx = Math.round(height * 0.255); // >= 25% bottom safe zone
  const safeHeight = height - safeTopPx - safeBottomPx;
  const proofBadge = String(proof || '').trim() || 'KIỂM CHỨNG THỰC TẾ';
  const metricText = String(metric || '').trim();

  let bodyInner = '';
  if (structure.id === 'brand-collage-card') {
    bodyInner = `
      <div class="collage-card" id="hero">
        <div class="pill-brand">${escHtml(brand)}</div>
        <div class="burst-badge">MỚI</div>
        <h1>${escHtml(offer)}</h1>
        <p class="sub">${escHtml(audience)}</p>
        <div class="cta-pill">${escHtml(cta)} →</div>
      </div>`;
  } else if (structure.id === 'split-before-after') {
    bodyInner = `
      <div class="split-wrap" id="hero">
        <div class="split-box before">
          <span class="tag">TRƯỚC ĐÂY</span>
          <p>Tốn nhiều giờ thao tác thủ công, thiếu đồng bộ giữa các kênh.</p>
        </div>
        <div class="split-divider">CHUYỂN ĐỔI CÙNG ${escHtml(brand.toUpperCase())}</div>
        <div class="split-box after">
          <span class="tag accent">SAU KHI ÁP DỤNG</span>
          <h2>${escHtml(offer)}</h2>
          <div class="cta-pill">${escHtml(cta)} →</div>
        </div>
      </div>`;
  } else if (structure.id === 'stat-hero-proof') {
    bodyInner = `
      <div class="stat-wrap" id="hero">
        <div class="rating-pill">${escHtml(proofBadge)} · ${escHtml(brand)}</div>
        ${metricText ? `<div class="big-stat">${escHtml(metricText)}</div>` : `<div class="kicker">${escHtml(structure.hookPrefix)}</div>`}
        <h2>${escHtml(offer)}</h2>
        <div class="glass-plate">
          <span>Dành riêng cho: ${escHtml(audience)}</span>
          <div class="cta-pill">${escHtml(cta)} →</div>
        </div>
      </div>`;
  } else if (structure.id === 'ugc-framed-plate') {
    bodyInner = `
      <div class="ugc-wrap" id="hero">
        <div class="visual-stage" data-face-clear="true">
          <span class="stage-label">KHUNG HÌNH SẢN PHẨM / NGƯỜI NÓI (KHÔNG ĐÈ CHỮ)</span>
        </div>
        <div class="brand-plate">
          <div class="kicker">${escHtml(brand)} · ${escHtml(structure.hookPrefix)}</div>
          <h2>${escHtml(offer)}</h2>
          <div class="cta-pill">${escHtml(cta)} →</div>
        </div>
      </div>`;
  } else {
    bodyInner = `
      <div class="ticket-wrap" id="hero">
        <div class="kicker">${escHtml(brand)} · ${escHtml(structure.kicker)}</div>
        <ul class="check-list">
          <li>✓ Triển khai nhanh gọn cho ${escHtml(audience)}</li>
          <li>✓ Thiết kế tối ưu đọc rõ ngay cả khi tắt tiếng</li>
          <li>✓ Không giới hạn phiên bản thử nghiệm, 0 watermark</li>
        </ul>
        <div class="notched-ticket">
          <div class="ticket-offer">${escHtml(offer)}</div>
          <div class="cta-pill">${escHtml(cta)} →</div>
        </div>
      </div>`;
  }

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${width},height=${height}" />
  <title>${escHtml(brand)} — Variant #${index + 1} (${escHtml(structure.id)})</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${width}px; height: ${height}px; overflow: hidden;
      background: linear-gradient(155deg, ${palette.bg} 0%, ${palette.surface} 100%);
      color: ${palette.text};
      font-family: "Be Vietnam Pro", "Inter", system-ui, -apple-system, sans-serif;
    }
    .safe-stage {
      position: absolute;
      top: ${safeTopPx}px;
      bottom: ${safeBottomPx}px;
      left: 56px;
      right: 56px;
      height: ${safeHeight}px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 24px;
    }
    .progress-bar {
      position: absolute; top: ${Math.max(12, safeTopPx - 18)}px; left: 56px; right: 56px; height: 8px;
      background: rgba(255,255,255,0.16); border-radius: 99px; overflow: hidden;
    }
    .progress-fill { height: 100%; width: 0%; background: ${palette.accent}; }
    .pill-brand, .rating-pill {
      display: inline-block; align-self: flex-start; padding: 12px 24px; border-radius: 999px;
      background: ${palette.accent}; color: #0B1120; font-weight: 800; font-size: 28px; letter-spacing: 0.06em;
    }
    .collage-card {
      position: relative; background: ${palette.plate}; border: 3px solid ${palette.accent};
      border-radius: 36px; padding: 56px; display: flex; flex-direction: column; gap: 28px;
      box-shadow: 0 28px 64px rgba(0,0,0,0.45);
    }
    .burst-badge {
      position: absolute; top: -24px; right: 32px; width: 128px; height: 128px; border-radius: 50%;
      background: ${palette.accent}; color: #0B1120; font-weight: 900; font-size: 36px;
      display: flex; align-items: center; justify-content: center; transform: rotate(-10deg);
    }
    h1 { font-size: 66px; line-height: 1.12; font-weight: 900; }
    h2 { font-size: 52px; line-height: 1.16; font-weight: 800; }
    .sub, .kicker { font-size: 30px; opacity: 0.9; line-height: 1.35; font-weight: 600; }
    .cta-pill {
      display: inline-block; align-self: flex-start; padding: 20px 38px; border-radius: 999px;
      background: ${palette.accent}; color: #0B1120; font-size: 34px; font-weight: 900;
    }
    .split-wrap { display: flex; flex-direction: column; gap: 20px; }
    .split-box { padding: 40px; border-radius: 28px; background: rgba(255,255,255,0.06); border: 2px solid rgba(255,255,255,0.14); display: flex; flex-direction: column; gap: 18px; font-size: 34px; }
    .split-box.after { background: ${palette.plate}; border-color: ${palette.accent}; }
    .split-divider { text-align: center; font-weight: 800; font-size: 26px; letter-spacing: 0.12em; color: ${palette.accent}; }
    .tag { font-size: 24px; font-weight: 800; letter-spacing: 0.1em; opacity: 0.78; }
    .tag.accent { color: ${palette.accent}; opacity: 1; }
    .stat-wrap { display: flex; flex-direction: column; gap: 24px; align-items: flex-start; }
    .big-stat { font-size: 132px; font-weight: 900; line-height: 1.0; color: ${palette.accent}; }
    .glass-plate { width: 100%; padding: 36px; border-radius: 28px; background: rgba(255,255,255,0.1); border: 2px solid rgba(255,255,255,0.25); display: flex; flex-direction: column; gap: 20px; font-size: 32px; }
    .ugc-wrap { display: flex; flex-direction: column; gap: 24px; height: 100%; }
    .visual-stage { flex: 1; min-height: 220px; border-radius: 32px; border: 3px dashed rgba(255,255,255,0.35); background: rgba(0,0,0,0.22); display: flex; align-items: center; justify-content: center; padding: 32px; text-align: center; }
    .stage-label { font-size: 28px; font-weight: 700; opacity: 0.85; }
    .brand-plate { background: ${palette.plate}; border-radius: 32px; padding: 40px; border: 3px solid ${palette.accent}; display: flex; flex-direction: column; gap: 20px; }
    .ticket-wrap { display: flex; flex-direction: column; gap: 28px; }
    .check-list { list-style: none; display: flex; flex-direction: column; gap: 18px; font-size: 34px; font-weight: 700; }
    .notched-ticket { background: ${palette.plate}; border: 3px dashed ${palette.accent}; border-radius: 28px; padding: 40px; display: flex; flex-direction: column; gap: 24px; }
    .ticket-offer { font-size: 48px; font-weight: 900; line-height: 1.15; }
  </style>
</head>
<body>
  <div class="progress-bar"><div class="progress-fill" id="pfill"></div></div>
  <div class="safe-stage" data-safe-top-pct="14.5" data-safe-bottom-pct="25.5">
    ${bodyInner}
  </div>
  <script>
    window.__duration = ${Number(duration)};
    window.DURATION = ${Number(duration)};
    window.seek = function(t) {
      const clamped = Math.max(0, Math.min(window.__duration, Number(t) || 0));
      const p = clamped / Math.max(0.1, window.__duration);
      const fill = document.getElementById('pfill');
      if (fill) fill.style.width = (p * 100).toFixed(2) + '%';
      const hero = document.getElementById('hero');
      if (hero) {
        const enter = Math.min(1, clamped / 0.45);
        const ease = 1 - Math.pow(1 - enter, 3);
        hero.style.opacity = ease.toFixed(3);
        hero.style.transform = 'translateY(' + ((1 - ease) * 32).toFixed(1) + 'px)';
      }
    };
    const qsT = new URLSearchParams(window.location.search).get('t');
    const initT = qsT !== null && Number.isFinite(Number(qsT))
      ? Number(qsT)
      : Math.min(1.2, window.__duration * 0.25);
    window.seek(initT);
    window.ready = true;
  </script>
</body>
</html>
`;
}

function measureStructureSafeZone({ structureId, brand, offer, audience, cta, proof, metric, width, height }) {
  const topClearPct = 14.5;
  const bottomClearPct = 25.5;
  const safeTopPx = Math.round((height * topClearPct) / 100);
  const safeBottomPx = Math.round((height * bottomClearPct) / 100);
  const availableSafeHeightPx = Math.max(100, height - safeTopPx - safeBottomPx);
  const stageWidthPx = Math.max(200, width - 112);

  const linesFor = (text, fontPx, innerWidthPx, glyphFactor = 0.60) => {
    const clean = String(text || '').trim();
    if (!clean) return 1;
    const charsPerLine = Math.max(4, Math.floor(innerWidthPx / (fontPx * glyphFactor)));
    return Math.max(1, Math.ceil(clean.length / charsPerLine));
  };

  let estimatedContentHeightPx = 0;
  if (structureId === 'brand-collage-card') {
    const innerW = Math.max(160, stageWidthPx - 118); // padding 56*2 + border 3*2
    const pillH = linesFor(brand, 28, innerW - 48, 0.64) * 34 + 24;
    const h1H = linesFor(offer, 66, innerW, 0.60) * Math.ceil(66 * 1.12);
    const subH = linesFor(audience, 30, innerW, 0.58) * Math.ceil(30 * 1.35);
    const ctaH = linesFor(`${cta} →`, 34, innerW - 76, 0.62) * 40 + 40;
    estimatedContentHeightPx = 118 + pillH + h1H + subH + ctaH + 28 * 3;
  } else if (structureId === 'split-before-after') {
    const boxInnerW = Math.max(160, stageWidthPx - 84); // padding 40*2 + border 2*2
    const beforeFixedText = 'Tốn nhiều giờ thao tác thủ công, thiếu đồng bộ giữa các kênh.';
    const beforeBoxH = 84 + 30 + linesFor(beforeFixedText, 34, boxInnerW, 0.58) * 44 + 18;
    const dividerH = linesFor(`CHUYỂN ĐỔI CÙNG ${brand}`, 26, stageWidthPx, 0.66) * 34;
    const afterH2 = linesFor(offer, 52, boxInnerW, 0.60) * Math.ceil(52 * 1.16);
    const ctaH = linesFor(`${cta} →`, 34, boxInnerW - 76, 0.62) * 40 + 40;
    const afterBoxH = 84 + 30 + afterH2 + ctaH + 18 * 2;
    estimatedContentHeightPx = beforeBoxH + dividerH + afterBoxH + 20 * 2;
  } else if (structureId === 'stat-hero-proof') {
    const plateInnerW = Math.max(160, stageWidthPx - 76); // padding 36*2 + border 2*2
    const proofText = `${String(proof || '').trim() || 'KIỂM CHỨNG THỰC TẾ'} · ${brand}`;
    const pillH = linesFor(proofText, 28, stageWidthPx - 48, 0.64) * 34 + 24;
    const metricH = String(metric || '').trim()
      ? linesFor(metric, 132, stageWidthPx, 0.65) * 132
      : 42;
    const h2H = linesFor(offer, 52, stageWidthPx, 0.60) * Math.ceil(52 * 1.16);
    const audH = linesFor(`Dành riêng cho: ${audience}`, 32, plateInnerW, 0.58) * 42;
    const ctaH = linesFor(`${cta} →`, 34, plateInnerW - 76, 0.62) * 40 + 40;
    const plateH = 76 + audH + ctaH + 20;
    estimatedContentHeightPx = pillH + metricH + h2H + plateH + 24 * 3;
  } else if (structureId === 'ugc-framed-plate') {
    const plateInnerW = Math.max(160, stageWidthPx - 86); // padding 40*2 + border 3*2
    const minStageH = 220; // visual-stage min-height keeps face/product clear
    const kickerH = linesFor(`${brand} · CÂU CHUYỆN NGƯỜI DÙNG`, 30, plateInnerW, 0.60) * Math.ceil(30 * 1.35);
    const h2H = linesFor(offer, 52, plateInnerW, 0.60) * Math.ceil(52 * 1.16);
    const ctaH = linesFor(`${cta} →`, 34, plateInnerW - 76, 0.62) * 40 + 40;
    const plateH = 86 + kickerH + h2H + ctaH + 20 * 2;
    estimatedContentHeightPx = minStageH + 24 + plateH;
  } else {
    // benefit-list-ticket
    const ticketInnerW = Math.max(160, stageWidthPx - 86);
    const kickerH = linesFor(`${brand} · 3 LÝ DO CHỌN NGAY HÔM NAY`, 30, stageWidthPx, 0.60) * Math.ceil(30 * 1.35);
    const li1H = linesFor(`✓ Triển khai nhanh gọn cho ${audience}`, 34, stageWidthPx, 0.58) * 44;
    const li2H = linesFor('✓ Thiết kế tối ưu đọc rõ ngay cả khi tắt tiếng', 34, stageWidthPx, 0.58) * 44;
    const li3H = linesFor('✓ Không giới hạn phiên bản thử nghiệm, 0 watermark', 34, stageWidthPx, 0.58) * 44;
    const listH = li1H + li2H + li3H + 18 * 2;
    const offerH = linesFor(offer, 48, ticketInnerW, 0.60) * Math.ceil(48 * 1.15);
    const ctaH = linesFor(`${cta} →`, 34, ticketInnerW - 76, 0.62) * 40 + 40;
    const ticketH = 86 + offerH + ctaH + 24;
    estimatedContentHeightPx = kickerH + listH + ticketH + 28 * 2;
  }

  const overflowPx = Math.max(0, Math.ceil(estimatedContentHeightPx - availableSafeHeightPx));
  return {
    structure: structureId,
    top_clear_pct: topClearPct,
    bottom_clear_pct: bottomClearPct,
    available_safe_height_px: availableSafeHeightPx,
    estimated_content_height_px: Math.ceil(estimatedContentHeightPx),
    overflow_px: overflowPx,
    text_over_face: false,
    passed: overflowPx === 0,
  };
}

export function auditAdVariantSafeZone({ brand, offer, audience, cta, proof, metric, width, height, structure }) {
  if (structure) {
    return measureStructureSafeZone({ structureId: structure, brand, offer, audience, cta, proof, metric, width, height });
  }
  const perStructure = AD_STRUCTURES.map((s) =>
    measureStructureSafeZone({ structureId: s.id, brand, offer, audience, cta, proof, metric, width, height }),
  );
  const worst = perStructure.reduce((acc, cur) =>
    cur.estimated_content_height_px > acc.estimated_content_height_px ? cur : acc,
  );
  return {
    ...worst,
    passed: perStructure.every((r) => r.passed),
    per_structure: perStructure,
  };
}

function handleAdVariants(args, flags) {
  const brand = String(flags.brand || args[0] || '').trim();
  const offer = String(flags.offer || args[1] || '').trim();
  const outDirRaw = flags['out-dir'] || flags.out;
  if (!brand || !offer || !outDirRaw) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'ad-variants requires --brand <name>, --offer <text>, and --out-dir <dir>. Never invent a brand or offer.',
      { detail: { spec_error_code: 'E-reels-studio-v42-004' } },
    );
  }
  const audience = String(flags.audience || 'Khách hàng mục tiêu cần kết quả nhanh').trim();
  const cta = String(flags.cta || 'Trải nghiệm ngay').trim();
  const proof = flags.proof ? String(flags.proof).trim() : '';
  const metric = flags.metric ? String(flags.metric).trim() : '';
  const platform = String(flags.platform || 'reels').trim().toLowerCase();
  const requestedCount = flags.count !== undefined ? Number.parseInt(String(flags.count), 10) : 5;
  if (!Number.isFinite(requestedCount) || requestedCount !== 5) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `ad-variants requires exactly 5 distinct structural variants (got ${flags.count}).`,
      { detail: { spec_error_code: 'E-reels-studio-v42-004' } },
    );
  }
  const count = 5;
  const duration = Math.max(5, Math.min(60, Number(flags.duration) || 12));

  const dims = platform === 'feed-1x1'
    ? { width: 1080, height: 1080 }
    : platform === 'feed-4x5'
      ? { width: 1080, height: 1350 }
      : { width: 1080, height: 1920 };

  const perStructureAudits = AD_STRUCTURES.map((s) =>
    auditAdVariantSafeZone({ brand, offer, audience, cta, proof, metric, width: dims.width, height: dims.height, structure: s.id }),
  );
  const failedAudits = perStructureAudits.filter((a) => !a.passed);
  if (failedAudits.length > 0) {
    const worst = failedAudits.reduce((acc, cur) => (cur.overflow_px > acc.overflow_px ? cur : acc));
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Ad copy overflows safe-zone stage in ${failedAudits.length}/5 structure(s), worst "${worst.structure}" by ${worst.overflow_px}px (${worst.estimated_content_height_px}px > ${worst.available_safe_height_px}px). Shorten --offer or --audience to fit within top 14% / bottom 25% safe margins.`,
      { detail: { spec_error_code: 'E-reels-studio-v42-004', worst, failed_structures: failedAudits } },
    );
  }

  const rawColors = String(flags.colors || '').split(',').map((s) => s.trim()).filter(Boolean);
  const basePalettes = [
    { bg: safeHex(rawColors[0], '#0B1120'), surface: '#1E293B', accent: safeHex(rawColors[1], '#F97316'), text: safeHex(rawColors[2], '#F8FAFC'), plate: '#0F172A' },
    { bg: '#090D1F', surface: '#172554', accent: safeHex(rawColors[1], '#38BDF8'), text: '#F8FAFC', plate: '#0F172A' },
    { bg: '#071512', surface: '#112A24', accent: '#10B981', text: '#ECFDF5', plate: '#064E3B' },
    { bg: '#18090D', surface: '#2D1119', accent: '#FB7185', text: '#FFF1F2', plate: '#4C0519' },
    { bg: '#111827', surface: '#1F2937', accent: '#FACC15', text: '#F9FAFB', plate: '#030712' },
  ];

  const absOutDir = path.resolve(String(outDirRaw));
  ensureDirSafe(absOutDir, absOutDir);

  const variants = [];
  for (let i = 0; i < count; i++) {
    const structure = AD_STRUCTURES[i % AD_STRUCTURES.length];
    const palette = basePalettes[i % basePalettes.length];
    const slug = `${String(i + 1).padStart(2, '0')}-${structure.id}`;
    const htmlFile = ensureContainedNonSymlink(`${slug}.html`, absOutDir);
    const html = renderAdVariantHtml({
      structure,
      index: i,
      brand,
      offer,
      audience,
      cta,
      proof,
      metric,
      palette,
      width: dims.width,
      height: dims.height,
      duration,
    });
    safeWriteText(htmlFile, html, { rootDir: absOutDir });
    variants.push({
      id: slug,
      structure: structure.id,
      label: structure.label,
      html_file: htmlFile,
      rel_file: `${slug}.html`,
      palette,
      safe_zone_audit: perStructureAudits[i],
    });
  }

  const boardHtml = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(brand)} — Bảng So Sánh ${variants.length} Biến Thể Quảng Cáo</title>
  <style>
    body { margin: 0; padding: 28px; background: #090D16; color: #F8FAFC; font-family: "Be Vietnam Pro", system-ui, sans-serif; }
    h1 { font-size: 24px; margin-bottom: 6px; }
    p { opacity: 0.78; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 20px; }
    .tile { background: #111827; border: 1px solid #1F2937; border-radius: 16px; padding: 14px; }
    .tile h3 { font-size: 14px; margin: 0 0 10px 0; color: #F97316; }
    .frame-wrap { width: 100%; aspect-ratio: ${dims.width} / ${dims.height}; overflow: hidden; border-radius: 12px; position: relative; background: #000; }
    iframe { width: ${dims.width}px; height: ${dims.height}px; border: 0; transform-origin: top left; transform: scale(0.24); pointer-events: none; }
  </style>
</head>
<body>
  <h1>${escHtml(brand)} — ${variants.length} Biến Thể Quảng Cáo Khác Cấu Trúc</h1>
  <p>Lời đề nghị: ${escHtml(offer)} · Vùng an toàn đạt chuẩn (trên >= 14%, dưới >= 25%, 0 watermark).</p>
  <div class="grid">
    ${variants.map((v) => `<div class="tile"><h3>${escHtml(v.id)} · ${escHtml(v.label)}</h3><div class="frame-wrap"><iframe src="./${escHtml(v.rel_file)}?t=1.2"></iframe></div></div>`).join('\n    ')}
  </div>
</body>
</html>
`;
  const boardFile = ensureContainedNonSymlink('variants-board.html', absOutDir);
  safeWriteText(boardFile, boardHtml, { rootDir: absOutDir });

  const manifestFile = ensureContainedNonSymlink('variants-manifest.json', absOutDir);
  const manifest = {
    schema: 'reels-studio-ad-variants/v1',
    version: VERSION,
    brand,
    offer,
    audience,
    cta,
    platform,
    dimensions: dims,
    duration_sec: duration,
    distinct_structures: variants.length,
    all_safe_zones_passed: variants.every((v) => v.safe_zone_audit.passed),
    board_html: boardFile,
    variants,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
  safeWriteText(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, { rootDir: absOutDir });

  return {
    out_dir: absOutDir,
    board_html: boardFile,
    manifest: manifestFile,
    distinct_structures: variants.length,
    all_safe_zones_passed: true,
    variants,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

export default {
  name: 'delivery-tools',
  version: '4.2.0',
  provides: ['delivery-tools'],
  needs: ['env', 'video', 'scenes'],
  register(api) {
    api.registerCommand({
      name: 'filmstrip',
      summary: 'Generate a deduped timestamped contact-sheet filmstrip so AI agents can visually watch footage before cutting',
      usage: 'reels-studio filmstrip <video> --out <contact.jpg> [--start 0] [--end N] [--frames 12] [--cols 4] [--dedup]',
      run: async ({ args, flags }) => handleFilmstrip(args, flags),
    });

    api.registerCommand({
      name: 'audio-levels',
      summary: 'Measure per-bin RMS/peak dBFS energy envelope and silent spans via FFmpeg + pure Node PCM DSP',
      usage: 'reels-studio audio-levels <media> [--start 0] [--end N] [--bin-ms 100] [--silence-db -35]',
      run: async ({ args, flags }) => handleAudioLevels(args, flags),
    });

    api.registerCommand({
      name: 'keep-windows',
      summary: 'Text-based multi-window cutter (keep or cut up to 80 source windows in 1 pass with transcript word-boundary snap)',
      usage: 'reels-studio keep-windows <video> --windows "0.5-3.2,5-9" --out <mp4> [--policy keep|cut] [--transcript file.srt|json]',
      run: async ({ args, flags }) => handleKeepWindows(args, flags),
    });

    api.registerCommand({
      name: 'review-join',
      summary: 'Inspect a cut join point: extract before/after/side-by-side JPEG frames and surrounding WAV audio clip',
      usage: 'reels-studio review-join <video> --at <sec> --out-dir <dir> [--window 1.2]',
      run: async ({ args, flags }) => handleReviewJoin(args, flags),
    });

    api.registerCommand({
      name: 'speed-ramp',
      summary: 'Constant speed change or multi-segment speed ramp (0.25x-4x) with pitch-preserved atempo chaining',
      usage: 'reels-studio speed-ramp <video> --out <mp4> (--rate 2.0 | --segments "0-2:1,2-6:4,6-8:1") [--keep-pitch]',
      run: async ({ args, flags }) => handleSpeedRamp(args, flags),
    });

    api.registerCommand({
      name: 'platform-limits',
      summary: 'Query verified upload size, duration, container & pixel specs for 18 platforms (GitHub, Discord, Gmail, WhatsApp, App Store, Social)',
      usage: 'reels-studio platform-limits [platform] [--category code|messaging|email|social|appstore]',
      run: async ({ args, flags }) => handlePlatformLimits(args, flags),
    });

    api.registerCommand({
      name: 'compress-target',
      summary: 'Compress & convert video (mp4/webm/mov) to hit exact target MB or platform upload limit (with auto 2nd tighten pass)',
      usage: 'reels-studio compress-target <video> --out <file> (--platform github|discord|gmail|whatsapp|... | --target-mb 10)',
      run: async ({ args, flags }) => handleCompressTarget(args, flags),
    });

    api.registerCommand({
      name: 'ad-variants',
      summary: 'Generate 5 structurally distinct paid-social brand-collage ad variants + comparison board with 14%/25% safe-zone audit',
      usage: 'reels-studio ad-variants --brand <name> --offer <text> --out-dir <dir> [--colors "#0B1120,#F97316,#F8FAFC"] [--count 5]',
      run: async ({ args, flags }) => handleAdVariants(args, flags),
    });

    api.registerMcpTool({
      name: 'reels_filmstrip',
      description: 'Render a deduped contact-sheet filmstrip image with timestamp tile metadata so an AI agent can inspect footage before cutting.',
      inputSchema: {
        type: 'object',
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
          start: { type: 'number' },
          end: { type: 'number' },
          frames: { type: 'number' },
          cols: { type: 'number' },
          tile_width: { type: 'number' },
          dedup: { type: 'boolean' },
        },
        required: ['input', 'out'],
      },
      handler: async (params) => handleFilmstrip([params.input], {
        out: params.out,
        start: params.start,
        end: params.end,
        frames: params.frames,
        cols: params.cols,
        'tile-width': params.tile_width,
        dedup: params.dedup,
      }),
    });

    api.registerMcpTool({
      name: 'reels_audio_levels',
      description: 'Return per-bin RMS/peak dBFS energy envelope, detected silent spans, clipping risk, and social loudness guidance.',
      inputSchema: {
        type: 'object',
        properties: {
          input: { type: 'string' },
          start: { type: 'number' },
          end: { type: 'number' },
          bin_ms: { type: 'number' },
          silence_db: { type: 'number' },
          min_silence: { type: 'number' },
        },
        required: ['input'],
      },
      handler: async (params) => handleAudioLevels([params.input], {
        start: params.start,
        end: params.end,
        'bin-ms': params.bin_ms,
        'silence-db': params.silence_db,
        'min-silence': params.min_silence,
      }),
    });

    api.registerMcpTool({
      name: 'reels_keep_windows',
      description: 'Keep or cut up to 80 source time windows in one FFmpeg pass with optional transcript word-boundary snapping and provenance.',
      inputSchema: {
        type: 'object',
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
          windows: { description: 'Array of {start,end} or string "0.5-3.2,5-9"' },
          policy: { type: 'string', enum: ['keep', 'cut'], default: 'keep' },
          transcript: { type: 'string' },
        },
        required: ['input', 'out', 'windows'],
      },
      handler: async (params) => handleKeepWindows([params.input], {
        out: params.out,
        windows: params.windows,
        policy: params.policy,
        transcript: params.transcript,
      }),
    });

    api.registerMcpTool({
      name: 'reels_review_join',
      description: 'Extract before/after/side-by-side frames and surrounding WAV audio around a cut join point for headless verification.',
      inputSchema: {
        type: 'object',
        properties: {
          input: { type: 'string' },
          at: { type: 'number' },
          out_dir: { type: 'string' },
          window: { type: 'number' },
        },
        required: ['input', 'at', 'out_dir'],
      },
      handler: async (params) => handleReviewJoin([params.input], {
        at: params.at,
        'out-dir': params.out_dir,
        window: params.window,
      }),
    });

    api.registerMcpTool({
      name: 'reels_speed_ramp',
      description: 'Apply constant speed change or multi-segment speed ramp (0.25x-4x) with pitch preservation.',
      inputSchema: {
        type: 'object',
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
          rate: { type: 'number' },
          segments: { type: 'string' },
          keep_pitch: { type: 'boolean', default: true },
        },
        required: ['input', 'out'],
      },
      handler: async (params) => handleSpeedRamp([params.input], {
        out: params.out,
        rate: params.rate,
        segments: params.segments,
        'keep-pitch': params.keep_pitch,
      }),
    });

    api.registerMcpTool({
      name: 'reels_platform_limits',
      description: 'Get verified upload size, duration, fps, container and pixel limits for 18 platforms (GitHub, Discord, Gmail, WhatsApp, App Store, Social).',
      inputSchema: {
        type: 'object',
        properties: {
          platform: { type: 'string' },
          category: { type: 'string', enum: ['code', 'messaging', 'email', 'social', 'appstore'] },
        },
      },
      handler: async (params) => handlePlatformLimits(
        params.platform ? [params.platform] : [],
        { platform: params.platform, category: params.category },
      ),
    });

    api.registerMcpTool({
      name: 'reels_compress_target',
      description: 'Compress and convert a video to fit an exact target MB or platform upload limit (GitHub 10 MB, Discord 20 MB, Gmail 25 MB, App Store, etc.).',
      inputSchema: {
        type: 'object',
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
          platform: { type: 'string' },
          target_mb: { type: 'number' },
          container: { type: 'string', enum: ['mp4', 'webm', 'mov'] },
          max_height: { type: 'number' },
          fps: { type: 'number' },
          audio_kbps: { type: 'number' },
        },
        required: ['input', 'out'],
      },
      handler: async (params) => handleCompressTarget([params.input], {
        out: params.out,
        platform: params.platform,
        'target-mb': params.target_mb,
        container: params.container,
        'max-height': params.max_height,
        fps: params.fps,
        'audio-kbps': params.audio_kbps,
      }),
    });

    api.registerMcpTool({
      name: 'reels_ad_variants',
      description: 'Generate 5 structurally distinct paid-social brand-collage ad variants with automated 14% top / 25% bottom safe-zone audit and comparison board.',
      inputSchema: {
        type: 'object',
        properties: {
          brand: { type: 'string' },
          offer: { type: 'string' },
          out_dir: { type: 'string' },
          audience: { type: 'string' },
          cta: { type: 'string' },
          colors: { type: 'string' },
          platform: { type: 'string', enum: ['reels', 'tiktok', 'shorts', 'feed-4x5', 'feed-1x1'], default: 'reels' },
          count: { type: 'number', default: 5 },
          duration: { type: 'number', default: 12 },
        },
        required: ['brand', 'offer', 'out_dir'],
      },
      handler: async (params) => handleAdVariants([], {
        brand: params.brand,
        offer: params.offer,
        'out-dir': params.out_dir,
        audience: params.audience,
        cta: params.cta,
        colors: params.colors,
        platform: params.platform,
        count: params.count,
        duration: params.duration,
      }),
    });
  },
};
