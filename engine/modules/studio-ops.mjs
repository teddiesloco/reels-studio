// Reels Studio v3.0.0 — Studio Ops Module: Brand Kit, Character Consistency, Reusable Blueprints & Resumable Batch Checkpoint
// MIT License | @zero-paywall = true | @zero-watermark = true | 0 external runtime dependencies

import fs from 'node:fs';
import path from 'node:path';
import { ensureHomeDir, getReelsStudioHome } from '../core/config.mjs';
import { ERROR_CODES, ReelsStudioError, asReelsStudioError } from '../core/errors.mjs';
import { parseCliArgs, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  atomicWriteFile,
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  redactText,
  safeWriteText,
  sha256Buffer,
  sha256File,
} from '../core/paths.mjs';
import { BATCH_ALLOWED_COMMANDS, parseConcurrency } from './batch.mjs';

const BRAND_KIT_FILE = 'brand-kit.json';
const CHARACTERS_DIR = 'characters';
const BLUEPRINTS_DIR = 'blueprints';

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const TEMPLATE_VAR_RE = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

export const VALID_ASPECTS = Object.freeze(new Set(['9:16', '16:9', '16:9-4k', '1:1', '4:5']));

export const DEFAULT_BRAND_KIT = Object.freeze({
  version: 1,
  name: 'Reels Studio Default',
  logo: '',
  primary: '#FF5A36',
  accent: '#00D4AA',
  bg: '#0E1117',
  palette: Object.freeze({
    primary: '#FF5A36',
    accent: '#00D4AA',
    bg: '#0E1117',
  }),
  font: 'Be Vietnam Pro',
  voice: 'vi-VN-HoaiMyNeural',
  cta: 'Theo dõi kênh để xem thêm mẹo thực chiến!',
  aspect: '9:16',
});

export const CHARACTER_ANGLES = Object.freeze(['front', 'three_quarter', 'side', 'full_body']);

const ANGLE_GUIDANCE = Object.freeze({
  front: {
    framing: 'medium-closeup',
    note: 'Front-facing portrait with direct eye contact, neutral confident expression, balanced studio key lighting.',
  },
  three_quarter: {
    framing: 'medium-closeup',
    note: 'Three-quarter 45-degree angle preserving identical face geometry, hairstyle, and wardrobe details.',
  },
  side: {
    framing: 'profile-closeup',
    note: 'Clean 90-degree side profile highlighting nose bridge, jawline, hair silhouette, and collar details.',
  },
  full_body: {
    framing: 'full-body',
    note: 'Full-body head-to-toe standing view showing complete outfit, footwear, proportions, and posture.',
  },
});

const V2_EXTRA_BATCH_COMMANDS = [
  'talking-head',
  'split-gta',
  'highlight-peaks',
  'remotion-bridge',
  'hooks',
  'sub',
  'tts',
  'transcribe',
  'scene',
  'preview',
];

const V3_BATCH_COMMANDS = [
  'export-multi',
  'insert-broll',
  'safe-cut',
  'fx',
  'styles',
  'theme-swap',
  'product-video',
  'doc-video',
  'screen-edit',
  'podcast-viz',
  'dub',
  'channel',
  'score',
  'brand',
  'character',
  'blueprint',
  'budget',
  'cost',
  'secret-scan',
];

export const RESUME_BATCH_ALLOWED_COMMANDS = Object.freeze(
  new Set([...BATCH_ALLOWED_COMMANDS, ...V2_EXTRA_BATCH_COMMANDS, ...V3_BATCH_COMMANDS]),
);

const OUTPUT_ARG_FLAGS = Object.freeze(
  new Set([
    '--out',
    '--output',
    '--state',
    '--zip',
    '--srt-out',
    '--ass-out',
    '--sheet',
    '--report',
  ]),
);

const MAX_BLUEPRINT_WALK_DEPTH = 3;
const MAX_BLUEPRINT_FILES = 50;
const MAX_BLUEPRINT_FILE_BYTES = 2 * 1024 * 1024;
const SMALL_INPUT_HASH_BYTES = 1024 * 1024;

function assertValidSlug(raw, label = 'id') {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || !SLUG_RE.test(s)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid ${label} "${raw || ''}": must match ^[a-z0-9][a-z0-9_-]{0,47}$`,
      { exitCode: 2 },
    );
  }
  return s;
}

function assertValidHexColor(raw, label) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!HEX_COLOR_RE.test(s)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid ${label} color "${raw || ''}": expected #RRGGBB hex`,
      { exitCode: 2 },
    );
  }
  return s;
}

