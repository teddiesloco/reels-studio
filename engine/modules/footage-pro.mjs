// Reels Studio v3.1 — Real Footage Pro Module
// MIT License | delogo (between(t)), caption-guard, face-track (YuNet/Haar),
// depth-25d (Depth Anything V2 / multi-cue parallax), footage-edit end-to-end pipeline.

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { REPO_ROOT, VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  publishTransaction,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { findPythonWithPackage } from '../core/python-runtime.mjs';
import { appendSubtitleBurnFilter } from '../core/subtitle-burner.mjs';
import { computeSpeechSegments, parseSilencesWithEof } from './postprod.mjs';
import { computeSafeZones } from './scenes.mjs';
import { parseSrtOrVtt } from './speech.mjs';
import { applyPunchCadence, LUT_FILTERS } from './talking-head.mjs';
import {
  buildAssContent,
  buildLinearLoudnormFilter,
  DEFAULT_TARGET_LUFS,
  escapeFfmpegFilterPath,
  measureLoudness,
  probeMedia,
  validateTargetLufs,
} from './video.mjs';

const VISION_SCRIPT = path.join(REPO_ROOT, 'scripts', 'vision-tools.py');
const ASPECT_SIZES = Object.freeze({
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
});
const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp|bmp)$/i;
const SUB_STYLES = new Set(['hormozi', 'karaoke', 'editorial', 'clean']);

function toArray(val) {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

export function parseDelogoBoxSpec(rawSpec) {
  const raw = String(rawSpec || '').trim();
  const m = raw.match(/^(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:@([0-9.]+)-([0-9.]+))?$/);
  if (!m) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --box spec "${raw}" (expected x,y,w,h or x,y,w,h@start-end)`,
    );
  }
  const x = Number.parseInt(m[1], 10);
  const y = Number.parseInt(m[2], 10);
  const w = Number.parseInt(m[3], 10);
  const h = Number.parseInt(m[4], 10);
  const start = m[5] !== undefined ? Number.parseFloat(m[5]) : null;
  const end = m[6] !== undefined ? Number.parseFloat(m[6]) : null;
  if (w < 4 || h < 4) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Delogo box width/height must be >= 4 (got ${w}x${h})`);
  }
  if (start !== null && end !== null && (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid time range @${start}-${end} (end must be > start)`);
  }
  return { x, y, w, h, start, end };
}

function clampBoxToFrame(box, frameW, frameH) {
  // FFmpeg delogo requires at least 1px border inside the video frame
  const x = Math.max(1, Math.min(frameW - 6, box.x));
  const y = Math.max(1, Math.min(frameH - 6, box.y));
  const w = Math.max(4, Math.min(frameW - x - 1, box.w));
  const h = Math.max(4, Math.min(frameH - y - 1, box.h));
  return { ...box, x, y, w, h };
}

export function buildDelogoFilterGraph(boxes, frameW, frameH, mode = 'delogo') {
  const clamped = boxes.map((b) => clampBoxToFrame(b, frameW, frameH));
  if (mode === 'delogo') {
    const chain = clamped.map((b) => {
      const enablePart = b.start !== null && b.end !== null
        ? `:enable='between(t,${b.start.toFixed(3)},${b.end.toFixed(3)})'`
        : '';
      return `delogo=x=${b.x}:y=${b.y}:w=${b.w}:h=${b.h}${enablePart}`;
    });
    return { kind: 'vf', filter: chain.join(','), boxes: clamped };
  }

  // Blur mode via filter_complex crop+boxblur+overlay with optional between(t,...)
  const parts = [];
  let prev = '0:v';
  clamped.forEach((b, idx) => {
    // YUV420p chroma planes are half-res; FFmpeg boxblur requires radius < min(w,h)/4
    const maxSafeR = Math.max(1, Math.floor(Math.min(b.w, b.h) / 4) - 1);
    const lumaR = Math.max(1, Math.min(20, Math.floor(Math.min(b.w, b.h) / 2) - 1));
    const chromaR = Math.max(1, Math.min(20, maxSafeR));
    const enablePart = b.start !== null && b.end !== null
      ? `:enable='between(t,${b.start.toFixed(3)},${b.end.toFixed(3)})'`
      : '';
    parts.push(`[${prev}]split[base${idx}][roi${idx}]`);
    parts.push(`[roi${idx}]crop=${b.w}:${b.h}:${b.x}:${b.y},boxblur=luma_radius=${lumaR}:luma_power=1:chroma_radius=${chromaR}:chroma_power=1[bl${idx}]`);
    const next = idx === clamped.length - 1 ? 'vout' : `ov${idx}`;
    parts.push(`[base${idx}][bl${idx}]overlay=${b.x}:${b.y}${enablePart}[${next}]`);
    prev = next;
  });
  return { kind: 'complex', filter: parts.join(';'), boxes: clamped };
}

function parseJsonLastLine(stdout) {
  const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(lines[i]);
    } catch {}
  }
  return null;
}

function parseTimedMediaSpec(rawSpec) {
  const raw = String(rawSpec || '').trim();
  const atIdx = raw.lastIndexOf('@');
  if (atIdx === -1) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid timed media spec "${raw}" (expected <file>@<start>-<end>)`,
    );
  }
  const filePart = raw.slice(0, atIdx).trim();
  const rangePart = raw.slice(atIdx + 1).trim();
  const m = rangePart.match(/^([0-9.]+)-([0-9.]+)$/);
  if (!m) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid time range "${rangePart}" in "${raw}" (expected @start-end)`,
    );
  }
  const start = Number.parseFloat(m[1]);
  const end = Number.parseFloat(m[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `End time must exceed start time in "${raw}"`);
  }
  const absFile = path.resolve(filePart);
  if (!fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Overlay/B-roll media not found: ${filePart}`);
  }
  return { file: absFile, start, end, duration: Number((end - start).toFixed(3)) };
}

async function measureRegionLumaStats(videoPath, rect, sampleFps = 1) {
  const filter = `fps=${sampleFps},crop=${Math.max(2, rect.w)}:${Math.max(2, rect.h)}:${Math.max(0, rect.x)}:${Math.max(0, rect.y)},signalstats,metadata=print:file=-`;
  const res = await runCmd(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-i', videoPath, '-vf', filter, '-f', 'null', '-'],
    { timeoutMs: 60_000, allowFail: true },
  );
  const yAvgs = [];
  const yMins = [];
  const yMaxs = [];
  const raw = `${res.stdout || ''}\n${res.stderr || ''}`;
  for (const line of raw.split(/\r?\n/)) {
    let m = line.match(/lavfi\.signalstats\.YAVG=([0-9.]+)/);
    if (m) yAvgs.push(Number.parseFloat(m[1]));
    m = line.match(/lavfi\.signalstats\.YMIN=([0-9.]+)/);
    if (m) yMins.push(Number.parseFloat(m[1]));
    m = line.match(/lavfi\.signalstats\.YMAX=([0-9.]+)/);
    if (m) yMaxs.push(Number.parseFloat(m[1]));
  }
  const avg = (arr, fb) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : fb);
  return {
    samples: yAvgs.length,
    y_avg: avg(yAvgs, 128),
    y_min: avg(yMins, 16),
    y_max: avg(yMaxs, 235),
    contrast_span: Number((avg(yMaxs, 235) - avg(yMins, 16)).toFixed(2)),
  };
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

