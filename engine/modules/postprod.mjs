// Reels Studio v2.2 — Post-Production Module: cut-silence, audio-enhance, mobile-copy

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  guardNotOverwriteSource,
  publishTransaction,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import {
  DEFAULT_TARGET_LUFS,
  buildLinearLoudnormFilter,
  measureLoudness,
  parseLoudnormStderr,
  probeMedia,
  validateTargetLufs,
} from './video.mjs';

export const VOICE_PRESETS = Object.freeze({
  podcast:
    'highpass=f=80,afftdn=nf=-25,acompressor=threshold=-18dB:ratio=3:attack=10:release=120,equalizer=f=220:t=q:w=1.2:g=2,equalizer=f=3500:t=q:w=1.4:g=2',
  voiceover:
    'highpass=f=85,afftdn=nf=-22,acompressor=threshold=-20dB:ratio=3.5:attack=8:release=100,equalizer=f=4000:t=q:w=1.5:g=2.5',
  bright:
    'highpass=f=90,afftdn=nf=-20,acompressor=threshold=-16dB:ratio=2.5:attack=10:release=110,equalizer=f=5000:t=q:w=1.4:g=3.5',
});

const VIDEO_CONTAINER_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm']);

export function parseSilencesWithEof(stderrText, totalDuration, minSilence = 0.45) {
  const silences = [];
  let curStart = null;
  const maxDur = Math.max(0, Number(totalDuration) || 0);

  for (const line of String(stderrText || '').split(/\r?\n/)) {
    const mStart = line.match(/silence_start:\s*([0-9.+-]+)/);
    if (mStart) {
      const s = Number.parseFloat(mStart[1]);
      curStart = Number.isFinite(s) ? Math.max(0, s) : 0;
      continue;
    }
    const mEnd = line.match(/silence_end:\s*([0-9.+-]+)\s*\|\s*silence_duration:\s*([0-9.+-]+)/);
    if (mEnd) {
      const rawEnd = Number.parseFloat(mEnd[1]);
      const rawDur = Number.parseFloat(mEnd[2]);
      const end = Math.min(maxDur > 0 ? maxDur : rawEnd, Math.max(0, rawEnd));
      const start = Math.max(0, curStart ?? Math.max(0, end - rawDur));
      if (end > start) {
        silences.push({
          start: Number(start.toFixed(3)),
          end: Number(end.toFixed(3)),
          duration: Number((end - start).toFixed(3)),
        });
      }
      curStart = null;
    }
  }

  // Handle trailing silence reaching EOF when FFmpeg emits silence_start without silence_end
  if (curStart !== null && maxDur > curStart && maxDur - curStart >= Math.max(0.05, minSilence * 0.5)) {
    const start = Math.max(0, curStart);
    silences.push({
      start: Number(start.toFixed(3)),
      end: Number(maxDur.toFixed(3)),
      duration: Number((maxDur - start).toFixed(3)),
    });
  }

  return silences;
}

