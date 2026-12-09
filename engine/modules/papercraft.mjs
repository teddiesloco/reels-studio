// Reels Studio v3.3 — Pop-Up Papercraft 3D/2D Diorama & Reels Module (MIT)
// Bundled MIT 3D/2D diorama engine with:
// - Offline Three.js r187 ESM runtime (zero CDN dependency)
// - Adaptive WebGL backend selector (macOS Metal ANGLE / Linux Mesa llvmpipe / SwiftShader)
// - 9:16 Reels (1080x1920, 30fps) diorama preset with procedural paper foley & felt-piano score
// - Clean die-cut cardstock brand badge compositor (ZERO_WATERMARK=true enforced)
// - Paper-look quality metrics (measure.py) & 16 progressive craft guides

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { REPO_ROOT, VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  publishTransaction,
  safeWriteText,
  withSafeTempDir,
} from '../core/paths.mjs';
import { findPythonWithPackage } from '../core/python-runtime.mjs';

export const PAPERCRAFT_SCRIPTS_ROOT = path.join(REPO_ROOT, 'scripts', 'papercraft');
export const PAPERCRAFT_ASSETS_ROOT = path.join(PAPERCRAFT_SCRIPTS_ROOT, 'assets');
export const PAPERCRAFT_DOCS_ROOT = path.join(REPO_ROOT, 'docs', 'papercraft');

export const PAPERCRAFT_GUIDES = Object.freeze([
  { id: 'look', file: 'look.md', title: 'Material Model, Matte Lighting, Shadows & Macro Lens' },
  { id: 'structures', file: 'structures.md', title: 'Pop-Up Structure Types (Cards, Crosses, Boxes, Prisms, Platforms)' },
  { id: 'mechanisms', file: 'mechanisms.md', title: 'Hinges, Flat-Stack Order, Character Layers & Built Ground' },
  { id: 'motion', file: 'motion.md', title: 'Springs, Wind Sway, Choreography & Living World' },
  { id: 'palettes', file: 'palettes.md', title: 'Deriving Subject Palettes & Paper Stock' },
  { id: 'sound', file: 'sound.md', title: 'Procedural Paper Foley & Felt-Piano Storybook Score' },
  { id: 'three-js', file: 'three-js.md', title: 'Three.js r187 Pop-Up World Engineering & Performance' },
  { id: 'web-2d', file: 'web-2d.md', title: 'Canvas 2D Pitched Pop-Up Worlds' },
  { id: 'paper-ui', file: 'paper-ui.md', title: 'Cut-Paper Typography, Cards & UI Craft' },
  { id: 'procedural-art', file: 'procedural-art.md', title: 'Layered Cardstock Prints, Motifs & Cutouts' },
  { id: 'formats', file: 'formats.md', title: 'Aspect Ratios, 9:16 Safe Areas & MP4 Export' },
  { id: 'worlds', file: 'worlds.md', title: 'Layout, Leading Lines, Landmarks & Density' },
  { id: 'gallery', file: 'gallery.md', title: 'Quality Bar & Five Reference World Briefs' },
  { id: 'image-gen', file: 'image-gen.md', title: 'Optional Reference Concepts & Cutout Extraction' },
  { id: 'engines', file: 'engines.md', title: 'Choosing Between 3D, 2D & Hybrid Engines' },
  { id: 'process', file: 'process.md', title: 'End-to-End Paper Craft Production Loop' },
]);

const VALID_MODES = new Set(['3d', '2d']);
const VALID_PRESETS = new Set(['reel-9x16', 'countryside-3d', 'popup-2d']);
const VALID_MOODS = new Set(['day', 'golden', 'dusk', 'night']);
const VALID_GL_BACKENDS = new Set(['auto', 'metal', 'llvmpipe', 'swiftshader', 'd3d11']);
const VALID_PROFILES = new Set(['storybook', 'dusk', 'night', 'flat']);
const NAMED_SIZES = new Set([
  '720p', '1080p', '1440p', '4k', 'uhd',
  'vertical', 'reel', 'reels', 'story', 'tiktok', 'shorts',
  'reel-hd', 'feed', 'portrait', 'grid', 'square', 'ultrawide', 'flat', 'scope',
]);

let cachedPlaywrightPy = undefined;
let cachedPilPy = undefined;

function pythonHasModules(pyBin, mods) {
  try {
    const expr = `import ${mods.join(', ')}`;
    const r = spawnSync(pyBin, ['-c', expr], { encoding: 'utf8', timeout: 5000 });
    return r.status === 0;
  } catch {
    return false;
  }
}

function resolvePythonForModules(mods, extraEnvVars, cacheVal) {
  const foundRuntime = findPythonWithPackage(mods, extraEnvVars);
  if (foundRuntime) return foundRuntime;
  if (cacheVal !== undefined && cacheVal) return cacheVal;

  const probes = [
    ...extraEnvVars.map((k) => process.env[k]),
    process.env.REELS_STUDIO_PYTHON,
    whichBin(['python3', 'python']),
    '/usr/bin/python3',
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    whichBin(['python3.12']),
    whichBin(['python3.11']),
  ].filter(Boolean);

  const seen = new Set();
  for (const cand of probes) {
    const abs = path.resolve(String(cand));
    if (seen.has(abs) || !fs.existsSync(abs)) continue;
    seen.add(abs);
    if (pythonHasModules(abs, mods)) return abs;
  }
  return null;
}

function resolvePlaywrightPython() {
  const py = resolvePythonForModules(
    ['playwright'],
    ['PAPERCRAFT_PYTHON', 'REELS_STUDIO_PLAYWRIGHT_PYTHON', 'DIRECTOR3D_PYTHON'],
    cachedPlaywrightPy,
  );
  if (py) {
    cachedPlaywrightPy = py;
    return py;
  }
  throw new ReelsStudioError(
    ERROR_CODES.TOOL_MISSING,
    'Python 3 with Playwright is required for papercraft render',
    { hint: 'Install playwright in your Python runtime or set PAPERCRAFT_PYTHON / REELS_STUDIO_PLAYWRIGHT_PYTHON.' },
  );
}

function resolveMetricsPython() {
  const py = resolvePythonForModules(
    ['PIL', 'numpy'],
    ['PAPERCRAFT_PYTHON', 'REELS_STUDIO_PLAYWRIGHT_PYTHON'],
    cachedPilPy,
  );
  if (py) {
    cachedPilPy = py;
    return py;
  }
  throw new ReelsStudioError(
    ERROR_CODES.TOOL_MISSING,
    'Python 3 with Pillow and NumPy is required for papercraft measure',
    { hint: 'Install pillow and numpy in your Python runtime or set PAPERCRAFT_PYTHON.' },
  );
}

function resolvePilOnlyPython() {
  return resolvePythonForModules(
    ['PIL'],
    ['PAPERCRAFT_PYTHON', 'REELS_STUDIO_PLAYWRIGHT_PYTHON'],
    undefined,
  );
}

function guardNoWatermark(flags = {}) {
  const wm = flags?.watermark;
  if (wm !== undefined && wm !== false && wm !== null && String(wm).trim().toLowerCase() !== 'false') {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'watermark is forbidden in Reels Studio (ZERO_WATERMARK=true)',
      { hint: 'Remove --watermark. Use --brand "YourBrand" for clean cardstock header labeling.' },
    );
  }
}

function normalizeBrand(rawBrand) {
  if (rawBrand === false || rawBrand === null) return '';
  if (rawBrand === undefined) return 'Reels Studio';
  const cleaned = String(rawBrand).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!cleaned || cleaned.toLowerCase() === 'none' || cleaned.toLowerCase() === 'false') return '';
  return cleaned.slice(0, 48);
}

function sanitizeText(raw, fallback = '', maxLen = 120) {
  const s = String(raw ?? fallback).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return (s || fallback).slice(0, maxLen);
}

function validateSizeSpec(rawSize) {
  const s = String(rawSize || 'reel').trim().toLowerCase();
  if (NAMED_SIZES.has(s)) return s;
  if (/^\d{2,4}x\d{2,4}$/.test(s)) {
    const [w, h] = s.split('x').map(Number);
    if (w >= 64 && w <= 4096 && h >= 64 && h <= 4096) return s;
  }
  if (/^\d{1,3}:\d{1,3}$/.test(s)) {
    const [a, b] = s.split(':').map(Number);
    if (a >= 1 && b >= 1) return s;
  }
  throw new ReelsStudioError(
    ERROR_CODES.INPUT_INVALID,
    `Invalid papercraft --size "${rawSize}" (expected reel, 1080p, 4k, square, WxH, or W:H)`,
  );
}