function assertValidAspect(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!VALID_ASPECTS.has(s)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --aspect "${raw || ''}": expected one of ${[...VALID_ASPECTS].join(', ')}`,
      { exitCode: 2 },
    );
  }
  return s;
}

function parseBoolFlagWithCarry(flags, key) {
  const val = flags[key];
  if (val === undefined || val === false) {
    return { enabled: false, carried: null };
  }
  if (val === true) {
    return { enabled: true, carried: null };
  }
  const s = String(val).trim();
  const lower = s.toLowerCase();
  if (lower === 'false' || lower === '0' || lower === 'no') {
    return { enabled: false, carried: null };
  }
  if (lower === 'true' || lower === '1' || lower === 'yes' || lower === '') {
    return { enabled: true, carried: null };
  }
  return { enabled: true, carried: s };
}

function normalizeStringList(raw, { splitComma = true } = {}) {
  if (raw === undefined || raw === null) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const out = [];
  const seen = new Set();
  for (const item of items) {
    if (item === undefined || item === null || item === true || item === false) continue;
    const str = String(item).trim();
    if (!str) continue;
    const parts = splitComma && !fs.existsSync(str) ? str.split(',') : [str];
    for (const p of parts) {
      const clean = p.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
  }
  return out;
}

function readJsonFileStrict(filePath, label) {
  const abs = path.resolve(filePath);
  let st;
  try {
    st = fs.lstatSync(abs);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} not found: ${filePath}`, { exitCode: 2 });
  }
  if (st.isSymbolicLink()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink ${label}: ${filePath}`, { exitCode: 2 });
  }
  if (!st.isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} must be a regular file: ${filePath}`, { exitCode: 2 });
  }
  try {
    const raw = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '');
    return { absPath: abs, data: JSON.parse(raw) };
  } catch {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in ${label}: ${filePath}`, { exitCode: 2 });
  }
}

// ─── 1. Brand Kit ──────────────────────────────────────────────────────────────

function normalizeBrandKit(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const pal = src.palette && typeof src.palette === 'object' && !Array.isArray(src.palette) ? src.palette : {};
  const primary = HEX_COLOR_RE.test(String(src.primary || pal.primary || ''))
    ? String(src.primary || pal.primary)
    : DEFAULT_BRAND_KIT.primary;
  const accent = HEX_COLOR_RE.test(String(src.accent || pal.accent || ''))
    ? String(src.accent || pal.accent)
    : DEFAULT_BRAND_KIT.accent;
  const bg = HEX_COLOR_RE.test(String(src.bg || pal.bg || ''))
    ? String(src.bg || pal.bg)
    : DEFAULT_BRAND_KIT.bg;
  const aspect = VALID_ASPECTS.has(String(src.aspect || ''))
    ? String(src.aspect)
    : DEFAULT_BRAND_KIT.aspect;

  return {
    version: 1,
    name: typeof src.name === 'string' && src.name.trim() ? src.name.trim() : DEFAULT_BRAND_KIT.name,
    logo: typeof src.logo === 'string' ? src.logo.trim() : DEFAULT_BRAND_KIT.logo,
    primary,
    accent,
    bg,
    palette: { primary, accent, bg },
    font: typeof src.font === 'string' && src.font.trim() ? src.font.trim() : DEFAULT_BRAND_KIT.font,
    voice: typeof src.voice === 'string' && src.voice.trim() ? src.voice.trim() : DEFAULT_BRAND_KIT.voice,
    cta: typeof src.cta === 'string' && src.cta.trim() ? src.cta.trim() : DEFAULT_BRAND_KIT.cta,
    aspect,
    updated_at: src.updated_at || null,
  };
}

export function loadBrandKit() {
  const home = getReelsStudioHome();
  const brandPath = ensureContainedNonSymlink(BRAND_KIT_FILE, home);
  let st;
  try {
    st = fs.lstatSync(brandPath);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { path: brandPath, configured: false, brand: normalizeBrandKit({}) };
    }
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect brand kit: ${err.message}`, { exitCode: 2 });
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Invalid brand kit file: ${brandPath}`, { exitCode: 2 });
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(brandPath, 'utf8'));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Corrupted brand-kit.json at ${brandPath}`, { exitCode: 2 });
  }
  return { path: brandPath, configured: true, brand: normalizeBrandKit(parsed) };
}

export function saveBrandKit(patch = {}) {
  const allowedKeys = ['name', 'logo', 'primary', 'accent', 'bg', 'font', 'voice', 'cta', 'aspect'];
  const provided = allowedKeys.filter((k) => patch[k] !== undefined);
  if (provided.length === 0) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Provide at least one brand option: --name, --logo, --primary, --accent, --bg, --font, --voice, --cta, --aspect',
      { exitCode: 2 },
    );
  }

  const current = loadBrandKit().brand;
  const next = { ...current, palette: { ...current.palette } };

  if (patch.name !== undefined) {
    const val = String(patch.name).trim();
    if (!val) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--name cannot be empty', { exitCode: 2 });
    next.name = val;
  }
  if (patch.logo !== undefined) {
    const val = String(patch.logo).trim();
    if (val.includes('\0')) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Invalid --logo path', { exitCode: 2 });
    next.logo = val;
  }
  if (patch.primary !== undefined) {
    next.primary = assertValidHexColor(patch.primary, '--primary');
    next.palette.primary = next.primary;
  }
  if (patch.accent !== undefined) {
    next.accent = assertValidHexColor(patch.accent, '--accent');
    next.palette.accent = next.accent;
  }
  if (patch.bg !== undefined) {
    next.bg = assertValidHexColor(patch.bg, '--bg');
    next.palette.bg = next.bg;
  }
  if (patch.font !== undefined) {
    const val = String(patch.font).trim();
    if (!val) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--font cannot be empty', { exitCode: 2 });
    next.font = val;
  }
  if (patch.voice !== undefined) {
    const val = String(patch.voice).trim();
    if (!val) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--voice cannot be empty', { exitCode: 2 });
    next.voice = val;
  }
  if (patch.cta !== undefined) {
    next.cta = String(patch.cta).trim();
  }
  if (patch.aspect !== undefined) {
    next.aspect = assertValidAspect(patch.aspect);
  }

  next.updated_at = new Date().toISOString();

  const home = ensureHomeDir();
  const brandPath = ensureContainedNonSymlink(BRAND_KIT_FILE, home);
  safeWriteText(brandPath, `${JSON.stringify(next, null, 2)}\n`, { rootDir: home, mode: 0o600 });

  return {
    action: 'set',
    path: brandPath,
    brand: next,
  };
}

export function applyBrandKit({ planPath, outPath }) {
  if (!planPath || typeof planPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--plan <plan.json> is required', { exitCode: 2 });
  }
  if (!outPath || typeof outPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.json> is required', { exitCode: 2 });
  }

  const { absPath: absPlan, data: planObj } = readJsonFileStrict(planPath, 'plan file');
  if (!planObj || typeof planObj !== 'object' || Array.isArray(planObj)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Plan JSON must be an object', { exitCode: 2 });
  }

  const absOut = guardNotOverwriteSource(outPath, [absPlan]);
  const { brand } = loadBrandKit();

  const brandBlock = {
    name: brand.name,
    logo: brand.logo,
    primary: brand.primary,
    accent: brand.accent,
    bg: brand.bg,
    palette: {
      primary: brand.primary,
      accent: brand.accent,
      bg: brand.bg,
    },
    font: brand.font,
    voice: brand.voice,
    cta: brand.cta,
    aspect: brand.aspect,
    applied_at: new Date().toISOString(),
  };

  const existingBrand =
    planObj.brand && typeof planObj.brand === 'object' && !Array.isArray(planObj.brand) ? planObj.brand : {};

  const updated = {
    ...planObj,
    brand: {
      ...existingBrand,
      ...brandBlock,
    },
  };
  if (!updated.aspect) updated.aspect = brand.aspect;
  if (!updated.voice) updated.voice = brand.voice;
  if (!updated.font) updated.font = brand.font;

  safeWriteText(absOut, `${JSON.stringify(updated, null, 2)}\n`, { sources: [absPlan] });

  return {
    action: 'apply',
    plan: absPlan,
    out: absOut,
    sha256: sha256File(absOut),
    brand: updated.brand,
  };
}

