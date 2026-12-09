// Reels Studio v4.0 — Persistent Local Database Foundation (MIT · Zero-Deps)
// Built on Node.js native `node:sqlite` (DatabaseSync, WAL, busy_timeout=5000)
// with automatic atomic JSON fallback when running on Node environments without `node:sqlite`.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureHomeDir } from './config.mjs';
import { ERROR_CODES, ReelsStudioError } from './errors.mjs';
import { ensureContainedNonSymlink, ensureDirSafe } from './paths.mjs';

let SqliteDatabaseSync = null;
try {
  const sqliteMod = await import('node:sqlite');
  if (typeof sqliteMod?.DatabaseSync === 'function') {
    SqliteDatabaseSync = sqliteMod.DatabaseSync;
  }
} catch {
  SqliteDatabaseSync = null;
}

export const SCHEMA_VERSION = 4;

export const REQUIRED_TABLES = Object.freeze([
  'projects',
  'media_assets',
  'transcript_cache',
  'clip_jobs',
  'render_tasks',
]);

export const VALID_TASK_STATES = Object.freeze([
  'queued',
  'running',
  'done',
  'failed',
  'canceled',
  'interrupted',
]);

export function isNodeSqliteAvailable() {
  return Boolean(SqliteDatabaseSync);
}

function nowIso() {
  return new Date().toISOString();
}

function genId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

function toPlainRow(row) {
  if (!row || typeof row !== 'object') return null;
  return { ...row };
}

function safeJsonStringify(value, fallback = '{}') {
  if (typeof value === 'string') {
    try {
      JSON.parse(value);
      return value;
    } catch {
      return fallback;
    }
  }
  if (value === undefined || value === null) return fallback;
  try {
    return JSON.stringify(value);
  } catch {
    return fallback;
  }
}