export function computeSpeechSegments(silences, totalDuration, pad = 0.12) {
  const maxDur = Math.max(0, Number(totalDuration) || 0);
  if (maxDur <= 0) return [];

  const safePad = Math.max(0, Number(pad) || 0);
  const sortedSilences = (silences || [])
    .map((s) => ({
      start: Math.max(0, Math.min(maxDur, Number(s.start) || 0)),
      end: Math.max(0, Math.min(maxDur, Number(s.end) || 0)),
    }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);

  const mergedSilences = [];
  for (const s of sortedSilences) {
    const prev = mergedSilences[mergedSilences.length - 1];
    if (prev && s.start <= prev.end + 0.005) {
      prev.end = Math.max(prev.end, s.end);
    } else {
      mergedSilences.push({ ...s });
    }
  }

  const rawSpeech = [];
  let cursor = 0;
  for (const s of mergedSilences) {
    if (s.start > cursor + 0.01) {
      rawSpeech.push({ start: cursor, end: s.start });
    }
    cursor = Math.max(cursor, s.end);
  }
  if (maxDur > cursor + 0.01) {
    rawSpeech.push({ start: cursor, end: maxDur });
  }

  const expanded = rawSpeech
    .map((seg) => ({
      start: Math.max(0, seg.start - safePad),
      end: Math.min(maxDur, seg.end + safePad),
    }))
    .filter((seg) => seg.end - seg.start > 0.02);

  const merged = [];
  for (const seg of expanded) {
    const prev = merged[merged.length - 1];
    if (prev && seg.start <= prev.end + 0.005) {
      prev.end = Math.max(prev.end, seg.end);
    } else {
      merged.push({ ...seg });
    }
  }

  return merged.map((seg) => ({
    start: Number(seg.start.toFixed(3)),
    end: Number(seg.end.toFixed(3)),
    duration: Number((seg.end - seg.start).toFixed(3)),
  }));
}

function stageProvenance(tmpDir, { command, outPath, tmpOut, sources, settings }) {
  const seen = new Set();
  const sourceEntries = [];
  for (const src of sources || []) {
    if (!src || seen.has(src)) continue;
    seen.add(src);
    const abs = path.resolve(src);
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
    output_sha256: sha256File(tmpOut),
    sources: sourceEntries,
    settings,
  };
  const tmpProv = path.join(tmpDir, 'provenance.json');
  fs.writeFileSync(tmpProv, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return tmpProv;
}

function buildCutSilenceFilterGraph(segments, hasAudio) {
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

export async function runCutSilence({ videoPath, outPath, noiseDb = -32, minSilence = 0.45, pad = 0.12 }) {
  if (!videoPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
  }
  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <clean.mp4> is required');
  }

  const parsedNoise = Number(noiseDb);
  if (!Number.isFinite(parsedNoise) || parsedNoise < -80 || parsedNoise > -5) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--noise-db must be within [-80, -5] (got "${noiseDb}")`);
  }
  const parsedMinSil = Number(minSilence);
  if (!Number.isFinite(parsedMinSil) || parsedMinSil <= 0 || parsedMinSil > 30) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--min-silence must be within (0, 30] seconds (got "${minSilence}")`);
  }
  const parsedPad = Number(pad);
  if (!Number.isFinite(parsedPad) || parsedPad < 0 || parsedPad > 5) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--pad must be within [0, 5] seconds (got "${pad}")`);
  }

  const absVideo = path.resolve(videoPath);
  if (!fs.existsSync(absVideo) || !fs.statSync(absVideo).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${videoPath}`);
  }

  const absOut = guardNotOverwriteSource(outPath, [absVideo]);
  const provPath = `${absOut}.provenance.json`;
  guardNotOverwriteSource(provPath, [absVideo, absOut]);

  const info = await probeMedia(absVideo);
  if (!info.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video stream: ${videoPath}`);
  }

  const originalSec = Number(Math.max(0.05, info.videoDuration || info.duration || 0).toFixed(3));
  const hasAudio = Boolean(info.audioStream);

  let silences = [];
  if (hasAudio) {
    const silRes = await runCmd(
      'ffmpeg',
      [
        '-hide_banner', '-nostats',
        '-i', absVideo,
        '-af', `silencedetect=noise=${parsedNoise}dB:d=${parsedMinSil}`,
        '-f', 'null', '-',
      ],
      { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );
    silences = parseSilencesWithEof(silRes.stderr, originalSec, parsedMinSil);
  }

  const detectedSpeech = computeSpeechSegments(silences, originalSec, parsedPad);
  const fullClipSeg = [{ start: 0, end: originalSec, duration: originalSec }];
  const coversWhole =
    detectedSpeech.length === 1 &&
    detectedSpeech[0].start <= 0.02 &&
    detectedSpeech[0].end >= originalSec - 0.02;
  const noCutNeeded = silences.length === 0 || detectedSpeech.length === 0 || coversWhole;
  const keptSegments = noCutNeeded ? fullClipSeg : detectedSpeech;

  let trimmedSec = originalSec;
  let removedSec = 0;

  await withSafeTempDir('reels-studio-cut-silence', async (tmpDir) => {
    const ext = path.extname(absOut).toLowerCase() || '.mp4';
    const tmpOut = path.join(tmpDir, `cut-silence${ext}`);

    if (noCutNeeded) {
      const copyArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absVideo, '-c', 'copy'];
      if (ext === '.mp4' || ext === '.mov') copyArgs.push('-movflags', '+faststart');
      copyArgs.push(tmpOut);
      const copyRes = await runCmd('ffmpeg', copyArgs, { timeoutMs: 120_000, allowFail: true });
      if (!copyRes.ok || !fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
        const encArgs = [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', absVideo,
          '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
        ];
        if (hasAudio) encArgs.push('-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k');
        if (ext === '.mp4' || ext === '.mov') encArgs.push('-movflags', '+faststart');
        encArgs.push(tmpOut);
        await runCmd('ffmpeg', encArgs, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });
      }
      trimmedSec = originalSec;
      removedSec = 0;
    } else {
      const filterGraph = buildCutSilenceFilterGraph(keptSegments, hasAudio);
      const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absVideo];
      if (filterGraph.length > 4096) {
        const scriptFile = path.join(tmpDir, 'cut-filter.txt');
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

      await runCmd('ffmpeg', ffArgs, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });

      const outInfo = await probeMedia(tmpOut);
      trimmedSec = Number((outInfo.videoDuration || outInfo.duration || 0).toFixed(3));
      removedSec = Number(Math.max(0, originalSec - trimmedSec).toFixed(3));
    }

    if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'cut-silence failed to produce a valid output file');
    }

    const tmpProv = stageProvenance(tmpDir, {
      command: 'cut-silence',
      outPath: absOut,
      tmpOut,
      sources: [absVideo],
      settings: {
        noise_db: parsedNoise,
        min_silence: parsedMinSil,
        pad: parsedPad,
        original_sec: originalSec,
        trimmed_sec: trimmedSec,
        removed_sec: removedSec,
        kept_segments_count: keptSegments.length,
      },
    });

    publishTransaction([
      { stagedPath: tmpOut, destPath: absOut, sources: [absVideo, provPath] },
      { stagedPath: tmpProv, destPath: provPath, sources: [absVideo, absOut] },
    ]);
  });

  return {
    ok: true,
    command: 'cut-silence',
    out: absOut,
    provenance: provPath,
    original_sec: originalSec,
    trimmed_sec: trimmedSec,
    removed_sec: removedSec,
    kept_segments_count: keptSegments.length,
    kept_segments: keptSegments,
    watermark: false,
  };
}

export async function runAudioEnhance({ mediaPath, outPath, preset = 'podcast', lufs = DEFAULT_TARGET_LUFS }) {
  if (!mediaPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input media file is required');
  }
  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <clean.wav|mp4> is required');
  }

  const presetKey = String(preset || 'podcast').toLowerCase();
  const voiceChain = VOICE_PRESETS[presetKey];
  if (!voiceChain) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown --preset "${preset}" (valid: ${Object.keys(VOICE_PRESETS).join(', ')})`,
    );
  }
  const targetLufs = validateTargetLufs(lufs);

  const absMedia = path.resolve(mediaPath);
  if (!fs.existsSync(absMedia) || !fs.statSync(absMedia).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input media not found: ${mediaPath}`);
  }

  const absOut = guardNotOverwriteSource(outPath, [absMedia]);
  const provPath = `${absOut}.provenance.json`;
  guardNotOverwriteSource(provPath, [absMedia, absOut]);

  const info = await probeMedia(absMedia);
  if (!info.audioStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no audio stream: ${mediaPath}`);
  }

  const ext = path.extname(absOut).toLowerCase() || '.wav';
  const preserveVideo = Boolean(info.videoStream) && VIDEO_CONTAINER_EXTS.has(ext);
  let loudnormInfo = {
    applied: false,
    linear: false,
    normalization_type: null,
    target_lufs: targetLufs,
    reason: 'silent_audio',
  };

  await withSafeTempDir('reels-studio-audio-enhance', async (tmpDir) => {
    // Pass 0: Offline voice cleanup chain -> 48kHz stereo PCM WAV
    const preWav = path.join(tmpDir, 'pre-enhanced.wav');
    await runCmd(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', absMedia,
        '-vn',
        '-af', `${voiceChain},aformat=sample_rates=48000:channel_layouts=stereo`,
        '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
        preWav,
      ],
      { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );

    // Pass 1 + Pass 2: Truthful 2-pass linear loudnorm targeting --lufs
    const measured = await measureLoudness(preWav, { targetLufs, truePeak: -1.5, lra: 11 });
    const lnFilter = buildLinearLoudnormFilter(measured, { targetLufs, truePeak: -1.5, lra: 11 });
    let finalWav = preWav;

    if (lnFilter) {
      const normWav = path.join(tmpDir, 'enhanced-norm.wav');
      const pass2Res = await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-nostats',
          '-i', preWav,
          '-af', lnFilter,
          '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
          normWav,
        ],
        { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
      const pass2 = parseLoudnormStderr(pass2Res.stderr);
      const normType = typeof pass2?.normalization_type === 'string' ? pass2.normalization_type.toLowerCase() : 'unknown';
      const outI = Number(pass2?.output_i);
      const outTp = Number(pass2?.output_tp);
      loudnormInfo = {
        applied: true,
        linear: normType === 'linear',
        normalization_type: normType,
        target_lufs: targetLufs,
        measured_i: measured.input_i,
        output_i: Number.isFinite(outI) ? outI : null,
        output_tp: Number.isFinite(outTp) ? outTp : null,
      };
      finalWav = normWav;
    }

    const tmpOut = path.join(tmpDir, `enhanced${ext}`);
    if (preserveVideo) {
      const audioCodec = ext === '.webm' ? ['libopus', '-b:a', '160k'] : ['aac', '-b:a', '192k'];
      const muxArgs = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', absMedia,
        '-i', finalWav,
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'copy',
        '-c:a', ...audioCodec, '-ar', '48000', '-ac', '2',
      ];
      if (ext === '.mp4' || ext === '.mov') muxArgs.push('-movflags', '+faststart');
      muxArgs.push(tmpOut);
      await runCmd('ffmpeg', muxArgs, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });
    } else if (ext === '.wav') {
      fs.copyFileSync(finalWav, tmpOut);
    } else if (ext === '.mp3') {
      await runCmd(
        'ffmpeg',
        ['-y', '-hide_banner', '-loglevel', 'error', '-i', finalWav, '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '48000', '-ac', '2', tmpOut],
        { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
    } else if (ext === '.m4a' || ext === '.aac' || ext === '.mp4') {
      const aArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', finalWav, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'];
      if (ext === '.m4a' || ext === '.mp4') aArgs.push('-movflags', '+faststart');
      aArgs.push(tmpOut);
      await runCmd('ffmpeg', aArgs, { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED });
    } else {
      await runCmd(
        'ffmpeg',
        ['-y', '-hide_banner', '-loglevel', 'error', '-i', finalWav, tmpOut],
        { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
    }

    if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'audio-enhance failed to produce a valid output file');
    }

    const tmpProv = stageProvenance(tmpDir, {
      command: 'audio-enhance',
      outPath: absOut,
      tmpOut,
      sources: [absMedia],
      settings: {
        preset: presetKey,
        target_lufs: targetLufs,
        preserved_video: preserveVideo,
        loudnorm: loudnormInfo,
      },
    });

    publishTransaction([
      { stagedPath: tmpOut, destPath: absOut, sources: [absMedia, provPath] },
      { stagedPath: tmpProv, destPath: provPath, sources: [absMedia, absOut] },
    ]);
  });

  return {
    ok: true,
    command: 'audio-enhance',
    out: absOut,
    provenance: provPath,
    preset: presetKey,
    preserved_video: preserveVideo,
    target_lufs: targetLufs,
    loudnorm: loudnormInfo,
    watermark: false,
  };
}

