// Reels Studio v2.4 — Livestream Clipper Module: highlight-peaks, split-gta, atomize

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishTransaction,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { parseSrtOrVtt } from './speech.mjs';
import { appendSubtitleBurnFilter } from '../core/subtitle-burner.mjs';
import {
  DEFAULT_TARGET_LUFS,
  applyPass2Loudnorm,
  buildAssContent,
  escapeFfmpegFilterPath,
  measureLoudness,
  probeMedia,
  validateTargetLufs,
} from './video.mjs';

const RATIOS = Object.freeze({
  '50/50': { topH: 960, botH: 960 },
  '55/45': { topH: 1056, botH: 864 },
});

const TOP_CROPS = new Set(['center', 'facecam-tl', 'facecam-tr', 'facecam-bl', 'facecam-br']);
const SUB_STYLES = new Set(['hormozi', 'karaoke', 'editorial', 'clean']);
const ATOMIZE_LAYOUTS = new Set(['gta', 'podcast-2face', 'talking-head']);
const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp|bmp)$/i;

function parseSilenceIntervals(stderrText, totalDuration) {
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
          mid: Number(((start + end) / 2).toFixed(3)),
        });
      }
      curStart = null;
    }
  }

  if (curStart !== null && maxDur > curStart + 0.05) {
    silences.push({
      start: Number(curStart.toFixed(3)),
      end: Number(maxDur.toFixed(3)),
      mid: Number(((curStart + maxDur) / 2).toFixed(3)),
    });
  }
  return silences;
}

function parseRmsTimeline(outputText) {
  const frames = [];
  let curTime = 0;
  for (const line of String(outputText || '').split(/\r?\n/)) {
    const tMatch = line.match(/pts_time:\s*([0-9.+-]+)/);
    if (tMatch) {
      const t = Number.parseFloat(tMatch[1]);
      curTime = Number.isFinite(t) ? Math.max(0, t) : curTime;
      continue;
    }
    const rmsMatch = line.match(/lavfi\.astats\.Overall\.RMS_level=([^\s]+)/);
    if (rmsMatch) {
      const raw = rmsMatch[1].trim().toLowerCase();
      let db = -90;
      if (raw !== '-inf' && raw !== 'nan') {
        const val = Number.parseFloat(raw);
        if (Number.isFinite(val)) {
          db = Math.max(-90, Math.min(0, val));
        }
      }
      frames.push({ time: Number(curTime.toFixed(3)), db });
    }
  }
  return frames;
}

function computeWindowEnergyDb(frames, start, end) {
  let sumPow = 0;
  let count = 0;
  for (const f of frames) {
    if (f.time >= start - 0.001 && f.time < end + 0.001) {
      sumPow += Math.pow(10, f.db / 10);
      count++;
    }
  }
  if (count === 0) return -90;
  const meanPow = sumPow / count;
  if (meanPow <= 1e-10) return -90;
  return Number(Math.max(-90, Math.min(0, 10 * Math.log10(meanPow))).toFixed(2));
}

