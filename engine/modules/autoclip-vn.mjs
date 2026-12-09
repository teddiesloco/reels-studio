// Reels Studio v4.0 — AutoClip VN Module (MIT · Zero-Deps)
// Connects reels.db + ProcessorContract v1 + silence trimming + hook scoring + Vietnamese karaoke captions + CapCut Desktop Draft export.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { openReelsDb } from '../core/db.mjs';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { detectHardwareProfile } from '../core/hardware-profile.mjs';
import { VERSION, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishTransaction,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import {
  CONTRACT_VERSION,
  createLocalProcessorAdapter,
  scoreClipHookText,
  validateClipBatchRequest,
} from '../core/processor-contract.mjs';
import { computeSpeechSegments, parseSilencesWithEof } from './postprod.mjs';
import { buildSrtFromSegments } from './speech.mjs';
import { probeMedia } from './video.mjs';

export const VN_KARAOKE_PRESETS = Object.freeze({
  karaoke: Object.freeze({
    id: 'karaoke',
    label: 'Karaoke Việt nổi chữ vàng',
    font_family: 'Be Vietnam Pro',
    font_size: 64,
    primary_color: '#FFFFFF',
    highlight_color: '#FACC15',
    outline_color: '#0F172A',
    outline_width: 4,
    max_words_per_line: 4,
    safe_zone_top_px: 220,
    safe_zone_bottom_px: 420,
    diacritics_safe: true,
  }),
  hormozi: Object.freeze({
    id: 'hormozi',
    label: 'Hormozi chữ đậm tốc độ cao',
    font_family: 'Be Vietnam Pro',
    font_size: 72,
    primary_color: '#FFFFFF',
    highlight_color: '#22C55E',
    outline_color: '#000000',
    outline_width: 5,
    max_words_per_line: 3,
    safe_zone_top_px: 220,
    safe_zone_bottom_px: 420,
    diacritics_safe: true,
  }),
  editorial: Object.freeze({
    id: 'editorial',
    label: 'Editorial tối giản sắc nét',
    font_family: 'Inter',
    font_size: 54,
    primary_color: '#F8FAFC',
    highlight_color: '#38BDF8',
    outline_color: '#0F172A',
    outline_width: 3,
    max_words_per_line: 6,
    safe_zone_top_px: 220,
    safe_zone_bottom_px: 420,
    diacritics_safe: true,
  }),
  clean: Object.freeze({
    id: 'clean',
    label: 'Clean phụ đề tiêu chuẩn',
    font_family: 'Be Vietnam Pro',
    font_size: 50,
    primary_color: '#FFFFFF',
    highlight_color: '#FFFFFF',
    outline_color: '#111827',
    outline_width: 2,
    max_words_per_line: 7,
    safe_zone_top_px: 220,
    safe_zone_bottom_px: 420,
    diacritics_safe: true,
  }),
});

const ASPECT_DIMS = Object.freeze({
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
});

function round3(n) {
  return Number((Number(n) || 0).toFixed(3));
}

function slugify(raw, fallback = 'clip') {
  const cleaned = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return cleaned || fallback;
}

function buildClipFilter(fitMode, width, height) {
  if (fitMode === 'blur') {
    return `[0:v]split=2[bg][fg];[bg]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=24:4[bgb];[fg]scale=${width}:${height}:force_original_aspect_ratio=decrease[fgb];[bgb][fgb]overlay=(W-w)/2:(H-h)/2,setsar=1[vout]`;
  }
  if (fitMode === 'split') {
    const halfH = Math.floor(height / 2);
    return `[0:v]split=2[top][bot];[top]scale=${width}:${halfH}:force_original_aspect_ratio=increase,crop=${width}:${halfH}[t1];[bot]scale=${width}:${height - halfH}:force_original_aspect_ratio=increase,crop=${width}:${height - halfH}[b1];[t1][b1]vstack=inputs=2,setsar=1[vout]`;
  }
  return `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1[vout]`;
}

export function sliceClipCandidates({
  durationSec,
  transcript = null,
  speechSegments = [],
  top = 3,
  clipSec = 20,
  fitMode = 'crop',
  captionStyle = 'karaoke',
  exportCapcut = false,
  collectionId = null,
}) {
  const totalDur = Math.max(0.5, Number(durationSec) || 0);
  const maxClips = Math.max(1, Math.min(12, Number.parseInt(String(top), 10) || 3));
  const targetLen = Math.max(1.0, Math.min(totalDur, Number(clipSec) || 20));
  const tSegments = Array.isArray(transcript?.segments) ? transcript.segments : [];
  const candidates = [];

  if (tSegments.length > 0) {
    let i = 0;
    while (i < tSegments.length && candidates.length < maxClips * 2) {
      const start = Math.max(0, Number(tSegments[i].start) || 0);
      let end = Number(tSegments[i].end) || Math.min(totalDur, start + targetLen);
      const texts = [tSegments[i].text];
      let j = i + 1;
      while (j < tSegments.length && (Number(tSegments[j].end) - start) <= targetLen * 1.15) {
        end = Number(tSegments[j].end);
        texts.push(tSegments[j].text);
        j++;
      }
      end = Math.min(totalDur, Math.max(start + 0.5, end));
      const joined = texts.join(' ').trim();
      const snippetTitle = joined.split(/[.!?]/)[0].trim().slice(0, 64) || `Đoạn nổi bật ${candidates.length + 1}`;
      candidates.push({
        start_sec: round3(start),
        end_sec: round3(end),
        title: snippetTitle,
        text: joined,
        hook_score: scoreClipHookText(joined, end - start),
      });
      i = Math.max(j, i + 1);
    }
  } else if (Array.isArray(speechSegments) && speechSegments.length > 0) {
    for (const seg of speechSegments) {
      const segDur = Number(seg.end) - Number(seg.start);
      if (segDur < 0.4) continue;
      let cursor = Number(seg.start);
      while (cursor < Number(seg.end) - 0.3 && candidates.length < maxClips * 2) {
        const end = Math.min(Number(seg.end), cursor + targetLen);
        candidates.push({
          start_sec: round3(cursor),
          end_sec: round3(end),
          title: `Đoạn nói sạch #${candidates.length + 1}`,
          text: '',
          hook_score: scoreClipHookText('', end - cursor),
        });
        cursor = end;
      }
    }
  }

  if (candidates.length === 0) {
    const chunkCount = Math.min(maxClips, Math.max(1, Math.ceil(totalDur / targetLen)));
    const step = totalDur / chunkCount;
    for (let idx = 0; idx < chunkCount; idx++) {
      const start = round3(idx * step);
      const end = round3(idx === chunkCount - 1 ? totalDur : Math.min(totalDur, (idx + 1) * step));
      if (end <= start + 0.2) continue;
      candidates.push({
        start_sec: start,
        end_sec: end,
        title: `Clip #${idx + 1}`,
        text: '',
        hook_score: scoreClipHookText('', end - start),
      });
    }
  }

  // Pick top non-overlapping candidates ordered by hook_score desc, then chronological
  const sortedByScore = [...candidates].sort((a, b) => (b.hook_score - a.hook_score) || (a.start_sec - b.start_sec));
  const picked = [];
  for (const cand of sortedByScore) {
    if (picked.length >= maxClips) break;
    const overlaps = picked.some((p) => !(cand.end_sec <= p.start_sec + 0.05 || cand.start_sec >= p.end_sec - 0.05));
    if (!overlaps) picked.push(cand);
  }
  picked.sort((a, b) => a.start_sec - b.start_sec);

  return picked.map((c, idx) => ({
    id: `clip-${String(idx + 1).padStart(2, '0')}-${crypto.randomBytes(3).toString('hex')}`,
    collection_id: collectionId,
    title: c.title,
    hook_score: c.hook_score,
    start_sec: c.start_sec,
    end_sec: c.end_sec,
    trim_start: 0,
    fit_mode: fitMode,
    caption_style: captionStyle,
    export_capcut: Boolean(exportCapcut),
    transcript_excerpt: c.text,
  }));
}

function buildClipSubtitles(transcript, startSec, endSec) {
  const segs = Array.isArray(transcript?.segments) ? transcript.segments : [];
  const shifted = [];
  for (const s of segs) {
    if (s.end <= startSec || s.start >= endSec) continue;
    const localStart = round3(Math.max(0, s.start - startSec));
    const localEnd = round3(Math.min(endSec - startSec, s.end - startSec));
    if (localEnd <= localStart + 0.05) continue;
    shifted.push({
      id: shifted.length + 1,
      start: localStart,
      end: localEnd,
      text: s.text,
    });
  }
  return shifted;
}

export async function runAutoclipVn({
  videoPath,
  outDir,
  top = 3,
  clipSec = 20,
  aspect = '9:16',
  fitMode = 'crop',
  captionStyle = 'karaoke',
  subsPath = null,
  subsText = null,
  cutSilence = true,
  noiseDb = -32,
  minSilence = 0.45,
  pad = 0.12,
  exportCapcut = false,
  dryRun = false,
  title = null,
  dbPath = null,
  db = null,
  kernel = null,
} = {}) {
  if (!videoPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input video path is required for autoclip-vn');
  }
  if (!outDir) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out-dir <dir> is required for autoclip-vn');
  }

  const absVideo = path.resolve(String(videoPath));
  if (!fs.existsSync(absVideo) || !fs.statSync(absVideo).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${videoPath}`);
  }
  const absOutDir = ensureDirSafe(outDir);
  const dims = ASPECT_DIMS[aspect];
  if (!dims) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported aspect "${aspect}" (use 9:16, 16:9, 1:1, or 4:5)`);
  }

  const info = await probeMedia(absVideo);
  if (!info.videoStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file has no video stream: ${videoPath}`);
  }
  const totalDuration = round3(Math.max(0.5, info.videoDuration || info.duration || 0));
  const hasAudio = Boolean(info.audioStream);

  const ownsDb = !db;
  const activeDb = db || openReelsDb({ dbPath: dbPath || path.join(absOutDir, 'reels.db') });

  try {
    const hw = detectHardwareProfile({ probeFfmpeg: true });
    let silences = [];
    let speechSegments = [{ start: 0, end: totalDuration, duration: totalDuration }];

    if (cutSilence && hasAudio) {
      const silRes = await runCmd(
        'ffmpeg',
        [
          '-hide_banner', '-nostats',
          '-i', absVideo,
          '-af', `silencedetect=noise=${Number(noiseDb) || -32}dB:d=${Number(minSilence) || 0.45}`,
          '-f', 'null', '-',
        ],
        { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
      silences = parseSilencesWithEof(silRes.stderr, totalDuration, Number(minSilence) || 0.45);
      const detected = computeSpeechSegments(silences, totalDuration, Number(pad) || 0.12);
      if (detected.length > 0) {
        speechSegments = detected;
      }
    }

    const collectionId = `col-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const captionPreset = VN_KARAOKE_PRESETS[captionStyle] || VN_KARAOKE_PRESETS.karaoke;

    const adapter = createLocalProcessorAdapter({
      db: activeDb,
      clipExecutor: async (clip, batch, idx) => {
        const clipTag = `clip-${String(idx + 1).padStart(2, '0')}-${slugify(clip.title, 'reel')}`;
        const outMp4 = ensureContainedNonSymlink(`${clipTag}.mp4`, absOutDir);
        guardNotOverwriteSource(outMp4, [absVideo]);

        const clipDuration = Math.max(0.4, clip.end_sec - clip.start_sec);
        const filterGraph = buildClipFilter(clip.fit_mode, dims.width, dims.height);

        await withSafeTempDir('reels-autoclip-vn', async (tmpDir) => {
          const tmpMp4 = path.join(tmpDir, `${clipTag}.mp4`);
          const ffArgs = [
            '-hide_banner', '-nostats', '-y',
            '-ss', String(clip.start_sec),
            '-t', String(clipDuration),
            '-i', absVideo,
            '-filter_complex', filterGraph,
            '-map', '[vout]',
          ];
          if (hasAudio) {
            ffArgs.push('-map', '0:a:0', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '128k');
          } else {
            ffArgs.push('-an');
          }
          ffArgs.push(
            '-c:v', 'libx264',
            '-preset', 'ultrafast',
            '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart',
            tmpMp4,
          );
          await runCmd('ffmpeg', ffArgs, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });
          publishTransaction([
            { stagedPath: tmpMp4, destPath: outMp4, rootDir: absOutDir, sources: [absVideo] },
          ]);
        });

        const clipCues = buildClipSubtitles(ingestOut.transcript, clip.start_sec, clip.end_sec);
        let srtPath = null;
        if (clipCues.length > 0) {
          srtPath = ensureContainedNonSymlink(`${clipTag}.vi.srt`, absOutDir);
          safeWriteText(srtPath, buildSrtFromSegments(clipCues), { rootDir: absOutDir });
        }

        const captionConfigPath = ensureContainedNonSymlink(`${clipTag}.karaoke.json`, absOutDir);
        safeWriteText(
          captionConfigPath,
          `${JSON.stringify({
            schema: 'reels.vn-karaoke.v1',
            clip_id: clip.id,
            title: clip.title,
            aspect: batch.aspect,
            preset: captionPreset,
            srt_path: srtPath,
            cues_count: clipCues.length,
            cues: clipCues,
          }, null, 2)}\n`,
          { rootDir: absOutDir },
        );

        activeDb.upsertMediaAsset({
          project_id: batch.project_id,
          role: 'export',
          path: outMp4,
          size_bytes: fs.statSync(outMp4).size,
          sha256: sha256File(outMp4),
          meta: { clip_id: clip.id, hook_score: clip.hook_score, caption_config: captionConfigPath },
        });

        let capcutDraftDir = null;
        if (clip.export_capcut && kernel) {
          const planPath = ensureContainedNonSymlink(`${clipTag}.timeline.json`, absOutDir);
          const draftDir = ensureContainedNonSymlink(path.join('capcut-drafts', clipTag), absOutDir);
          const timelinePlan = {
            title: clip.title,
            aspect: batch.aspect,
            fps: 30,
            watermark: false,
            clips: [{ src: outMp4, start: 0, duration: round3(clipDuration) }],
            ...(srtPath ? { subtitles: { src: srtPath, style: clip.caption_style } } : {}),
          };
          safeWriteText(planPath, `${JSON.stringify(timelinePlan, null, 2)}\n`, { rootDir: absOutDir });
          const ccRes = await kernel.runCommand('capcut', ['export'], {
            plan: planPath,
            out: draftDir,
            name: clip.title,
            aspect: batch.aspect,
          });
          capcutDraftDir = ccRes.out;
        }

        return {
          output_mp4: outMp4,
          capcut_draft_dir: capcutDraftDir,
        };
      },
    });

    const ingestOut = await adapter.ingest({
      source_type: 'file',
      source_path: absVideo,
      title: title || path.parse(absVideo).name,
      aspect,
      lang: 'vi',
      duration_sec: totalDuration,
      reuse_existing_transcript: true,
      existing_subtitles_path: subsPath || undefined,
      existing_subtitles_text: subsText || undefined,
    });

    const plannedClips = sliceClipCandidates({
      durationSec: totalDuration,
      transcript: ingestOut.transcript,
      speechSegments,
      top,
      clipSec,
      fitMode,
      captionStyle,
      exportCapcut,
      collectionId,
    });

    const batchReq = validateClipBatchRequest({
      project_id: ingestOut.project.id,
      collection_id: collectionId,
      aspect,
      fit_mode: fitMode,
      caption_style: captionStyle,
      export_capcut: Boolean(exportCapcut),
      clips: plannedClips,
    });

    const execOut = await adapter.executeClipBatch(batchReq, { dryRun: Boolean(dryRun) });

    const manifestPath = ensureContainedNonSymlink('autoclip-vn-manifest.json', absOutDir);
    const manifestPayload = {
      version: VERSION,
      contract_version: CONTRACT_VERSION,
      watermark: ZERO_WATERMARK ? false : false,
      db_backend: activeDb.backend,
      db_path: activeDb.dbPath,
      project: ingestOut.project,
      transcript_reused: ingestOut.transcript_reused,
      transcript_source: ingestOut.transcript_source,
      silences_detected: silences.length,
      speech_segments_count: speechSegments.length,
      karaoke_preset: captionPreset,
      hardware_profile: hw,
      dry_run: Boolean(dryRun),
      task: execOut.task,
      clips: execOut.clips,
    };
    safeWriteText(manifestPath, `${JSON.stringify(manifestPayload, null, 2)}\n`, { rootDir: absOutDir });

    return {
      ...manifestPayload,
      out_dir: absOutDir,
      manifest_path: manifestPath,
    };
  } finally {
    if (ownsDb) activeDb.close();
  }
}

