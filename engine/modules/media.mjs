// Reels Studio v2.0 — Media Module: fetch, inspect, broll, redact

import fs from 'node:fs';
import path from 'node:path';
import { getKey } from '../core/config.mjs';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import {
  atomicWriteFile,
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  publishTransaction,
  redactText,
  redactUrl,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';

const HTTP_URL_RE = /^https?:\/\//i;
const REGION_RE = /^\d+,\d+,\d+,\d+$/;
// Narrow strictly to unambiguous local filesystem errors so remote HTTP 403 / server permission errors stay E-reels-studio-006
const YTDLP_DISK_ERR_RE = /(errno 13|errno 28|errno 30|no space left on device|read-only file system|unable to open for writing|disk quota exceeded)/i;

export async function fetchJson(url, opts = {}) {
  const { timeoutMs = 20_000, headers = {}, fetchImpl = fetch, label = 'remote service' } = opts;
  const safeUrl = redactUrl(url);

  let resp;
  try {
    resp = await fetchImpl(url, {
      headers: { 'User-Agent': 'ReelsStudio/2.0 (MIT; open-source)', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `${label} request failed for ${safeUrl}: ${redactText(err?.message || String(err))}`,
      { exitCode: 1 },
    );
  }

  if (!resp || !resp.ok) {
    const status = resp ? `${resp.status} ${resp.statusText || ''}`.trim() : 'no response';
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `${label} returned HTTP ${status} for ${safeUrl}`,
      { exitCode: 1 },
    );
  }

  let bodyText;
  try {
    bodyText = await resp.text();
  } catch (err) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `${label} response read failed for ${safeUrl}: ${redactText(err?.message || String(err))}`,
      { exitCode: 1 },
    );
  }

  try {
    return JSON.parse(bodyText);
  } catch (err) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `${label} returned invalid JSON for ${safeUrl}: ${redactText(err?.message || String(err))}`,
      { exitCode: 1 },
    );
  }
}