export async function runMobileCopy({ videoPath, outPath, maxMb = 20, maxWidth = 720 }) {
  if (!videoPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
  }
  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <zalo.mp4> is required');
  }

  const parsedMaxMb = Number(maxMb);
  if (!Number.isFinite(parsedMaxMb) || parsedMaxMb <= 0 || parsedMaxMb > 500) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--max-mb must be within (0, 500] (got "${maxMb}")`);
  }
  const parsedMaxW = Number.parseInt(String(maxWidth), 10);
  if (!Number.isFinite(parsedMaxW) || String(maxWidth).trim() !== String(parsedMaxW) || parsedMaxW < 160 || parsedMaxW > 3840) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--max-width must be an integer within [160, 3840] (got "${maxWidth}")`);
  }

  const absVideo = path.resolve(videoPath);
  if (!fs.existsSync(absVideo) || !fs.statSync(absVideo).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${videoPath}`);
  }

  const absOut = guardNotOverwriteSource(outPath, [absVideo]);
  const provPath = `${absOut}.provenance.json`;
  guardNotOverwriteSource(provPath, [absVideo, absOut]);

  const info = await probeMedia(absVideo);
  if (!info.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video stream: ${videoPath}`);
  }

  const dur = Math.max(0.5, info.videoDuration || info.duration || 1);
  const hasAudio = Boolean(info.audioStream);
  const evenMaxWidth = Math.max(160, Math.floor(parsedMaxW / 2) * 2);
  const needsDownscale = (info.width || 0) > evenMaxWidth;
  const vf = needsDownscale
    ? `scale=${evenMaxWidth}:-2`
    : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

  const maxBytes = Math.floor(parsedMaxMb * 1024 * 1024);
  const totalBudgetBps = Math.floor((parsedMaxMb * 8 * 1024 * 1024 * 0.88) / dur);
  const audioBps = hasAudio ? Math.min(128_000, Math.max(48_000, Math.floor(totalBudgetBps * 0.15))) : 0;
  const videoBpsCap = Math.min(2_200_000, Math.max(140_000, totalBudgetBps - audioBps));

  let outWidth = info.width;
  let outHeight = info.height;
  let outDur = dur;
  let sizeBytes = 0;

  await withSafeTempDir('reels-studio-mobile-copy', async (tmpDir) => {
    const tmpOut = path.join(tmpDir, 'mobile-copy.mp4');

    const encodeMobile = async (vBitrate, useCrf) => {
      const ffArgs = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', absVideo,
        '-vf', vf,
        '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      ];
      if (useCrf) {
        ffArgs.push('-crf', '26', '-maxrate', String(vBitrate), '-bufsize', String(vBitrate * 2));
      } else {
        ffArgs.push('-b:v', String(vBitrate), '-maxrate', String(vBitrate), '-bufsize', String(vBitrate * 2));
      }
      if (hasAudio) {
        ffArgs.push('-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', `${Math.round(audioBps / 1000)}k`);
      } else {
        ffArgs.push('-an');
      }
      ffArgs.push('-movflags', '+faststart', tmpOut);
      await runCmd('ffmpeg', ffArgs, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });
    };

    await encodeMobile(videoBpsCap, true);
    sizeBytes = fs.existsSync(tmpOut) ? fs.statSync(tmpOut).size : 0;

    // Enforce tight size cap if CRF pass exceeded --max-mb on high-motion / tiny-cap inputs
    if (sizeBytes > maxBytes) {
      const tightVideoBps = Math.max(100_000, Math.floor((parsedMaxMb * 8 * 1024 * 1024 * 0.72) / dur) - audioBps);
      await encodeMobile(tightVideoBps, false);
      sizeBytes = fs.existsSync(tmpOut) ? fs.statSync(tmpOut).size : 0;
    }

    if (sizeBytes === 0) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'mobile-copy failed to produce a valid MP4');
    }

    const outInfo = await probeMedia(tmpOut);
    outWidth = outInfo.width;
    outHeight = outInfo.height;
    outDur = Number((outInfo.videoDuration || outInfo.duration || dur).toFixed(3));

    const tmpProv = stageProvenance(tmpDir, {
      command: 'mobile-copy',
      outPath: absOut,
      tmpOut,
      sources: [absVideo],
      settings: {
        max_mb: parsedMaxMb,
        max_width: evenMaxWidth,
        width: outWidth,
        height: outHeight,
        size_bytes: sizeBytes,
      },
    });

    publishTransaction([
      { stagedPath: tmpOut, destPath: absOut, sources: [absVideo, provPath] },
      { stagedPath: tmpProv, destPath: provPath, sources: [absVideo, absOut] },
    ]);
  });

  return {
    ok: true,
    command: 'mobile-copy',
    out: absOut,
    provenance: provPath,
    width: outWidth,
    height: outHeight,
    duration_sec: outDur,
    size_bytes: sizeBytes,
    size_mb: Number((sizeBytes / (1024 * 1024)).toFixed(3)),
    max_mb: parsedMaxMb,
    within_budget: sizeBytes <= maxBytes,
    watermark: false,
  };
}