export default {
  name: 'autoclip-vn',
  version: '4.0.0',
  provides: ['autoclip-vn'],
  needs: ['video', 'postprod', 'capcut', 'speech'],

  register(api) {
    api.registerService('autoclip-vn', {
      VN_KARAOKE_PRESETS,
      sliceClipCandidates,
      runAutoclipVn,
    });

    api.registerCommand({
      name: 'autoclip-vn',
      summary: 'Auto-slice long video into hook-scored 9:16 Reels with VN karaoke captions, reels.db & optional CapCut draft',
      usage: 'reels-studio autoclip-vn <video | projects | clips> --out-dir <dir> [--top 3] [--clip-sec 20] [--subs <file.srt>] [--fit crop|blur|split] [--caption-style karaoke|hormozi|editorial|clean] [--capcut] [--dry-run] [--db <reels.db>]',
      async run({ kernel, args, flags }) {
        const sub = args[0] || '';
        if (sub === 'projects') {
          const db = openReelsDb({ dbPath: flags.db ? String(flags.db) : undefined });
          try {
            return {
              action: 'projects',
              db_backend: db.backend,
              db_path: db.dbPath,
              projects: db.listProjects({ includeDeleted: Boolean(flags['include-deleted']) }),
            };
          } finally {
            db.close();
          }
        }
        if (sub === 'clips') {
          const projectId = flags.project ? String(flags.project) : args[1];
          if (!projectId) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--project <project_id> is required');
          }
          const db = openReelsDb({ dbPath: flags.db ? String(flags.db) : undefined });
          try {
            return {
              action: 'clips',
              project_id: projectId,
              clips: db.listClipJobs(projectId),
            };
          } finally {
            db.close();
          }
        }

        const videoPath = flags.in || flags.video || args[0];
        const outDir = flags['out-dir'] || flags.out;
        return runAutoclipVn({
          videoPath,
          outDir,
          top: flags.top !== undefined ? Number(flags.top) : 3,
          clipSec: flags['clip-sec'] !== undefined ? Number(flags['clip-sec']) : 20,
          aspect: flags.aspect ? String(flags.aspect) : '9:16',
          fitMode: flags.fit ? String(flags.fit) : 'crop',
          captionStyle: flags['caption-style'] ? String(flags['caption-style']) : 'karaoke',
          subsPath: flags.subs ? String(flags.subs) : null,
          cutSilence: !Boolean(flags['no-cut-silence']),
          noiseDb: flags['noise-db'] !== undefined ? Number(flags['noise-db']) : -32,
          minSilence: flags['min-silence'] !== undefined ? Number(flags['min-silence']) : 0.45,
          pad: flags.pad !== undefined ? Number(flags.pad) : 0.12,
          exportCapcut: Boolean(flags.capcut),
          dryRun: Boolean(flags['dry-run']),
          title: flags.title ? String(flags.title) : null,
          dbPath: flags.db ? String(flags.db) : null,
          kernel,
        });
      },
    });

    api.registerMcpTool({
      name: 'reels_autoclip_vn',
      description: 'Slice a long video into hook-scored 9:16 Reels using ProcessorContract v1, reels.db persistence, silence trimming, Vietnamese karaoke captions, and optional CapCut Desktop Draft export.',
      inputSchema: {
        type: 'object',
        required: ['video', 'out-dir'],
        properties: {
          video: { type: 'string' },
          'out-dir': { type: 'string' },
          top: { type: 'number' },
          'clip-sec': { type: 'number' },
          aspect: { type: 'string', enum: ['9:16', '16:9', '1:1', '4:5'] },
          fit: { type: 'string', enum: ['crop', 'blur', 'split'] },
          'caption-style': { type: 'string', enum: ['karaoke', 'hormozi', 'editorial', 'clean'] },
          subs: { type: 'string' },
          capcut: { type: 'boolean' },
          'dry-run': { type: 'boolean' },
          'no-cut-silence': { type: 'boolean' },
          title: { type: 'string' },
          db: { type: 'string' },
        },
      },
      async handler(toolArgs) {
        return api.kernel.runCommand('autoclip-vn', [], toolArgs || {});
      },
    });
  },
};
