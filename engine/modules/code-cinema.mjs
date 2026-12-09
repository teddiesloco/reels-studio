// Reels Studio v4.1 — Code-Cinema, fframes SVG High-Speed Engine, Code-to-Image Cards & Viral FFmpeg Filtergraphs
// MIT License · Node.js >= 20 ESM · Zero runtime npm dependencies · Zero Chromium for SVG/Cards · shell: false ONLY

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';

const EXTRA_BIN_PATHS = (name) =>
  process.env.REELS_STRICT_PATH
    ? []
    : [`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, `/usr/bin/${name}`];

function resolveBin(name, required = true) {
  const found = whichBin(name, EXTRA_BIN_PATHS(name));
  if (!found && required) {
    throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, `Required system tool not found: ${name}`, {
      exitCode: 2,
      hint: `Install "${name}" (e.g. brew install librsvg ffmpeg) and ensure it is on PATH.`,
    });
  }
  return found;
}

export function escXml(input) {
  return String(input ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeJsonForHtml(val) {
  return JSON.stringify(val)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const SAFE_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/;

function safeColor(val, fallback) {
  const s = String(val ?? '').trim();
  return SAFE_COLOR_RE.test(s) ? s : fallback;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function parseAspectDimensions(aspect = '16:9', customW, customH) {
  if (Number(customW) > 0 && Number(customH) > 0) {
    const w = Math.max(64, Math.round(Number(customW) / 2) * 2);
    const h = Math.max(64, Math.round(Number(customH) / 2) * 2);
    return { aspect: `${w}:${h}`, width: w, height: h };
  }
  const norm = String(aspect || '16:9').trim();
  if (norm === '9:16' || norm === 'portrait' || norm === 'vertical') {
    return { aspect: '9:16', width: 1080, height: 1920 };
  }
  if (norm === '1:1' || norm === 'square') {
    return { aspect: '1:1', width: 1080, height: 1080 };
  }
  if (norm === '4:5') {
    return { aspect: '4:5', width: 1080, height: 1350 };
  }
  if (norm === '16:9' || norm === 'landscape' || norm === 'horizontal') {
    return { aspect: '16:9', width: 1920, height: 1080 };
  }
  throw new ReelsStudioError(
    ERROR_CODES.INPUT_INVALID,
    `Unsupported aspect ratio "${aspect}". Use 16:9, 9:16, 4:5, or 1:1.`,
  );
}

function readCodeOrFile(raw, label = 'code') {
  if (raw === undefined || raw === null || raw === false || raw === true) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Missing required ${label} input.`);
  }
  const str = String(raw);
  if (!str.includes('\n') && str.length < 1024) {
    const candidate = path.resolve(str);
    try {
      const st = fs.statSync(candidate);
      if (st.isFile()) {
        return { text: fs.readFileSync(candidate, 'utf8'), filePath: candidate };
      }
    } catch {
      // treat as inline code snippet
    }
  }
  return { text: str, filePath: null };
}

function parseJsonOrFile(raw, label = 'json') {
  if (raw === undefined || raw === null || raw === false || raw === true) return null;
  if (typeof raw === 'object') return raw;
  const str = String(raw).trim();
  if (!str) return null;
  if (!str.startsWith('{') && !str.startsWith('[')) {
    const candidate = path.resolve(str);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      try {
        return JSON.parse(fs.readFileSync(candidate, 'utf8'));
      } catch (err) {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in ${label} file "${str}": ${err.message}`);
      }
    }
  }
  try {
    return JSON.parse(str);
  } catch (err) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON for ${label}: ${err.message}`);
  }
}

async function runPool(items, concurrency, worker) {
  const limit = clamp(Math.floor(Number(concurrency) || 4), 1, 16);
  const results = new Array(items.length);
  let cursor = 0;
  let firstErr = null;

  async function next() {
    while (!firstErr) {
      const idx = cursor++;
      if (idx >= items.length) return;
      try {
        results[idx] = await worker(items[idx], idx);
      } catch (err) {
        firstErr = err;
        return;
      }
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(runners);
  if (firstErr) throw firstErr;
  return results;
}

async function rasterizeSvgFile(svgPath, pngPath, width, height) {
  const rsvg = resolveBin('rsvg-convert', false);
  if (rsvg) {
    await runCmd(rsvg, ['-w', String(width), '-h', String(height), '-f', 'png', '-o', pngPath, svgPath], {
      timeoutMs: 30_000,
    });
    return 'rsvg-convert';
  }
  const ffmpeg = resolveBin('ffmpeg', true);
  await runCmd(
    ffmpeg,
    ['-y', '-hide_banner', '-loglevel', 'error', '-i', svgPath, '-vf', `scale=${width}:${height}`, '-frames:v', '1', pngPath],
    { timeoutMs: 30_000 },
  );
  return 'ffmpeg-svg';
}

// ============================================================================
// 1. PURE-JS SYNTAX TOKENIZER & KEYED TOKEN LCS MORPH ENGINE (MIT)
// ============================================================================

const KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'async', 'await', 'return', 'export', 'import', 'from', 'default',
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'new', 'class', 'extends',
  'try', 'catch', 'finally', 'throw', 'typeof', 'instanceof', 'in', 'of', 'void', 'delete', 'yield',
  'interface', 'type', 'implements', 'readonly', 'private', 'public', 'protected', 'as', 'satisfies',
  'def', 'elif', 'except', 'lambda', 'with', 'pass', 'raise', 'nonlocal', 'global', 'and', 'or', 'not', 'is',
  'fn', 'pub', 'impl', 'struct', 'enum', 'trait', 'use', 'mod', 'mut', 'match', 'where', 'crate', 'self',
  'Self', 'super', ' static', 'static', 'move', 'ref', 'loop', 'dyn', 'unsafe', 'extern',
  'true', 'false', 'null', 'undefined', 'None', 'True', 'False',
]);

export const TOKEN_PALETTE = Object.freeze({
  keyword: '#FF7B72',
  fn: '#D2A8FF',
  string: '#A5D6FF',
  number: '#79C0FF',
  comment: '#6E7681',
  type: '#FFA657',
  op: '#8B949E',
  ident: '#E6EDF3',
});

const TOKEN_MASTER_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b0x[0-9a-fA-F_]+\b|\b\d+(?:_\d+)*(?:\.\d+)?\b)|(\b[A-Za-z_$][A-Za-z0-9_$]*\b)|(=>|===|!==|==|!=|<=|>=|->|::|\+=|-=|\*=|\/=|\?\?|\?\.|&&|\|\||[{}()[\].,:;+\-*/%=<>!&|^~?@])/g;

export function tokenizeCode(code, lang = 'auto') {
  const normalized = String(code ?? '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const tokens = [];
  let globalIdx = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineText = lines[lineIdx];
    TOKEN_MASTER_RE.lastIndex = 0;
    let m;
    while ((m = TOKEN_MASTER_RE.exec(lineText)) !== null) {
      const text = m[0];
      const col = m.index;
      let kind = 'ident';
      if (m[1] !== undefined) {
        kind = 'comment';
      } else if (m[2] !== undefined) {
        kind = 'string';
      } else if (m[3] !== undefined) {
        kind = 'number';
      } else if (m[4] !== undefined) {
        const rest = lineText.slice(col + text.length).trimStart();
        if (KEYWORDS.has(text)) {
          kind = 'keyword';
        } else if (rest.startsWith('(') || rest.startsWith('!(')) {
          kind = 'fn';
        } else if (/^[A-Z][A-Za-z0-9_]*$/.test(text)) {
          kind = 'type';
        } else {
          kind = 'ident';
        }
      } else {
        kind = 'op';
      }

      tokens.push({
        index: globalIdx++,
        line: lineIdx,
        col,
        length: text.length,
        text,
        kind,
        color: TOKEN_PALETTE[kind] || TOKEN_PALETTE.ident,
      });
    }
  }

  return { lang, lines, tokens };
}

export function computeCodeMorphPlan(beforeCode, afterCode, opts = {}) {
  const lang = opts.lang || 'auto';
  const beforeLex = tokenizeCode(beforeCode, lang);
  const afterLex = tokenizeCode(afterCode, lang);
  const A = beforeLex.tokens;
  const B = afterLex.tokens;
  const n = A.length;
  const m = B.length;

  // Phase 1: Dynamic-programming LCS on exact (kind, text)
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (A[i].text === B[j].text && A[i].kind === B[j].kind) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const matchedA = new Int32Array(n).fill(-1);
  const matchedB = new Int32Array(m).fill(-1);
  let ia = 0;
  let ib = 0;
  while (ia < n && ib < m) {
    if (A[ia].text === B[ib].text && A[ia].kind === B[ib].kind) {
      matchedA[ia] = ib;
      matchedB[ib] = ia;
      ia++;
      ib++;
    } else if (dp[ia + 1][ib] >= dp[ia][ib + 1]) {
      ia++;
    } else {
      ib++;
    }
  }

  // Phase 2: Enhanced matching for keyed tokens across lines
  for (let i = 0; i < n; i++) {
    if (matchedA[i] !== -1) continue;
    let bestJ = -1;
    let bestDist = Infinity;
    for (let j = 0; j < m; j++) {
      if (matchedB[j] !== -1) continue;
      if (A[i].text === B[j].text) {
        const dist = Math.abs(A[i].line - B[j].line) * 100 + Math.abs(A[i].col - B[j].col);
        if (dist < bestDist) {
          bestDist = dist;
          bestJ = j;
        }
      }
    }
    if (bestJ !== -1) {
      matchedA[i] = bestJ;
      matchedB[bestJ] = i;
    }
  }

  const moves = [];
  const exits = [];
  const enters = [];
  const removedBeforeLines = new Set();
  const addedAfterLines = new Set();

  let keySeq = 0;
  for (let i = 0; i < n; i++) {
    const tokA = A[i];
    const j = matchedA[i];
    if (j !== -1) {
      const tokB = B[j];
      const moved = tokA.line !== tokB.line || tokA.col !== tokB.col;
      if (moved) {
        addedAfterLines.add(tokB.line + 1);
      }
      moves.push({
        key: `tok-m-${keySeq++}`,
        action: moved ? 'move' : 'stay',
        moved,
        text: tokB.text,
        kind: tokB.kind,
        color: tokB.color,
        fromLine: tokA.line,
        fromCol: tokA.col,
        toLine: tokB.line,
        toCol: tokB.col,
        deltaLine: tokB.line - tokA.line,
        deltaCol: tokB.col - tokA.col,
      });
    } else {
      removedBeforeLines.add(tokA.line + 1);
      exits.push({
        key: `tok-x-${keySeq++}`,
        action: 'exit',
        text: tokA.text,
        kind: tokA.kind,
        color: tokA.color,
        fromLine: tokA.line,
        fromCol: tokA.col,
      });
    }
  }

  for (let j = 0; j < m; j++) {
    if (matchedB[j] !== -1) continue;
    const tokB = B[j];
    addedAfterLines.add(tokB.line + 1);
    enters.push({
      key: `tok-e-${keySeq++}`,
      action: 'enter',
      text: tokB.text,
      kind: tokB.kind,
      color: tokB.color,
      toLine: tokB.line,
      toCol: tokB.col,
    });
  }

  const movedCount = moves.filter((x) => x.moved).length;
  const unchangedCount = moves.length - movedCount;
  const denom = Math.max(1, n + m);
  const similarity = Number(((2 * moves.length) / denom).toFixed(4));

  return {
    lang,
    summary: {
      before_lines: beforeLex.lines.length,
      after_lines: afterLex.lines.length,
      before_tokens: n,
      after_tokens: m,
      matched_tokens: moves.length,
      moved_tokens: movedCount,
      unchanged_tokens: unchangedCount,
      exit_tokens: exits.length,
      enter_tokens: enters.length,
      similarity,
    },
    changed_lines: {
      removed_before_lines: [...removedBeforeLines].sort((a, b) => a - b),
      added_after_lines: [...addedAfterLines].sort((a, b) => a - b),
    },
    moves,
    exits,
    enters,
    transitions: [...exits, ...moves, ...enters],
  };
}

// ============================================================================
// 2. FFRAMES HIGH-SPEED SVG ENGINE (0-Chromium + Native Rust Scaffold)
// ============================================================================

export const FFRAMES_PRESETS = Object.freeze([
  {
    id: 'signal-lab',
    name: 'Signal Lab Optical Telemetry',
    inspiration: 'Minimalist optical telemetry grid and harmonic Bezier motion',
    palette: ['#07090E', '#38BDF8', '#D2F87A', '#F8FAFC'],
    description:
      'Minimalist optical coordinate grid, evolving harmonic Bezier curve with bloom glow, derivative-locked laser reticle, crisp kinetic typography, and audio-reactive spectrum.',
  },
  {
    id: 'magic-code',
    name: 'Magic-Move Token Code Morph',
    inspiration: 'Keyed syntax token position morphing on a pure vector stage',
    palette: ['#090D16', '#38BDF8', '#10B981', '#FF7B72'],
    description:
      'Token-level smooth position morphing from legacy code to refactored architecture with line spotlight, emerald diff glow, and dynamic engineering callouts.',
  },
  {
    id: 'visualize-value',
    name: 'Visualize Value Geometric Philosophy',
    inspiration: 'High-contrast monochrome geometric editorial motion',
    palette: ['#060608', '#F5F2EB', '#FF5533', '#71717A'],
    description:
      'Pure deep-black #060608 stage with warm cream #F5F2EB & vermilion #FF5533 geometric leverage mechanics, evolving compound orbits, and razor-sharp serif/mono contrast.',
  },
  {
    id: 'kinetic-keynote',
    name: 'Kinetic Keynote Shutter Vector',
    inspiration: 'Beat-synced kinetic typography with multi-tap vector shutter trails',
    palette: ['#05070B', '#F8FAFC', '#38BDF8', '#A855F7'],
    description:
      'High-velocity beat & voice-amplitude synchronized typography with 4-tap vector shutter ghosting trails and precision optical light sweeps.',
  },
]);

const DEFAULT_MAGIC_BEFORE = `async function renderBrowser(frames) {
  const browser = await launchChromium();
  for (const f of frames) {
    await page.goto(f.url);
    await page.screenshot({ path: f.png });
  }
  return encodeMp4(frames);
}`;

const DEFAULT_MAGIC_AFTER = `export async function renderFframesSvg(frames, audioRms) {
  return runWorkerPool(frames, 4, async (ctx) => {
    const svg = renderFrame({ ...ctx, rms: audioRms[ctx.frame] });
    return rsvgConvertZeroBrowser(svg, ctx.outPng);
  });
}`;

function easeOutCubic(x) {
  const p = clamp(x, 0, 1);
  return 1 - (1 - p) ** 3;
}

function easeInOutCubic(x) {
  const p = clamp(x, 0, 1);
  return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
}

function springSettle(x) {
  const p = clamp(x, 0, 1);
  if (p === 0 || p === 1) return p;
  return 1 - Math.exp(-6.2 * p) * Math.cos(9.5 * p);
}

