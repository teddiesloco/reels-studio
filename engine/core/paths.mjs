// AgentCut v2.0 — Path Guards, Atomic Writes, URL Redaction, Remote Validators

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AgentCutError, ERROR_CODES } from './errors.mjs';

const FFMPEG_UNSAFE_DIR_RE = /[':;,\[\]\\\r\n]/;
const SENSITIVE_QUERY_KEY_RE = /(key|token|secret|auth|pass|sig|cred)/i;
const SSH_HOST_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;
const REMOTE_PATH_RE = /^[A-Za-z0-9._/][A-Za-z0-9._/-]*$/;

function resolveWithExistingParent(targetPath) {
  const abs = path.resolve(targetPath);
  try {
    return fs.realpathSync(abs);
  } catch {
    const parts = [];
    let cur = abs;
    while (true) {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      parts.unshift(path.basename(cur));
      cur = parent;
      try {
        const realParent = fs.realpathSync(cur);
        return path.join(realParent, ...parts);
      } catch {
        // climb up
      }
    }
  }
}

function statInode(filePath) {
  try {
    const st = fs.statSync(filePath, { bigint: true });
    return { dev: st.dev, ino: st.ino, nlink: st.nlink };
  } catch {
    return null;
  }
}

function lstatInode(filePath) {
  try {
    const st = fs.lstatSync(filePath, { bigint: true });
    return { dev: st.dev, ino: st.ino, nlink: st.nlink, isSymlink: st.isSymbolicLink() };
  } catch {
    return null;
  }
}

export function sameFileIdentity(pathA, pathB) {
  if (!pathA || !pathB) return false;
  const absA = path.resolve(pathA);
  const absB = path.resolve(pathB);
  if (absA === absB) return true;

  const realA = resolveWithExistingParent(absA);
  const realB = resolveWithExistingParent(absB);
  if (realA === realB) return true;

  const stA = statInode(absA);
  const stB = statInode(absB);
  if (stA && stB && stA.dev === stB.dev && stA.ino === stB.ino) {
    return true;
  }

  const lstA = lstatInode(absA);
  const lstB = lstatInode(absB);
  if (lstA && lstB && lstA.dev === lstB.dev && lstA.ino === lstB.ino) {
    return true;
  }

  return false;
}

export function guardNotOverwriteSource(outPath, sources = []) {
  if (!outPath || typeof outPath !== 'string') {
    throw new AgentCutError(ERROR_CODES.INPUT_INVALID, 'Output path is required');
  }
  const absOut = path.resolve(outPath);

  // Also check if outPath is a pre-existing symlink pointing to a source or anywhere unsafe
  let outLstat = null;
  try {
    outLstat = fs.lstatSync(absOut);
  } catch {
    // does not exist yet
  }

  for (const src of sources) {
    if (!src || typeof src !== 'string') continue;
    if (sameFileIdentity(absOut, src)) {
      throw new AgentCutError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Refusing to overwrite source file: ${outPath}`,
        { hint: 'Choose a distinct output path that does not point to or hardlink any source file.' },
      );
    }
  }

  if (outLstat && outLstat.isSymbolicLink()) {
    // Resolve symlink target and re-check against all sources
    try {
      const linkReal = fs.realpathSync(absOut);
      for (const src of sources) {
        if (src && sameFileIdentity(linkReal, src)) {
          throw new AgentCutError(
            ERROR_CODES.PATH_FORBIDDEN,
            `Refusing to overwrite source file through symlink: ${outPath}`,
            { hint: 'Remove the symlink or choose a fresh output path.' },
          );
        }
      }
    } catch (err) {
      if (err instanceof AgentCutError) throw err;
    }
  }

  return absOut;
}

export function ensureContainedNonSymlink(targetPath, rootDir) {
  if (!targetPath || !rootDir) {
    throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, 'Target path and root directory are required');
  }
  const absRoot = path.resolve(rootDir);
  let realRoot = absRoot;
  try {
    const rootLst = fs.lstatSync(absRoot);
    if (rootLst.isSymbolicLink()) {
      throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Root directory must not be a symlink: ${rootDir}`);
    }
    realRoot = fs.realpathSync(absRoot);
  } catch (err) {
    if (err instanceof AgentCutError) throw err;
    realRoot = resolveWithExistingParent(absRoot);
  }

  const absTarget = path.resolve(absRoot, targetPath);
  const rel = path.relative(absRoot, absTarget);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new AgentCutError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Path escapes target root directory: ${targetPath}`,
      { hint: 'Keep target paths strictly within the allowed root directory.' },
    );
  }

  // Walk every segment from root to target and reject symlinks
  const segments = rel ? rel.split(path.sep).filter(Boolean) : [];
  let cur = realRoot;
  for (const seg of segments) {
    if (seg === '..') {
      throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Parent traversal forbidden: ${targetPath}`);
    }
    cur = path.join(cur, seg);
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        throw new AgentCutError(
          ERROR_CODES.PATH_FORBIDDEN,
          `Refusing to traverse or write through symlink: ${cur}`,
          { hint: 'Remove the symlink before writing.' },
        );
      }
    } catch (err) {
      if (err instanceof AgentCutError) throw err;
      // Non-existent suffix segment is fine to create later
    }
  }

  const finalReal = resolveWithExistingParent(absTarget);
  const finalRel = path.relative(realRoot, finalReal);
  if (finalRel === '..' || finalRel.startsWith(`..${path.sep}`) || path.isAbsolute(finalRel)) {
    throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Resolved path escapes root directory: ${targetPath}`);
  }

  return absTarget;
}

export function atomicWriteFile(targetPath, data, opts = {}) {
  const { mode, rejectHardlink = true, rootDir } = opts;
  const absTarget = rootDir
    ? ensureContainedNonSymlink(targetPath, rootDir)
    : path.resolve(targetPath);

  const dir = path.dirname(absTarget);

  // Check existing target before writing
  try {
    const st = fs.lstatSync(absTarget);
    if (st.isSymbolicLink()) {
      throw new AgentCutError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Refusing to overwrite symlink: ${absTarget}`,
      );
    }
    if (st.isDirectory()) {
      throw new AgentCutError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Target path is a directory: ${absTarget}`,
      );
    }
    if (rejectHardlink && st.nlink > 1) {
      throw new AgentCutError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Refusing to clobber hardlinked file (nlink=${st.nlink}): ${absTarget}`,
        { hint: 'Remove the hardlinked file or write to a new filename.' },
      );
    }
  } catch (err) {
    if (err instanceof AgentCutError) throw err;
    if (err.code !== 'ENOENT') {
      throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Cannot access target path: ${err.message}`);
    }
  }

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Failed to create parent directory: ${err.message}`);
  }

  if (rootDir) {
    ensureContainedNonSymlink(absTarget, rootDir);
  }

  const tmpName = `.${path.basename(absTarget)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, tmpName);
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');

  try {
    const fd = fs.openSync(tmpPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, mode ?? 0o644);
    try {
      fs.writeFileSync(fd, buf);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (mode !== undefined) {
      fs.chmodSync(tmpPath, mode);
    }

    // Re-check target right before atomic rename
    try {
      const st2 = fs.lstatSync(absTarget);
      if (st2.isSymbolicLink()) {
        throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Refusing to overwrite symlink: ${absTarget}`);
      }
      if (rejectHardlink && st2.nlink > 1) {
        throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Refusing to clobber hardlinked file: ${absTarget}`);
      }
    } catch (err) {
      if (err instanceof AgentCutError) throw err;
    }

    fs.renameSync(tmpPath, absTarget);
    if (mode !== undefined) {
      fs.chmodSync(absTarget, mode);
    }
    return absTarget;
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {}
    if (err instanceof AgentCutError) throw err;
    throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Failed to write file "${absTarget}": ${err.message}`);
  }
}

