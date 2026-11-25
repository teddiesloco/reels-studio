// Reels Studio v2.0 — Safe Subprocess Execution (shell: false ONLY)

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from './errors.mjs';
import { redactText } from './paths.mjs';

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_BYTES = 16 * 1024 * 1024;

export function whichBin(candidates, extraPaths = []) {
  const names = Array.isArray(candidates) ? candidates : [candidates];
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);

  for (const candidate of names) {
    if (!candidate || typeof candidate !== 'string') continue;
    if (path.isAbsolute(candidate)) {
      if (isExecutable(candidate)) return candidate;
      continue;
    }
    for (const dir of pathDirs) {
      const full = path.join(dir, candidate);
      if (isExecutable(full)) return full;
    }
  }

  for (const abs of extraPaths) {
    if (abs && isExecutable(abs)) return abs;
  }
  return null;
}

function isExecutable(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function trimStderr(text, maxChars = 1200) {
  const s = redactText(String(text || '')).trim();
  if (s.length <= maxChars) return s;
  return `...${s.slice(-maxChars)}`;
}

export function runCmd(bin, args = [], opts = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    timeoutCode = ERROR_CODES.RENDER_FAILED,
    errorCode = ERROR_CODES.RENDER_FAILED,
    cwd,
    env,
    input,
    allowFail = false,
    missingHint = `Ensure "${bin}" is installed and available on PATH.`,
    maxOutputBytes = DEFAULT_MAX_BYTES,
  } = opts;

  if (typeof bin !== 'string' || !bin.trim()) {
    return Promise.reject(new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Executable name is required'));
  }
  if (!Array.isArray(args)) {
    return Promise.reject(new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Command arguments must be an array'));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args.map(String), {
      shell: false,
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const outChunks = [];
    const errChunks = [];
    let outLen = 0;
    let errLen = 0;
    let settled = false;
    let timedOut = false;
    let killTimer = null;

    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          try {
            child.kill('SIGTERM');
          } catch {}
          killTimer = setTimeout(() => {
            try {
              child.kill('SIGKILL');
            } catch {}
          }, 2000);
          killTimer.unref?.();
        }, timeoutMs)
      : null;
    timer?.unref?.();

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
    };

    child.stdout.on('data', (chunk) => {
      if (outLen < maxOutputBytes) {
        outChunks.push(chunk);
        outLen += chunk.length;
      }
    });

    child.stderr.on('data', (chunk) => {
      if (errLen < maxOutputBytes) {
        errChunks.push(chunk);
        errLen += chunk.length;
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      const safeErr = redactText(err.message);
      if (err.code === 'ENOENT') {
        if (allowFail) {
          resolve({ ok: false, code: -1, enoent: true, stdout: '', stderr: safeErr });
          return;
        }
        reject(new ReelsStudioError(ERROR_CODES.TOOL_MISSING, `Required tool not found: ${bin}`, {
          exitCode: 2,
          hint: missingHint,
        }));
        return;
      }
      if (allowFail) {
        resolve({ ok: false, code: -1, stdout: '', stderr: safeErr });
        return;
      }
      reject(new ReelsStudioError(errorCode, `Failed to start "${bin}": ${safeErr}`));
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      cleanup();
      const stdout = Buffer.concat(outChunks).toString('utf8');
      const stderr = Buffer.concat(errChunks).toString('utf8');

      if (timedOut) {
        reject(new ReelsStudioError(timeoutCode, `Command timed out after ${timeoutMs}ms: ${bin}`, {
          detail: {
            bin,
            timeout_ms: timeoutMs,
            stdout: trimStderr(stdout, 600),
            stderr: trimStderr(stderr, 1200),
          },
        }));
        return;
      }

      if (code === 0) {
        resolve({ ok: true, code: 0, signal: null, stdout, stderr });
        return;
      }

      if (allowFail) {
        resolve({ ok: false, code: code ?? 1, signal: signal || null, stdout, stderr });
        return;
      }

      const safeStderrShort = trimStderr(stderr, 500);
      const safeStdoutShort = trimStderr(stdout, 300);
      reject(new ReelsStudioError(
        errorCode,
        `Command "${bin}" exited with code ${code ?? signal}: ${safeStderrShort || safeStdoutShort || 'no error output'}`,
        {
          detail: {
            bin,
            exit_code: code,
            signal,
            stdout: trimStderr(stdout, 600),
            stderr: trimStderr(stderr, 1200),
          },
        },
      ));
    });

    if (input !== undefined && input !== null) {
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}
