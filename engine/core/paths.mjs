// Reels Studio v2.0 — Path Guards, Atomic Writes, URL Redaction, Remote Validators

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from './errors.mjs';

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
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Output path is required');
  }
  const absOut = path.resolve(outPath);

  let outLstat = null;
  try {
    outLstat = fs.lstatSync(absOut);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect output path "${outPath}": ${err.message}`);
    }
  }

  for (const src of sources) {
    if (!src || typeof src !== 'string') continue;
    if (sameFileIdentity(absOut, src)) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Refusing to overwrite source file: ${outPath}`,
        { hint: 'Choose a distinct output path that does not point to or hardlink any source file.' },
      );
    }
  }

  // Always refuse linked destinations (symlinks or nlink > 1 hardlinks) or directories
  if (outLstat) {
    if (outLstat.isSymbolicLink()) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Refusing to write through symlink destination: ${outPath}`,
        { hint: 'Remove the symlink or choose a fresh output path.' },
      );
    }
    if (outLstat.isDirectory()) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Output path is an existing directory: ${outPath}`,
      );
    }
    if (outLstat.nlink > 1) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Refusing to clobber hardlinked destination (nlink=${outLstat.nlink}): ${outPath}`,
        { hint: 'Remove the hardlinked file or write to a new filename.' },
      );
    }
  }

  return absOut;
}

export function ensureContainedNonSymlink(targetPath, rootDir) {
  if (!targetPath || !rootDir) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, 'Target path and root directory are required');
  }
  const absRoot = path.resolve(rootDir);
  let realRoot = absRoot;
  try {
    const rootLst = fs.lstatSync(absRoot);
    if (rootLst.isSymbolicLink()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Root directory must not be a symlink: ${rootDir}`);
    }
    realRoot = fs.realpathSync(absRoot);
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
    realRoot = resolveWithExistingParent(absRoot);
  }

  const absTarget = path.resolve(absRoot, targetPath);
  const rel = path.relative(absRoot, absTarget);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Path escapes target root directory: ${targetPath}`,
      { hint: 'Keep target paths strictly within the allowed root directory.' },
    );
  }

  const segments = rel ? rel.split(path.sep).filter(Boolean) : [];
  let cur = realRoot;
  for (const seg of segments) {
    if (seg === '..') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Parent traversal forbidden: ${targetPath}`);
    }
    cur = path.join(cur, seg);
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        throw new ReelsStudioError(
          ERROR_CODES.PATH_FORBIDDEN,
          `Refusing to traverse or write through symlink: ${cur}`,
          { hint: 'Remove the symlink before accessing.' },
        );
      }
    } catch (err) {
      if (err instanceof ReelsStudioError) throw err;
      // Non-existent suffix segment is fine
    }
  }

  const finalReal = resolveWithExistingParent(absTarget);
  const finalRel = path.relative(realRoot, finalReal);
  if (finalRel === '..' || finalRel.startsWith(`..${path.sep}`) || path.isAbsolute(finalRel)) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Resolved path escapes root directory: ${targetPath}`);
  }

  return absTarget;
}

export function ensureDirSafe(dirPath, rootDir = null) {
  const absDir = rootDir ? ensureContainedNonSymlink(dirPath, rootDir) : path.resolve(dirPath);
  try {
    fs.mkdirSync(absDir, { recursive: true });
  } catch (err) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Failed to create directory "${absDir}": ${err.message}`);
  }
  if (rootDir) {
    ensureContainedNonSymlink(absDir, rootDir);
  }
  return absDir;
}