export function safeWriteText(targetPath, text, opts = {}) {
  return atomicWriteFile(targetPath, Buffer.from(String(text), 'utf8'), opts);
}

export async function withSafeTempDir(prefix, fn) {
  const safePrefix = String(prefix || 'agentcut').replace(/[^A-Za-z0-9_-]/g, '-');
  const candidate = process.env.TMPDIR || os.tmpdir();
  let base = candidate;
  if (!candidate || FFMPEG_UNSAFE_DIR_RE.test(candidate) || !fs.existsSync(candidate)) {
    base = fs.existsSync('/tmp') ? '/tmp' : os.tmpdir();
  }
  const tmpDir = fs.mkdtempSync(path.join(base, `${safePrefix}-`));
  try {
    return await fn(tmpDir);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

export function redactUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return rawUrl;
  try {
    const u = new URL(rawUrl);
    const hasCreds = Boolean(u.username || u.password) || /^https?:\/\/[^/?#]*@/i.test(rawUrl);
    const authority = hasCreds ? `***@${u.host}` : u.host;

    let searchOut = '';
    if (u.search) {
      const rawQuery = u.search.slice(1);
      const parts = rawQuery.split('&').map((pair) => {
        if (!pair) return pair;
        const eq = pair.indexOf('=');
        const rawKey = eq === -1 ? pair : pair.slice(0, eq);
        let decodedKey = rawKey;
        try {
          decodedKey = decodeURIComponent(rawKey);
        } catch {}
        if (SENSITIVE_QUERY_KEY_RE.test(decodedKey)) {
          return eq === -1 ? `${rawKey}=REDACTED` : `${rawKey}=REDACTED`;
        }
        return pair;
      });
      searchOut = `?${parts.join('&')}`;
    }

    return `${u.protocol}//${authority}${u.pathname}${searchOut}${u.hash}`;
  } catch {
    // Fallback string redaction for malformed URL-like strings
    let out = rawUrl.replace(/^(https?:\/\/)([^/@\s]+)@/i, '$1***@');
    out = out.replace(/([?&])([^=&?#]*?(?:key|token|secret|auth|pass|sig|cred)[^=&?#]*)=([^&#]*)/gi, '$1$2=REDACTED');
    return out;
  }
}

// Matches HTTP(S) URLs case-insensitively with negative lookahead (?!https?://) so adjacent
// single-quoted URLs never merge while apostrophes inside URLs still get redacted.
const URL_IN_TEXT_RE = /https?:\/\/(?:(?!https?:\/\/)(?!'(?:\s|$|[.,;:\])}]|'?https?:\/\/))(?!,(?:'?https?:\/\/|\s|$))[^\s"<>`])+/gi;

export function redactText(text) {
  if (typeof text !== 'string' || !text) return text;
  return text.replace(URL_IN_TEXT_RE, (match) => {
    // Preserve unbalanced trailing sentence punctuation outside URL
    let urlPart = match;
    let suffix = '';
    while (urlPart.length > 0) {
      const last = urlPart[urlPart.length - 1];
      if (last === '.' || last === ',' || last === ';' || last === '!' || last === ':') {
        suffix = last + suffix;
        urlPart = urlPart.slice(0, -1);
      } else if (last === ')' && countChar(urlPart, ')') > countChar(urlPart, '(')) {
        suffix = last + suffix;
        urlPart = urlPart.slice(0, -1);
      } else if (last === ']' && countChar(urlPart, ']') > countChar(urlPart, '[')) {
        suffix = last + suffix;
        urlPart = urlPart.slice(0, -1);
      } else if (last === '}' && countChar(urlPart, '}') > countChar(urlPart, '{')) {
        suffix = last + suffix;
        urlPart = urlPart.slice(0, -1);
      } else {
        break;
      }
    }
    return redactUrl(urlPart) + suffix;
  });
}

function countChar(str, ch) {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === ch) n++;
  }
  return n;
}

export function validateSshHost(host) {
  if (typeof host !== 'string' || !host.trim()) {
    throw new AgentCutError(ERROR_CODES.NETWORK_OR_REMOTE, 'SSH host is required', {
      exitCode: 1,
      hint: 'Pass a valid SSH host alias or user@hostname.',
    });
  }
  if (host.startsWith('-') || !SSH_HOST_RE.test(host) || host.length > 253) {
    throw new AgentCutError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `Unsafe or invalid SSH host: "${host}"`,
      {
        exitCode: 1,
        hint: 'Host must match ^[A-Za-z0-9][A-Za-z0-9._@-]*$ without leading dashes or whitespace.',
      },
    );
  }
  return host;
}

export function validateRemotePath(raw, label = 'remote path', requireLeaf = false) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Invalid ${label}: must be a non-empty path`);
  }
  if (raw.startsWith('-') || !REMOTE_PATH_RE.test(raw)) {
    throw new AgentCutError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Unsafe ${label}: "${raw}"`,
      { hint: 'Remote paths must match ^[A-Za-z0-9._/][A-Za-z0-9._/-]*$ without leading dashes or shell characters.' },
    );
  }
  const parts = raw.split('/');
  if (parts.includes('..') || raw.includes('..')) {
    throw new AgentCutError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Parent traversal ("..") forbidden in ${label}: "${raw}"`,
    );
  }
  if (requireLeaf) {
    const trimmed = raw.replace(/\/+$/, '');
    const leaf = trimmed.split('/').pop();
    if (!leaf || leaf === '.' || leaf === '..' || raw.endsWith('/')) {
      throw new AgentCutError(
        ERROR_CODES.PATH_FORBIDDEN,
        `${label} must reference a concrete file leaf: "${raw}"`,
      );
    }
  }
  return raw;
}

export function shellQuotePosix(token) {
  return `'${String(token).replace(/'/g, `'\\''`)}'`;
}

export function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