export default {
  name: 'postprod',
  version: '2.2.0',
  provides: ['postprod'],
  needs: ['video', 'media'],

  register(api) {
    api.registerService('postprod', {
      VOICE_PRESETS,
      parseSilencesWithEof,
      computeSpeechSegments,
      runCutSilence,
      runAudioEnhance,
      runMobileCopy,
    });

    api.registerCommand({
      name: 'cut-silence',
      summary: 'Jump-cut dead air from video via FFmpeg silencedetect with padding & provenance',
      usage: 'reels-studio cut-silence <video> --out <clean.mp4> [--noise-db -32] [--min-silence 0.45] [--pad 0.12]',
      async run({ args, flags }) {
        return runCutSilence({
          videoPath: args[0],
          outPath: flags.out ? String(flags.out) : '',
          noiseDb: flags['noise-db'] ?? -32,
          minSilence: flags['min-silence'] ?? 0.45,
          pad: flags.pad ?? 0.12,
        });
      },
    });

    api.registerCommand({
      name: 'audio-enhance',
      summary: 'Offline broadcast voice chain (podcast|voiceover|bright) + 2-pass linear loudnorm',
      usage: 'reels-studio audio-enhance <media> --out <clean.wav|mp4> [--preset podcast|voiceover|bright] [--lufs -14]',
      async run({ args, flags }) {
        return runAudioEnhance({
          mediaPath: args[0],
          outPath: flags.out ? String(flags.out) : '',
          preset: flags.preset ? String(flags.preset) : 'podcast',
          lufs: flags.lufs ?? DEFAULT_TARGET_LUFS,
        });
      },
    });

    api.registerCommand({
      name: 'mobile-copy',
      summary: 'Lightweight fast-sharing H.264/AAC MP4 capped under --max-mb for mobile messaging apps',
      usage: 'reels-studio mobile-copy <video> --out <zalo.mp4> [--max-mb 20] [--max-width 720]',
      async run({ args, flags }) {
        return runMobileCopy({
          videoPath: args[0],
          outPath: flags.out ? String(flags.out) : '',
          maxMb: flags['max-mb'] ?? 20,
          maxWidth: flags['max-width'] ?? 720,
        });
      },
    });
  },
};