export function renderBuiltinFframesSvg(ctx) {
  const preset = ctx.preset || 'signal-lab';
  const W = Number(ctx.width) || 1920;
  const H = Number(ctx.height) || 1080;
  const isPortrait = H > W;
  const t = Number(ctx.t) || 0;
  const duration = Math.max(0.1, Number(ctx.duration) || 6);
  const progress = clamp(t / duration, 0, 1);
  const rms = clamp(Number(ctx.audioRms) || 0, 0, 1);
  const padX = Math.round(W * 0.085);
  const padY = Math.round(H * (isPortrait ? 0.11 : 0.11));

  if (preset === 'visualize-value') {
    const title = escXml(ctx.title || 'BUILD ONCE. SCALE INFINITELY.');
    const subtitle = escXml(ctx.subtitle || 'CODE IS PERMISSIONLESS LEVERAGE');
    const cx = Math.round(W * 0.5);
    const cy = Math.round(H * (isPortrait ? 0.46 : 0.48));
    const baseR = Math.round(Math.min(W, H) * (isPortrait ? 0.27 : 0.25));
    const drawP = easeOutCubic(clamp(progress * 1.45, 0, 1));
    const dashOffset = (1000 * (1 - drawP)).toFixed(1);
    const angle = progress * Math.PI * 2;
    const satX = (cx + Math.cos(angle) * baseR).toFixed(1);
    const satY = (cy + Math.sin(angle) * baseR).toFixed(1);
    const pulseR = (10 + rms * 14).toFixed(1);

    let rings = '';
    for (let k = 1; k <= 5; k++) {
      const rk = (baseR * (0.24 + k * 0.155)).toFixed(1);
      const op = (0.14 + k * 0.12 * easeOutCubic(clamp((progress - k * 0.05) * 2.2, 0, 1))).toFixed(3);
      const offY = ((5 - k) * 14 * (1 - drawP)).toFixed(1);
      rings += `<circle cx="${cx}" cy="${(cy + Number(offY)).toFixed(1)}" r="${rk}" fill="none" stroke="#F5F2EB" stroke-width="${k === 5 ? '2.5' : '1.3'}" stroke-opacity="${op}" pathLength="1000" stroke-dasharray="1000" stroke-dashoffset="${dashOffset}" />`;
    }

    const fulcrumY = cy + baseR * 0.72;
    const tilt = -12 * easeInOutCubic(clamp((progress - 0.15) * 1.5, 0, 1));
    const beamLen = Math.round(baseR * 1.35);

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#060608" />
  <g stroke="#F5F2EB" stroke-opacity="0.09" stroke-width="1">
    <line x1="${padX}" y1="${padY}" x2="${W - padX}" y2="${padY}" />
    <line x1="${padX}" y1="${H - padY}" x2="${W - padX}" y2="${H - padY}" />
    <line x1="${cx}" y1="${padY}" x2="${cx}" y2="${H - padY}" stroke-dasharray="4 10" />
  </g>
  <text x="${padX}" y="${padY - 22}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${isPortrait ? 22 : 20}" letter-spacing="4" fill="#71717A">VISUALIZE // SYSTEM LEVERAGE</text>
  <text x="${W - padX}" y="${padY - 22}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${isPortrait ? 22 : 20}" letter-spacing="3" fill="#FF5533">${(progress * 100).toFixed(0)}%</text>
  ${rings}
  <g transform="translate(${cx} ${fulcrumY.toFixed(1)}) rotate(${tilt.toFixed(2)})">
    <line x1="${-beamLen}" y1="0" x2="${beamLen}" y2="0" stroke="#F5F2EB" stroke-width="3" />
    <circle cx="${-beamLen}" cy="-18" r="14" fill="#F5F2EB" />
    <circle cx="${beamLen}" cy="${(-34 - rms * 10).toFixed(1)}" r="${(32 + rms * 10).toFixed(1)}" fill="#FF5533" />
  </g>
  <polygon points="${cx},${(fulcrumY + 4).toFixed(1)} ${cx - 22},${(fulcrumY + 42).toFixed(1)} ${cx + 22},${(fulcrumY + 42).toFixed(1)}" fill="none" stroke="#F5F2EB" stroke-width="2.2" />
  <line x1="${cx}" y1="${cy}" x2="${satX}" y2="${satY}" stroke="#FF5533" stroke-width="2" stroke-opacity="0.85" />
  <circle cx="${satX}" cy="${satY}" r="${pulseR}" fill="#FF5533" />
  <text x="${cx}" y="${H - padY - (isPortrait ? 120 : 84)}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="${isPortrait ? 56 : 64}" fill="#F5F2EB" opacity="${easeOutCubic(clamp(progress * 3, 0, 1)).toFixed(3)}">${title}</text>
  <text x="${cx}" y="${H - padY - (isPortrait ? 58 : 34)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${isPortrait ? 22 : 22}" letter-spacing="5" fill="#A1A1AA">${subtitle}</text>
</svg>`;
  }

  if (preset === 'kinetic-keynote') {
    const headline = String(ctx.title || 'ZERO CHROMIUM. PURE VECTOR SPEED.').trim();
    const words = headline.split(/\s+/).filter(Boolean);
    const activeIdx = Math.min(words.length - 1, Math.floor(progress * words.length));
    const localP = (progress * words.length) % 1;
    const word = escXml(words[activeIdx] || 'FFRAMES');
    const cx = Math.round(W * 0.5);
    const cy = Math.round(H * 0.5);
    const fontSize = Math.round(Math.min(W, H) * (isPortrait ? 0.14 : 0.17)) + Math.round(rms * 28);

    // 4-tap shutter ghosting vector trail
    let ghosts = '';
    for (let g = 4; g >= 1; g--) {
      const lag = clamp(localP - g * 0.045, 0, 1);
      const yOff = (1 - springSettle(lag)) * 130 - g * 8;
      const scale = 0.88 + 0.12 * springSettle(lag);
      const op = (0.07 * (5 - g) * (1 - localP * 0.55)).toFixed(3);
      ghosts += `<g transform="translate(${cx} ${(cy + yOff).toFixed(1)}) scale(${scale.toFixed(3)})" opacity="${op}">
    <text x="0" y="0" text-anchor="middle" dominant-baseline="central" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-weight="900" font-size="${fontSize}" letter-spacing="-3" fill="none" stroke="#38BDF8" stroke-width="2.5">${word}</text>
  </g>`;
    }

    const mainY = cy + (1 - springSettle(localP)) * 96;
    const mainScale = 0.92 + 0.08 * springSettle(localP) + rms * 0.045;
    const sweepX = Math.round(W * (-0.2 + progress * 1.4));

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="kkBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#05070B" />
      <stop offset="100%" stop-color="#0D1322" />
    </linearGradient>
    <linearGradient id="kkText" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#F8FAFC" />
      <stop offset="65%" stop-color="#E2E8F0" />
      <stop offset="100%" stop-color="#38BDF8" />
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#kkBg)" />
  <line x1="${sweepX}" y1="0" x2="${sweepX - 260}" y2="${H}" stroke="#38BDF8" stroke-opacity="0.16" stroke-width="2" />
  <line x1="${padX}" y1="${cy + fontSize * 0.72}" x2="${padX + Math.round((W - padX * 2) * progress)}" y2="${cy + fontSize * 0.72}" stroke="#38BDF8" stroke-width="4" />
  ${ghosts}
  <g transform="translate(${cx} ${mainY.toFixed(1)}) scale(${mainScale.toFixed(3)})">
    <text x="0" y="0" text-anchor="middle" dominant-baseline="central" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-weight="900" font-size="${fontSize}" letter-spacing="-4" fill="url(#kkText)">${word}</text>
  </g>
  <text x="${padX}" y="${H - padY}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" letter-spacing="4" fill="#94A3B8">${escXml(ctx.subtitle || 'KINETIC SHUTTER // AUDIO-SYNCED')}</text>
  <text x="${W - padX}" y="${H - padY}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" fill="#38BDF8">BEAT ${(activeIdx + 1).toString().padStart(2, '0')}/${words.length.toString().padStart(2, '0')} · RMS ${(rms * 100).toFixed(0)}%</text>
</svg>`;
  }

  if (preset === 'magic-code') {
    const beforeSrc = ctx.beforeCode || DEFAULT_MAGIC_BEFORE;
    const afterSrc = ctx.afterCode || DEFAULT_MAGIC_AFTER;
    const plan = ctx.morphPlan || computeCodeMorphPlan(beforeSrc, afterSrc);
    const morphP = easeInOutCubic(clamp((progress - 0.18) / 0.58, 0, 1));
    const fontSize = isPortrait ? 24 : 28;
    const charW = fontSize * 0.61;
    const lineH = Math.round(fontSize * 1.62);
    const codeX = padX + 56;
    const codeY = padY + (isPortrait ? 220 : 155);

    let spotlights = '';
    for (const ln of plan.changed_lines.added_after_lines) {
      const ly = codeY + (ln - 1) * lineH - fontSize * 0.82;
      const op = (0.16 * morphP).toFixed(3);
      spotlights += `<rect x="${padX}" y="${ly.toFixed(1)}" width="${W - padX * 2}" height="${lineH - 4}" rx="6" fill="#10B981" fill-opacity="${op}" />
  <rect x="${padX}" y="${ly.toFixed(1)}" width="4" height="${lineH - 4}" fill="#10B981" fill-opacity="${(0.85 * morphP).toFixed(3)}" />`;
    }

    let tokenNodes = '';
    for (const tr of plan.transitions) {
      if (tr.action === 'exit') {
        const op = clamp(1 - morphP * 2.1, 0, 1);
        if (op <= 0.01) continue;
        const x = codeX + tr.fromCol * charW;
        const y = codeY + tr.fromLine * lineH - (1 - op) * 12;
        tokenNodes += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fontSize}" fill="#F43F5E" opacity="${op.toFixed(3)}">${escXml(tr.text)}</text>`;
      } else if (tr.action === 'enter') {
        const op = clamp((morphP - 0.38) * 1.85, 0, 1);
        if (op <= 0.01) continue;
        const x = codeX + tr.toCol * charW;
        const y = codeY + tr.toLine * lineH + (1 - op) * 14;
        tokenNodes += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fontSize}" fill="${tr.color}" opacity="${op.toFixed(3)}">${escXml(tr.text)}</text>`;
      } else {
        const curCol = tr.fromCol + (tr.toCol - tr.fromCol) * morphP;
        const curLine = tr.fromLine + (tr.toLine - tr.fromLine) * morphP;
        const x = codeX + curCol * charW;
        const y = codeY + curLine * lineH;
        tokenNodes += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fontSize}" fill="${tr.color}">${escXml(tr.text)}</text>`;
      }
    }

    const title = escXml(ctx.title || 'Keyed Token Magic-Move');
    const phaseLabel = morphP < 0.05 ? 'LEGACY PIPELINE' : morphP > 0.95 ? 'ZERO-BROWSER SVG ENGINE' : 'LCS TOKEN MORPHING';

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#090D16" />
  <line x1="${padX}" y1="${padY + 62}" x2="${W - padX}" y2="${padY + 62}" stroke="#1E293B" stroke-width="1.5" />
  <text x="${padX}" y="${padY + 34}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-weight="700" font-size="${isPortrait ? 38 : 42}" fill="#F8FAFC">${title}</text>
  <text x="${W - padX}" y="${padY + 34}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" letter-spacing="3" fill="${morphP > 0.5 ? '#10B981' : '#38BDF8'}">${phaseLabel}</text>
  ${spotlights}
  ${tokenNodes}
  <line x1="${padX}" y1="${H - padY - 26}" x2="${padX + Math.round((W - padX * 2) * morphP)}" y2="${H - padY - 26}" stroke="#10B981" stroke-width="3" />
  <text x="${padX}" y="${H - padY + 12}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="20" fill="#64748B">MATCHED ${plan.summary.matched_tokens} TOKENS · MOVED ${plan.summary.moved_tokens} · +${plan.summary.enter_tokens}/-${plan.summary.exit_tokens}</text>
</svg>`;
  }

  // Default: signal-lab (Optical coordinate reticle + harmonic glowing Bezier curve + laser cursor + audio spectrum)
  const title = escXml(ctx.title || 'Signal Lab / SVG Vector Engine');
  const subtitle = escXml(ctx.subtitle || '30X FASTER ZERO-CHROMIUM FRAME PIPELINE');
  const plotLeft = padX;
  const plotRight = W - padX;
  const plotW = plotRight - plotLeft;
  const plotMidY = Math.round(H * (isPortrait ? 0.53 : 0.54));
  const amp = Math.round(H * (isPortrait ? 0.14 : 0.19)) * (1 + rms * 0.32);

  const samples = 72;
  const pts = [];
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const x = plotLeft + u * plotW;
    const wave =
      Math.sin(u * Math.PI * 3.2 - t * 2.6) * 0.62 +
      Math.cos(u * Math.PI * 6.4 + t * 1.7) * 0.26 * (0.5 + rms) +
      Math.sin(u * Math.PI * 1.5 + t * 0.9) * 0.12;
    const env = Math.sin(u * Math.PI);
    const y = plotMidY - wave * env * amp;
    pts.push({ x, y, u });
  }

  const pathD = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const activeSampleIdx = clamp(Math.round(easeInOutCubic(progress) * samples), 0, samples);
  const laser = pts[activeSampleIdx];

  let gridLines = '';
  for (let gx = 0; gx <= 8; gx++) {
    const x = (plotLeft + (gx / 8) * plotW).toFixed(1);
    gridLines += `<line x1="${x}" y1="${plotMidY - amp * 1.35}" x2="${x}" y2="${plotMidY + amp * 1.35}" stroke="#1E293B" stroke-width="1" stroke-dasharray="3 9" />`;
  }

  const barsCount = 32;
  const barGap = plotW / barsCount;
  let spectrum = '';
  const specBaseY = H - padY - 24;
  for (let b = 0; b < barsCount; b++) {
    const phase = Math.abs(Math.sin(b * 0.45 + t * 4.2));
    const bh = Math.max(4, (8 + phase * 38) * (0.35 + rms * 1.35));
    const bx = plotLeft + b * barGap;
    spectrum += `<rect x="${bx.toFixed(1)}" y="${(specBaseY - bh).toFixed(1)}" width="${Math.max(3, barGap * 0.48).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${b / barsCount <= progress ? '#D2F87A' : '#38BDF8'}" fill-opacity="0.82" />`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <filter id="sigGlow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="8" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  </defs>
  <rect width="${W}" height="${H}" fill="#07090E" />
  ${gridLines}
  <line x1="${plotLeft}" y1="${plotMidY}" x2="${plotRight}" y2="${plotMidY}" stroke="#334155" stroke-width="1.2" />
  <text x="${padX}" y="${padY}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="21" letter-spacing="4" fill="#D2F87A">01 // OPTICAL SIGNAL TELEMETRY</text>
  <text x="${W - padX}" y="${padY}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="21" fill="#64748B">T=${t.toFixed(2)}S · RMS=${rms.toFixed(2)}</text>
  <text x="${padX}" y="${padY + (isPortrait ? 84 : 78)}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-weight="800" font-size="${isPortrait ? 58 : 68}" letter-spacing="-2" fill="#F8FAFC">${title}</text>
  <text x="${padX}" y="${padY + (isPortrait ? 132 : 124)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" letter-spacing="3" fill="#94A3B8">${subtitle}</text>
  <path d="${pathD}" fill="none" stroke="#38BDF8" stroke-width="4.5" filter="url(#sigGlow)" pathLength="1000" stroke-dasharray="1000" stroke-dashoffset="${(1000 * (1 - easeOutCubic(clamp(progress * 1.35, 0, 1)))).toFixed(1)}" />
  <line x1="${laser.x.toFixed(1)}" y1="${(plotMidY - amp * 1.25).toFixed(1)}" x2="${laser.x.toFixed(1)}" y2="${(plotMidY + amp * 1.25).toFixed(1)}" stroke="#D2F87A" stroke-opacity="0.55" stroke-width="1.4" />
  <circle cx="${laser.x.toFixed(1)}" cy="${laser.y.toFixed(1)}" r="${(9 + rms * 8).toFixed(1)}" fill="#D2F87A" filter="url(#sigGlow)" />
  <text x="${clamp(laser.x + 18, plotLeft, plotRight - 180).toFixed(1)}" y="${(laser.y - 18).toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="20" fill="#D2F87A">f(${laser.u.toFixed(2)}) = ${((plotMidY - laser.y) / Math.max(1, amp)).toFixed(3)}</text>
  ${spectrum}
</svg>`;
}

function generateRustFframesCargoToml(pkgName) {
  const safePkg = pkgName.replace(/[^a-z0-9_-]/gi, '-').toLowerCase() || 'reels-fframes-video';
  return `[package]
name = "${safePkg}"
version = "0.1.0"
edition = "2021"
license = "MIT"

[dependencies]
fframes = "1.0.0-rc.1"
fframes-skia-renderer = "1.0.0-rc.1"
fframes-native-player = "1.0.0-rc.1"
`;
}

function generateRustFframesMainRs({ width, height, fps, duration, title, subtitle, preset }) {
  const escRust = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `//! Reels Studio v4.1 — Native Rust fframes Video Target (preset: ${escRust(preset)})
use fframes::cli::clap;
use fframes::{
    animation::Easing, AudioMap, AudioTimestamp, AudioTrack, Color, Duration, EncoderOptions,
    FFramesContext, Frame, RenderOptions, Svgr, Video, cli,
};
use fframes_skia_renderer::{
    SkiaPipelineConcurrencyPolicy, SkiaPipelineConfig, cli::SkiaRenderers,
};
use std::process::ExitCode;

#[derive(Debug, clap::Args)]
struct VideoArgs {}

#[derive(Debug)]
pub struct ReelsCodeCinemaVideo;

impl Video for ReelsCodeCinemaVideo {
    const FPS: usize = ${fps};
    const WIDTH: usize = ${width};
    const HEIGHT: usize = ${height};
    const BACKGROUND_COLOR: Color = Color::BLACK;

    fn duration(&self) -> Duration<'_> {
        Duration::Seconds(${Number(duration).toFixed(2)})
    }

    fn audio(&self) -> AudioMap<'_> {
        AudioMap::none()
    }

    fn render_frame<'a>(&'a self, frame: Frame, _ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let intro_opacity = frame.animate(fframes::timeline!(
            at 0.0, animate 0.0 => 1.0, Easing::CubicBezier(0.16, 1.0, 0.3, 1.0)
        ));
        let rise_y = frame.animate(fframes::timeline!(
            at 0.0, animate 48.0 => 0.0, Easing::Spring { mass: 1.0, stiffness: 180.0, damping: 20.0 }
        ));
        let progress_w = ((frame.seconds() / ${Number(duration).toFixed(2)}) * ${(width * 0.82).toFixed(1)}).max(2.0);
        let cursor_x = ${(width * 0.09).toFixed(1)} + progress_w;

        fframes::svgr!(
            <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
                <rect width="${width}" height="${height}" fill="#07090E" />
                <g opacity={intro_opacity} transform={format!("translate(0, {rise_y:.2})")}>
                    <text x="${Math.round(width * 0.09)}" y="${Math.round(height * 0.22)}" font-family="DM Sans" font-weight="700" font-size="68" fill="#F8FAFC">"${escRust(title)}"</text>
                    <text x="${Math.round(width * 0.09)}" y="${Math.round(height * 0.29)}" font-family="JetBrains Mono" font-weight="500" font-size="24" fill="#38BDF8">"${escRust(subtitle)}"</text>
                </g>
                <line x1="${Math.round(width * 0.09)}" y1="${Math.round(height * 0.84)}" x2="${Math.round(width * 0.91)}" y2="${Math.round(height * 0.84)}" stroke="#1E293B" stroke-width="2" />
                <rect x="${Math.round(width * 0.09)}" y="${Math.round(height * 0.84) - 2}" width={progress_w} height="4" fill="#D2F87A" />
                <circle cx={cursor_x} cy="${Math.round(height * 0.84)}" r="9" fill="#38BDF8" />
            </svg>
        )
    }
}

#[allow(dead_code)]
fn example_voice_audio_map() -> AudioMap<'static> {
    AudioMap::from([
        AudioTrack::new("vo.wav", AudioTimestamp::Second(0.0)..AudioTimestamp::Eof)
            .gain_db(0.0)
            .fade_in(0.05)
            .fade_out(0.25),
    ])
}

fn main() -> ExitCode {
    let args = cli::parse::<VideoArgs>();
    let video = ReelsCodeCinemaVideo;
    cli::new(
        &video,
        RenderOptions {
            video_encoder_options: EncoderOptions {
                preferred_encoder: Some("libx264"),
                codec_params: Some(&[("crf", "18"), ("preset", "medium")]),
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .args(args)
    .preview(fframes_native_player::cli_preview)
    .renderers(SkiaRenderers::gpu(SkiaPipelineConfig {
        concurrency_policy: SkiaPipelineConcurrencyPolicy::MaxPerformance,
        ..Default::default()
    }))
    .run()
}
`;
}

