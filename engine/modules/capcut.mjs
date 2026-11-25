// Reels Studio v2.1 — CapCut Desktop Draft Exporter (draft_content.json + draft_meta_info.json)

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { VERSION, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishTransaction,
  withSafeTempDir,
} from '../core/paths.mjs';
import { parseSrtOrVtt } from './speech.mjs';
import { probeMedia } from './video.mjs';

const ASPECT_DIMS = Object.freeze({
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
});

const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp|bmp)$/i;

function toUs(sec) {
  return Math.max(0, Math.round(Number(sec || 0) * 1_000_000));
}

function newId() {
  return crypto.randomUUID().toUpperCase();
}

function resolveOptionalPath(spec, baseDir, label) {
  if (spec === undefined || spec === null) return null;
  if (typeof spec === 'string' && spec.trim()) {
    return { src: path.resolve(baseDir, spec), meta: {} };
  }
  if (typeof spec === 'object' && !Array.isArray(spec)) {
    const raw = spec.src ?? spec.path;
    if (typeof raw === 'string' && raw.trim()) {
      return { src: path.resolve(baseDir, raw), meta: spec };
    }
  }
  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid ${label} entry in timeline.json`);
}

function validateTimelineForExport(plan, baseDir, flags) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Timeline plan must be a JSON object');
  }
  if (plan.watermark !== undefined && plan.watermark !== false && plan.watermark !== null) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Watermarking is forbidden in Reels Studio (watermark: true rejected)',
      { exitCode: 2 },
    );
  }

  const aspect = String(flags.aspect || plan.aspect || '9:16');
  const dims = ASPECT_DIMS[aspect];
  if (!dims) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --aspect "${aspect}" (use 9:16, 16:9, or 1:1)`);
  }

  const fps = plan.fps === undefined ? 30 : Number(plan.fps);
  if (!Number.isFinite(fps) || fps < 1 || fps > 120) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'timeline.fps must be between 1 and 120');
  }

  if (!Array.isArray(plan.clips) || plan.clips.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'timeline.clips must be a non-empty array');
  }

  if (plan.highlight_words !== undefined && !Array.isArray(plan.highlight_words)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'highlight_words must be an array of strings');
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
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}].start must be >= 0`);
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

  const voiceover = resolveOptionalPath(plan.voiceover, baseDir, 'voiceover');
  const music = resolveOptionalPath(plan.music, baseDir, 'music');
  const subtitles = resolveOptionalPath(plan.subtitles, baseDir, 'subtitles');
  const overlay = resolveOptionalPath(plan.overlay, baseDir, 'overlay');
  const title = typeof plan.title === 'string' ? plan.title.trim() : '';

  return { aspect, width: dims.width, height: dims.height, fps, clips, voiceover, music, subtitles, overlay, title };
}

function makeTextMaterial(id, content, fontSize = 11) {
  return {
    id,
    type: 'subtitle',
    content: JSON.stringify({
      text: content,
      styles: [
        {
          fill: { content: { solid: { color: [1, 1, 1] } } },
          strokes: [{ content: { solid: { color: [0, 0, 0] } }, width: 0.08 }],
          size: fontSize,
          bold: true,
          range: [0, content.length],
        },
      ],
    }),
    alignment: 1,
    font_size: fontSize,
    global_alpha: 1,
    text_color: '#FFFFFF',
  };
}

export default {
  name: 'capcut',
  version: '2.1.0',
  provides: ['capcut'],
  needs: ['video'],

  register(api) {
    api.registerService('capcut', { toUs });

    api.registerCommand({
      name: 'capcut',
      summary: 'Export timeline.json into a CapCut Desktop draft project (draft_content.json + draft_meta_info.json)',
      usage: 'reels-studio capcut export --plan <timeline.json> --out <project-dir> [--name "<project-name>"] [--aspect 9:16|16:9|1:1]',
      async run({ args, flags }) {
        const action = args[0] || 'export';
        if (action !== 'export') {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown capcut subcommand "${action}" (use export)`);
        }

        const planArg = flags.plan ? String(flags.plan) : '';
        const outArg = flags.out ? String(flags.out) : '';
        if (!planArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--plan <timeline.json> is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <project-dir> is required');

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

        const cfg = validateTimelineForExport(rawPlan, path.dirname(absPlan), flags);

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

        const outDir = ensureDirSafe(outArg);
        const contentDest = ensureContainedNonSymlink('draft_content.json', outDir);
        const metaDest = ensureContainedNonSymlink('draft_meta_info.json', outDir);
        guardNotOverwriteSource(contentDest, [...sources, metaDest]);
        guardNotOverwriteSource(metaDest, [...sources, contentDest]);

        const projectName = String(flags.name || cfg.title || path.basename(outDir) || 'ReelsStudioDraft');
        const draftId = newId();
        const nowUs = Date.now() * 1000;

        const videoMaterials = [];
        const videoSegments = [];
        let cursorUs = 0;

        for (const clip of cfg.clips) {
          const isImg = IMAGE_EXT_RE.test(clip.src);
          let durSec = clip.duration ?? (clip.end !== null ? clip.end - clip.start : null);
          let w = cfg.width;
          let h = cfg.height;
          if (isImg) {
            durSec = durSec ?? 3;
          } else {
            const info = await probeMedia(clip.src);
            if (!info.videoStream) {
              throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Clip has no video stream: ${clip.src}`);
            }
            w = info.width || cfg.width;
            h = info.height || cfg.height;
            if (durSec === null) durSec = Math.max(0.5, (info.videoDuration || info.duration || 3) - clip.start);
          }

          const matId = newId();
          const durUs = toUs(durSec);
          const srcStartUs = toUs(clip.start);

          videoMaterials.push({
            id: matId,
            type: isImg ? 'photo' : 'video',
            path: clip.src,
            material_name: path.basename(clip.src),
            width: w,
            height: h,
            duration: durUs,
            has_audio: !isImg,
          });

          const seg = {
            id: newId(),
            material_id: matId,
            target_timerange: { start: cursorUs, duration: durUs },
            source_timerange: { start: srcStartUs, duration: durUs },
            clip: {
              alpha: 1,
              flip: { horizontal: false, vertical: false },
              rotation: 0,
              scale: { x: 1, y: 1 },
              transform: { x: 0, y: 0 },
            },
            common_keyframes: clip.ken_burns
              ? [
                  {
                    id: newId(),
                    property_type: 'KFTypeScaleX',
                    keyframe_list: [
                      { id: newId(), time_offset: 0, values: [1.0] },
                      { id: newId(), time_offset: durUs, values: [1.08] },
                    ],
                  },
                  {
                    id: newId(),
                    property_type: 'KFTypeScaleY',
                    keyframe_list: [
                      { id: newId(), time_offset: 0, values: [1.0] },
                      { id: newId(), time_offset: durUs, values: [1.08] },
                    ],
                  },
                ]
              : [],
            volume: 1,
            speed: 1,
          };

          videoSegments.push(seg);
          cursorUs += durUs;
        }

        const totalDurationUs = Math.max(toUs(1), cursorUs);
        const audioMaterials = [];
        const audioTracks = [];

        const addAudioTrack = async (audioEntry, name, defaultVol) => {
          if (!audioEntry) return;
          const info = await probeMedia(audioEntry.src);
          const aDurUs = Math.min(totalDurationUs, toUs(info.audioDuration || info.duration || totalDurationUs / 1_000_000));
          const matId = newId();
          audioMaterials.push({
            id: matId,
            type: 'extract_music',
            name,
            path: audioEntry.src,
            duration: aDurUs,
          });
          audioTracks.push({
            id: newId(),
            type: 'audio',
            attribute: 0,
            segments: [
              {
                id: newId(),
                material_id: matId,
                target_timerange: { start: 0, duration: aDurUs },
                source_timerange: { start: 0, duration: aDurUs },
                volume: defaultVol,
                speed: 1,
              },
            ],
          });
        };

        await addAudioTrack(cfg.voiceover, 'voiceover', 1.0);
        await addAudioTrack(cfg.music, 'music-bed', 0.35);

        const textMaterials = [];
        const textSegments = [];

        if (cfg.title) {
          const titleMatId = newId();
          textMaterials.push(makeTextMaterial(titleMatId, cfg.title, 13));
          textSegments.push({
            id: newId(),
            material_id: titleMatId,
            target_timerange: { start: 0, duration: totalDurationUs },
            clip: {
              alpha: 1,
              rotation: 0,
              scale: { x: 1, y: 1 },
              // Top-safe normalized banner position for 9:16
              transform: { x: 0, y: 0.68 },
            },
          });
        }

        if (cfg.subtitles) {
          const cues = parseSrtOrVtt(fs.readFileSync(cfg.subtitles.src, 'utf8'));
          const isCenter = cfg.subtitles.meta?.position === 'center_seam';
          const transformY = isCenter ? 0.0 : -0.42; // 9:16 bottom-safe (above bottom 400px UI zone)
          for (const cue of cues) {
            const startUs = toUs(cue.start);
            const durUs = Math.max(100_000, toUs(cue.end - cue.start));
            if (startUs >= totalDurationUs) continue;
            const clampedDur = Math.min(durUs, totalDurationUs - startUs);
            const matId = newId();
            textMaterials.push(makeTextMaterial(matId, cue.text, 11));
            textSegments.push({
              id: newId(),
              material_id: matId,
              target_timerange: { start: startUs, duration: clampedDur },
              clip: {
                alpha: 1,
                rotation: 0,
                scale: { x: 1, y: 1 },
                transform: { x: 0, y: transformY },
              },
            });
          }
        }

        const tracks = [
          { id: newId(), type: 'video', attribute: 0, segments: videoSegments },
          ...audioTracks,
        ];
        if (textSegments.length > 0) {
          tracks.push({ id: newId(), type: 'text', attribute: 0, segments: textSegments });
        }

        const draftContent = {
          id: draftId,
          version: 360000,
          generator: `reels-studio/${VERSION}`,
          zero_watermark: ZERO_WATERMARK,
          name: projectName,
          fps: cfg.fps,
          duration: totalDurationUs,
          canvas_config: {
            width: cfg.width,
            height: cfg.height,
            ratio: cfg.aspect,
          },
          materials: {
            videos: videoMaterials,
            audios: audioMaterials,
            texts: textMaterials,
          },
          tracks,
        };

        const draftMetaInfo = {
          draft_id: draftId,
          draft_name: projectName,
          draft_fold_path: outDir,
          draft_root_path: path.dirname(outDir),
          draft_cover: '',
          tm_duration: totalDurationUs,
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
            {
              type: 8,
              value: audioMaterials.map((a) => ({
                id: a.id,
                file_Path: a.path,
                extra_info: a.name,
                duration: a.duration,
              })),
            },
          ],
        };

        await withSafeTempDir('reels-studio-capcut', async (tmpDir) => {
          const stagedContent = path.join(tmpDir, 'draft_content.json');
          const stagedMeta = path.join(tmpDir, 'draft_meta_info.json');
          fs.writeFileSync(stagedContent, `${JSON.stringify(draftContent, null, 2)}\n`, 'utf8');
          fs.writeFileSync(stagedMeta, `${JSON.stringify(draftMetaInfo, null, 2)}\n`, 'utf8');

          publishTransaction([
            { stagedPath: stagedContent, destPath: contentDest, rootDir: outDir, sources: [...sources, metaDest] },
            { stagedPath: stagedMeta, destPath: metaDest, rootDir: outDir, sources: [...sources, contentDest] },
          ]);
        });

        return {
          action: 'export',
          name: projectName,
          out: outDir,
          draft_content: contentDest,
          draft_meta_info: metaDest,
          aspect: cfg.aspect,
          width: cfg.width,
          height: cfg.height,
          fps: cfg.fps,
          duration_us: totalDurationUs,
          tracks_count: tracks.length,
          video_clips: videoSegments.length,
          audio_tracks: audioTracks.length,
          text_segments: textSegments.length,
          watermark: false,
        };
      },
    });
  },
};
