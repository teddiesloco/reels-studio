// Reels Studio v4.0 — Workbench Module: Local Review Studio (strict 127.0.0.1 + timingSafeEqual + Host/Origin checks + reels.db Persistence + Orphan Reaper + Hardware Profile + Zero-Token Editor + Agent Dispatch)

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openReelsDb } from '../core/db.mjs';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { detectHardwareProfile } from '../core/hardware-profile.mjs';
import { createOrphanReaper, formatUserError } from '../core/orphan-reaper.mjs';
import { ensureContainedNonSymlink, ensureDirSafe, safeWriteText } from '../core/paths.mjs';
import { getReviewStatus } from './quality.mjs';

const STUDIO_HTML_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/studio.html');

const STUDIO_BIND_HOST = '127.0.0.1';
const STUDIO_DEFAULT_PORT = 7717;
const MAX_BODY_BYTES = 64 * 1024;

const MIME_MAP = Object.freeze({
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
});

export function loadProjectComments(projectDir) {
  const absProj = path.resolve(projectDir);
  // Enforce non-symlink containment before reading review/comments.json
  const filePath = ensureContainedNonSymlink(path.join('review', 'comments.json'), absProj);
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed?.comments) ? parsed.comments : [];
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
    if (err.code === 'ENOENT') return [];
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot read project comments: ${err.message}`);
  }
}

export function saveProjectComments(projectDir, comments) {
  const absProj = path.resolve(projectDir);
  const filePath = ensureContainedNonSymlink(path.join('review', 'comments.json'), absProj);
  ensureDirSafe(path.join(absProj, 'review'), absProj);
  safeWriteText(filePath, `${JSON.stringify({ version: '2.0.0', comments }, null, 2)}\n`, { rootDir: absProj });
  return filePath;
}

function timingSafeCompare(candidate, expected) {
  if (typeof candidate !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    crypto.timingSafeEqual(b, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function parseCookiesStrict(header) {
  const map = {};
  if (!header) return map;
  for (const part of String(header).split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) {
      const k = part.slice(0, eq).trim();
      const rawVal = part.slice(eq + 1).trim();
      try {
        map[k] = decodeURIComponent(rawVal);
      } catch {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Malformed percent-encoding in Cookie header');
      }
    }
  }
  return map;
}

function extractToken(req, urlObj) {
  const cookies = parseCookiesStrict(req.headers.cookie);
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const qTok = urlObj.searchParams.get('token');
  if (qTok) return qTok;
  if (cookies.reels_studio_token) return cookies.reels_studio_token;
  return null;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Request body exceeds 64KB limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Malformed JSON request body'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function listProjectMedia(projectDir) {
  const absProj = path.resolve(projectDir);
  if (!fs.existsSync(absProj)) return [];
  return fs
    .readdirSync(absProj, { withFileTypes: true })
    .filter((d) => d.isFile() && /\.(mp4|mov|webm|jpg|jpeg|png|wav|mp3)$/i.test(d.name))
    .map((d) => {
      const full = path.join(absProj, d.name);
      return { name: d.name, size_bytes: fs.statSync(full).size };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function renderStudioHtml(port) {
  return fs.readFileSync(STUDIO_HTML_PATH, 'utf8').replaceAll('__STUDIO_PORT__', String(port));
}

function sanitizeSlug(raw, fallback = 'job') {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned || fallback;
}

function resolveProjectFile(absProj, filename) {
  const name = String(filename || '').trim();
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, 'Invalid project filename');
  }
  const full = ensureContainedNonSymlink(name, absProj);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Project file not found: ${name}`);
  }
  return { name, full };
}

function taskRowToJob(row) {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  const statusMap = {
    queued: 'queued',
    running: 'running',
    done: 'done',
    failed: 'error',
    canceled: 'canceled',
    interrupted: 'interrupted',
  };
  return {
    id: row.id,
    project_id: row.project_id || null,
    action: row.job_type,
    status: statusMap[row.state] || row.state,
    state: row.state,
    progress_pct: Number(row.progress_pct ?? 0),
    attempts: Number(row.attempts ?? 0),
    pid: row.pid ?? null,
    queued_at: row.created_at,
    started_at: payload.started_at || row.created_at,
    finished_at: payload.finished_at || (['done', 'failed', 'canceled', 'interrupted'].includes(row.state) ? row.updated_at : null),
    output_file: payload.output_file || null,
    summary: payload.summary || row.error_user || row.job_type,
    error: row.error_user || null,
    error_user: row.error_user || null,
    fix_step: payload.fix_step || null,
    stderr_tail: row.stderr_tail || null,
    result: payload.result ?? null,
  };
}

function jobStatusToTaskState(status) {
  if (status === 'error') return 'failed';
  if (['queued', 'running', 'done', 'failed', 'canceled', 'interrupted'].includes(status)) return status;
  return 'queued';
}

