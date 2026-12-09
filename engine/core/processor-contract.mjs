// Reels Studio v4.0 — ProcessorContract v1 (MIT · Local-First + Cloud-Ready)
// Unified data contract: IngestRequest -> CanonicalTranscriptV1 -> ClipBatchRequest
// Designed so MIT Local Engine (FFmpeg/Whisper/VieNeu) and future Cloud GPU Worker share 1 contract.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from './errors.mjs';
import { sha256File } from './paths.mjs';
import { parseSrtOrVtt } from '../modules/speech.mjs';

export const CONTRACT_VERSION = 'v1';
export const TRANSCRIPT_SCHEMA = 'reels.transcript.v1';

const VALID_SOURCE_TYPES = new Set(['file', 'url']);
const VALID_ASPECTS = new Set(['9:16', '16:9', '1:1', '4:5']);
const VALID_FIT_MODES = new Set(['crop', 'blur', 'split']);
const VALID_CAPTION_STYLES = new Set(['karaoke', 'hormozi', 'editorial', 'clean', 'none']);

const VN_HOOK_PATTERNS = [
  /\?/,
  /!/,
  /\b\d+(?:[%xXkKmM]|\s*(?:bước|cách|lý do|bí mật|sai lầm|phút|giây|triệu|tỷ|steps|ways|reasons|mistakes))\b/i,
  /\b(bí mật|sai lầm|tại sao|đừng bao giờ|sự thật|cách làm|không ai nói|chú ý|cảnh báo|dừng lại|ngay lập tức)\b/i,
  /\b(secret|mistake|why|never|stop|truth|how to|nobody tells|warning)\b/i,
];

function round3(n) {
  return Number((Number(n) || 0).toFixed(3));
}

function assertSafeLocalFilePath(rawPath, label) {
  const s = String(rawPath || '').trim();
  if (!s) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} must be a non-empty path`);
  }
  const parts = s.split(/[\\/]+/);
  if (parts.includes('..')) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Path traversal ("..") forbidden in ${label}: ${s}`);
  }
  const abs = path.resolve(s);
  try {
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink for ${label}: ${s}`);
    }
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
    if (err.code !== 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect ${label}: ${err.message}`);
    }
  }
  return abs;
}

export function validateIngestRequest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'IngestRequest must be a JSON object');
  }

  const sourceType = String(raw.source_type || 'file').trim().toLowerCase();
  if (!VALID_SOURCE_TYPES.has(sourceType)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid source_type "${sourceType}" (expected "file" or "url")`,
    );
  }

  const sourcePathRaw = String(raw.source_path || '').trim();
  if (!sourcePathRaw) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'IngestRequest.source_path is required');
  }

  let normalizedSourcePath = sourcePathRaw;
  if (sourceType === 'file') {
    normalizedSourcePath = assertSafeLocalFilePath(sourcePathRaw, 'source_path');
  } else {
    let parsedUrl;
    try {
      parsedUrl = new URL(sourcePathRaw);
    } catch {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid URL in source_path: ${sourcePathRaw}`);
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported URL protocol: ${parsedUrl.protocol}`);
    }
    normalizedSourcePath = parsedUrl.toString();
  }

  const aspect = String(raw.aspect || '9:16').trim();
  if (!VALID_ASPECTS.has(aspect)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid aspect "${aspect}" (expected 9:16, 16:9, 1:1, or 4:5)`,
    );
  }

  const lang = String(raw.lang || 'vi').trim().toLowerCase() || 'vi';
  const projectId = raw.project_id
    ? String(raw.project_id).trim()
    : `prj-${crypto.createHash('sha1').update(`${sourceType}:${normalizedSourcePath}`).digest('hex').slice(0, 12)}`;

  const title = typeof raw.title === 'string' && raw.title.trim()
    ? raw.title.trim().slice(0, 160)
    : (sourceType === 'file' ? path.parse(normalizedSourcePath).name : 'Video URL Project');

  const existingSubtitlesPath = raw.existing_subtitles_path
    ? assertSafeLocalFilePath(raw.existing_subtitles_path, 'existing_subtitles_path')
    : null;

  return {
    contract_version: CONTRACT_VERSION,
    project_id: projectId,
    title,
    source_type: sourceType,
    source_path: normalizedSourcePath,
    aspect,
    lang,
    reuse_existing_transcript: raw.reuse_existing_transcript !== false,
    existing_subtitles_path: existingSubtitlesPath,
    existing_subtitles_text: typeof raw.existing_subtitles_text === 'string' ? raw.existing_subtitles_text : null,
    existing_transcript: raw.existing_transcript ?? null,
    duration_sec: Number.isFinite(Number(raw.duration_sec)) && Number(raw.duration_sec) >= 0 ? Number(raw.duration_sec) : null,
  };
}