// ─── 2. Character Consistency ──────────────────────────────────────────────────

function buildPromptAnchor({ id, name, appearance, style }) {
  const parts = [`Character "${name}" (id:${id})`];
  if (appearance) parts.push(`Appearance: ${appearance}`);
  if (style) parts.push(`Style: ${style}`);
  parts.push(
    'Maintain strict visual identity consistency across all shots: identical facial features, hairstyle, skin tone, clothing details, and proportions.',
  );
  return parts.join('. ');
}

export function addCharacter({ id, name, appearance = '', voice = '', refs = [], style = '' }) {
  const slug = assertValidSlug(id, '--id');
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--name <name> is required', { exitCode: 2 });
  }
  const cleanAppearance = typeof appearance === 'string' ? appearance.trim() : '';
  const cleanStyle = Array.isArray(style)
    ? style.map((s) => String(s).trim()).filter(Boolean).join(', ')
    : (typeof style === 'string' ? style.trim() : '');
  const cleanVoice = typeof voice === 'string' && voice.trim()
    ? voice.trim()
    : loadBrandKit().brand.voice;
  const cleanRefs = normalizeStringList(refs, { splitComma: true });

  const home = ensureHomeDir();
  ensureDirSafe(CHARACTERS_DIR, home);
  const charPath = ensureContainedNonSymlink(path.join(CHARACTERS_DIR, `${slug}.json`), home);

  let createdAt = new Date().toISOString();
  try {
    const prev = JSON.parse(fs.readFileSync(charPath, 'utf8'));
    if (prev?.created_at) createdAt = prev.created_at;
  } catch {}

  const now = new Date().toISOString();
  const character = {
    version: 1,
    id: slug,
    name: cleanName,
    appearance: cleanAppearance,
    voice: cleanVoice,
    style: cleanStyle || 'clean editorial studio lighting',
    refs: cleanRefs,
    angles: [...CHARACTER_ANGLES],
    prompt_anchor: buildPromptAnchor({
      id: slug,
      name: cleanName,
      appearance: cleanAppearance,
      style: cleanStyle || 'clean editorial studio lighting',
    }),
    created_at: createdAt,
    updated_at: now,
  };

  safeWriteText(charPath, `${JSON.stringify(character, null, 2)}\n`, { rootDir: home, mode: 0o600 });

  return {
    action: 'add',
    id: slug,
    path: charPath,
    character,
  };
}

export function listCharacters() {
  const home = getReelsStudioHome();
  const charsDir = ensureContainedNonSymlink(CHARACTERS_DIR, home);
  if (!fs.existsSync(charsDir)) {
    return { action: 'ls', dir: charsDir, count: 0, characters: [] };
  }
  const entries = fs.readdirSync(charsDir, { withFileTypes: true });
  const characters = [];
  for (const ent of entries) {
    if (ent.isSymbolicLink() || !ent.isFile() || !ent.name.endsWith('.json')) continue;
    const p = path.join(charsDir, ent.name);
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.id) {
        characters.push(parsed);
      }
    } catch {}
  }
  characters.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return {
    action: 'ls',
    dir: charsDir,
    count: characters.length,
    characters,
  };
}

export function getCharacter(rawId) {
  const slug = assertValidSlug(rawId, 'character id');
  const home = getReelsStudioHome();
  const charPath = ensureContainedNonSymlink(path.join(CHARACTERS_DIR, `${slug}.json`), home);
  const { data } = readJsonFileStrict(charPath, `character "${slug}"`);
  return {
    action: 'show',
    id: slug,
    path: charPath,
    character: data,
  };
}

export function generateCharacterSheet({ id, outPath }) {
  const slug = assertValidSlug(id, 'character id');
  if (!outPath || typeof outPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.json> is required', { exitCode: 2 });
  }
  const { path: charPath, character } = getCharacter(slug);
  const absOut = guardNotOverwriteSource(outPath, [charPath]);
  const refs = Array.isArray(character.refs) ? character.refs : [];
  const voice = character.voice || DEFAULT_BRAND_KIT.voice;

  const turnaroundSheet = {
    version: 1,
    type: 'character_turnaround_sheet',
    generated_at: new Date().toISOString(),
    character_id: character.id,
    name: character.name,
    appearance: character.appearance || '',
    style: character.style || '',
    prompt_anchor: character.prompt_anchor || buildPromptAnchor(character),
    voice_config: {
      voice,
      language: voice.startsWith('en-') ? 'en' : 'vi',
      consistency_mode: 'locked',
    },
    reference_images: refs,
    angles: CHARACTER_ANGLES.map((angle, idx) => {
      const guide = ANGLE_GUIDANCE[angle];
      return {
        angle,
        order: idx + 1,
        framing: guide.framing,
        reference_image: refs[idx] || refs[0] || null,
        prompt: `${character.prompt_anchor} Angle (${angle}): ${guide.note}`,
      };
    }),
  };

  safeWriteText(absOut, `${JSON.stringify(turnaroundSheet, null, 2)}\n`, { sources: [charPath] });

  return {
    action: 'sheet',
    id: character.id,
    out: absOut,
    sha256: sha256File(absOut),
    turnaround_sheet: turnaroundSheet,
  };
}

