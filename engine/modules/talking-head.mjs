// Reels Studio v2.4 — Talking-Head Studio Module: punch-in jump cuts, split-top-card, PiP, SDR LUTs & -14 LUFS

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
import { computeSpeechSegments, parseSilencesWithEof } from './postprod.mjs';
import { parseSrtOrVtt } from './speech.mjs';
import { appendSubtitleBurnFilter } from '../core/subtitle-burner.mjs';
import {
  DEFAULT_TARGET_LUFS,
  buildAssContent,
  buildLinearLoudnormFilter,
  escapeFfmpegFilterPath,
  measureLoudness,
  parseLoudnormStderr,
  probeMedia,
  validateTargetLufs,
} from './video.mjs';

const TALKING_HEAD_MODES = new Set(['punch', 'split-top-card', 'pip']);
const SUB_STYLES = new Set(['hormozi', 'karaoke', 'editorial', 'clean']);
const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp|bmp)$/i;

export const LUT_FILTERS = Object.freeze({
  none: '',
  cinema:
    'eq=contrast=1.08:saturation=0.92:brightness=-0.01,colorbalance=rs=-0.04:gs=0.0:bs=0.06:rm=0.02:gm=0.0:bm=-0.02:rh=0.03:gh=0.01:bh=-0.02',
  warm:
    'eq=contrast=1.05:saturation=1.10:gamma=1.02,colorbalance=rs=0.03:gs=0.01:bs=-0.03:rh=0.07:gh=0.03:bh=-0.05',
  'teal-orange':
    'eq=contrast=1.10:saturation=1.12,colorbalance=rs=-0.07:gs=0.02:bs=0.08:rm=0.06:gm=0.01:bm=-0.04:rh=0.05:gh=0.02:bh=-0.05',
  crisp:
    'eq=contrast=1.12:saturation=1.14:brightness=0.01:gamma=1.02,unsharp=5:5:0.45:3:3:0.0',
});