export function atomicWriteFile(targetPath, data, opts = {}) {
  const { mode, rejectHardlink = true, rootDir, sources = [] } = opts;
  const absTarget = rootDir
    ? ensureContainedNonSymlink(targetPath, rootDir)
    : path.resolve(targetPath);

  if (sources.length > 0) {
    guardNotOverwriteSource(absTarget, sources);
  }

  const dir = path.dirname(absTarget);

  try {
    const st = fs.lstatSync(absTarget);
    if (st.isSymbolicLink()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing to overwrite symlink: ${absTarget}`);
    }
    if (st.isDirectory()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Target path is a directory: ${absTarget}`);
    }
    if (rejectHardlink && st.nlink > 1) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Refusing to clobber hardlinked file (nlink=${st.nlink}): ${absTarget}`,
        { hint: 'Remove the hardlinked file or write to a new filename.' },
      );
    }
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
    if (err.code !== 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot access target path: ${err.message}`);
    }
  }

  ensureDirSafe(dir, rootDir || null);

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
        throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing to overwrite symlink: ${absTarget}`);
      }
      if (rejectHardlink && st2.nlink > 1) {
        throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing to clobber hardlinked file: ${absTarget}`);
      }
    } catch (err) {
      if (err instanceof ReelsStudioError) throw err;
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
    if (err instanceof ReelsStudioError) throw err;
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Failed to write file "${absTarget}": ${err.message}`);
  }
}

function normalizeMacOsSystemPrefix(absPath) {
  if (process.platform === 'darwin') {
    for (const prefix of ['/var', '/tmp', '/etc']) {
      if (absPath === prefix || absPath.startsWith(`${prefix}/`)) {
        return `/private${absPath}`;
      }
    }
  }
  return absPath;
}

export function assertNoSymlinkAncestors(targetPath) {
  const abs = path.resolve(String(targetPath));
  try {
    const leafSt = fs.lstatSync(abs);
    if (leafSt.isSymbolicLink()) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Refusing to access or write through symlink: ${abs}`,
        { hint: 'Use a real local path without symlinks.' },
      );
    }
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
  }

  let anc = path.dirname(abs);
  while (true) {
    try {
      const st = fs.lstatSync(anc);
      if (st.isSymbolicLink()) {
        throw new ReelsStudioError(
          ERROR_CODES.PATH_FORBIDDEN,
          `Refusing to traverse symlinked directory: ${anc}`,
          { hint: 'Use a real directory path without symlinks.' },
        );
      }
      const realAnc = fs.realpathSync(anc);
      const expected = normalizeMacOsSystemPrefix(anc);
      if (realAnc !== expected && realAnc !== anc) {
        throw new ReelsStudioError(
          ERROR_CODES.PATH_FORBIDDEN,
          `Refusing to traverse symlinked ancestor directory: ${anc}`,
          { hint: 'Use a real directory path without symlinks.' },
        );
      }
      break;
    } catch (err) {
      if (err instanceof ReelsStudioError) throw err;
      const parent = path.dirname(anc);
      if (parent === anc) break;
      anc = parent;
    }
  }
  return abs;
}

export function assertSafeLocalFile(filePath, label = 'Input file') {
  if (!filePath || typeof filePath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} path is required`);
  }
  const abs = assertNoSymlinkAncestors(filePath);
  let st;
  try {
    st = fs.lstatSync(abs);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} not found: ${filePath}`);
  }
  if (st.isSymbolicLink()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `${label} must not be a symlink: ${filePath}`);
  }
  if (!st.isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} must be a regular file: ${filePath}`);
  }
  return abs;
}

export function publishStagedFile(srcTmpFile, destPath, opts = {}) {
  const { rootDir = null, sources = [], mode } = opts;
  const absDest = rootDir
    ? ensureContainedNonSymlink(destPath, rootDir)
    : assertNoSymlinkAncestors(destPath);

  guardNotOverwriteSource(absDest, sources);

  const dir = path.dirname(absDest);
  ensureDirSafe(dir, rootDir);

  const stagePath = path.join(
    dir,
    `.${path.basename(absDest)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`,
  );
  try {
    fs.copyFileSync(srcTmpFile, stagePath, fs.constants.COPYFILE_EXCL);
    if (mode !== undefined) {
      fs.chmodSync(stagePath, mode);
    }
    // Re-check destination immediately before atomic rename
    guardNotOverwriteSource(absDest, sources);
    fs.renameSync(stagePath, absDest);
    return absDest;
  } catch (err) {
    try {
      fs.rmSync(stagePath, { force: true });
    } catch {}
    if (err instanceof ReelsStudioError) throw err;
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Failed to finalize output "${absDest}": ${err.message}`);
  }
}