function generateStandaloneFramesMjs(spec) {
  return `// Reels Studio v4.1 — Instant Zero-Chromium fframes SVG Frame Module (MIT)
// Edit renderFrame(ctx) freely and run: reels fframes render ./spec.json --out ./render.mp4

const SPEC = ${JSON.stringify(spec, null, 2)};

function esc(s) {
  return String(s ?? '')
    .replace(/[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function easeOut(x) {
  const p = clamp(x, 0, 1);
  return 1 - Math.pow(1 - p, 3);
}

export function renderFrame(ctx) {
  const W = Number(ctx.width) || SPEC.width || 1920;
  const H = Number(ctx.height) || SPEC.height || 1080;
  const isPortrait = H > W;
  const t = Number(ctx.t) || 0;
  const duration = Math.max(0.1, Number(ctx.duration) || SPEC.duration || 6);
  const progress = clamp(t / duration, 0, 1);
  const rms = clamp(Number(ctx.audioRms) || 0, 0, 1);
  const padX = Math.round(W * 0.085);
  const padY = Math.round(H * 0.11);
  const preset = ctx.preset || SPEC.preset || 'signal-lab';
  const title = esc(ctx.title || SPEC.title || 'Signal Lab / SVG Vector Engine');
  const subtitle = esc(ctx.subtitle || SPEC.subtitle || 'ZERO-CHROMIUM HIGH-SPEED FRAME PIPELINE');

  if (preset === 'visualize-value') {
    const cx = Math.round(W * 0.5);
    const cy = Math.round(H * 0.47);
    const r = Math.round(Math.min(W, H) * 0.25);
    const ang = progress * Math.PI * 2;
    const sx = (cx + Math.cos(ang) * r).toFixed(1);
    const sy = (cy + Math.sin(ang) * r).toFixed(1);
    const off = (1000 * (1 - easeOut(Math.min(1, progress * 1.4)))).toFixed(1);
    return \`<svg xmlns="http://www.w3.org/2000/svg" width="\${W}" height="\${H}" viewBox="0 0 \${W} \${H}">
  <rect width="\${W}" height="\${H}" fill="#060608" />
  <circle cx="\${cx}" cy="\${cy}" r="\${r}" fill="none" stroke="#F5F2EB" stroke-width="2.5" pathLength="1000" stroke-dasharray="1000" stroke-dashoffset="\${off}" />
  <circle cx="\${cx}" cy="\${cy}" r="\${(r * 0.58).toFixed(1)}" fill="none" stroke="#F5F2EB" stroke-opacity="0.35" stroke-width="1.5" />
  <line x1="\${cx}" y1="\${cy}" x2="\${sx}" y2="\${sy}" stroke="#FF5533" stroke-width="2.2" />
  <circle cx="\${sx}" cy="\${sy}" r="\${(11 + rms * 14).toFixed(1)}" fill="#FF5533" />
  <text x="\${cx}" y="\${H - padY - 72}" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="\${isPortrait ? 54 : 62}" fill="#F5F2EB">\${title}</text>
  <text x="\${cx}" y="\${H - padY - 24}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="21" letter-spacing="4" fill="#A1A1AA">\${subtitle}</text>
</svg>\`;
  }

  const plotW = W - padX * 2;
  const midY = Math.round(H * 0.54);
  const amp = Math.round(H * 0.17) * (1 + rms * 0.35);
  const N = 64;
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const x = padX + u * plotW;
    const wave = Math.sin(u * Math.PI * 3.2 - t * 2.6) * 0.68 + Math.cos(u * Math.PI * 6.0 + t * 1.8) * 0.25 * (0.5 + rms);
    const y = midY - wave * Math.sin(u * Math.PI) * amp;
    pts.push({ x, y });
  }
  const d = pts.map((p, i) => \`\${i === 0 ? 'M' : 'L'}\${p.x.toFixed(1)},\${p.y.toFixed(1)}\`).join(' ');
  const cur = pts[Math.min(N, Math.round(progress * N))];
  let bars = '';
  for (let b = 0; b < 28; b++) {
    const bh = Math.max(4, (8 + Math.abs(Math.sin(b * 0.5 + t * 4.0)) * 34) * (0.35 + rms * 1.3));
    const bx = padX + (b / 28) * plotW;
    bars += \`<rect x="\${bx.toFixed(1)}" y="\${(H - padY - bh).toFixed(1)}" width="\${Math.max(4, (plotW / 28) * 0.5).toFixed(1)}" height="\${bh.toFixed(1)}" rx="2" fill="\${b / 28 <= progress ? '#D2F87A' : '#38BDF8'}" />\`;
  }

  return \`<svg xmlns="http://www.w3.org/2000/svg" width="\${W}" height="\${H}" viewBox="0 0 \${W} \${H}">
  <rect width="\${W}" height="\${H}" fill="#07090E" />
  <line x1="\${padX}" y1="\${midY}" x2="\${W - padX}" y2="\${midY}" stroke="#1E293B" stroke-width="1.4" />
  <text x="\${padX}" y="\${padY}" font-family="ui-monospace, Menlo, monospace" font-size="20" letter-spacing="4" fill="#D2F87A">FFRAMES // \${esc(preset.toUpperCase())}</text>
  <text x="\${padX}" y="\${padY + 74}" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-weight="800" font-size="\${isPortrait ? 54 : 64}" fill="#F8FAFC">\${title}</text>
  <text x="\${padX}" y="\${padY + 118}" font-family="ui-monospace, Menlo, monospace" font-size="21" letter-spacing="3" fill="#94A3B8">\${subtitle}</text>
  <path d="\${d}" fill="none" stroke="#38BDF8" stroke-width="4.5" />
  <circle cx="\${cur.x.toFixed(1)}" cy="\${cur.y.toFixed(1)}" r="\${(9 + rms * 8).toFixed(1)}" fill="#D2F87A" />
  \${bars}
</svg>\`;
}
`;
}

async function extractAudioRmsSeries(audioPath, fps, totalFrames) {
  const absAudio = path.resolve(audioPath);
  if (!fs.existsSync(absAudio) || !fs.statSync(absAudio).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Audio file not found: ${audioPath}`);
  }
  const ffmpeg = resolveBin('ffmpeg', true);
  const samplesPerFrame = 400;
  const sampleRate = Math.max(4000, Math.round(fps * samplesPerFrame));

  return withSafeTempDir('reels-pcm-rms', async (tmpDir) => {
    const rawPath = path.join(tmpDir, 'mono.s16le');
    await runCmd(
      ffmpeg,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        absAudio,
        '-vn',
        '-ac',
        '1',
        '-ar',
        String(sampleRate),
        '-f',
        's16le',
        rawPath,
      ],
      { timeoutMs: 60_000 },
    );

    const buf = fs.readFileSync(rawPath);
    const totalSamples = Math.floor(buf.length / 2);
    const rawRms = new Float64Array(totalFrames);
    let peakRms = 0.02;

    for (let f = 0; f < totalFrames; f++) {
      const startSample = f * samplesPerFrame;
      const endSample = Math.min(totalSamples, startSample + samplesPerFrame);
      if (startSample >= totalSamples || endSample <= startSample) {
        rawRms[f] = 0;
        continue;
      }
      let sumSq = 0;
      for (let s = startSample; s < endSample; s++) {
        const v = buf.readInt16LE(s * 2) / 32768;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / (endSample - startSample));
      rawRms[f] = rms;
      if (rms > peakRms) peakRms = rms;
    }

    const normalized = new Array(totalFrames);
    for (let f = 0; f < totalFrames; f++) {
      normalized[f] = Number(clamp(rawRms[f] / peakRms, 0, 1).toFixed(4));
    }
    return { series: normalized, peakRms: Number(peakRms.toFixed(4)) };
  });
}

async function encodePngSequenceToMp4({ framesDir, fps, audioPath, outPath, sources }) {
  const ffmpeg = resolveBin('ffmpeg', true);
  const stagedOut = path.join(framesDir, 'encoded-out.mp4');
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-framerate',
    String(fps),
    '-i',
    path.join(framesDir, 'frame-%06d.png'),
  ];

  if (audioPath) {
    args.push(
      '-i',
      path.resolve(audioPath),
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-shortest',
    );
  } else {
    args.push('-an');
  }

  args.push(
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '18',
    '-preset',
    'veryfast',
    '-movflags',
    '+faststart',
    stagedOut,
  );

  await runCmd(ffmpeg, args, { timeoutMs: 180_000 });
  return publishStagedFile(stagedOut, outPath, { sources });
}

// ============================================================================
// 3. CODE-VIDEO (Deterministic film.html + MOTION.md + Word-Level Cue Anchors)
// ============================================================================

function normalizeCueText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function extractTimedWordsFromTranscript(transcript) {
  if (!transcript || typeof transcript !== 'object') return [];
  const timedWords = [];

  if (Array.isArray(transcript.words)) {
    for (const w of transcript.words) {
      const txt = String(w.word ?? w.text ?? '').trim();
      const start = Number(w.start ?? w.start_sec ?? 0);
      const end = Number(w.end ?? w.end_sec ?? start + 0.2);
      if (txt && Number.isFinite(start)) {
        timedWords.push({ word: txt, norm: normalizeCueText(txt), start, end });
      }
    }
    if (timedWords.length > 0) return timedWords;
  }

  const segments = Array.isArray(transcript.segments)
    ? transcript.segments
    : Array.isArray(transcript.cues)
      ? transcript.cues
      : [];

  for (const seg of segments) {
    if (Array.isArray(seg.words) && seg.words.length > 0) {
      for (const w of seg.words) {
        const txt = String(w.word ?? w.text ?? '').trim();
        const start = Number(w.start ?? seg.start ?? 0);
        const end = Number(w.end ?? start + 0.2);
        if (txt && Number.isFinite(start)) {
          timedWords.push({ word: txt, norm: normalizeCueText(txt), start, end });
        }
      }
      continue;
    }

    const segText = String(seg.text ?? '').trim();
    const segStart = Number(seg.start ?? 0);
    const segEnd = Math.max(segStart + 0.1, Number(seg.end ?? segStart + 1.5));
    if (!segText) continue;
    const rawTokens = segText.split(/\s+/).filter(Boolean);
    const totalChars = Math.max(1, rawTokens.reduce((acc, tk) => acc + tk.length, 0));
    let charAcc = 0;
    for (const tk of rawTokens) {
      const wStart = segStart + (charAcc / totalChars) * (segEnd - segStart);
      charAcc += tk.length;
      const wEnd = segStart + (charAcc / totalChars) * (segEnd - segStart);
      timedWords.push({
        word: tk,
        norm: normalizeCueText(tk),
        start: Number(wStart.toFixed(3)),
        end: Number(wEnd.toFixed(3)),
      });
    }
  }

  return timedWords.filter((w) => w.norm.length > 0);
}

export function resolveTranscriptAnchors(anchors = [], transcript = null, totalDuration = 8) {
  const words = extractTimedWordsFromTranscript(transcript);
  return anchors.map((anchor, idx) => {
    const fallbackSec = clamp(Number(anchor.fallback_sec ?? idx * 1.5), 0, Math.max(0.1, totalDuration));
    const phrase = String(anchor.anchor_phrase ?? '').trim();
    const phraseTokens = normalizeCueText(phrase).split(/\s+/).filter(Boolean);

    if (phraseTokens.length === 0 || words.length === 0) {
      return {
        ...anchor,
        matched: false,
        resolved_sec: Number(fallbackSec.toFixed(3)),
        fallback_sec: Number(fallbackSec.toFixed(3)),
        matched_text: null,
      };
    }

    const k = phraseTokens.length;
    for (let i = 0; i <= words.length - k; i++) {
      let ok = true;
      for (let j = 0; j < k; j++) {
        const wNorm = words[i + j].norm;
        const pNorm = phraseTokens[j];
        if (wNorm !== pNorm && !wNorm.includes(pNorm)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        return {
          ...anchor,
          matched: true,
          resolved_sec: Number(clamp(words[i].start, 0, totalDuration).toFixed(3)),
          fallback_sec: Number(fallbackSec.toFixed(3)),
          matched_text: words.slice(i, i + k).map((w) => w.word).join(' '),
        };
      }
    }

    return {
      ...anchor,
      matched: false,
      resolved_sec: Number(fallbackSec.toFixed(3)),
      fallback_sec: Number(fallbackSec.toFixed(3)),
      matched_text: null,
    };
  });
}

function buildCodeFilmHtml({ width, height, duration, title, subtitle, morphPlan, anchors }) {
  const payload = safeJsonForHtml({ width, height, duration, title, subtitle, morphPlan, anchors });
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${width}, height=${height}" />
  <title>${escXml(title)} — Code-Cinema</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: ${width}px; height: ${height}px; background: #080B12; color: #F8FAFC; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
    section.track { position: absolute; inset: 0; pointer-events: none; }
    .header { position: absolute; left: 84px; right: 84px; top: 72px; display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid rgba(148,163,184,0.18); padding-bottom: 22px; }
    #headline { font-size: 46px; font-weight: 800; letter-spacing: -0.03em; color: #F8FAFC; }
    #badge { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 20px; letter-spacing: 0.16em; color: #38BDF8; text-transform: uppercase; }
    #subhead { position: absolute; left: 84px; bottom: 64px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 21px; color: #94A3B8; }
    #code-stage { position: absolute; left: 84px; right: 84px; top: 184px; bottom: 132px; }
  </style>
</head>
<body>
  <section class="track" id="track-header">
    <div class="header">
      <h1 id="headline">${escXml(title)}</h1>
      <span id="badge">CODE-CINEMA // MAGIC-MOVE</span>
    </div>
  </section>
  <section class="track" id="track-code">
    <svg id="code-stage" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width - 168} ${height - 316}"></svg>
  </section>
  <section class="track" id="track-footer">
    <div id="subhead">${escXml(subtitle)}</div>
  </section>
  <script>
    const DATA = ${payload};
    function applyDomOverrides(overrides) {
      if (!Array.isArray(overrides)) return { fade: [0, 0] };
      let clipFade = [0, 0];
      for (const entry of overrides) {
        if (!entry || typeof entry !== 'object') continue;
        if (!entry.at && Array.isArray(entry.fade)) {
          clipFade = [Number(entry.fade[0]) || 0, Number(entry.fade[1]) || 0];
          continue;
        }
        if (typeof entry.at === 'string') {
          const el = document.querySelector(entry.at);
          if (!el) continue;
          if (typeof entry.text === 'string') el.textContent = entry.text;
          if (entry.style && typeof entry.style === 'object') {
            for (const [k, v] of Object.entries(entry.style)) el.style[k] = String(v);
          }
          const tx = Array.isArray(entry.t) ? Number(entry.t[0]) || 0 : 0;
          const ty = Array.isArray(entry.t) ? Number(entry.t[1]) || 0 : 0;
          const sc = entry.s !== undefined ? Number(entry.s) || 1 : 1;
          const rot = entry.r !== undefined ? Number(entry.r) || 0 : 0;
          el.style.transform = \`translate(\${tx}px, \${ty}px) scale(\${sc}) rotate(\${rot}deg)\`;
        }
      }
      return { fade: clipFade };
    }

    window.film = {
      duration: DATA.duration,
      width: DATA.width,
      height: DATA.height,
      frameReadsOverrides: true,
      ready: Promise.resolve(true),
      frame(t) {
        const overrides = window.__FILM_OVERRIDES__ || [];
        const anchors = window.__FILM_ANCHORS__ || DATA.anchors || [];
        const { fade } = applyDomOverrides(overrides);
        const morphAnchor = anchors.find((a) => a.event === 'morph') || { resolved_sec: DATA.duration * 0.28 };
        const startSec = Number(morphAnchor.resolved_sec ?? morphAnchor.fallback_sec ?? 1.5);
        const rawP = Math.max(0, Math.min(1, (t - startSec) / Math.max(0.4, DATA.duration * 0.36)));
        const p = rawP < 0.5 ? 4 * rawP * rawP * rawP : 1 - Math.pow(-2 * rawP + 2, 3) / 2;

        const svg = document.getElementById('code-stage');
        const fontSize = DATA.height > DATA.width ? 25 : 28;
        const charW = fontSize * 0.61;
        const lineH = Math.round(fontSize * 1.62);
        const parts = [];
        for (const tr of DATA.morphPlan.transitions) {
          if (tr.action === 'exit') {
            const op = Math.max(0, 1 - p * 2);
            if (op > 0.01) parts.push(\`<text x="\${(24 + tr.fromCol * charW).toFixed(1)}" y="\${(44 + tr.fromLine * lineH).toFixed(1)}" font-family="ui-monospace, Menlo, monospace" font-size="\${fontSize}" fill="#F43F5E" opacity="\${op.toFixed(3)}">\${tr.text.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</text>\`);
          } else if (tr.action === 'enter') {
            const op = Math.max(0, Math.min(1, (p - 0.38) * 1.8));
            if (op > 0.01) parts.push(\`<text x="\${(24 + tr.toCol * charW).toFixed(1)}" y="\${(44 + tr.toLine * lineH).toFixed(1)}" font-family="ui-monospace, Menlo, monospace" font-size="\${fontSize}" fill="\${tr.color}" opacity="\${op.toFixed(3)}">\${tr.text.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</text>\`);
          } else {
            const cx = 24 + (tr.fromCol + (tr.toCol - tr.fromCol) * p) * charW;
            const cy = 44 + (tr.fromLine + (tr.toLine - tr.fromLine) * p) * lineH;
            parts.push(\`<text x="\${cx.toFixed(1)}" y="\${cy.toFixed(1)}" font-family="ui-monospace, Menlo, monospace" font-size="\${fontSize}" fill="\${tr.color}">\${tr.text.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</text>\`);
          }
        }
        svg.innerHTML = parts.join('');

        let masterOp = 1;
        if (fade[0] > 0 && t < fade[0]) masterOp *= Math.max(0, t / fade[0]);
        if (fade[1] > 0 && t > DATA.duration - fade[1]) masterOp *= Math.max(0, (DATA.duration - t) / fade[1]);
        document.body.style.opacity = masterOp.toFixed(3);
      }
    };

    window.DURATION = window.film.duration;
    window.seek = (t) => window.film.frame(t);

    if (!window.filmHost) {
      const t0 = performance.now();
      const loop = () => {
        const elapsed = ((performance.now() - t0) / 1000) % window.film.duration;
        window.film.frame(elapsed);
        requestAnimationFrame(loop);
      };
      Promise.resolve(window.film.ready).then(loop);
    }
  </script>
</body>
</html>
`;
}

function buildMotionSpecMarkdown({ title, aspect, duration }) {
  return `# ${title} — MOTION.md

Version: 0.1.0
Protocol: Deterministic film.html + MOTION.md Creative Spec + Keyed Token Morph
Format: ${aspect} · Deterministic Frame Clock

## Keep
- Pure dark optical stage (\`#080B12\`) with zero cluttered chrome boxes.
- Two-phase LCS keyed token morphing (\`exit\` -> \`move\` cubic-bezier -> \`enter\` emerald diff spotlight).
- Non-destructive \`overrides.json\` layer so typography, accent color, scale, and fades remain editable without touching \`film.html\`.

## Replace
- \`#headline\`: Primary architectural claim (<= 48 characters).
- \`#subhead\`: Callout or benchmark evidence line.
- \`morph.json\`: Token transition plan computed via \`reels code-video morph-plan\`.
- \`anchors.json\`: Word-level cue phrases resolved automatically from \`--transcript asr.json\`.

## Timing
- \`0.00s – anchor[intro]\`: Hold legacy implementation & highlight fragile lines.
- \`anchor[morph] – +2.40s\`: Execute smooth token-level position morphing.
- \`anchor[payoff] – ${Number(duration).toFixed(2)}s\`: Hold refactored architecture with emerald spotlight & metric callout.

## Materials & Sound
- Optional voiceover (\`--audio vo.wav\`) + ASR word timestamps (\`--transcript asr.json\`).
- Audio loudness target: \`-14 LUFS\`, true peak \`<= -1.5 dBTP\`.

## Review
- Confirm \`film.html\` SHA-256 hash remains unchanged after \`reels code-video render\` with \`--overrides\`.
- Confirm every matched \`anchor_phrase\` resolves to exact spoken timestamp.
`;
}

function renderCodeVideoFrameSvg({ width, height, t, duration, baseTitle, baseSubtitle, morphPlan, resolvedAnchors, overrides }) {
  const isPortrait = height > width;
  const padX = Math.round(width * 0.075);
  const padY = Math.round(height * 0.08);

  let headlineText = baseTitle || 'Keyed Token Magic-Move';
  let headlineColor = '#F8FAFC';
  let headlineDx = 0;
  let headlineDy = 0;
  let headlineScale = 1;

  let badgeText = 'CODE-CINEMA // MAGIC-MOVE';
  let badgeColor = '#38BDF8';

  let subheadText = baseSubtitle || 'Word-level cue anchored · Non-destructive overrides';
  let subheadColor = '#94A3B8';
  let fadeIn = 0;
  let fadeOut = 0;

  if (Array.isArray(overrides)) {
    for (const entry of overrides) {
      if (!entry || typeof entry !== 'object') continue;
      if (!entry.at && Array.isArray(entry.fade)) {
        fadeIn = Math.max(0, Number(entry.fade[0]) || 0);
        fadeOut = Math.max(0, Number(entry.fade[1]) || 0);
        continue;
      }
      if (entry.at === '#headline') {
        if (typeof entry.text === 'string') headlineText = entry.text;
        if (entry.style?.color) headlineColor = safeColor(entry.style.color, headlineColor);
        if (Array.isArray(entry.t)) {
          headlineDx = Number(entry.t[0]) || 0;
          headlineDy = Number(entry.t[1]) || 0;
        }
        if (entry.s !== undefined) headlineScale = clamp(Number(entry.s) || 1, 0.3, 3);
      } else if (entry.at === '#badge') {
        if (typeof entry.text === 'string') badgeText = entry.text;
        if (entry.style?.color) badgeColor = safeColor(entry.style.color, badgeColor);
      } else if (entry.at === '#subhead') {
        if (typeof entry.text === 'string') subheadText = entry.text;
        if (entry.style?.color) subheadColor = safeColor(entry.style.color, subheadColor);
      }
    }
  }

  const morphAnchor = resolvedAnchors.find((a) => a.event === 'morph') || resolvedAnchors[0] || { resolved_sec: duration * 0.25 };
  const payoffAnchor = resolvedAnchors.find((a) => a.event === 'payoff');
  const morphStart = Number(morphAnchor.resolved_sec ?? duration * 0.25);
  const morphSpan = Math.max(0.45, Math.min(2.4, duration * 0.38));
  const morphP = easeInOutCubic(clamp((t - morphStart) / morphSpan, 0, 1));

  const activeCallout =
    payoffAnchor && t >= Number(payoffAnchor.resolved_sec) && payoffAnchor.callout
      ? String(payoffAnchor.callout)
      : morphAnchor.callout && t >= morphStart
        ? String(morphAnchor.callout)
        : subheadText;

  let masterOpacity = 1;
  if (fadeIn > 0 && t < fadeIn) masterOpacity *= clamp(t / fadeIn, 0, 1);
  if (fadeOut > 0 && t > duration - fadeOut) masterOpacity *= clamp((duration - t) / fadeOut, 0, 1);

  const fontSize = isPortrait ? 24 : 28;
  const charW = fontSize * 0.61;
  const lineH = Math.round(fontSize * 1.62);
  const codeX = padX + 48;
  const codeY = padY + (isPortrait ? 180 : 145);

  const highlightLines =
    morphP > 0.45
      ? morphPlan.changed_lines?.added_after_lines || []
      : morphPlan.changed_lines?.removed_before_lines || [];
  const hlColor = morphP > 0.45 ? '#10B981' : '#F43F5E';

  let spotlights = '';
  for (const ln of highlightLines) {
    const ly = codeY + (ln - 1) * lineH - fontSize * 0.82;
    spotlights += `<rect x="${padX}" y="${ly.toFixed(1)}" width="${width - padX * 2}" height="${lineH - 4}" rx="6" fill="${hlColor}" fill-opacity="0.14" />
    <rect x="${padX}" y="${ly.toFixed(1)}" width="4" height="${lineH - 4}" fill="${hlColor}" />`;
  }

  let tokensSvg = '';
  for (const tr of morphPlan.transitions || []) {
    if (tr.action === 'exit') {
      const op = clamp(1 - morphP * 2.05, 0, 1);
      if (op <= 0.01) continue;
      const x = codeX + tr.fromCol * charW;
      const y = codeY + tr.fromLine * lineH - (1 - op) * 10;
      tokensSvg += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fontSize}" fill="#F43F5E" opacity="${op.toFixed(3)}">${escXml(tr.text)}</text>`;
    } else if (tr.action === 'enter') {
      const op = clamp((morphP - 0.36) * 1.85, 0, 1);
      if (op <= 0.01) continue;
      const x = codeX + tr.toCol * charW;
      const y = codeY + tr.toLine * lineH + (1 - op) * 12;
      tokensSvg += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fontSize}" fill="${safeColor(tr.color, '#E6EDF3')}" opacity="${op.toFixed(3)}">${escXml(tr.text)}</text>`;
    } else {
      const col = tr.fromCol + (tr.toCol - tr.fromCol) * morphP;
      const line = tr.fromLine + (tr.toLine - tr.fromLine) * morphP;
      const x = codeX + col * charW;
      const y = codeY + line * lineH;
      tokensSvg += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fontSize}" fill="${safeColor(tr.color, '#E6EDF3')}">${escXml(tr.text)}</text>`;
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#080B12" />
  <g opacity="${masterOpacity.toFixed(3)}">
    <line x1="${padX}" y1="${padY + 58}" x2="${width - padX}" y2="${padY + 58}" stroke="#1E293B" stroke-width="1.5" />
    <g transform="translate(${(padX + headlineDx).toFixed(1)} ${(padY + 32 + headlineDy).toFixed(1)}) scale(${headlineScale.toFixed(3)})">
      <text x="0" y="0" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-weight="800" font-size="${isPortrait ? 38 : 44}" fill="${headlineColor}">${escXml(headlineText)}</text>
    </g>
    <text x="${width - padX}" y="${padY + 32}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="20" letter-spacing="3" fill="${badgeColor}">${escXml(badgeText)}</text>
    ${spotlights}
    ${tokensSvg}
    <line x1="${padX}" y1="${height - padY - 28}" x2="${padX + Math.round((width - padX * 2) * clamp(t / Math.max(0.1, duration), 0, 1))}" y2="${height - padY - 28}" stroke="${badgeColor}" stroke-width="3" />
    <text x="${padX}" y="${height - padY + 8}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="21" fill="${subheadColor}">${escXml(activeCallout)}</text>
  </g>
</svg>`;
}

// ============================================================================
// 4. CODE-CARD ENGINE (6 Viral X / Technical PNG Card Templates via SVG+rsvg)
// ============================================================================

export const CODE_CARD_TEMPLATES = Object.freeze([
  {
    id: 'code-snap',
    name: 'macOS Ray.so / Chalk.ist Code Snap',
    default_size: '1600x1000',
    description: 'Deep-shadow macOS glass window with real syntax highlighting, highlighted focus lines, and language badge.',
  },
  {
    id: 'visualize-value',
    name: 'Jack Butcher Minimalist Geometric Diagram',
    default_size: '1600x1000',
    variants: ['signal-vs-noise', 'compound-loop', 'leverage-split', 'monolith-vs-modular'],
    description: 'High-contrast deep black & warm cream conceptual diagrams (4 built-in variants).',
  },
  {
    id: 'bento-grid',
    name: 'Apple Keynote 5-Cell Bento Architecture Grid',
    default_size: '1600x1000',
    description: '5-cell executive Bento layout: Hero metric + SVG growth sparkline + 3 architecture capability cells + author handle.',
  },
  {
    id: 'git-diff',
    name: 'Fragile vs Hardened Dual Git Diff Card',
    default_size: '1600x1000',
    description: 'Side-by-side red BEFORE (Fragile) vs emerald AFTER (Hardened) syntax-highlighted diff comparison.',
  },
  {
    id: 'arch-flow',
    name: 'Glowing Vector Pipeline Architecture Flow',
    default_size: '1600x1000',
    description: 'Vector node pipeline with glowing Bezier connectors, latency/throughput pills, and summary metrics bar.',
  },
  {
    id: 'x-carousel',
    name: 'X Mobile 4:5 Multi-Slide Carousel (1080x1350)',
    default_size: '1080x1350',
    description: 'Renders a cohesive 3-to-6 slide 1080x1350 (4:5) mobile carousel deck with progress rail and page numbering.',
  },
]);

function renderHighlightedLinesSvg(code, { x, y, width, fontSize = 24, highlightSet = new Set(), prefixMode = null }) {
  const lex = tokenizeCode(code);
  const lineH = Math.round(fontSize * 1.62);
  const charW = fontSize * 0.605;
  let out = '';

  for (let ln = 0; ln < lex.lines.length; ln++) {
    const lineNum = ln + 1;
    const ly = y + ln * lineH;
    const rawLine = lex.lines[ln];
    const isHl = highlightSet.has(lineNum);
    const isMinus = prefixMode === 'diff' && rawLine.trimStart().startsWith('-');
    const isPlus = prefixMode === 'diff' && rawLine.trimStart().startsWith('+');

    if (isHl || isMinus || isPlus) {
      const fill = isMinus ? '#F43F5E' : isPlus ? '#10B981' : '#38BDF8';
      out += `<rect x="${x - 20}" y="${(ly - fontSize * 0.82).toFixed(1)}" width="${width}" height="${lineH - 2}" rx="6" fill="${fill}" fill-opacity="0.16" />`;
      out += `<rect x="${x - 20}" y="${(ly - fontSize * 0.82).toFixed(1)}" width="4" height="${lineH - 2}" fill="${fill}" />`;
    }

    out += `<text x="${x + 12}" y="${ly}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${Math.round(fontSize * 0.82)}" fill="#475569">${lineNum}</text>`;
  }

  for (const tok of lex.tokens) {
    const tx = x + 36 + tok.col * charW;
    const ty = y + tok.line * lineH;
    out += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fontSize}" fill="${tok.color}">${escXml(tok.text)}</text>`;
  }

  return { svg: out, lineCount: lex.lines.length, totalHeight: lex.lines.length * lineH };
}

