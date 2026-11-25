// Reels Studio v2.0 — Workbench Module: Local Review Studio (strict 127.0.0.1 + timingSafeEqual + Host/Origin checks)

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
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