export function publishTransaction(entries = [], opts = {}) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  // 1. Resolve destinations & reject duplicate/colliding targets in the batch up front
  const prepared = [];
  for (const entry of entries) {
    if (!entry || typeof entry.stagedPath !== 'string' || typeof entry.destPath !== 'string') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, 'Invalid publishTransaction entry');
    }
    const absStaged = path.resolve(entry.stagedPath);
    let stagedSt;
    try {
      stagedSt = fs.lstatSync(absStaged);
    } catch (err) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Staged file missing "${absStaged}": ${err.message}`);
    }
    if (!stagedSt.isFile() || stagedSt.isSymbolicLink()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Staged path must be a regular file: ${absStaged}`);
    }

    const rootDir = entry.rootDir || null;
    const absDest = rootDir
      ? ensureContainedNonSymlink(entry.destPath, rootDir)
      : assertNoSymlinkAncestors(entry.destPath);

    for (const prev of prepared) {
      if (prev.absDest === absDest || sameFileIdentity(prev.absDest, absDest)) {
        throw new ReelsStudioError(
          ERROR_CODES.PATH_FORBIDDEN,
          `Duplicate destination path in publish transaction: ${absDest}`,
        );
      }
    }

    const hasExplicitSources = Array.isArray(entry.sources);
    prepared.push({
      stagedPath: absStaged,
      absDest,
      sources: hasExplicitSources ? entry.sources : [],
      hasExplicitSources,
      rootDir,
      mode: entry.mode,
    });
  }

  // Propagate batch-wide protected sources without causing sibling-destination guards
  // (e.g. legacy callers listing sibling destPaths in entry.sources) to self-collide:
  // - opts.sources are unconditional batch-wide sources enforced on every destination.
  // - External sources (paths distinct from all batch destinations) propagate to every destination.
  // - Entries that omitted sources (or passed []) inherit all sources declared across the batch.
  const explicitBatchSources = opts && Array.isArray(opts.sources)
    ? opts.sources.filter(Boolean).map((s) => path.resolve(String(s)))
    : [];
  const allEntrySources = Array.from(
    new Set(prepared.flatMap((p) => p.sources).filter(Boolean).map((s) => path.resolve(String(s)))),
  );
  const externalEntrySources = allEntrySources.filter(
    (absS) => !prepared.some((d) => d.absDest === absS || sameFileIdentity(d.absDest, absS)),
  );
  for (const item of prepared) {
    const inherited = (!item.hasExplicitSources || item.sources.length === 0)
      ? allEntrySources
      : externalEntrySources;
    if (inherited.length > 0 || explicitBatchSources.length > 0) {
      item.sources = Array.from(new Set([...item.sources, ...inherited, ...explicitBatchSources]));
    }
  }

  // 2. Validate EVERY destination up front (source protection, symlink/hardlink rejection, safe parent dirs)
  for (const item of prepared) {
    guardNotOverwriteSource(item.absDest, item.sources);
    ensureDirSafe(path.dirname(item.absDest), item.rootDir);
  }

  // 3. Publish with per-file rollback backups; on ANY failure roll back all prior entries in reverse order
  const committed = [];
  try {
    for (const item of prepared) {
      let backupPath = null;
      let existed = false;
      try {
        const st = fs.lstatSync(item.absDest);
        if (st.isSymbolicLink() || st.isDirectory() || st.nlink > 1) {
          throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing linked/directory destination: ${item.absDest}`);
        }
        existed = true;
      } catch (err) {
        if (err instanceof ReelsStudioError) throw err;
        if (err.code !== 'ENOENT') {
          throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect destination "${item.absDest}": ${err.message}`);
        }
      }

      if (existed) {
        backupPath = path.join(
          path.dirname(item.absDest),
          `.${path.basename(item.absDest)}.bak-${process.pid}-${crypto.randomBytes(6).toString('hex')}`,
        );
        try {
          fs.copyFileSync(item.absDest, backupPath, fs.constants.COPYFILE_EXCL);
        } catch (err) {
          throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Failed to snapshot rollback backup for "${item.absDest}": ${err.message}`);
        }
      }

      try {
        publishStagedFile(item.stagedPath, item.absDest, {
          rootDir: item.rootDir,
          sources: item.sources,
          mode: item.mode,
        });
      } catch (err) {
        if (backupPath) {
          try {
            fs.rmSync(backupPath, { force: true });
          } catch {}
        }
        throw err;
      }

      committed.push({ absDest: item.absDest, backupPath, existed });
    }
  } catch (err) {
    // Roll back ALL previously committed entries in reverse order; never silently discard rollback errors
    const rollbackErrors = [];
    for (let i = committed.length - 1; i >= 0; i--) {
      const rec = committed[i];
      try {
        if (rec.existed && rec.backupPath && fs.existsSync(rec.backupPath)) {
          fs.renameSync(rec.backupPath, rec.absDest);
        } else {
          fs.rmSync(rec.absDest, { force: true });
          if (rec.backupPath) fs.rmSync(rec.backupPath, { force: true });
        }
      } catch (rbErr) {
        rollbackErrors.push({
          path: rec.absDest,
          error: rbErr instanceof Error ? rbErr.message : String(rbErr),
        });
      }
    }

    const baseMsg = err instanceof Error ? err.message : String(err);
    const rbSuffix = rollbackErrors.length > 0 ? ` (${rollbackErrors.length} rollback error(s))` : '';
    const existingDetail = err instanceof ReelsStudioError && err.detail && typeof err.detail === 'object' ? err.detail : {};
    const detail = rollbackErrors.length > 0 ? { ...existingDetail, rollback_errors: rollbackErrors } : (err instanceof ReelsStudioError ? err.detail : undefined);

    if (err instanceof ReelsStudioError) {
      throw new ReelsStudioError(err.code, `${baseMsg}${rbSuffix}`, {
        exitCode: err.exitCode,
        hint: err.hint,
        detail,
      });
    }
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Publish transaction failed and rolled back: ${baseMsg}${rbSuffix}`, {
      detail,
    });
  }

  // 4. Clean up rollback backups on full transaction success
  for (const rec of committed) {
    if (rec.backupPath) {
      try {
        fs.rmSync(rec.backupPath, { force: true });
      } catch {}
    }
  }

  return committed.map((c) => c.absDest);
}