function validateShotSpec(rawShot) {
  const s = String(rawShot || '').trim();
  if (!s || s.startsWith('-') || !/^[A-Za-z0-9_.:,=;+-]+$/.test(s)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid papercraft --shot specification: "${rawShot}"`);
  }
  return s;
}

function parseSizeDimensions(sizeSpec) {
  const table = {
    '720p': [1280, 720],
    '1080p': [1920, 1080],
    '1440p': [2560, 1440],
    '4k': [3840, 2160],
    uhd: [3840, 2160],
    vertical: [1080, 1920],
    reel: [1080, 1920],
    reels: [1080, 1920],
    story: [1080, 1920],
    tiktok: [1080, 1920],
    shorts: [1080, 1920],
    'reel-hd': [1440, 2560],
    feed: [1080, 1350],
    portrait: [1080, 1350],
    grid: [1080, 1440],
    square: [1080, 1080],
    ultrawide: [2560, 1080],
    flat: [1998, 1080],
    scope: [2048, 858],
  };
  const low = String(sizeSpec).toLowerCase();
  if (table[low]) return table[low];
  if (low.includes('x')) {
    const [w, h] = low.split('x').map(Number);
    return [w, h];
  }
  if (low.includes(':')) {
    const [rw, rh] = low.split(':').map(Number);
    if (rw <= rh) return [1080, Math.round((1080 * rh) / rw)];
    return [Math.round((1080 * rw) / rh), 1080];
  }
  return [1080, 1920];
}

function isVideoShotSpec(shotSpec) {
  const s = String(shotSpec || '').split(':').pop();
  return /^(timeline|video|route)=/.test(s);
}

function shotFileStem(shotSpec) {
  const raw = String(shotSpec || 'overview');
  const beforeEq = raw.split('=')[0];
  if (beforeEq.includes(':')) {
    return beforeEq.split(':')[0] || 'clip';
  }
  const [key, arg = ''] = raw.split('=');
  if (key === 'mood') return `mood-${arg}`;
  if (key === 'look') return `look-${arg.split(',').slice(0, 2).map((n) => String(Number(n))).join('_')}`;
  if (key === 'spot') return `spot-${arg.split(',')[0]}`;
  if (key === 'at') return `at-${arg.split(',').map((n) => String(Number(n))).join('_')}`;
  if (key === 'time') return `time-${String(Number(arg.split(',')[0] || 0))}`;
  return key || 'overview';
}

function assertNotSymlinkTree(targetPath, label) {
  const abs = path.resolve(String(targetPath || ''));
  try {
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink ${label}: ${targetPath}`);
    }
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
    if (err.code !== 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect ${label} "${targetPath}": ${err.message}`);
    }
  }
  return abs;
}

function requireRegularNonSymlinkFile(filePath, label) {
  const abs = assertNotSymlinkTree(filePath, label);
  if (!filePath || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} not found: ${filePath || '(empty)'}`);
  }
  return abs;
}

function copyTreeContained(srcDir, dstDir, boundaryRoot) {
  ensureDirSafe(dstDir, boundaryRoot);
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = ensureContainedNonSymlink(path.join(dstDir, entry.name), boundaryRoot);
    const st = fs.lstatSync(srcPath);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      copyTreeContained(srcPath, dstPath, boundaryRoot);
    } else if (st.isFile()) {
      const data = fs.readFileSync(srcPath);
      fs.writeFileSync(dstPath, data);
    }
  }
}

