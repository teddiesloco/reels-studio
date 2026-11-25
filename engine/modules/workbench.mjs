// Reels Studio v2.0 — Workbench Module: Local Review Studio (strict 127.0.0.1 + timingSafeEqual + Host/Origin checks)

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { ensureContainedNonSymlink, ensureDirSafe, safeWriteText } from '../core/paths.mjs';
import { getReviewStatus } from './quality.mjs';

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
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Reels Studio v2 Local Review Studio</title>
  <style>
    :root { --bg: #0b1220; --card: #111827; --border: #1f2937; --fg: #f8fafc; --muted: #94a3b8; --accent: #2563eb; --ok: #0f766e; --warn: #b45309; --err: #b91c1c; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--fg); }
    .bar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--border); }
    .grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px; padding: 16px; max-width: 1280px; margin: 0 auto; }
    @media (max-width: 768px) { .grid { grid-template-columns: 1fr; } }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px; }
    .badges { display: flex; flex-wrap: wrap; gap: 6px; }
    .badge { display: inline-block; padding: 4px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #1e293b; color: #e2e8f0; }
    .badge.stamped { background: var(--ok); color: #ecfeff; }
    .badge.stale, .badge.invalid { background: var(--err); color: #fef2f2; }
    .badge.pending { background: #334155; color: #cbd5e1; }
    video { width: 100%; max-height: 560px; border-radius: 8px; background: #020617; }
    img.sheet { width: 100%; border-radius: 8px; margin-top: 10px; border: 1px solid var(--border); }
    form { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    input, button { padding: 8px 10px; border-radius: 6px; border: 1px solid #334155; background: #0f172a; color: var(--fg); }
    input[type="text"] { flex: 1 1 200px; }
    input[type="number"] { width: 96px; }
    button { background: var(--accent); border-color: var(--accent); cursor: pointer; font-weight: 600; }
    button.sec { background: #1e293b; border-color: #334155; }
    .comment { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--border); }
    .comment.resolved { opacity: 0.55; text-decoration: line-through; }
    .state-banner { padding: 10px 12px; border-radius: 8px; margin-bottom: 10px; font-size: 14px; }
    .state-loading { background: #1e293b; color: #93c5fd; }
    .state-empty { background: #172554; color: #bfdbfe; }
    .state-error { background: #450a0a; color: #fecaca; border: 1px solid #b91c1c; }
    .muted { color: var(--muted); font-size: 13px; }
  </style>
</head>
<body>
  <header class="bar" data-testid="studio-gate-bar">
    <strong>Reels Studio v2 Studio · 127.0.0.1:${port}</strong>
    <div id="gates" class="badges"><span class="badge">Loading gates...</span></div>
  </header>
  <main class="grid">
    <section class="card" data-testid="studio-video-player">
      <div id="status-banner" class="state-banner state-loading">Loading — Đang nạp dữ liệu dự án...</div>
      <video id="player" controls playsinline hidden></video>
      <div id="empty-video" class="state-banner state-empty" hidden>Chưa có video trong dự án. Hãy chạy <code>reels-studio compose</code> hoặc <code>reels-studio split-podcast</code>.</div>
      <div id="qc-panel" data-testid="studio-qc-panel" style="margin-top:12px;">
        <strong>QC Panel:</strong> <span id="qc-summary" class="muted">Đang kiểm tra trạng thái...</span>
      </div>
      <img id="contact-sheet" class="sheet" alt="12-Frame QC Contact Sheet" hidden />
    </section>
    <section class="card">
      <h2 style="margin-top:0;">Nhận Xét Theo Mốc Giây</h2>
      <form id="comment-form" data-testid="studio-comment-form">
        <input id="time-input" type="number" step="0.1" min="0" value="0" aria-label="Mốc giây" />
        <input id="text-input" type="text" placeholder="Ghi chú sửa cảnh..." aria-label="Nội dung nhận xét" required />
        <button type="submit">Ghim nhận xét</button>
      </form>
      <div id="comments-list" style="margin-top:12px;"></div>
    </section>
  </main>
  <script>
    const token = new URLSearchParams(location.search).get('token') || '';
    const headers = token ? { 'Authorization': 'Bearer ' + token } : {};

    async function loadState() {
      const banner = document.getElementById('status-banner');
      try {
        const res = await fetch('/api/state', { headers });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          banner.className = 'state-banner state-error';
          banner.textContent = 'Error — ' + (data.error?.code || res.status) + ': ' + (data.error?.message || 'Auth failed');
          return;
        }
        banner.hidden = true;
        renderGates(data.gates || {});
        renderMedia(data.media || []);
        renderComments(data.comments || []);
        document.getElementById('qc-summary').textContent =
          'Media: ' + (data.media?.length || 0) + ' file(s) · Zero Watermark · Local 127.0.0.1';
      } catch (e) {
        banner.className = 'state-banner state-error';
        banner.textContent = 'Error — Không kết nối được Studio API.';
      }
    }

    function renderGates(gates) {
      const box = document.getElementById('gates');
      box.innerHTML = '';
      for (const k of ['A', 'B0', 'B', 'C']) {
        const g = gates[k] || { status: 'pending' };
        const span = document.createElement('span');
        span.className = 'badge ' + g.status;
        span.textContent = 'Gate ' + k + ': ' + g.status.toUpperCase();
        box.appendChild(span);
      }
    }

    function renderMedia(media) {
      const player = document.getElementById('player');
      const empty = document.getElementById('empty-video');
      const sheet = document.getElementById('contact-sheet');
      const mp4 = media.find((m) => /\\.(mp4|mov|webm)$/i.test(m.name));
      const jpg = media.find((m) => /contact-sheet\\.jpe?g$/i.test(m.name));
      if (mp4) {
        player.src = '/api/media/' + encodeURIComponent(mp4.name) + (token ? '?token=' + encodeURIComponent(token) : '');
        player.hidden = false;
        empty.hidden = true;
      } else {
        player.hidden = true;
        empty.hidden = false;
      }
      if (jpg) {
        sheet.src = '/api/media/' + encodeURIComponent(jpg.name) + (token ? '?token=' + encodeURIComponent(token) : '');
        sheet.hidden = false;
      }
    }

    function renderComments(comments) {
      const list = document.getElementById('comments-list');
      list.innerHTML = '';
      if (!comments.length) {
        list.innerHTML = '<p class="muted">Chưa có nhận xét nào.</p>';
        return;
      }
      for (const c of comments) {
        const row = document.createElement('div');
        row.className = 'comment' + (c.resolved ? ' resolved' : '');
        const info = document.createElement('span');
        info.textContent = '#' + c.id + ' [' + Number(c.time_sec).toFixed(1) + 's] ' + c.text;
        const btn = document.createElement('button');
        btn.className = 'sec';
        btn.textContent = c.resolved ? 'Mở lại' : 'Xong';
        btn.onclick = async () => {
          await fetch('/api/comments/' + encodeURIComponent(c.id), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({ resolved: !c.resolved }),
          });
          loadState();
        };
        row.appendChild(info);
        row.appendChild(btn);
        list.appendChild(row);
      }
    }

    document.getElementById('comment-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const player = document.getElementById('player');
      const timeVal = Number(document.getElementById('time-input').value || player.currentTime || 0);
      const textInput = document.getElementById('text-input');
      const text = textInput.value.trim();
      if (!text) return;
      await fetch('/api/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ time_sec: timeVal, text }),
      });
      textInput.value = '';
      loadState();
    });

    loadState();
  </script>
</body>
</html>
`;
}

export async function createStudioServer({ projectDir, port = STUDIO_DEFAULT_PORT, token } = {}) {
  if (!projectDir) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--project <dir> is required');
  }
  const absProj = path.resolve(projectDir);
  if (!fs.existsSync(absProj) || !fs.statSync(absProj).isDirectory()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Project directory not found: ${projectDir}`);
  }
  const sessionToken = token || crypto.randomBytes(24).toString('hex');

  let actualPort = port;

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
        return sendJson(res, 200, {
          ok: true,
          project: absProj,
          host: STUDIO_BIND_HOST,
          port: actualPort,
          gates: review.gates,
          media,
          comments,
        });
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
        const comments = loadProjectComments(absProj);
        const comment = {
          id: `c-${comments.length + 1}-${crypto.randomBytes(3).toString('hex')}`,
          time_sec: Number(timeSec.toFixed(3)),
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
        target.updated_at = new Date().toISOString();
        saveProjectComments(absProj, comments);
        return sendJson(res, 200, { ok: true, comment: target });
      }

      return sendJson(res, 404, { ok: false, error: { code: ERROR_CODES.SOURCE_INVALID, message: 'Not found' } });
    } catch (err) {
      const code = err instanceof ReelsStudioError ? err.code : ERROR_CODES.RENDER_FAILED;
      const status = code === ERROR_CODES.PATH_FORBIDDEN ? 403 : 400;
      return sendJson(res, status, { ok: false, error: { code, message: err.message } });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', (err) => reject(new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Studio failed to bind ${STUDIO_BIND_HOST}:${port}: ${err.message}`)));
    server.listen(port, STUDIO_BIND_HOST, () => {
      const addr = server.address();
      actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve();
    });
  });

  return {
    server,
    host: STUDIO_BIND_HOST,
    port: actualPort,
    token: sessionToken,
    url: `http://${STUDIO_BIND_HOST}:${actualPort}/?token=${sessionToken}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export default {
  name: 'workbench',
  version: '2.0.0',
  provides: ['workbench'],
  needs: ['quality'],

  register(api) {
    api.registerService('workbench', { createStudioServer, loadProjectComments, saveProjectComments });

    api.registerCommand({
      name: 'studio',
      summary: 'Start 127.0.0.1 Local Review Studio (or inspect/resolve project comments)',
      usage: 'reels-studio studio --project <dir> [--port 7717] [--comments-ls] [--resolve <id>]',
      async run({ flags }) {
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

        const studio = await createStudioServer({ projectDir: absProj, port });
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