function buildCodeCardSvg(templateId, opts = {}) {
  const W = Number(opts.width) || (templateId === 'x-carousel' ? 1080 : 1600);
  const H = Number(opts.height) || (templateId === 'x-carousel' ? 1350 : 1000);

  if (templateId === 'code-snap') {
    const code =
      opts.code ||
      `export async function renderZeroBrowser(spec, audioPcm) {
  const rms = computeFrameRms(audioPcm, spec.fps);
  return runPool(spec.frames, 4, (frame) =>
    rsvgConvert(renderFrame({ ...spec, frame, audioRms: rms[frame] }))
  );
}`;
    const langBadge = String(opts.lang || 'TS').toUpperCase();
    const fileTitle = opts.title || 'engine/modules/code-cinema.mjs';
    const author = opts.author || '@AgentSea · Reels Studio v4.1';
    const hlSet = new Set(
      String(opts.highlight || '2,4')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0),
    );

    const winX = 104;
    const winY = 96;
    const winW = W - 208;
    const winH = H - 192;
    const rendered = renderHighlightedLinesSvg(code, {
      x: winX + 54,
      y: winY + 132,
      width: winW - 72,
      fontSize: 26,
      highlightSet: hlSet,
    });

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="csBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B1120" />
      <stop offset="50%" stop-color="#111827" />
      <stop offset="100%" stop-color="#1E1B4B" />
    </linearGradient>
    <filter id="csShadow" x="-10%" y="-10%" width="120%" height="125%">
      <feDropShadow dx="0" dy="28" stdDeviation="28" flood-color="#000000" flood-opacity="0.65" />
    </filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#csBg)" />
  <circle cx="${W * 0.82}" cy="${H * 0.18}" r="260" fill="#38BDF8" fill-opacity="0.08" />
  <circle cx="${W * 0.18}" cy="${H * 0.85}" r="240" fill="#A855F7" fill-opacity="0.08" />
  <rect x="${winX}" y="${winY}" width="${winW}" height="${winH}" rx="24" fill="#090D16" stroke="#334155" stroke-width="1.5" filter="url(#csShadow)" />
  <circle cx="${winX + 38}" cy="${winY + 38}" r="8" fill="#FB7185" />
  <circle cx="${winX + 64}" cy="${winY + 38}" r="8" fill="#FBBF24" />
  <circle cx="${winX + 90}" cy="${winY + 38}" r="8" fill="#34D399" />
  <text x="${W / 2}" y="${winY + 45}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="20" fill="#94A3B8">${escXml(fileTitle)}</text>
  <rect x="${winX + winW - 116}" y="${winY + 20}" width="84" height="36" rx="10" fill="#1E293B" />
  <text x="${winX + winW - 74}" y="${winY + 45}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700" font-size="18" fill="#38BDF8">${escXml(langBadge)}</text>
  <line x1="${winX}" y1="${winY + 74}" x2="${winX + winW}" y2="${winY + 74}" stroke="#1E293B" stroke-width="1.2" />
  ${rendered.svg}
  <text x="${winX + 36}" y="${winY + winH - 28}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" fill="#64748B">${escXml(author)}</text>
</svg>`;
  }

  if (templateId === 'visualize-value') {
    const variant = String(opts.variant || 'signal-vs-noise').trim();
    const validVariants = new Set(['signal-vs-noise', 'compound-loop', 'leverage-split', 'monolith-vs-modular']);
    if (!validVariants.has(variant)) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Unknown visualize-value variant "${variant}". Choose signal-vs-noise, compound-loop, leverage-split, or monolith-vs-modular.`,
      );
    }
    const title = escXml(opts.title || 'ELIMINATE NOISE. AMPLIFY SIGNAL.');
    const subtitle = escXml(opts.subtitle || `VISUALIZE VALUE // ${variant.toUpperCase()}`);
    const cx = W / 2;
    const cy = H * 0.44;
    let diagram = '';

    if (variant === 'signal-vs-noise') {
      let tangles = '';
      for (let i = 0; i < 14; i++) {
        const ang1 = i * 0.9;
        const ang2 = i * 2.1 + 1.3;
        const x1 = W * 0.28 + Math.cos(ang1) * 140;
        const y1 = cy + Math.sin(ang1) * 140;
        const x2 = W * 0.28 + Math.cos(ang2) * 140;
        const y2 = cy + Math.sin(ang2) * 140;
        tangles += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#71717A" stroke-width="1.8" stroke-opacity="0.6" />`;
      }
      diagram = `${tangles}
      <text x="${W * 0.28}" y="${cy + 205}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="20" letter-spacing="4" fill="#71717A">NOISE</text>
      <line x1="${cx}" y1="${cy - 170}" x2="${cx}" y2="${cy + 170}" stroke="#27272A" stroke-width="1.5" stroke-dasharray="6 10" />
      <line x1="${W * 0.58}" y1="${cy}" x2="${W * 0.84}" y2="${cy}" stroke="#FF5533" stroke-width="5" />
      <polygon points="${W * 0.84 + 18},${cy} ${W * 0.84 - 14},${cy - 16} ${W * 0.84 - 14},${cy + 16}" fill="#FF5533" />
      <circle cx="${W * 0.58}" cy="${cy}" r="8" fill="#F5F2EB" />
      <text x="${W * 0.71}" y="${cy + 205}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="20" letter-spacing="4" fill="#F5F2EB">SIGNAL</text>`;
    } else if (variant === 'compound-loop') {
      for (let k = 1; k <= 5; k++) {
        const r = k * 38;
        diagram += `<circle cx="${cx - (5 - k) * 24}" cy="${cy}" r="${r}" fill="none" stroke="${k === 5 ? '#FF5533' : '#F5F2EB'}" stroke-width="${k === 5 ? 3.5 : 1.6}" stroke-opacity="${0.22 + k * 0.15}" />`;
      }
      diagram += `<circle cx="${cx + 190}" cy="${cy}" r="12" fill="#FF5533" />`;
    } else if (variant === 'leverage-split') {
      diagram = `<line x1="${cx - 340}" y1="${cy + 55}" x2="${cx + 340}" y2="${cy - 65}" stroke="#F5F2EB" stroke-width="4" />
      <polygon points="${cx - 170},${cy + 28} ${cx - 200},${cy + 92} ${cx - 140},${cy + 92}" fill="none" stroke="#F5F2EB" stroke-width="2.5" />
      <circle cx="${cx - 320}" cy="${cy + 28}" r="18" fill="#F5F2EB" />
      <circle cx="${cx + 315}" cy="${cy - 135}" r="68" fill="#FF5533" />
      <text x="${cx - 320}" y="${cy + 135}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="18" fill="#A1A1AA">1X INPUT</text>
      <text x="${cx + 315}" y="${cy + 135}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="18" fill="#FF5533">100X OUTPUT</text>`;
    } else {
      diagram = `<rect x="${W * 0.18}" y="${cy - 120}" width="240" height="240" fill="none" stroke="#71717A" stroke-width="2.5" />
      <text x="${W * 0.18 + 120}" y="${cy + 175}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="19" letter-spacing="3" fill="#71717A">MONOLITH</text>`;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const bx = W * 0.62 + c * 92;
          const by = cy - 120 + r * 92;
          diagram += `<rect x="${bx}" y="${by}" width="64" height="64" rx="10" fill="none" stroke="${r === 1 && c === 1 ? '#FF5533' : '#F5F2EB'}" stroke-width="2.4" />`;
        }
      }
      diagram += `<text x="${W * 0.62 + 124}" y="${cy + 195}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="19" letter-spacing="3" fill="#F5F2EB">MODULAR</text>`;
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#060608" />
  <rect x="48" y="48" width="${W - 96}" height="${H - 96}" fill="none" stroke="#18181B" stroke-width="1.5" />
  ${diagram}
  <text x="${cx}" y="${H - 175}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="56" fill="#F5F2EB">${title}</text>
  <text x="${cx}" y="${H - 115}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="20" letter-spacing="5" fill="#71717A">${subtitle}</text>