function synthesizeWordTimings(text, start, end) {
  const tokens = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return [];
  const span = Math.max(0.05, end - start);
  const step = span / tokens.length;
  return tokens.map((word, idx) => ({
    word,
    start: round3(start + idx * step),
    end: round3(idx === tokens.length - 1 ? end : start + (idx + 1) * step),
    confidence: 1,
  }));
}

export function normalizeCanonicalTranscriptV1(input, meta = {}) {
  const lang = String(meta.lang || input?.lang || 'vi').trim().toLowerCase() || 'vi';
  const origin = String(meta.origin || input?.origin || 'existing_sub').trim() || 'existing_sub';

  let rawSegments = [];
  if (typeof input === 'string') {
    rawSegments = parseSrtOrVtt(input);
  } else if (Array.isArray(input)) {
    rawSegments = input;
  } else if (input && typeof input === 'object') {
    if (Array.isArray(input.segments)) {
      rawSegments = input.segments;
    } else if (Array.isArray(input.cues)) {
      rawSegments = input.cues;
    }
  }

  const normalizedSegments = [];
  for (const seg of rawSegments) {
    if (!seg || typeof seg !== 'object') continue;
    const text = String(seg.text ?? seg.content ?? '').replace(/\s+/g, ' ').trim();
    const start = Math.max(0, Number(seg.start ?? seg.start_sec ?? 0));
    const endRaw = Number(seg.end ?? seg.end_sec ?? start + 0.5);
    if (!text || !Number.isFinite(start) || !Number.isFinite(endRaw)) continue;
    const end = Math.max(start + 0.05, endRaw);

    let words = [];
    if (Array.isArray(seg.words) && seg.words.length > 0) {
      words = seg.words
        .map((w) => {
          const wt = String(w?.word ?? w?.text ?? '').trim();
          const ws = Math.max(start, Number(w?.start ?? start));
          const we = Math.max(ws + 0.02, Math.min(end, Number(w?.end ?? ws + 0.1)));
          if (!wt) return null;
          return {
            word: wt,
            start: round3(ws),
            end: round3(we),
            confidence: Number.isFinite(Number(w?.confidence)) ? Number(w.confidence) : 1,
          };
        })
        .filter(Boolean);
    }
    if (!words.length) {
      words = synthesizeWordTimings(text, start, end);
    }

    normalizedSegments.push({
      id: normalizedSegments.length + 1,
      start: round3(start),
      end: round3(end),
      text,
      words,
    });
  }

  normalizedSegments.sort((a, b) => a.start - b.start || a.end - b.end);
  normalizedSegments.forEach((s, i) => {
    s.id = i + 1;
  });

  const lastEnd = normalizedSegments.length ? normalizedSegments[normalizedSegments.length - 1].end : 0;
  const declaredDur = Number(meta.duration_sec ?? input?.duration_sec ?? 0);
  const durationSec = round3(Math.max(lastEnd, Number.isFinite(declaredDur) ? declaredDur : 0));

  return {
    schema: TRANSCRIPT_SCHEMA,
    contract_version: CONTRACT_VERSION,
    lang,
    origin,
    duration_sec: durationSec,
    text: normalizedSegments.map((s) => s.text).join(' '),
    segments: normalizedSegments,
    created_at: String(meta.created_at || input?.created_at || new Date().toISOString()),
  };
}

function findSidecarSubtitleFile(sourcePath, lang = 'vi') {
  if (!sourcePath || typeof sourcePath !== 'string') return null;
  const parsed = path.parse(sourcePath);
  const candidates = [
    path.join(parsed.dir, `${parsed.name}.${lang}.srt`),
    path.join(parsed.dir, `${parsed.name}.srt`),
    path.join(parsed.dir, `${parsed.name}.${lang}.vtt`),
    path.join(parsed.dir, `${parsed.name}.vtt`),
  ];
  for (const cand of candidates) {
    try {
      const st = fs.lstatSync(cand);
      if (st.isFile() && !st.isSymbolicLink() && st.size > 0) {
        return cand;
      }
    } catch {}
  }
  return null;
}