function snapBoundary(targetSec, silenceMids, maxDelta = 2.0) {
  let best = null;
  let bestDist = maxDelta + 0.001;
  for (const mid of silenceMids) {
    const dist = Math.abs(mid - targetSec);
    if (dist <= maxDelta && dist < bestDist) {
      bestDist = dist;
      best = mid;
    }
  }
  return best;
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

export async function runHighlightPeaks({
  inputPath,
  top = 3,
  clipSec = 30,
  minSec = 8,
  noise = -35,
  outPath = null,
}) {
  if (!inputPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input media file is required');
  }

  const parsedTop = Number.parseInt(String(top), 10);
  if (!Number.isFinite(parsedTop) || String(top).trim() !== String(parsedTop) || parsedTop < 1 || parsedTop > 20) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--top must be an integer within [1, 20] (got "${top}")`);
  }

  const parsedClipSec = Number(clipSec);
  if (!Number.isFinite(parsedClipSec) || parsedClipSec < 1 || parsedClipSec > 600) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--clip-sec must be within [1, 600] (got "${clipSec}")`);
  }

  const parsedMinSec = Number(minSec);
  if (!Number.isFinite(parsedMinSec) || parsedMinSec < 1 || parsedMinSec > 300) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--min-sec must be within [1, 300] (got "${minSec}")`);
  }

  const parsedNoise = Number(noise);
  if (!Number.isFinite(parsedNoise) || parsedNoise < -80 || parsedNoise > -5) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--noise must be within [-80, -5] dB (got "${noise}")`);
  }

  const absInput = path.resolve(inputPath);
  if (!fs.existsSync(absInput) || !fs.statSync(absInput).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file not found: ${inputPath}`);
  }

  const absOut = outPath ? guardNotOverwriteSource(outPath, [absInput]) : null;

  const info = await probeMedia(absInput);
  if (!info.videoStream && !info.audioStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video or audio stream: ${inputPath}`);
  }

  const durationSec = Number(Math.max(0.1, info.videoDuration || info.duration || info.audioDuration || 0).toFixed(3));
  const hasAudio = Boolean(info.audioStream);

  let rmsFrames = [];
  let silences = [];

  if (hasAudio) {
    const [rmsRes, silRes] = await Promise.all([
      runCmd(
        'ffmpeg',
        [
          '-hide_banner', '-nostats', '-loglevel', 'error',
          '-i', absInput,
          '-vn',
          '-af', 'aresample=16000,asetnsamples=n=8000:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-',
          '-f', 'null', '-',
        ],
        { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
      ),
      runCmd(
        'ffmpeg',
        [
          '-hide_banner', '-nostats',
          '-i', absInput,
          '-vn',
          '-af', `silencedetect=noise=${parsedNoise}dB:d=0.3`,
          '-f', 'null', '-',
        ],
        { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
      ),
    ]);

    rmsFrames = parseRmsTimeline(`${rmsRes.stdout}\n${rmsRes.stderr}`);
    silences = parseSilenceIntervals(silRes.stderr, durationSec);
  }

  const silenceMids = silences.map((s) => s.mid);
  const clampedMinSec = Math.min(durationSec, Math.min(parsedMinSec, parsedClipSec));
  let selected = [];

  if (durationSec <= parsedClipSec + 0.05) {
    const energyDb = computeWindowEnergyDb(rmsFrames, 0, durationSec);
    selected.push({
      rank: 1,
      start: 0,
      end: durationSec,
      duration: durationSec,
      energy_db: energyDb,
      snapped: false,
    });
  } else {
    const winLen = Math.min(durationSec, Math.max(clampedMinSec, parsedClipSec));
    const stepSec = durationSec > 600 ? 1.0 : 0.5;
    const candidates = [];

    for (let s = 0; s + winLen <= durationSec + 0.001; s += stepSec) {
      const start = Number(s.toFixed(3));
      const end = Number(Math.min(durationSec, s + winLen).toFixed(3));
      const energyDb = computeWindowEnergyDb(rmsFrames, start, end);
      candidates.push({ start, end, energy_db: energyDb });
    }

    // Ensure tail window is considered
    const tailStart = Number(Math.max(0, durationSec - winLen).toFixed(3));
    if (candidates.length === 0 || candidates[candidates.length - 1].start < tailStart - 0.05) {
      candidates.push({
        start: tailStart,
        end: durationSec,
        energy_db: computeWindowEnergyDb(rmsFrames, tailStart, durationSec),
      });
    }

    candidates.sort((a, b) => (b.energy_db - a.energy_db) || (a.start - b.start));

    const overlapsAny = (s, e, list) =>
      list.some((item) => Math.min(e, item.end) - Math.max(s, item.start) > 0.05);

    const chosen = [];
    for (const cand of candidates) {
      if (chosen.length >= parsedTop) break;
      if (overlapsAny(cand.start, cand.end, chosen)) continue;

      let finalStart = cand.start;
      let finalEnd = cand.end;
      let snapped = false;

      if (silenceMids.length > 0) {
        const snapStart = snapBoundary(cand.start, silenceMids, 2.0);
        if (snapStart !== null && snapStart >= 0 && finalEnd - snapStart >= clampedMinSec && !overlapsAny(snapStart, finalEnd, chosen)) {
          finalStart = Number(snapStart.toFixed(3));
          snapped = true;
        }
        const snapEnd = snapBoundary(cand.end, silenceMids, 2.0);
        if (snapEnd !== null && snapEnd <= durationSec && snapEnd - finalStart >= clampedMinSec && !overlapsAny(finalStart, snapEnd, chosen)) {
          finalEnd = Number(snapEnd.toFixed(3));
          snapped = true;
        }
      }

      const finalDur = Number((finalEnd - finalStart).toFixed(3));
      const finalEnergy = computeWindowEnergyDb(rmsFrames, finalStart, finalEnd);
      chosen.push({
        start: finalStart,
        end: finalEnd,
        duration: finalDur,
        energy_db: finalEnergy,
        snapped,
      });
    }

    chosen.sort((a, b) => (b.energy_db - a.energy_db) || (a.start - b.start));
    selected = chosen.map((c, idx) => ({ rank: idx + 1, ...c }));
  }

  const payload = {
    ok: true,
    command: 'highlight-peaks',
    source: absInput,
    duration_sec: durationSec,
    clip_sec: parsedClipSec,
    clips: selected,
  };

  if (absOut) {
    safeWriteText(absOut, `${JSON.stringify(payload, null, 2)}\n`, { sources: [absInput] });
    payload.out = absOut;
  }

  return payload;
}

function buildTopCropFilter(topCrop, topH) {
  switch (topCrop) {
    case 'facecam-tl':
      return `crop=trunc(iw*0.35/2)*2:trunc(ih*0.40/2)*2:0:0,scale=1080:${topH}:force_original_aspect_ratio=increase,crop=1080:${topH},setsar=1`;
    case 'facecam-tr':
      return `crop=trunc(iw*0.35/2)*2:trunc(ih*0.40/2)*2:iw-trunc(iw*0.35/2)*2:0,scale=1080:${topH}:force_original_aspect_ratio=increase,crop=1080:${topH},setsar=1`;
    case 'facecam-bl':
      return `crop=trunc(iw*0.35/2)*2:trunc(ih*0.40/2)*2:0:ih-trunc(ih*0.40/2)*2,scale=1080:${topH}:force_original_aspect_ratio=increase,crop=1080:${topH},setsar=1`;
    case 'facecam-br':
      return `crop=trunc(iw*0.35/2)*2:trunc(ih*0.40/2)*2:iw-trunc(iw*0.35/2)*2:ih-trunc(ih*0.40/2)*2,scale=1080:${topH}:force_original_aspect_ratio=increase,crop=1080:${topH},setsar=1`;
    default:
      return `scale=1080:${topH}:force_original_aspect_ratio=increase,crop=1080:${topH},setsar=1`;
  }
}

export async function runSplitGta({
  inputPath,
  outPath,
  bottomPath = null,
  start = 0,
  end = null,
  ratio = '50/50',
  topCrop = 'center',
  subsPath = null,
  style = 'hormozi',
  title = '',
  lufs = DEFAULT_TARGET_LUFS,
  noLoudnorm = false,
  watermark = false,
}) {
  if (watermark !== undefined && watermark !== false && watermark !== null && String(watermark).toLowerCase() !== 'false') {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Watermarking is permanently disabled in Reels Studio (watermark: true is rejected).',
      { exitCode: 2 },
    );
  }

  if (!inputPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
  }
  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');
  }

  const ratioKey = String(ratio || '50/50');
  const dims = RATIOS[ratioKey];
  if (!dims) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --ratio "${ratio}" (valid: 50/50, 55/45)`);
  }

  const cropKey = String(topCrop || 'center').toLowerCase();
  if (!TOP_CROPS.has(cropKey)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --top-crop "${topCrop}" (valid: center, facecam-tl, facecam-tr, facecam-bl, facecam-br)`,
    );
  }

  const styleKey = String(style || 'hormozi').toLowerCase();
  if (!SUB_STYLES.has(styleKey)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --style "${style}" (valid: hormozi, karaoke, editorial, clean)`,
    );
  }

  const parsedStart = Number(start ?? 0);
  const parsedEnd = end === null || end === undefined ? null : Number(end);
  if (!Number.isFinite(parsedStart) || parsedStart < 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--start must be a finite number >= 0');
  }
  if (parsedEnd !== null && (!Number.isFinite(parsedEnd) || parsedEnd <= parsedStart)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--end must be greater than --start');
  }

  const targetLufs = validateTargetLufs(lufs);

  const absInput = path.resolve(inputPath);
  if (!fs.existsSync(absInput) || !fs.statSync(absInput).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${inputPath}`);
  }

  const sources = [absInput];
  let absBottom = null;
  if (bottomPath) {
    absBottom = path.resolve(String(bottomPath));
    if (!fs.existsSync(absBottom) || !fs.statSync(absBottom).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Bottom media file not found: ${bottomPath}`);
    }
    sources.push(absBottom);
  }

  let absSubs = null;
  if (subsPath) {
    absSubs = path.resolve(String(subsPath));
    if (!fs.existsSync(absSubs) || !fs.statSync(absSubs).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${subsPath}`);
    }
    sources.push(absSubs);
  }

  const absOut = guardNotOverwriteSource(outPath, sources);
  const provPath = `${absOut}.provenance.json`;
  guardNotOverwriteSource(provPath, [...sources, absOut]);

  const info = await probeMedia(absInput);
  if (!info.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video stream: ${inputPath}`);
  }

  const fullDur = Math.max(0.2, info.videoDuration || info.duration || 1);
  const sliceStart = Math.min(parsedStart, Math.max(0, fullDur - 0.1));
  const sliceEnd = parsedEnd !== null ? Math.min(fullDur, parsedEnd) : fullDur;
  const clipDur = Number(Math.max(0.1, sliceEnd - sliceStart).toFixed(3));
  const hasAudio = Boolean(info.audioStream);

  let outDurationSec = clipDur;
  let loudnormInfo = {
    applied: false,
    linear: false,
    normalization_type: null,
    target_lufs: targetLufs,
    reason: noLoudnorm ? 'disabled_by_flag' : hasAudio ? 'not_run' : 'no_audio_stream',
  };

  await withSafeTempDir('reels-studio-split-gta', async (tmpDir) => {
    // Stage 1: Extract audio slice -> 48kHz stereo PCM WAV
    const rawWav = path.join(tmpDir, 'audio-raw.wav');
    if (hasAudio) {
      const aArgs = ['-y', '-hide_banner', '-loglevel', 'error'];
      if (sliceStart > 0) aArgs.push('-ss', sliceStart.toFixed(3));
      aArgs.push('-t', clipDur.toFixed(3), '-i', absInput);
      aArgs.push(
        '-vn',
        '-af', `aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${clipDur.toFixed(3)},atrim=0:${clipDur.toFixed(3)},asetpts=PTS-STARTPTS`,
        '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
        rawWav,
      );
      await runCmd('ffmpeg', aArgs, { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED });
    } else {
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-t', clipDur.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo',
          '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
          rawWav,
        ],
        { timeoutMs: 60_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
    }

    // Stage 2: Truthful 2-pass linear -14 LUFS loudnorm
    let finalWav = rawWav;
    if (!noLoudnorm && hasAudio) {
      const measured = await measureLoudness(rawWav, { targetLufs, truePeak: -1.5, lra: 11 });
      const normWav = path.join(tmpDir, 'audio-norm.wav');
      loudnormInfo = await applyPass2Loudnorm(rawWav, normWav, clipDur, measured, {
        targetLufs,
        truePeak: -1.5,
        lra: 11,
      });
      if (loudnormInfo.applied) {
        finalWav = normWav;
      }
    }

    // Stage 3: Build ASS subtitles + title banner if provided
    let assPath = null;
    const cleanTitle = String(title || '').trim();
    if (absSubs || cleanTitle) {
      let cues = absSubs ? parseSrtOrVtt(fs.readFileSync(absSubs, 'utf8')) : [];
      if (sliceStart > 0 && cues.length > 0) {
        cues = cues
          .map((c) => ({ ...c, start: Math.max(0, c.start - sliceStart), end: c.end - sliceStart }))
          .filter((c) => c.end > 0 && c.start < clipDur);
      }
      const assText = buildAssContent(cues, {
        width: 1080,
        height: 1920,
        style: styleKey,
        position: 'center_seam',
        title: cleanTitle,
        titleDuration: clipDur,
      });
      assPath = path.join(tmpDir, 'split-gta.ass');
      fs.writeFileSync(assPath, assText, 'utf8');
    }

    // Stage 4: Build 1080x1920 vstack filtergraph (top = source/facecam, bottom = looped gameplay or procedural gradients)
    const runRender = async (useProceduralFallback) => {
      const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error'];
      if (sliceStart > 0) ffArgs.push('-ss', sliceStart.toFixed(3));
      ffArgs.push('-t', clipDur.toFixed(3), '-i', absInput);
      ffArgs.push('-i', finalWav);

      const vFilters = [];
      vFilters.push(`[0:v]fps=30,${buildTopCropFilter(cropKey, dims.topH)}[top_vid]`);

      if (absBottom) {
        if (IMAGE_EXT_RE.test(absBottom)) {
          ffArgs.push('-loop', '1', '-t', clipDur.toFixed(3), '-i', absBottom);
        } else {
          ffArgs.push('-stream_loop', '-1', '-i', absBottom);
        }
        vFilters.push(
          `[2:v]fps=30,scale=1080:${dims.botH}:force_original_aspect_ratio=increase,crop=1080:${dims.botH},setsar=1,trim=0:${clipDur.toFixed(3)},setpts=PTS-STARTPTS[bot_vid]`,
        );
      } else if (!useProceduralFallback) {
        vFilters.push(
          `gradients=s=1080x${dims.botH}:r=30:c0=0x0f172a:c1=0x1d4ed8:c2=0x0ea5e9:c3=0x312e81:n=4:type=spiral:speed=0.06:d=${clipDur.toFixed(3)},setsar=1[bot_vid]`,
        );
      } else {
        // Universal fallback compatible with older FFmpeg builds without gradients filter
        vFilters.push(
          `color=c=0x0f172a:s=1080x${dims.botH}:r=30:d=${clipDur.toFixed(3)},drawbox=x=0:y=0:w=1080:h=${Math.round(dims.botH / 2)}:color=0x1e3a8a@0.55:t=fill,setsar=1[bot_vid]`,
        );
      }

      vFilters.push(
        `[top_vid][bot_vid]vstack=inputs=2,drawbox=x=0:y=${dims.topH - 2}:w=1080:h=4:color=white@0.85:t=fill,fps=30[v_stack]`,
      );

      let curV = 'v_stack';
      if (assPath) {
        appendSubtitleBurnFilter({
          assPath,
          escapeFilterPath: escapeFfmpegFilterPath,
          ffArgs,
          vFilters,
          curV,
          outTag: 'v_sub',
          width: 1080,
          height: 1920,
          duration: clipDur,
          tmpDir,
        });
        curV = 'v_sub';
      }
      vFilters.push(`[${curV}]format=yuv420p[v_final]`);

      const tmpOut = path.join(tmpDir, 'split-gta.mp4');
      ffArgs.push(
        '-filter_complex', vFilters.join(';'),
        '-map', '[v_final]',
        '-map', '1:a:0',
        '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
        '-movflags', '+faststart',
        '-t', clipDur.toFixed(3),
        tmpOut,
      );

      const res = await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000, allowFail: !absBottom && !useProceduralFallback });
      return { res, tmpOut };
    };

    let { res, tmpOut } = await runRender(false);
    if (!res.ok && !absBottom) {
      ({ res, tmpOut } = await runRender(true));
    }
    if (!res.ok || !fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `split-gta failed to render output: ${res.stderr || ''}`);
    }

    const outInfo = await probeMedia(tmpOut);
    outDurationSec = Number((outInfo.videoDuration || outInfo.duration || clipDur).toFixed(3));

    const tmpProv = stageProvenance(tmpDir, {
      command: 'split-gta',
      outPath: absOut,
      tmpOut,
      sources,
      settings: {
        ratio: ratioKey,
        top_crop: cropKey,
        bottom_source: absBottom || 'procedural',
        start: sliceStart,
        end: sliceEnd,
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
    command: 'split-gta',
    out: absOut,
    provenance: provPath,
    ratio: ratioKey,
    top_crop: cropKey,
    bottom_source: absBottom || 'procedural',
    width: 1080,
    height: 1920,
    duration_sec: outDurationSec,
    loudnorm: loudnormInfo,
    watermark: false,
  };
}

export async function runAtomize({
  kernel,
  inputPath,
  outDirPath,
  top = 3,
  clipSec = 20,
  bottomPath = null,
  layout = 'gta',
  ratio = '50/50',
  noLoudnorm = false,
  watermark = false,
}) {
  if (watermark !== undefined && watermark !== false && watermark !== null && String(watermark).toLowerCase() !== 'false') {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Watermarking is permanently disabled in Reels Studio (watermark: true is rejected).',
      { exitCode: 2 },
    );
  }

  if (!inputPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
  }
  if (!outDirPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out-dir <dir> is required');
  }

  const layoutKey = String(layout || 'gta').toLowerCase();
  if (!ATOMIZE_LAYOUTS.has(layoutKey)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --layout "${layout}" (valid: gta, podcast-2face, talking-head)`,
    );
  }

  const ratioKey = String(ratio || '50/50');
  if (!RATIOS[ratioKey]) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --ratio "${ratio}" (valid: 50/50, 55/45)`);
  }

  const absInput = path.resolve(inputPath);
  if (!fs.existsSync(absInput) || !fs.statSync(absInput).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${inputPath}`);
  }

  const sources = [absInput];
  let absBottom = null;
  if (bottomPath) {
    absBottom = path.resolve(String(bottomPath));
    if (!fs.existsSync(absBottom) || !fs.statSync(absBottom).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Bottom media file not found: ${bottomPath}`);
    }
    sources.push(absBottom);
  }

  const outDir = ensureDirSafe(outDirPath);
  const peaksRes = await runHighlightPeaks({
    inputPath: absInput,
    top,
    clipSec,
    minSec: Math.min(8, Number(clipSec) || 8),
  });

  const renderedClips = [];
  for (let i = 0; i < peaksRes.clips.length; i++) {
    const peak = peaksRes.clips[i];
    const clipName = `short-${String(i + 1).padStart(2, '0')}.mp4`;
    const clipOut = ensureContainedNonSymlink(clipName, outDir);
    guardNotOverwriteSource(clipOut, sources);

    let renderRes;
    if (layoutKey === 'gta') {
      renderRes = await runSplitGta({
        inputPath: absInput,
        outPath: clipOut,
        bottomPath: absBottom,
        start: peak.start,
        end: peak.end,
        ratio: ratioKey,
        noLoudnorm,
      });
    } else if (layoutKey === 'podcast-2face') {
      const podFlags = {
        out: clipOut,
        start: String(peak.start),
        end: String(peak.end),
        layout: 'split-2face',
      };
      if (noLoudnorm) podFlags['no-loudnorm'] = true;
      renderRes = await kernel.runCommand('split-podcast', [absInput], podFlags);
    } else {
      const thFlags = {
        out: clipOut,
        mode: 'punch',
        start: String(peak.start),
        end: String(peak.end),
      };
      if (noLoudnorm) thFlags['no-loudnorm'] = true;
      renderRes = await kernel.runCommand('talking-head', [absInput], thFlags);
    }

    renderedClips.push({
      rank: peak.rank,
      start: peak.start,
      end: peak.end,
      duration_sec: renderRes.duration_sec ?? renderRes.duration ?? peak.duration,
      energy_db: peak.energy_db,
      snapped: peak.snapped,
      out: renderRes.out,
      provenance: renderRes.provenance || `${clipOut}.provenance.json`,
    });
  }

  const manifestPath = ensureContainedNonSymlink('atomize-manifest.json', outDir);
  guardNotOverwriteSource(manifestPath, sources);
  const manifestObj = {
    reels_studio_version: VERSION,
    license: 'MIT',
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    created_at: new Date().toISOString(),
    source: absInput,
    layout: layoutKey,
    ratio: ratioKey,
    count: renderedClips.length,
    clips: renderedClips,
  };
  safeWriteText(manifestPath, `${JSON.stringify(manifestObj, null, 2)}\n`, {
    rootDir: outDir,
    sources,
  });

  return {
    ok: true,
    command: 'atomize',
    out_dir: outDir,
    layout: layoutKey,
    count: renderedClips.length,
    clips: renderedClips,
    manifest: manifestPath,
  };
}

export default {
  name: 'livestream',
  version: '2.4.0',
  provides: ['livestream'],
  needs: ['video', 'media'],

  register(api) {
    api.registerService('livestream', {
      runHighlightPeaks,
      runSplitGta,
      runAtomize,
    });

    api.registerCommand({
      name: 'highlight-peaks',
      summary: 'Detect top N non-overlapping high-energy audio windows with silence-aware boundary snapping',
      usage: 'reels-studio highlight-peaks <input> [--top 3] [--clip-sec 30] [--min-sec 8] [--noise -35] [--out peaks.json]',
      async run({ args, flags }) {
        return runHighlightPeaks({
          inputPath: args[0],
          top: flags.top ?? 3,
          clipSec: flags['clip-sec'] ?? 30,
          minSec: flags['min-sec'] ?? 8,
          noise: flags.noise ?? -35,
          outPath: flags.out ? String(flags.out) : null,
        });
      },
    });

    api.registerCommand({
      name: 'split-gta',
      summary: 'Build 1080x1920 vertical retention split-screen Shorts (facecam/center top + gameplay or procedural ambient bottom)',
      usage: 'reels-studio split-gta <input> --out <out.mp4> [--bottom gameplay.mp4] [--start 0] [--end <sec>] [--ratio 50/50|55/45] [--top-crop center|facecam-tl|facecam-tr|facecam-bl|facecam-br] [--subs sub.srt] [--style hormozi|karaoke|editorial|clean] [--title "HOOK"] [--lufs -14] [--no-loudnorm]',
      async run({ args, flags }) {
        return runSplitGta({
          inputPath: args[0],
          outPath: flags.out ? String(flags.out) : '',
          bottomPath: flags.bottom ? String(flags.bottom) : null,
          start: flags.start ?? 0,
          end: flags.end ?? null,
          ratio: flags.ratio ? String(flags.ratio) : '50/50',
          topCrop: flags['top-crop'] ? String(flags['top-crop']) : 'center',
          subsPath: flags.subs ? String(flags.subs) : null,
          style: flags.style ? String(flags.style) : 'hormozi',
          title: flags.title ? String(flags.title) : '',
          lufs: flags.lufs ?? DEFAULT_TARGET_LUFS,
          noLoudnorm: Boolean(flags['no-loudnorm']),
          watermark: flags.watermark ?? false,
        });
      },
    });

    api.registerCommand({
      name: 'atomize',
      summary: '1-command Long-to-Shorts factory: detect highlight peaks and render ranked vertical clips + manifest',
      usage: 'reels-studio atomize <input> --out-dir <dir> [--top 3] [--clip-sec 20] [--bottom gameplay.mp4] [--layout gta|podcast-2face|talking-head] [--ratio 50/50] [--no-loudnorm]',
      async run({ kernel, args, flags }) {
        return runAtomize({
          kernel,
          inputPath: args[0],
          outDirPath: flags['out-dir'] ? String(flags['out-dir']) : (flags.out ? String(flags.out) : ''),
          top: flags.top ?? 3,
          clipSec: flags['clip-sec'] ?? 20,
          bottomPath: flags.bottom ? String(flags.bottom) : null,
          layout: flags.layout ? String(flags.layout) : 'gta',
          ratio: flags.ratio ? String(flags.ratio) : '50/50',
          noLoudnorm: Boolean(flags['no-loudnorm']),
          watermark: flags.watermark ?? false,
        });
      },
    });
  },
};
