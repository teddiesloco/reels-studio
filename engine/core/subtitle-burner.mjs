// Reels Studio v3.0 — Universal Subtitle & Hook Burner (libass primary + zero-dep RGBA PNG ffconcat fallback)

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

let cachedHasAss = null;
let cachedRsvgBin = undefined;

export function detectRsvgBin() {
  if (String(process.env.REELS_STUDIO_SUB_MODE || '').toLowerCase().trim() === 'bitmap') {
    return null;
  }
  if (cachedRsvgBin !== undefined) return cachedRsvgBin;
  for (const cand of ['rsvg-convert', '/opt/homebrew/bin/rsvg-convert', '/usr/local/bin/rsvg-convert', '/usr/bin/rsvg-convert']) {
    try {
      execFileSync(cand, ['--version'], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 2500 });
      cachedRsvgBin = cand;
      return cachedRsvgBin;
    } catch {}
  }
  cachedRsvgBin = null;
  return null;
}

export function hasAssFilter({ forceRefresh = false } = {}) {
  const override = String(process.env.REELS_STUDIO_SUB_MODE || '').toLowerCase().trim();
  if (override === 'png' || override === 'fallback') return false;
  if (override === 'ass' || override === 'libass') return true;
  if (!forceRefresh && cachedHasAss !== null) return cachedHasAss;
  try {
    const out = execFileSync('ffmpeg', ['-hide_banner', '-filters'], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    cachedHasAss = /^\s*[T.S.C.]+\s+ass\s+/m.test(out);
  } catch {
    cachedHasAss = false;
  }
  return cachedHasAss;
}

// Compact 5x7 pixel bitmap font for zero-dep PNG overlay rendering (ASCII + folded Vietnamese fallback)
const FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '01010', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '00100', '00100'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '?': ['01110', '10001', '00010', '00100', '00100', '00000', '00100'],
  '%': ['11001', '11010', '00100', '00100', '01011', '10011', '00000'],
  '/': ['00001', '00010', '00100', '00100', '01000', '10000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function encodeRgbaPng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter None
    rgba.copy(raw, rowOff + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 1 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function parseAssTimestamp(raw) {
  const m = String(raw || '').trim().match(/^(\d+):(\d{2}):(\d{2})\.(\d{1,3})$/);
  if (!m) return 0;
  const frac = m[4].length === 2 ? Number(m[4]) / 100 : Number(m[4]) / (10 ** m[4].length);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
}

export function parseAssDialogues(assText) {
  const textStr = String(assText || '');
  const styleAlign = new Map();
  for (const line of textStr.split(/\r?\n/)) {
    if (!line.startsWith('Style:')) continue;
    const cols = line.slice('Style:'.length).split(',').map((s) => s.trim());
    if (cols.length >= 19) {
      styleAlign.set(cols[0], Number.parseInt(cols[18], 10) || 2);
    }
  }
  const items = [];
  for (const line of textStr.split(/\r?\n/)) {
    if (!line.startsWith('Dialogue:')) continue;
    const body = line.slice('Dialogue:'.length).trim();
    const parts = [];
    let startIdx = 0;
    for (let k = 0; k < 9; k++) {
      const comma = body.indexOf(',', startIdx);
      if (comma === -1) break;
      parts.push(body.slice(startIdx, comma).trim());
      startIdx = comma + 1;
    }
    if (parts.length < 9) continue;
    const rawText = body.slice(startIdx);
    const anMatch = rawText.match(/\\an([1-9])/);
    const cleanText = rawText
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\N/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanText) continue;
    const start = parseAssTimestamp(parts[1]);
    const end = parseAssTimestamp(parts[2]);
    const styleName = parts[3] || '';
    if (end <= start) continue;
    const align = anMatch ? Number.parseInt(anMatch[1], 10) : (styleAlign.get(styleName) ?? 2);
    const isTop = /title|hook|slate/i.test(styleName) || align >= 7;
    const isCenter = !isTop && align >= 4 && align <= 6;
    items.push({
      start,
      end,
      style: styleName,
      text: cleanText,
      isTop,
      isCenter,
    });
  }
  return items;
}

function foldForBitmap(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase();
}

function escapeXml(str) {
  return String(str || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapCaptionLines(text, maxCharsPerLine = 26, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxCharsPerLine || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = w;
      if (lines.length >= maxLines - 1) {
        break;
      }
    }
  }
  if (current) lines.push(current);
  // Append remaining words onto the last line with safe clamp
  const usedCount = lines.join(' ').split(/\s+/).filter(Boolean).length;
  if (usedCount < words.length && lines.length > 0) {
    const rest = words.slice(usedCount).join(' ');
    const last = `${lines[lines.length - 1]} ${rest}`.trim();
    lines[lines.length - 1] = last.length > maxCharsPerLine + 6 ? `${last.slice(0, maxCharsPerLine + 3)}...` : last;
  }
  return lines.slice(0, maxLines);
}

function renderCaptionViaRsvg(rsvgBin, width, height, entries, outPngPath) {
  const fontSizeBase = Math.max(26, Math.round(Math.min(width, height) * 0.044));
  const maxBoxW = Math.round(width * 0.86);
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`];
  parts.push(
    '<defs><filter id="ds" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000000" flood-opacity="0.55"/></filter></defs>',
  );

  for (const item of entries) {
    const isTop = Boolean(item.isTop);
    const fontSize = isTop ? Math.round(fontSizeBase * 0.96) : fontSizeBase;
    const maxChars = Math.max(14, Math.floor((maxBoxW - 72) / (fontSize * 0.56)));
    const lines = wrapCaptionLines(item.text, maxChars, isTop ? 2 : 2);
    if (!lines.length) continue;

    const longestLen = Math.max(...lines.map((l) => l.length));
    const estTextW = Math.round(longestLen * fontSize * 0.57);
    const padX = Math.round(fontSize * 0.85);
    const padY = Math.round(fontSize * 0.5);
    const lineHeight = Math.round(fontSize * 1.28);
    const boxW = Math.min(maxBoxW, Math.max(Math.round(width * 0.34), estTextW + padX * 2));
    const boxH = lines.length * lineHeight + padY * 2;
    const bx = Math.round((width - boxW) / 2);
    const centerY = isTop
      ? Math.round(height * 0.11)
      : (item.isCenter ? Math.round(height * 0.50) : Math.round(height * 0.70));
    const by = Math.max(16, Math.min(height - boxH - 16, Math.round(centerY - boxH / 2)));
    const rx = Math.round(fontSize * 0.48);

    const fillBg = isTop ? 'rgba(15,23,42,0.88)' : 'rgba(9,13,22,0.84)';
    const strokeCol = isTop ? '#facc15' : '#38bdf8';
    const textCol = isTop ? '#facc15' : '#ffffff';

    parts.push(
      `<rect x="${bx}" y="${by}" width="${boxW}" height="${boxH}" rx="${rx}" fill="${fillBg}" stroke="${strokeCol}" stroke-width="3" filter="url(#ds)"/>`,
    );

    lines.forEach((line, idx) => {
      const ty = by + padY + Math.round(fontSize * 0.92) + idx * lineHeight;
      parts.push(
        `<text x="${Math.round(width / 2)}" y="${ty}" text-anchor="middle" font-family="SF Pro Display, -apple-system, Helvetica Neue, Arial Unicode MS, sans-serif" font-weight="800" font-size="${fontSize}" fill="${textCol}" stroke="#000000" stroke-width="1.5" paint-order="stroke">${escapeXml(line)}</text>`,
      );
    });
  }

  parts.push('</svg>');
  const svgBuf = Buffer.from(parts.join('\n'), 'utf8');
  execFileSync(rsvgBin, ['-w', String(width), '-h', String(height), '-o', outPngPath], {
    input: svgBuf,
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 5000,
  });
}

function drawCaptionBannerPng(width, height, entries, outPngPath = null) {
  const rsvgBin = outPngPath ? detectRsvgBin() : null;
  if (rsvgBin && outPngPath) {
    try {
      renderCaptionViaRsvg(rsvgBin, width, height, entries, outPngPath);
      if (fs.existsSync(outPngPath) && fs.statSync(outPngPath).size > 0) {
        return null;
      }
    } catch {
      // Fall back safely to zero-dep 5x7 RGBA PNG renderer below
    }
  }
  const rgba = Buffer.alloc(width * height * 4); // transparent
  const scale = Math.max(3, Math.round(width / 240));
  const charW = 6 * scale;
  const charH = 7 * scale;

  const drawTextBox = (text, centerY, bgColor, fgColor) => {
    const folded = foldForBitmap(text).slice(0, Math.max(8, Math.floor((width * 0.78) / charW)));
    if (!folded) return;
    const textW = folded.length * charW;
    const padX = Math.round(scale * 5);
    const padY = Math.round(scale * 3);
    const boxW = Math.min(width - 40, textW + padX * 2);
    const boxH = charH + padY * 2;
    const bx0 = Math.max(12, Math.floor((width - boxW) / 2));
    const by0 = Math.max(12, Math.min(height - boxH - 12, Math.floor(centerY - boxH / 2)));

    for (let y = by0; y < by0 + boxH; y++) {
      for (let x = bx0; x < bx0 + boxW; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = bgColor[0];
        rgba[idx + 1] = bgColor[1];
        rgba[idx + 2] = bgColor[2];
        rgba[idx + 3] = bgColor[3];
      }
    }

    const tx0 = bx0 + Math.floor((boxW - textW) / 2);
    const ty0 = by0 + padY;
    for (let ci = 0; ci < folded.length; ci++) {
      const glyph = FONT_5X7[folded[ci]] || FONT_5X7[' '];
      const gx0 = tx0 + ci * charW;
      for (let gy = 0; gy < 7; gy++) {
        const row = glyph[gy];
        for (let gx = 0; gx < 5; gx++) {
          if (row[gx] !== '1') continue;
          for (let sy = 0; sy < scale; sy++) {
            const py = ty0 + gy * scale + sy;
            if (py < 0 || py >= height) continue;
            for (let sx = 0; sx < scale; sx++) {
              const px = gx0 + gx * scale + sx;
              if (px < 0 || px >= width) continue;
              const idx = (py * width + px) * 4;
              rgba[idx] = fgColor[0];
              rgba[idx + 1] = fgColor[1];
              rgba[idx + 2] = fgColor[2];
              rgba[idx + 3] = fgColor[3];
            }
          }
        }
      }
    }
  };

  for (const item of entries) {
    if (item.isTop) {
      drawTextBox(item.text, Math.round(height * 0.105), [15, 23, 42, 220], [250, 204, 21, 255]);
    } else {
      drawTextBox(item.text, Math.round(height * 0.72), [11, 15, 20, 210], [255, 255, 255, 255]);
    }
  }
  return encodeRgbaPng(width, height, rgba);
}

function countFfmpegInputs(ffArgs) {
  let count = 0;
  for (let i = 0; i < ffArgs.length; i++) {
    if (ffArgs[i] === '-i') count++;
  }
  return count;
}

export function buildPngOverlayConcat(assPath, tmpDir, { width = 1080, height = 1920, duration = 10 } = {}) {
  const assText = fs.readFileSync(assPath, 'utf8');
  const items = parseAssDialogues(assText);
  const subDir = path.join(tmpDir, 'sub-pngs');
  fs.mkdirSync(subDir, { recursive: true });

  const blankPath = path.join(subDir, 'blank.png');
  fs.writeFileSync(blankPath, encodeRgbaPng(width, height, Buffer.alloc(width * height * 4)));

  const maxDur = Math.max(0.5, Number(duration) || 10);
  const points = new Set([0, Number(maxDur.toFixed(3))]);
  for (const it of items) {
    const s = Math.max(0, Math.min(maxDur, it.start));
    const e = Math.max(0, Math.min(maxDur, it.end));
    if (e > s + 0.02) {
      points.add(Number(s.toFixed(3)));
      points.add(Number(e.toFixed(3)));
    }
  }
  const sorted = [...points].sort((a, b) => a - b);
  const frameCache = new Map();
  const concatLines = ['ffconcat version 1.0'];
  let lastFile = blankPath;

  for (let i = 0; i < sorted.length - 1; i++) {
    const t0 = sorted[i];
    const t1 = sorted[i + 1];
    const dt = t1 - t0;
    if (dt < 0.02) continue;
    const mid = (t0 + t1) / 2;
    const active = items.filter((it) => it.start <= mid && it.end >= mid);
    let pngFile = blankPath;
    if (active.length > 0) {
      const key = active.map((a) => `${a.isTop ? 'T' : 'B'}:${a.text}`).join('|');
      if (frameCache.has(key)) {
        pngFile = frameCache.get(key);
      } else {
        pngFile = path.join(subDir, `cue_${frameCache.size}.png`);
        const fallbackBuf = drawCaptionBannerPng(width, height, active, pngFile);
        if (fallbackBuf) {
          fs.writeFileSync(pngFile, fallbackBuf);
        }
        frameCache.set(key, pngFile);
      }
    }
    const safePath = pngFile.replace(/'/g, "'\\''");
    concatLines.push(`file '${safePath}'`);
    concatLines.push(`duration ${dt.toFixed(3)}`);
    lastFile = pngFile;
  }

  // ffconcat requires trailing file entry without duration for final frame
  concatLines.push(`file '${lastFile.replace(/'/g, "'\\''")}'`);
  const concatPath = path.join(subDir, 'subs.ffconcat');
  fs.writeFileSync(concatPath, `${concatLines.join('\n')}\n`, 'utf8');
  return { concatPath, cueCount: items.length, uniqueFrames: frameCache.size };
}

export function appendSubtitleBurnFilter({
  assPath,
  escapeFilterPath,
  ffArgs,
  vFilters,
  curV,
  outTag = 'v_sub',
  width = 1080,
  height = 1920,
  duration = 10,
  tmpDir,
}) {
  if (hasAssFilter()) {
    vFilters.push(`[${curV}]ass=${escapeFilterPath(assPath)}[${outTag}]`);
    return { outTag, mode: 'libass' };
  }
  const inputIdx = countFfmpegInputs(ffArgs);
  const { concatPath } = buildPngOverlayConcat(assPath, tmpDir, { width, height, duration });
  ffArgs.push('-f', 'concat', '-safe', '0', '-i', concatPath);
  vFilters.push(`[${curV}][${inputIdx}:v]overlay=0:0:eof_action=pass[${outTag}]`);
  return { outTag, mode: 'png-overlay' };
}