export function reuseExistingTranscript({
  db = null,
  projectId = null,
  lang = 'vi',
  existingSubtitlesPath = null,
  existingSubtitlesText = null,
  existingTranscript = null,
  sourcePath = null,
} = {}) {
  // Priority 1: Cached CanonicalTranscriptV1 in reels.db
  if (db && projectId && typeof db.getTranscriptCache === 'function') {
    const cached = db.getTranscriptCache(projectId, lang);
    if (cached?.canonical && Array.isArray(cached.canonical.segments) && cached.canonical.segments.length > 0) {
      return {
        reused: true,
        source: 'db_cache',
        transcript: normalizeCanonicalTranscriptV1(cached.canonical, {
          lang,
          origin: cached.origin || cached.canonical.origin || 'existing_sub',
        }),
      };
    }
  }

  // Priority 2: Explicit structured transcript supplied in request
  if (existingTranscript) {
    const normalized = normalizeCanonicalTranscriptV1(existingTranscript, { lang, origin: 'existing_sub' });
    if (normalized.segments.length > 0) {
      if (db && projectId) {
        db.saveTranscriptCache({ project_id: projectId, lang, origin: 'existing_sub', canonical: normalized });
      }
      return { reused: true, source: 'request_transcript', transcript: normalized };
    }
  }

  // Priority 3: Explicit raw SRT/VTT text
  if (typeof existingSubtitlesText === 'string' && existingSubtitlesText.trim()) {
    const normalized = normalizeCanonicalTranscriptV1(existingSubtitlesText, { lang, origin: 'existing_sub' });
    if (normalized.segments.length > 0) {
      if (db && projectId) {
        db.saveTranscriptCache({ project_id: projectId, lang, origin: 'existing_sub', canonical: normalized });
      }
      return { reused: true, source: 'request_subtitles_text', transcript: normalized };
    }
  }

  // Priority 4: Explicit subtitle file path
  if (existingSubtitlesPath) {
    const safeSub = assertSafeLocalFilePath(existingSubtitlesPath, 'existing_subtitles_path');
    if (fs.existsSync(safeSub) && fs.statSync(safeSub).isFile()) {
      const normalized = normalizeCanonicalTranscriptV1(fs.readFileSync(safeSub, 'utf8'), { lang, origin: 'existing_sub' });
      if (normalized.segments.length > 0) {
        if (db && projectId) {
          db.saveTranscriptCache({ project_id: projectId, lang, origin: 'existing_sub', canonical: normalized });
        }
        return { reused: true, source: 'subtitles_file', path: safeSub, transcript: normalized };
      }
    }
  }

  // Priority 5: Sidecar .vi.srt / .srt / .vtt next to source video
  const sidecar = findSidecarSubtitleFile(sourcePath, lang);
  if (sidecar) {
    const normalized = normalizeCanonicalTranscriptV1(fs.readFileSync(sidecar, 'utf8'), { lang, origin: 'existing_sub' });
    if (normalized.segments.length > 0) {
      if (db && projectId) {
        db.saveTranscriptCache({ project_id: projectId, lang, origin: 'existing_sub', canonical: normalized });
      }
      return { reused: true, source: 'sidecar_subtitles', path: sidecar, transcript: normalized };
    }
  }

  return { reused: false, source: null, transcript: null };
}