// ─── 3. Reusable Blueprint ─────────────────────────────────────────────────────

function collectTemplateVars(node, outSet = new Set()) {
  if (typeof node === 'string') {
    TEMPLATE_VAR_RE.lastIndex = 0;
    let m;
    while ((m = TEMPLATE_VAR_RE.exec(node)) !== null) {
      outSet.add(m[1]);
    }
    return outSet;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectTemplateVars(item, outSet);
    return outSet;
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      collectTemplateVars(k, outSet);
      collectTemplateVars(v, outSet);
    }
  }
  return outSet;
}

function substituteTemplateNode(node, varsMap, stats) {
  if (typeof node === 'string') {
    TEMPLATE_VAR_RE.lastIndex = 0;
    return node.replace(TEMPLATE_VAR_RE, (full, key) => {
      if (Object.prototype.hasOwnProperty.call(varsMap, key)) {
        stats.applied.add(key);
        return String(varsMap[key]);
      }
      stats.unresolved.add(key);
      return full;
    });
  }
  if (Array.isArray(node)) {
    return node.map((item) => substituteTemplateNode(item, varsMap, stats));
  }
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = substituteTemplateNode(v, varsMap, stats);
    }
    return out;
  }
  return node;
}

function extractProjectDirectoryTemplate(absDir) {
  const jsonFiles = {};
  const htmlFiles = [];
  let count = 0;

  function walk(curDir, depth) {
    if (depth > MAX_BLUEPRINT_WALK_DEPTH || count >= MAX_BLUEPRINT_FILES) return;
    let entries;
    try {
      entries = fs.readdirSync(curDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (count >= MAX_BLUEPRINT_FILES) break;
      if (ent.isSymbolicLink()) continue;
      const fullPath = path.join(curDir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === '.git' || ent.name === 'node_modules') continue;
        walk(fullPath, depth + 1);
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        if (ext !== '.json' && ext !== '.html') continue;
        let st;
        try {
          st = fs.lstatSync(fullPath);
        } catch {
          continue;
        }
        if (st.size > MAX_BLUEPRINT_FILE_BYTES) continue;
        count++;
        const rel = path.relative(absDir, fullPath).split(path.sep).join('/');
        const text = fs.readFileSync(fullPath, 'utf8').replace(/^\uFEFF/, '');
        if (ext === '.json') {
          try {
            jsonFiles[rel] = JSON.parse(text);
          } catch {}
        } else if (ext === '.html') {
          const titleMatch = text.match(/<title[^>]*>([^<]*)<\/title>/i);
          const vars = [...collectTemplateVars(text)].sort();
          htmlFiles.push({
            file: rel,
            title: titleMatch ? titleMatch[1].trim() : null,
            bytes: Buffer.byteLength(text, 'utf8'),
            sha256: sha256Buffer(Buffer.from(text, 'utf8')),
            variables: vars,
          });
        }
      }
    }
  }

  walk(absDir, 0);

  return {
    project_name: path.basename(absDir),
    json_files: jsonFiles,
    html_files: htmlFiles,
  };
}

export function parseVarsInput(rawVars) {
  if (rawVars === undefined || rawVars === null || rawVars === '') {
    return {};
  }
  if (typeof rawVars === 'object' && !Array.isArray(rawVars)) {
    const out = {};
    for (const [k, v] of Object.entries(rawVars)) {
      const cleanKey = String(k).trim();
      if (cleanKey) out[cleanKey] = String(v ?? '');
    }
    return out;
  }

  const out = {};
  const chunks = Array.isArray(rawVars) ? rawVars : [rawVars];
  for (const rawChunk of chunks) {
    const s = String(rawChunk ?? '').trim();
    if (!s) continue;
    if (s.startsWith('{') && s.endsWith('}')) {
      try {
        const obj = JSON.parse(s);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          for (const [k, v] of Object.entries(obj)) {
            const cleanKey = String(k).trim();
            if (cleanKey) out[cleanKey] = String(v ?? '');
          }
          continue;
        }
      } catch {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in --vars: ${s}`, { exitCode: 2 });
      }
    }
    for (const pair of s.split(',')) {
      const trimmed = pair.trim();
      if (!trimmed) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) {
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Invalid --vars token "${trimmed}": expected key=value`,
          { exitCode: 2 },
        );
      }
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim();
      if (!key) {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Empty key in --vars token "${trimmed}"`, { exitCode: 2 });
      }
      out[key] = val;
    }
  }
  return out;
}

export function saveBlueprint({ id, fromPath, name = '', tags = [] }) {
  const slug = assertValidSlug(id, '--id');
  if (!fromPath || typeof fromPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--from <planOrProjectPath> is required', { exitCode: 2 });
  }
  const absFrom = path.resolve(fromPath);
  let st;
  try {
    st = fs.lstatSync(absFrom);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Blueprint source not found: ${fromPath}`, { exitCode: 2 });
  }
  if (st.isSymbolicLink()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink blueprint source: ${fromPath}`, { exitCode: 2 });
  }

  let sourceType;
  let template;
  if (st.isFile()) {
    sourceType = 'json_file';
    template = readJsonFileStrict(absFrom, 'blueprint source').data;
  } else if (st.isDirectory()) {
    sourceType = 'project_dir';
    template = extractProjectDirectoryTemplate(absFrom);
  } else {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Unsupported blueprint source type: ${fromPath}`, { exitCode: 2 });
  }

  const variables = [...collectTemplateVars(template)].sort();
  const templateSha = sha256Buffer(Buffer.from(JSON.stringify(template), 'utf8'));
  const cleanTags = normalizeStringList(tags, { splitComma: true });

  const home = ensureHomeDir();
  ensureDirSafe(BLUEPRINTS_DIR, home);
  const bpPath = ensureContainedNonSymlink(path.join(BLUEPRINTS_DIR, `${slug}.json`), home);

  let createdAt = new Date().toISOString();
  try {
    const prev = JSON.parse(fs.readFileSync(bpPath, 'utf8'));
    if (prev?.created_at) createdAt = prev.created_at;
  } catch {}

  const now = new Date().toISOString();
  const blueprint = {
    version: 1,
    id: slug,
    name: typeof name === 'string' && name.trim() ? name.trim() : slug,
    tags: cleanTags,
    source_type: sourceType,
    source_path: absFrom,
    variables,
    sha256: templateSha,
    template_sha256: templateSha,
    template,
    created_at: createdAt,
    updated_at: now,
  };

  safeWriteText(bpPath, `${JSON.stringify(blueprint, null, 2)}\n`, { rootDir: home, mode: 0o600 });

  return {
    action: 'save',
    id: slug,
    name: blueprint.name,
    tags: blueprint.tags,
    source_type: sourceType,
    variables,
    sha256: templateSha,
    path: bpPath,
    blueprint,
  };
}