</svg>`;
  }

  if (templateId === 'bento-grid') {
    const data = opts.data || {};
    const heroMetric = escXml(data.hero_metric || opts.metric || '30×');
    const heroLabel = escXml(data.hero_label || opts.title || 'Faster Zero-Chromium SVG Pipeline');
    const subLabel = escXml(data.subtitle || opts.subtitle || 'Native Vector Frame Engine · 0 Runtime npm Dependencies');
    const author = escXml(data.author || opts.author || '@AgentSea · Reels Studio v4.1');
    const cells = Array.isArray(data.cells) && data.cells.length >= 3
      ? data.cells.slice(0, 3)
      : [
          { tag: 'ENGINE 01', metric: '0.18s', title: 'Code-to-Image PNG', desc: 'librsvg + HarfBuzz vector shaping' },
          { tag: 'ENGINE 02', metric: 'LCS 2-Pass', title: 'Token Magic-Move', desc: 'Smooth line/col trajectory morphing' },
          { tag: 'ENGINE 03', metric: '12 Graphs', title: 'Viral FFmpeg FX', desc: 'Halation, zoompan & mathematical xfade' },
        ];

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.35" />
      <stop offset="100%" stop-color="#38BDF8" stop-opacity="0.0" />
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="#070A12" />
  <!-- Cell 1: Hero Metric -->
  <rect x="72" y="72" width="700" height="440" rx="28" fill="#0E1424" stroke="#1E293B" stroke-width="1.5" />
  <text x="120" y="138" font-family="ui-monospace, Menlo, monospace" font-size="19" letter-spacing="4" fill="#38BDF8">BENCHMARK // THROUGHPUT</text>
  <text x="120" y="330" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-weight="900" font-size="168" letter-spacing="-6" fill="#F8FAFC">${heroMetric}</text>
  <text x="120" y="408" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-weight="700" font-size="30" fill="#E2E8F0">${heroLabel}</text>
  <text x="120" y="454" font-family="ui-monospace, Menlo, monospace" font-size="18" fill="#64748B">${subLabel}</text>

  <!-- Cell 2: Sparkline Telemetry -->
  <rect x="804" y="72" width="724" height="440" rx="28" fill="#0E1424" stroke="#1E293B" stroke-width="1.5" />
  <text x="852" y="138" font-family="ui-monospace, Menlo, monospace" font-size="19" letter-spacing="4" fill="#10B981">FRAME VELOCITY // FPS SCALING</text>
  <path d="M852 430 C960 418, 1040 375, 1150 310 C1250 250, 1340 185, 1476 156 L1476 456 L852 456 Z" fill="url(#sparkFill)" />
  <path d="M852 430 C960 418, 1040 375, 1150 310 C1250 250, 1340 185, 1476 156" fill="none" stroke="#38BDF8" stroke-width="4.5" />
  <circle cx="1476" cy="156" r="10" fill="#D2F87A" />
  <text x="1476" y="128" text-anchor="end" font-family="ui-monospace, Menlo, monospace" font-weight="700" font-size="22" fill="#D2F87A">PEAK EFFICIENCY</text>

  <!-- Cells 3, 4, 5 -->
  ${cells
    .map((c, idx) => {
      const cx = 72 + idx * 492;
      return `<rect x="${cx}" y="544" width="468" height="330" rx="26" fill="#0E1424" stroke="#1E293B" stroke-width="1.5" />
  <text x="${cx + 40}" y="604" font-family="ui-monospace, Menlo, monospace" font-size="17" letter-spacing="3" fill="#94A3B8">${escXml(c.tag)}</text>
  <text x="${cx + 40}" y="692" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-weight="800" font-size="56" fill="#38BDF8">${escXml(c.metric)}</text>
  <text x="${cx + 40}" y="758" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-weight="700" font-size="28" fill="#F8FAFC">${escXml(c.title)}</text>
  <text x="${cx + 40}" y="804" font-family="ui-monospace, Menlo, monospace" font-size="18" fill="#64748B">${escXml(c.desc)}</text>`;
    })
    .join('\n  ')}

  <text x="${W - 72}" y="${H - 36}" text-anchor="end" font-family="ui-monospace, Menlo, monospace" font-size="19" fill="#64748B">${author}</text>
</svg>`;
  }

  if (templateId === 'git-diff') {
    const beforeCode =
      opts.before ||
      `- const cmd = \`ffmpeg -i \${userInput} out.mp4\`;
- child_process.execSync(cmd);
- fs.writeFileSync(srcPath, data);`;
    const afterCode =
      opts.after ||
      `+ guardNotOverwriteSource(outPath, [srcPath]);
+ await runCmd('ffmpeg', ['-i', srcPath, stagedOut]);
+ publishStagedFile(stagedOut, outPath, { sources });`;
    const title = escXml(opts.title || 'Pipeline Hardening: Fragile Shell vs Atomic Publish');

    const colW = Math.floor((W - 180) / 2);
    const leftCode = renderHighlightedLinesSvg(beforeCode, {
      x: 96,
      y: 268,
      width: colW - 44,
      fontSize: 22,
      prefixMode: 'diff',
    });
    const rightCode = renderHighlightedLinesSvg(afterCode, {
      x: 120 + colW + 24,
      y: 268,
      width: colW - 44,
      fontSize: 22,
      prefixMode: 'diff',
    });

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#07090F" />
  <text x="72" y="96" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-weight="800" font-size="40" fill="#F8FAFC">${title}</text>
  <!-- Left: BEFORE (Fragile) -->
  <rect x="72" y="144" width="${colW}" height="${H - 220}" rx="22" fill="#120B10" stroke="#F43F5E" stroke-opacity="0.55" stroke-width="1.8" />
  <rect x="96" y="168" width="210" height="38" rx="10" fill="#F43F5E" fill-opacity="0.2" />
  <text x="201" y="194" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-weight="700" font-size="18" fill="#FB7185">BEFORE (Fragile)</text>
  ${leftCode.svg}
  <!-- Right: AFTER (Hardened) -->
  <rect x="${108 + colW}" y="144" width="${colW}" height="${H - 220}" rx="22" fill="#081512" stroke="#10B981" stroke-opacity="0.65" stroke-width="1.8" />
  <rect x="${132 + colW}" y="168" width="220" height="38" rx="10" fill="#10B981" fill-opacity="0.2" />
  <text x="${242 + colW}" y="194" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-weight="700" font-size="18" fill="#34D399">AFTER (Hardened)</text>
  ${rightCode.svg}
</svg>`;
  }

  if (templateId === 'arch-flow') {
    const data = opts.data || {};
    const title = escXml(data.title || opts.title || 'Zero-Chromium Code-Cinema Pipeline');
    const subtitle = escXml(data.subtitle || opts.subtitle || 'DETERMINISTIC VECTOR & AUDIO-REACTIVE ARCHITECTURE');
    const nodes = Array.isArray(data.nodes) && data.nodes.length >= 3
      ? data.nodes.slice(0, 4)
      : [
          { step: '01 · INPUT', name: 'Code + ASR Cues', metric: 'Token LCS + Anchors', color: '#38BDF8' },
          { step: '02 · VECTOR', name: 'fframes SVG AST', metric: 'Pure Function f(t)', color: '#A855F7' },
          { step: '03 · RASTER', name: 'rsvg Worker Pool', metric: '4x Parallel Cairo', color: '#D2F87A' },
          { step: '04 · MASTER', name: 'FFmpeg libx264', metric: '-14 LUFS · CRF 18', color: '#10B981' },
        ];

    const count = nodes.length;
    const cardW = 310;
    const gap = Math.floor((W - 144 - count * cardW) / Math.max(1, count - 1));
    const cy = 470;

    let connectors = '';
    let cards = '';
    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      const nx = 72 + i * (cardW + gap);
      const col = safeColor(n.color, '#38BDF8');
      if (i < count - 1) {
        const x1 = nx + cardW;
        const x2 = nx + cardW + gap;
        const mx = (x1 + x2) / 2;
        connectors += `<path d="M${x1} ${cy} C${mx} ${cy - 36}, ${mx} ${cy + 36}, ${x2} ${cy}" fill="none" stroke="${col}" stroke-width="3.2" />
        <circle cx="${mx}" cy="${cy}" r="6" fill="${col}" />`;
      }
      cards += `<rect x="${nx}" y="${cy - 130}" width="${cardW}" height="260" rx="24" fill="#0D1322" stroke="${col}" stroke-opacity="0.7" stroke-width="2" />
      <text x="${nx + 30}" y="${cy - 74}" font-family="ui-monospace, Menlo, monospace" font-size="17" letter-spacing="3" fill="${col}">${escXml(n.step)}</text>
      <text x="${nx + 30}" y="${cy - 8}" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-weight="800" font-size="30" fill="#F8FAFC">${escXml(n.name)}</text>
      <rect x="${nx + 30}" y="${cy + 36}" width="${cardW - 60}" height="46" rx="12" fill="#162033" />
      <text x="${nx + 46}" y="${cy + 66}" font-family="ui-monospace, Menlo, monospace" font-size="18" fill="#CBD5E1">${escXml(n.metric)}</text>`;
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#060911" />
  <text x="72" y="116" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-weight="800" font-size="48" fill="#F8FAFC">${title}</text>
  <text x="72" y="162" font-family="ui-monospace, Menlo, monospace" font-size="20" letter-spacing="4" fill="#64748B">${subtitle}</text>
  ${connectors}
  ${cards}
  <rect x="72" y="${H - 150}" width="${W - 144}" height="78" rx="18" fill="#0D1322" stroke="#1E293B" stroke-width="1.5" />
  <text x="112" y="${H - 103}" font-family="ui-monospace, Menlo, monospace" font-size="20" fill="#94A3B8">ZERO RUNTIME NPM DEPS · SHELL: FALSE · ATOMIC STAGED PUBLISH · MIT LICENSE</text>
</svg>`;
  }

  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown code-card template "${templateId}"`);
}

function buildXCarouselSlideSvg(slide, index, total, author = '@AgentSea') {
  const W = 1080;
  const H = 1350;
  const pageNum = `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  const kicker = escXml(slide.kicker || (index === 0 ? 'THREAD // ARCHITECTURE' : index === total - 1 ? 'SUMMARY // SHIP IT' : `STEP 0${index}`));
  const headline = escXml(slide.title || slide.headline || `Slide ${index + 1}`);
  const body = escXml(slide.body || slide.subtitle || '');
  const code = slide.code ? String(slide.code) : '';
  const accent = safeColor(slide.accent, index === total - 1 ? '#10B981' : '#38BDF8');
  const progW = Math.round(((index + 1) / total) * (W - 160));

  const words = headline.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > 22 && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = (cur + ' ' + w).trim();
    }
  }
  if (cur) lines.push(cur);

  const headlineSvg = lines
    .slice(0, 4)
    .map(
      (ln, i) =>
        `<text x="80" y="${260 + i * 78}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-weight="900" font-size="64" letter-spacing="-2" fill="#F8FAFC">${ln}</text>`,
    )
    .join('\n  ');

  let centerBlock = '';
  const blockTop = 260 + Math.min(4, lines.length) * 78 + 40;
  if (code) {
    const rendered = renderHighlightedLinesSvg(code, {
      x: 118,
      y: blockTop + 72,
      width: W - 216,
      fontSize: 23,
    });
    centerBlock = `<rect x="80" y="${blockTop}" width="${W - 160}" height="${Math.min(560, Math.max(240, rendered.totalHeight + 96))}" rx="24" fill="#0D1322" stroke="#1E293B" stroke-width="1.5" />
    ${rendered.svg}`;
  } else {
    centerBlock = `<rect x="80" y="${blockTop + 20}" width="${W - 160}" height="340" rx="28" fill="#0D1322" stroke="${accent}" stroke-opacity="0.45" stroke-width="2" />
    <circle cx="${W / 2}" cy="${blockTop + 190}" r="88" fill="none" stroke="${accent}" stroke-width="3" />
    <circle cx="${W / 2}" cy="${blockTop + 190}" r="16" fill="${accent}" />`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#070A12" />
  <rect x="80" y="72" width="${W - 160}" height="6" rx="3" fill="#1E293B" />
  <rect x="80" y="72" width="${progW}" height="6" rx="3" fill="${accent}" />
  <text x="80" y="142" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" letter-spacing="4" fill="${accent}">${kicker}</text>
  <text x="${W - 80}" y="142" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" fill="#94A3B8">${pageNum}</text>
  ${headlineSvg}
  ${centerBlock}
  <text x="80" y="${H - 156}" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="30" fill="#CBD5E1">${body}</text>
  <line x1="80" y1="${H - 104}" x2="${W - 80}" y2="${H - 104}" stroke="#1E293B" stroke-width="1.5" />
  <text x="80" y="${H - 56}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="21" fill="#64748B">${escXml(author)}</text>
  <text x="${W - 80}" y="${H - 56}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700" font-size="21" fill="${accent}">${index < total - 1 ? 'SWIPE ->' : 'READY TO SHIP'}</text>
</svg>`;
}

// ============================================================================
// 5. VIRAL FFMPEG FILTERGRAPHS (12 Presets + Mathematical xfade-chain)
// ============================================================================

export const FFMPEG_VIRAL_PRESETS = Object.freeze([
  {
    id: 'screen-studio-zoom',
    name: 'Screen Studio Smooth Focus Zoom + Motion Blur',
    description: '2x Lanczos upscale -> eased d=1 zoompan toward (focus_x, focus_y, zoom) + 3-tap shutter tmix blur.',
  },
  {
    id: 'whip-pan-blur',
    name: 'High-Velocity Whip-Pan Transition Blur',
    description: 'Horizontal directional chromatic whip with 5-frame weighted temporal shutter blend.',
  },
  {
    id: 'film-halation',
    name: '35mm Analog Film Halation & Fine Grain',
    description: 'Extracts high-luma highlights -> warm red-orange Gaussian bloom -> screen blend at 0.28 opacity + fine film grain.',
  },
  {
    id: 'crt-phosphor',
    name: 'Retro CRT Scanline & RGB Phosphor',
    description: 'Horizontal CRT scanlines + red/blue chromatic aberration rgbashift + optical vignette.',
  },
  {
    id: 'glitch-rgb',
    name: 'Rhythmic Digital RGB Channel Glitch',
    description: 'Time-gated RGB channel displacement and contrast spike via between(t,a,b) / beat modulo.',
  },
  {
    id: 'speed-ramp',
    name: 'Velocity Speed-Ramp (Fast-In -> Slow Impact -> Fast-Out)',
    description: '3-segment synchronized video setpts + audio atempo curve with smooth frame blending.',
  },
  {
    id: 'audiogram-wave',
    name: 'Live Dual-Tone Cline Audiogram Overlay',
    description: 'Real-time showwaves=mode=cline waveform composited cleanly over the lower safe zone.',
  },
  {
    id: 'vignette-cinema',
    name: 'Deep Cinema Grade & Optical Vignette',
    description: 'High-contrast filmic color balance, micro-unsharp clarity, and optical lens falloff.',
  },
  {
    id: 'split-wipe-ab',
    name: 'Before / After Laser Split-Wipe Comparison',
    description: 'Compares two videos (--compare) with an animated horizontal laser wipe divider.',
  },
  {
    id: 'shutter-ghost',
    name: '180-Degree Shutter Trail Ghosting',
    description: '5-frame exponential temporal trail for kinetic typography and high-energy B-roll.',
  },
  {
    id: 'focus-spotlight',
    name: 'Radial Code/UI Focus Spotlight',
    description: 'Dims surrounding distractions while illuminating a soft radial spotlight around (focus_x, focus_y).',
  },
  {
    id: 'anamorphic-flare',
    name: '2.39:1 Cinema Letterbox & Cool Anamorphic Grade',
    description: 'Widescreen cinema bars paired with cool cyan-blue shadow tint and highlight bloom.',
  },
]);

export const XFADE_TRANSITIONS = Object.freeze([
  'slideleft',
  'zoomin',
  'circleopen',
  'smoothleft',
  'wipeup',
  'pixelize',
  'radial',
  'custom-iris',
  'custom-diamond',
]);

async function probeMediaInfo(filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Media file not found: ${filePath}`);
  }
  const ffprobe = resolveBin('ffprobe', true);
  const res = await runCmd(
    ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', abs],
    { timeoutMs: 30_000 },
  );
  let info;
  try {
    info = JSON.parse(res.stdout);
  } catch (err) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Failed to parse ffprobe JSON for "${filePath}": ${err.message}`);
  }

  const streams = Array.isArray(info.streams) ? info.streams : [];
  const vStream = streams.find((s) => s.codec_type === 'video');
  if (!vStream) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `No video stream found in "${filePath}"`);
  }
  const aStream = streams.find((s) => s.codec_type === 'audio');
  const width = Math.max(2, Math.round(Number(vStream.width || 1280) / 2) * 2);
  const height = Math.max(2, Math.round(Number(vStream.height || 720) / 2) * 2);

  let fps = 30;
  const rateStr = String(vStream.avg_frame_rate || vStream.r_frame_rate || '30/1');
  if (rateStr.includes('/')) {
    const [num, den] = rateStr.split('/').map(Number);
    if (num > 0 && den > 0) fps = clamp(Math.round(num / den), 1, 120);
  } else if (Number(rateStr) > 0) {
    fps = clamp(Math.round(Number(rateStr)), 1, 120);
  }

  const duration = Math.max(
    0.05,
    Number(vStream.duration || info.format?.duration || 1),
  );

  return { path: abs, width, height, fps, duration, hasAudio: Boolean(aStream) };
}

async function applyViralFfmpegPreset({ inputPath, preset, outPath, comparePath, params = {} }) {
  const meta = await probeMediaInfo(inputPath);
  const sources = [meta.path];
  let compareMeta = null;
  if (preset === 'split-wipe-ab') {
    const cmpRaw = comparePath || params.compare;
    if (!cmpRaw) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        'Preset "split-wipe-ab" requires --compare <video2.mp4>.',
      );
    }
    compareMeta = await probeMediaInfo(cmpRaw);
    sources.push(compareMeta.path);
  }

  const absOut = guardNotOverwriteSource(outPath, sources);
  const ffmpeg = resolveBin('ffmpeg', true);
  const W = meta.width;
  const H = meta.height;
  const fps = meta.fps;
  const dur = meta.duration;
  const totalFrames = Math.max(2, Math.round(dur * fps));

  return withSafeTempDir('reels-ffmpeg-viral', async (tmpDir) => {
    const stagedOut = path.join(tmpDir, 'viral-out.mp4');
    let ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', meta.path];
    let filterSummary = '';

    if (preset === 'screen-studio-zoom') {
      const zoom = clamp(Number(params.zoom) || 1.45, 1.05, 3.0);
      const fx = clamp(Number(params.focus_x ?? 0.5), 0.05, 0.95);
      const fy = clamp(Number(params.focus_y ?? 0.5), 0.05, 0.95);
      const zExpr = `1+${(zoom - 1).toFixed(3)}*sin(PI*min(1,on/${totalFrames}))`;
      const xExpr = `max(0,min(iw-iw/zoom,iw*${fx.toFixed(3)}-(iw/zoom/2)))`;
      const yExpr = `max(0,min(ih-ih/zoom,ih*${fy.toFixed(3)}-(ih/zoom/2)))`;
      filterSummary = `scale=iw*2:ih*2:flags=lanczos,zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':d=1:s=${W}x${H}:fps=${fps},tmix=frames=3:weights='1 2 1',setsar=1,format=yuv420p`;
      ffArgs.push('-vf', filterSummary);
      if (meta.hasAudio) ffArgs.push('-c:a', 'copy');
    } else if (preset === 'whip-pan-blur') {
      const shift = Math.round(clamp(Number(params.shift) || 14, 2, 48));
      filterSummary = `rgbashift=rh=${shift}:bh=${-shift},tmix=frames=5:weights='1 2 4 2 1',tblend=all_mode=average,eq=contrast=1.08:saturation=1.14,format=yuv420p`;
      ffArgs.push('-vf', filterSummary);
      if (meta.hasAudio) ffArgs.push('-c:a', 'copy');
    } else if (preset === 'film-halation') {
      const opacity = clamp(Number(params.opacity) || 0.28, 0.05, 0.75);
      const sigma = clamp(Number(params.sigma) || 12, 2, 36);
      filterSummary = `[0:v]format=rgb24,split=2[base][hi];[hi]lutrgb=r='if(gt(val,175),(val-175)*3.1,0)':g='if(gt(val,192),(val-192)*1.35,0)':b=0,gblur=sigma=${sigma}[glow];[base][glow]blend=all_mode=screen:all_opacity=${opacity.toFixed(2)},noise=alls=4:allf=t,format=yuv420p[v]`;
      ffArgs.push('-filter_complex', filterSummary, '-map', '[v]');
      if (meta.hasAudio) ffArgs.push('-map', '0:a:0', '-c:a', 'copy');
    } else if (preset === 'crt-phosphor') {
      filterSummary = `drawgrid=w=0:h=4:t=1:c=black@0.28,rgbashift=rh=-4:bh=4,vignette=PI/4.5,eq=contrast=1.12:saturation=1.18,format=yuv420p`;
      ffArgs.push('-vf', filterSummary);
      if (meta.hasAudio) ffArgs.push('-c:a', 'copy');
    } else if (preset === 'glitch-rgb') {
      const hasExplicitWindow = params.start !== undefined || params.end !== undefined;
      const a = Math.max(0, Number(params.start ?? 0.15));
      const b = Math.max(a + 0.05, Number(params.end ?? Math.min(dur, a + 0.55)));
      const enableExpr = hasExplicitWindow
        ? `between(t,${a.toFixed(3)},${b.toFixed(3)})`
        : `between(t,${a.toFixed(3)},${b.toFixed(3)})+lt(mod(t,0.95),0.16)`;
      filterSummary = `rgbashift=rh=9:bh=-9:rv=3:bv=-3:enable='${enableExpr}',eq=contrast=1.16:saturation=1.24:enable='${enableExpr}',format=yuv420p`;
      ffArgs.push('-vf', filterSummary);
      if (meta.hasAudio) ffArgs.push('-c:a', 'copy');
    } else if (preset === 'speed-ramp') {
      const t1 = Number((dur * 0.33).toFixed(3));
      const t2 = Number((dur * 0.67).toFixed(3));
      const t3 = Number(dur.toFixed(3));
      if (meta.hasAudio && dur >= 0.45) {
        filterSummary = `[0:v]split=3[v0][v1][v2];[v0]trim=0:${t1},setpts=0.55*(PTS-STARTPTS)[sv0];[v1]trim=${t1}:${t2},setpts=1.6*(PTS-STARTPTS)[sv1];[v2]trim=${t2}:${t3},setpts=0.55*(PTS-STARTPTS)[sv2];[sv0][sv1][sv2]concat=n=3:v=1:a=0,tmix=frames=2:weights='1 2',fps=${fps},format=yuv420p[v];[0:a]asplit=3[a0][a1][a2];[a0]atrim=0:${t1},asetpts=PTS-STARTPTS,atempo=1.8182[sa0];[a1]atrim=${t1}:${t2},asetpts=PTS-STARTPTS,atempo=0.625[sa1];[a2]atrim=${t2}:${t3},asetpts=PTS-STARTPTS,atempo=1.8182[sa2];[sa0][sa1][sa2]concat=n=3:v=0:a=1[a]`;
        ffArgs.push('-filter_complex', filterSummary, '-map', '[v]', '-map', '[a]', '-c:a', 'aac', '-b:a', '192k');
      } else {
        filterSummary = `[0:v]split=3[v0][v1][v2];[v0]trim=0:${t1},setpts=0.55*(PTS-STARTPTS)[sv0];[v1]trim=${t1}:${t2},setpts=1.6*(PTS-STARTPTS)[sv1];[v2]trim=${t2}:${t3},setpts=0.55*(PTS-STARTPTS)[sv2];[sv0][sv1][sv2]concat=n=3:v=1:a=0,tmix=frames=2:weights='1 2',fps=${fps},format=yuv420p[v]`;
        ffArgs.push('-filter_complex', filterSummary, '-map', '[v]', '-an');
      }
    } else if (preset === 'audiogram-wave') {
      const waveH = Math.max(40, Math.round(H * 0.16));
      if (meta.hasAudio) {
        filterSummary = `[0:a]showwaves=s=${W}x${waveH}:mode=cline:rate=${fps}:colors=0x38bdf8|0xa855f7,format=rgba[w];[0:v][w]overlay=0:H-h-${Math.round(H * 0.06)}:format=auto,format=yuv420p[v]`;
        ffArgs.push('-filter_complex', filterSummary, '-map', '[v]', '-map', '0:a:0', '-c:a', 'copy');
      } else {
        ffArgs.push('-f', 'lavfi', '-t', dur.toFixed(3), '-i', `sine=frequency=220:duration=${dur.toFixed(3)}`);
        filterSummary = `[1:a]showwaves=s=${W}x${waveH}:mode=cline:rate=${fps}:colors=0x38bdf8|0xa855f7,format=rgba[w];[0:v][w]overlay=0:H-h-${Math.round(H * 0.06)}:format=auto,format=yuv420p[v]`;
        ffArgs.push('-filter_complex', filterSummary, '-map', '[v]', '-an');
      }
    } else if (preset === 'vignette-cinema') {
      filterSummary = `eq=contrast=1.14:brightness=-0.02:saturation=1.08,colorbalance=rs=-0.04:bs=0.06:rm=0.03:bm=-0.02,unsharp=5:5:0.45,vignette=PI/4.2,format=yuv420p`;
      ffArgs.push('-vf', filterSummary);
      if (meta.hasAudio) ffArgs.push('-c:a', 'copy');
    } else if (preset === 'split-wipe-ab') {
      ffArgs.push('-i', compareMeta.path);
      const sweepDur = Math.max(0.4, dur * 0.85).toFixed(3);
      const posExpr = `W*(0.12+0.76*min(1,T/${sweepDur}))`;
      filterSummary = `[0:v]scale=${W}:${H},fps=${fps},setsar=1,format=rgb24[va];[1:v]scale=${W}:${H},fps=${fps},setsar=1,format=rgb24[vb];[va][vb]blend=all_expr='if(lt(abs(X-${posExpr}),2),255,if(lt(X,${posExpr}),B,A))',format=yuv420p[v]`;
      ffArgs.push('-filter_complex', filterSummary, '-map', '[v]');
      if (meta.hasAudio) ffArgs.push('-map', '0:a:0', '-c:a', 'copy', '-shortest');
      else ffArgs.push('-shortest');
    } else if (preset === 'shutter-ghost') {
      filterSummary = `tmix=frames=5:weights='1 2 3 4 6',eq=contrast=1.06:saturation=1.08,format=yuv420p`;
      ffArgs.push('-vf', filterSummary);
      if (meta.hasAudio) ffArgs.push('-c:a', 'copy');
    } else if (preset === 'focus-spotlight') {
      const fx = Math.round(clamp(Number(params.focus_x ?? 0.5), 0.1, 0.9) * W);
      const fy = Math.round(clamp(Number(params.focus_y ?? 0.5), 0.1, 0.9) * H);
      const rad = Math.round(Math.min(W, H) * clamp(Number(params.radius ?? 0.32), 0.12, 0.65));
      filterSummary = `[0:v]format=rgb24,split=2[bright][dark];[dark]eq=brightness=-0.28:saturation=0.65[dim];[dim][bright]blend=all_expr='if(lt(hypot(X-${fx},Y-${fy}),${rad}),B,A)',format=yuv420p[v]`;
      ffArgs.push('-filter_complex', filterSummary, '-map', '[v]');
      if (meta.hasAudio) ffArgs.push('-map', '0:a:0', '-c:a', 'copy');
    } else if (preset === 'anamorphic-flare') {
      const barH = Math.max(8, Math.round(H * 0.095));
      filterSummary = `colorbalance=bs=0.10:rs=-0.03:bm=0.05,eq=contrast=1.12:saturation=1.06,drawbox=x=0:y=0:w=iw:h=${barH}:color=black:t=fill,drawbox=x=0:y=ih-${barH}:w=iw:h=${barH}:color=black:t=fill,format=yuv420p`;
      ffArgs.push('-vf', filterSummary);
      if (meta.hasAudio) ffArgs.push('-c:a', 'copy');
    } else {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Unknown ffmpeg-viral preset "${preset}". Run "reels ffmpeg-viral ls" to view all 12 presets.`,
      );
    }

    ffArgs.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'veryfast', '-movflags', '+faststart', stagedOut);
    await runCmd(ffmpeg, ffArgs, { timeoutMs: 180_000 });
    const finalOut = publishStagedFile(stagedOut, absOut, { sources });
    return {
      ok: true,
      command: 'ffmpeg-viral',
      action: 'apply',
      preset,
      filter_graph: filterSummary,
      width: W,
      height: H,
      fps,
      duration: Number(dur.toFixed(3)),
      out: finalOut,
    };
  });
}

async function runXfadeChain({ clipPaths, outPath, transition = 'slideleft', transitionDuration = 0.45 }) {
  if (!Array.isArray(clipPaths) || clipPaths.length < 2) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'xfade-chain requires at least 2 input video clips.',
    );
  }
  if (!XFADE_TRANSITIONS.includes(transition)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unsupported transition "${transition}". Supported: ${XFADE_TRANSITIONS.join(', ')}`,
    );
  }

  const metas = [];
  for (const cp of clipPaths) {
    metas.push(await probeMediaInfo(cp));
  }
  const sources = metas.map((m) => m.path);
  const absOut = guardNotOverwriteSource(outPath, sources);
  const ffmpeg = resolveBin('ffmpeg', true);

  const minClipDur = Math.min(...metas.map((m) => m.duration));
  const transDur = Number(clamp(Number(transitionDuration) || 0.45, 0.1, Math.max(0.12, minClipDur * 0.48)).toFixed(3));
  const W = metas[0].width;
  const H = metas[0].height;
  const fps = metas[0].fps;
  const anyAudio = metas.some((m) => m.hasAudio);

  const filterParts = [];
  for (let i = 0; i < metas.length; i++) {
    filterParts.push(
      `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p,settb=AVTB[v${i}]`,
    );
    if (anyAudio) {
      if (metas[i].hasAudio) {
        filterParts.push(`[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[a${i}]`);
      } else {
        filterParts.push(`anullsrc=channel_layout=stereo:sample_rate=48000:d=${metas[i].duration.toFixed(3)}[a${i}]`);
      }
    }
  }

  let xfadeSpec = `transition=${transition}`;
  if (transition === 'custom-iris') {
    xfadeSpec = `transition=custom:expr='if(gt(1-P,hypot(X-W/2,Y-H/2)/hypot(W/2,H/2)),B,A)'`;
  } else if (transition === 'custom-diamond') {
    xfadeSpec = `transition=custom:expr='if(gt(1-P,(abs(X-W/2)/(W/2)+abs(Y-H/2)/(H/2))/2),B,A)'`;
  }

  const offsets = [];
  let cumulativeDur = metas[0].duration;
  let prevV = 'v0';
  let prevA = 'a0';

  for (let i = 1; i < metas.length; i++) {
    const offset = Number(Math.max(0.02, cumulativeDur - transDur).toFixed(3));
    offsets.push(offset);
    const nextV = i === metas.length - 1 ? 'vout' : `vx${i}`;
    filterParts.push(`[${prevV}][v${i}]xfade=${xfadeSpec}:duration=${transDur}:offset=${offset}[${nextV}]`);
    prevV = nextV;

    if (anyAudio) {
      const nextA = i === metas.length - 1 ? 'aout' : `ax${i}`;
      filterParts.push(`[${prevA}][a${i}]acrossfade=d=${transDur}:c1=tri:c2=tri[${nextA}]`);
      prevA = nextA;
    }
    cumulativeDur = cumulativeDur + metas[i].duration - transDur;
  }

  const filterComplex = filterParts.join(';');

  return withSafeTempDir('reels-xfade-chain', async (tmpDir) => {
    const stagedOut = path.join(tmpDir, 'xfade-out.mp4');
    const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error'];
    for (const m of metas) {
      ffArgs.push('-i', m.path);
    }
    ffArgs.push('-filter_complex', filterComplex, '-map', '[vout]');
    if (anyAudio) {
      ffArgs.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
    } else {
      ffArgs.push('-an');
    }
    ffArgs.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'veryfast', '-movflags', '+faststart', stagedOut);

    await runCmd(ffmpeg, ffArgs, { timeoutMs: 240_000 });
    const finalOut = publishStagedFile(stagedOut, absOut, { sources });
    const outProbe = await probeMediaInfo(finalOut);

    return {
      ok: true,
      command: 'ffmpeg-viral',
      action: 'xfade-chain',
      clips_count: metas.length,
      transition,
      transition_duration: transDur,
      offsets,
      expected_duration: Number(cumulativeDur.toFixed(3)),
      actual_duration: Number(outProbe.duration.toFixed(3)),
      audio_synced: anyAudio,
      width: W,
      height: H,
      fps,
      filter_complex: filterComplex,
      out: finalOut,
    };
  });
}