function safeJsonEmbed(val) {
  return JSON.stringify(val)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildOfflineHtml({ mode, title, config }) {
  const safeTitle = String(title || 'Pop-Up Papercraft').replace(/[<>&"]/g, '');
  if (mode === '2d') {
    return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle} — Papercraft 2D</title>
<link rel="icon" href="data:,">
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #cfc4a1; }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; }
  .hint { position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%); font: italic 14px/1.3 Georgia, serif;
          color: #fff6e4; opacity: .85; letter-spacing: .03em; pointer-events: none; text-shadow: 0 1px 3px #5a3a20; }
</style>
<script type="importmap">{ "imports": { "papercraft/": "./" } }</script>
</head>
<body>
<canvas id="c"></canvas>
<div class="hint" id="hint">arrows / WASD to walk - click to fold flat</div>
<script>window.PAPERCRAFT_CONFIG = ${safeJsonEmbed(config)};</script>
<script type="module" src="./scene.js"></script>
</body>
</html>
`;
  }

  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle} — Papercraft 3D</title>
<link rel="icon" href="data:,">
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #c9b27e; }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; cursor: grab; }
  .hint { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); font: italic 14px/1.3 Georgia, 'Times New Roman', serif;
          color: #fff6e4; opacity: .85; letter-spacing: .03em; pointer-events: none; text-shadow: 0 1px 3px #5a3a20; }
</style>
<script type="importmap">{ "imports": { "three": "./vendor/three.module.min.js", "papercraft/": "./" } }</script>
</head>
<body>
<div class="hint" id="hint">pop-up papercraft 3D - drag to look around</div>
<script>window.PAPERCRAFT_CONFIG = ${safeJsonEmbed(config)};</script>
<script type="module" src="./scene.js"></script>
</body>
</html>
`;
}

function buildReel9x16SceneJs({ mood = 'golden', duration = 8 }) {
  const safeMood = VALID_MOODS.has(mood) ? mood : 'golden';
  const safeDur = Math.max(2, Math.min(60, Number(duration) || 8));
  return `// Reels Studio v3.3 — Pop-Up Papercraft 9:16 Coastal Lighthouse & Workshop Diorama (MIT)
// Offline Three.js r187 papercraft engine with choreographed camera, mood transition & procedural score.
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { makeCard, layeredCard, prismFold, clusterLayout } from 'papercraft/lib/paperkit-3d.js';
import * as EX from 'papercraft/examples/countryside.js';
import { boxHouse, bridge } from 'papercraft/examples/built-ground.js';
import { renderScoreOffline } from 'papercraft/lib/paper-music.js';
import { createLife } from 'papercraft/lib/paper-life.js';
import { createHarness } from './harness.js';

const CFG = window.PAPERCRAFT_CONFIG || {};
const TARGET_DUR = Math.max(2, Number(CFG.duration) || ${safeDur});
const START_MOOD = ${JSON.stringify(safeMood)} === 'night' ? 'night' : 'dusk';
const END_MOOD = ${JSON.stringify(safeMood)} === 'night' ? 'dusk' : (${JSON.stringify(safeMood)} === 'day' ? 'day' : 'golden');

const C = {
  ground: '#d6c8a8',
  wash: '#b3b98e',
  washWarm: '#dccfa9',
  sand: '#e9d8b4',
  path: '#f3e7ca',
  sea: '#3c9a92',
  seaDeep: '#256c6a',
  foam: '#f7efda',
  cliff: '#9e7c5a',
  wall: '#f2dec0',
  lighthouseRed: '#c84b36',
  lighthouseCream: '#f6ebd2',
  roofTerracotta: '#c7513a',
  roofAmber: '#ad6538',
  window: '#ffc860',
  door: '#3b746a',
  pine: '#4f7642',
  leafA: '#df8530',
  leafB: '#c5522c',
  leafC: '#dfa23a',
  bush: '#3f866e',
  bushB: '#819752',
  stone: '#bba88a',
  wood: '#a5673a',
  ink: '#3a2414',
};

const coastX = (z) => -8.5 + Math.sin(z * 0.14) * 3.2 + Math.cos(z * 0.22 + 0.7) * 2.1;
const pathX = (z) => 3.5 + z * 0.35 + Math.sin(z * 0.16 + 0.9) * 2.2;

const H = createHarness({
  ground: C.ground,
  bounds: { x0: -64, x1: 64, z0: -64, z1: 42 },
  view: { pitch: 44, dist: 56, fov: 27, target: [-1.5, 2.5, -3.5], closer: 1.24 },
  subject: [-2.0, 2.8, -3.5],
  mood: START_MOOD,
  autoOpen: false,
  roam: true,
  crossTurn: 38,
  lens: { focusBand: 0.36, ramp: 0.3, maxBlur: 15, contrast: 1.16, saturation: 1.02 },
});

const D = P2.draw2;
let rnd = P2.rng(109);
const between = (a, b) => a + rnd() * (b - a);
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / Math.max(1e-4, b - a)));
  return t * t * (3 - 2 * t);
};

// ---- 1. Printed Watercolor & Torn-Paper Ground Sheet --------------------------------------------------------------
H.printGround(({ g, ppu, X, Z, washes, torn, ribbon, drifts }) => {
  washes([C.washWarm, C.wash, C.washWarm, C.sand]);

  // Coastal harbor sea occupying the left/west bay with layered torn paper waves
  const seaPoly = [[-68, -66]];
  for (let z = -66; z <= 44; z += 2.2) seaPoly.push([coastX(z) + 1.8, z]);
  seaPoly.push([-68, 44]);
  torn(seaPoly, C.sand);

  const waterPoly = [[-68, -66]];
  for (let z = -66; z <= 44; z += 2.0) waterPoly.push([coastX(z), z]);
  waterPoly.push([-68, 44]);
  torn(waterPoly, C.sea);

  const deepPoly = [[-68, -66]];
  for (let z = -66; z <= 44; z += 2.4) deepPoly.push([coastX(z) - 5.2, z]);
  deepPoly.push([-68, 44]);
  torn(deepPoly, C.seaDeep);

  // Crisp cream foam wave ribbon & concentric paper wave arcs
  ribbon((z) => coastX(z) - 0.35, 0.75, P2.rgba(C.foam, 0.85), -64, 42);

  g.strokeStyle = P2.rgba(C.foam, 0.35);
  g.lineWidth = 0.18 * ppu;
  for (let wz = -48; wz <= 30; wz += 6.5) {
    const cx = coastX(wz) - 4.5 - (Math.abs(wz) % 5);
    g.beginPath();
    g.moveTo(X(cx - 3.0), Z(wz));
    g.quadraticCurveTo(X(cx), Z(wz + 1.2), X(cx + 3.0), Z(wz));
    g.stroke();
  }

  // Winding cream cobblestone path up to the lighthouse headland
  ribbon(pathX, 3.0, C.path, -42, 32);

  drifts((px, py) => {
    g.fillStyle = P2.rgba(C.wash, 0.22);
    g.beginPath();
    g.arc(px, py, 0.14 * ppu, 0, Math.PI * 2);
    g.fill();
  }, { n: 2400 });
});

// ---- 2. Custom Papercraft Coastal Structures ----------------------------------------------------------------------
const stonePrint = (P) => {
  P.gradient(P2.shade(C.stone, 0.12), P2.shade(C.stone, -0.14), 0.5);
  P.marks('brick', { color: P2.shade(C.stone, -0.45), alpha: 0.45, size: 0.08 });
  P.innerShade(P2.shade(C.stone, -0.55), { alpha: 0.35, blurPx: 8 });
};

const lighthouseWallPaint = (stripeIdx) => (P) => {
  const { box, g } = P;
  P.gradient(C.lighthouseCream, P2.shade(C.lighthouseCream, -0.08), 0.5);
  P.draw(() => {
    const bands = 5;
    for (let i = 0; i < bands; i++) {
      if ((i + stripeIdx) % 2 === 1) {
        g.fillStyle = C.lighthouseRed;
        g.fillRect(box.x0 - 1, box.y0 + (box.h * i) / bands, box.w + 2, (box.h / bands) * 0.92);
      }
    }
    // Lantern gallery window band near the top
    g.fillStyle = C.ink;
    g.fillRect(box.x0 - 1, box.y0 + box.h * 0.78, box.w + 2, box.h * 0.06);
    g.fillStyle = '#ffd978';
    g.fillRect(box.x0 + box.w * 0.2, box.y0 + box.h * 0.84, box.w * 0.6, box.h * 0.13);
  });
  P.glow((gc) => {
    gc.fillRect(box.x0 + box.w * 0.2, box.y0 + box.h * 0.84, box.w * 0.6, box.h * 0.13);
  });
  P.innerShade('#4a2614', { alpha: 0.25, blurPx: 7 });
};

const lighthouseRoofPaint = (P) => {
  P.gradient(C.roofTerracotta, P2.shade(C.roofTerracotta, -0.2), 0.4);
  P.marks('scallop', { color: P2.shade(C.roofTerracotta, -0.4), alpha: 0.45, size: 0.12 });
  P.innerShade('#3a180c', { alpha: 0.35, blurPx: 6 });
};

const K = {
  pine: () => {
    const h = between(7.0, 9.5);
    return [P2.roughen(EX.shape.pine(rnd, { w: h * 0.62, h }), rnd), EX.paintPine({ leaf: C.pine, trunk: '#6b4228', ink: C.ink })];
  },
  tree: () => {
    const h = between(6.5, 8.8);
    const col = [C.leafA, C.leafB, C.leafC][Math.floor(rnd() * 3)];
    return [P2.roughen(EX.shape.tree(rnd, { w: h * 0.8, h, lobes: 8, canopy: 0.74, trunk: 0.24 }), rnd), EX.paintTree({ leaf: col, trunk: '#6b4228', ink: C.ink }, { trunkTop: 0.25 })];
  },
  rock: () => {
    const w = between(3.4, 5.0);
    return [P2.roughen(P2.shape.mound(rnd, { w, h: w * 0.56, lobes: 4, depth: 0.12 }), rnd), EX.paintRock({ stone: C.stone, ink: C.ink })];
  },
  flowers: () => [
    P2.roughen(P2.shape.mound(rnd, { w: 5.2, h: 1.9, lobes: 10, depth: 0.22 }), rnd),
    EX.paintBush({ leaf: '#6d9158' }, { bands: 0, flowers: true, motifs: false }),
  ],
  tuft: () => [
    P2.shape.mound(rnd, { w: 3.2, h: 2.2, lobes: 7, depth: 0.42 }),
    EX.paintBush({ leaf: '#8a9b5a' }, { bands: 2, flowers: false, motifs: false }),
  ],
  lamp: () => [
    P2.fromDrawing((g) => {
      D.rect(g, -0.07, 0, 0.14, 2.3);
      D.rect(g, -0.22, 2.2, 0.44, 0.5, 0.06);
      D.poly(g, [[-0.3, 2.68], [0, 2.95], [0.3, 2.68]]);
      D.rect(g, -0.25, 0, 0.5, 0.14);
    }, { w: 0.7, h: 3.0, name: 'lamp' }),
    (P) => {
      const { box, g } = P;
      P.fill('#4a3424');
      P.draw(() => {
        g.fillStyle = '#ffd578';
        g.fillRect(box.x0 + box.w * 0.22, box.y0 + box.h * 0.74, box.w * 0.56, box.h * 0.14);
      });
      P.glow((gc) => {
        gc.fillRect(box.x0 + box.w * 0.22, box.y0 + box.h * 0.74, box.w * 0.56, box.h * 0.14);
      });
      P.innerShade('#1e120a', { alpha: 0.4, blurPx: 4 });
    },
  ],
  boat: () => [
    P2.fromDrawing((g) => {
      D.poly(g, [[-1.05, 0.34], [1.05, 0.34], [0.66, 0], [-0.66, 0]]);
      D.rect(g, -0.04, 0.32, 0.08, 1.35);
      D.poly(g, [[0.0, 0.48], [0.0, 1.62], [0.78, 0.55]]);
    }, { w: 2.2, h: 1.75, name: 'boat' }),
    (P) => {
      const { box, g } = P;
      P.fill('#f5ebd0');
      P.marks('stripe', { color: C.lighthouseRed, alpha: 0.6, size: 0.09 });
      P.draw(() => {
        g.fillStyle = '#9e3c28';
        g.fillRect(box.x0 - 1, box.y0 - 1, box.w + 2, box.h * 0.21 + 1);
      });
      P.innerShade('#4a2410', { alpha: 0.32, blurPx: 6 });
    },
  ],
};

function bushStack(x, z, { yaw = 0, scale = 1, sway = 0.6 } = {}) {
  const w = between(5.0, 6.8);
  const col = rnd() < 0.55 ? C.bush : C.bushB;
  const inner = P2.mix(col, '#f0d8a8', 0.48);
  const node = layeredCard([
    { pts: P2.roughen(P2.shape.mound(rnd, { w, h: w * 0.42, lobes: 6, depth: 0.2 }), rnd), paint: EX.paintBush({ leaf: P2.shade(col, -0.08) }, { bands: 0, motifs: false, grass: false }) },
    { pts: P2.roughen(P2.shape.mound(rnd, { w: w * 0.72, h: w * 0.3, lobes: 5, depth: 0.14 }), rnd), paint: EX.paintBush({ leaf: inner, stem: P2.shade(col, -0.35) }, { bands: 0 }), z: 0.38 },
  ], H.cardOpts(x, z, scale));
  return H.popup(null, null, { node, height: w * 0.42, x, z, yaw, scale, sway });
}

// ---- 3. Place Hero Landmarks & Diorama World ----------------------------------------------------------------------
const keepOut = [];
const mark = (x, z, r) => keepOut.push([x, z, r]);
const free = (x, z, m = 0) => x > coastX(z) + 2.4 + m && Math.abs(x - pathX(z)) > 2.2 + m && keepOut.every(([kx, kz, r]) => Math.hypot(x - kx, z - kz) > r + m);

// Folded Hexagonal Lighthouse (focal hero of the 9:16 diorama)
const lhX = coastX(-5) + 4.4;
const lhZ = -5.5;
const hexFoot = Array.from({ length: 6 }, (_, i) => {
  const a = (i / 6) * Math.PI * 2;
  return [Math.cos(a) * 2.1, Math.sin(a) * 2.1];
});
const lighthouseNode = prismFold(hexFoot, {
  h: 11.2,
  roof: 'pyramid',
  roofH: 2.6,
  paper: H.paper,
  seed: 31,
  center: true,
  paints: {
    wall: [lighthouseWallPaint(0), lighthouseWallPaint(1)],
    roof: lighthouseRoofPaint,
  },
  print: H.cardOpts(lhX, lhZ),
});
const lhHinge = H.popup(null, null, { node: lighthouseNode, height: 13.8, x: lhX, z: lhZ, yaw: 0.25 });
H.glowing(lhHinge.group);
H.lamp(lhX + 0.5, 10.2, lhZ + 1.8, 1.4, 18);
mark(lhX, lhZ, 5.2);
H.spots.lighthouse = [lhX, lhZ];

// Maker's Craft Cottage next to the lighthouse path
const cotX = pathX(1) + 5.0;
const cotZ = 0.5;
const cotNode = boxHouse({
  w: 5.2,
  d: 4.0,
  wallH: 3.4,
  roofH: 2.6,
  windows: 2,
  colors: { wall: C.wall, roof: C.roofAmber, window: C.window, door: C.door, ink: C.ink },
  paper: H.paper,
  seed: 77,
  print: H.cardOpts(cotX, cotZ),
});
const cotHinge = H.popup(null, null, { node: cotNode, height: 6.0, x: cotX, z: cotZ, yaw: -0.28 });
H.glowing(cotHinge.group);
H.lamp(cotX - 1.2, 2.2, cotZ + 2.4, 1.0, 12);
mark(cotX, cotZ, 4.8);
H.spots.cottage = [cotX, cotZ];

// Wooden Pier extending over the turquoise cove
const pierX = coastX(4) - 2.0;
const pierZ = 4.2;
const pierNode = bridge({
  span: 8.6,
  width: 2.6,
  rampAngle: 14,
  crownAngle: 2,
  railH: 0.9,
  style: 'wood',
  colors: { wood: C.wood, stone: C.stone },
  paper: H.paper,
  seed: 51,
  print: H.cardOpts(pierX, pierZ),
});
H.popup(null, null, { node: pierNode, height: 2.5, x: pierX, z: pierZ, yaw: 1.42, self: true });
mark(pierX, pierZ, 4.5);

// Glowing Lantern Posts along the path
for (const lz of [-9, -2, 6]) {
  const lx = pathX(lz) - 2.1;
  const lh = H.popup(...K.lamp(), { x: lx, z: lz, yaw: 0.1 });
  H.glowing(lh.group);
  H.lamp(lx, 2.6, lz + 0.5, 0.8, 10);
  mark(lx, lz, 1.8);
}

// Miniature Paper Sailboats anchored in the cove
const life = createLife({ scene: H.scene, camera: H.camera, heroHeight: 3.6, seed: 88, wind: [0.9, 0.42] });
for (const [bz, off, yaw, sc] of [[-12, -5.8, 0.35, 1.15], [1, -7.2, -0.25, 1.0], [10, -5.2, 0.2, 0.9]]) {
  const bx = coastX(bz) + off;
  const bh = H.popup(...K.boat(), { x: bx, z: bz, yaw, scale: sc, sway: 0.45 });
  life.critter(bh.group, { behaviour: 'float', roam: 0.8 });
}

// Layered headland rocks & lush coastal trees/bushes
for (let gz = -44; gz <= 22; gz += 4.2) {
  for (let gx = -32; gx <= 34; gx += 4.2) {
    rnd = P2.rng(((Math.imul(gx + 100, 73856093) ^ Math.imul(gz + 100, 19349663)) >>> 0));
    const x = gx + (rnd() - 0.5) * 2.8;
    const z = gz + (rnd() - 0.5) * 2.8;
    if (!H.inFrame(x, z, 0.35, 4) || !free(x, z, 0.9)) continue;
    const roll = rnd();
    if (roll < 0.28) {
      H.popup(...(rnd() < 0.55 ? K.pine() : K.tree()), { x, z, cross: true, sway: 0.7 });
      mark(x, z, 2.8);
    } else if (roll < 0.52) {
      bushStack(x, z, { yaw: (rnd() - 0.5) * 0.5, scale: 0.72 + rnd() * 0.28 });
      mark(x, z, 2.2);
    } else if (roll < 0.76) {
      H.popup(...K.flowers(), { x, z, scale: 0.7 + rnd() * 0.2, sway: 0.5 });
    } else {
      H.popup(...(rnd() < 0.5 ? K.rock() : K.tuft()), { x, z, scale: 0.7 + rnd() * 0.25 });
    }
  }
}

// Framing miniature foreground foliage along the bottom edge of the vertical frame
rnd = P2.rng(404);
for (const [sx, dz, s, kind] of [[-0.95, 4.5, 1.7, 'tree'], [-0.35, 6.2, 1.5, 'bush'], [0.42, 6.4, 1.4, 'bush'], [0.95, 5.0, 1.8, 'pine']]) {
  const p = H.groundAt(sx, -1);
  if (!p) continue;
  const x = p.x;
  const z = p.z + dz;
  if (kind === 'bush') bushStack(x, z, { scale: s, yaw: (rnd() - 0.5) * 0.4 });
  else H.popup(...(kind === 'pine' ? K.pine() : K.tree()), { x, z, cross: true, scale: s, sway: 0.65 });
}

// Living world atmosphere: coastal breeze leaves, gulls, cottage chimney smoke, drifting cloud shadows
const chimneys = cotNode.userData?.chimneyTop ? [cotNode.userData.chimneyTop] : [];
life.fallers({ count: 36, cut: 'leaf', colors: [C.leafA, C.leafB, C.leafC, C.foam], size: [0.18, 0.28], land: 7 });
life.flock({ size: 5, height: 4.5, colors: ['#f7f2e8', '#ebe2cf'] });
if (chimneys.length) life.puffs({ at: chimneys, perEmitter: 3, life: 4.2, rise: 0.45, size: [0.22, 0.44], colors: ['#f4ebd8', '#ece0ca'] });
life.cloudShadows({ count: 3 });
life.reset(H.target);
H.onStep((t, dt) => life.update(dt, H.target));
H.onRestart(() => life.reset(H.target));

// ---- 4. Choreographed Pop-Up Timeline, Camera Sweep & Procedural Felt-Piano Score ---------------------------------
H.cue(0.12, () => H.setOpen(true));

H.setCameraController((t, dt, ctx) => {
  const kCam = smooth(0, TARGET_DUR, t);
  const kMood = smooth(0.35, Math.min(TARGET_DUR * 0.6, 3.8), t);
  H.mixMood(START_MOOD, END_MOOD, kMood);

  const az = -0.24 + kCam * 0.46;
  const pitch = (45.0 - Math.sin(kCam * Math.PI) * 3.5) * (Math.PI / 180);
  const dist = 56.0 - kCam * 8.5;

  ctx.target.set(-1.5 + kCam * 1.4, 2.4 + smooth(0.2, 2.2, t) * 1.1, -3.5 + kCam * 1.6);
  ctx.camera.position.set(
    ctx.target.x + Math.sin(az) * Math.cos(pitch) * dist,
    ctx.target.y + Math.sin(pitch) * dist,
    ctx.target.z + Math.cos(az) * Math.cos(pitch) * dist,
  );
  ctx.camera.lookAt(ctx.target);
  ctx.fitShadow(ctx.lights, ctx.target);
});

const STORYBOOK_SCORE = {
  bpm: 78,
  seed: 2026,
  gain: 0.58,
  bars: [
    {
      beats: 4,
      chord: [60, 64, 67, 71],
      bass: [[0, 48, 0.24], [2, 55, 0.20]],
      melody: [[0.5, 72, 0.25], [1.5, 74, 0.22], [2.5, 76, 0.26], [3.5, 79, 0.24]],
    },
    {
      beats: 4,
      chord: [57, 60, 64, 69],
      bass: [[0, 45, 0.24], [2, 52, 0.20]],
      melody: [[0.5, 76, 0.24], [1.5, 72, 0.22], [2.5, 71, 0.25], [3.5, 69, 0.22]],
    },
    {
      beats: 4,
      chord: [53, 57, 60, 65],
      bass: [[0, 41, 0.24], [2, 48, 0.20]],
      melody: [[0.5, 69, 0.25], [1.5, 72, 0.24], [2.5, 74, 0.26], [3.5, 76, 0.23]],
    },
    {
      beats: 4,
      chord: [55, 59, 62, 67],
      bass: [[0, 43, 0.24], [2, 50, 0.20]],
      melody: [[0.5, 74, 0.24], [2.0, 72, 0.26], [3.0, 71, 0.22]],
    },
  ],
  flourishes: [
    { t: 0.35, notes: [60, 64, 67, 72, 76], step: 0.08, vel: 0.14 },
  ],
  bells: [
    { t: 1.8, midi: 84, vel: 0.11, dur: 2.5 },
  ],
};

H.setMusicRenderer((seconds, sampleRate, from) =>
  renderScoreOffline(STORYBOOK_SCORE, seconds, { sampleRate, from }),
);

H.start();
`;
}

export function listPapercraftGuides() {
  const entries = PAPERCRAFT_GUIDES.map((g) => {
    const abs = path.join(PAPERCRAFT_DOCS_ROOT, g.file);
    const exists = fs.existsSync(abs);
    return {
      ...g,
      path: abs,
      exists,
      bytes: exists ? fs.statSync(abs).size : 0,
    };
  });
  return {
    ok: true,
    version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    docs_root: PAPERCRAFT_DOCS_ROOT,
    count: entries.length,
    guides: entries,
  };
}

export function readPapercraftGuide(idOrName) {
  const key = String(idOrName || '').trim().toLowerCase();
  if (!key || /[/\\]|\.\./.test(key)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid guide identifier "${idOrName || '(empty)'}"`);
  }
  const hit = PAPERCRAFT_GUIDES.find(
    (g) => g.id.toLowerCase() === key || path.basename(g.file, '.md').toLowerCase() === key,
  );
  if (!hit) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown papercraft guide "${idOrName}" (valid: ${PAPERCRAFT_GUIDES.map((g) => g.id).join(', ')})`,
    );
  }
  const abs = ensureContainedNonSymlink(hit.file, PAPERCRAFT_DOCS_ROOT);
  if (!fs.existsSync(abs)) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Guide file missing: ${abs}`);
  }
  const content = fs.readFileSync(abs, 'utf8');
  return {
    ok: true,
    version: VERSION,
    id: hit.id,
    title: hit.title,
    file: hit.file,
    path: abs,
    bytes: Buffer.byteLength(content, 'utf8'),
    content,
  };
}

export function listPapercraftLights() {
  const lightsPath = path.join(PAPERCRAFT_ASSETS_ROOT, 'lights.json');
  if (!fs.existsSync(lightsPath)) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `lights.json missing: ${lightsPath}`);
  }
  const data = JSON.parse(fs.readFileSync(lightsPath, 'utf8'));
  const presets = Object.entries(data)
    .filter(([k]) => k !== '_about')
    .map(([name, val]) => ({ name, ...val }));
  return {
    ok: true,
    version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    count: presets.length,
    presets,
    lights: data,
  };
}

export async function runPapercraftInit({
  projectDir,
  mode = '3d',
  preset = 'reel-9x16',
  title = 'Xưởng Giấy Pop-Up 3D',
  subtitle = 'Cắt dán & ánh sáng tự nhiên · 100% Code',
  brand = 'Reels Studio',
  mood = 'golden',
  duration = 8,
  fps = 30,
  force = false,
  watermark = undefined,
}) {
  guardNoWatermark({ watermark });
  if (!projectDir) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'papercraft init requires <project_dir>');
  }

  let resolvedPreset = String(preset || 'reel-9x16').trim().toLowerCase();
  let resolvedMode = String(mode || '').trim().toLowerCase();
  if (!resolvedMode) resolvedMode = resolvedPreset === 'popup-2d' ? '2d' : '3d';
  if (!VALID_MODES.has(resolvedMode)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid papercraft --mode "${mode}" (valid: 3d, 2d)`);
  }
  if (resolvedMode === '2d' && resolvedPreset === 'reel-9x16') {
    resolvedPreset = 'popup-2d';
  }
  if (!VALID_PRESETS.has(resolvedPreset)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid papercraft --preset "${preset}" (valid: reel-9x16, countryside-3d, popup-2d)`,
    );
  }
  const resolvedMood = String(mood || 'golden').trim().toLowerCase();
  if (!VALID_MOODS.has(resolvedMood)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid papercraft --mood "${mood}" (valid: day, golden, dusk, night)`);
  }
  const safeDuration = Math.max(2, Math.min(60, Math.round(Number(duration) || 8)));
  const safeFps = Math.max(12, Math.min(60, Math.round(Number(fps) || 30)));
  const safeBrand = normalizeBrand(brand);
  const safeTitle = sanitizeText(title, 'Xưởng Giấy Pop-Up 3D', 80);
  const safeSubtitle = sanitizeText(subtitle, 'Cắt dán & ánh sáng tự nhiên · 100% Code', 120);

  const absDir = assertNotSymlinkTree(projectDir, 'project directory');
  if (fs.existsSync(absDir)) {
    const st = fs.statSync(absDir);
    if (!st.isDirectory()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Target path is not a directory: ${projectDir}`);
    }
    if (fs.readdirSync(absDir).length > 0 && !force) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Project directory already exists and is non-empty: ${projectDir}`,
        { hint: 'Pass --force to overwrite or choose a fresh directory.' },
      );
    }
  }
  ensureDirSafe(absDir);

  if (!fs.existsSync(path.join(PAPERCRAFT_ASSETS_ROOT, 'lib', 'paperkit-3d.js'))) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Papercraft assets bundle missing at ${PAPERCRAFT_ASSETS_ROOT}`);
  }

  copyTreeContained(path.join(PAPERCRAFT_ASSETS_ROOT, 'lib'), path.join(absDir, 'lib'), absDir);
  const lightsSrc = path.join(PAPERCRAFT_ASSETS_ROOT, 'lights.json');
  if (fs.existsSync(lightsSrc)) {
    fs.writeFileSync(ensureContainedNonSymlink('lights.json', absDir), fs.readFileSync(lightsSrc));
  }
  const noticeSrc = path.join(PAPERCRAFT_SCRIPTS_ROOT, 'NOTICE');
  if (fs.existsSync(noticeSrc)) {
    fs.writeFileSync(ensureContainedNonSymlink('NOTICE', absDir), fs.readFileSync(noticeSrc));
  }
  const licenseSrc = path.join(PAPERCRAFT_SCRIPTS_ROOT, 'LICENSE');
  if (fs.existsSync(licenseSrc)) {
    fs.writeFileSync(ensureContainedNonSymlink('LICENSE', absDir), fs.readFileSync(licenseSrc));
  }

  if (resolvedMode === '2d' || resolvedPreset === 'popup-2d') {
    const h2d = path.join(PAPERCRAFT_ASSETS_ROOT, 'templates', 'popup-2d', 'harness-2d.js');
    const s2d = path.join(PAPERCRAFT_ASSETS_ROOT, 'templates', 'popup-2d', 'scene.js');
    fs.writeFileSync(ensureContainedNonSymlink('harness-2d.js', absDir), fs.readFileSync(h2d));
    fs.writeFileSync(ensureContainedNonSymlink('scene.js', absDir), fs.readFileSync(s2d));
  } else {
    copyTreeContained(path.join(PAPERCRAFT_ASSETS_ROOT, 'vendor'), path.join(absDir, 'vendor'), absDir);
    copyTreeContained(path.join(PAPERCRAFT_ASSETS_ROOT, 'examples'), path.join(absDir, 'examples'), absDir);
    const h3d = path.join(PAPERCRAFT_ASSETS_ROOT, 'templates', 'popup-3d', 'harness.js');
    fs.writeFileSync(ensureContainedNonSymlink('harness.js', absDir), fs.readFileSync(h3d));
    if (resolvedPreset === 'countryside-3d') {
      const s3d = path.join(PAPERCRAFT_ASSETS_ROOT, 'templates', 'popup-3d', 'scene.js');
      fs.writeFileSync(ensureContainedNonSymlink('scene.js', absDir), fs.readFileSync(s3d));
    } else {
      safeWriteText(ensureContainedNonSymlink('scene.js', absDir), buildReel9x16SceneJs({ mood: resolvedMood, duration: safeDuration }));
    }
  }

  const meta = {
    schema: 'reels-studio.papercraft.v1',
    version: VERSION,
    engine: 'papercraft',
    license: 'MIT',
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    offline_threejs: resolvedMode === '3d',
    mode: resolvedMode,
    preset: resolvedPreset,
    brand: safeBrand,
    title: safeTitle,
    subtitle: safeSubtitle,
    mood: resolvedMood,
    duration: safeDuration,
    fps: safeFps,
  };

  safeWriteText(
    ensureContainedNonSymlink('index.html', absDir),
    buildOfflineHtml({ mode: resolvedMode, title: safeTitle, config: meta }),
  );
  safeWriteText(ensureContainedNonSymlink('papercraft.json', absDir), `${JSON.stringify(meta, null, 2)}\n`);

  return {
    ok: true,
    action: 'init',
    version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    project_dir: absDir,
    ...meta,
    files: ['index.html', 'scene.js', 'papercraft.json', resolvedMode === '2d' ? 'harness-2d.js' : 'harness.js', 'NOTICE'],
  };
}

async function generateBrandBadgePng({ pyBin, width, height, brand, title, subtitle, outPng }) {
  if (!pyBin || !brand) return false;
  const pyCode = `
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