function safeJsonParse(raw, fallback = null) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function assertNotSymlinkFile(filePath) {
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink()) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Refusing to open symlink database path: ${filePath}`,
      );
    }
    if (st.isDirectory()) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Database path points to a directory: ${filePath}`,
      );
    }
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
    if (err.code !== 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect database path: ${err.message}`);
    }
  }
}

function resolveDbPath(options = {}) {
  if (options.dbPath === ':memory:') return ':memory:';
  if (options.dbPath) {
    const abs = path.resolve(String(options.dbPath));
    assertNotSymlinkFile(abs);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    return abs;
  }
  if (options.projectDir) {
    const absProj = path.resolve(String(options.projectDir));
    const storeDir = ensureDirSafe(path.join(absProj, '.reels-studio'), absProj);
    const dbFile = ensureContainedNonSymlink(path.join('.reels-studio', 'reels.db'), absProj);
    assertNotSymlinkFile(dbFile);
    void storeDir;
    return dbFile;
  }
  const home = ensureHomeDir();
  const dbFile = ensureContainedNonSymlink('reels.db', home);
  assertNotSymlinkFile(dbFile);
  return dbFile;
}

const SQLITE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'file',
  source_path TEXT NOT NULL DEFAULT '',
  duration_sec REAL NOT NULL DEFAULT 0,
  aspect TEXT NOT NULL DEFAULT '9:16',
  status TEXT NOT NULL DEFAULT 'ready',
  deleted_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  role TEXT NOT NULL,
  path TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT DEFAULT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS transcript_cache (
  project_id TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'vi',
  origin TEXT NOT NULL DEFAULT 'existing_sub',
  canonical_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, lang),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS clip_jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  collection_id TEXT DEFAULT NULL,
  title TEXT NOT NULL DEFAULT '',
  hook_score REAL NOT NULL DEFAULT 0,
  start_sec REAL NOT NULL DEFAULT 0,
  end_sec REAL NOT NULL DEFAULT 0,
  trim_start REAL NOT NULL DEFAULT 0,
  fit_mode TEXT NOT NULL DEFAULT 'crop',
  caption_style TEXT NOT NULL DEFAULT 'karaoke',
  status TEXT NOT NULL DEFAULT 'queued',
  error_user TEXT DEFAULT NULL,
  output_mp4 TEXT DEFAULT NULL,
  capcut_draft_dir TEXT DEFAULT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS render_tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT DEFAULT NULL,
  job_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  state TEXT NOT NULL DEFAULT 'queued',
  progress_pct REAL NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  pid INTEGER DEFAULT NULL,
  error_user TEXT DEFAULT NULL,
  stderr_tail TEXT DEFAULT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_deleted ON projects(deleted_at);
CREATE INDEX IF NOT EXISTS idx_media_assets_project ON media_assets(project_id, role);
CREATE INDEX IF NOT EXISTS idx_clip_jobs_project ON clip_jobs(project_id, hook_score DESC);
CREATE INDEX IF NOT EXISTS idx_render_tasks_state ON render_tasks(state, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_render_tasks_project ON render_tasks(project_id, updated_at DESC);
`;

function createSqliteStore(dbPath) {
  const db = new SqliteDatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(SQLITE_SCHEMA_SQL);

  let closed = false;
  const ensureOpen = () => {
    if (closed) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'Reels database handle is already closed');
    }
  };

  return {
    backend: 'sqlite',
    dbPath,
    schemaVersion: SCHEMA_VERSION,

    getPragmas() {
      ensureOpen();
      const jm = toPlainRow(db.prepare('PRAGMA journal_mode').get());
      const bt = toPlainRow(db.prepare('PRAGMA busy_timeout').get());
      const fk = toPlainRow(db.prepare('PRAGMA foreign_keys').get());
      return {
        journal_mode: String(jm?.journal_mode || '').toLowerCase(),
        busy_timeout: Number(bt?.timeout ?? bt?.busy_timeout ?? 0),
        foreign_keys: Number(fk?.foreign_keys ?? 0),
      };
    },

    getTableNames() {
      ensureOpen();
      const rows = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC")
        .all();
      return rows.map((r) => String(r.name));
    },

    upsertProject(input = {}) {
      ensureOpen();
      const ts = nowIso();
      const id = String(input.id || genId('prj'));
      const existing = toPlainRow(db.prepare('SELECT * FROM projects WHERE id = ?').get(id));
      const row = {
        id,
        title: String(input.title ?? existing?.title ?? 'Untitled Project'),
        source_type: String(input.source_type ?? existing?.source_type ?? 'file'),
        source_path: String(input.source_path ?? existing?.source_path ?? ''),
        duration_sec: Number(input.duration_sec ?? existing?.duration_sec ?? 0) || 0,
        aspect: String(input.aspect ?? existing?.aspect ?? '9:16'),
        status: String(input.status ?? existing?.status ?? 'ready'),
        deleted_at: input.deleted_at !== undefined ? input.deleted_at : (existing?.deleted_at ?? null),
        created_at: existing?.created_at || String(input.created_at || ts),
        updated_at: ts,
      };
      db.prepare(
        `INSERT INTO projects (id, title, source_type, source_path, duration_sec, aspect, status, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           source_type = excluded.source_type,
           source_path = excluded.source_path,
           duration_sec = excluded.duration_sec,
           aspect = excluded.aspect,
           status = excluded.status,
           deleted_at = excluded.deleted_at,
           updated_at = excluded.updated_at`,
      ).run(
        row.id,
        row.title,
        row.source_type,
        row.source_path,
        row.duration_sec,
        row.aspect,
        row.status,
        row.deleted_at,
        row.created_at,
        row.updated_at,
      );
      return row;
    },

    getProject(id, { includeDeleted = false } = {}) {
      ensureOpen();
      const sql = includeDeleted
        ? 'SELECT * FROM projects WHERE id = ?'
        : 'SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL';
      return toPlainRow(db.prepare(sql).get(String(id)));
    },

    listProjects({ includeDeleted = false, limit = 100 } = {}) {
      ensureOpen();
      const lim = Math.max(1, Math.min(500, Number(limit) || 100));
      const sql = includeDeleted
        ? 'SELECT * FROM projects ORDER BY updated_at DESC LIMIT ?'
        : 'SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?';
      return db.prepare(sql).all(lim).map(toPlainRow);
    },

    softDeleteProject(id) {
      ensureOpen();
      const existing = toPlainRow(db.prepare('SELECT * FROM projects WHERE id = ?').get(String(id)));
      if (!existing) return null;
      const ts = nowIso();
      db.prepare('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ?').run(ts, ts, String(id));
      return toPlainRow(db.prepare('SELECT * FROM projects WHERE id = ?').get(String(id)));
    },

    restoreProject(id) {
      ensureOpen();
      const existing = toPlainRow(db.prepare('SELECT * FROM projects WHERE id = ?').get(String(id)));
      if (!existing) return null;
      const ts = nowIso();
      db.prepare('UPDATE projects SET deleted_at = NULL, updated_at = ? WHERE id = ?').run(ts, String(id));
      return toPlainRow(db.prepare('SELECT * FROM projects WHERE id = ?').get(String(id)));
    },

    upsertMediaAsset(input = {}) {
      ensureOpen();
      const id = String(input.id || genId('ast'));
      const existing = toPlainRow(db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id));
      const row = {
        id,
        project_id: String(input.project_id),
        role: String(input.role || 'source'),
        path: String(input.path || ''),
        size_bytes: Math.max(0, Number.parseInt(String(input.size_bytes ?? 0), 10) || 0),
        sha256: input.sha256 ? String(input.sha256) : null,
        meta_json: safeJsonStringify(input.meta_json ?? input.meta ?? {}, '{}'),
        created_at: existing?.created_at || String(input.created_at || nowIso()),
      };
      db.prepare(
        `INSERT INTO media_assets (id, project_id, role, path, size_bytes, sha256, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           role = excluded.role,
           path = excluded.path,
           size_bytes = excluded.size_bytes,
           sha256 = excluded.sha256,
           meta_json = excluded.meta_json`,
      ).run(row.id, row.project_id, row.role, row.path, row.size_bytes, row.sha256, row.meta_json, row.created_at);
      return row;
    },

    listMediaAssets(projectId, { role = null } = {}) {
      ensureOpen();
      const rows = role
        ? db.prepare('SELECT * FROM media_assets WHERE project_id = ? AND role = ? ORDER BY created_at DESC').all(String(projectId), String(role))
        : db.prepare('SELECT * FROM media_assets WHERE project_id = ? ORDER BY created_at DESC').all(String(projectId));
      return rows.map(toPlainRow);
    },

    findMediaAssetBySha256(projectId, sha256) {
      ensureOpen();
      if (!sha256) return null;
      return toPlainRow(
        db.prepare('SELECT * FROM media_assets WHERE project_id = ? AND sha256 = ? LIMIT 1').get(String(projectId), String(sha256)),
      );
    },

    saveTranscriptCache({ project_id, lang = 'vi', origin = 'existing_sub', canonical, canonical_json }) {
      ensureOpen();
      const ts = nowIso();
      const payload = canonical_json !== undefined ? safeJsonStringify(canonical_json, '{}') : safeJsonStringify(canonical, '{}');
      db.prepare(
        `INSERT INTO transcript_cache (project_id, lang, origin, canonical_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(project_id, lang) DO UPDATE SET
           origin = excluded.origin,
           canonical_json = excluded.canonical_json,
           updated_at = excluded.updated_at`,
      ).run(String(project_id), String(lang), String(origin), payload, ts);
      const saved = toPlainRow(
        db.prepare('SELECT * FROM transcript_cache WHERE project_id = ? AND lang = ?').get(String(project_id), String(lang)),
      );
      return saved ? { ...saved, canonical: safeJsonParse(saved.canonical_json, null) } : null;
    },

    getTranscriptCache(projectId, lang = 'vi') {
      ensureOpen();
      const row = toPlainRow(
        db.prepare('SELECT * FROM transcript_cache WHERE project_id = ? AND lang = ?').get(String(projectId), String(lang)),
      );
      if (!row) return null;
      return { ...row, canonical: safeJsonParse(row.canonical_json, null) };
    },

    upsertClipJob(input = {}) {
      ensureOpen();
      const ts = nowIso();
      const id = String(input.id || genId('clip'));
      const existing = toPlainRow(db.prepare('SELECT * FROM clip_jobs WHERE id = ?').get(id));
      const row = {
        id,
        project_id: String(input.project_id ?? existing?.project_id ?? ''),
        collection_id: input.collection_id !== undefined ? (input.collection_id ? String(input.collection_id) : null) : (existing?.collection_id ?? null),
        title: String(input.title ?? existing?.title ?? ''),
        hook_score: Number(input.hook_score ?? existing?.hook_score ?? 0) || 0,
        start_sec: Number(input.start_sec ?? existing?.start_sec ?? 0) || 0,
        end_sec: Number(input.end_sec ?? existing?.end_sec ?? 0) || 0,
        trim_start: Number(input.trim_start ?? existing?.trim_start ?? 0) || 0,
        fit_mode: String(input.fit_mode ?? existing?.fit_mode ?? 'crop'),
        caption_style: String(input.caption_style ?? existing?.caption_style ?? 'karaoke'),
        status: String(input.status ?? existing?.status ?? 'queued'),
        error_user: input.error_user !== undefined ? (input.error_user ? String(input.error_user) : null) : (existing?.error_user ?? null),
        output_mp4: input.output_mp4 !== undefined ? (input.output_mp4 ? String(input.output_mp4) : null) : (existing?.output_mp4 ?? null),
        capcut_draft_dir: input.capcut_draft_dir !== undefined ? (input.capcut_draft_dir ? String(input.capcut_draft_dir) : null) : (existing?.capcut_draft_dir ?? null),
        created_at: existing?.created_at || String(input.created_at || ts),
        updated_at: ts,
      };
      db.prepare(
        `INSERT INTO clip_jobs (
           id, project_id, collection_id, title, hook_score, start_sec, end_sec, trim_start,
           fit_mode, caption_style, status, error_user, output_mp4, capcut_draft_dir, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           collection_id = excluded.collection_id,
           title = excluded.title,
           hook_score = excluded.hook_score,
           start_sec = excluded.start_sec,
           end_sec = excluded.end_sec,
           trim_start = excluded.trim_start,
           fit_mode = excluded.fit_mode,
           caption_style = excluded.caption_style,
           status = excluded.status,
           error_user = excluded.error_user,
           output_mp4 = excluded.output_mp4,
           capcut_draft_dir = excluded.capcut_draft_dir,
           updated_at = excluded.updated_at`,
      ).run(
        row.id,
        row.project_id,
        row.collection_id,
        row.title,
        row.hook_score,
        row.start_sec,
        row.end_sec,
        row.trim_start,
        row.fit_mode,
        row.caption_style,
        row.status,
        row.error_user,
        row.output_mp4,
        row.capcut_draft_dir,
        row.created_at,
        row.updated_at,
      );
      return row;
    },

    getClipJob(id) {
      ensureOpen();
      return toPlainRow(db.prepare('SELECT * FROM clip_jobs WHERE id = ?').get(String(id)));
    },

    listClipJobs(projectId, { collectionId = null, status = null } = {}) {
      ensureOpen();
      const clauses = ['project_id = ?'];
      const params = [String(projectId)];
      if (collectionId) {
        clauses.push('collection_id = ?');
        params.push(String(collectionId));
      }
      if (status) {
        clauses.push('status = ?');
        params.push(String(status));
      }
      const sql = `SELECT * FROM clip_jobs WHERE ${clauses.join(' AND ')} ORDER BY hook_score DESC, start_sec ASC`;
      return db.prepare(sql).all(...params).map(toPlainRow);
    },

    updateClipJob(id, patch = {}) {
      ensureOpen();
      const existing = toPlainRow(db.prepare('SELECT * FROM clip_jobs WHERE id = ?').get(String(id)));
      if (!existing) return null;
      return this.upsertClipJob({ ...existing, ...patch, id: existing.id, project_id: existing.project_id });
    },

    createRenderTask(input = {}) {
      ensureOpen();
      const ts = nowIso();
      const id = String(input.id || genId('task'));
      const state = VALID_TASK_STATES.includes(input.state) ? input.state : 'queued';
      const row = {
        id,
        project_id: input.project_id ? String(input.project_id) : null,
        job_type: String(input.job_type || input.action || 'generic'),
        payload_json: safeJsonStringify(input.payload_json ?? input.payload ?? {}, '{}'),
        state,
        progress_pct: Math.max(0, Math.min(100, Number(input.progress_pct ?? 0) || 0)),
        attempts: Math.max(0, Number.parseInt(String(input.attempts ?? 0), 10) || 0),
        pid: Number.isInteger(input.pid) && input.pid > 0 ? input.pid : null,
        error_user: input.error_user ? String(input.error_user) : null,
        stderr_tail: input.stderr_tail ? String(input.stderr_tail) : null,
        created_at: String(input.created_at || ts),
        updated_at: String(input.updated_at || ts),
      };
      db.prepare(
        `INSERT INTO render_tasks (
           id, project_id, job_type, payload_json, state, progress_pct, attempts, pid, error_user, stderr_tail, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id = excluded.project_id,
           job_type = excluded.job_type,
           payload_json = excluded.payload_json,
           state = excluded.state,
           progress_pct = excluded.progress_pct,
           attempts = excluded.attempts,
           pid = excluded.pid,
           error_user = excluded.error_user,
           stderr_tail = excluded.stderr_tail,
           updated_at = excluded.updated_at`,
      ).run(
        row.id,
        row.project_id,
        row.job_type,
        row.payload_json,
        row.state,
        row.progress_pct,
        row.attempts,
        row.pid,
        row.error_user,
        row.stderr_tail,
        row.created_at,
        row.updated_at,
      );
      return { ...row, payload: safeJsonParse(row.payload_json, {}) };
    },

    getRenderTask(id) {
      ensureOpen();
      const row = toPlainRow(db.prepare('SELECT * FROM render_tasks WHERE id = ?').get(String(id)));
      return row ? { ...row, payload: safeJsonParse(row.payload_json, {}) } : null;
    },

    listRenderTasks({ projectId = null, state = null, limit = 100 } = {}) {
      ensureOpen();
      const clauses = [];
      const params = [];
      if (projectId) {
        clauses.push('project_id = ?');
        params.push(String(projectId));
      }
      if (state) {
        clauses.push('state = ?');
        params.push(String(state));
      }
      const lim = Math.max(1, Math.min(500, Number(limit) || 100));
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const sql = `SELECT * FROM render_tasks ${where} ORDER BY created_at DESC, updated_at DESC LIMIT ?`;
      return db
        .prepare(sql)
        .all(...params, lim)
        .map(toPlainRow)
        .map((row) => ({ ...row, payload: safeJsonParse(row.payload_json, {}) }));
    },

    updateRenderTask(id, patch = {}) {
      ensureOpen();
      const existing = toPlainRow(db.prepare('SELECT * FROM render_tasks WHERE id = ?').get(String(id)));
      if (!existing) return null;
      const nextState = patch.state !== undefined
        ? (VALID_TASK_STATES.includes(patch.state) ? patch.state : existing.state)
        : existing.state;
      const nextPayload = patch.payload_json !== undefined || patch.payload !== undefined
        ? safeJsonStringify(patch.payload_json ?? patch.payload, existing.payload_json)
        : existing.payload_json;
      const next = {
        ...existing,
        project_id: patch.project_id !== undefined ? (patch.project_id ? String(patch.project_id) : null) : existing.project_id,
        job_type: patch.job_type !== undefined ? String(patch.job_type) : existing.job_type,
        payload_json: nextPayload,
        state: nextState,
        progress_pct: patch.progress_pct !== undefined ? Math.max(0, Math.min(100, Number(patch.progress_pct) || 0)) : existing.progress_pct,
        attempts: patch.attempts !== undefined ? Math.max(0, Number.parseInt(String(patch.attempts), 10) || 0) : existing.attempts,
        pid: patch.pid !== undefined ? (Number.isInteger(patch.pid) && patch.pid > 0 ? patch.pid : null) : existing.pid,
        error_user: patch.error_user !== undefined ? (patch.error_user ? String(patch.error_user) : null) : existing.error_user,
        stderr_tail: patch.stderr_tail !== undefined ? (patch.stderr_tail ? String(patch.stderr_tail) : null) : existing.stderr_tail,
        updated_at: nowIso(),
      };
      db.prepare(
        `UPDATE render_tasks
         SET project_id = ?, job_type = ?, payload_json = ?, state = ?, progress_pct = ?, attempts = ?, pid = ?, error_user = ?, stderr_tail = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        next.project_id,
        next.job_type,
        next.payload_json,
        next.state,
        next.progress_pct,
        next.attempts,
        next.pid,
        next.error_user,
        next.stderr_tail,
        next.updated_at,
        next.id,
      );
      return { ...next, payload: safeJsonParse(next.payload_json, {}) };
    },

    setTaskPid(id, pid) {
      return this.updateRenderTask(id, { pid: Number.isInteger(pid) && pid > 0 ? pid : null });
    },

    cancelRenderTask(id, reason = 'Người dùng đã hủy tác vụ') {
      return this.updateRenderTask(id, {
        state: 'canceled',
        pid: null,
        error_user: String(reason),
      });
    },

    recoverInterruptedTasks({
      reason = 'Phiên trước đã kết thúc đột ngột khi tác vụ đang chạy. Vui lòng chạy lại tác vụ.',
      targetState = 'interrupted',
    } = {}) {
      ensureOpen();
      const finalState = targetState === 'failed' ? 'failed' : 'interrupted';
      const stale = db.prepare("SELECT * FROM render_tasks WHERE state = 'running'").all().map(toPlainRow);
      const recovered = [];
      const ts = nowIso();
      const stmt = db.prepare(
        'UPDATE render_tasks SET state = ?, pid = NULL, error_user = ?, updated_at = ? WHERE id = ?',
      );
      for (const row of stale) {
        stmt.run(finalState, String(reason), ts, row.id);
        recovered.push({
          id: row.id,
          project_id: row.project_id,
          job_type: row.job_type,
          previous_state: 'running',
          state: finalState,
          previous_pid: row.pid ?? null,
          error_user: String(reason),
          updated_at: ts,
        });
      }
      return recovered;
    },

    close() {
      if (!closed) {
        closed = true;
        db.close();
      }
    },
  };
}

function createJsonAtomicStore(dbPath) {
  const filePath = dbPath === ':memory:' ? null : (dbPath.endsWith('.json') ? dbPath : `${dbPath}.json`);
  const emptyState = () => ({
    schema_version: SCHEMA_VERSION,
    projects: {},
    media_assets: {},
    transcript_cache: {},
    clip_jobs: {},
    render_tasks: {},
  });

  let state = emptyState();
  if (filePath && fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        state = { ...emptyState(), ...parsed };
      }
    } catch {
      state = emptyState();
    }
  }

  let closed = false;
  const ensureOpen = () => {
    if (closed) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'Reels database handle is already closed');
    }
  };

  const persist = () => {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
  };

  persist();

  return {
    backend: 'json-atomic',
    dbPath: filePath || ':memory:',
    schemaVersion: SCHEMA_VERSION,

    getPragmas() {
      ensureOpen();
      return { journal_mode: 'atomic-json', busy_timeout: 5000, foreign_keys: 1 };
    },

    getTableNames() {
      ensureOpen();
      return [...REQUIRED_TABLES].sort();
    },

    upsertProject(input = {}) {
      ensureOpen();
      const ts = nowIso();
      const id = String(input.id || genId('prj'));
      const existing = state.projects[id];
      const row = {
        id,
        title: String(input.title ?? existing?.title ?? 'Untitled Project'),
        source_type: String(input.source_type ?? existing?.source_type ?? 'file'),
        source_path: String(input.source_path ?? existing?.source_path ?? ''),
        duration_sec: Number(input.duration_sec ?? existing?.duration_sec ?? 0) || 0,
        aspect: String(input.aspect ?? existing?.aspect ?? '9:16'),
        status: String(input.status ?? existing?.status ?? 'ready'),
        deleted_at: input.deleted_at !== undefined ? input.deleted_at : (existing?.deleted_at ?? null),
        created_at: existing?.created_at || String(input.created_at || ts),
        updated_at: ts,
      };
      state.projects[id] = row;
      persist();
      return { ...row };
    },

    getProject(id, { includeDeleted = false } = {}) {
      ensureOpen();
      const row = state.projects[String(id)];
      if (!row) return null;
      if (!includeDeleted && row.deleted_at) return null;
      return { ...row };
    },

    listProjects({ includeDeleted = false, limit = 100 } = {}) {
      ensureOpen();
      const lim = Math.max(1, Math.min(500, Number(limit) || 100));
      return Object.values(state.projects)
        .filter((p) => includeDeleted || !p.deleted_at)
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
        .slice(0, lim)
        .map((r) => ({ ...r }));
    },

    softDeleteProject(id) {
      ensureOpen();
      const row = state.projects[String(id)];
      if (!row) return null;
      const ts = nowIso();
      row.deleted_at = ts;
      row.updated_at = ts;
      persist();
      return { ...row };
    },

    restoreProject(id) {
      ensureOpen();
      const row = state.projects[String(id)];
      if (!row) return null;
      row.deleted_at = null;
      row.updated_at = nowIso();
      persist();
      return { ...row };
    },

    upsertMediaAsset(input = {}) {
      ensureOpen();
      const id = String(input.id || genId('ast'));
      const existing = state.media_assets[id];
      const row = {
        id,
        project_id: String(input.project_id),
        role: String(input.role || 'source'),
        path: String(input.path || ''),
        size_bytes: Math.max(0, Number.parseInt(String(input.size_bytes ?? 0), 10) || 0),
        sha256: input.sha256 ? String(input.sha256) : null,
        meta_json: safeJsonStringify(input.meta_json ?? input.meta ?? {}, '{}'),
        created_at: existing?.created_at || String(input.created_at || nowIso()),
      };
      state.media_assets[id] = row;
      persist();
      return { ...row };
    },

    listMediaAssets(projectId, { role = null } = {}) {
      ensureOpen();
      return Object.values(state.media_assets)
        .filter((a) => a.project_id === String(projectId) && (!role || a.role === String(role)))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .map((r) => ({ ...r }));
    },

    findMediaAssetBySha256(projectId, sha256) {
      ensureOpen();
      if (!sha256) return null;
      const hit = Object.values(state.media_assets).find(
        (a) => a.project_id === String(projectId) && a.sha256 === String(sha256),
      );
      return hit ? { ...hit } : null;
    },

    saveTranscriptCache({ project_id, lang = 'vi', origin = 'existing_sub', canonical, canonical_json }) {
      ensureOpen();
      const key = `${String(project_id)}::${String(lang)}`;
      const row = {
        project_id: String(project_id),
        lang: String(lang),
        origin: String(origin),
        canonical_json: canonical_json !== undefined ? safeJsonStringify(canonical_json, '{}') : safeJsonStringify(canonical, '{}'),
        updated_at: nowIso(),
      };
      state.transcript_cache[key] = row;
      persist();
      return { ...row, canonical: safeJsonParse(row.canonical_json, null) };
    },

    getTranscriptCache(projectId, lang = 'vi') {
      ensureOpen();
      const row = state.transcript_cache[`${String(projectId)}::${String(lang)}`];
      return row ? { ...row, canonical: safeJsonParse(row.canonical_json, null) } : null;
    },

    upsertClipJob(input = {}) {
      ensureOpen();
      const ts = nowIso();
      const id = String(input.id || genId('clip'));
      const existing = state.clip_jobs[id];
      const row = {
        id,
        project_id: String(input.project_id ?? existing?.project_id ?? ''),
        collection_id: input.collection_id !== undefined ? (input.collection_id ? String(input.collection_id) : null) : (existing?.collection_id ?? null),
        title: String(input.title ?? existing?.title ?? ''),
        hook_score: Number(input.hook_score ?? existing?.hook_score ?? 0) || 0,
        start_sec: Number(input.start_sec ?? existing?.start_sec ?? 0) || 0,
        end_sec: Number(input.end_sec ?? existing?.end_sec ?? 0) || 0,
        trim_start: Number(input.trim_start ?? existing?.trim_start ?? 0) || 0,
        fit_mode: String(input.fit_mode ?? existing?.fit_mode ?? 'crop'),
        caption_style: String(input.caption_style ?? existing?.caption_style ?? 'karaoke'),
        status: String(input.status ?? existing?.status ?? 'queued'),
        error_user: input.error_user !== undefined ? (input.error_user ? String(input.error_user) : null) : (existing?.error_user ?? null),
        output_mp4: input.output_mp4 !== undefined ? (input.output_mp4 ? String(input.output_mp4) : null) : (existing?.output_mp4 ?? null),
        capcut_draft_dir: input.capcut_draft_dir !== undefined ? (input.capcut_draft_dir ? String(input.capcut_draft_dir) : null) : (existing?.capcut_draft_dir ?? null),
        created_at: existing?.created_at || String(input.created_at || ts),
        updated_at: ts,
      };
      state.clip_jobs[id] = row;
      persist();
      return { ...row };
    },

    getClipJob(id) {
      ensureOpen();
      const row = state.clip_jobs[String(id)];
      return row ? { ...row } : null;
    },

    listClipJobs(projectId, { collectionId = null, status = null } = {}) {
      ensureOpen();
      return Object.values(state.clip_jobs)
        .filter((c) => c.project_id === String(projectId))
        .filter((c) => !collectionId || c.collection_id === String(collectionId))
        .filter((c) => !status || c.status === String(status))
        .sort((a, b) => (b.hook_score - a.hook_score) || (a.start_sec - b.start_sec))
        .map((r) => ({ ...r }));
    },

    updateClipJob(id, patch = {}) {
      ensureOpen();
      const existing = state.clip_jobs[String(id)];
      if (!existing) return null;
      return this.upsertClipJob({ ...existing, ...patch, id: existing.id, project_id: existing.project_id });
    },

    createRenderTask(input = {}) {
      ensureOpen();
      const ts = nowIso();
      const id = String(input.id || genId('task'));
      const row = {
        id,
        project_id: input.project_id ? String(input.project_id) : null,
        job_type: String(input.job_type || input.action || 'generic'),
        payload_json: safeJsonStringify(input.payload_json ?? input.payload ?? {}, '{}'),
        state: VALID_TASK_STATES.includes(input.state) ? input.state : 'queued',
        progress_pct: Math.max(0, Math.min(100, Number(input.progress_pct ?? 0) || 0)),
        attempts: Math.max(0, Number.parseInt(String(input.attempts ?? 0), 10) || 0),
        pid: Number.isInteger(input.pid) && input.pid > 0 ? input.pid : null,
        error_user: input.error_user ? String(input.error_user) : null,
        stderr_tail: input.stderr_tail ? String(input.stderr_tail) : null,
        created_at: String(input.created_at || ts),
        updated_at: String(input.updated_at || ts),
      };
      state.render_tasks[id] = row;
      persist();
      return { ...row, payload: safeJsonParse(row.payload_json, {}) };
    },

    getRenderTask(id) {
      ensureOpen();
      const row = state.render_tasks[String(id)];
      return row ? { ...row, payload: safeJsonParse(row.payload_json, {}) } : null;
    },

    listRenderTasks({ projectId = null, state: stateFilter = null, limit = 100 } = {}) {
      ensureOpen();
      const lim = Math.max(1, Math.min(500, Number(limit) || 100));
      return Object.values(state.render_tasks)
        .filter((t) => (!projectId || t.project_id === String(projectId)) && (!stateFilter || t.state === String(stateFilter)))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .slice(0, lim)
        .map((r) => ({ ...r, payload: safeJsonParse(r.payload_json, {}) }));
    },

    updateRenderTask(id, patch = {}) {
      ensureOpen();
      const existing = state.render_tasks[String(id)];
      if (!existing) return null;
      const next = {
        ...existing,
        project_id: patch.project_id !== undefined ? (patch.project_id ? String(patch.project_id) : null) : existing.project_id,
        job_type: patch.job_type !== undefined ? String(patch.job_type) : existing.job_type,
        payload_json: patch.payload_json !== undefined || patch.payload !== undefined
          ? safeJsonStringify(patch.payload_json ?? patch.payload, existing.payload_json)
          : existing.payload_json,
        state: patch.state !== undefined && VALID_TASK_STATES.includes(patch.state) ? patch.state : existing.state,
        progress_pct: patch.progress_pct !== undefined ? Math.max(0, Math.min(100, Number(patch.progress_pct) || 0)) : existing.progress_pct,
        attempts: patch.attempts !== undefined ? Math.max(0, Number.parseInt(String(patch.attempts), 10) || 0) : existing.attempts,
        pid: patch.pid !== undefined ? (Number.isInteger(patch.pid) && patch.pid > 0 ? patch.pid : null) : existing.pid,
        error_user: patch.error_user !== undefined ? (patch.error_user ? String(patch.error_user) : null) : existing.error_user,
        stderr_tail: patch.stderr_tail !== undefined ? (patch.stderr_tail ? String(patch.stderr_tail) : null) : existing.stderr_tail,
        updated_at: nowIso(),
      };
      state.render_tasks[String(id)] = next;
      persist();
      return { ...next, payload: safeJsonParse(next.payload_json, {}) };
    },

    setTaskPid(id, pid) {
      return this.updateRenderTask(id, { pid: Number.isInteger(pid) && pid > 0 ? pid : null });
    },

    cancelRenderTask(id, reason = 'Người dùng đã hủy tác vụ') {
      return this.updateRenderTask(id, {
        state: 'canceled',
        pid: null,
        error_user: String(reason),
      });
    },

    recoverInterruptedTasks({
      reason = 'Phiên trước đã kết thúc đột ngột khi tác vụ đang chạy. Vui lòng chạy lại tác vụ.',
      targetState = 'interrupted',
    } = {}) {
      ensureOpen();
      const finalState = targetState === 'failed' ? 'failed' : 'interrupted';
      const recovered = [];
      const ts = nowIso();
      for (const row of Object.values(state.render_tasks)) {
        if (row.state === 'running') {
          const prevPid = row.pid ?? null;
          row.state = finalState;
          row.pid = null;
          row.error_user = String(reason);
          row.updated_at = ts;
          recovered.push({
            id: row.id,
            project_id: row.project_id,
            job_type: row.job_type,
            previous_state: 'running',
            state: finalState,
            previous_pid: prevPid,
            error_user: String(reason),
            updated_at: ts,
          });
        }
      }
      if (recovered.length) persist();
      return recovered;
    },

    close() {
      if (!closed) {
        persist();
        closed = true;
      }
    },
  };
}

export function openReelsDb(options = {}) {
  const dbPath = resolveDbPath(options);
  const useJson = Boolean(options.forceJsonFallback) || !SqliteDatabaseSync;
  if (!useJson) {
    try {
      return createSqliteStore(dbPath);
    } catch {
      return createJsonAtomicStore(dbPath);
    }
  }
  return createJsonAtomicStore(dbPath);
}