export async function createStudioServer({
  projectDir,
  port = STUDIO_DEFAULT_PORT,
  token,
  kernel = null,
  dbPath = null,
  forceJsonFallback = false,
} = {}) {
  if (!projectDir) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--project <dir> is required');
  }
  const absProj = path.resolve(projectDir);
  if (!fs.existsSync(absProj) || !fs.statSync(absProj).isDirectory()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Project directory not found: ${projectDir}`);
  }
  const envToken = typeof process.env.REELS_STUDIO_TOKEN === 'string' && process.env.REELS_STUDIO_TOKEN.trim().length >= 16
    ? process.env.REELS_STUDIO_TOKEN.trim()
    : null;
  const sessionToken = token || envToken || crypto.randomBytes(24).toString('hex');

  const db = openReelsDb({ projectDir: absProj, dbPath: dbPath || undefined, forceJsonFallback });
  const defaultProjectId = `prj-${crypto.createHash('sha1').update(absProj).digest('hex').slice(0, 12)}`;
  db.upsertProject({
    id: defaultProjectId,
    title: path.basename(absProj) || 'Reels Studio Project',
    source_type: 'file',
    source_path: absProj,
    aspect: '9:16',
    status: 'ready',
  });
  for (const m of listProjectMedia(absProj)) {
    const assetId = `ast-${crypto.createHash('sha1').update(`${defaultProjectId}:${m.name}`).digest('hex').slice(0, 12)}`;
    db.upsertMediaAsset({
      id: assetId,
      project_id: defaultProjectId,
      role: /\.(wav|mp3)$/i.test(m.name) ? 'voice' : (/\.(jpg|jpeg|png)$/i.test(m.name) ? 'thumb' : 'source'),
      path: path.join(absProj, m.name),
      size_bytes: m.size_bytes,
      meta: { filename: m.name },
    });
  }

  const reaper = createOrphanReaper({ db });
  const startupRecovery = await reaper.reapFromDb({
    markState: 'interrupted',
    reason: 'Phiên trước đã dừng đột ngột khi tác vụ đang chạy. Vui lòng chạy lại tác vụ này.',
  });
  const hardwareProfile = detectHardwareProfile({ probeFfmpeg: true });

  let actualPort = port;
  const recentJobs = [];
  const jobStore = new Map();
  const asyncQueue = [];
  const sseClients = new Map();
  let activeAsyncWorkers = 0;
  const MAX_ASYNC_CONCURRENCY = 1;
  let cachedDoctor = null;

  for (const row of db.listRenderTasks({ limit: 40 })) {
    const hydrated = taskRowToJob(row);
    recentJobs.push(hydrated);
    jobStore.set(hydrated.id, hydrated);
  }

  const syncJobToDb = (entry) => {
    if (!entry || !entry.id) return null;
    const state = jobStatusToTaskState(entry.state || entry.status);
    entry.state = state;
    const progress = entry.progress_pct !== undefined
      ? entry.progress_pct
      : (state === 'done' ? 100 : (state === 'running' ? 25 : 0));
    entry.progress_pct = progress;
    const payload = {
      summary: entry.summary || '',
      output_file: entry.output_file || null,
      started_at: entry.started_at || null,
      finished_at: entry.finished_at || null,
      fix_step: entry.fix_step || null,
    };
    const existing = db.getRenderTask(entry.id);
    if (!existing) {
      return db.createRenderTask({
        id: entry.id,
        project_id: entry.project_id || defaultProjectId,
        job_type: entry.action || 'studio-job',
        payload,
        state,
        progress_pct: progress,
        attempts: entry.attempts ?? (state === 'running' ? 1 : 0),
        pid: entry.pid ?? null,
        error_user: entry.error_user || entry.error || null,
        stderr_tail: entry.stderr_tail || null,
      });
    }
    return db.updateRenderTask(entry.id, {
      payload,
      state,
      progress_pct: progress,
      attempts: entry.attempts ?? existing.attempts,
      pid: entry.pid !== undefined ? entry.pid : existing.pid,
      error_user: entry.error_user ?? entry.error ?? existing.error_user,
      stderr_tail: entry.stderr_tail ?? existing.stderr_tail,
    });
  };

  const pushJob = (entry) => {
    const idx = recentJobs.findIndex((j) => j.id === entry.id);
    if (idx >= 0) recentJobs.splice(idx, 1);
    recentJobs.unshift(entry);
    if (recentJobs.length > 40) recentJobs.length = 40;
    if (entry && entry.id) jobStore.set(entry.id, entry);
    syncJobToDb(entry);
  };

  const emitJobEvent = (job) => {
    syncJobToDb(job);
    const clients = sseClients.get(job.id);
    if (!clients || !clients.size) return;
    const payload = `event: job\ndata: ${JSON.stringify(job)}\n\n`;
    for (const c of [...clients]) {
      try {
        c.res.write(payload);
        if (['done', 'error', 'canceled', 'interrupted'].includes(job.status)) {
          clearInterval(c.heartbeat);
          c.res.end();
          clients.delete(c);
        }
      } catch {
        clearInterval(c.heartbeat);
        clients.delete(c);
      }
    }
    if (!clients.size) sseClients.delete(job.id);
  };

  const sendJson = (res, statusCode, payload, extraHeaders = {}) => {
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    });
    res.end(body);
  };

  const server = http.createServer(async (req, res) => {
    try {
      const allowedHosts = new Set([`${STUDIO_BIND_HOST}:${actualPort}`, `localhost:${actualPort}`]);
      const allowedOrigins = new Set([`http://${STUDIO_BIND_HOST}:${actualPort}`, `http://localhost:${actualPort}`]);

      // 1. Host header check (blocks DNS rebinding)
      const reqHost = String(req.headers.host || '').toLowerCase();
      if (!allowedHosts.has(reqHost)) {
        return sendJson(res, 403, {
          ok: false,
          error: { code: ERROR_CODES.INPUT_INVALID, message: 'Forbidden Host header' },
        });
      }

      // 2. Origin header check (blocks CSRF)
      const reqOrigin = req.headers.origin;
      if (reqOrigin !== undefined && !allowedOrigins.has(String(reqOrigin).toLowerCase())) {
        return sendJson(res, 403, {
          ok: false,
          error: { code: ERROR_CODES.INPUT_INVALID, message: 'Forbidden Origin header' },
        });
      }

      // 3. Parse URL & validate raw percent-encoding on path and query strictly (-> 400 on malformed %E0%A4%A / %ZZ)
      let urlObj;
      try {
        const rawReqUrl = String(req.url || '/');
        const qIdx = rawReqUrl.indexOf('?');
        if (qIdx !== -1) {
          const rawQuery = rawReqUrl.slice(qIdx + 1).split('#')[0];
          for (const part of rawQuery.split('&')) {
            if (!part) continue;
            for (const piece of part.split('=')) {
              decodeURIComponent(piece.replace(/\+/g, ' '));
            }
          }
        }
        urlObj = new URL(rawReqUrl, `http://${STUDIO_BIND_HOST}:${actualPort}`);
        decodeURIComponent(urlObj.pathname);
      } catch {
        return sendJson(res, 400, {
          ok: false,
          error: { code: ERROR_CODES.INPUT_INVALID, message: 'Malformed request URL' },
        });
      }

      // 4. Constant-time session token check (strict cookie percent-decoding -> 400 on malformed cookie)
      let providedToken;
      try {
        providedToken = extractToken(req, urlObj);
      } catch (err) {
        return sendJson(res, 400, {
          ok: false,
          error: { code: ERROR_CODES.INPUT_INVALID, message: err.message || 'Malformed request headers' },
        });
      }
      if (!providedToken || !timingSafeCompare(providedToken, sessionToken)) {
        return sendJson(res, 401, {
          ok: false,
          error: { code: ERROR_CODES.INPUT_INVALID, message: 'Unauthorized: missing or invalid session token' },
        });
      }

      if (req.method === 'GET' && urlObj.pathname === '/') {
        const html = renderStudioHtml(actualPort);
        const hdrs = {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
        };
        if (urlObj.searchParams.get('token')) {
          hdrs['Set-Cookie'] = `reels_studio_token=${encodeURIComponent(sessionToken)}; HttpOnly; SameSite=Strict; Path=/`;
        }
        res.writeHead(200, hdrs);
        res.end(html);
        return;
      }

      if (req.method === 'GET' && urlObj.pathname === '/api/state') {
        const review = getReviewStatus(absProj);
        const media = listProjectMedia(absProj);
        const comments = loadProjectComments(absProj);
        let liveParams = null;
        try {
          const lpPath = ensureContainedNonSymlink('live-params.json', absProj);
          if (fs.existsSync(lpPath) && fs.statSync(lpPath).isFile()) {
            liveParams = JSON.parse(fs.readFileSync(lpPath, 'utf8'));
          }
        } catch {}
        return sendJson(res, 200, {
          ok: true,
          version: kernel?.version || '4.0.0',
          project: absProj,
          project_name: path.basename(absProj),
          default_project_id: defaultProjectId,
          db_backend: db.backend,
          hardware_profile: hardwareProfile,
          host: STUDIO_BIND_HOST,
          port: actualPort,
          gates: review.gates,
          media,
          comments,
          jobs: recentJobs,
          tasks: db.listRenderTasks({ limit: 30 }),
          recovered_tasks: startupRecovery.tasks,
          live_params: liveParams,
        });
      }

      if (req.method === 'GET' && urlObj.pathname === '/api/projects') {
        const includeDeleted = urlObj.searchParams.get('include_deleted') === '1' || urlObj.searchParams.get('include_deleted') === 'true';
        return sendJson(res, 200, {
          ok: true,
          default_project_id: defaultProjectId,
          db_backend: db.backend,
          projects: db.listProjects({ includeDeleted }),
        });
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/projects') {
        const body = await readJsonBody(req);
        const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 160) : '';
        if (!title) {
          return sendJson(res, 400, { ok: false, error: { code: ERROR_CODES.INPUT_INVALID, message: 'title is required' } });
        }
        const created = db.upsertProject({
          id: typeof body.id === 'string' && body.id.trim() ? body.id.trim() : undefined,
          title,
          source_type: body.source_type === 'url' ? 'url' : 'file',
          source_path: typeof body.source_path === 'string' ? body.source_path : absProj,
          duration_sec: Number(body.duration_sec || 0) || 0,
          aspect: ['9:16', '16:9', '1:1', '4:5'].includes(body.aspect) ? body.aspect : '9:16',
          status: typeof body.status === 'string' && body.status.trim() ? body.status.trim() : 'ready',
        });
        return sendJson(res, 201, { ok: true, project: created });
      }

      if (req.method === 'DELETE' && urlObj.pathname.startsWith('/api/projects/')) {
        const projectId = decodeURIComponent(urlObj.pathname.slice('/api/projects/'.length));
        const deleted = db.softDeleteProject(projectId);
        if (!deleted) {
          return sendJson(res, 404, { ok: false, error: { code: ERROR_CODES.SOURCE_INVALID, message: `Project not found: ${projectId}` } });
        }
        return sendJson(res, 200, { ok: true, project: deleted });
      }

      if (req.method === 'GET' && urlObj.pathname.startsWith('/api/projects/') && urlObj.pathname.endsWith('/clips')) {
        const rawId = urlObj.pathname.slice('/api/projects/'.length, -'/clips'.length);
        const projectId = decodeURIComponent(rawId);
        const project = db.getProject(projectId, { includeDeleted: true });
        if (!project) {
          return sendJson(res, 404, { ok: false, error: { code: ERROR_CODES.SOURCE_INVALID, message: `Project not found: ${projectId}` } });
        }
        const collectionId = urlObj.searchParams.get('collection_id') || null;
        const statusFilter = urlObj.searchParams.get('status') || null;
        return sendJson(res, 200, {
          ok: true,
          project_id: projectId,
          project,
          clips: db.listClipJobs(projectId, { collectionId, status: statusFilter }),
        });
      }

      if (req.method === 'GET' && urlObj.pathname === '/api/tasks') {
        const projectId = urlObj.searchParams.get('project_id') || null;
        const stateFilter = urlObj.searchParams.get('state') || null;
        return sendJson(res, 200, {
          ok: true,
          db_backend: db.backend,
          recovered_on_boot: startupRecovery,
          tasks: db.listRenderTasks({ projectId, state: stateFilter, limit: 50 }),
        });
      }

      if (req.method === 'POST' && urlObj.pathname.startsWith('/api/tasks/') && urlObj.pathname.endsWith('/cancel')) {
        const rawId = urlObj.pathname.slice('/api/tasks/'.length, -'/cancel'.length);
        const taskId = decodeURIComponent(rawId);
        const body = await readJsonBody(req);
        const reason = typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim().slice(0, 200)
          : 'Người dùng đã hủy tác vụ';

        // Remove if still pending in async queue
        const qIdx = asyncQueue.findIndex((item) => item.job.id === taskId);
        if (qIdx >= 0) {
          asyncQueue.splice(qIdx, 1);
        }

        const existingJob = jobStore.get(taskId);
        const existingTask = db.getRenderTask(taskId);
        if (!existingJob && !existingTask) {
          return sendJson(res, 404, {
            ok: false,
            error: { code: ERROR_CODES.SOURCE_INVALID, message: `Task not found: ${taskId}` },
          });
        }

        const cancelOut = await reaper.cancelTask(taskId, reason);
        const updatedTask = cancelOut.task || db.cancelRenderTask(taskId, reason);
        if (existingJob) {
          existingJob.status = 'canceled';
          existingJob.state = 'canceled';
          existingJob.finished_at = new Date().toISOString();
          existingJob.error_user = reason;
          existingJob.error = reason;
          existingJob.summary = reason;
          emitJobEvent(existingJob);
        }
        return sendJson(res, 200, {
          ok: true,
          task_id: taskId,
          state: 'canceled',
          killed_pid: cancelOut.killedPid,
          task: updatedTask,
          job: existingJob || (updatedTask ? taskRowToJob(updatedTask) : null),
        });
      }

      if (req.method === 'GET' && urlObj.pathname === '/api/info') {
        let concepts = [];
        let marketingKits = [];
        let imageProviders = [];
        let videoProviders = [];
        let fxCatalog = [];
        let fxCategories = {};
        let explainerStyles = [];
        let colorThemes = [];
        let agentStatus = null;
        let vaultStatus = null;
        let budgetInfo = null;
        let tonalPresets = [];
        let tonalSfxTypes = [];
        let director3dGuides = [];
        if (kernel) {
          try {
            const cRes = await kernel.runCommand('concept', ['ls'], {});
            concepts = Array.isArray(cRes?.concepts) ? cRes.concepts : [];
          } catch {}
          try {
            const mRes = await kernel.runCommand('marketing-kit', ['ls'], {});
            marketingKits = Array.isArray(mRes?.templates) ? mRes.templates : [];
          } catch {}
          try {
            const iRes = await kernel.runCommand('image', ['ls'], {});
            imageProviders = Array.isArray(iRes?.providers) ? iRes.providers : [];
          } catch {}
          try {
            const vRes = await kernel.runCommand('video-ai', ['ls'], {});
            videoProviders = Array.isArray(vRes?.providers) ? vRes.providers : [];
          } catch {}
          try {
            const fxSvc = kernel.getService('fx-studio');
            if (fxSvc) {
              fxCatalog = Array.isArray(fxSvc.FX_CATALOG) ? fxSvc.FX_CATALOG : [];
              fxCategories = fxSvc.FX_CATEGORIES || {};
              explainerStyles = Array.isArray(fxSvc.EXPLAINER_STYLES) ? fxSvc.EXPLAINER_STYLES : [];
              colorThemes = fxSvc.COLOR_THEMES
                ? Object.entries(fxSvc.COLOR_THEMES).map(([id, cfg]) => ({ id, ...cfg }))
                : [];
            }
          } catch {}
          try {
            agentStatus = await kernel.runCommand('agent', ['status'], {});
          } catch {}
          try {
            vaultStatus = await kernel.runCommand('vault', ['status'], {});
          } catch {}
          try {
            budgetInfo = await kernel.runCommand('budget', ['show'], {});
          } catch {}
          try {
            const tonalSvc = kernel.getService('tonal-sfx');
            if (tonalSvc) {
              tonalPresets = Object.values(tonalSvc.TONAL_PRESETS || {});
              tonalSfxTypes = Array.isArray(tonalSvc.TONAL_SFX_TYPES) ? tonalSvc.TONAL_SFX_TYPES : [];
            }
          } catch {}
          try {
            const d3 = await kernel.runCommand('director3d', ['guides', 'ls'], {});
            director3dGuides = d3.guides || [];
          } catch {}
          if (!cachedDoctor) {
            try {
              cachedDoctor = await kernel.runCommand('doctor', [], {});
            } catch {}
          }
        }
        return sendJson(res, 200, {
          ok: true,
          version: kernel?.version || '4.0.0',
          workspaces_count: 18,
          default_project_id: defaultProjectId,
          db_backend: db.backend,
          hardware_profile: hardwareProfile,
          recovered_on_boot: startupRecovery.recoveredCount,
          async_queue: { max_concurrency: MAX_ASYNC_CONCURRENCY, active: activeAsyncWorkers, queued: asyncQueue.length },
          plugins: kernel?.plugins || [],
          concepts,
          marketing_kits: marketingKits,
          image_providers: imageProviders,
          video_providers: videoProviders,
          fx_catalog: fxCatalog,
          fx_categories: fxCategories,
          explainer_styles: explainerStyles,
          color_themes: colorThemes,
          tonal_presets: tonalPresets,
          tonal_sfx_types: tonalSfxTypes,
          director3d_guides: director3dGuides,
          agent_status: agentStatus,
          vault_status: vaultStatus,
          budget: budgetInfo,
          doctor: cachedDoctor,
        });
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/theme-swap') {
        if (!kernel) {
          return sendJson(res, 503, {
            ok: false,
            error: { code: ERROR_CODES.RENDER_FAILED, message: 'Studio kernel bridge unavailable in standalone test mode' },
          });
        }
        const body = await readJsonBody(req);
        const stamp = crypto.randomBytes(2).toString('hex');
        const flagsObj = { project: absProj };
        if (typeof body.theme === 'string' && body.theme.trim()) flagsObj.theme = body.theme.trim();
        if (typeof body.title === 'string') flagsObj.title = body.title.slice(0, 120);
        if (typeof body.subtitle === 'string') flagsObj.subtitle = body.subtitle.slice(0, 180);
        if (body.text_x !== undefined && body.text_x !== '') flagsObj['text-x'] = String(Number(body.text_x));
        if (body.text_y !== undefined && body.text_y !== '') flagsObj['text-y'] = String(Number(body.text_y));
        if (body.font_scale !== undefined && body.font_scale !== '') flagsObj['font-scale'] = String(Number(body.font_scale));
        if (typeof body.accent === 'string' && body.accent.trim()) flagsObj.accent = body.accent.trim();
        if (typeof body.apply_html === 'string' && body.apply_html.trim()) {
          flagsObj['apply-html'] = ensureContainedNonSymlink(body.apply_html.trim(), absProj);
        }
        let videoOutName = null;
        if (typeof body.apply_video === 'string' && body.apply_video.trim()) {
          const src = resolveProjectFile(absProj, body.apply_video.trim());
          const base = sanitizeSlug(path.parse(src.name).name, 'clip');
          const themeSlug = sanitizeSlug(flagsObj.theme || 'themed', 'themed');
          videoOutName = `theme-${themeSlug}-${base}-${stamp}.mp4`;
          flagsObj['apply-video'] = src.full;
          flagsObj.out = ensureContainedNonSymlink(videoOutName, absProj);
        }
        const job = {
          id: `job-${Date.now().toString(36)}-${stamp}`,
          action: 'theme-swap',
          status: 'running',
          started_at: new Date().toISOString(),
          finished_at: null,
          output_file: videoOutName,
          summary: '',
        };
        pushJob(job);
        try {
          const result = await kernel.runCommand('theme-swap', [], flagsObj);
          job.status = 'done';
          job.state = 'done';
          job.progress_pct = 100;
          job.finished_at = new Date().toISOString();
          job.summary = `Zero-Token Theme ${result.theme || flagsObj.theme || 'custom'} (0 token)`;
          syncJobToDb(job);
          return sendJson(res, 200, {
            ok: true,
            tokens_used: 0,
            llm_calls: 0,
            job,
            result,
          });
        } catch (err) {
          const uErr = formatUserError(err);
          job.status = 'error';
          job.state = 'failed';
          job.finished_at = new Date().toISOString();
          job.error_user = uErr.error_user;
          job.fix_step = uErr.fix_step;
          job.stderr_tail = uErr.stderr_tail;
          job.summary = uErr.error_user;
          syncJobToDb(job);
          throw err;
        }
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/agent-dispatch') {
        if (!kernel) {
          return sendJson(res, 503, {
            ok: false,
            error: { code: ERROR_CODES.RENDER_FAILED, message: 'Studio kernel bridge unavailable in standalone test mode' },
          });
        }
        const body = await readJsonBody(req);
        const agent = typeof body.agent === 'string' && body.agent.trim() ? body.agent.trim() : 'auto';
        let prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
        const commentId = typeof body.comment_id === 'string' && body.comment_id.trim() ? body.comment_id.trim() : null;
        let linkedComment = null;
        if (commentId) {
          const allComments = loadProjectComments(absProj);
          linkedComment = allComments.find((c) => c.id === commentId) || null;
          if (!prompt && linkedComment) {
            const coordPart =
              typeof linkedComment.x_pct === 'number' && typeof linkedComment.y_pct === 'number'
                ? ` tại tọa độ khung hình (x=${linkedComment.x_pct}%, y=${linkedComment.y_pct}%)`
                : '';
            const filePart = linkedComment.file ? ` trong tệp ${linkedComment.file}` : '';
            prompt = `Sửa ghim #${linkedComment.id}${filePart} ở mốc ${linkedComment.time_sec}s${coordPart}: "${linkedComment.text}". Render lại và kiểm định QC.`;
          }
        }
        if (!prompt) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Cần nhập lệnh prompt cho Agent');
        }
        const dryRun = Boolean(body.dry_run);
        const timeoutSec = Math.max(5, Math.min(600, Number.parseInt(String(body.timeout_sec ?? 120), 10) || 120));
        const stamp = crypto.randomBytes(2).toString('hex');
        const job = {
          id: `job-${Date.now().toString(36)}-${stamp}`,
          action: 'agent-dispatch',
          status: 'running',
          started_at: new Date().toISOString(),
          finished_at: null,
          output_file: null,
          summary: '',
        };
        pushJob(job);
        try {
          const result = await kernel.runCommand('agent', ['dispatch'], {
            agent,
            prompt,
            cwd: absProj,
            'timeout-sec': String(timeoutSec),
            ...(dryRun ? { 'dry-run': true } : {}),
          });
          if (linkedComment) {
            const refreshed = loadProjectComments(absProj);
            const target = refreshed.find((c) => c.id === linkedComment.id);
            if (target) {
              target.last_dispatched_at = new Date().toISOString();
              target.last_dispatch_agent = result.agent || agent;
              saveProjectComments(absProj, refreshed);
            }
          }
          job.status = 'done';
          job.state = 'done';
          job.progress_pct = 100;
          job.finished_at = new Date().toISOString();
          job.summary = `Agent ${result.agent || agent}${linkedComment ? ` · ghim #${linkedComment.id}` : ''}${dryRun ? ' (dry-run)' : ''}`;
          syncJobToDb(job);
          return sendJson(res, 200, { ok: true, job, result, comment_id: linkedComment?.id || null });
        } catch (err) {
          const uErr = formatUserError(err);
          job.status = 'error';
          job.state = 'failed';
          job.finished_at = new Date().toISOString();
          job.error_user = uErr.error_user;
          job.fix_step = uErr.fix_step;
          job.stderr_tail = uErr.stderr_tail;
          job.summary = uErr.error_user;
          syncJobToDb(job);
          throw err;
        }
      }

      const runStudioAction = async (action, p, job) => {
        const stamp = crypto.randomBytes(2).toString('hex');
        let result;
        if (action === 'director3d-init') {
          const folder = sanitizeSlug(p.dir || p.title || 'series-3d', 'series-3d');
          const outDir = ensureContainedNonSymlink(folder, absProj);
          result = await kernel.runCommand('director3d', ['init', outDir], {
            title: typeof p.title === 'string' && p.title.trim() ? p.title.trim() : folder,
            ratio: typeof p.ratio === 'string' && p.ratio.trim() ? p.ratio.trim() : '9:16',
            media: ['photoreal', 'anime2d', 'cg3d'].includes(p.media) ? p.media : 'photoreal',
            episodes: String(Math.max(1, Math.min(50, Number(p.episodes ?? 5) || 5))),
            duration: String(Math.max(10, Math.min(600, Number(p.duration ?? 60) || 60))),
            ...(p.force ? { force: true } : {}),
          });
          job.summary = `Director 3D init ${folder} (${result.created_count} files)`;
          return result;
        }
        if (action === 'director3d-timing') {
          const lines = Array.isArray(p.lines) ? p.lines.map(String) : [];
          const flagsObj = { mode: p.mode === 'slow' ? 'slow' : 'normal' };
          if (typeof p.file === 'string' && p.file.trim()) {
            flagsObj.file = ensureContainedNonSymlink(p.file.trim(), absProj);
          }
          if (p.duration !== undefined) flagsObj.duration = String(Number(p.duration));
          if (p.max_duration !== undefined) flagsObj['max-duration'] = String(Number(p.max_duration));
          if (p.seconds !== undefined) flagsObj.seconds = String(Number(p.seconds));
          result = await kernel.runCommand('director3d', ['timing', ...lines], flagsObj);
          job.summary = `Director 3D timing (${result.passed ? 'PASS' : 'CHECK'})`;
          return result;
        }
        if (action === 'director3d-compile') {
          const sbPath = ensureContainedNonSymlink(String(p.storyboard || '').trim(), absProj);
          const outName = `scene-${sanitizeSlug(p.segment || 'previs', 'previs')}-${stamp}.json`;
          const outPath = ensureContainedNonSymlink(outName, absProj);
          const flagsObj = {
            out: outPath,
            fps: String(Math.max(1, Math.min(60, Number(p.fps ?? 24) || 24))),
            'short-side': String(Math.max(240, Math.min(1080, Number(p.short_side ?? 480) || 480))),
          };
          if (typeof p.segment === 'string' && p.segment.trim()) flagsObj.segment = p.segment.trim();
          if (typeof p.existing_scene === 'string' && p.existing_scene.trim()) {
            flagsObj['existing-scene'] = ensureContainedNonSymlink(p.existing_scene.trim(), absProj);
          }
          result = await kernel.runCommand('director3d', ['compile', sbPath], flagsObj);
          job.output_file = outName;
          job.summary = `Director 3D compile ${result.shots_count} shots -> ${outName}`;
          return result;
        }
        if (action === 'director3d-audit') {
          const scPath = ensureContainedNonSymlink(String(p.scene || '').trim(), absProj);
          result = await kernel.runCommand('director3d', ['audit', scPath], {});
          job.summary = `Director 3D 180° audit: ${result.passed ? 'PASS' : 'WARN/FAIL'} (${(result.axis_swaps || []).length} swaps)`;
          return result;
        }
        if (action === 'director3d-render') {
          const scPath = ensureContainedNonSymlink(String(p.scene || '').trim(), absProj);
          const flagsObj = {
            backend: p.backend === 'blender' ? 'blender' : 'threejs',
            'gl-backend': ['auto', 'metal', 'llvmpipe', 'swiftshader'].includes(p.gl_backend) ? p.gl_backend : 'auto',
            pass: ['beauty', 'depth', 'normal'].includes(p.pass) ? p.pass : 'beauty',
            ...(p.report ? { report: true } : {}),
            ...(p.clean ? { clean: true } : {}),
            ...(p.empty_plates ? { 'empty-plates': true } : {}),
            ...(p.depth_stills ? { 'depth-stills': true } : {}),
          };
          const outName = p.out_type === 'mp4'
            ? `previs-${stamp}.mp4`
            : (p.out_type === 'sheet' ? `previs-sheet-${stamp}.png` : `previs-viewer-${stamp}.html`);
          const outPath = ensureContainedNonSymlink(outName, absProj);
          if (p.out_type === 'mp4') flagsObj.out = outPath;
          else if (p.out_type === 'sheet') flagsObj.sheet = outPath;
          else flagsObj.html = outPath;
          if (p.fps !== undefined) flagsObj.fps = String(Math.max(1, Math.min(60, Number(p.fps) || 24)));
          result = await kernel.runCommand('director3d', ['render', scPath], flagsObj);
          job.output_file = outName;
          job.summary = `Director 3D render (${flagsObj.pass}) -> ${outName}`;
          return result;
        }
        if (action === 'director3d-guides') {
          result = await kernel.runCommand('director3d', p.id ? ['guides', 'show', String(p.id)] : ['guides', 'ls'], {});
          job.summary = `Director 3D guides (${p.id || 'list'})`;
          return result;
        }
        if (action === 'autoclip-vn') {
          const src = resolveProjectFile(absProj, p.file);
          const base = sanitizeSlug(path.parse(src.name).name, 'autoclip');
          const outDir = ensureContainedNonSymlink(path.join('studio-out', `autoclip-${base}-${stamp}`), absProj);
          const acSvc = kernel.getService('autoclip-vn');
          const subsFull = typeof p.subs === 'string' && p.subs.trim()
            ? resolveProjectFile(absProj, p.subs.trim()).full
            : null;
          if (acSvc && typeof acSvc.runAutoclipVn === 'function') {
            result = await acSvc.runAutoclipVn({
              videoPath: src.full,
              outDir,
              top: Math.max(1, Math.min(8, Number.parseInt(String(p.top ?? 3), 10) || 3)),
              clipSec: Math.max(3, Math.min(90, Number(p.clip_sec ?? 20) || 20)),
              aspect: ['9:16', '16:9', '1:1', '4:5'].includes(p.aspect) ? p.aspect : '9:16',
              fitMode: ['crop', 'blur', 'split'].includes(p.fit_mode) ? p.fit_mode : 'crop',
              captionStyle: ['karaoke', 'hormozi', 'editorial', 'clean'].includes(p.caption_style) ? p.caption_style : 'karaoke',
              subsPath: subsFull,
              cutSilence: !Boolean(p.no_cut_silence),
              exportCapcut: Boolean(p.capcut),
              dryRun: Boolean(p.dry_run),
              title: typeof p.title === 'string' && p.title.trim() ? p.title.trim() : null,
              db,
              kernel,
            });
          } else {
            const flagsObj = {
              'out-dir': outDir,
              top: String(Math.max(1, Math.min(8, Number.parseInt(String(p.top ?? 3), 10) || 3))),
              'clip-sec': String(Math.max(3, Math.min(90, Number(p.clip_sec ?? 20) || 20))),
              aspect: ['9:16', '16:9', '1:1', '4:5'].includes(p.aspect) ? p.aspect : '9:16',
              fit: ['crop', 'blur', 'split'].includes(p.fit_mode) ? p.fit_mode : 'crop',
              'caption-style': ['karaoke', 'hormozi', 'editorial', 'clean'].includes(p.caption_style) ? p.caption_style : 'karaoke',
              db: db.dbPath,
              ...(p.capcut ? { capcut: true } : {}),
              ...(p.dry_run ? { 'dry-run': true } : {}),
              ...(p.no_cut_silence ? { 'no-cut-silence': true } : {}),
              ...(subsFull ? { subs: subsFull } : {}),
            };
            result = await kernel.runCommand('autoclip-vn', [src.full], flagsObj);
          }
          job.summary = `AutoClip VN: ${(result.clips || []).length} clip${p.capcut ? ' + CapCut Draft' : ''}`;
          return result;
        }
        if (action === 'edit-flow' || action === 'assemble') {
          const sub = action === 'assemble'
            ? 'assemble'
            : String(p.sub || p.subcommand || 'status').trim().toLowerCase();
          const allowedSubs = new Set([
            'start-brief', 'submit-brief', 'submit-plan', 'approve', 'status',
            'assemble', 'export', 'checkpoint', 'restore', 'undo', 'redo',
          ]);
          if (!allowedSubs.has(sub)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported edit-flow subcommand: "${sub}"`);
          }
          const flagsObj = { 'project-dir': absProj };
          if (p.kind) flagsObj.kind = String(p.kind);
          if (p.goal) flagsObj.goal = String(p.goal);
          if (p.platform) flagsObj.platform = String(p.platform);
          if (p.target_sec !== undefined) flagsObj['target-sec'] = String(Number(p.target_sec));
          if (p.tone) flagsObj.tone = String(p.tone);
          if (p.brand_name) flagsObj['brand-name'] = String(p.brand_name);
          if (p.offer) flagsObj.offer = String(p.offer);
          if (p.audience) flagsObj.audience = String(p.audience);
          if (p.approvals !== undefined) {
            flagsObj.approvals = Array.isArray(p.approvals) ? p.approvals.join(',') : String(p.approvals);
          }
          if (p.summary) flagsObj.summary = String(p.summary);
          if (p.dropping) flagsObj.dropping = String(p.dropping);
          if (p.beats !== undefined) {
            flagsObj.beats = typeof p.beats === 'string' ? p.beats : JSON.stringify(p.beats);
          }
          if (p.stage) flagsObj.stage = String(p.stage);
          if (p.label) flagsObj.label = String(p.label);
          if (p.id) flagsObj.id = String(p.id);
          if (p.save_default) flagsObj['save-default'] = true;
          if (p.ad_guides_read) flagsObj['ad-guides-read'] = true;
          if (sub === 'assemble') {
            const srcFile = p.source || p.file || p.input;
            if (srcFile) {
              flagsObj.source = resolveProjectFile(absProj, String(srcFile)).full;
            }
            const outRel = typeof p.out === 'string' && p.out.trim()
              ? p.out.trim()
              : path.join('studio-out', `assembled-${stamp}.mp4`);
            flagsObj.out = ensureContainedNonSymlink(outRel, absProj);
            if (p.width !== undefined) flagsObj.width = String(Number(p.width));
            if (p.height !== undefined) flagsObj.height = String(Number(p.height));
            if (p.fps !== undefined) flagsObj.fps = String(Number(p.fps));
            job.output_file = path.relative(absProj, flagsObj.out);
          } else if (sub === 'export' && typeof p.out === 'string' && p.out.trim()) {
            flagsObj.out = ensureContainedNonSymlink(p.out.trim(), absProj);
          }
          result = await kernel.runCommand('edit-flow', [sub], flagsObj);
          job.summary = `Edit-Flow ${sub} -> stage ${result.stage || 'ok'}`;
          return result;
        }
        if (action === 'filmstrip') {
          const src = resolveProjectFile(absProj, p.input || p.file);
          const outRel = typeof p.out === 'string' && p.out.trim()
            ? p.out.trim()
            : path.join('studio-out', `filmstrip-${sanitizeSlug(path.parse(src.name).name, 'clip')}-${stamp}.jpg`);
          const outPath = ensureContainedNonSymlink(outRel, absProj);
          const flagsObj = { out: outPath };
          if (p.cols !== undefined) flagsObj.cols = String(Number(p.cols));
          if (p.rows !== undefined) flagsObj.rows = String(Number(p.rows));
          if (p.start !== undefined) flagsObj.start = String(Number(p.start));
          if (p.end !== undefined) flagsObj.end = String(Number(p.end));
          result = await kernel.runCommand('filmstrip', [src.full], flagsObj);
          job.output_file = path.relative(absProj, outPath);
          job.summary = `Filmstrip ${result.grid || ''} -> ${job.output_file}`;
          return result;
        }
        if (action === 'audio-levels') {
          const src = resolveProjectFile(absProj, p.input || p.file);
          const flagsObj = {};
          if (p.step !== undefined) flagsObj.step = String(Number(p.step));
          if (p.silence_db !== undefined) flagsObj['silence-db'] = String(Number(p.silence_db));
          result = await kernel.runCommand('audio-levels', [src.full], flagsObj);
          job.summary = `Audio levels (${(result.frames || []).length} samples)`;
          return result;
        }
        if (action === 'review-join') {
          const src = resolveProjectFile(absProj, p.input || p.file);
          const outDir = ensureContainedNonSymlink(
            typeof p.out_dir === 'string' && p.out_dir.trim() ? p.out_dir.trim() : path.join('studio-out', `review-join-${stamp}`),
            absProj,
          );
          const flagsObj = { at: String(Number(p.at ?? 1)), 'out-dir': outDir };
          if (p.window !== undefined) flagsObj.window = String(Number(p.window));
          result = await kernel.runCommand('review-join', [src.full], flagsObj);
          job.summary = `Review join @ ${result.at_sec}s`;
          return result;
        }
        if (action === 'keep-windows') {
          const src = resolveProjectFile(absProj, p.input || p.file);
          const outRel = typeof p.out === 'string' && p.out.trim()
            ? p.out.trim()
            : path.join('studio-out', `kept-${sanitizeSlug(path.parse(src.name).name, 'clip')}-${stamp}.mp4`);
          const outPath = ensureContainedNonSymlink(outRel, absProj);
          const flagsObj = {
            windows: typeof p.windows === 'string' ? p.windows : JSON.stringify(p.windows || []),
            policy: p.policy === 'cut' ? 'cut' : 'keep',
            out: outPath,
          };
          if (typeof p.transcript === 'string' && p.transcript.trim()) {
            flagsObj.transcript = resolveProjectFile(absProj, p.transcript.trim()).full;
          }
          result = await kernel.runCommand('keep-windows', [src.full], flagsObj);
          job.output_file = path.relative(absProj, outPath);
          job.summary = `Keep-Windows (${result.policy}) -> ${job.output_file}`;
          return result;
        }
        if (action === 'speed-ramp') {
          const src = resolveProjectFile(absProj, p.input || p.file);
          const outRel = typeof p.out === 'string' && p.out.trim()
            ? p.out.trim()
            : path.join('studio-out', `speed-${sanitizeSlug(path.parse(src.name).name, 'clip')}-${stamp}.mp4`);
          const outPath = ensureContainedNonSymlink(outRel, absProj);
          result = await kernel.runCommand('speed-ramp', [src.full], {
            segments: String(p.segments || '0-1:1'),
            out: outPath,
          });
          job.output_file = path.relative(absProj, outPath);
          job.summary = `Speed-Ramp -> ${job.output_file}`;
          return result;
        }
        if (action === 'platform-limits') {
          const pos = p.platform ? [String(p.platform)] : [];
          result = await kernel.runCommand('platform-limits', pos, p.category ? { category: String(p.category) } : {});
          job.summary = `Platform Limits (${result.total_platforms || 18} presets)`;
          return result;
        }
        if (action === 'compress-target') {
          const src = resolveProjectFile(absProj, p.input || p.file);
          const outRel = typeof p.out === 'string' && p.out.trim()
            ? p.out.trim()
            : path.join('studio-out', `compressed-${sanitizeSlug(p.platform || 'target', 'target')}-${stamp}.mp4`);
          const outPath = ensureContainedNonSymlink(outRel, absProj);
          const flagsObj = { out: outPath };
          if (p.platform) flagsObj.platform = String(p.platform);
          if (p.target_mb !== undefined) flagsObj['target-mb'] = String(Number(p.target_mb));
          if (p.container) flagsObj.container = String(p.container);
          result = await kernel.runCommand('compress-target', [src.full], flagsObj);
          job.output_file = path.relative(absProj, outPath);
          job.summary = `Compress-Target (${result.platform || `${result.target_mb}MB`}) -> ${job.output_file}`;
          return result;
        }
        if (action === 'ad-variants') {
          const outDir = ensureContainedNonSymlink(
            typeof p.out_dir === 'string' && p.out_dir.trim() ? p.out_dir.trim() : path.join('studio-out', `ad-variants-${stamp}`),
            absProj,
          );
          const flagsObj = {
            brand: String(p.brand || '').trim(),
            offer: String(p.offer || '').trim(),
            'out-dir': outDir,
            ...(p.audience ? { audience: String(p.audience) } : {}),
            ...(p.cta ? { cta: String(p.cta) } : {}),
            ...(p.platform ? { platform: String(p.platform) } : {}),
            ...(p.proof ? { proof: String(p.proof) } : {}),
            ...(p.metric ? { metric: String(p.metric) } : {}),
          };
          result = await kernel.runCommand('ad-variants', [], flagsObj);
          job.output_file = path.relative(absProj, result.board_html || outDir);
          job.summary = `Ad Variants: ${result.distinct_structures} cấu trúc -> ${job.output_file}`;
          return result;
        }
        if (action === 'guide') {
          const sub = String(p.sub || 'ls').trim();
          const pos = p.id ? [sub, String(p.id)] : (p.query ? [sub, String(p.query)] : [sub]);
          result = await kernel.runCommand('guide', pos, { 'project-dir': absProj });
          job.summary = `Craft Guide (${sub})`;
          return result;
        }
        if (action === 'style-profile') {
          const sub = String(p.sub || 'get').trim();
          const flagsObj = { 'project-dir': absProj };
          if (p.scope) flagsObj.scope = String(p.scope);
          if (p.key) flagsObj.key = String(p.key);
          if (p.value !== undefined) flagsObj.value = String(p.value);
          result = await kernel.runCommand('style-profile', [sub], flagsObj);
          job.summary = `Style Profile (${sub})`;
          return result;
        }
        if (action === 'builder-kit') {
          const sub = String(p.sub || 'ls').trim();
          const pos = p.role ? [sub, String(p.role)] : [sub];
          result = await kernel.runCommand('builder-kit', pos, p.topic ? { topic: String(p.topic) } : {});
          job.summary = `Builder Kit (${sub})`;
          return result;
        }
        return null;
      };

      const pumpAsyncQueue = () => {
        while (activeAsyncWorkers < MAX_ASYNC_CONCURRENCY && asyncQueue.length > 0) {
          const task = asyncQueue.shift();
          const { job, fn } = task;
          if (job.status === 'canceled' || job.state === 'canceled') {
            continue;
          }
          activeAsyncWorkers++;
          job.status = 'running';
          job.state = 'running';
          job.attempts = (job.attempts || 0) + 1;
          job.progress_pct = 20;
          job.started_at = new Date().toISOString();
          emitJobEvent(job);
          Promise.resolve()
            .then(fn)
            .then((result) => {
              if (job.status === 'canceled' || job.state === 'canceled') return;
              job.status = 'done';
              job.state = 'done';
              job.progress_pct = 100;
              job.finished_at = new Date().toISOString();
              job.result = result;
              emitJobEvent(job);
            })
            .catch((err) => {
              if (job.status === 'canceled' || job.state === 'canceled') return;
              const uErr = formatUserError(err);
              job.status = 'error';
              job.state = 'failed';
              job.finished_at = new Date().toISOString();
              job.error = err instanceof Error ? err.message : String(err);
              job.error_user = uErr.error_user;
              job.fix_step = uErr.fix_step;
              job.stderr_tail = uErr.stderr_tail;
              job.summary = uErr.error_user;
              emitJobEvent(job);
            })
            .finally(() => {
              activeAsyncWorkers--;
              pumpAsyncQueue();
            });
        }
      };

      if (req.method === 'GET' && urlObj.pathname === '/api/jobs') {
        return sendJson(res, 200, {
          ok: true,
          max_concurrency: MAX_ASYNC_CONCURRENCY,
          active: activeAsyncWorkers,
          queued: asyncQueue.length,
          jobs: recentJobs,
        });
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/jobs') {
        if (!kernel) {
          return sendJson(res, 503, {
            ok: false,
            error: { code: ERROR_CODES.RENDER_FAILED, message: 'Studio kernel bridge unavailable in standalone test mode' },
          });
        }
        const body = await readJsonBody(req);
        const action = typeof body.action === 'string' ? body.action.trim() : '';
        if (!action) {
          return sendJson(res, 400, { ok: false, error: { code: ERROR_CODES.INPUT_INVALID, message: 'action is required' } });
        }
        const p = {
          ...body,
          ...(body.params && typeof body.params === 'object' ? body.params : {}),
        };
        const jobId = `job-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
        const job = {
          id: jobId,
          action,
          status: 'queued',
          queued_at: new Date().toISOString(),
          started_at: null,
          finished_at: null,
          output_file: null,
          summary: `Queued: ${action}`,
          result: null,
          error: null,
        };
        pushJob(job);
        asyncQueue.push({
          job,
          fn: async () => {
            const d3Res = await runStudioAction(action, p, job);
            if (d3Res !== null) return d3Res;
            if (action === 'doctor') {
              const r = await kernel.runCommand('doctor', [], {});
              job.summary = `FFmpeg ${r.tools?.ffmpeg?.version || 'OK'}`;
              return r;
            }
            if (action === 'vi-script') {
              const text = typeof p.text === 'string' ? p.text.trim() : '';
              const r = await kernel.runCommand('vi-script', [], { text, 'target-sec': String(Number(p.target_sec ?? 45) || 45) });
              job.summary = `Điểm kịch bản: ${r.score}/100`;
              return r;
            }
            if (action === 'hooks') {
              const r = await kernel.runCommand('hooks', [], { topic: String(p.topic || ''), niche: String(p.niche || 'kinh doanh thực chiến') });
              job.summary = `10 Hook A/B (${r.niche})`;
              return r;
            }
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported async job action: "${action}"`);
          },
        });
        pumpAsyncQueue();
        return sendJson(res, 202, {
          ok: true,
          job_id: jobId,
          status: job.status,
          queue_position: asyncQueue.length,
          stream_url: `/api/jobs/${jobId}/stream`,
          job,
        });
      }

      if (req.method === 'GET' && urlObj.pathname.startsWith('/api/jobs/')) {
        const rest = urlObj.pathname.slice('/api/jobs/'.length);
        const isStream = rest.endsWith('/stream');
        const jobId = isStream ? rest.slice(0, -'/stream'.length) : rest;
        const job = jobStore.get(jobId);
        if (!job) {
          return sendJson(res, 404, { ok: false, error: { code: ERROR_CODES.SOURCE_INVALID, message: `Job not found: ${jobId}` } });
        }
        if (!isStream) {
          return sendJson(res, 200, { ok: true, job });
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          'X-Content-Type-Options': 'nosniff',
        });
        res.write(`event: job\ndata: ${JSON.stringify(job)}\n\n`);
        if (job.status === 'done' || job.status === 'error' || job.status === 'canceled' || job.status === 'interrupted') {
          res.end();
          return;
        }
        const heartbeat = setInterval(() => {
          try {
            res.write(': heartbeat\n\n');
          } catch {
            clearInterval(heartbeat);
          }
        }, 15_000);
        heartbeat.unref?.();
        const client = { res, heartbeat };
        if (!sseClients.has(jobId)) sseClients.set(jobId, new Set());
        sseClients.get(jobId).add(client);
        req.on('close', () => {
          clearInterval(heartbeat);
          const set = sseClients.get(jobId);
          if (set) {
            set.delete(client);
            if (!set.size) sseClients.delete(jobId);
          }
        });
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/action') {
        if (!kernel) {
          return sendJson(res, 503, {
            ok: false,
            error: { code: ERROR_CODES.RENDER_FAILED, message: 'Studio kernel bridge unavailable in standalone test mode' },
          });
        }
        const body = await readJsonBody(req);
        const action = typeof body.action === 'string' ? body.action.trim() : '';
        const p = {
          ...body,
          ...(body.params && typeof body.params === 'object' ? body.params : {}),
        };
        const jobId = `job-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
        const job = {
          id: jobId,
          action,
          status: 'running',
          started_at: new Date().toISOString(),
          finished_at: null,
          output_file: null,
          summary: '',
        };
        pushJob(job);

        try {
          let result = await runStudioAction(action, p, job);
          if (result !== null) {
            job.status = 'done';
            job.state = 'done';
            job.progress_pct = 100;
            job.finished_at = new Date().toISOString();
            syncJobToDb(job);
            return sendJson(res, 200, { ok: true, job, result });
          }
          const stamp = crypto.randomBytes(2).toString('hex');

          if (action === 'doctor') {
            cachedDoctor = await kernel.runCommand('doctor', [], {});
            result = cachedDoctor;
            job.summary = result.ready ? 'Toolchain sẵn sàng' : 'Thiếu công cụ';
          } else if (action === 'vi-script') {
            const text = typeof p.text === 'string' ? p.text.trim() : '';
            if (!text) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Cần nhập nội dung kịch bản tiếng Việt');
            const targetSec = Number(p.target_sec || 30);
            result = await kernel.runCommand('vi-script', ['validate'], {
              text,
              'target-sec': String(Number.isFinite(targetSec) ? targetSec : 30),
              lang: p.lang === 'en' ? 'en' : 'vi',
            });
            job.summary = `Điểm ${result.score}/100 (${result.verdict})`;
          } else if (action === 'storyboard') {
            const topic = typeof p.topic === 'string' ? p.topic.trim() : '';
            if (!topic) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Cần nhập chủ đề storyboard');
            const scenes = Math.max(2, Math.min(10, Number.parseInt(String(p.scenes || 5), 10) || 5));
            const aspect = ['9:16', '16:9', '1:1'].includes(p.aspect) ? p.aspect : '9:16';
            const outDir = ensureContainedNonSymlink(path.join('studio-out', `sb-${sanitizeSlug(topic, 'story')}-${stamp}`), absProj);
            result = await kernel.runCommand('storyboard', [], {
              topic,
              out: outDir,
              scenes: String(scenes),
              aspect,
              lang: p.lang === 'en' ? 'en' : 'vi',
            });
            const sbPath = result?.storyboard_path || result?.storyboard || path.join(outDir, 'storyboard.json');
            const csPath = result?.character_sheet_path || result?.character_sheet || path.join(outDir, 'character-sheet.json');
            if (fs.existsSync(sbPath)) {
              result.storyboard_data = JSON.parse(fs.readFileSync(sbPath, 'utf8'));
            }
            if (fs.existsSync(csPath)) {
              result.character_sheet_data = JSON.parse(fs.readFileSync(csPath, 'utf8'));
            }
            job.summary = `${scenes} cảnh · ${aspect}`;
          } else if (action === 'concept-scaffold') {
            const conceptId = sanitizeSlug(p.concept, 'receipt-story');
            const topic = typeof p.topic === 'string' && p.topic.trim() ? p.topic.trim() : 'Ý tưởng video ngắn';
            const outDir = ensureContainedNonSymlink(path.join('studio-out', `concept-${conceptId}-${stamp}`), absProj);
            result = await kernel.runCommand('concept', ['scaffold', conceptId], {
              topic,
              out: outDir,
              lang: p.lang === 'en' ? 'en' : 'vi',
              episode: String(Number.parseInt(String(p.episode || 1), 10) || 1),
            });
            job.summary = `Khởi tạo khung ${conceptId}`;
          } else if (action === 'synth-sfx') {
            const sfxName = sanitizeSlug(p.name, 'whoosh');
            const dur = Math.max(0.2, Math.min(3, Number(p.duration || 0.6) || 0.6));
            const outName = `sfx-${sfxName}-${stamp}.wav`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            result = await kernel.runCommand('synth', ['sfx'], { name: sfxName, out: outPath, duration: String(dur) });
            job.output_file = outName;
            job.summary = `SFX ${sfxName} (${dur}s)`;
          } else if (action === 'synth-bed') {
            const bpm = Math.max(70, Math.min(180, Number.parseInt(String(p.bpm || 116), 10) || 116));
            const dur = Math.max(4, Math.min(30, Number.parseInt(String(p.duration || 10), 10) || 10));
            const key = ['Am', 'Cm', 'Dm', 'Em', 'Fm', 'Gm'].includes(p.key) ? p.key : 'Am';
            const seed = sanitizeSlug(p.seed, 'studio-bed');
            const outName = `bed-${bpm}bpm-${key.toLowerCase()}-${stamp}.wav`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            result = await kernel.runCommand('synth', ['bed'], {
              out: outPath,
              duration: String(dur),
              bpm: String(bpm),
              key,
              seed,
            });
            job.output_file = outName;
            job.summary = `Nhạc DSP ${bpm} BPM · ${key} (${dur}s)`;
          } else if (action === 'cut-silence') {
            const src = resolveProjectFile(absProj, p.file);
            const base = sanitizeSlug(path.parse(src.name).name, 'clip');
            const outName = `tight-${base}-${stamp}.mp4`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            result = await kernel.runCommand('cut-silence', [src.full], {
              out: outPath,
              noise: String(Number(p.noise ?? -35)),
              'min-silence': String(Number(p.min_silence ?? 0.45)),
              pad: String(Number(p.pad ?? 0.08)),
            });
            job.output_file = outName;
            job.summary = `Cắt ${result.removed_sec ?? 0}s khoảng lặng`;
          } else if (action === 'audio-enhance') {
            const src = resolveProjectFile(absProj, p.file);
            const ext = path.extname(src.name).toLowerCase() === '.wav' ? '.wav' : '.mp4';
            const base = sanitizeSlug(path.parse(src.name).name, 'audio');
            const preset = ['podcast', 'voiceover', 'bright'].includes(p.preset) ? p.preset : 'podcast';
            const outName = `enhanced-${preset}-${base}-${stamp}${ext}`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            result = await kernel.runCommand('audio-enhance', [src.full], {
              out: outPath,
              preset,
              lufs: String(Number(p.lufs ?? -14)),
            });
            job.output_file = outName;
            job.summary = `Lọc giọng ${preset} (${p.lufs ?? -14} LUFS)`;
          } else if (action === 'mobile-copy') {
            const src = resolveProjectFile(absProj, p.file);
            const base = sanitizeSlug(path.parse(src.name).name, 'video');
            const maxMb = Math.max(2, Math.min(100, Number(p.max_mb ?? 20) || 20));
            const maxWidth = Math.max(360, Math.min(1080, Number.parseInt(String(p.max_width ?? 720), 10) || 720));
            const outName = `mobile-${base}-${stamp}.mp4`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            result = await kernel.runCommand('mobile-copy', [src.full], {
              out: outPath,
              'max-mb': String(maxMb),
              'max-width': String(maxWidth),
            });
            job.output_file = outName;
            job.summary = `Bản gọn ${result.size_mb ?? '?'} MB (${result.width}x${result.height})`;
          } else if (action === 'split-podcast') {
            const src = resolveProjectFile(absProj, p.file);
            const base = sanitizeSlug(path.parse(src.name).name, 'podcast');
            const outName = `short-2face-${base}-${stamp}.mp4`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            const flagsObj = {
              out: outPath,
              layout: p.layout === 'single-crop' ? 'single-crop' : 'split-2face',
              style: ['hormozi', 'karaoke', 'editorial', 'clean'].includes(p.style) ? p.style : 'hormozi',
            };
            if (p.start !== undefined && p.start !== '') flagsObj.start = String(Number(p.start));
            if (p.end !== undefined && p.end !== '') flagsObj.end = String(Number(p.end));
            if (typeof p.title === 'string' && p.title.trim()) flagsObj.title = p.title.trim().slice(0, 64);
            result = await kernel.runCommand('split-podcast', [src.full], flagsObj);
            job.output_file = outName;
            job.summary = `Cắt dọc ${flagsObj.layout}`;
          } else if (action === 'check') {
            const src = resolveProjectFile(absProj, p.file);
            result = await kernel.runCommand('check', [src.full], {
              lufs: String(Number(p.lufs ?? -14)),
            });
            job.summary = `QC: ${result.verdict || 'done'} (${(result.findings || []).length} cảnh báo)`;
          } else if (action === 'talking-head') {
            const src = resolveProjectFile(absProj, p.file);
            const base = sanitizeSlug(path.parse(src.name).name, 'talk');
            const mode = ['punch', 'split-top-card', 'pip'].includes(p.mode) ? p.mode : 'punch';
            const lut = ['none', 'cinema', 'warm', 'teal-orange', 'crisp'].includes(p.lut) ? p.lut : 'none';
            const outName = `talk-${mode}-${base}-${stamp}.mp4`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            const flagsObj = {
              out: outPath,
              mode,
              lut,
              'punch-zoom': String(Number(p.punch_zoom ?? 1.12)),
              lufs: String(Number(p.lufs ?? -14)),
            };
            if (typeof p.hook === 'string' && p.hook.trim()) flagsObj.hook = p.hook.trim().slice(0, 64);
            result = await kernel.runCommand('talking-head', [src.full], flagsObj);
            job.output_file = outName;
            job.summary = `Talking-Head ${mode} · LUT ${lut} (${result.segments_count ?? 1} nhịp)`;
          } else if (action === 'highlight-peaks') {
            const src = resolveProjectFile(absProj, p.file);
            const top = Math.max(1, Math.min(8, Number.parseInt(String(p.top ?? 3), 10) || 3));
            const clipSec = Math.max(5, Math.min(90, Number(p.clip_sec ?? 20) || 20));
            result = await kernel.runCommand('highlight-peaks', [src.full], {
              top: String(top),
              'clip-sec': String(clipSec),
            });
            job.summary = `Tìm thấy ${(result.clips || []).length} khoảnh khắc cao trào`;
          } else if (action === 'split-gta') {
            const src = resolveProjectFile(absProj, p.file);
            const base = sanitizeSlug(path.parse(src.name).name, 'live');
            const ratio = p.ratio === '55/45' ? '55/45' : '50/50';
            const topCrop = ['center', 'facecam-tl', 'facecam-tr', 'facecam-bl', 'facecam-br'].includes(p.top_crop) ? p.top_crop : 'center';
            const outName = `gta-split-${base}-${stamp}.mp4`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            const flagsObj = {
              out: outPath,
              ratio,
              'top-crop': topCrop,
              lufs: String(Number(p.lufs ?? -14)),
            };
            if (p.bottom_file) {
              const bot = resolveProjectFile(absProj, p.bottom_file);
              flagsObj.bottom = bot.full;
            }
            if (p.start !== undefined && p.start !== '') flagsObj.start = String(Number(p.start));
            if (p.end !== undefined && p.end !== '') flagsObj.end = String(Number(p.end));
            if (typeof p.title === 'string' && p.title.trim()) flagsObj.title = p.title.trim().slice(0, 64);
            result = await kernel.runCommand('split-gta', [src.full], flagsObj);
            job.output_file = outName;
            job.summary = `Split GTA ${ratio} (${topCrop})`;
          } else if (action === 'hooks') {
            const topic = typeof p.topic === 'string' && p.topic.trim() ? p.topic.trim() : 'Dựng video bán hàng bằng AI';
            const niche = typeof p.niche === 'string' && p.niche.trim() ? p.niche.trim() : 'kinh doanh online';
            result = await kernel.runCommand('hooks', [], {
              topic,
              niche,
              count: String(Math.max(3, Math.min(10, Number.parseInt(String(p.count ?? 10), 10) || 10))),
              lang: p.lang === 'en' ? 'en' : 'vi',
            });
            job.summary = `Sinh ${(result.hooks || []).length} Hook 3s + lịch 7 ngày`;
          } else if (action === 'marketing-scaffold') {
            const tpl = sanitizeSlug(p.template, 'san-pham-ads');
            const topic = typeof p.topic === 'string' && p.topic.trim() ? p.topic.trim() : 'Sản phẩm nổi bật';
            const outDir = ensureContainedNonSymlink(path.join('studio-out', `mkt-${tpl}-${stamp}`), absProj);
            result = await kernel.runCommand('marketing-kit', ['scaffold', tpl], {
              topic,
              out: outDir,
              lang: p.lang === 'en' ? 'en' : 'vi',
            });
            job.summary = `Khởi tạo gói marketing ${tpl}`;
          } else if (action === 'remotion-bridge') {
            const fmt = p.format === 'hyperframes' ? 'hyperframes' : 'remotion';
            const topic = typeof p.topic === 'string' && p.topic.trim() ? p.topic.trim() : 'Reels Hybrid Motion';
            const planDir = ensureContainedNonSymlink(path.join('studio-out', `bridge-plan-${stamp}`), absProj);
            const sb = await kernel.runCommand('storyboard', [], { topic, out: planDir, scenes: '4', aspect: '9:16', lang: 'vi' });
            const planPath = sb?.storyboard_path || sb?.storyboard || path.join(planDir, 'storyboard.json');
            const outDir = ensureContainedNonSymlink(path.join('studio-out', `${fmt}-${sanitizeSlug(topic, 'comp')}-${stamp}`), absProj);
            result = await kernel.runCommand('remotion-bridge', [], {
              plan: planPath,
              out: outDir,
              format: fmt,
              name: sanitizeSlug(topic, 'ReelsComp'),
            });
            job.summary = `Xuất mã nguồn ${fmt.toUpperCase()} (${(result.files || []).length} tệp)`;
          } else if (action === 'export-multi') {
            const src = resolveProjectFile(absProj, p.file);
            const base = sanitizeSlug(path.parse(src.name).name, 'multi');
            const outDir = ensureContainedNonSymlink(path.join('studio-out', `multi-${base}-${stamp}`), absProj);
            const flagsObj = {
              'out-dir': outDir,
              ratios: typeof p.ratios === 'string' && p.ratios.trim() ? p.ratios.trim() : '9:16,16:9',
              fit: p.fit === 'pad-blur' ? 'pad-blur' : 'crop',
              formats: typeof p.formats === 'string' && p.formats.trim() ? p.formats.trim() : 'mp4,srt,capcut,zip',
            };
            if (p.dry_run) flagsObj['dry-run'] = true;
            result = await kernel.runCommand('export-multi', [src.full], flagsObj);
            job.summary = `Đa tỷ lệ ${flagsObj.ratios} (${flagsObj.fit})`;
          } else if (action === 'insert-broll') {
            const src = resolveProjectFile(absProj, p.file);
            const broll = resolveProjectFile(absProj, p.broll);
            const subs = resolveProjectFile(absProj, p.subs);
            const phrase = typeof p.phrase === 'string' ? p.phrase.trim() : '';
            if (!phrase) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Cần nhập cụm lời thoại --phrase');
            const base = sanitizeSlug(path.parse(src.name).name, 'clip');
            const outName = `broll-${base}-${stamp}.mp4`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            result = await kernel.runCommand('insert-broll', [src.full], {
              subs: subs.full,
              phrase,
              broll: broll.full,
              out: outPath,
              mode: p.mode === 'pip' ? 'pip' : 'full',
              ...(p.dry_run ? { 'dry-run': true } : {}),
            });
            if (!p.dry_run) job.output_file = outName;
            job.summary = `Voice B-Roll khớp "${phrase.slice(0, 24)}"`;
          } else if (action === 'safe-cut') {
            const src = resolveProjectFile(absProj, p.file);
            const base = sanitizeSlug(path.parse(src.name).name, 'clip');
            const outName = `safecut-${base}-${stamp}.mp4`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            const conf = Number(p.cut_confidence ?? 0.85);
            result = await kernel.runCommand('safe-cut', [src.full], {
              out: outPath,
              'cut-confidence': String(Number.isFinite(conf) ? conf : 0.85),
              ...(p.dry_run ? { 'dry-run': true } : {}),
            });
            if (!p.dry_run) job.output_file = outName;
            job.summary = `Cắt an toàn (ngưỡng ${conf})`;
          } else if (action === 'fx-preview') {
            const fxId = sanitizeSlug(p.fx_id, 'fx-kinetic-pop');
            const theme = typeof p.theme === 'string' && p.theme.trim() ? p.theme.trim() : 'coral-gradient';
            const outPath = ensureContainedNonSymlink(path.join('studio-out', `fx-${fxId}-${stamp}.html`), absProj);
            result = await kernel.runCommand('fx', ['preview', fxId], {
              out: outPath,
              theme,
              title: typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, 80) : fxId,
            });
            job.summary = `Xuất preview FX ${fxId}`;
          } else if (action === 'secret-scan') {
            result = await kernel.runCommand('secret-scan', [absProj], {});
            job.summary = result.clean ? `Sạch (${result.scanned_files} tệp)` : `Phát hiện ${result.hits_count} cảnh báo`;
          } else if (action === 'budget-check') {
            const est = Number(p.estimated ?? 1);
            result = await kernel.runCommand('budget', ['check'], { estimated: String(Number.isFinite(est) ? est : 1) });
            job.summary = result.allowed ? `Đạt hạn mức ($${est})` : `Vượt hạn mức ($${est})`;
          } else if (action === 'score-video') {
            const src = p.file ? resolveProjectFile(absProj, p.file) : null;
            const targetArg = src ? [src.full] : [typeof p.script === 'string' ? p.script : 'Video ngắn'];
            const flagsObj = { 'target-sec': String(Number(p.target_sec ?? 30) || 30) };
            if (typeof p.script === 'string' && p.script.trim()) flagsObj.script = p.script.trim();
            result = await kernel.runCommand('score', targetArg, flagsObj);
            job.summary = `Điểm ${result.overall_score}/100 (Hạng ${result.grade})`;
          } else if (action === 'detect-key') {
            const src = resolveProjectFile(absProj, p.file);
            result = await kernel.runCommand('detect-key', [src.full], {});
            job.summary = `Tone ${result.key} (${result.camelot}) · ${result.bpm} BPM`;
          } else if (action === 'tonal-synth') {
            const sfxType = sanitizeSlug(p.type, 'tonal-riser');
            const key = typeof p.key === 'string' && p.key.trim() ? p.key.trim() : 'Am';
            const dur = Math.max(0.3, Math.min(6, Number(p.duration ?? 1.6) || 1.6));
            const outName = `${sfxType}-${sanitizeSlug(key, 'am')}-${stamp}.wav`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            result = await kernel.runCommand('tonal-synth', [], { type: sfxType, key, duration: String(dur), out: outPath });
            job.output_file = outName;
            job.summary = `${sfxType} tone ${key} (${dur}s)`;
          } else if (action === 'tonal-auto') {
            const src = resolveProjectFile(absProj, p.file);
            const preset = ['wedding', 'podcast', 'vlog', 'cinematic', 'sales'].includes(p.preset) ? p.preset : 'vlog';
            const base = sanitizeSlug(path.parse(src.name).name, 'clip');
            const inExt = path.extname(src.name).toLowerCase();
            const ext = ['.wav', '.mp3', '.m4a', '.ogg', '.flac'].includes(inExt) ? '.wav' : '.mp4';
            const outName = `tonal-${preset}-${base}-${stamp}${ext}`;
            const outPath = ensureContainedNonSymlink(outName, absProj);
            result = await kernel.runCommand('tonal-auto', [src.full], {
              out: outPath,
              preset,
              key: typeof p.key === 'string' && p.key.trim() ? p.key.trim() : 'auto',
              'waveform-weight': String(Number(p.waveform_weight ?? 0.8)),
              'visual-weight': String(Number(p.visual_weight ?? 0.2)),
              ...(p.dry_run ? { 'dry-run': true } : {}),
            });
            if (!p.dry_run) job.output_file = outName;
            job.summary = `Tonal ${preset} (${result.detected_key}) · ${(result.cues || []).length} SFX`;
          } else {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported studio action: "${action}"`);
          }

          job.status = 'done';
          job.state = 'done';
          job.progress_pct = 100;
          job.finished_at = new Date().toISOString();
          syncJobToDb(job);
          return sendJson(res, 200, { ok: true, job, result });
        } catch (err) {
          const uErr = formatUserError(err);
          job.status = 'error';
          job.state = 'failed';
          job.finished_at = new Date().toISOString();
          job.error_user = uErr.error_user;
          job.fix_step = uErr.fix_step;
          job.stderr_tail = uErr.stderr_tail;
          job.summary = uErr.error_user;
          syncJobToDb(job);
          throw err;
        }
      }

      if (req.method === 'GET' && urlObj.pathname.startsWith('/api/media/')) {
        let rawName;
        try {
          rawName = decodeURIComponent(urlObj.pathname.slice('/api/media/'.length));
        } catch {
          return sendJson(res, 400, {
            ok: false,
            error: { code: ERROR_CODES.INPUT_INVALID, message: 'Malformed media path encoding' },
          });
        }
        if (!rawName || rawName.includes('/') || rawName.includes('\\') || rawName.includes('..')) {
          return sendJson(res, 403, {
            ok: false,
            error: { code: ERROR_CODES.PATH_FORBIDDEN, message: 'Invalid media filename' },
          });
        }
        const safePath = ensureContainedNonSymlink(rawName, absProj);
        if (!fs.existsSync(safePath) || !fs.statSync(safePath).isFile()) {
          return sendJson(res, 404, {
            ok: false,
            error: { code: ERROR_CODES.SOURCE_INVALID, message: 'Media file not found' },
          });
        }
        const stat = fs.statSync(safePath);
        const ext = path.extname(safePath).toLowerCase();
        const mime = MIME_MAP[ext] || 'application/octet-stream';
        const range = req.headers.range;
        if (range) {
          const m = String(range).match(/^bytes=(\d+)-(\d*)$/);
          if (m) {
            const start = Number.parseInt(m[1], 10);
            const end = m[2] ? Math.min(stat.size - 1, Number.parseInt(m[2], 10)) : stat.size - 1;
            if (start <= end && start < stat.size) {
              res.writeHead(206, {
                'Content-Type': mime,
                'Accept-Ranges': 'bytes',
                'Content-Range': `bytes ${start}-${end}/${stat.size}`,
                'Content-Length': String(end - start + 1),
              });
              fs.createReadStream(safePath, { start, end }).pipe(res);
              return;
            }
          }
        }
        res.writeHead(200, {
          'Content-Type': mime,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(stat.size),
        });
        fs.createReadStream(safePath).pipe(res);
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/comments') {
        const body = await readJsonBody(req);
        const timeSec = Number(body.time_sec ?? 0);
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const author = typeof body.author === 'string' && body.author.trim() ? body.author.trim() : 'reviewer';
        if (!Number.isFinite(timeSec) || timeSec < 0 || !text) {
          return sendJson(res, 400, {
            ok: false,
            error: { code: ERROR_CODES.INPUT_INVALID, message: 'Valid non-negative time_sec and non-empty text are required' },
          });
        }
        let xPct = null;
        let yPct = null;
        const hasX = body.x_pct !== undefined && body.x_pct !== null && body.x_pct !== '';
        const hasY = body.y_pct !== undefined && body.y_pct !== null && body.y_pct !== '';
        if (hasX || hasY) {
          const nx = Number(body.x_pct);
          const ny = Number(body.y_pct);
          if (!hasX || !hasY || !Number.isFinite(nx) || !Number.isFinite(ny) || nx < 0 || nx > 100 || ny < 0 || ny > 100) {
            return sendJson(res, 400, {
              ok: false,
              error: { code: ERROR_CODES.INPUT_INVALID, message: 'x_pct and y_pct must both be numbers in range [0, 100]' },
            });
          }
          xPct = Number(nx.toFixed(2));
          yPct = Number(ny.toFixed(2));
        }
        let fileRef = null;
        if (typeof body.file === 'string' && body.file.trim()) {
          const cleanedFile = body.file.trim();
          if (!cleanedFile.includes('/') && !cleanedFile.includes('\\') && !cleanedFile.includes('..')) {
            fileRef = cleanedFile.slice(0, 140);
          }
        }
        const comments = loadProjectComments(absProj);
        const comment = {
          id: `c-${comments.length + 1}-${crypto.randomBytes(3).toString('hex')}`,
          time_sec: Number(timeSec.toFixed(3)),
          ...(xPct !== null && yPct !== null ? { x_pct: xPct, y_pct: yPct, pin_type: 'frame' } : { pin_type: 'timeline' }),
          ...(fileRef ? { file: fileRef } : {}),
          text,
          author,
          resolved: false,
          created_at: new Date().toISOString(),
        };
        comments.push(comment);
        saveProjectComments(absProj, comments);
        return sendJson(res, 201, { ok: true, comment });
      }

      if (req.method === 'PATCH' && urlObj.pathname.startsWith('/api/comments/')) {
        let commentId;
        try {
          commentId = decodeURIComponent(urlObj.pathname.slice('/api/comments/'.length));
        } catch {
          return sendJson(res, 400, {
            ok: false,
            error: { code: ERROR_CODES.INPUT_INVALID, message: 'Malformed comment ID encoding' },
          });
        }
        const body = await readJsonBody(req);
        const comments = loadProjectComments(absProj);
        const target = comments.find((c) => c.id === commentId);
        if (!target) {
          return sendJson(res, 404, {
            ok: false,
            error: { code: ERROR_CODES.SOURCE_INVALID, message: `Comment not found: ${commentId}` },
          });
        }
        if (typeof body.resolved === 'boolean') target.resolved = body.resolved;
        if (typeof body.text === 'string' && body.text.trim()) target.text = body.text.trim();
        if (body.x_pct !== undefined && body.y_pct !== undefined) {
          const nx = Number(body.x_pct);
          const ny = Number(body.y_pct);
          if (!Number.isFinite(nx) || !Number.isFinite(ny) || nx < 0 || nx > 100 || ny < 0 || ny > 100) {
            return sendJson(res, 400, {
              ok: false,
              error: { code: ERROR_CODES.INPUT_INVALID, message: 'x_pct and y_pct must be in range [0, 100]' },
            });
          }
          target.x_pct = Number(nx.toFixed(2));
          target.y_pct = Number(ny.toFixed(2));
          target.pin_type = 'frame';
        }
        target.updated_at = new Date().toISOString();
        saveProjectComments(absProj, comments);
        return sendJson(res, 200, { ok: true, comment: target });
      }

      return sendJson(res, 404, { ok: false, error: { code: ERROR_CODES.SOURCE_INVALID, message: 'Not found' } });
    } catch (err) {
      const code = err instanceof ReelsStudioError ? err.code : ERROR_CODES.RENDER_FAILED;
      const status = code === ERROR_CODES.PATH_FORBIDDEN ? 403 : 400;
      const uErr = formatUserError(err);
      return sendJson(res, status, {
        ok: false,
        error: {
          code,
          message: err.message,
          error_user: uErr.error_user,
          fix_step: uErr.fix_step,
          stderr_tail: uErr.stderr_tail,
        },
      });
    }
  });

  try {
    await new Promise((resolve, reject) => {
      server.once('error', (err) => reject(new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Studio failed to bind ${STUDIO_BIND_HOST}:${port}: ${err.message}`)));
      server.listen(port, STUDIO_BIND_HOST, () => {
        const addr = server.address();
        actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve();
      });
    });
  } catch (err) {
    db.close();
    throw err;
  }

  return {
    server,
    host: STUDIO_BIND_HOST,
    port: actualPort,
    token: sessionToken,
    url: `http://${STUDIO_BIND_HOST}:${actualPort}/?token=${sessionToken}`,
    db,
    reaper,
    hardwareProfile,
    defaultProjectId,
    startupRecovery,
    close: async () => {
      await reaper.reapAllActive({
        reason: 'Workbench đã đóng trước khi tác vụ hoàn tất.',
        markState: 'interrupted',
      });
      for (const clients of sseClients.values()) {
        for (const c of clients) {
          clearInterval(c.heartbeat);
          try {
            c.res.end();
          } catch {}
        }
      }
      sseClients.clear();
      await new Promise((resolve) => server.close(() => resolve()));
      db.close();
    },
  };
}