cfg = json.loads(sys.argv[1])
W, H = int(cfg["width"]), int(cfg["height"])
out_png = cfg["out_png"]
brand = cfg["brand"]
title = cfg.get("title") or ""
subtitle = cfg.get("subtitle") or ""

def pick_font(size, bold=False):
    candidates = (
        [
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/System/Library/Fonts/SFNS.ttf",
            "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
            "/System/Library/Fonts/Supplemental/Georgia Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
        if bold else
        [
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/System/Library/Fonts/SFNS.ttf",
            "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
            "/System/Library/Fonts/Supplemental/Georgia.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for p in candidates:
        if os.path.isfile(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()

img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

scale = W / 1080.0
pad_x = max(16, int(26 * scale))
pad_y = max(12, int(16 * scale))
safe_top = int(H * 0.155) if H > W else int(H * 0.05)
safe_left = int(W * 0.112) if H > W else int(W * 0.05)
max_card_w = int(W * 0.71) if H > W else int(W * 0.45)

f_brand = pick_font(max(18, int(24 * scale)), bold=True)
f_title = pick_font(max(22, int(36 * scale)), bold=True)
f_sub = pick_font(max(15, int(22 * scale)), bold=False)

badge_text = f"{brand}  ·  POP-UP 3D"
b_box = draw.textbbox((0, 0), badge_text, font=f_brand)
bw = (b_box[2] - b_box[0]) + int(28 * scale)
bh = (b_box[3] - b_box[1]) + int(14 * scale)

title_line = title.strip()
sub_line = subtitle.strip()
tw = th = sw = sh = 0
if title_line:
    t_box = draw.textbbox((0, 0), title_line, font=f_title)
    tw, th = t_box[2] - t_box[0], t_box[3] - t_box[1]
if sub_line:
    s_box = draw.textbbox((0, 0), sub_line, font=f_sub)
    sw, sh = s_box[2] - s_box[0], s_box[3] - s_box[1]

card_w = min(max_card_w, max(bw, tw, sw) + pad_x * 2)
card_h = pad_y * 2 + bh + (int(12 * scale) + th if title_line else 0) + (int(8 * scale) + sh if sub_line else 0)
x0 = safe_left
y0 = safe_top
x1 = x0 + card_w
y1 = y0 + card_h
r = max(10, int(18 * scale))

# Soft tactile paper drop shadow + cream cardstock body + cut edge outline
draw.rounded_rectangle([x0 + int(5 * scale), y0 + int(7 * scale), x1 + int(5 * scale), y1 + int(7 * scale)], radius=r, fill=(42, 24, 12, 95))
draw.rounded_rectangle([x0, y0, x1, y1], radius=r, fill=(247, 238, 220, 238), outline=(92, 58, 34, 210), width=max(2, int(3 * scale)))

# Terracotta stamp pill for brand
px0, py0 = x0 + pad_x, y0 + pad_y
draw.rounded_rectangle([px0, py0, px0 + bw, py0 + bh], radius=max(6, int(9 * scale)), fill=(196, 75, 52, 248))
draw.text((px0 + int(14 * scale), py0 + int(6 * scale)), badge_text, font=f_brand, fill=(252, 245, 232, 255))

cur_y = py0 + bh
if title_line:
    cur_y += int(12 * scale)
    draw.text((px0, cur_y), title_line, font=f_title, fill=(44, 28, 18, 255))
    cur_y += th
if sub_line:
    cur_y += int(8 * scale)
    draw.text((px0, cur_y), sub_line, font=f_sub, fill=(102, 74, 54, 240))

img.save(out_png, "PNG")
`;
  const payload = JSON.stringify({ width, height, brand, title, subtitle, out_png: outPng });
  const r = await runCmd(pyBin, ['-c', pyCode, payload], { timeoutMs: 20_000, allowFail: true });
  return r.ok && fs.existsSync(outPng) && fs.statSync(outPng).size > 200;
}

async function probeMp4AndBlack(mp4Path) {
  const probeRes = await runCmd(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration,size', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels,nb_frames', '-of', 'json', mp4Path],
    { timeoutMs: 30_000, errorCode: ERROR_CODES.RENDER_FAILED },
  );
  const info = JSON.parse(probeRes.stdout || '{}');
  const v = (info.streams || []).find((s) => s.codec_type === 'video') || null;
  const a = (info.streams || []).find((s) => s.codec_type === 'audio') || null;
  if (!v || !Number(v.width) || !Number(v.height)) {
    throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Rendered MP4 missing valid video stream: ${mp4Path}`);
  }
  const blackRes = await runCmd(
    'ffmpeg',
    ['-hide_banner', '-i', mp4Path, '-vf', 'blackdetect=d=0.04:pix_th=0.10', '-an', '-f', 'null', '-'],
    { timeoutMs: 60_000, allowFail: true },
  );
  const blackMatches = [...String(blackRes.stderr || '').matchAll(/black_start:([0-9.]+)\s+black_end:([0-9.]+)\s+black_duration:([0-9.]+)/g)];
  const blackSegments = blackMatches.map((m) => ({
    start: Number(m[1]),
    end: Number(m[2]),
    duration: Number(m[3]),
  }));
  return {
    video: v,
    audio: a,
    duration_sec: Number(Number(info.format?.duration || 0).toFixed(3)),
    size_bytes: Number(info.format?.size || fs.statSync(mp4Path).size),
    black_segments: blackSegments,
  };
}

export async function runPapercraftRender({
  projectDir,
  shot = null,
  size = 'reel',
  duration = null,
  fps = null,
  audio = true,
  loop = false,
  lufs = -14,
  brand = undefined,
  title = undefined,
  subtitle = undefined,
  noBrandBadge = false,
  out = null,
  contactSheet = null,
  verifyFrames = 0,
  glBackend = 'auto',
  chrome = null,
  pngFrames = false,
  watermark = undefined,
}) {
  guardNoWatermark({ watermark });
  if (!projectDir) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'papercraft render requires <project_dir>');
  }

  const absProj = assertNotSymlinkTree(projectDir, 'project directory');
  if (!fs.existsSync(absProj) || !fs.statSync(absProj).isDirectory()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Papercraft project directory not found: ${projectDir}`);
  }
  const indexHtml = ensureContainedNonSymlink('index.html', absProj);
  if (!fs.existsSync(indexHtml) || !fs.statSync(indexHtml).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Papercraft index.html missing in ${projectDir}`);
  }

  let projMeta = {};
  const metaPath = path.join(absProj, 'papercraft.json');
  if (fs.existsSync(metaPath) && !fs.lstatSync(metaPath).isSymbolicLink()) {
    try {
      projMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {}
  }

  const safeSize = validateSizeSpec(size || 'reel');
  const [dimW, dimH] = parseSizeDimensions(safeSize);
  const safeGl = String(glBackend || 'auto').trim().toLowerCase();
  if (!VALID_GL_BACKENDS.has(safeGl)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --gl-backend "${glBackend}"`);
  }

  const safeDur = Math.max(1, Math.min(120, Number(duration ?? projMeta.duration ?? 8)));
  const safeFps = Math.max(12, Math.min(60, Number(fps ?? projMeta.fps ?? 30)));
  const resolvedShot = validateShotSpec(shot || `clip:timeline=${safeDur},${safeFps}`);
  const isVideo = isVideoShotSpec(resolvedShot);
  const safeLufs = Math.max(-24, Math.min(-9, Number(lufs ?? -14)));
  const resolvedBrand = noBrandBadge ? '' : normalizeBrand(brand !== undefined ? brand : projMeta.brand);
  const resolvedTitle = title !== undefined ? sanitizeText(title, '', 80) : sanitizeText(projMeta.title || '', '', 80);
  const resolvedSub = subtitle !== undefined ? sanitizeText(subtitle, '', 120) : sanitizeText(projMeta.subtitle || '', '', 120);

  const capturePy = path.join(PAPERCRAFT_SCRIPTS_ROOT, 'scripts', 'capture.py');
  if (!fs.existsSync(capturePy)) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `capture.py missing: ${capturePy}`);
  }
  const pyBin = resolvePlaywrightPython();
  if (!whichBin(['ffmpeg']) || !whichBin(['ffprobe'])) {
    throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'ffmpeg and ffprobe are required for papercraft render');
  }

  const stem = shotFileStem(resolvedShot);
  const defaultOut = path.join(absProj, 'frames', `${stem}${isVideo ? '.mp4' : '.png'}`);
  const projectSources = [indexHtml, path.join(absProj, 'scene.js'), path.join(absProj, 'harness.js'), metaPath]
    .filter((p) => fs.existsSync(p));
  const absOut = guardNotOverwriteSource(path.resolve(String(out || defaultOut)), projectSources);
  const absSheet = contactSheet
    ? guardNotOverwriteSource(path.resolve(String(contactSheet)), [...projectSources, absOut])
    : null;

  return withSafeTempDir('reels-papercraft-render', async (tmpDir) => {
    const capArgs = [
      capturePy,
      absProj,
      resolvedShot,
      '--out', tmpDir,
      '--size', safeSize,
      '--gl-backend', safeGl,
      '--lufs', String(safeLufs),
    ];
    if (audio && isVideo) capArgs.push('--audio');
    if (loop && isVideo) capArgs.push('--loop');
    if (pngFrames) capArgs.push('--png-frames');
    if (Number(verifyFrames) > 0) capArgs.push('--verify-frames', String(Math.min(16, Math.round(Number(verifyFrames)))));
    if (chrome) capArgs.push('--chrome', String(chrome));

    const capRes = await runCmd(pyBin, capArgs, { cwd: REPO_ROOT, timeoutMs: 300_000, allowFail: true });
    if (!capRes.ok) {
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        `papercraft capture failed (exit ${capRes.code}): ${(capRes.stderr || capRes.stdout || '').trim().slice(-800)}`,
      );
    }

    const glMatch = String(capRes.stdout || '').match(/\[papercraft\] WebGL backend:\s*(\S+)/);
    const glUsed = glMatch ? glMatch[1] : safeGl;

    if (!isVideo) {
      const rawStill = path.join(tmpDir, `${stem}.png`);
      if (!fs.existsSync(rawStill)) {
        throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Expected still output missing from capture: ${rawStill}`);
      }
      publishStagedFile(rawStill, absOut, { sources: projectSources });
      return {
        ok: true,
        action: 'render',
        version: VERSION,
        zero_watermark: ZERO_WATERMARK,
        zero_paywall: ZERO_PAYWALL,
        kind: 'still',
        shot: resolvedShot,
        size: safeSize,
        gl_backend: glUsed,
        outputs: { image: absOut },
      };
    }

    const rawMp4 = path.join(tmpDir, `${stem}.mp4`);
    if (!fs.existsSync(rawMp4)) {
      throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Expected MP4 output missing from capture: ${rawMp4}`);
    }

    let finalStagedMp4 = rawMp4;
    let badgeApplied = false;
    if (resolvedBrand && !noBrandBadge) {
      const pilPy = resolvePilOnlyPython();
      const badgePng = path.join(tmpDir, 'brand_badge.png');
      const okBadge = await generateBrandBadgePng({
        pyBin: pilPy,
        width: dimW,
        height: dimH,
        brand: resolvedBrand,
        title: resolvedTitle,
        subtitle: resolvedSub,
        outPng: badgePng,
      });
      if (okBadge) {
        const badgedMp4 = path.join(tmpDir, `${stem}_badged.mp4`);
        await runCmd(
          'ffmpeg',
          [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-i', rawMp4,
            '-i', badgePng,
            '-filter_complex', '[0:v][1:v]overlay=0:0:format=auto[vout]',
            '-map', '[vout]',
            '-map', '0:a?',
            '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-crf', '18',
            '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
            '-c:a', 'copy',
            '-movflags', '+faststart',
            badgedMp4,
          ],
          { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
        );
        finalStagedMp4 = badgedMp4;
        badgeApplied = true;
      }
    }

    const probe = await probeMp4AndBlack(finalStagedMp4);
    if (probe.black_segments.length > 0) {
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        `Papercraft render failed black-frame check: detected ${probe.black_segments.length} black segment(s) in staged MP4`,
      );
    }

    if (absSheet) {
      const stagedSheet = path.join(tmpDir, `contact_sheet${path.extname(absSheet) || '.png'}`);
      const sampleFps = (6.0 / Math.max(probe.duration_sec || safeDur, 0.5)).toFixed(4);
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', finalStagedMp4,
          '-vf', `fps=${sampleFps},scale=360:-1,tile=3x2:padding=8:color=#1a1510`,
          '-frames:v', '1',
          stagedSheet,
        ],
        { timeoutMs: 60_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
      publishTransaction([
        { stagedPath: finalStagedMp4, destPath: absOut, sources: projectSources },
        { stagedPath: stagedSheet, destPath: absSheet, sources: [...projectSources, absOut] },
      ]);
    } else {
      publishStagedFile(finalStagedMp4, absOut, { sources: projectSources });
    }

    return {
      ok: true,
      action: 'render',
      version: VERSION,
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
      kind: 'video',
      shot: resolvedShot,
      size: safeSize,
      gl_backend: glUsed,
      brand: resolvedBrand || null,
      brand_badge_applied: badgeApplied,
      width: Number(probe.video.width),
      height: Number(probe.video.height),
      fps: probe.video.r_frame_rate,
      duration_sec: probe.duration_sec,
      size_bytes: probe.size_bytes,
      has_audio: Boolean(probe.audio),
      audio_sample_rate: probe.audio ? Number(probe.audio.sample_rate) : null,
      black_segments_count: 0,
      outputs: {
        video: absOut,
        contact_sheet: absSheet || null,
      },
    };
  });
}