export function listBlueprints() {
  const home = getReelsStudioHome();
  const bpDir = ensureContainedNonSymlink(BLUEPRINTS_DIR, home);
  if (!fs.existsSync(bpDir)) {
    return { action: 'ls', dir: bpDir, count: 0, blueprints: [] };
  }
  const entries = fs.readdirSync(bpDir, { withFileTypes: true });
  const blueprints = [];
  for (const ent of entries) {
    if (ent.isSymbolicLink() || !ent.isFile() || !ent.name.endsWith('.json')) continue;
    const p = path.join(bpDir, ent.name);
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.id) {
        blueprints.push({
          id: parsed.id,
          name: parsed.name || parsed.id,
          tags: Array.isArray(parsed.tags) ? parsed.tags : [],
          source_type: parsed.source_type || 'json_file',
          variables: Array.isArray(parsed.variables) ? parsed.variables : [],
          sha256: parsed.sha256 || parsed.template_sha256 || null,
          updated_at: parsed.updated_at || null,
        });
      }
    } catch {}
  }
  blueprints.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return {
    action: 'ls',
    dir: bpDir,
    count: blueprints.length,
    blueprints,
  };
}

export function getBlueprint(rawId) {
  const slug = assertValidSlug(rawId, 'blueprint id');
  const home = getReelsStudioHome();
  const bpPath = ensureContainedNonSymlink(path.join(BLUEPRINTS_DIR, `${slug}.json`), home);
  const { data } = readJsonFileStrict(bpPath, `blueprint "${slug}"`);
  return {
    action: 'show',
    id: slug,
    path: bpPath,
    blueprint: data,
  };
}

export function applyBlueprint({ id, outPath, vars = {} }) {
  const slug = assertValidSlug(id, 'blueprint id');
  if (!outPath || typeof outPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.json> is required', { exitCode: 2 });
  }

  const { path: bpPath, blueprint } = getBlueprint(slug);
  const absOut = guardNotOverwriteSource(outPath, [bpPath]);
  const varsMap = parseVarsInput(vars);
  const stats = { applied: new Set(), unresolved: new Set() };
  const rendered = substituteTemplateNode(blueprint.template, varsMap, stats);

  safeWriteText(absOut, `${JSON.stringify(rendered, null, 2)}\n`, { sources: [bpPath] });

  return {
    action: 'apply',
    id: slug,
    out: absOut,
    sha256: sha256File(absOut),
    template_sha256: blueprint.sha256 || blueprint.template_sha256 || null,
    vars: varsMap,
    applied_vars: [...stats.applied].sort(),
    unresolved_vars: [...stats.unresolved].sort(),
    rendered,
  };
}

// ─── 4. Resumable Batch Checkpoint ─────────────────────────────────────────────

export function validateResumeBatchManifest(rawManifest, allowedCommands = RESUME_BATCH_ALLOWED_COMMANDS) {
  if (!rawManifest || typeof rawManifest !== 'object' || Array.isArray(rawManifest)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Batch manifest must be a JSON object with a "jobs" array', { exitCode: 2 });
  }
  if (!Array.isArray(rawManifest.jobs) || rawManifest.jobs.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Batch manifest "jobs" must be a non-empty array', { exitCode: 2 });
  }

  const seenIds = new Set();
  return rawManifest.jobs.map((job, idx) => {
    if (!job || typeof job !== 'object' || Array.isArray(job)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `jobs[${idx}] must be an object`, { exitCode: 2 });
    }
    if (typeof job.id !== 'string' || !job.id.trim()) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `jobs[${idx}].id must be a non-empty string`, { exitCode: 2 });
    }
    const id = job.id.trim();
    if (seenIds.has(id)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Duplicate job id in batch manifest: "${id}"`, { exitCode: 2 });
    }
    seenIds.add(id);

    if (typeof job.command !== 'string' || !job.command.trim()) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `jobs[${idx}].command must be a non-empty string`, { exitCode: 2 });
    }
    const command = job.command.trim();
    if (!allowedCommands.has(command)) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Job "${id}" uses disallowed batch-resume command "${command}"`,
        { exitCode: 2, hint: `Allowed commands: ${[...allowedCommands].join(', ')}` },
      );
    }

    if (!Array.isArray(job.args) || !job.args.every((a) => typeof a === 'string')) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `jobs[${idx}].args must be an array of strings`, { exitCode: 2 });
    }

    return { id, command, args: [...job.args] };
  });
}

function fingerprintInputCandidate(rawToken, baseDir) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const candidate = rawToken.startsWith('@') ? rawToken.slice(1).trim() : rawToken.trim();
  if (!candidate || candidate.startsWith('-') || candidate.includes('\0')) return null;

  const pathsToTry = path.isAbsolute(candidate)
    ? [candidate]
    : [path.resolve(candidate), ...(baseDir ? [path.resolve(baseDir, candidate)] : [])];

  for (const p of pathsToTry) {
    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      continue;
    }
    if (st.isSymbolicLink() || !st.isFile()) continue;
    if (st.size <= SMALL_INPUT_HASH_BYTES) {
      return { path: p, size: st.size, sha256: sha256File(p) };
    }
    return { path: p, size: st.size, mtime_ms: Math.trunc(st.mtimeMs) };
  }
  return null;
}