function escapeAssInline(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

function formatAssTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const whole = Math.floor(s % 60);
  const cs = Math.min(99, Math.round((s - Math.floor(s)) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function applyPunchCadence(segments, mode) {
  if (mode !== 'punch' || !Array.isArray(segments) || segments.length !== 1) {
    return segments;
  }
  const seg = segments[0];
  if (!seg || seg.duration <= 4.0) {
    return segments;
  }
  // Split long single continuous speech segment into rhythmic 3.0s-3.5s chunks for alternating punch zoom
  const targetChunk = 3.25;
  const count = Math.max(2, Math.round(seg.duration / targetChunk));
  const step = seg.duration / count;
  const chunks = [];
  for (let i = 0; i < count; i++) {
    const start = seg.start + i * step;
    const end = i === count - 1 ? seg.end : seg.start + (i + 1) * step;
    chunks.push({
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      duration: Number((end - start).toFixed(3)),
    });
  }
  return chunks;
}

function remapCuesToSegments(cues, segments) {
  if (!Array.isArray(cues) || cues.length === 0 || !Array.isArray(segments) || segments.length === 0) {
    return [];
  }
  const mapped = [];
  let offset = 0;
  for (const seg of segments) {
    for (const cue of cues) {
      const ovStart = Math.max(cue.start, seg.start);
      const ovEnd = Math.min(cue.end, seg.end);
      if (ovEnd - ovStart > 0.05) {
        mapped.push({
          ...cue,
          start: Number((offset + (ovStart - seg.start)).toFixed(3)),
          end: Number((offset + (ovEnd - seg.start)).toFixed(3)),
        });
      }
    }
    offset += seg.duration;
  }
  return mapped;
}

function injectTopCardHookAss(baseAss, hookText, durationSec) {
  const clean = String(hookText || '').trim();
  if (!clean) return baseAss;
  const slateStyle =
    'Style: TopSlateHook,DejaVu Sans,64,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,1,3,2,5,96,96,0,1';
  const dialogue = `Dialogue: 2,${formatAssTime(0)},${formatAssTime(Math.max(0.5, durationSec))},TopSlateHook,,0,0,0,,{\\an5\\pos(540,540)}${escapeAssInline(clean)}`;
  const withStyle = baseAss.replace('[Events]', `${slateStyle}\n\n[Events]`);
  return `${withStyle.trimEnd()}\n${dialogue}\n`;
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

function buildAudioExtractGraph(segments, expectedDur) {
  if (segments.length === 1) {
    const s = segments[0].start.toFixed(3);
    const e = segments[0].end.toFixed(3);
    return `[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${expectedDur.toFixed(3)},atrim=0:${expectedDur.toFixed(3)},asetpts=PTS-STARTPTS[aout]`;
  }

  const parts = [];
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i].start.toFixed(3);
    const e = segments[i].end.toFixed(3);
    parts.push(
      `[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo[a${i}]`,
    );
  }

  const minSegDur = Math.min(...segments.map((seg) => seg.duration));
  if (minSegDur >= 0.15) {
    // 25ms equal-power crossfade (clamped safely for short segments) prevents jump-cut clicks
    const fadeDur = Number(Math.min(0.025, minSegDur * 0.2).toFixed(4));
    let prev = 'a0';
    for (let i = 1; i < segments.length; i++) {
      const next = i === segments.length - 1 ? 'a_cat' : `af${i}`;
      parts.push(`[${prev}][a${i}]acrossfade=d=${fadeDur}:c1=qsin:c2=qsin[${next}]`);
      prev = next;
    }
  } else {
    const inputs = segments.map((_, i) => `[a${i}]`).join('');
    parts.push(`${inputs}concat=n=${segments.length}:v=0:a=1[a_cat]`);
  }

  parts.push(
    `[a_cat]apad=whole_dur=${expectedDur.toFixed(3)},atrim=0:${expectedDur.toFixed(3)},asetpts=PTS-STARTPTS[aout]`,
  );
  return parts.join(';');
}

export async function runTalkingHead({
  inputPath,
  outPath,
  mode = 'punch',
  punchZoom = 1.12,
  noise = -35,
  minSilence = 0.35,
  pad = 0.10,
  lut = 'none',
  subsPath = null,
  style = 'hormozi',
  hook = '',
  topMediaPath = null,
  lufs = DEFAULT_TARGET_LUFS,
  noLoudnorm = false,
  start = 0,
  end = null,
  watermark = false,
}) {
  // Strictly enforce @zero-watermark = true
  if (watermark !== undefined && watermark !== false && watermark !== null && String(watermark).toLowerCase() !== 'false') {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Watermarking is permanently disabled in Reels Studio (watermark: true is rejected).',
      { exitCode: 2, hint: 'Remove --watermark or set it to false.' },
    );
  }

  if (!inputPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
  }
  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');
  }

  const modeKey = String(mode || 'punch').toLowerCase();
  if (!TALKING_HEAD_MODES.has(modeKey)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --mode "${mode}" (valid: punch, split-top-card, pip)`,
    );
  }

  const parsedZoom = Number(punchZoom);
  if (!Number.isFinite(parsedZoom) || parsedZoom < 1.0 || parsedZoom > 1.35) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `--punch-zoom must be within [1.0, 1.35] (got "${punchZoom}")`,
    );
  }

  const parsedNoise = Number(noise);
  if (!Number.isFinite(parsedNoise) || parsedNoise < -80 || parsedNoise > -5) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `--noise must be within [-80, -5] dB (got "${noise}")`,
    );
  }

  const parsedMinSil = Number(minSilence);
  if (!Number.isFinite(parsedMinSil) || parsedMinSil <= 0 || parsedMinSil > 30) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `--min-silence must be within (0, 30] seconds (got "${minSilence}")`,
    );
  }

  const parsedPad = Number(pad);
  if (!Number.isFinite(parsedPad) || parsedPad < 0 || parsedPad > 5) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `--pad must be within [0, 5] seconds (got "${pad}")`,
    );
  }

  const lutKey = String(lut || 'none').toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(LUT_FILTERS, lutKey)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown --lut "${lut}" (valid: ${Object.keys(LUT_FILTERS).join(', ')})`,
    );
  }

  const styleKey = String(style || 'hormozi').toLowerCase();
  if (!SUB_STYLES.has(styleKey)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --style "${style}" (valid: hormozi, karaoke, editorial, clean)`,
    );
  }

  const targetLufs = validateTargetLufs(lufs);

  const parsedStart = Number(start ?? 0);
  const parsedEnd = end === null || end === undefined ? null : Number(end);
  if (!Number.isFinite(parsedStart) || parsedStart < 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--start must be a finite number >= 0');
  }
  if (parsedEnd !== null && (!Number.isFinite(parsedEnd) || parsedEnd <= parsedStart)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--end must be greater than --start');
  }

  const absInput = path.resolve(inputPath);
  if (!fs.existsSync(absInput) || !fs.statSync(absInput).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${inputPath}`);
  }

  const sources = [absInput];
  let absSubs = null;
  if (subsPath) {
    absSubs = path.resolve(String(subsPath));
    if (!fs.existsSync(absSubs) || !fs.statSync(absSubs).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${subsPath}`);
    }
    sources.push(absSubs);
  }

  let absTopMedia = null;
  if (topMediaPath) {
    absTopMedia = path.resolve(String(topMediaPath));
    if (!fs.existsSync(absTopMedia) || !fs.statSync(absTopMedia).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Top media file not found: ${topMediaPath}`);
    }
    sources.push(absTopMedia);
  }

  const absOut = guardNotOverwriteSource(outPath, sources);
  const provPath = `${absOut}.provenance.json`;
  guardNotOverwriteSource(provPath, [...sources, absOut]);

  const info = await probeMedia(absInput);
  if (!info.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video stream: ${inputPath}`);
  }

  const fullDur = Number(Math.max(0.1, info.videoDuration || info.duration || 0).toFixed(3));
  const sliceStart = Math.min(parsedStart, Math.max(0, fullDur - 0.1));
  const sliceEnd = parsedEnd !== null ? Math.min(fullDur, parsedEnd) : fullDur;
  const originalSec = Number(Math.max(0.1, sliceEnd - sliceStart).toFixed(3));
  const hasAudio = Boolean(info.audioStream);

  let silences = [];
  if (hasAudio) {
    const silArgs = ['-hide_banner', '-nostats'];
    if (sliceStart > 0) silArgs.push('-ss', sliceStart.toFixed(3));
    if (parsedEnd !== null) silArgs.push('-t', originalSec.toFixed(3));
    silArgs.push('-i', absInput, '-af', `silencedetect=noise=${parsedNoise}dB:d=${parsedMinSil}`, '-f', 'null', '-');
    const silRes = await runCmd('ffmpeg', silArgs, {
      timeoutMs: 120_000,
      errorCode: ERROR_CODES.RENDER_FAILED,
    });
    silences = parseSilencesWithEof(silRes.stderr, originalSec, parsedMinSil);
  }

  const detectedSpeech = computeSpeechSegments(silences, originalSec, parsedPad);
  const fullSeg = [{ start: 0, end: originalSec, duration: originalSec }];
  const coversWhole =
    detectedSpeech.length === 1 &&
    detectedSpeech[0].start <= 0.02 &&
    detectedSpeech[0].end >= originalSec - 0.02;
  const noSilenceRemoved = silences.length === 0 || detectedSpeech.length === 0 || coversWhole;
  const speechSegments = noSilenceRemoved ? fullSeg : detectedSpeech;
  const renderSegments = applyPunchCadence(speechSegments, modeKey);

  // Shift segment coordinates into source timeline when --start is non-zero
  const srcSegments = renderSegments.map((seg) => ({
    start: Number((sliceStart + seg.start).toFixed(3)),
    end: Number((sliceStart + seg.end).toFixed(3)),
    duration: seg.duration,
  }));

  const expectedDur = Number(
    Math.max(0.1, srcSegments.reduce((acc, s) => acc + s.duration, 0)).toFixed(3),
  );

  let outDurationSec = expectedDur;
  let removedSec = 0;
  let loudnormInfo = {
    applied: false,
    linear: false,
    normalization_type: null,
    target_lufs: targetLufs,
    reason: noLoudnorm ? 'disabled_by_flag' : hasAudio ? 'not_run' : 'no_audio_stream',
  };

  await withSafeTempDir('reels-studio-talking-head', async (tmpDir) => {
    // Stage 1: Extract jump-cut 48kHz stereo PCM audio (with 25ms crossfade on multi-segment cuts)
    const rawWav = path.join(tmpDir, 'audio-raw.wav');
    if (hasAudio) {
      const aGraph = buildAudioExtractGraph(srcSegments, expectedDur);
      const aArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absInput];
      if (aGraph.length > 4096) {
        const aScript = path.join(tmpDir, 'audio-filter.txt');
        fs.writeFileSync(aScript, aGraph, 'utf8');
        aArgs.push('-filter_complex_script', aScript);
      } else {
        aArgs.push('-filter_complex', aGraph);
      }
      aArgs.push('-map', '[aout]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', rawWav);
      await runCmd('ffmpeg', aArgs, { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED });
    } else {
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-t', expectedDur.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo',
          '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
          rawWav,
        ],
        { timeoutMs: 60_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
    }

    // Stage 2: Truthful 2-pass linear loudnorm + alimiter=limit=0.79 (keeps AAC true peak <= -1.0 dBTP)
    let finalWav = rawWav;
    if (!noLoudnorm && hasAudio) {
      const measured = await measureLoudness(rawWav, { targetLufs, truePeak: -1.5, lra: 11 });
      const lnFilter = buildLinearLoudnormFilter(measured, { targetLufs, truePeak: -1.5, lra: 11 });
      if (lnFilter) {
        const normWav = path.join(tmpDir, 'audio-norm.wav');
        const pass2Res = await runCmd(
          'ffmpeg',
          [
            '-y', '-hide_banner', '-nostats',
            '-i', rawWav,
            '-af', `${lnFilter},alimiter=limit=0.79:attack=5:release=50,atrim=0:${expectedDur.toFixed(3)},asetpts=PTS-STARTPTS`,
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
          limiter_applied: true,
        };
        finalWav = normWav;
      } else {
        loudnormInfo = {
          applied: false,
          linear: false,
          normalization_type: null,
          target_lufs: targetLufs,
          reason: 'silent_audio',
        };
      }
    }

    // Stage 3: Build ASS subtitles / hook banner if requested
    const cleanHook = String(hook || '').trim();
    const useSlateHook = modeKey === 'split-top-card' && !absTopMedia && cleanHook.length > 0;
    let assPath = null;
    if (absSubs || cleanHook) {
      const rawCues = absSubs ? parseSrtOrVtt(fs.readFileSync(absSubs, 'utf8')) : [];
      const remappedCues = rawCues.length > 0 ? remapCuesToSegments(rawCues, srcSegments) : [];
      const effectiveCues = remappedCues.length > 0 ? remappedCues : rawCues;
      let assText = buildAssContent(effectiveCues, {
        width: 1080,
        height: 1920,
        style: styleKey,
        position: modeKey === 'split-top-card' ? 'center_seam' : 'bottom_safe',
        title: useSlateHook ? '' : cleanHook,
        titleDuration: expectedDur,
      });
      if (useSlateHook) {
        assText = injectTopCardHookAss(assText, cleanHook, expectedDur);
      }
      assPath = path.join(tmpDir, 'talking-head.ass');
      fs.writeFileSync(assPath, assText, 'utf8');
    }

    // Stage 4: Single-pass video compose (punch / split-top-card / pip) + LUT + ASS + mux
    const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absInput, '-i', finalWav];
    let topMediaInputIdx = null;
    if (absTopMedia && (modeKey === 'split-top-card' || modeKey === 'pip')) {
      topMediaInputIdx = 2;
      if (IMAGE_EXT_RE.test(absTopMedia)) {
        ffArgs.push('-loop', '1', '-t', expectedDur.toFixed(3), '-i', absTopMedia);
      } else {
        ffArgs.push('-stream_loop', '-1', '-i', absTopMedia);
      }
    }

    const vParts = [];
    let curV = '';

    if (modeKey === 'punch') {
      const segLabels = [];
      for (let i = 0; i < srcSegments.length; i++) {
        const s = srcSegments[i].start.toFixed(3);
        const e = srcSegments[i].end.toFixed(3);
        const z = i % 2 === 1 ? parsedZoom : 1.0;
        const sw = Math.max(1080, Math.round((1080 * z) / 2) * 2);
        const sh = Math.max(1920, Math.round((1920 * z) / 2) * 2);
        vParts.push(
          `[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS,fps=30,scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[v${i}]`,
        );
        segLabels.push(`[v${i}]`);
      }
      if (segLabels.length === 1) {
        curV = 'v0';
      } else {
        vParts.push(`${segLabels.join('')}concat=n=${segLabels.length}:v=1:a=0[v_punch]`);
        curV = 'v_punch';
      }
    } else {
      // Build jump-cut speaker stream first for split-top-card or pip
      let speakerStream = 'v_spk';
      if (srcSegments.length === 1) {
        const s = srcSegments[0].start.toFixed(3);
        const e = srcSegments[0].end.toFixed(3);
        vParts.push(`[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS,fps=30[v_spk]`);
      } else {
        const segLabels = [];
        for (let i = 0; i < srcSegments.length; i++) {
          const s = srcSegments[i].start.toFixed(3);
          const e = srcSegments[i].end.toFixed(3);
          vParts.push(`[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS,fps=30[vs${i}]`);
          segLabels.push(`[vs${i}]`);
        }
        vParts.push(`${segLabels.join('')}concat=n=${segLabels.length}:v=1:a=0[v_spk]`);
      }

      if (modeKey === 'split-top-card') {
        // 55/45 layout: top 1080x1056, bottom 1080x864
        if (topMediaInputIdx !== null) {
          vParts.push(
            `[${topMediaInputIdx}:v]fps=30,scale=1080:1056:force_original_aspect_ratio=increase,crop=1080:1056,setsar=1,trim=0:${expectedDur.toFixed(3)},setpts=PTS-STARTPTS[top_panel]`,
          );
        } else {
          vParts.push(
            `color=c=0x0f172a:s=1080x1056:r=30:d=${expectedDur.toFixed(3)},drawbox=x=48:y=160:w=984:h=760:color=0x1e293b@0.92:t=fill,drawbox=x=48:y=160:w=984:h=6:color=0x38bdf8@1.0:t=fill,setsar=1[top_panel]`,
          );
        }
        vParts.push(
          `[${speakerStream}]scale=1080:864:force_original_aspect_ratio=increase,crop=1080:864,setsar=1[bot_spk]`,
        );
        vParts.push(
          `[top_panel][bot_spk]vstack=inputs=2,drawbox=x=0:y=1054:w=1080:h=4:color=0x38bdf8@0.95:t=fill[v_split]`,
        );
        curV = 'v_split';
      } else {
        // pip: 1080x1920 background + bottom-right 360x480 speaker overlay
        if (topMediaInputIdx !== null) {
          vParts.push(
            `[${topMediaInputIdx}:v]fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,trim=0:${expectedDur.toFixed(3)},setpts=PTS-STARTPTS[pip_bg]`,
          );
          vParts.push(
            `[${speakerStream}]scale=360:480:force_original_aspect_ratio=increase,crop=360:480,drawbox=x=0:y=0:w=360:h=480:color=0x38bdf8@0.95:t=4,setsar=1[pip_fg]`,
          );
        } else {
          vParts.push(`[${speakerStream}]split=2[spk_bg_in][spk_fg_in]`);
          vParts.push(
            `[spk_bg_in]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=18:2,eq=brightness=-0.12:saturation=0.85,setsar=1[pip_bg]`,
          );
          vParts.push(
            `[spk_fg_in]scale=360:480:force_original_aspect_ratio=increase,crop=360:480,drawbox=x=0:y=0:w=360:h=480:color=0x38bdf8@0.95:t=4,setsar=1[pip_fg]`,
          );
        }
        vParts.push(`[pip_bg][pip_fg]overlay=x=672:y=1240:shortest=1[v_pip]`);
        curV = 'v_pip';
      }
    }

    const lutExpr = LUT_FILTERS[lutKey];
    if (lutExpr) {
      vParts.push(`[${curV}]${lutExpr}[v_lut]`);
      curV = 'v_lut';
    }

    if (assPath) {
      appendSubtitleBurnFilter({
        assPath,
        escapeFilterPath: escapeFfmpegFilterPath,
        ffArgs,
        vFilters: vParts,
        curV,
        outTag: 'v_ass',
        width: 1080,
        height: 1920,
        duration: expectedDur,
        tmpDir,
      });
      curV = 'v_ass';
    }

    vParts.push(`[${curV}]format=yuv420p[v_final]`);
    const vGraph = vParts.join(';');

    if (vGraph.length > 4096) {
      const vScript = path.join(tmpDir, 'video-filter.txt');
      fs.writeFileSync(vScript, vGraph, 'utf8');
      ffArgs.push('-filter_complex_script', vScript);
    } else {
      ffArgs.push('-filter_complex', vGraph);
    }

    const tmpOut = path.join(tmpDir, 'talking-head.mp4');
    ffArgs.push(
      '-map', '[v_final]',
      '-map', '1:a:0',
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      '-movflags', '+faststart',
      '-t', expectedDur.toFixed(3),
      tmpOut,
    );

    await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000, errorCode: ERROR_CODES.RENDER_FAILED });

    if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'talking-head failed to produce a valid MP4');
    }

    const outInfo = await probeMedia(tmpOut);
    outDurationSec = Number((outInfo.videoDuration || outInfo.duration || expectedDur).toFixed(3));
    removedSec = noSilenceRemoved ? 0 : Number(Math.max(0, originalSec - outDurationSec).toFixed(3));

    const tmpProv = stageProvenance(tmpDir, {
      command: 'talking-head',
      outPath: absOut,
      tmpOut,
      sources,
      settings: {
        mode: modeKey,
        punch_zoom: parsedZoom,
        noise_db: parsedNoise,
        min_silence: parsedMinSil,
        pad: parsedPad,
        lut: lutKey,
        style: styleKey,
        segments_count: renderSegments.length,
        removed_sec: removedSec,
        width: 1080,
        height: 1920,
        duration_sec: outDurationSec,
        loudnorm: loudnormInfo,
      },
    });

    publishTransaction([
      { stagedPath: tmpOut, destPath: absOut, sources: [...sources, provPath] },
      { stagedPath: tmpProv, destPath: provPath, sources: [...sources, absOut] },
    ]);
  });

  return {
    ok: true,
    command: 'talking-head',
    out: absOut,
    provenance: provPath,
    mode: modeKey,
    punch_zoom: parsedZoom,
    lut: lutKey,
    segments_count: renderSegments.length,
    removed_sec: removedSec,
    width: 1080,
    height: 1920,
    duration_sec: outDurationSec,
    loudnorm: loudnormInfo,
    watermark: false,
  };
}

export default {
  name: 'talking-head',
  version: '2.4.0',
  provides: ['talking-head'],
  needs: ['video', 'postprod'],

  register(api) {
    api.registerService('talking-head', {
      LUT_FILTERS,
      applyPunchCadence,
      runTalkingHead,
    });

    api.registerCommand({
      name: 'talking-head',
      summary: 'Vertical 9:16 talking-head editor: silence jump-cut, alternating punch zoom, split-top-card, PiP, SDR LUTs & -14 LUFS',
      usage: 'reels-studio talking-head <input> --out <out.mp4> [--mode punch|split-top-card|pip] [--punch-zoom 1.12] [--noise -35] [--min-silence 0.35] [--pad 0.10] [--lut none|cinema|warm|teal-orange|crisp] [--subs sub.srt] [--style hormozi|karaoke|editorial|clean] [--hook "HOOK TEXT"] [--top-media card.png|broll.mp4] [--lufs -14] [--no-loudnorm]',
      async run({ args, flags }) {
        return runTalkingHead({
          inputPath: args[0],
          outPath: flags.out ? String(flags.out) : '',
          mode: flags.mode ? String(flags.mode) : 'punch',
          punchZoom: flags['punch-zoom'] ?? 1.12,
          noise: flags.noise ?? flags['noise-db'] ?? -35,
          minSilence: flags['min-silence'] ?? 0.35,
          pad: flags.pad ?? 0.10,
          lut: flags.lut ? String(flags.lut) : 'none',
          subsPath: flags.subs ? String(flags.subs) : null,
          style: flags.style ? String(flags.style) : 'hormozi',
          hook: flags.hook ? String(flags.hook) : '',
          topMediaPath: flags['top-media'] ? String(flags['top-media']) : null,
          lufs: flags.lufs ?? DEFAULT_TARGET_LUFS,
          noLoudnorm: Boolean(flags['no-loudnorm']),
          start: flags.start ?? 0,
          end: flags.end ?? null,
          watermark: flags.watermark ?? false,
        });
      },
    });
  },
};