export async function downloadToFile(url, destPath, opts = {}) {
  const { timeoutMs = 20_000, headers = {}, fetchImpl = fetch } = opts;
  const safeUrl = redactUrl(url);

  let resp;
  try {
    resp = await fetchImpl(url, {
      headers: { 'User-Agent': 'ReelsStudio/2.0 (MIT; open-source)', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `Network error fetching ${safeUrl}: ${redactText(err?.message || String(err))}`,
      { exitCode: 1 },
    );
  }

  if (!resp || !resp.ok) {
    const status = resp ? `${resp.status} ${resp.statusText || ''}`.trim() : 'no response';
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `HTTP error (${status}) fetching ${safeUrl}`,
      { exitCode: 1 },
    );
  }

  let dataBuf;
  try {
    const ab = await resp.arrayBuffer();
    dataBuf = Buffer.from(ab);
  } catch (err) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `Network stream read error for ${safeUrl}: ${redactText(err?.message || String(err))}`,
      { exitCode: 1 },
    );
  }

  try {
    atomicWriteFile(destPath, dataBuf, { rejectHardlink: true });
  } catch (err) {
    if (err instanceof ReelsStudioError && err.code === ERROR_CODES.PATH_FORBIDDEN) {
      throw err;
    }
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Disk write failed for "${destPath}": ${redactText(err?.message || String(err))}`,
      { exitCode: 2 },
    );
  }

  return { path: path.resolve(destPath), bytes: dataBuf.byteLength, url: safeUrl };
}

function parseFps(rateStr) {
  if (!rateStr || typeof rateStr !== 'string') return null;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Number((num / den).toFixed(3));
    }
  }
  const n = Number(rateStr);
  return Number.isFinite(n) ? n : null;
}

export function extractLoudnormJson(stderrText) {
  const matches = [...String(stderrText || '').matchAll(/\{[\s\S]*?"input_i"[\s\S]*?\}/g)];
  if (!matches.length) return null;
  try {
    const raw = JSON.parse(matches[matches.length - 1][0]);
    const inputI = Number.parseFloat(raw.input_i);
    const inputTp = Number.parseFloat(raw.input_tp);
    const inputLra = Number.parseFloat(raw.input_lra);
    return {
      integrated_lufs: Number.isFinite(inputI) ? inputI : null,
      true_peak_dbtp: Number.isFinite(inputTp) ? inputTp : null,
      lra: Number.isFinite(inputLra) ? inputLra : null,
      raw,
    };
  } catch {
    return null;
  }
}

export function parseSilences(stderrText) {
  const silences = [];
  let curStart = null;
  for (const line of String(stderrText || '').split(/\r?\n/)) {
    const mStart = line.match(/silence_start:\s*([0-9.+-]+)/);
    if (mStart) {
      curStart = Number.parseFloat(mStart[1]);
      continue;
    }
    const mEnd = line.match(/silence_end:\s*([0-9.+-]+)\s*\|\s*silence_duration:\s*([0-9.+-]+)/);
    if (mEnd) {
      const end = Number.parseFloat(mEnd[1]);
      const duration = Number.parseFloat(mEnd[2]);
      silences.push({
        start: Number((curStart ?? Math.max(0, end - duration)).toFixed(3)),
        end: Number(end.toFixed(3)),
        duration: Number(duration.toFixed(3)),
      });
      curStart = null;
    }
  }
  return silences;
}

export function parseScenes(stderrText) {
  const scenes = [];
  for (const line of String(stderrText || '').split(/\r?\n/)) {
    const m = line.match(/pts_time:([0-9.]+)/);
    if (m) {
      const t = Number.parseFloat(m[1]);
      if (Number.isFinite(t)) scenes.push(Number(t.toFixed(3)));
    }
  }
  return scenes;
}

function parseRegions(rawRegions) {
  if (typeof rawRegions !== 'string' || !rawRegions.trim()) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Missing --regions (expected x,y,w,h[;x,y,w,h])',
    );
  }
  const chunks = rawRegions.split(';').map((s) => s.trim()).filter(Boolean);
  if (!chunks.length) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'No valid redaction regions supplied');
  }
  return chunks.map((chunk) => {
    if (!REGION_RE.test(chunk)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid region format "${chunk}" (expected x,y,w,h integers)`);
    }
    const [x, y, w, h] = chunk.split(',').map((n) => Number.parseInt(n, 10));
    if (w <= 0 || h <= 0) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Region width/height must be positive: "${chunk}"`);
    }
    return { x, y, w, h };
  });
}

function loadRedactionRegistry(projectDir) {
  const absProj = path.resolve(projectDir);
  const regPath = ensureContainedNonSymlink(path.join('review', 'redaction.json'), absProj);
  try {
    const parsed = JSON.parse(fs.readFileSync(regPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.files && typeof parsed.files === 'object') {
      return { regPath, data: parsed };
    }
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
    if (err.code !== 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot read redaction registry: ${err.message}`);
    }
  }
  return { regPath, data: { version: '2.0.0', files: {} } };
}

function saveRedactionRegistry(projectDir, data) {
  const absProj = path.resolve(projectDir);
  const regPath = ensureContainedNonSymlink(path.join('review', 'redaction.json'), absProj);
  safeWriteText(regPath, `${JSON.stringify(data, null, 2)}\n`, { rootDir: absProj });
  return regPath;
}

async function searchWikimedia(query, limit, fetchImpl = fetch) {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${query} filetype:bitmap|video`,
    gsrlimit: String(Math.min(Math.max(limit, 1), 20)),
    prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata',
    format: 'json',
  });
  const url = `https://commons.wikimedia.org/w/api.php?${params.toString()}`;
  const payload = await fetchJson(url, { fetchImpl, label: 'Wikimedia' });
  const pages = Object.values(payload?.query?.pages || {});
  const items = [];
  for (const page of pages) {
    const info = page?.imageinfo?.[0];
    if (!info?.url) continue;
    const ext = info.extmetadata || {};
    items.push({
      source: 'wikimedia',
      title: page.title || 'Wikimedia asset',
      url: redactUrl(info.url),
      raw_url: info.url,
      mime: info.mime || 'application/octet-stream',
      width: info.width || null,
      height: info.height || null,
      author: String(ext.Artist?.value || 'Wikimedia Commons Contributor').replace(/<[^>]+>/g, '').trim(),
      license: String(ext.LicenseShortName?.value || 'CC / Public Domain').replace(/<[^>]+>/g, '').trim(),
    });
  }
  return items.slice(0, limit);
}