export default {
  name: 'workbench',
  version: '4.0.0',
  provides: ['workbench'],
  needs: ['quality'],

  register(api) {
    api.registerService('workbench', { createStudioServer, loadProjectComments, saveProjectComments });

    api.registerCommand({
      name: 'studio',
      summary: 'Start 127.0.0.1 Local Review Studio (or inspect/resolve project comments)',
      usage: 'reels-studio studio --project <dir> [--port 7717] [--comments-ls] [--resolve <id>]',
      async run({ kernel, flags }) {
        const projectDir = flags.project ? String(flags.project) : '';
        if (!projectDir) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--project <dir> is required');
        const absProj = path.resolve(projectDir);
        if (!fs.existsSync(absProj) || !fs.statSync(absProj).isDirectory()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Project directory not found: ${projectDir}`);
        }

        if (flags['comments-ls']) {
          const comments = loadProjectComments(absProj);
          return { project: absProj, count: comments.length, comments };
        }

        if (flags.resolve) {
          const id = String(flags.resolve);
          const comments = loadProjectComments(absProj);
          const found = comments.find((c) => c.id === id);
          if (!found) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Comment not found: ${id}`);
          }
          found.resolved = true;
          found.updated_at = new Date().toISOString();
          saveProjectComments(absProj, comments);
          return { project: absProj, resolved: found };
        }

        const port = Number.parseInt(String(flags.port ?? STUDIO_DEFAULT_PORT), 10);
        if (!Number.isFinite(port) || port < 0 || port > 65535) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--port must be between 0 and 65535');
        }

        const studio = await createStudioServer({ projectDir: absProj, port, kernel });
        process.stdout.write(
          `${JSON.stringify({ ok: true, command: 'studio', host: studio.host, port: studio.port, url: studio.url, project: absProj })}\n`,
        );

        await new Promise((resolve) => {
          const stop = () => studio.close().then(resolve);
          process.once('SIGINT', stop);
          process.once('SIGTERM', stop);
        });
        return { __streamed: true };
      },
    });
  },
};