export async function runPapercraftMeasure({
  inputPath,
  profile = 'storybook',
  at = null,
  target = null,
  palette = null,
}) {
  const absIn = requireRegularNonSymlinkFile(inputPath, 'Media file');
  const safeProfile = String(profile || 'storybook').trim().toLowerCase();
  if (!VALID_PROFILES.has(safeProfile)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --profile "${profile}" (valid: storybook, dusk, night, flat)`);
  }
  const measurePy = path.join(PAPERCRAFT_SCRIPTS_ROOT, 'scripts', 'measure.py');
  if (!fs.existsSync(measurePy)) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `measure.py missing: ${measurePy}`);
  }
  const pyBin = resolveMetricsPython();
  const args = [measurePy, absIn, '--profile', safeProfile, '--json', '-'];
  if (at) {
    const cleanAt = String(at).trim();
    if (!/^[0-9.,]+$/.test(cleanAt)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --at timestamp list: "${at}"`);
    }
    args.push('--at', cleanAt);
  }
  if (target) {
    const absTarget = requireRegularNonSymlinkFile(target, 'Target reference image');
    args.push('--target', absTarget);
  }
  if (palette) {
    const cleanPal = String(palette).trim();
    if (!/^[#A-Fa-f0-9,]+$/.test(cleanPal)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --palette hex list: "${palette}"`);
    }
    args.push('--palette', cleanPal);
  }

  const res = await runCmd(pyBin, args, { cwd: REPO_ROOT, timeoutMs: 120_000, allowFail: true });
  if (!res.ok) {
    throw new ReelsStudioError(
      ERROR_CODES.RENDER_FAILED,
      `papercraft measure failed (exit ${res.code}): ${(res.stderr || res.stdout || '').trim().slice(-600)}`,
    );
  }
  const metrics = JSON.parse(res.stdout);
  return {
    ok: true,
    action: 'measure',
    version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    file: absIn,
    profile: safeProfile,
    metrics,
  };
}