export function computeJobHash(job, baseDir = null) {
  const inputFingerprints = [];
  const args = Array.isArray(job.args) ? job.args : [];

  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (OUTPUT_ARG_FLAGS.has(tok)) {
      i++; // Skip the output destination argument so generated outputs never alter job_hash
      continue;
    }
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq !== -1) {
        const flagName = tok.slice(0, eq);
        const flagVal = tok.slice(eq + 1);
        if (!OUTPUT_ARG_FLAGS.has(flagName)) {
          const fp = fingerprintInputCandidate(flagVal, baseDir);
          if (fp) inputFingerprints.push({ arg_index: i, ...fp });
        }
      }
      continue;
    }
    const fp = fingerprintInputCandidate(tok, baseDir);
    if (fp) {
      inputFingerprints.push({ arg_index: i, ...fp });
    }
  }

  const canonical = JSON.stringify({
    id: job.id,
    command: job.command,
    args,
    inputs: inputFingerprints,
  });
  return sha256Buffer(Buffer.from(canonical, 'utf8'));
}

function loadCheckpointState(absState, absManifest) {
  if (!fs.existsSync(absState)) {
    return {
      version: 1,
      manifest: absManifest,
      updated_at: null,
      jobs: {},
    };
  }
  const { data } = readJsonFileStrict(absState, 'batch checkpoint state file');
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid checkpoint state structure: ${absState}`, { exitCode: 2 });
  }
  const jobsMap = data.jobs && typeof data.jobs === 'object' && !Array.isArray(data.jobs) ? { ...data.jobs } : {};
  return {
    version: 1,
    manifest: data.manifest || absManifest,
    updated_at: data.updated_at || null,
    jobs: jobsMap,
  };
}

function persistCheckpointState(absState, absManifest, stateObj) {
  stateObj.manifest = absManifest;
  stateObj.updated_at = new Date().toISOString();
  const payload = `${JSON.stringify(stateObj, null, 2)}\n`;
  atomicWriteFile(absState, Buffer.from(payload, 'utf8'), { sources: [absManifest], mode: 0o600 });
}

export async function runResumableBatch({
  manifestPath,
  statePath,
  concurrency = 2,
  resume = false,
  retryFailed = false,
  dryRun = false,
  runJob,
}) {
  if (!manifestPath || typeof manifestPath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--manifest <batch.json> is required', { exitCode: 2 });
  }
  if (!statePath || typeof statePath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--state <state.json> is required', { exitCode: 2 });
  }

  const { absPath: absManifest, data: rawManifest } = readJsonFileStrict(manifestPath, 'batch manifest');
  const absState = guardNotOverwriteSource(statePath, [absManifest]);
  const jobs = validateResumeBatchManifest(rawManifest);
  const parsedConcurrency = parseConcurrency(concurrency ?? rawManifest.concurrency ?? 2);
  const manifestDir = path.dirname(absManifest);

  const stateObj = loadCheckpointState(absState, absManifest);

  const plan = jobs.map((job) => {
    const jobHash = computeJobHash(job, manifestDir);
    const prev = stateObj.jobs[job.id];
    const hashMatches = Boolean(prev && prev.job_hash === jobHash);
    const canReuseCache = Boolean(prev && prev.status === 'ok' && hashMatches);
    return {
      job,
      jobHash,
      prev,
      canReuseCache,
    };
  });

  if (dryRun) {
    const wouldCacheHits = plan.filter((p) => p.canReuseCache).length;
    return {
      ok: true,
      command: 'batch-resume',
      dry_run: true,
      manifest: absManifest,
      state_file: absState,
      concurrency: parsedConcurrency,
      resume: Boolean(resume),
      retry_failed: Boolean(retryFailed),
      total: plan.length,
      executed: 0,
      cache_hits: wouldCacheHits,
      would_execute: plan.length - wouldCacheHits,
      ok_count: wouldCacheHits,
      failed_count: 0,
      results: plan.map((p) => ({
        id: p.job.id,
        command: p.job.command,
        job_hash: p.jobHash,
        cache_hit: p.canReuseCache,
        previous_status: p.prev?.status || 'pending',
        planned_action: p.canReuseCache ? 'skip_cache_hit' : 'execute',
      })),
    };
  }

  const results = new Array(plan.length);
  const pendingIndices = [];

  for (let i = 0; i < plan.length; i++) {
    const item = plan[i];
    if (item.canReuseCache) {
      results[i] = {
        id: item.job.id,
        command: item.job.command,
        job_hash: item.jobHash,
        ok: true,
        status: 'ok',
        cache_hit: true,
        duration_ms: 0,
        output_or_error: item.prev.output_or_error ?? null,
      };
    } else {
      pendingIndices.push(i);
    }
  }

  let nextQueuePos = 0;
  async function worker() {
    while (true) {
      const qIdx = nextQueuePos++;
      if (qIdx >= pendingIndices.length) return;
      const idx = pendingIndices[qIdx];
      const { job, jobHash } = plan[idx];
      const startedAt = Date.now();

      try {
        const output = await runJob(job.command, job.args);
        const durationMs = Date.now() - startedAt;
        const record = {
          id: job.id,
          command: job.command,
          job_hash: jobHash,
          ok: true,
          status: 'ok',
          cache_hit: false,
          duration_ms: durationMs,
          output_or_error: output,
        };
        results[idx] = record;
        stateObj.jobs[job.id] = {
          id: job.id,
          command: job.command,
          job_hash: jobHash,
          status: 'ok',
          duration_ms: durationMs,
          updated_at: new Date().toISOString(),
          output_or_error: output,
        };
        persistCheckpointState(absState, absManifest, stateObj);
      } catch (err) {
        const ace = asReelsStudioError(err);
        const durationMs = Date.now() - startedAt;
        const safeErr = {
          code: ace.code,
          message: redactText(ace.message || ''),
          hint: redactText(ace.hint || ''),
        };
        const record = {
          id: job.id,
          command: job.command,
          job_hash: jobHash,
          ok: false,
          status: 'failed',
          cache_hit: false,
          duration_ms: durationMs,
          output_or_error: safeErr,
        };
        results[idx] = record;
        stateObj.jobs[job.id] = {
          id: job.id,
          command: job.command,
          job_hash: jobHash,
          status: 'failed',
          duration_ms: durationMs,
          updated_at: new Date().toISOString(),
          output_or_error: safeErr,
        };
        persistCheckpointState(absState, absManifest, stateObj);
      }
    }
  }

  if (pendingIndices.length > 0) {
    const poolSize = Math.min(parsedConcurrency, pendingIndices.length);
    await Promise.all(Array.from({ length: poolSize }, () => worker()));
  } else if (!fs.existsSync(absState)) {
    persistCheckpointState(absState, absManifest, stateObj);
  }

  const cacheHits = results.filter((r) => r.cache_hit).length;
  const executed = results.length - cacheHits;
  const okCount = results.filter((r) => r.ok).length;
  const failedCount = results.length - okCount;

  return {
    ok: failedCount === 0,
    command: 'batch-resume',
    manifest: absManifest,
    state_file: absState,
    concurrency: parsedConcurrency,
    resume: Boolean(resume),
    retry_failed: Boolean(retryFailed),
    total: results.length,
    executed,
    cache_hits: cacheHits,
    ok_count: okCount,
    failed_count: failedCount,
    results,
  };
}

// ─── Plugin Registration ───────────────────────────────────────────────────────

export default {
  name: 'studio-ops',
  version: '3.0.0',
  provides: ['studio-ops'],
  needs: ['env'],

  register(api) {
    api.registerService('studio-ops', {
      DEFAULT_BRAND_KIT,
      VALID_ASPECTS,
      CHARACTER_ANGLES,
      RESUME_BATCH_ALLOWED_COMMANDS,
      loadBrandKit,
      saveBrandKit,
      applyBrandKit,
      addCharacter,
      listCharacters,
      getCharacter,
      generateCharacterSheet,
      parseVarsInput,
      saveBlueprint,
      listBlueprints,
      getBlueprint,
      applyBlueprint,
      validateResumeBatchManifest,
      computeJobHash,
      runResumableBatch,
    });

    api.registerCommand({
      name: 'brand',
      summary: 'Brand Kit: manage logo, palette, Vietnamese font, voice, CTA & aspect, and apply to plan JSON',
      usage: 'reels-studio brand [show | set [--name --logo --primary --accent --bg --font --voice --cta --aspect] | apply --plan <plan.json> --out <out.json>]',
      async run({ args, flags }) {
        const action = args[0] || 'show';
        if (action === 'show') {
          const loaded = loadBrandKit();
          return {
            action: 'show',
            zero_paywall: ZERO_PAYWALL,
            zero_watermark: ZERO_WATERMARK,
            path: loaded.path,
            configured: loaded.configured,
            brand: loaded.brand,
          };
        }
        if (action === 'set') {
          return saveBrandKit({
            name: flags.name,
            logo: flags.logo,
            primary: flags.primary,
            accent: flags.accent,
            bg: flags.bg,
            font: flags.font,
            voice: flags.voice,
            cta: flags.cta,
            aspect: flags.aspect,
          });
        }
        if (action === 'apply') {
          return applyBrandKit({
            planPath: flags.plan ? String(flags.plan) : '',
            outPath: flags.out ? String(flags.out) : '',
          });
        }
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown brand subcommand: "${action}"`,
          { exitCode: 2, hint: 'Use one of: show, set, apply.' },
        );
      },
    });

    api.registerCommand({
      name: 'character',
      summary: 'Character Consistency: manage recurring character profiles and multi-angle turnaround sheets',
      usage: 'reels-studio character [ls | add --id <slug> --name <name> [--appearance --voice --ref --style] | show <id> | sheet <id> --out <file.json>]',
      async run({ args, flags }) {
        const action = args[0] || 'ls';
        if (action === 'ls') {
          return listCharacters();
        }
        if (action === 'add') {
          return addCharacter({
            id: flags.id ?? args[1],
            name: flags.name,
            appearance: flags.appearance ?? '',
            voice: flags.voice ?? '',
            refs: flags.ref ?? flags.refs ?? [],
            style: flags.style ?? '',
          });
        }
        if (action === 'show') {
          return getCharacter(args[1] ?? flags.id);
        }
        if (action === 'sheet') {
          return generateCharacterSheet({
            id: args[1] ?? flags.id,
            outPath: flags.out ? String(flags.out) : '',
          });
        }
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown character subcommand: "${action}"`,
          { exitCode: 2, hint: 'Use one of: ls, add, show <id>, sheet <id> --out <file.json>.' },
        );
      },
    });

    api.registerCommand({
      name: 'blueprint',
      summary: 'Reusable Blueprint: save parameterized templates from plans or projects and render with --vars',
      usage: 'reels-studio blueprint [ls | save --id <slug> --from <path> [--name <n>] [--tags <a,b>] | show <id> | apply <id> --out <out.json> [--vars <k=v,...>]]',
      async run({ args, flags }) {
        const action = args[0] || 'ls';
        if (action === 'ls') {
          return listBlueprints();
        }
        if (action === 'save') {
          return saveBlueprint({
            id: flags.id ?? args[1],
            fromPath: flags.from ? String(flags.from) : '',
            name: flags.name ? String(flags.name) : '',
            tags: flags.tags ?? [],
          });
        }
        if (action === 'show') {
          return getBlueprint(args[1] ?? flags.id);
        }
        if (action === 'apply') {
          return applyBlueprint({
            id: args[1] ?? flags.id,
            outPath: flags.out ? String(flags.out) : '',
            vars: flags.vars ?? {},
          });
        }
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown blueprint subcommand: "${action}"`,
          { exitCode: 2, hint: 'Use one of: ls, save, show <id>, apply <id> --out <out.json>.' },
        );
      },
    });

    api.registerCommand({
      name: 'batch-resume',
      summary: 'Resumable Batch Checkpoint: SHA-256 job caching with atomic per-job state persistence',
      usage: 'reels-studio batch-resume --manifest <file> --state <state.json> [--concurrency 2] [--resume] [--retry-failed] [--dry-run]',
      async run(ctx) {
        const { kernel, flags } = ctx;
        const resumeFlag = parseBoolFlagWithCarry(flags, 'resume');
        const retryFlag = parseBoolFlagWithCarry(flags, 'retry-failed');
        const dryRunFlag = parseBoolFlagWithCarry(flags, 'dry-run');

        const runJob = typeof ctx.run === 'function'
          ? (cmd, rawArgs) => ctx.run(cmd, rawArgs)
          : (cmd, rawArgs) => {
              const parsed = parseCliArgs(rawArgs);
              return kernel.runCommand(cmd, parsed.positionals, parsed.flags, { rawArgv: [cmd, ...rawArgs] });
            };

        return runResumableBatch({
          manifestPath: flags.manifest ? String(flags.manifest) : '',
          statePath: flags.state ? String(flags.state) : '',
          concurrency: flags.concurrency ?? 2,
          resume: resumeFlag.enabled,
          retryFailed: retryFlag.enabled,
          dryRun: dryRunFlag.enabled,
          runJob,
        });
      },
    });

    // ─── MCP Tools (4) ─────────────────────────────────────────────────────────

    api.registerMcpTool({
      name: 'reels_brand_profile',
      description: 'Show, update, or apply the Reels Studio Brand Kit (logo, palette, Vietnamese font, voice, CTA, aspect) to a plan JSON',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'show | set | apply (default: show)' },
          name: { type: 'string' },
          logo: { type: 'string' },
          primary: { type: 'string', description: 'Hex color #RRGGBB' },
          accent: { type: 'string', description: 'Hex color #RRGGBB' },
          bg: { type: 'string', description: 'Hex color #RRGGBB' },
          font: { type: 'string' },
          voice: { type: 'string' },
          cta: { type: 'string' },
          aspect: { type: 'string', description: '9:16 | 16:9 | 16:9-4k | 1:1 | 4:5' },
          plan: { type: 'string', description: 'Input plan JSON path (for apply)' },
          out: { type: 'string', description: 'Output plan JSON path (for apply)' },
        },
      },
      handler: (args = {}) => {
        const action = args.action ? String(args.action) : 'show';
        const flags = {};
        for (const k of ['name', 'logo', 'primary', 'accent', 'bg', 'font', 'voice', 'cta', 'aspect', 'plan', 'out']) {
          if (args[k] !== undefined) flags[k] = String(args[k]);
        }
        return api.kernel.runCommand('brand', [action], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_character_manage',
      description: 'Manage consistent recurring characters (ls, add, show, or export multi-angle turnaround sheet JSON)',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'ls | add | show | sheet (default: ls)' },
          id: { type: 'string', description: 'Character slug ^[a-z0-9][a-z0-9_-]{0,47}$' },
          name: { type: 'string' },
          appearance: { type: 'string' },
          voice: { type: 'string' },
          style: { type: 'string' },
          ref: { type: 'string', description: 'Single reference image path' },
          refs: { type: 'array', items: { type: 'string' }, description: 'Reference image paths' },
          out: { type: 'string', description: 'Output JSON file path (for sheet)' },
        },
      },
      handler: (args = {}) => {
        const action = args.action ? String(args.action) : 'ls';
        const pos = [action];
        const flags = {};
        if (args.id) {
          if (action === 'show' || action === 'sheet') pos.push(String(args.id));
          flags.id = String(args.id);
        }
        if (args.name !== undefined) flags.name = String(args.name);
        if (args.appearance !== undefined) flags.appearance = String(args.appearance);
        if (args.voice !== undefined) flags.voice = String(args.voice);
        if (args.style !== undefined) flags.style = String(args.style);
        if (args.refs !== undefined) flags.ref = args.refs;
        else if (args.ref !== undefined) flags.ref = String(args.ref);
        if (args.out !== undefined) flags.out = String(args.out);
        return api.kernel.runCommand('character', pos, flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_blueprint_manage',
      description: 'Save reusable video blueprints from a plan JSON or project directory, list/show blueprints, or render with template variables',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'ls | save | show | apply (default: ls)' },
          id: { type: 'string', description: 'Blueprint slug ^[a-z0-9][a-z0-9_-]{0,47}$' },
          from: { type: 'string', description: 'Source JSON file or project directory (for save)' },
          name: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          out: { type: 'string', description: 'Output JSON path (for apply)' },
          vars: { type: 'object', description: 'Template variable key/value map (for apply)' },
        },
      },
      handler: (args = {}) => {
        const action = args.action ? String(args.action) : 'ls';
        const pos = [action];
        const flags = {};
        if (args.id) {
          if (action === 'show' || action === 'apply') pos.push(String(args.id));
          flags.id = String(args.id);
        }
        if (args.from !== undefined) flags.from = String(args.from);
        if (args.name !== undefined) flags.name = String(args.name);
        if (args.tags !== undefined) flags.tags = args.tags;
        if (args.out !== undefined) flags.out = String(args.out);
        if (args.vars !== undefined) flags.vars = args.vars;
        return api.kernel.runCommand('blueprint', pos, flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_batch_resume',
      description: 'Execute a resumable checkpointed batch manifest with SHA-256 job caching and atomic state updates',
      inputSchema: {
        type: 'object',
        required: ['manifest', 'state'],
        properties: {
          manifest: { type: 'string', description: 'Path to batch manifest JSON' },
          state: { type: 'string', description: 'Path to checkpoint state JSON' },
          concurrency: { type: 'number', description: 'Integer 1..4 (default 2)' },
          resume: { type: 'boolean' },
          retry_failed: { type: 'boolean' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = {
          manifest: args.manifest,
          state: args.state,
        };
        if (args.concurrency !== undefined) flags.concurrency = String(args.concurrency);
        if (args.resume) flags.resume = true;
        if (args.retry_failed) flags['retry-failed'] = true;
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('batch-resume', [], flags);
      },
    });
  },
};