// ============================================================================
// 6. PLUGIN REGISTRATION (4 CLI Commands + 4 MCP Tools)
// ============================================================================

export default {
  name: 'code-cinema',
  version: VERSION,
  provides: ['code-cinema'],
  needs: ['env'],

  register(api) {
    // ------------------------------------------------------------------------
    // 1. reels fframes <presets|init|render>
    // ------------------------------------------------------------------------
    api.registerCommand({
      name: 'fframes',
      summary: 'Zero-Chromium high-speed SVG video engine & native Rust fframes dual-target scaffolder',
      usage: 'reels fframes <presets|init|render> [target] [--preset signal-lab] [--aspect 16:9|9:16] [--fps 30] [--duration 12] [--audio vo.wav] [--workers 4] [--out out.mp4]',
      async run({ args, flags }) {
        const sub = String(args[0] || 'presets').trim();

        if (sub === 'presets' || sub === 'ls') {
          return {
            ok: true,
            command: 'fframes',
            action: 'presets',
            zero_chromium: true,
            zero_paywall: ZERO_PAYWALL,
            zero_watermark: ZERO_WATERMARK,
            presets_count: FFRAMES_PRESETS.length,
            presets: FFRAMES_PRESETS,
          };
        }

        if (sub === 'init') {
          const targetDir = args[1] || flags.dir || flags['out-dir'];
          if (!targetDir || typeof targetDir !== 'string') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Usage: reels fframes init <dir> [--preset signal-lab]');
          }
          const preset = String(flags.preset || 'signal-lab').trim();
          if (!FFRAMES_PRESETS.some((p) => p.id === preset)) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown fframes preset "${preset}". Valid presets: ${FFRAMES_PRESETS.map((p) => p.id).join(', ')}`,
            );
          }
          const dims = parseAspectDimensions(flags.aspect || '16:9', flags.width, flags.height);
          const fps = clamp(Math.round(Number(flags.fps) || 30), 1, 120);
          const duration = clamp(Number(flags.duration) || 12, 0.2, 600);
          const title = String(flags.title || FFRAMES_PRESETS.find((p) => p.id === preset).name);
          const subtitle = String(flags.subtitle || 'ZERO-CHROMIUM HIGH-SPEED SVG FRAME PIPELINE');

          const absDir = ensureDirSafe(targetDir);
          const srcDir = ensureDirSafe(path.join(absDir, 'src'), absDir);
          ensureDirSafe(path.join(absDir, 'media'), absDir);

          const spec = {
            schema: 'reels-studio.fframes.v1',
            preset,
            aspect: dims.aspect,
            width: dims.width,
            height: dims.height,
            fps,
            duration,
            title,
            subtitle,
            frames_module: './frames.mjs',
            rust_entry: './src/main.rs',
          };

          const cargoPath = safeWriteText(path.join(absDir, 'Cargo.toml'), generateRustFframesCargoToml(path.basename(absDir)), { rootDir: absDir });
          const mainRsPath = safeWriteText(path.join(srcDir, 'main.rs'), generateRustFframesMainRs(spec), { rootDir: absDir });
          const framesMjsPath = safeWriteText(path.join(absDir, 'frames.mjs'), generateStandaloneFramesMjs(spec), { rootDir: absDir });
          const specPath = safeWriteText(path.join(absDir, 'spec.json'), `${JSON.stringify(spec, null, 2)}\n`, { rootDir: absDir });

          return {
            ok: true,
            command: 'fframes',
            action: 'init',
            dir: absDir,
            preset,
            aspect: dims.aspect,
            width: dims.width,
            height: dims.height,
            fps,
            duration,
            files: {
              cargo_toml: cargoPath,
              rust_main: mainRsPath,
              frames_mjs: framesMjsPath,
              spec_json: specPath,
            },
          };
        }

        if (sub === 'render') {
          const target = args[1] || flags.spec || flags.target || null;
          const outRaw = flags.out;
          if (!outRaw || typeof outRaw !== 'string') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Missing required --out <out.mp4> for fframes render.');
          }

          let spec = {};
          let framesModulePath = null;
          const sources = [];

          if (target) {
            const absTarget = path.resolve(String(target));
            if (!fs.existsSync(absTarget)) {
              throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Target not found: ${target}`);
            }
            const st = fs.statSync(absTarget);
            if (st.isDirectory()) {
              const sp = path.join(absTarget, 'spec.json');
              const fm = path.join(absTarget, 'frames.mjs');
              if (fs.existsSync(sp)) {
                spec = JSON.parse(fs.readFileSync(sp, 'utf8'));
                sources.push(sp);
              }
              if (fs.existsSync(fm)) {
                framesModulePath = fm;
                sources.push(fm);
              }
            } else if (absTarget.endsWith('.json')) {
              spec = JSON.parse(fs.readFileSync(absTarget, 'utf8'));
              sources.push(absTarget);
              const fm = path.resolve(path.dirname(absTarget), spec.frames_module || './frames.mjs');
              if (fs.existsSync(fm)) {
                framesModulePath = fm;
                sources.push(fm);
              }
            } else if (absTarget.endsWith('.mjs') || absTarget.endsWith('.js')) {
              framesModulePath = absTarget;
              sources.push(absTarget);
            }
          }

          const preset = String(flags.preset || spec.preset || 'signal-lab').trim();
          if (!FFRAMES_PRESETS.some((p) => p.id === preset)) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown fframes preset "${preset}". Valid: ${FFRAMES_PRESETS.map((p) => p.id).join(', ')}`,
            );
          }

          const dims = parseAspectDimensions(
            flags.aspect || spec.aspect || '16:9',
            flags.width || spec.width,
            flags.height || spec.height,
          );
          const fps = clamp(Math.round(Number(flags.fps || spec.fps) || 30), 1, 120);
          const duration = clamp(Number(flags.duration || spec.duration) || 4, 0.1, 600);
          const totalFrames = Math.max(1, Math.round(duration * fps));
          const workers = clamp(Math.round(Number(flags.workers) || 4), 1, 16);
          const audioPath = typeof flags.audio === 'string' && flags.audio.trim() ? path.resolve(flags.audio) : null;
          if (audioPath) sources.push(audioPath);

          const absOut = guardNotOverwriteSource(outRaw, sources);

          let customRenderFn = null;
          if (framesModulePath && !flags.preset) {
            const rawAllowFlag = flags['allow-code'];
            const cliAllowCode =
              rawAllowFlag === true ||
              String(rawAllowFlag || '').trim().toLowerCase() === 'true' ||
              String(rawAllowFlag || '').trim() === '1';
            const envAllowCode =
              String(process.env.REELS_STUDIO_ALLOW_CODE || process.env.REELS_STUDIO_ALLOW_FFRAMES_CODE || '').trim() === '1';
            const isMcpCall = flags.__mcp === true;
            const codeAllowed = isMcpCall ? (cliAllowCode && envAllowCode) : (cliAllowCode || envAllowCode);
            if (!codeAllowed) {
              throw new ReelsStudioError(
                ERROR_CODES.PATH_FORBIDDEN,
                isMcpCall
                  ? 'Dynamic fframes .mjs execution via MCP reels_fframes is disabled by default; requires BOTH allow_code: true AND REELS_STUDIO_ALLOW_CODE=1 (or pass preset to use safe built-in SVG renderers).'
                  : `Refusing to dynamically import "${framesModulePath}" without explicit --allow-code flag (or pass --preset to use built-in SVG renderers).`,
                { exitCode: 2 },
              );
            }
            const modUrl = `${pathToFileURL(framesModulePath).href}?t=${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
            const imported = await import(modUrl);
            if (typeof imported.renderFrame !== 'function') {
              throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Module "${framesModulePath}" must export function renderFrame(ctx).`);
            }
            customRenderFn = imported.renderFrame;
          }

          let audioRms = new Array(totalFrames).fill(0);
          let peakRms = 0;
          if (audioPath) {
            const extracted = await extractAudioRmsSeries(audioPath, fps, totalFrames);
            audioRms = extracted.series;
            peakRms = extracted.peakRms;
          }

          const morphPlan =
            preset === 'magic-code'
              ? computeCodeMorphPlan(DEFAULT_MAGIC_BEFORE, DEFAULT_MAGIC_AFTER)
              : null;

          let rasterizerUsed = 'rsvg-convert';
          const finalOut = await withSafeTempDir('reels-fframes-render', async (tmpDir) => {
            const indices = Array.from({ length: totalFrames }, (_, i) => i);
            await runPool(indices, workers, async (frameIdx) => {
              const t = frameIdx / fps;
              const ctx = {
                frame: frameIdx,
                totalFrames,
                fps,
                t,
                duration,
                progress: totalFrames > 1 ? frameIdx / (totalFrames - 1) : 1,
                width: dims.width,
                height: dims.height,
                aspect: dims.aspect,
                preset,
                title: flags.title || spec.title,
                subtitle: flags.subtitle || spec.subtitle,
                audioRms: audioRms[frameIdx] || 0,
                audioSeries: audioRms,
                morphPlan,
              };
              const svgText = customRenderFn ? await customRenderFn(ctx) : renderBuiltinFframesSvg(ctx);
              if (typeof svgText !== 'string' || !svgText.includes('<svg')) {
                throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `renderFrame(${frameIdx}) did not return valid <svg> markup.`);
              }
              const stem = `frame-${String(frameIdx).padStart(6, '0')}`;
              const svgPath = path.join(tmpDir, `${stem}.svg`);
              const pngPath = path.join(tmpDir, `${stem}.png`);
              fs.writeFileSync(svgPath, svgText, 'utf8');
              rasterizerUsed = await rasterizeSvgFile(svgPath, pngPath, dims.width, dims.height);
            });

            return encodePngSequenceToMp4({
              framesDir: tmpDir,
              fps,
              audioPath,
              outPath: absOut,
              sources,
            });
          });

          return {
            ok: true,
            command: 'fframes',
            action: 'render',
            preset,
            aspect: dims.aspect,
            width: dims.width,
            height: dims.height,
            fps,
            duration,
            total_frames: totalFrames,
            workers,
            rasterizer: rasterizerUsed,
            zero_chromium: true,
            audio_reactive: Boolean(audioPath),
            audio_rms_peak: peakRms,
            audio_rms_samples: audioRms.slice(0, 8),
            out: finalOut,
          };
        }

        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown fframes subcommand "${sub}". Use presets, init, or render.`);
      },
    });

    api.registerMcpTool({
      name: 'reels_fframes',
      description:
        'Zero-Chromium high-speed SVG frame renderer & dual Rust fframes + instant ESM project generator (presets: signal-lab, magic-code, visualize-value, kinetic-keynote) with per-frame PCM audioRms reactivity.',
      inputSchema: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['presets', 'init', 'render'] },
          target: { type: 'string', description: 'Directory for init, or spec.json / frames.mjs / dir for render' },
          preset: { type: 'string', enum: ['signal-lab', 'magic-code', 'visualize-value', 'kinetic-keynote'] },
          aspect: { type: 'string', enum: ['16:9', '9:16', '4:5', '1:1'] },
          fps: { type: 'number' },
          duration: { type: 'number' },
          workers: { type: 'number' },
          audio: { type: 'string', description: 'Optional WAV/MP3 path for per-frame PCM audioRms reactivity & muxing' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          out: { type: 'string', description: 'Output MP4 path for render' },
          allow_code: {
            type: 'boolean',
            description: 'Explicit opt-in to dynamically import custom frames.mjs (default false; also requires REELS_STUDIO_ALLOW_CODE=1 on the MCP server)',
          },
        },
      },
      async handler(args = {}) {
        const pos = [String(args.action)];
        if (args.target) pos.push(String(args.target));
        const allowCodeArg = args.allow_code === true || args['allow-code'] === true;
        return api.kernel.runCommand('fframes', pos, {
          __mcp: true,
          ...(allowCodeArg ? { 'allow-code': true } : {}),
          ...(args.preset ? { preset: args.preset } : {}),
          ...(args.aspect ? { aspect: args.aspect } : {}),
          ...(args.fps !== undefined ? { fps: args.fps } : {}),
          ...(args.duration !== undefined ? { duration: args.duration } : {}),
          ...(args.workers !== undefined ? { workers: args.workers } : {}),
          ...(args.audio ? { audio: args.audio } : {}),
          ...(args.title ? { title: args.title } : {}),
          ...(args.subtitle ? { subtitle: args.subtitle } : {}),
          ...(args.out ? { out: args.out } : {}),
        });
      },
    });

    // ------------------------------------------------------------------------
    // 2. reels code-video <init|render|morph-plan>
    // ------------------------------------------------------------------------
    api.registerCommand({
      name: 'code-video',
      summary: 'Deterministic code-video studio with LCS token morphing, non-destructive overrides & word-level cue anchors',
      usage: 'reels code-video <init|render|morph-plan> [dir|film.html] [--before fileA] [--after fileB] [--overrides overrides.json] [--transcript asr.json] [--audio vo.wav] [--out out.mp4]',
      async run({ args, flags }) {
        const sub = String(args[0] || '').trim();

        if (sub === 'morph-plan') {
          const beforeInput = readCodeOrFile(flags.before, '--before');
          const afterInput = readCodeOrFile(flags.after, '--after');
          const plan = computeCodeMorphPlan(beforeInput.text, afterInput.text, {
            lang: String(flags.lang || 'auto'),
          });

          let savedOut = null;
          if (typeof flags.out === 'string' && flags.out.trim()) {
            const sources = [beforeInput.filePath, afterInput.filePath].filter(Boolean);
            guardNotOverwriteSource(flags.out, sources);
            savedOut = safeWriteText(flags.out, `${JSON.stringify(plan, null, 2)}\n`, { sources });
          }

          return {
            ok: true,
            command: 'code-video',
            action: 'morph-plan',
            ...plan,
            out: savedOut,
          };
        }

        if (sub === 'init') {
          const dir = args[1] || flags.dir || flags['out-dir'];
          if (!dir || typeof dir !== 'string') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Usage: reels code-video init <dir> [--aspect 16:9|9:16]');
          }
          const dims = parseAspectDimensions(flags.aspect || '16:9', flags.width, flags.height);
          const duration = clamp(Number(flags.duration) || 8, 0.5, 300);
          const title = String(flags.title || 'Zero-Browser SVG Pipeline');
          const subtitle = String(flags.subtitle || 'Deterministic film.html + Keyed Token Magic-Move + Word-Level Cue Anchors');
          const beforeCode = flags.before ? readCodeOrFile(flags.before, '--before').text : DEFAULT_MAGIC_BEFORE;
          const afterCode = flags.after ? readCodeOrFile(flags.after, '--after').text : DEFAULT_MAGIC_AFTER;
          const morphPlan = computeCodeMorphPlan(beforeCode, afterCode, { lang: String(flags.lang || 'ts') });

          const anchorsDoc = {
            schema: 'reels-studio.code-timeline.v1',
            duration,
            tracks: [
              { id: 'stage-header', role: 'headline-overlay', editable: true },
              { id: 'code-morph', role: 'keyed-token-lcs', editable: true },
              { id: 'voice-cues', role: 'word-level-anchor', editable: true },
            ],
            anchors: [
              {
                id: 'cue-intro',
                event: 'intro',
                anchor_phrase: 'trinh duyet',
                fallback_sec: 0.2,
                callout: 'Legacy browser screenshot loop bottleneck',
              },
              {
                id: 'cue-morph',
                event: 'morph',
                anchor_phrase: 'bien hinh token',
                fallback_sec: Number((duration * 0.28).toFixed(2)),
                callout: 'LCS keyed tokens morph smoothly to worker pool SVG pipeline',
              },
              {
                id: 'cue-payoff',
                event: 'payoff',
                anchor_phrase: 'nhanh gap ba muoi lan',
                fallback_sec: Number((duration * 0.72).toFixed(2)),
                callout: 'Zero-Chromium rsvg-convert + FFmpeg CRF 18',
              },
            ],
          };

          const overridesDoc = [
            {
              at: '#headline',
              text: title,
              style: { color: '#F8FAFC' },
              t: [0, 0],
              s: 1,
            },
            {
              at: '#badge',
              text: 'CODE-CINEMA // MAGIC-MOVE',
              style: { color: '#38BDF8' },
            },
            {
              fade: [0.25, 0.35],
            },
          ];

          const absDir = ensureDirSafe(dir);
          const filmHtml = buildCodeFilmHtml({
            width: dims.width,
            height: dims.height,
            duration,
            title,
            subtitle,
            morphPlan,
            anchors: anchorsDoc.anchors,
          });

          const filmPath = safeWriteText(path.join(absDir, 'film.html'), filmHtml, { rootDir: absDir });
          const overridesPath = safeWriteText(path.join(absDir, 'overrides.json'), `${JSON.stringify(overridesDoc, null, 2)}\n`, { rootDir: absDir });
          const motionMdPath = safeWriteText(path.join(absDir, 'MOTION.md'), buildMotionSpecMarkdown({ title, aspect: dims.aspect, duration }), { rootDir: absDir });
          const anchorsPath = safeWriteText(path.join(absDir, 'anchors.json'), `${JSON.stringify(anchorsDoc, null, 2)}\n`, { rootDir: absDir });
          const morphPath = safeWriteText(path.join(absDir, 'morph.json'), `${JSON.stringify(morphPlan, null, 2)}\n`, { rootDir: absDir });

          return {
            ok: true,
            command: 'code-video',
            action: 'init',
            dir: absDir,
            aspect: dims.aspect,
            width: dims.width,
            height: dims.height,
            duration,
            files: {
              film_html: filmPath,
              overrides_json: overridesPath,
              motion_md: motionMdPath,
              anchors_json: anchorsPath,
              morph_json: morphPath,
            },
          };
        }

        if (sub === 'render') {
          const target = args[1] || flags.target || flags.dir;
          if (!target || typeof target !== 'string') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Usage: reels code-video render <dir|film.html> --out <out.mp4>');
          }
          if (!flags.out || typeof flags.out !== 'string') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Missing required --out <out.mp4> for code-video render.');
          }

          const absTarget = path.resolve(target);
          if (!fs.existsSync(absTarget)) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Project path not found: ${target}`);
          }
          const projDir = fs.statSync(absTarget).isDirectory() ? absTarget : path.dirname(absTarget);
          const filmPath = fs.statSync(absTarget).isDirectory() ? path.join(absTarget, 'film.html') : absTarget;
          if (!fs.existsSync(filmPath)) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `film.html not found at "${filmPath}"`);
          }

          const filmHashBefore = sha256File(filmPath);
          const filmHtmlText = fs.readFileSync(filmPath, 'utf8');

          const vpMatch = filmHtmlText.match(/content="width=(\d+)\s*,\s*height=(\d+)"/i);
          const defW = vpMatch ? Number(vpMatch[1]) : 1920;
          const defH = vpMatch ? Number(vpMatch[2]) : 1080;
          const dims = parseAspectDimensions(flags.aspect || `${defW}:${defH}`, flags.width || defW, flags.height || defH);

          const overridesPath = flags.overrides
            ? path.resolve(String(flags.overrides))
            : path.join(projDir, 'overrides.json');
          const overrides = fs.existsSync(overridesPath)
            ? parseJsonOrFile(overridesPath, 'overrides')
            : [];

          const anchorsPath = flags.anchors
            ? path.resolve(String(flags.anchors))
            : path.join(projDir, 'anchors.json');
          const anchorsDoc = fs.existsSync(anchorsPath)
            ? parseJsonOrFile(anchorsPath, 'anchors')
            : { duration: 6, anchors: [] };

          const morphPath = path.join(projDir, 'morph.json');
          const morphPlan = fs.existsSync(morphPath)
            ? parseJsonOrFile(morphPath, 'morph')
            : computeCodeMorphPlan(DEFAULT_MAGIC_BEFORE, DEFAULT_MAGIC_AFTER);

          const transcript = flags.transcript ? parseJsonOrFile(flags.transcript, 'transcript') : null;
          const fps = clamp(Math.round(Number(flags.fps) || 30), 1, 120);
          const duration = clamp(Number(flags.duration || anchorsDoc.duration) || 6, 0.2, 300);
          const totalFrames = Math.max(1, Math.round(duration * fps));
          const workers = clamp(Math.round(Number(flags.workers) || 4), 1, 16);

          const resolvedAnchors = resolveTranscriptAnchors(
            Array.isArray(anchorsDoc.anchors) ? anchorsDoc.anchors : [],
            transcript,
            duration,
          );

          const audioPath = typeof flags.audio === 'string' && flags.audio.trim() ? path.resolve(flags.audio) : null;
          if (audioPath && !fs.existsSync(audioPath)) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Audio file not found: ${flags.audio}`);
          }

          const sources = [filmPath];
          if (fs.existsSync(overridesPath)) sources.push(overridesPath);
          if (fs.existsSync(anchorsPath)) sources.push(anchorsPath);
          if (audioPath) sources.push(audioPath);
          const absOut = guardNotOverwriteSource(flags.out, sources);

          const titleMatch = filmHtmlText.match(/<h1[^>]*id="headline"[^>]*>([\s\S]*?)<\/h1>/i);
          const baseTitle = titleMatch ? titleMatch[1].trim() : 'Code-Cinema';

          const finalOut = await withSafeTempDir('reels-code-video', async (tmpDir) => {
            const indices = Array.from({ length: totalFrames }, (_, i) => i);
            await runPool(indices, workers, async (frameIdx) => {
              const t = frameIdx / fps;
              const svg = renderCodeVideoFrameSvg({
                width: dims.width,
                height: dims.height,
                t,
                duration,
                baseTitle,
                baseSubtitle: 'Code-Cinema · Non-Destructive Overrides · Word-Level Anchors',
                morphPlan,
                resolvedAnchors,
                overrides,
              });
              const stem = `frame-${String(frameIdx).padStart(6, '0')}`;
              const svgPath = path.join(tmpDir, `${stem}.svg`);
              const pngPath = path.join(tmpDir, `${stem}.png`);
              fs.writeFileSync(svgPath, svg, 'utf8');
              await rasterizeSvgFile(svgPath, pngPath, dims.width, dims.height);
            });

            return encodePngSequenceToMp4({
              framesDir: tmpDir,
              fps,
              audioPath,
              outPath: absOut,
              sources,
            });
          });

          const filmHashAfter = sha256File(filmPath);

          return {
            ok: true,
            command: 'code-video',
            action: 'render',
            width: dims.width,
            height: dims.height,
            fps,
            duration,
            total_frames: totalFrames,
            overrides_applied: Array.isArray(overrides) ? overrides.length : 0,
            resolved_anchors: resolvedAnchors,
            source_untouched: filmHashBefore === filmHashAfter,
            out: finalOut,
          };
        }

        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown code-video subcommand "${sub}". Use morph-plan, init, or render.`);
      },
    });

    api.registerMcpTool({
      name: 'reels_code_video',
      description:
        'Deterministic code-video generator & renderer (film.html + non-destructive overrides.json + keyed token LCS diff morph-plan + ASR word-level cue anchors).',
      inputSchema: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['morph-plan', 'init', 'render'] },
          target: { type: 'string', description: 'Project dir for init, or dir / film.html for render' },
          before: { type: 'string', description: 'Before code snippet or file path' },
          after: { type: 'string', description: 'After code snippet or file path' },
          lang: { type: 'string' },
          aspect: { type: 'string', enum: ['16:9', '9:16'] },
          fps: { type: 'number' },
          duration: { type: 'number' },
          overrides: { type: 'string', description: 'Path to overrides.json or inline JSON array' },
          transcript: { type: 'string', description: 'Path to ASR transcript JSON or inline JSON object' },
          audio: { type: 'string', description: 'Optional voiceover WAV/MP3 path' },
          out: { type: 'string', description: 'Output JSON (morph-plan) or MP4 path (render)' },
        },
      },
      async handler(args) {
        const pos = [String(args.action)];
        if (args.target) pos.push(String(args.target));
        return api.kernel.runCommand('code-video', pos, {
          ...(args.before !== undefined ? { before: args.before } : {}),
          ...(args.after !== undefined ? { after: args.after } : {}),
          ...(args.lang ? { lang: args.lang } : {}),
          ...(args.aspect ? { aspect: args.aspect } : {}),
          ...(args.fps !== undefined ? { fps: args.fps } : {}),
          ...(args.duration !== undefined ? { duration: args.duration } : {}),
          ...(args.overrides !== undefined ? { overrides: args.overrides } : {}),
          ...(args.transcript !== undefined ? { transcript: args.transcript } : {}),
          ...(args.audio ? { audio: args.audio } : {}),
          ...(args.out ? { out: args.out } : {}),
        });
      },
    });

    // ------------------------------------------------------------------------
    // 3. reels code-card <ls|render>
    // ------------------------------------------------------------------------
    api.registerCommand({
      name: 'code-card',
      summary: 'Zero-browser instant PNG code & architecture cards via SVG + rsvg-convert (6 viral X templates)',
      usage: 'reels code-card <ls|render> [template] [--out card.png | --out-dir ./carousel] [--code file|snippet] [--variant signal-vs-noise] [--data json]',
      async run({ args, flags }) {
        const sub = String(args[0] || 'ls').trim();

        if (sub === 'ls' || sub === 'list') {
          return {
            ok: true,
            command: 'code-card',
            action: 'ls',
            zero_chromium: true,
            templates_count: CODE_CARD_TEMPLATES.length,
            templates: CODE_CARD_TEMPLATES,
          };
        }

        if (sub === 'render') {
          const t0 = Date.now();
          const templateId = String(args[1] || flags.template || flags.style || 'code-snap').trim();
          if (!CODE_CARD_TEMPLATES.some((t) => t.id === templateId)) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown code-card template "${templateId}". Available: ${CODE_CARD_TEMPLATES.map((t) => t.id).join(', ')}`,
            );
          }

          const dataObj = parseJsonOrFile(flags.data, '--data') || {};

          if (templateId === 'x-carousel') {
            const rawSlides = parseJsonOrFile(flags.slides, '--slides') ?? dataObj.slides;
            const slides = Array.isArray(rawSlides)
              ? rawSlides
              : [
                  { kicker: '01 // BOTTLENECK', title: flags.title || 'Why Headless Browser Video Is Slow', body: 'Spawning Chromium per render burns RAM and stalls CI pipelines.' },
                  { kicker: '02 // ARCHITECTURE', title: 'Pure Function Frame -> SVG Tree', code: 'export const renderFrame = (ctx) => `<svg>${drawCurve(ctx.t)}</svg>`;', body: 'Every frame is deterministic and side-effect free.' },
                  { kicker: '03 // PARALLELISM', title: 'rsvg-convert + FFmpeg CRF 18', code: 'await runPool(frames, 4, (f) => rsvgConvert(f.svg, f.png));', body: '30x faster vector rasterization with zero browser overhead.' },
                  { kicker: '04 // RESULT', title: 'Ship Viral Engineering Cinema', body: 'Open-Source MIT · 0 Runtime npm Dependencies · Reels Studio v4.2', accent: '#10B981' },
                ];

            if (slides.length < 3 || slides.length > 6) {
              throw new ReelsStudioError(
                ERROR_CODES.INPUT_INVALID,
                `x-carousel requires 3 to 6 slides (got ${slides.length}).`,
              );
            }

            const outDirRaw = flags['out-dir'] || (typeof flags.out === 'string' && !flags.out.endsWith('.png') ? flags.out : null);
            const baseDir = outDirRaw
              ? ensureDirSafe(outDirRaw)
              : flags.out
                ? ensureDirSafe(path.dirname(path.resolve(String(flags.out))))
                : null;

            if (!baseDir) {
              throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'x-carousel requires --out-dir <dir> (or --out <dir/slide.png>).');
            }

            const author = String(flags.author || dataObj.author || '@AgentSea · Reels Studio v4.1');
            const files = [];
            let rasterizer = 'rsvg-convert';

            await withSafeTempDir('reels-x-carousel', async (tmpDir) => {
              for (let i = 0; i < slides.length; i++) {
                const svg = buildXCarouselSlideSvg(slides[i], i, slides.length, author);
                const tmpSvg = path.join(tmpDir, `slide-${i + 1}.svg`);
                const tmpPng = path.join(tmpDir, `slide-${i + 1}.png`);
                fs.writeFileSync(tmpSvg, svg, 'utf8');
                rasterizer = await rasterizeSvgFile(tmpSvg, tmpPng, 1080, 1350);
                const destPng = path.join(baseDir, `slide-${String(i + 1).padStart(2, '0')}.png`);
                const published = publishStagedFile(tmpPng, destPng);
                files.push(published);
              }
            });

            return {
              ok: true,
              command: 'code-card',
              action: 'render',
              template: 'x-carousel',
              width: 1080,
              height: 1350,
              aspect: '4:5',
              slides_count: files.length,
              rasterizer,
              zero_chromium: true,
              elapsed_ms: Date.now() - t0,
              out_dir: baseDir,
              files,
            };
          }

          if (!flags.out || typeof flags.out !== 'string') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Missing required --out <card.png> for code-card "${templateId}".`);
          }

          const sources = [];
          let codeText = dataObj.code;
          if (flags.code !== undefined) {
            const c = readCodeOrFile(flags.code, '--code');
            codeText = c.text;
            if (c.filePath) sources.push(c.filePath);
          }
          let beforeText = dataObj.before;
          if (flags.before !== undefined) {
            const b = readCodeOrFile(flags.before, '--before');
            beforeText = b.text;
            if (b.filePath) sources.push(b.filePath);
          }
          let afterText = dataObj.after;
          if (flags.after !== undefined) {
            const a = readCodeOrFile(flags.after, '--after');
            afterText = a.text;
            if (a.filePath) sources.push(a.filePath);
          }

          const absOut = guardNotOverwriteSource(flags.out, sources);
          const W = Math.max(200, Math.round(Number(flags.width || dataObj.width || 1600)));
          const H = Math.max(200, Math.round(Number(flags.height || dataObj.height || 1000)));

          const svg = buildCodeCardSvg(templateId, {
            width: W,
            height: H,
            code: codeText,
            before: beforeText,
            after: afterText,
            title: flags.title || dataObj.title,
            subtitle: flags.subtitle || dataObj.subtitle,
            metric: flags.metric || dataObj.hero_metric,
            author: flags.author || dataObj.author,
            lang: flags.lang || dataObj.lang,
            variant: flags.variant || dataObj.variant,
            highlight: flags.highlight || dataObj.highlight,
            data: dataObj,
          });

          let rasterizer = 'rsvg-convert';
          const finalOut = await withSafeTempDir('reels-code-card', async (tmpDir) => {
            const tmpSvg = path.join(tmpDir, 'card.svg');
            const tmpPng = path.join(tmpDir, 'card.png');
            fs.writeFileSync(tmpSvg, svg, 'utf8');
            rasterizer = await rasterizeSvgFile(tmpSvg, tmpPng, W, H);
            if (flags['keep-svg']) {
              const svgDest = absOut.replace(/\.png$/i, '') + '.svg';
              safeWriteText(svgDest, svg, { sources });
            }
            return publishStagedFile(tmpPng, absOut, { sources });
          });

          return {
            ok: true,
            command: 'code-card',
            action: 'render',
            template: templateId,
            variant: templateId === 'visualize-value' ? String(flags.variant || dataObj.variant || 'signal-vs-noise') : null,
            width: W,
            height: H,
            rasterizer,
            zero_chromium: true,
            elapsed_ms: Date.now() - t0,
            out: finalOut,
          };
        }

        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown code-card subcommand "${sub}". Use ls or render.`);
      },
    });

    api.registerMcpTool({
      name: 'reels_code_card',
      description:
        'Render sharp viral X PNG cards in <0.3s via SVG + rsvg-convert (0 browser): code-snap, visualize-value (4 variants), bento-grid (5 cells), git-diff, arch-flow, and x-carousel (3-6 slides at 1080x1350).',
      inputSchema: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['ls', 'render'] },
          template: {
            type: 'string',
            enum: ['code-snap', 'visualize-value', 'bento-grid', 'git-diff', 'arch-flow', 'x-carousel'],
          },
          variant: {
            type: 'string',
            enum: ['signal-vs-noise', 'compound-loop', 'leverage-split', 'monolith-vs-modular'],
          },
          code: { type: 'string' },
          before: { type: 'string' },
          after: { type: 'string' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          author: { type: 'string' },
          lang: { type: 'string' },
          highlight: { type: 'string', description: 'Comma-separated 1-based line numbers to spotlight' },
          data: { description: 'JSON object or path to JSON data file' },
          slides: { description: 'Array of 3-6 slide objects for x-carousel' },
          width: { type: 'number' },
          height: { type: 'number' },
          out: { type: 'string' },
          out_dir: { type: 'string' },
        },
      },
      async handler(args) {
        const pos = [String(args.action)];
        if (args.action === 'render' && args.template) pos.push(String(args.template));
        return api.kernel.runCommand('code-card', pos, {
          ...(args.variant ? { variant: args.variant } : {}),
          ...(args.code !== undefined ? { code: args.code } : {}),
          ...(args.before !== undefined ? { before: args.before } : {}),
          ...(args.after !== undefined ? { after: args.after } : {}),
          ...(args.title ? { title: args.title } : {}),
          ...(args.subtitle ? { subtitle: args.subtitle } : {}),
          ...(args.author ? { author: args.author } : {}),
          ...(args.lang ? { lang: args.lang } : {}),
          ...(args.highlight ? { highlight: args.highlight } : {}),
          ...(args.data !== undefined ? { data: typeof args.data === 'string' ? args.data : JSON.stringify(args.data) } : {}),
          ...(args.slides !== undefined ? { slides: typeof args.slides === 'string' ? args.slides : JSON.stringify(args.slides) } : {}),
          ...(args.width !== undefined ? { width: args.width } : {}),
          ...(args.height !== undefined ? { height: args.height } : {}),
          ...(args.out ? { out: args.out } : {}),
          ...(args.out_dir ? { 'out-dir': args.out_dir } : {}),
        });
      },
    });

    // ------------------------------------------------------------------------
    // 4. reels ffmpeg-viral <ls|apply|xfade-chain>
    // ------------------------------------------------------------------------
    api.registerCommand({
      name: 'ffmpeg-viral',
      summary: '12 viral FFmpeg filter_complex recipes & mathematical multi-clip xfade/acrossfade chain engine',
      usage: 'reels ffmpeg-viral <ls|apply|xfade-chain> [inputs...] --out <out.mp4> [--preset screen-studio-zoom] [--transition custom-iris] [--duration 0.45]',
      async run({ args, flags }) {
        const sub = String(args[0] || 'ls').trim();

        if (sub === 'ls' || sub === 'list') {
          return {
            ok: true,
            command: 'ffmpeg-viral',
            action: 'ls',
            presets_count: FFMPEG_VIRAL_PRESETS.length,
            presets: FFMPEG_VIRAL_PRESETS,
            xfade_transitions: XFADE_TRANSITIONS,
          };
        }

        if (sub === 'apply') {
          const inputPath = args[1] || flags.input;
          if (!inputPath || typeof inputPath !== 'string') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Usage: reels ffmpeg-viral apply <input.mp4> --preset <id> --out <out.mp4>');
          }
          const preset = String(flags.preset || '').trim();
          if (!preset) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Missing required --preset <id> for ffmpeg-viral apply.');
          }
          if (!flags.out || typeof flags.out !== 'string') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Missing required --out <out.mp4> for ffmpeg-viral apply.');
          }
          const params = parseJsonOrFile(flags.params, '--params') || {};
          const comparePath = typeof flags.compare === 'string' ? flags.compare : undefined;

          return applyViralFfmpegPreset({
            inputPath,
            preset,
            outPath: flags.out,
            comparePath,
            params,
          });
        }

        if (sub === 'xfade-chain') {
          const clipList = args.slice(1).filter(Boolean);
          if (clipList.length === 0 && flags.clips) {
            const parsed = Array.isArray(flags.clips)
              ? flags.clips
              : String(flags.clips).split(',').map((s) => s.trim()).filter(Boolean);
            clipList.push(...parsed);
          }
          if (!flags.out || typeof flags.out !== 'string') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Missing required --out <out.mp4> for xfade-chain.');
          }
          const transition = String(flags.transition || 'slideleft').trim();
          const transitionDuration = flags.duration !== undefined ? Number(flags.duration) : 0.45;

          return runXfadeChain({
            clipPaths: clipList,
            outPath: flags.out,
            transition,
            transitionDuration,
          });
        }

        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown ffmpeg-viral subcommand "${sub}". Use ls, apply, or xfade-chain.`);
      },
    });

    api.registerMcpTool({
      name: 'reels_ffmpeg_viral',
      description:
        'Apply any of 12 viral FFmpeg filter_complex recipes (screen-studio-zoom, whip-pan-blur, film-halation, crt-phosphor, glitch-rgb, speed-ramp, audiogram-wave, vignette-cinema, split-wipe-ab, shutter-ghost, focus-spotlight, anamorphic-flare) or build an exact ffprobe-timed multi-clip xfade + acrossfade chain (including mathematical custom-iris & custom-diamond).',
      inputSchema: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['ls', 'apply', 'xfade-chain'] },
          input: { type: 'string', description: 'Input video path for apply' },
          preset: { type: 'string', description: 'Preset ID from ls for apply' },
          compare: { type: 'string', description: 'Second video path for split-wipe-ab' },
          params: { description: 'Optional JSON object or JSON string of preset parameters' },
          clips: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ordered array of 2+ clip paths for xfade-chain',
          },
          transition: {
            type: 'string',
            enum: [
              'slideleft',
              'zoomin',
              'circleopen',
              'smoothleft',
              'wipeup',
              'pixelize',
              'radial',
              'custom-iris',
              'custom-diamond',
            ],
          },
          duration: { type: 'number', description: 'Transition overlap duration in seconds (default: 0.45)' },
          out: { type: 'string', description: 'Output MP4 path' },
        },
      },
      async handler(args) {
        const pos = [String(args.action)];
        if (args.action === 'apply' && args.input) pos.push(String(args.input));
        if (args.action === 'xfade-chain' && Array.isArray(args.clips)) {
          pos.push(...args.clips.map(String));
        }
        return api.kernel.runCommand('ffmpeg-viral', pos, {
          ...(args.preset ? { preset: args.preset } : {}),
          ...(args.compare ? { compare: args.compare } : {}),
          ...(args.params !== undefined ? { params: typeof args.params === 'string' ? args.params : JSON.stringify(args.params) } : {}),
          ...(args.transition ? { transition: args.transition } : {}),
          ...(args.duration !== undefined ? { duration: args.duration } : {}),
          ...(args.out ? { out: args.out } : {}),
        });
      },
    });
  },
};