export function validateClipBatchRequest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'ClipBatchRequest must be a JSON object');
  }
  const projectId = String(raw.project_id || '').trim();
  if (!projectId) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'ClipBatchRequest.project_id is required');
  }
  if (!Array.isArray(raw.clips) || raw.clips.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'ClipBatchRequest.clips must be a non-empty array');
  }

  const aspect = String(raw.aspect || '9:16').trim();
  if (!VALID_ASPECTS.has(aspect)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported batch aspect "${aspect}"`);
  }

  const targetLufs = raw.target_lufs === undefined ? -14 : Number(raw.target_lufs);
  if (!Number.isFinite(targetLufs) || targetLufs < -24 || targetLufs > -9) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'target_lufs must be within [-24, -9]');
  }

  const clips = raw.clips.map((c, idx) => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}] must be an object`);
    }
    const startSec = Number(c.start_sec);
    const endSec = Number(c.end_sec);
    const trimStart = c.trim_start === undefined ? 0 : Number(c.trim_start);
    if (!Number.isFinite(startSec) || startSec < 0) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}].start_sec must be >= 0`);
    }
    if (!Number.isFinite(endSec) || endSec <= startSec) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}].end_sec must be > start_sec`);
    }
    if (!Number.isFinite(trimStart) || trimStart < 0 || trimStart >= endSec - startSec) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}].trim_start must be in [0, duration)`);
    }
    const fitMode = String(c.fit_mode || raw.fit_mode || 'crop').trim();
    if (!VALID_FIT_MODES.has(fitMode)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `clips[${idx}].fit_mode "${fitMode}" must be crop|blur|split`);
    }
    const captionStyle = String(c.caption_style || raw.caption_style || 'karaoke').trim();
    if (!VALID_CAPTION_STYLES.has(captionStyle)) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `clips[${idx}].caption_style "${captionStyle}" must be karaoke|hormozi|editorial|clean|none`,
      );
    }
    const hookScore = c.hook_score === undefined ? 50 : Math.max(0, Math.min(100, Number(c.hook_score) || 0));
    return {
      id: String(c.id || `clip-${idx + 1}-${crypto.randomBytes(3).toString('hex')}`),
      collection_id: c.collection_id ? String(c.collection_id) : (raw.collection_id ? String(raw.collection_id) : null),
      title: String(c.title || `Clip ${idx + 1}`).trim().slice(0, 140),
      hook_score: Number(hookScore.toFixed(1)),
      start_sec: round3(startSec),
      end_sec: round3(endSec),
      trim_start: round3(trimStart),
      fit_mode: fitMode,
      caption_style: captionStyle,
      export_capcut: c.export_capcut !== undefined ? Boolean(c.export_capcut) : Boolean(raw.export_capcut),
    };
  });

  return {
    contract_version: CONTRACT_VERSION,
    project_id: projectId,
    collection_id: raw.collection_id ? String(raw.collection_id) : null,
    aspect,
    target_lufs: targetLufs,
    export_capcut: Boolean(raw.export_capcut),
    clips,
  };
}

export function scoreClipHookText(text, durationSec = 20) {
  const clean = String(text || '').trim();
  let score = 48;
  for (const pat of VN_HOOK_PATTERNS) {
    if (pat.test(clean)) score += 11;
  }
  const wordCount = clean ? clean.split(/\s+/).filter(Boolean).length : 0;
  if (wordCount >= 8 && wordCount <= 90) score += 8;
  if (durationSec >= 12 && durationSec <= 45) score += 9;
  else if (durationSec >= 3 && durationSec < 12) score += 4;
  return Number(Math.max(10, Math.min(100, score)).toFixed(1));
}

export function createLocalProcessorAdapter({ db = null, whisperRunner = null, clipExecutor = null } = {}) {
  return {
    contractVersion: CONTRACT_VERSION,
    mode: 'local-mit',

    async ingest(rawReq) {
      const req = validateIngestRequest(rawReq);
      let sizeBytes = 0;
      let sha256 = null;
      if (req.source_type === 'file' && fs.existsSync(req.source_path) && fs.statSync(req.source_path).isFile()) {
        sizeBytes = fs.statSync(req.source_path).size;
        sha256 = sha256File(req.source_path);
      }

      let project = {
        id: req.project_id,
        title: req.title,
        source_type: req.source_type,
        source_path: req.source_path,
        duration_sec: req.duration_sec ?? 0,
        aspect: req.aspect,
        status: 'ingested',
      };

      if (db && typeof db.upsertProject === 'function') {
        project = db.upsertProject(project);
        if (typeof db.upsertMediaAsset === 'function') {
          const existingAsset = sha256 && typeof db.findMediaAssetBySha256 === 'function'
            ? db.findMediaAssetBySha256(project.id, sha256)
            : null;
          if (!existingAsset) {
            db.upsertMediaAsset({
              project_id: project.id,
              role: 'source',
              path: req.source_path,
              size_bytes: sizeBytes,
              sha256,
              meta: { source_type: req.source_type, aspect: req.aspect },
            });
          }
        }
      }

      let transcript = null;
      let transcriptReused = false;
      let transcriptSource = null;
      let whisperInvoked = false;

      if (req.reuse_existing_transcript) {
        const reused = reuseExistingTranscript({
          db,
          projectId: project.id,
          lang: req.lang,
          existingSubtitlesPath: req.existing_subtitles_path,
          existingSubtitlesText: req.existing_subtitles_text,
          existingTranscript: req.existing_transcript,
          sourcePath: req.source_type === 'file' ? req.source_path : null,
        });
        if (reused.reused) {
          transcript = reused.transcript;
          transcriptReused = true;
          transcriptSource = reused.source;
        }
      }

      if (!transcript && typeof whisperRunner === 'function') {
        whisperInvoked = true;
        const asrOut = await whisperRunner(req);
        transcript = normalizeCanonicalTranscriptV1(asrOut, { lang: req.lang, origin: 'whisper_vi' });
        transcriptSource = 'whisper_vi';
        if (db && typeof db.saveTranscriptCache === 'function') {
          db.saveTranscriptCache({
            project_id: project.id,
            lang: req.lang,
            origin: 'whisper_vi',
            canonical: transcript,
          });
        }
      }

      if (!transcript) {
        transcript = normalizeCanonicalTranscriptV1([], {
          lang: req.lang,
          origin: 'none',
          duration_sec: req.duration_sec ?? 0,
        });
      }

      const finalDuration = Math.max(project.duration_sec || 0, transcript.duration_sec || 0);
      if (db && finalDuration > (project.duration_sec || 0)) {
        project = db.upsertProject({ ...project, duration_sec: finalDuration });
      }

      return {
        contract_version: CONTRACT_VERSION,
        mode: 'local-mit',
        project,
        transcript,
        transcript_reused: transcriptReused,
        transcript_source: transcriptSource,
        whisper_invoked: whisperInvoked,
      };
    },

    async executeClipBatch(rawBatchReq, { dryRun = false, onProgress = null } = {}) {
      const batch = validateClipBatchRequest(rawBatchReq);
      let task = null;
      if (db && typeof db.createRenderTask === 'function') {
        task = db.createRenderTask({
          project_id: batch.project_id,
          job_type: 'clip-batch',
          payload: {
            clips_count: batch.clips.length,
            aspect: batch.aspect,
            export_capcut: batch.export_capcut,
            dry_run: dryRun,
          },
          state: 'running',
          progress_pct: 5,
          attempts: 1,
        });
      }

      const results = [];
      try {
        for (let i = 0; i < batch.clips.length; i++) {
          const clip = batch.clips[i];
          if (db && typeof db.upsertClipJob === 'function') {
            db.upsertClipJob({
              ...clip,
              project_id: batch.project_id,
              status: dryRun ? 'planned' : 'running',
            });
          }

          let execOut = { output_mp4: null, capcut_draft_dir: null };
          if (!dryRun && typeof clipExecutor === 'function') {
            execOut = (await clipExecutor(clip, batch, i)) || execOut;
          }

          const finalStatus = dryRun ? 'planned' : 'done';
          const savedClip = db && typeof db.upsertClipJob === 'function'
            ? db.upsertClipJob({
                ...clip,
                project_id: batch.project_id,
                status: finalStatus,
                output_mp4: execOut.output_mp4 || null,
                capcut_draft_dir: execOut.capcut_draft_dir || null,
              })
            : { ...clip, project_id: batch.project_id, status: finalStatus, ...execOut };

          results.push(savedClip);
          const pct = Math.round(((i + 1) / batch.clips.length) * 100);
          if (db && task) {
            db.updateRenderTask(task.id, { progress_pct: pct });
          }
          if (typeof onProgress === 'function') {
            onProgress({ completed: i + 1, total: batch.clips.length, progress_pct: pct, clip: savedClip });
          }
        }

        if (db && task) {
          task = db.updateRenderTask(task.id, { state: 'done', progress_pct: 100 });
        }
        return {
          contract_version: CONTRACT_VERSION,
          mode: 'local-mit',
          project_id: batch.project_id,
          task,
          clips: results,
          dry_run: dryRun,
        };
      } catch (err) {
        if (db && task) {
          db.updateRenderTask(task.id, {
            state: 'failed',
            error_user: err instanceof Error ? err.message : String(err),
          });
        }
        throw err;
      }
    },
  };
}