async function searchPexels(query, limit, orientation, apiKey, fetchImpl = fetch) {
  const params = new URLSearchParams({
    query,
    per_page: String(Math.min(Math.max(limit, 1), 20)),
  });
  if (orientation) params.set('orientation', orientation);
  const url = `https://api.pexels.com/videos/search?${params.toString()}`;
  const data = await fetchJson(url, { headers: { Authorization: apiKey }, fetchImpl, label: 'Pexels' });
  return (data.videos || []).slice(0, limit).map((v) => {
    const file = (v.video_files || []).sort((a, b) => (b.width || 0) - (a.width || 0))[0];
    return {
      source: 'pexels',
      title: `pexels-${v.id}`,
      url: redactUrl(file?.link || v.url || ''),
      raw_url: file?.link || '',
      mime: file?.file_type || 'video/mp4',
      width: file?.width || v.width || null,
      height: file?.height || v.height || null,
      author: v.user?.name || 'Pexels Creator',
      license: 'Pexels License',
    };
  }).filter((i) => i.raw_url);
}

async function searchPixabay(query, limit, apiKey, fetchImpl = fetch) {
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    per_page: String(Math.min(Math.max(limit, 3), 20)),
  });
  const url = `https://pixabay.com/api/videos/?${params.toString()}`;
  const data = await fetchJson(url, { fetchImpl, label: 'Pixabay' });
  return (data.hits || []).slice(0, limit).map((h) => {
    const file = h.videos?.medium || h.videos?.small || h.videos?.large;
    return {
      source: 'pixabay',
      title: `pixabay-${h.id}`,
      url: redactUrl(file?.url || ''),
      raw_url: file?.url || '',
      mime: 'video/mp4',
      width: file?.width || null,
      height: file?.height || null,
      author: h.user || 'Pixabay Creator',
      license: 'Pixabay License',
    };
  }).filter((i) => i.raw_url);
}