export default {
  name: 'papercraft',
  version: '3.3.0',
  provides: ['papercraft'],
  needs: ['director'],

  register(api) {
    api.registerService('papercraft', {
      PAPERCRAFT_GUIDES,
      listPapercraftGuides,
      readPapercraftGuide,
      listPapercraftLights,
      runPapercraftInit,
      runPapercraftRender,
      runPapercraftMeasure,
    });

    api.registerCommand({
      name: 'papercraft',
      summary: 'Pop-Up Papercraft 3D/2D diorama & 9:16 Reels engine (MIT, offline Three.js r187)',
      usage: 'reels papercraft <init|render|measure|guides|lights> [args...] [--pretty]',
      async run({ args, flags }) {
        guardNoWatermark(flags);
        const sub = String(args[0] || 'guides').toLowerCase();

        if (sub === 'guides' || sub === 'ls') {
          const action = String(args[1] || 'ls').toLowerCase();
          if (action === 'show' || (sub === 'guides' && args[1] && action !== 'ls')) {
            const target = action === 'show' ? args[2] : args[1];
            return readPapercraftGuide(target);
          }
          return listPapercraftGuides();
        }

        if (sub === 'lights') {
          return listPapercraftLights();
        }

        if (sub === 'init') {
          return runPapercraftInit({
            projectDir: flags.dir || flags.out || args[1],
            mode: flags.mode || '',
            preset: flags.preset || 'reel-9x16',
            title: flags.title,
            subtitle: flags.subtitle,
            brand: flags.brand,
            mood: flags.mood || 'golden',
            duration: flags.duration ?? 8,
            fps: flags.fps ?? 30,
            force: Boolean(flags.force),
            watermark: flags.watermark,
          });
        }

        if (sub === 'render') {
          const noAudio = Boolean(flags['no-audio']);
          return runPapercraftRender({
            projectDir: flags.dir || flags.project || args[1],
            shot: flags.shot || null,
            size: flags.size || 'reel',
            duration: flags.duration ?? null,
            fps: flags.fps ?? null,
            audio: !noAudio,
            loop: Boolean(flags.loop),
            lufs: flags.lufs ?? -14,
            brand: flags.brand,
            title: flags.title,
            subtitle: flags.subtitle,
            noBrandBadge: Boolean(flags['no-brand-badge']),
            out: flags.out || null,
            contactSheet: flags['contact-sheet'] || null,
            verifyFrames: flags['verify-frames'] ?? 0,
            glBackend: flags['gl-backend'] || 'auto',
            chrome: flags.chrome || null,
            pngFrames: Boolean(flags['png-frames']),
            watermark: flags.watermark,
          });
        }

        if (sub === 'measure') {
          return runPapercraftMeasure({
            inputPath: flags.in || flags.file || args[1],
            profile: flags.profile || 'storybook',
            at: flags.at || null,
            target: flags.target || null,
            palette: flags.palette || null,
          });
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown papercraft subcommand: "${sub}" (valid: init, render, measure, guides, lights)`,
        );
      },
    });

    api.registerMcpTool({
      name: 'reels_papercraft_init',
      description: 'Scaffold an offline Three.js r187 / Canvas 2D pop-up papercraft diorama project (9:16 Reels lighthouse preset, countryside-3d, or popup-2d) with procedural foley and felt-piano music.',
      inputSchema: {
        type: 'object',
        required: ['dir'],
        properties: {
          dir: { type: 'string' },
          mode: { type: 'string', enum: ['3d', '2d'] },
          preset: { type: 'string', enum: ['reel-9x16', 'countryside-3d', 'popup-2d'] },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          brand: { type: 'string' },
          mood: { type: 'string', enum: ['day', 'golden', 'dusk', 'night'] },
          duration: { type: 'number' },
          fps: { type: 'number' },
          force: { type: 'boolean' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('papercraft', ['init'], args || {});
      },
    });

    api.registerMcpTool({
      name: 'reels_papercraft_render',
      description: 'Render a pop-up papercraft project to 9:16 Reels MP4 (1080x1920, 30fps) or PNG still via offline Metal/llvmpipe/SwiftShader WebGL with -14 LUFS audio mix, black-frame check, and clean cardstock brand badge.',
      inputSchema: {
        type: 'object',
        required: ['dir'],
        properties: {
          dir: { type: 'string' },
          shot: { type: 'string' },
          size: { type: 'string' },
          duration: { type: 'number' },
          fps: { type: 'number' },
          'no-audio': { type: 'boolean' },
          loop: { type: 'boolean' },
          lufs: { type: 'number' },
          brand: { type: 'string' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          'no-brand-badge': { type: 'boolean' },
          out: { type: 'string' },
          'contact-sheet': { type: 'string' },
          'verify-frames': { type: 'number' },
          'gl-backend': { type: 'string', enum: ['auto', 'metal', 'llvmpipe', 'swiftshader'] },
          'png-frames': { type: 'boolean' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('papercraft', ['render'], args || {});
      },
    });

    api.registerMcpTool({
      name: 'reels_papercraft_measure',
      description: 'Measure paper-look quality metrics (tone, shadow hue, tilt-shift DOF, paper tooth RMS, CIELAB palette) on a papercraft PNG or MP4.',
      inputSchema: {
        type: 'object',
        required: ['file'],
        properties: {
          file: { type: 'string' },
          profile: { type: 'string', enum: ['storybook', 'dusk', 'night', 'flat'] },
          at: { type: 'string' },
          target: { type: 'string' },
          palette: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('papercraft', ['measure'], args || {});
      },
    });

    api.registerMcpTool({
      name: 'reels_papercraft_guides',
      description: 'List or read the 16 progressive pop-up papercraft engineering guides (look, structures, mechanisms, motion, palettes, sound, formats, three-js) or light presets.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          lights: { type: 'boolean' },
        },
      },
      async handler(args) {
        if (args?.lights) return api.kernel.runCommand('papercraft', ['lights'], {});
        const id = args?.id ? String(args.id) : null;
        return api.kernel.runCommand('papercraft', id ? ['guides', 'show', id] : ['guides', 'ls'], {});
      },
    });
  },
};