export function safeWriteText(targetPath, text, opts = {}) {
  return atomicWriteFile(targetPath, Buffer.from(String(text), 'utf8'), opts);
}

export async function withSafeTempDir(prefix, fn) {
  const safePrefix = String(prefix || 'reels-studio').replace(/[^A-Za-z0-9_-]/g, '-');
  const candidate = process.env.TMPDIR || os.tmpdir();
  let base = candidate;
  if (!candidate || FFMPEG_UNSAFE_DIR_RE.test(candidate) || !fs.existsSync(candidate)) {
    base = fs.existsSync('/tmp') ? '/tmp' : os.tmpdir();
  }
  let tmpDir;
  try {
    tmpDir = fs.mkdtempSync(path.join(base, `${safePrefix}-`));
  } catch (err) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Failed to create temporary workspace: ${err.message}`);
  }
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
          return `${rawKey}=REDACTED`;
        }
        return pair;
      });
      searchOut = `?${parts.join('&')}`;
    }

    // Strip URL fragment (#...) to prevent leaking tokens such as #access_token=...
    return `${u.protocol}//${authority}${u.pathname}${searchOut}`;
  } catch {
    let out = rawUrl.replace(/#.*$/, '');
    out = out.replace(/^(https?:\/\/)([^/@\s]+)@/i, '$1***@');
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

export function redactDeep(value, seen = new WeakSet()) {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => redactDeep(item, seen));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    const safeKey = redactText(String(k));
    out[safeKey] = redactDeep(v, seen);
  }
  return out;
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
    throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, 'SSH host is required', {
      exitCode: 1,
      hint: 'Pass a valid SSH host alias or user@hostname.',
    });
  }
  if (host.startsWith('-') || !SSH_HOST_RE.test(host) || host.length > 253) {
    throw new ReelsStudioError(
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
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Invalid ${label}: must be a non-empty path`);
  }
  if (raw.startsWith('-') || !REMOTE_PATH_RE.test(raw)) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Unsafe ${label}: "${raw}"`,
      { hint: 'Remote paths must match ^[A-Za-z0-9._/][A-Za-z0-9._/-]*$ without leading dashes or shell characters.' },
    );
  }
  const parts = raw.split('/');
  if (parts.includes('..') || raw.includes('..')) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Parent traversal ("..") forbidden in ${label}: "${raw}"`,
    );
  }
  if (requireLeaf) {
    const trimmed = raw.replace(/\/+$/, '');
    const leaf = trimmed.split('/').pop();
    if (!leaf || leaf === '.' || leaf === '..' || raw.endsWith('/')) {
      throw new ReelsStudioError(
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
  try {
    const buf = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(buf).digest('hex');
  } catch (err) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot read file for SHA-256 "${filePath}": ${err.message}`);
  }
}

export function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