export default {
  name: 'media',
  version: '2.0.0',
  provides: ['media'],
  needs: ['env'],

  register(api) {
    api.registerService('media', { fetchJson, downloadToFile, extractLoudnormJson, parseSilences, parseScenes });

    api.registerCommand({
      name: 'fetch',
      summary: 'Ingest local file, local folder, or HTTP(S) URL into a normalized workspace',
      usage: 'reels-studio fetch <source> --out <dir> [--frames 3]',
      async run({ args, flags }) {
        const source = args[0];
        if (!source) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Source path or URL is required');
        }
        const outDir = flags.out ? path.resolve(String(flags.out)) : null;
        if (!outDir) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <dir> is required');
        }
        const framesCount = Number.parseInt(String(flags.frames ?? '3'), 10);
        if (!Number.isFinite(framesCount) || framesCount < 0 || framesCount > 30) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--frames must be an integer between 0 and 30');
        }

        ensureDirSafe(outDir);

        if (HTTP_URL_RE.test(source)) {
          let parsedUrl;
          try {
            parsedUrl = new URL(source);
          } catch {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Malformed URL: ${redactText(source)}`);
          }
          const safeUrl = redactUrl(parsedUrl.toString());
          const metaDest = guardNotOverwriteSource(path.join(outDir, 'meta.json'), []);

          if (framesCount > 0) {
            for (let i = 1; i <= framesCount; i++) {
              const plannedFrame = ensureContainedNonSymlink(
                path.join('frames', `frame-${String(i).padStart(2, '0')}.jpg`),
                outDir,
              );
              guardNotOverwriteSource(plannedFrame, [metaDest]);
            }
          }

          let downloadedDest = null;
          const frames = [];

          await withSafeTempDir('reels-studio-url-fetch', async (tmpDir) => {
            const ytdlp = whichBin(['yt-dlp']);
            let stagedMediaPath = null;
            let finalLeaf = null;

            if (ytdlp && !/\.(mp4|mov|webm|mp3|wav|jpg|jpeg|png|txt|json|srt)(\?|$)/i.test(parsedUrl.pathname)) {
              const template = path.join(tmpDir, 'source.%(ext)s');
              const res = await runCmd(ytdlp, ['--no-playlist', '-o', template, source], {
                timeoutMs: 90_000,
                timeoutCode: ERROR_CODES.NETWORK_OR_REMOTE,
                errorCode: ERROR_CODES.NETWORK_OR_REMOTE,
                allowFail: true,
              });
              if (!res.ok) {
                const errText = redactText(`${res.stderr}\n${res.stdout}`);
                const code = YTDLP_DISK_ERR_RE.test(errText)
                  ? ERROR_CODES.PATH_FORBIDDEN
                  : ERROR_CODES.NETWORK_OR_REMOTE;
                throw new ReelsStudioError(code, `yt-dlp failed for ${safeUrl}: ${errText.slice(-500)}`);
              }
              const found = fs.readdirSync(tmpDir).filter((f) => f.startsWith('source.')).sort();
              if (found.length) {
                finalLeaf = found[0];
                stagedMediaPath = path.join(tmpDir, finalLeaf);
              }
            } else {
              const rawLeaf = path.basename(parsedUrl.pathname) || 'source.bin';
              finalLeaf = rawLeaf.replace(/[^A-Za-z0-9._-]/g, '_') || 'source.bin';
              stagedMediaPath = path.join(tmpDir, `staged_${finalLeaf}`);
              await downloadToFile(source, stagedMediaPath, { timeoutMs: 60_000 });
            }

            const txEntries = [];
            if (stagedMediaPath && finalLeaf) {
              downloadedDest = ensureContainedNonSymlink(path.join('media', finalLeaf), outDir);
              guardNotOverwriteSource(downloadedDest, [metaDest]);
              txEntries.push({
                stagedPath: stagedMediaPath,
                destPath: downloadedDest,
                rootDir: outDir,
                sources: [metaDest],
              });

              if (framesCount > 0 && /\.(mp4|mov|mkv|webm|avi)$/i.test(finalLeaf)) {
                const probe = await runCmd(
                  'ffprobe',
                  ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', stagedMediaPath],
                  { allowFail: true, timeoutMs: 15_000 },
                );
                const dur = Number.parseFloat(probe.stdout) || 3;
                const fpsRate = (framesCount / Math.max(dur, 0.5)).toFixed(4);
                const pattern = path.join(tmpDir, 'frame-%02d.jpg');
                const res = await runCmd(
                  'ffmpeg',
                  ['-y', '-hide_banner', '-loglevel', 'error', '-i', stagedMediaPath, '-vf', `fps=${fpsRate}`, '-vframes', String(framesCount), pattern],
                  { allowFail: true, timeoutMs: 30_000 },
                );
                if (!res.ok) {
                  throw new ReelsStudioError(
                    ERROR_CODES.RENDER_FAILED,
                    `Sample frame extraction failed: ${redactText(res.stderr).trim().slice(-400)}`,
                    { exitCode: 1 },
                  );
                }
                const extracted = fs.readdirSync(tmpDir).filter((f) => /^frame-\d+\.jpg$/.test(f)).sort();
                if (extracted.length === 0) {
                  throw new ReelsStudioError(
                    ERROR_CODES.RENDER_FAILED,
                    `Sample frame extraction produced 0 frames for "${finalLeaf}"`,
                    { exitCode: 1 },
                  );
                }
                for (const fname of extracted) {
                  const frameTarget = ensureContainedNonSymlink(path.join('frames', fname), outDir);
                  guardNotOverwriteSource(frameTarget, [downloadedDest, metaDest]);
                  frames.push(frameTarget);
                  txEntries.push({
                    stagedPath: path.join(tmpDir, fname),
                    destPath: frameTarget,
                    rootDir: outDir,
                    sources: [downloadedDest, metaDest],
                  });
                }
              }
            }

            const meta = {
              source_type: 'url',
              source_url: safeUrl,
              fetched_at: new Date().toISOString(),
              media: downloadedDest,
              frames,
            };
            const stagedMeta = path.join(tmpDir, 'staged_meta.json');
            fs.writeFileSync(stagedMeta, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
            txEntries.push({
              stagedPath: stagedMeta,
              destPath: metaDest,
              rootDir: outDir,
              sources: downloadedDest ? [downloadedDest] : [],
            });

            publishTransaction(txEntries);
          });

          return { out: outDir, meta: metaDest, media: downloadedDest, frames, source_url: safeUrl };
        }

        const absSrc = path.resolve(source);
        if (!fs.existsSync(absSrc)) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Source not found: ${source}`);
        }
        const st = fs.statSync(absSrc);

        if (st.isDirectory()) {
          const folderFiles = fs
            .readdirSync(absSrc, { withFileTypes: true })
            .filter((d) => d.isFile())
            .map((d) => {
              const p = path.join(absSrc, d.name);
              const fst = fs.statSync(p);
              return { name: d.name, path: p, size_bytes: fst.size };
            });
          const metaDest = guardNotOverwriteSource(
            path.join(outDir, 'meta.json'),
            [absSrc, ...folderFiles.map((f) => f.path)],
          );
          const meta = {
            source_type: 'folder',
            source_dir: absSrc,
            fetched_at: new Date().toISOString(),
            files: folderFiles,
          };
          const metaPath = safeWriteText(metaDest, `${JSON.stringify(meta, null, 2)}\n`, {
            rootDir: outDir,
            sources: folderFiles.map((f) => f.path),
          });
          return { out: outDir, meta: metaPath, files_count: folderFiles.length, files: folderFiles };
        }

        // Local single file: pre-validate ALL planned targets BEFORE staging or publishing any file
        const metaDest = guardNotOverwriteSource(path.join(outDir, 'meta.json'), [absSrc]);
        const destFile = ensureContainedNonSymlink(path.join('media', path.basename(absSrc)), outDir);
        guardNotOverwriteSource(destFile, [absSrc, metaDest]);

        const isVideoSrc = /\.(mp4|mov|mkv|webm|avi)$/i.test(absSrc);
        if (framesCount > 0 && isVideoSrc) {
          for (let i = 1; i <= framesCount; i++) {
            const plannedFrame = ensureContainedNonSymlink(
              path.join('frames', `frame-${String(i).padStart(2, '0')}.jpg`),
              outDir,
            );
            guardNotOverwriteSource(plannedFrame, [absSrc, destFile, metaDest]);
          }
        }

        const frames = [];
        let metaPath = null;
        const srcSha256 = sha256File(absSrc);

        await withSafeTempDir('reels-studio-fetch', async (tmpDir) => {
          // 1. Stage media copy inside tmpDir
          const stagedMedia = path.join(tmpDir, 'staged_media' + path.extname(absSrc));
          try {
            fs.copyFileSync(absSrc, stagedMedia, fs.constants.COPYFILE_EXCL);
          } catch (err) {
            throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot stage source file "${absSrc}": ${err.message}`);
          }

          // 2. Stage extracted frames inside tmpDir (non-silent: fail with E-reels-studio-004 if extraction fails or yields 0 frames)
          const stagedFrames = [];
          if (framesCount > 0 && isVideoSrc) {
            const probe = await runCmd(
              'ffprobe',
              ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', stagedMedia],
              { allowFail: true, timeoutMs: 15_000 },
            );
            const dur = Number.parseFloat(probe.stdout) || 3;
            const fpsRate = (framesCount / Math.max(dur, 0.5)).toFixed(4);
            const pattern = path.join(tmpDir, 'frame-%02d.jpg');
            const res = await runCmd(
              'ffmpeg',
              ['-y', '-hide_banner', '-loglevel', 'error', '-i', stagedMedia, '-vf', `fps=${fpsRate}`, '-vframes', String(framesCount), pattern],
              { allowFail: true, timeoutMs: 30_000 },
            );
            if (!res.ok) {
              throw new ReelsStudioError(
                ERROR_CODES.RENDER_FAILED,
                `Sample frame extraction failed: ${redactText(res.stderr).trim().slice(-400)}`,
                { exitCode: 1 },
              );
            }
            const extracted = fs.readdirSync(tmpDir).filter((f) => /^frame-\d+\.jpg$/.test(f)).sort();
            if (extracted.length === 0) {
              throw new ReelsStudioError(
                ERROR_CODES.RENDER_FAILED,
                `Sample frame extraction produced 0 frames for "${path.basename(absSrc)}"`,
                { exitCode: 1 },
              );
            }
            for (const fname of extracted) {
              const frameTarget = ensureContainedNonSymlink(path.join('frames', fname), outDir);
              guardNotOverwriteSource(frameTarget, [absSrc, destFile, metaDest]);
              stagedFrames.push({ src: path.join(tmpDir, fname), dest: frameTarget });
            }
          }

          // 3. Stage meta.json in tmpDir and publish media + all frames + meta.json transactionally
          const plannedFramePaths = stagedFrames.map((sf) => sf.dest);
          const meta = {
            source_type: 'file',
            source_path: absSrc,
            source_sha256: srcSha256,
            fetched_at: new Date().toISOString(),
            media: destFile,
            frames: plannedFramePaths,
          };
          const stagedMeta = path.join(tmpDir, 'staged_meta.json');
          fs.writeFileSync(stagedMeta, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

          const txEntries = [
            { stagedPath: stagedMedia, destPath: destFile, rootDir: outDir, sources: [absSrc, metaDest] },
            ...stagedFrames.map((sf) => ({
              stagedPath: sf.src,
              destPath: sf.dest,
              rootDir: outDir,
              sources: [absSrc, destFile, metaDest],
            })),
            { stagedPath: stagedMeta, destPath: metaDest, rootDir: outDir, sources: [absSrc, destFile] },
          ];
          publishTransaction(txEntries);
          frames.push(...plannedFramePaths);
          metaPath = metaDest;
        });

        return { out: outDir, meta: metaPath, media: destFile, frames };
      },
    });

    api.registerCommand({
      name: 'inspect',
      summary: 'Probe streams, integrated LUFS, silences, scene cuts, and optional contact sheet',
      usage: 'reels-studio inspect <file> [--out-dir <dir>] [--no-sheet]',
      async run({ args, flags }) {
        const input = args[0];
        if (!input) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input media file is required');
        }
        const absIn = path.resolve(input);
        if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Media file not found: ${input}`);
        }

        const probeRes = await runCmd(
          'ffprobe',
          ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', absIn],
          { timeoutMs: 20_000, errorCode: ERROR_CODES.SOURCE_INVALID },
        );
        let parsed;
        try {
          parsed = JSON.parse(probeRes.stdout);
        } catch {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Unreadable media metadata for ${input}`);
        }

        const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
        const vStream = streams.find((s) => s.codec_type === 'video') || null;
        const aStream = streams.find((s) => s.codec_type === 'audio') || null;
        if (!vStream && !aStream) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `No valid audio or video streams in ${input}`);
        }

        const duration = Number.parseFloat(parsed.format?.duration || vStream?.duration || aStream?.duration || '0') || 0;

        let loudness = null;
        let silences = [];
        if (aStream) {
          const lnRes = await runCmd(
            'ffmpeg',
            ['-hide_banner', '-nostats', '-i', absIn, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'],
            { timeoutMs: 60_000, allowFail: true },
          );
          loudness = extractLoudnormJson(lnRes.stderr);

          const silRes = await runCmd(
            'ffmpeg',
            ['-hide_banner', '-nostats', '-i', absIn, '-af', 'silencedetect=noise=-35dB:d=0.6', '-f', 'null', '-'],
            { timeoutMs: 60_000, allowFail: true },
          );
          silences = parseSilences(silRes.stderr);
        }

        let scenes = [];
        let contactSheet = null;
        if (vStream) {
          const scRes = await runCmd(
            'ffmpeg',
            ['-hide_banner', '-nostats', '-i', absIn, '-vf', "select='gt(scene,0.35)',showinfo", '-f', 'null', '-'],
            { timeoutMs: 60_000, allowFail: true },
          );
          scenes = parseScenes(scRes.stderr);

          if (!flags['no-sheet'] && flags['out-dir']) {
            const outDir = ensureDirSafe(String(flags['out-dir']));
            const sheetPath = guardNotOverwriteSource(path.join(outDir, 'contact-sheet.jpg'), [absIn]);
            const fpsRate = (12 / Math.max(duration, 0.5)).toFixed(4);
            await withSafeTempDir('reels-studio-inspect-sheet', async (tmpDir) => {
              const tmpSheet = path.join(tmpDir, 'contact-sheet.jpg');
              const shRes = await runCmd(
                'ffmpeg',
                [
                  '-y', '-hide_banner', '-loglevel', 'error',
                  '-i', absIn,
                  '-vf', `fps=${fpsRate},scale=320:-1,tile=4x3`,
                  '-frames:v', '1',
                  tmpSheet,
                ],
                { timeoutMs: 45_000, allowFail: true },
              );
              if (shRes.ok && fs.existsSync(tmpSheet)) {
                contactSheet = publishStagedFile(tmpSheet, sheetPath, { rootDir: outDir, sources: [absIn] });
              }
            });
          }
        }

        return {
          file: absIn,
          duration: Number(duration.toFixed(3)),
          video: vStream
            ? {
                codec: vStream.codec_name,
                width: Number(vStream.width),
                height: Number(vStream.height),
                fps: parseFps(vStream.avg_frame_rate || vStream.r_frame_rate),
                duration: Number.parseFloat(vStream.duration || String(duration)) || duration,
              }
            : null,
          audio: aStream
            ? {
                codec: aStream.codec_name,
                sample_rate: Number(aStream.sample_rate) || null,
                channels: Number(aStream.channels) || null,
                duration: Number.parseFloat(aStream.duration || String(duration)) || duration,
              }
            : null,
          loudness,
          silences,
          scenes,
          contact_sheet: contactSheet,
        };
      },
    });

    api.registerCommand({
      name: 'broll',
      summary: 'Search and download free stock B-roll (Wikimedia 0-key, optional Pexels/Pixabay) with credits.json',
      usage: 'reels-studio broll <query> [--source all|wikimedia|pexels|pixabay] [--orientation portrait|landscape|square] [--limit 5] [--download <dir>]',
      async run({ args, flags }) {
        const query = args.join(' ').trim();
        if (!query) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Search query is required');
        }
        const source = String(flags.source || 'all');
        if (!['all', 'wikimedia', 'pexels', 'pixabay'].includes(source)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --source "${source}"`);
        }
        const limit = Number.parseInt(String(flags.limit ?? '5'), 10);
        if (!Number.isFinite(limit) || limit < 1 || limit > 25) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--limit must be between 1 and 25');
        }
        const orientation = flags.orientation ? String(flags.orientation) : undefined;

        const items = [];
        if (source === 'all' || source === 'wikimedia') {
          const wiki = await searchWikimedia(query, limit);
          items.push(...wiki);
        }
        if (source === 'all' || source === 'pexels') {
          const pexKey = getKey('PEXELS_API_KEY');
          if (pexKey) {
            items.push(...(await searchPexels(query, limit, orientation, pexKey)));
          } else if (source === 'pexels') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'PEXELS_API_KEY not configured', {
              hint: 'Set it via REELS_STUDIO_KEY_VALUE=... reels-studio keys set PEXELS_API_KEY, or use --source wikimedia (0 API key).',
            });
          }
        }
        if (source === 'all' || source === 'pixabay') {
          const pixKey = getKey('PIXABAY_API_KEY');
          if (pixKey) {
            items.push(...(await searchPixabay(query, limit, pixKey)));
          } else if (source === 'pixabay') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'PIXABAY_API_KEY not configured', {
              hint: 'Set it via REELS_STUDIO_KEY_VALUE=... reels-studio keys set PIXABAY_API_KEY, or use --source wikimedia (0 API key).',
            });
          }
        }

        const trimmed = items.slice(0, limit);
        const downloaded = [];
        let creditsPath = null;

        if (flags.download) {
          const dlDir = ensureDirSafe(String(flags.download));
          for (let i = 0; i < trimmed.length; i++) {
            const item = trimmed[i];
            const ext = item.mime.includes('mp4')
              ? '.mp4'
              : item.mime.includes('png')
                ? '.png'
                : item.mime.includes('webp')
                  ? '.webp'
                  : '.jpg';
            const fname = `broll-${String(i + 1).padStart(2, '0')}${ext}`;
            const dest = ensureContainedNonSymlink(fname, dlDir);
            guardNotOverwriteSource(dest, []);
            const res = await downloadToFile(item.raw_url, dest);
            downloaded.push({
              file: res.path,
              bytes: res.bytes,
              source: item.source,
              author: item.author,
              license: item.license,
              url: redactUrl(item.raw_url),
            });
          }
          creditsPath = safeWriteText(
            path.join(dlDir, 'credits.json'),
            `${JSON.stringify({ query, generated_at: new Date().toISOString(), items: downloaded }, null, 2)}\n`,
            { rootDir: dlDir },
          );
        }

        const safeItems = trimmed.map(({ raw_url, ...rest }) => ({
          ...rest,
          url: redactUrl(raw_url || rest.url),
        }));

        return {
          query,
          source,
          count: safeItems.length,
          items: safeItems,
          downloaded,
          credits: creditsPath,
        };
      },
    });

    api.registerCommand({
      name: 'redact',
      summary: 'Blur sensitive regions (apply) and enforce privacy gate (mark-clean | gate)',
      usage: 'reels-studio redact [apply --input <f> --regions x,y,w,h --out <f> | mark-clean --project <dir> --files f1,f2 | gate --project <dir> --files f1,f2]',
      async run({ args, flags }) {
        const action = args[0];
        if (action === 'apply') {
          const input = flags.input ? String(flags.input) : args[1];
          const out = flags.out ? String(flags.out) : '';
          if (!input) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--input <media> is required');
          if (!out) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file> is required');

          const absIn = path.resolve(input);
          if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input file not found: ${input}`);
          }
          const absOut = guardNotOverwriteSource(out, [absIn]);
          const regions = parseRegions(String(flags.regions || ''));

          const filterParts = [];
          let currentBase = '0:v';
          regions.forEach((r, idx) => {
            const blurTag = `blur${idx}`;
            const nextBase = idx === regions.length - 1 ? 'vout' : `base${idx}`;
            filterParts.push(`[${currentBase}]split=2[main${idx}][crop${idx}]`);
            filterParts.push(`[crop${idx}]crop=${r.w}:${r.h}:${r.x}:${r.y},boxblur=12:2[${blurTag}]`);
            filterParts.push(`[main${idx}][${blurTag}]overlay=${r.x}:${r.y}[${nextBase}]`);
            currentBase = nextBase;
          });

          const isImage = /\.(png|jpg|jpeg|webp|bmp)$/i.test(absOut);
          await withSafeTempDir('reels-studio-redact', async (tmpDir) => {
            const tmpOut = path.join(tmpDir, path.basename(absOut));
            const ffArgs = [
              '-y', '-hide_banner', '-loglevel', 'error',
              '-i', absIn,
              '-filter_complex', filterParts.join(';'),
              '-map', '[vout]',
            ];
            if (isImage) {
              ffArgs.push('-frames:v', '1', tmpOut);
            } else {
              ffArgs.push('-map', '0:a?', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', tmpOut);
            }

            await runCmd('ffmpeg', ffArgs, { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED });
            publishStagedFile(tmpOut, absOut, { sources: [absIn] });
          });

          const digest = sha256File(absOut);

          if (flags.project) {
            const { data } = loadRedactionRegistry(String(flags.project));
            data.files[absOut] = { status: 'redacted', sha256: digest, regions, updated_at: new Date().toISOString() };
            saveRedactionRegistry(String(flags.project), data);
          }

          return { action: 'apply', input: absIn, out: absOut, regions, sha256: digest };
        }

        if (action === 'mark-clean') {
          const project = flags.project ? String(flags.project) : '';
          const rawFiles = flags.files ? String(flags.files) : '';
          if (!project || !rawFiles) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--project <dir> and --files <f1,f2> are required');
          }
          const absProj = path.resolve(project);
          const { data } = loadRedactionRegistry(absProj);
          const recorded = [];
          for (const raw of rawFiles.split(',').map((s) => s.trim()).filter(Boolean)) {
            const absFile = path.isAbsolute(raw) ? raw : path.resolve(absProj, raw);
            if (!fs.existsSync(absFile)) {
              throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `File not found: ${raw}`);
            }
            const digest = sha256File(absFile);
            data.files[absFile] = { status: 'clean', sha256: digest, updated_at: new Date().toISOString() };
            recorded.push({ path: absFile, status: 'clean', sha256: digest });
          }
          const regPath = saveRedactionRegistry(absProj, data);
          return { action: 'mark-clean', registry: regPath, recorded };
        }

        if (action === 'gate') {
          const project = flags.project ? String(flags.project) : '';
          const rawFiles = flags.files ? String(flags.files) : '';
          if (!project || !rawFiles) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--project <dir> and --files <f1,f2> are required');
          }
          const absProj = path.resolve(project);
          const { data } = loadRedactionRegistry(absProj);
          const checked = [];
          const failed = [];
          for (const raw of rawFiles.split(',').map((s) => s.trim()).filter(Boolean)) {
            const absFile = path.isAbsolute(raw) ? raw : path.resolve(absProj, raw);
            if (!fs.existsSync(absFile)) {
              throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `File not found: ${raw}`);
            }
            const digest = sha256File(absFile);
            const entry = data.files[absFile];
            if (!entry || entry.sha256 !== digest) {
              failed.push({ path: absFile, reason: entry ? 'sha256_changed' : 'unreviewed' });
            } else {
              checked.push({ path: absFile, status: entry.status, sha256: digest });
            }
          }
          if (failed.length > 0) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Redaction gate failed for ${failed.length} file(s)`,
              {
                exitCode: 2,
                hint: 'Blur sensitive regions with `reels-studio redact apply --project <dir>` or confirm with `reels-studio redact mark-clean`.',
                detail: { failed },
              },
            );
          }
          return { action: 'gate', passed: true, checked };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown redact subcommand: "${action || ''}"`,
          { hint: 'Use one of: apply, mark-clean, gate.' },
        );
      },
    });
  },
};