function writeStageProvenance(tmpDir, { command, outPath, tmpOut, sources, settings }) {
  const seen = new Set();
  const srcList = [];
  for (const s of sources || []) {
    if (!s || seen.has(s)) continue;
    seen.add(s);
    const abs = path.resolve(s);
    srcList.push({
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
    sources: srcList,
    settings,
  };
  const tmpProv = path.join(tmpDir, 'provenance.json');
  fs.writeFileSync(tmpProv, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return tmpProv;
}

export default {
  name: 'footage-pro',
  version: '3.1.0',
  provides: ['footage-pro'],
  needs: ['media', 'video', 'speech', 'scenes', 'talking-head', 'tonal-sfx'],

  register(api) {
    api.registerService('footage-pro', {
      parseDelogoBoxSpec,
      buildDelogoFilterGraph,
      ASPECT_SIZES,
    });

    // 1. DELOGO with between(t) time-windowed multi-box removal
    api.registerCommand({
      name: 'delogo',
      summary: 'Remove watermarks/corner logos with time-windowed between(t) FFmpeg delogo or boxblur',
      usage: 'reels-studio delogo <video> --box x,y,w,h[@start-end] [--box ...] [--mode delogo|blur] --out <out.mp4>',
      async run({ args, flags }) {
        const inputArg = args[0] || flags.in || flags.video;
        const outArg = flags.out ? String(flags.out) : '';
        if (!inputArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');

        const absIn = path.resolve(String(inputArg));
        if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Video file not found: ${inputArg}`);
        }
        const absOut = path.resolve(outArg);
        guardNotOverwriteSource(absOut, [absIn]);

        const boxSpecs = toArray(flags.box);
        if (boxSpecs.length === 0) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'At least one --box x,y,w,h[@start-end] is required');
        }
        const parsedBoxes = boxSpecs.map(parseDelogoBoxSpec);
        const mode = String(flags.mode || 'delogo').toLowerCase();
        if (mode !== 'delogo' && mode !== 'blur') {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --mode "${mode}" (valid: delogo, blur)`);
        }

        const info = await probeMedia(absIn);
        if (!info.videoStream || !info.width || !info.height) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'Input media has no video stream');
        }
        const graph = buildDelogoFilterGraph(parsedBoxes, info.width, info.height, mode);

        await withSafeTempDir('reels-studio-delogo', async (tmpDir) => {
          const tmpOut = path.join(tmpDir, 'delogo.mp4');
          const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absIn];
          if (graph.kind === 'vf') {
            ffArgs.push('-vf', graph.filter, '-map', '0:v:0', '-map', '0:a?');
          } else {
            ffArgs.push('-filter_complex', graph.filter, '-map', '[vout]', '-map', '0:a?');
          }
          ffArgs.push(
            '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
            '-c:a', 'copy', '-movflags', '+faststart', tmpOut,
          );
          await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000 });
          const tmpProv = writeStageProvenance(tmpDir, {
            command: 'delogo',
            outPath: absOut,
            tmpOut,
            sources: [absIn],
            settings: { mode, boxes: graph.boxes },
          });
          publishTransaction([
            { stagedPath: tmpOut, destPath: absOut, sources: [absIn] },
            { stagedPath: tmpProv, destPath: `${absOut}.provenance.json`, sources: [absIn, absOut] },
          ]);
        });

        return {
          in: absIn,
          out: absOut,
          mode,
          boxes_applied: graph.boxes.length,
          boxes: graph.boxes,
          filter: graph.filter,
          zero_watermark: ZERO_WATERMARK,
        };
      },
    });

    // 2. CAPTION GUARD (Safe-zone + Contrast + Subtitle Readability Audit + Overlay Contact Sheet)
    api.registerCommand({
      name: 'caption-guard',
      summary: 'Audit burned captions & safe-zones (TikTok/Reels/Shorts contrast, danger-zone & SRT CPS check)',
      usage: 'reels-studio caption-guard <video> [--platform universal|tiktok|reels|shorts] [--subs <file.srt>] [--out-sheet <sheet.jpg>]',
      async run({ args, flags }) {
        const inputArg = args[0] || flags.in || flags.video;
        if (!inputArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
        const absIn = path.resolve(String(inputArg));
        if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Video file not found: ${inputArg}`);
        }

        const platform = String(flags.platform || 'universal').toLowerCase();
        const info = await probeMedia(absIn);
        if (!info.videoStream || !info.width || !info.height) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'Input media has no video stream');
        }
        const W = info.width;
        const H = info.height;
        const zones = computeSafeZones({ width: W, height: H, platform });
        const safe = zones.safe_rect;
        const captionRect = {
          x: safe.x,
          y: Math.max(safe.y, Math.round(H * 0.62)),
          w: Math.max(4, safe.width),
          h: Math.max(4, Math.min(safe.y + safe.height - Math.round(H * 0.62), Math.round(H * 0.18))),
        };
        const bottomDanger = {
          x: Math.round(W * 0.08),
          y: Math.max(0, H - zones.margins.bottom),
          w: Math.round(W * 0.72),
          h: Math.max(4, Math.min(zones.margins.bottom, Math.round(H * 0.18))),
        };

        const sampleFps = info.duration > 12 ? 0.5 : 1.0;
        const [captionStats, bottomStats] = await Promise.all([
          measureRegionLumaStats(absIn, captionRect, sampleFps),
          measureRegionLumaStats(absIn, bottomDanger, sampleFps),
        ]);

        const issues = [];
        const recommendations = [];
        let score = 100;

        if (captionStats.y_avg > 218 && captionStats.contrast_span < 90) {
          score -= 22;
          issues.push({
            severity: 'warn',
            code: 'BRIGHT_CAPTION_BACKDROP',
            message: `Caption zone is very bright (YAVG=${captionStats.y_avg}) with low contrast span (${captionStats.contrast_span}).`,
          });
          recommendations.push('Thêm nền bán trong suốt hoặc viền stroke đen >= 3px quanh phụ đề.');
        }
        if (captionStats.contrast_span < 35) {
          score -= 15;
          issues.push({
            severity: 'warn',
            code: 'LOW_CAPTION_CONTRAST',
            message: `Low luminance dynamic range in caption zone (span=${captionStats.contrast_span}).`,
          });
          recommendations.push('Tăng độ tương phản màu chữ phụ đề so với nền video.');
        }

        let subtitleAudit = null;
        if (flags.subs) {
          const absSubs = path.resolve(String(flags.subs));
          if (!fs.existsSync(absSubs) || !fs.statSync(absSubs).isFile()) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${flags.subs}`);
          }
          const cues = parseSrtOrVtt(fs.readFileSync(absSubs, 'utf8'));
          let longLines = 0;
          let fastCues = 0;
          let overlaps = 0;
          for (let i = 0; i < cues.length; i++) {
            const c = cues[i];
            const dur = Math.max(0.1, c.end - c.start);
            const cps = c.text.length / dur;
            if (c.text.length > 48) longLines++;
            if (cps > 26) fastCues++;
            if (i > 0 && c.start < cues[i - 1].end - 0.02) overlaps++;
          }
          subtitleAudit = { cues_count: cues.length, long_lines: longLines, fast_cues_gt26cps: fastCues, overlaps };
          if (overlaps > 0) {
            score -= 25;
            issues.push({ severity: 'error', code: 'SUBTITLE_OVERLAP', message: `${overlaps} overlapping subtitle cues detected.` });
            recommendations.push('Sửa các mốc thời gian SRT bị chồng nhau để tránh chữ nhảy đè.');
          }
          if (longLines > 0) {
            score -= Math.min(18, longLines * 4);
            issues.push({ severity: 'warn', code: 'SUBTITLE_LINE_TOO_LONG', message: `${longLines} subtitle cues exceed 48 characters.` });
            recommendations.push('Ngắt phụ đề thành cụm 4–7 từ/dòng để hiển thị thoáng trên màn hình dọc.');
          }
          if (fastCues > 0) {
            score -= Math.min(15, fastCues * 3);
            issues.push({ severity: 'warn', code: 'SUBTITLE_TOO_FAST', message: `${fastCues} cues exceed 26 chars/sec reading speed.` });
          }
        }

        let sheetOut = null;
        if (flags['out-sheet']) {
          sheetOut = path.resolve(String(flags['out-sheet']));
          guardNotOverwriteSource(sheetOut, [absIn]);
          await withSafeTempDir('reels-studio-capguard', async (tmpDir) => {
            const tmpSheet = path.join(tmpDir, 'guard-sheet.jpg');
            const tileInterval = Math.max(0.5, info.duration / 6);
            const drawSafe = [
              `drawbox=x=${safe.x}:y=${safe.y}:w=${safe.width}:h=${safe.height}:color=lime@0.65:t=4`,
              `drawbox=x=0:y=${H - zones.margins.bottom}:w=${W}:h=${zones.margins.bottom}:color=red@0.22:t=fill`,
              `drawbox=x=0:y=0:w=${W}:h=${zones.margins.top}:color=red@0.22:t=fill`,
              `fps=1/${tileInterval.toFixed(3)}`,
              `scale=360:-2`,
              `tile=3x2`,
            ].join(',');
            await runCmd(
              'ffmpeg',
              ['-y', '-hide_banner', '-loglevel', 'error', '-i', absIn, '-vf', drawSafe, '-frames:v', '1', '-q:v', '3', tmpSheet],
              { timeoutMs: 60_000 },
            );
            publishStagedFile(tmpSheet, sheetOut, [absIn]);
          });
        }

        score = Math.max(0, Math.min(100, score));
        const hasError = issues.some((i) => i.severity === 'error');
        return {
          video: absIn,
          platform,
          resolution: { width: W, height: H },
          safe_rect: safe,
          caption_zone: captionRect,
          zone_metrics: { caption_zone: captionStats, bottom_danger: bottomStats },
          subtitle_audit: subtitleAudit,
          score,
          pass: !hasError && score >= 75,
          issues,
          recommendations,
          out_sheet: sheetOut,
        };
      },
    });

    // 3. FACE-TRACK AUTO REFRAME (YuNet ONNX / OpenCV Haar smooth trajectory)
    api.registerCommand({
      name: 'face-track',
      summary: 'Auto-reframe footage keeping speaker face centered smoothly (YuNet ONNX / OpenCV Haar)',
      usage: 'reels-studio face-track <video> --out <out.mp4> [--aspect 9:16|4:5|1:1] [--sample-fps 2] [--fps 30]',
      async run({ args, flags }) {
        const inputArg = args[0] || flags.in || flags.video;
        const outArg = flags.out ? String(flags.out) : '';
        if (!inputArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');

        const absIn = path.resolve(String(inputArg));
        if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Video file not found: ${inputArg}`);
        }
        const absOut = path.resolve(outArg);
        guardNotOverwriteSource(absOut, [absIn]);

        const aspect = String(flags.aspect || '9:16');
        const target = ASPECT_SIZES[aspect];
        if (!target) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --aspect "${aspect}" (valid: 9:16, 16:9, 1:1, 4:5)`);
        }

        const pyBin = findPythonWithPackage(['cv2'], ['REELS_STUDIO_VISION_PYTHON']);
        if (!pyBin) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'OpenCV Python runtime (cv2) not found', {
            exitCode: 2,
            hint: 'Install `opencv-python-headless` and set REELS_STUDIO_VISION_PYTHON=/path/to/venv/bin/python.',
          });
        }

        const sampleFps = Number.parseFloat(String(flags['sample-fps'] ?? 2));
        const fps = Number.parseInt(String(flags.fps ?? 30), 10);

        const pyRes = await runCmd(
          pyBin,
          [VISION_SCRIPT, 'face-track', '--video', absIn, '--aspect', aspect, '--sample-fps', String(sampleFps)],
          { timeoutMs: 180_000 },
        );
        const track = parseJsonLastLine(pyRes.stdout);
        if (!track || !track.ok) {
          throw new ReelsStudioError(
            ERROR_CODES.RENDER_FAILED,
            `Face-tracking analysis failed: ${track?.error || pyRes.stderr || 'no JSON output'}`,
          );
        }

        const trackJsonPath = `${absOut}.face-track.json`;
        guardNotOverwriteSource(trackJsonPath, [absIn]);

        const cropFilter = `crop=${track.crop.width}:${track.crop.height}:'${track.ffmpeg_crop_x_expr}':'${track.ffmpeg_crop_y_expr}',scale=${target.width}:${target.height}:flags=lanczos,fps=${fps},setsar=1`;

        await withSafeTempDir('reels-studio-facetrack', async (tmpDir) => {
          const tmpOut = path.join(tmpDir, 'facetrack.mp4');
          const tmpTrack = path.join(tmpDir, 'face-track.json');
          await runCmd(
            'ffmpeg',
            [
              '-y', '-hide_banner', '-loglevel', 'error',
              '-i', absIn,
              '-vf', cropFilter,
              '-map', '0:v:0', '-map', '0:a?',
              '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
              '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
              '-movflags', '+faststart',
              tmpOut,
            ],
            { timeoutMs: 240_000 },
          );
          fs.writeFileSync(tmpTrack, `${JSON.stringify(track, null, 2)}\n`, 'utf8');
          const tmpProv = writeStageProvenance(tmpDir, {
            command: 'face-track',
            outPath: absOut,
            tmpOut,
            sources: [absIn],
            settings: { aspect, detector: track.detector, samples: track.samples_count },
          });
          publishTransaction([
            { stagedPath: tmpOut, destPath: absOut, sources: [absIn] },
            { stagedPath: tmpTrack, destPath: trackJsonPath, sources: [absIn, absOut] },
            { stagedPath: tmpProv, destPath: `${absOut}.provenance.json`, sources: [absIn, absOut] },
          ]);
        });

        return {
          in: absIn,
          out: absOut,
          track_json: trackJsonPath,
          detector: track.detector,
          aspect,
          resolution: target,
          samples_count: track.samples_count,
          faces_detected_samples: track.faces_detected_samples,
          zero_watermark: ZERO_WATERMARK,
        };
      },
    });

    // 4. DEPTH 2.5D PARALLAX FROM STILL IMAGE (Depth Anything V2 ONNX / multi-cue saliency)
    api.registerCommand({
      name: 'depth-25d',
      summary: 'Generate 2.5D parallax motion video from a still image (Depth Anything V2 ONNX or multi-cue depth)',
      usage: 'reels-studio depth-25d <image> --out <out.mp4> [--duration 4] [--fps 30] [--aspect 9:16|16:9|1:1|4:5] [--motion push-parallax|pan-left|orbit-subtle] [--strength 26]',
      async run({ args, flags }) {
        const imgArg = args[0] || flags.image || flags.in;
        const outArg = flags.out ? String(flags.out) : '';
        if (!imgArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input image is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');

        const absImg = path.resolve(String(imgArg));
        if (!fs.existsSync(absImg) || !fs.statSync(absImg).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Image not found: ${imgArg}`);
        }
        const absOut = path.resolve(outArg);
        guardNotOverwriteSource(absOut, [absImg]);

        const aspect = String(flags.aspect || '9:16');
        if (!ASPECT_SIZES[aspect]) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --aspect "${aspect}" (valid: 9:16, 16:9, 1:1, 4:5)`);
        }
        const motion = String(flags.motion || 'push-parallax');
        const duration = Number.parseFloat(String(flags.duration ?? 4.0));
        const fps = Number.parseInt(String(flags.fps ?? 30), 10);
        const strength = Number.parseFloat(String(flags.strength ?? 26));

        const pyBin = findPythonWithPackage(['cv2'], ['REELS_STUDIO_VISION_PYTHON']);
        if (!pyBin) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'OpenCV Python runtime (cv2) not found', {
            exitCode: 2,
            hint: 'Install `opencv-python-headless` and set REELS_STUDIO_VISION_PYTHON=/path/to/venv/bin/python.',
          });
        }

        let meta = null;
        await withSafeTempDir('reels-studio-depth25d', async (tmpDir) => {
          const tmpOut = path.join(tmpDir, 'depth25d.mp4');
          const pyRes = await runCmd(
            pyBin,
            [
              VISION_SCRIPT, 'depth-25d',
              '--image', absImg,
              '--out', tmpOut,
              '--aspect', aspect,
              '--duration', String(duration),
              '--fps', String(fps),
              '--motion', motion,
              '--strength', String(strength),
            ],
            { timeoutMs: 240_000 },
          );
          meta = parseJsonLastLine(pyRes.stdout);
          if (!meta || !meta.ok || !fs.existsSync(tmpOut)) {
            throw new ReelsStudioError(
              ERROR_CODES.RENDER_FAILED,
              `Depth 2.5D render failed: ${meta?.error || pyRes.stderr || 'no output mp4'}`,
            );
          }
          const tmpProv = writeStageProvenance(tmpDir, {
            command: 'depth-25d',
            outPath: absOut,
            tmpOut,
            sources: [absImg],
            settings: { aspect, motion, duration, fps, strength, depth_engine: meta.depth_engine },
          });
          publishTransaction([
            { stagedPath: tmpOut, destPath: absOut, sources: [absImg] },
            { stagedPath: tmpProv, destPath: `${absOut}.provenance.json`, sources: [absImg, absOut] },
          ]);
        });

        return {
          in: absImg,
          out: absOut,
          aspect,
          depth_engine: meta.depth_engine,
          motion: meta.motion,
          width: meta.width,
          height: meta.height,
          fps: meta.fps,
          duration: meta.duration,
          frames: meta.frames,
          zero_watermark: ZERO_WATERMARK,
        };
      },
    });

    // 4b. SUBJECT CUTOUT (rembg u2netp / birefnet-general-lite transparent PNG for 3D Pop-Out)
    api.registerCommand({
      name: 'cutout',
      summary: 'Extract foreground subject to transparent PNG using local rembg (u2netp / birefnet-general-lite)',
      usage: 'reels-studio cutout <image> --out <out.png> [--model u2netp|birefnet-general-lite|u2net_human_seg]',
      async run({ args, flags }) {
        const inArg = args[0] || flags.in || flags.input;
        const outArg = flags.out ? String(flags.out) : '';
        if (!inArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input image is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.png> is required');
        const absIn = path.resolve(String(inArg));
        if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Image not found: ${inArg}`);
        }
        const absOut = path.resolve(outArg);
        guardNotOverwriteSource(absOut, [absIn]);

        const pyBin = findPythonWithPackage(['rembg'], ['REELS_STUDIO_VISION_PYTHON']);
        if (!pyBin) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'rembg Python runtime not found', {
            exitCode: 2,
            hint: 'Install `rembg` and set REELS_STUDIO_VISION_PYTHON=/path/to/venv/bin/python.',
          });
        }
        const model = String(flags.model || 'u2netp');
        const allowDownload = Boolean(flags['allow-download']);
        let meta = null;
        await withSafeTempDir('reels-studio-cutout', async (tmpDir) => {
          const tmpOut = path.join(tmpDir, 'cutout.png');
          const pyArgs = [VISION_SCRIPT, 'cutout', '--input', absIn, '--out', tmpOut, '--model', model];
          if (allowDownload) pyArgs.push('--allow-download');
          const res = await runCmd(pyBin, pyArgs, {
            timeoutMs: 180_000,
          });
          meta = parseJsonLastLine(res.stdout);
          if (!meta || !meta.ok || !fs.existsSync(tmpOut)) {
            throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Cutout failed: ${meta?.error || res.stderr || 'no PNG produced'}`);
          }
          publishStagedFile(tmpOut, absOut, [absIn]);
        });
        return {
          in: absIn,
          out: absOut,
          requested_model: meta.requested_model || model,
          model: meta.model || model,
          fallback_reason: meta.fallback_reason || null,
          width: meta.width,
          height: meta.height,
          zero_watermark: ZERO_WATERMARK,
        };
      },
    });

    // 4c. TEXT-BEHIND-PERSON (Giant headline placed behind the segmented foreground subject!)
    api.registerCommand({
      name: 'text-behind',
      summary: 'Place giant bold typography behind the segmented foreground subject (image or video via local rembg)',
      usage: 'reels-studio text-behind <image|video> --text "HEADLINE" --out <out.png|mp4> [--color #FACC15] [--y-ratio 0.30] [--model u2netp] [--max-sec 0]',
      async run({ args, flags }) {
        const inArg = args[0] || flags.in || flags.input;
        const outArg = flags.out ? String(flags.out) : '';
        const textArg = flags.text ? String(flags.text).trim() : '';
        if (!inArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input image or video is required');
        if (!textArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--text "<HEADLINE>" is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.png|mp4> is required');
        const absIn = path.resolve(String(inArg));
        if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input media not found: ${inArg}`);
        }
        const absOut = path.resolve(outArg);
        guardNotOverwriteSource(absOut, [absIn]);

        const pyBin = findPythonWithPackage(['rembg'], ['REELS_STUDIO_VISION_PYTHON']);
        if (!pyBin) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'rembg Python runtime not found', {
            exitCode: 2,
            hint: 'Install `rembg` and set REELS_STUDIO_VISION_PYTHON=/path/to/venv/bin/python.',
          });
        }
        const color = String(flags.color || '#FACC15');
        const yRatio = Number.parseFloat(String(flags['y-ratio'] ?? 0.26));
        const fontScale = Number.parseFloat(String(flags['font-scale'] ?? 1.0));
        const model = String(flags.model || 'u2netp');
        const allowDownload = Boolean(flags['allow-download']);
        const maxSec = Number.parseFloat(String(flags['max-sec'] ?? 0));
        const ext = path.extname(absOut) || '.png';

        let meta = null;
        await withSafeTempDir('reels-studio-textbehind', async (tmpDir) => {
          const tmpOut = path.join(tmpDir, `text_behind${ext}`);
          const pyArgs = [
            VISION_SCRIPT, 'text-behind',
            '--input', absIn,
            '--out', tmpOut,
            '--text', textArg,
            '--color', color,
            '--y-ratio', String(yRatio),
            '--font-scale', String(fontScale),
            '--model', model,
            '--max-sec', String(maxSec),
          ];
          if (allowDownload) pyArgs.push('--allow-download');
          const res = await runCmd(pyBin, pyArgs, { timeoutMs: 300_000 });
          meta = parseJsonLastLine(res.stdout);
          if (!meta || !meta.ok || !fs.existsSync(tmpOut)) {
            throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Text-behind failed: ${meta?.error || res.stderr || 'no output'}`);
          }
          publishStagedFile(tmpOut, absOut, [absIn]);
        });
        return {
          in: absIn,
          out: absOut,
          mode: meta.mode,
          requested_model: meta.requested_model || model,
          model: meta.model || model,
          fallback_reason: meta.fallback_reason || null,
          text: textArg,
          lines: meta.lines || 1,
          width: meta.width,
          height: meta.height,
          frames: meta.frames || 1,
          zero_watermark: ZERO_WATERMARK,
        };
      },
    });

    // 4d. POPOUT-SPLIT (Kallaway 3D Pop-Out Split Stage via local rembg)
    api.registerCommand({
      name: 'popout-split',
      summary: 'Composite Kallaway 65/35 Split Stage with local rembg 3D head/shoulder pop-out over the seam',
      usage: 'reels-studio popout-split --top <stage.mp4> --speaker <speaker.mp4> --out <out.mp4> [--seam-y 1220] [--pop-rise 155] [--model u2netp] [--max-sec 0]',
      async run({ flags }) {
        const topArg = flags.top ? String(flags.top) : '';
        const spkArg = flags.speaker ? String(flags.speaker) : '';
        const outArg = flags.out ? String(flags.out) : '';
        if (!topArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--top <stage.mp4> is required');
        if (!spkArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--speaker <speaker.mp4> is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');

        const absTop = path.resolve(topArg);
        const absSpk = path.resolve(spkArg);
        if (!fs.existsSync(absTop) || !fs.statSync(absTop).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Top stage video not found: ${topArg}`);
        }
        if (!fs.existsSync(absSpk) || !fs.statSync(absSpk).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Speaker video not found: ${spkArg}`);
        }
        const absOut = path.resolve(outArg);
        guardNotOverwriteSource(absOut, [absTop, absSpk]);

        const pyBin = findPythonWithPackage(['rembg'], ['REELS_STUDIO_VISION_PYTHON']);
        if (!pyBin) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'rembg Python runtime not found', {
            exitCode: 2,
            hint: 'Install `rembg` and set REELS_STUDIO_VISION_PYTHON=/path/to/venv/bin/python.',
          });
        }
        const seamY = Number.parseInt(String(flags['seam-y'] ?? 1220), 10);
        const popRise = Number.parseInt(String(flags['pop-rise'] ?? 155), 10);
        const model = String(flags.model || 'u2netp');
        const allowDownload = Boolean(flags['allow-download']);
        const maxSec = Number.parseFloat(String(flags['max-sec'] ?? 0));

        let meta = null;
        await withSafeTempDir('reels-studio-popout', async (tmpDir) => {
          const tmpOut = path.join(tmpDir, 'popout_split.mp4');
          const pyArgs = [
            VISION_SCRIPT, 'popout-split',
            '--top', absTop,
            '--speaker', absSpk,
            '--out', tmpOut,
            '--seam-y', String(seamY),
            '--pop-rise', String(popRise),
            '--model', model,
            '--max-sec', String(maxSec),
          ];
          if (allowDownload) pyArgs.push('--allow-download');
          const res = await runCmd(pyBin, pyArgs, { timeoutMs: 360_000 });
          meta = parseJsonLastLine(res.stdout);
          if (!meta || !meta.ok || !fs.existsSync(tmpOut)) {
            throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Popout-split failed: ${meta?.error || res.stderr || 'no output'}`);
          }
          const tmpProv = writeStageProvenance(tmpDir, {
            command: 'popout-split',
            outPath: absOut,
            tmpOut,
            sources: [absTop, absSpk],
            settings: { seam_y: seamY, pop_rise: popRise, requested_model: model, model: meta.model || model, max_sec: maxSec },
          });
          publishTransaction([
            { stagedPath: tmpOut, destPath: absOut, sources: [absTop, absSpk] },
            { stagedPath: tmpProv, destPath: `${absOut}.provenance.json`, sources: [absTop, absSpk, absOut] },
          ]);
        });

        return {
          top: absTop,
          speaker: absSpk,
          out: absOut,
          requested_model: meta.requested_model || model,
          model: meta.model || model,
          fallback_reason: meta.fallback_reason || null,
          seam_y: meta.seam_y,
          pop_rise: meta.pop_rise,
          width: meta.width,
          height: meta.height,
          fps: meta.fps,
          frames: meta.frames,
          zero_watermark: ZERO_WATERMARK,
        };
      },
    });

    // 5. FOOTAGE-EDIT: Full Real-Footage Production Pipeline (Silence/Retake Cut + Face-Track + Punch-Zoom + B-Roll + Motion Cards + LUT + Subs + Tonal Auto-SFX 80/20 + -14 LUFS + Caption Guard)
    api.registerCommand({
      name: 'footage-edit',
      summary: 'End-to-end real-footage editing: cut silence, face-track, punch-zoom, B-roll, motion cards, LUT, subs, Tonal SFX & -14 LUFS',
      usage: 'reels-studio footage-edit <raw.mp4> --out <out.mp4> [--aspect 9:16] [--face-track] [--no-cut-silence] [--punch-zoom 1.10] [--lut crisp|cinema|warm|teal-orange|none] [--broll file@s-e] [--card png@s-e] [--subs file.srt] [--sub-style hormozi] [--hook "text"] [--tonal-preset vlog|none] [--lufs -14] [--caption-guard]',
      async run({ args, flags, run }) {
        const inputArg = args[0] || flags.in || flags.video;
        const outArg = flags.out ? String(flags.out) : '';
        if (!inputArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input real-footage video is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');

        const absIn = path.resolve(String(inputArg));
        if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Video not found: ${inputArg}`);
        }
        const absOut = path.resolve(outArg);

        const aspect = String(flags.aspect || '9:16');
        const target = ASPECT_SIZES[aspect];
        if (!target) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --aspect "${aspect}" (valid: 9:16, 16:9, 1:1, 4:5)`);
        }

        const lutKey = String(flags.lut || 'crisp').toLowerCase();
        if (!Object.prototype.hasOwnProperty.call(LUT_FILTERS, lutKey)) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Invalid --lut "${lutKey}" (valid: ${Object.keys(LUT_FILTERS).join(', ')})`,
          );
        }

        const subStyle = String(flags['sub-style'] || 'hormozi').toLowerCase();
        if (!SUB_STYLES.has(subStyle)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --sub-style "${subStyle}"`);
        }

        const punchZoom = Number.parseFloat(String(flags['punch-zoom'] ?? 1.10));
        if (!Number.isFinite(punchZoom) || punchZoom < 1.0 || punchZoom > 1.35) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--punch-zoom must be within [1.0, 1.35]');
        }

        const targetLufs = validateTargetLufs(flags.lufs ?? DEFAULT_TARGET_LUFS);
        const fps = Number.parseInt(String(flags.fps ?? 30), 10);
        const brolls = toArray(flags.broll).map(parseTimedMediaSpec);
        const cards = toArray(flags.card).map(parseTimedMediaSpec);
        const delogoBoxes = toArray(flags.delogo).map(parseDelogoBoxSpec);
        const sources = [absIn, ...brolls.map((b) => b.file), ...cards.map((c) => c.file)];

        let subsPath = null;
        if (flags.subs) {
          subsPath = path.resolve(String(flags.subs));
          if (!fs.existsSync(subsPath) || !fs.statSync(subsPath).isFile()) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${flags.subs}`);
          }
          sources.push(subsPath);
        }

        guardNotOverwriteSource(absOut, sources);

        const srcInfo = await probeMedia(absIn);
        if (!srcInfo.videoStream) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'Input footage has no video stream');
        }

        let summary = null;
        await withSafeTempDir('reels-studio-footage-edit', async (tmpDir) => {
          let workingVid = absIn;
          const pipelineSteps = [];

          // Step A: Optional Delogo clean-up on raw footage
          if (delogoBoxes.length > 0) {
            const cleanedPath = path.join(tmpDir, 'step_delogo.mp4');
            await run('delogo', [workingVid], { box: toArray(flags.delogo), out: cleanedPath });
            workingVid = cleanedPath;
            pipelineSteps.push({ step: 'delogo', boxes: delogoBoxes.length });
          }

          // Step B: Optional Face-Track smooth reframe to target aspect
          let faceTrackInfo = null;
          if (flags['face-track']) {
            const ftOut = path.join(tmpDir, 'step_facetrack.mp4');
            faceTrackInfo = await run('face-track', [workingVid], { aspect, fps, out: ftOut });
            workingVid = ftOut;
            pipelineSteps.push({ step: 'face-track', detector: faceTrackInfo.detector, faces: faceTrackInfo.faces_detected_samples });
          }

          // Step C: Detect dead silences & build rhythmic speech segments + alternating punch-zoom cadence
          const workInfo = await probeMedia(workingVid);
          const totalDur = Math.max(0.5, workInfo.duration || 1.0);
          let segments = [{ start: 0, end: totalDur, duration: totalDur }];
          let silencesRemoved = 0;

          if (!flags['no-cut-silence'] && workInfo.audioStream) {
            const noiseDb = Number.parseFloat(String(flags.noise ?? -35));
            const minSil = Number.parseFloat(String(flags['min-silence'] ?? 0.35));
            const padSec = Number.parseFloat(String(flags.pad ?? 0.08));
            const silRes = await runCmd(
              'ffmpeg',
              [
                '-hide_banner', '-nostats', '-i', workingVid,
                '-af', `silencedetect=noise=${noiseDb}dB:d=${minSil}`,
                '-f', 'null', '-',
              ],
              { timeoutMs: 90_000 },
            );
            const silences = parseSilencesWithEof(silRes.stderr, totalDur, minSil);
            if (silences.length > 0) {
              const speechSegs = computeSpeechSegments(silences, totalDur, padSec);
              if (speechSegs.length > 0) {
                segments = speechSegs;
                silencesRemoved = silences.length;
              }
            }
          }

          // Apply alternating punch-in cadence even on continuous speech (>4s)
          segments = applyPunchCadence(segments, 'punch');
          const editedDur = Number(segments.reduce((acc, s) => acc + s.duration, 0).toFixed(3));
          pipelineSteps.push({ step: 'silence-and-punch', segments: segments.length, silences_removed: silencesRemoved, edited_duration: editedDur });

          // Step D: Render core edited footage (jump-cuts + alternating punch zoom + LUT + B-roll + Motion Cards + Subtitles)
          const corePath = path.join(tmpDir, 'step_core.mp4');
          const ffInputs = ['-i', workingVid];
          const brollInputStart = 1;
          for (const br of brolls) {
            if (IMAGE_EXT_RE.test(br.file)) {
              ffInputs.push('-loop', '1', '-t', String(Math.max(0.2, br.duration + 0.5)), '-i', br.file);
            } else {
              ffInputs.push('-stream_loop', '-1', '-t', String(Math.max(0.2, br.duration + 0.5)), '-i', br.file);
            }
          }
          const cardInputStart = brollInputStart + brolls.length;
          for (const cd of cards) {
            if (IMAGE_EXT_RE.test(cd.file)) {
              ffInputs.push('-loop', '1', '-t', String(Math.max(0.2, cd.duration + 0.5)), '-i', cd.file);
            } else {
              ffInputs.push('-stream_loop', '-1', '-t', String(Math.max(0.2, cd.duration + 0.5)), '-i', cd.file);
            }
          }

          const filterParts = [];
          const lutClause = LUT_FILTERS[lutKey] ? `,${LUT_FILTERS[lutKey]}` : '';
          for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const zoom = i % 2 === 1 ? punchZoom : 1.0;
            const zW = Math.round(target.width * zoom);
            const zH = Math.round(target.height * zoom);
            const zoomFilter = zoom > 1.001
              ? `scale=${zW}:${zH}:force_original_aspect_ratio=increase,crop=${target.width}:${target.height}`
              : `scale=${target.width}:${target.height}:force_original_aspect_ratio=increase,crop=${target.width}:${target.height}`;
            filterParts.push(
              `[0:v]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS,${zoomFilter},fps=${fps},setsar=1${lutClause}[v${i}]`,
            );
          }
          if (segments.length === 1) {
            filterParts.push('[v0]null[v_base]');
          } else {
            const vIns = segments.map((_, i) => `[v${i}]`).join('');
            filterParts.push(`${vIns}concat=n=${segments.length}:v=1:a=0[v_base]`);
          }

          let curV = 'v_base';
          // Layer B-roll inserts with smooth timed enable
          brolls.forEach((br, idx) => {
            const inIdx = brollInputStart + idx;
            const brLbl = `br${idx}`;
            const nextV = `v_br${idx}`;
            filterParts.push(
              `[${inIdx}:v]setpts=PTS-STARTPTS+${br.start.toFixed(3)}/TB,scale=${target.width}:${target.height}:force_original_aspect_ratio=increase,crop=${target.width}:${target.height},fps=${fps},setsar=1[${brLbl}]`,
            );
            filterParts.push(
              `[${curV}][${brLbl}]overlay=0:0:enable='between(t,${br.start.toFixed(3)},${br.end.toFixed(3)})':eof_action=pass[${nextV}]`,
            );
            curV = nextV;
          });

          // Layer Motion Card overlays (transparent PNG or video card) centered in safe upper-mid zone
          cards.forEach((cd, idx) => {
            const inIdx = cardInputStart + idx;
            const cdLbl = `cd${idx}`;
            const nextV = `v_cd${idx}`;
            const cardMaxW = Math.round(target.width * 0.86);
            filterParts.push(
              `[${inIdx}:v]setpts=PTS-STARTPTS+${cd.start.toFixed(3)}/TB,scale=${cardMaxW}:-2:force_original_aspect_ratio=decrease,format=rgba[${cdLbl}]`,
            );
            filterParts.push(
              `[${curV}][${cdLbl}]overlay=(W-w)/2:(H-h)*0.28:enable='between(t,${cd.start.toFixed(3)},${cd.end.toFixed(3)})':eof_action=pass[${nextV}]`,
            );
            curV = nextV;
          });

          // Optional burned subtitles (remapped to jump-cut timeline) + optional top hook banner
          let remappedCues = [];
          if (subsPath) {
            const rawCues = parseSrtOrVtt(fs.readFileSync(subsPath, 'utf8'));
            remappedCues = remapCuesToSegments(rawCues, segments);
          }
          if (remappedCues.length > 0 || flags.hook) {
            let assText = buildAssContent(
              remappedCues.length > 0 ? remappedCues : [{ id: 1, start: 0, end: 0.01, text: '' }],
              subStyle,
              { width: target.width, height: target.height },
            );
            if (flags.hook) {
              const hookClean = String(flags.hook).trim().replace(/[\r\n]+/g, ' ');
              const hookStyle = 'Style: TopHook,DejaVu Sans,58,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H80000000&,-1,0,0,0,100,100,0,0,3,2,0,8,72,72,220,1';
              const hookEnd = Math.min(editedDur, 3.8);
              const fmt = (sec) => {
                const s = Math.max(0, sec);
                const m = Math.floor(s / 60);
                const whole = Math.floor(s % 60);
                const cs = Math.min(99, Math.round((s - Math.floor(s)) * 100));
                return `0:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
              };
              const safeHook = hookClean.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
              assText = assText.replace('[Events]', `${hookStyle}\n\n[Events]`)
                .trimEnd() + `\nDialogue: 2,0:00:00.00,${fmt(hookEnd)},TopHook,,0,0,0,,${safeHook}\n`;
            }
            const assFile = path.join(tmpDir, 'edited_subs.ass');
            fs.writeFileSync(assFile, assText, 'utf8');
            const subRes = appendSubtitleBurnFilter({
              assPath: assFile,
              escapeFilterPath: escapeFfmpegFilterPath,
              ffArgs: ffInputs,
              vFilters: filterParts,
              curV,
              outTag: 'v_final',
              width: target.width,
              height: target.height,
              duration: editedDur,
              tmpDir,
            });
            curV = subRes.outTag;
          }

          // Audio track jump-cut + smooth 20ms crossfade
          let hasAudio = Boolean(workInfo.audioStream);
          if (hasAudio) {
            for (let i = 0; i < segments.length; i++) {
              const seg = segments[i];
              filterParts.push(
                `[0:a]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo[a${i}]`,
              );
            }
            if (segments.length === 1) {
              filterParts.push('[a0]anull[a_final]');
            } else {
              const minSegDur = Math.min(...segments.map((s) => s.duration));
              if (minSegDur >= 0.12) {
                const fd = Number(Math.min(0.02, minSegDur * 0.2).toFixed(4));
                let prevA = 'a0';
                for (let i = 1; i < segments.length; i++) {
                  const nextA = i === segments.length - 1 ? 'a_final' : `af${i}`;
                  filterParts.push(`[${prevA}][a${i}]acrossfade=d=${fd}:c1=qsin:c2=qsin[${nextA}]`);
                  prevA = nextA;
                }
              } else {
                const aIns = segments.map((_, i) => `[a${i}]`).join('');
                filterParts.push(`${aIns}concat=n=${segments.length}:v=0:a=1[a_final]`);
              }
            }
          }

          const coreArgs = [
            '-y', '-hide_banner', '-loglevel', 'error',
            ...ffInputs,
            '-filter_complex', filterParts.join(';'),
            '-map', `[${curV}]`,
          ];
          if (hasAudio) {
            coreArgs.push('-map', '[a_final]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
          } else {
            coreArgs.push('-an');
          }
          coreArgs.push(
            '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
            '-t', editedDur.toFixed(3), '-movflags', '+faststart',
            corePath,
          );
          await runCmd('ffmpeg', coreArgs, { timeoutMs: 300_000 });

          let currentVid = corePath;

          // Step E: Optional Tonal Auto-SFX 80/20
          const tonalPreset = String(flags['tonal-preset'] ?? 'vlog').toLowerCase();
          let tonalInfo = null;
          if (tonalPreset !== 'none' && hasAudio) {
            const tonalOut = path.join(tmpDir, 'step_tonal.mp4');
            tonalInfo = await run('tonal-auto', [currentVid], {
              preset: tonalPreset,
              key: flags['music-key'] || 'auto',
              'waveform-weight': '0.8',
              'visual-weight': '0.2',
              out: tonalOut,
            });
            currentVid = tonalOut;
            pipelineSteps.push({ step: 'tonal-auto', preset: tonalPreset, cues: tonalInfo.cues?.length || 0, key: tonalInfo.key });
          }

          // Step F: 2-pass linear loudnorm (-14 LUFS default)
          let loudness = null;
          if (!flags['no-loudnorm'] && hasAudio) {
            const normOut = path.join(tmpDir, 'step_norm.mp4');
            const m1 = await measureLoudness(currentVid, { targetLufs });
            const lnFilter = buildLinearLoudnormFilter(m1, { targetLufs });
            if (lnFilter) {
              await runCmd(
                'ffmpeg',
                [
                  '-y', '-hide_banner', '-loglevel', 'error',
                  '-i', currentVid,
                  '-c:v', 'copy',
                  '-af', lnFilter,
                  '-ar', '48000', '-ac', '2', '-c:a', 'aac', '-b:a', '192k',
                  '-movflags', '+faststart',
                  normOut,
                ],
                { timeoutMs: 120_000 },
              );
              loudness = await measureLoudness(normOut, { targetLufs });
              currentVid = normOut;
            } else {
              loudness = m1;
            }
            pipelineSteps.push({ step: 'loudnorm', target_lufs: targetLufs, measured_i: loudness?.input_i ?? null });
          }

          // Step G: Optional Caption Guard audit
          let capGuard = null;
          if (flags['caption-guard']) {
            capGuard = await run('caption-guard', [currentVid], {
              platform: flags.platform || 'universal',
              ...(subsPath ? { subs: subsPath } : {}),
            });
            pipelineSteps.push({ step: 'caption-guard', pass: capGuard.pass, score: capGuard.score });
          }

          const tmpProv = writeStageProvenance(tmpDir, {
            command: 'footage-edit',
            outPath: absOut,
            tmpOut: currentVid,
            sources,
            settings: {
              aspect,
              lut: lutKey,
              punch_zoom: punchZoom,
              face_track: Boolean(flags['face-track']),
              brolls_count: brolls.length,
              cards_count: cards.length,
              tonal_preset: tonalPreset,
              target_lufs: targetLufs,
            },
          });

          publishTransaction([
            { stagedPath: currentVid, destPath: absOut, sources },
            { stagedPath: tmpProv, destPath: `${absOut}.provenance.json`, sources: [...sources, absOut] },
          ]);

          const finalInfo = await probeMedia(absOut);
          summary = {
            in: absIn,
            out: absOut,
            aspect,
            resolution: { width: finalInfo.width || target.width, height: finalInfo.height || target.height },
            source_duration: Number(totalDur.toFixed(3)),
            final_duration: Number((finalInfo.duration || editedDur).toFixed(3)),
            segments_count: segments.length,
            silences_removed: silencesRemoved,
            brolls_inserted: brolls.length,
            motion_cards_inserted: cards.length,
            subtitles_burned: remappedCues.length,
            lut: lutKey,
            tonal_sfx: tonalInfo ? { preset: tonalPreset, key: tonalInfo.key, cues_count: tonalInfo.cues?.length || 0 } : null,
            loudness,
            caption_guard: capGuard ? { pass: capGuard.pass, score: capGuard.score, issues_count: capGuard.issues.length } : null,
            pipeline_steps: pipelineSteps,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };
        });

        return summary;
      },
    });

    // Register MCP tools for all 5 real-footage capabilities
    api.registerMcpTool({
      name: 'reels_delogo',
      description: 'Remove watermarks/corner logos with time-windowed between(t) FFmpeg delogo or boxblur.',
      inputSchema: {
        type: 'object',
        required: ['video', 'box', 'out'],
        properties: {
          video: { type: 'string' },
          box: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
          mode: { type: 'string', enum: ['delogo', 'blur'] },
          out: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('delogo', [String(args.video)], args);
      },
    });

    api.registerMcpTool({
      name: 'reels_caption_guard',
      description: 'Audit video captions and 9:16 safe-zones for contrast, danger-zone overlap, and subtitle readability.',
      inputSchema: {
        type: 'object',
        required: ['video'],
        properties: {
          video: { type: 'string' },
          platform: { type: 'string' },
          subs: { type: 'string' },
          'out-sheet': { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('caption-guard', [String(args.video)], args);
      },
    });

    api.registerMcpTool({
      name: 'reels_face_track',
      description: 'Auto-reframe real footage keeping the speaker face smoothly centered (YuNet ONNX / OpenCV Haar).',
      inputSchema: {
        type: 'object',
        required: ['video', 'out'],
        properties: {
          video: { type: 'string' },
          out: { type: 'string' },
          aspect: { type: 'string' },
          fps: { type: 'number' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('face-track', [String(args.video)], args);
      },
    });

    api.registerMcpTool({
      name: 'reels_depth_25d',
      description: 'Render 2.5D parallax motion video from a still image using Depth Anything V2 ONNX or multi-cue depth.',
      inputSchema: {
        type: 'object',
        required: ['image', 'out'],
        properties: {
          image: { type: 'string' },
          out: { type: 'string' },
          aspect: { type: 'string' },
          duration: { type: 'number' },
          fps: { type: 'number' },
          motion: { type: 'string' },
          strength: { type: 'number' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('depth-25d', [String(args.image)], args);
      },
    });

    api.registerMcpTool({
      name: 'reels_cutout',
      description: 'Extract foreground subject to a transparent PNG using local rembg (u2netp / birefnet-general-lite).',
      inputSchema: {
        type: 'object',
        required: ['input', 'out'],
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
          model: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('cutout', [String(args.input)], args);
      },
    });

    api.registerMcpTool({
      name: 'reels_text_behind',
      description: 'Render giant bold text behind the segmented foreground subject (supports multi-line via "|").',
      inputSchema: {
        type: 'object',
        required: ['input', 'text', 'out'],
        properties: {
          input: { type: 'string' },
          text: { type: 'string' },
          out: { type: 'string' },
          color: { type: 'string' },
          'y-ratio': { type: 'number' },
          'font-scale': { type: 'number' },
          model: { type: 'string' },
          'max-sec': { type: 'number' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('text-behind', [String(args.input)], args);
      },
    });

    api.registerMcpTool({
      name: 'reels_popout_split',
      description: 'Composite Kallaway 65/35 Split Cutout Stage with rembg 3D head/shoulder pop-out over the seam.',
      inputSchema: {
        type: 'object',
        required: ['top', 'speaker', 'out'],
        properties: {
          top: { type: 'string' },
          speaker: { type: 'string' },
          out: { type: 'string' },
          'seam-y': { type: 'number' },
          'pop-rise': { type: 'number' },
          model: { type: 'string' },
          'max-sec': { type: 'number' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('popout-split', [], args);
      },
    });

    api.registerMcpTool({
      name: 'reels_footage_edit',
      description: 'End-to-end real-footage video editing: cut silence, face-track, punch-zoom, B-roll, motion cards, LUT, subs, Tonal Auto-SFX & -14 LUFS.',
      inputSchema: {
        type: 'object',
        required: ['video', 'out'],
        properties: {
          video: { type: 'string' },
          out: { type: 'string' },
          aspect: { type: 'string' },
          'face-track': { type: 'boolean' },
          'no-cut-silence': { type: 'boolean' },
          'punch-zoom': { type: 'number' },
          lut: { type: 'string' },
          broll: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
          card: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
          subs: { type: 'string' },
          'sub-style': { type: 'string' },
          hook: { type: 'string' },
          'tonal-preset': { type: 'string' },
          'caption-guard': { type: 'boolean' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('footage-edit', [String(args.video)], args);
      },
    });
  },
};
