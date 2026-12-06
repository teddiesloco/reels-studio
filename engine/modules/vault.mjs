// Reels Studio v3.0.0 — Encrypted Vault (AES-256-GCM + scrypt), BudgetGuard, Cost Ledger & Secret-Guard Scanner
// MIT License | @zero-paywall = true | @zero-watermark = true | 0 external runtime dependencies

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureHomeDir, getReelsStudioHome } from '../core/config.mjs';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import { atomicWriteFile, ensureContainedNonSymlink, ensureDirSafe, safeWriteText } from '../core/paths.mjs';

const KEY_NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const IDENT_RE = /^[A-Za-z0-9._:-]{1,64}$/;

const VAULT_FILE = 'vault.enc.json';
const VAULT_KEY_FILE = '.vault.key';
const BUDGET_FILE = 'budget.json';
const COST_LEDGER_FILE = 'cost-ledger.json';

const SCRYPT_PARAMS = Object.freeze({ N: 16384, r: 8, p: 1 });
const SCRYPT_KEY_LEN = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export const DEFAULT_BUDGET = Object.freeze({
  monthly_limit_usd: 50,
  per_video_limit_usd: 5,
  currency: 'USD',
});

const MAX_SCAN_FILE_BYTES = 2 * 1024 * 1024;
const SKIP_SCAN_DIRS = Object.freeze(new Set(['.git', 'node_modules']));
const SKIP_SCAN_EXTS = Object.freeze(
  new Set([
    '.png',
    '.mp4',
    '.wav',
    '.jpg',
    '.jpeg',
    '.webp',
    '.zip',
    '.mov',
    '.webm',
    '.gif',
    '.mp3',
    '.aac',
    '.flac',
    '.ogg',
    '.m4a',
    '.mkv',
    '.avi',
    '.ico',
    '.pdf',
    '.woff',
    '.woff2',
    '.ttf',
    '.otf',
    '.tar',
    '.gz',
    '.7z',
    '.exe',
    '.dmg',
    '.so',
    '.dylib',
    '.dll',
  ]),
);

// Build detection patterns via joined fragments so this source file never self-triggers secret scans.
export const SECRET_RULES = Object.freeze([
  {
    id: 'google_api_key',
    re: new RegExp(`(?<![A-Za-z0-9_-])${['AI', 'za'].join('')}[0-9A-Za-z_-]{20,}`, 'g'),
  },
  {
    id: 'sk_api_key',
    re: new RegExp(`(?<![A-Za-z0-9_-])${['s', 'k-'].join('')}[A-Za-z0-9_-]{16,}`, 'g'),
  },
  {
    id: 'github_token',
    re: new RegExp(`(?<![A-Za-z0-9_-])${['gh', 'p_'].join('')}[A-Za-z0-9]{20,}`, 'g'),
  },
  {
    id: 'github_pat',
    re: new RegExp(`(?<![A-Za-z0-9_-])${['github', '_pat_'].join('')}[A-Za-z0-9_]{20,}`, 'g'),
  },
  {
    id: 'aws_access_key',
    re: new RegExp(`(?<![A-Za-z0-9_-])${['AK', 'IA'].join('')}[0-9A-Z]{16}(?![A-Za-z0-9])`, 'g'),
  },
  {
    id: 'private_key',
    re: new RegExp(['-----BEG', 'IN [A-Z ]*PRIV', 'ATE KEY-----'].join(''), 'g'),
  },
  {
    id: 'session_cookie',
    re: new RegExp(`(?<![A-Za-z0-9_])${['hatch', '_sess='].join('')}[A-Za-z0-9._%-]{8,}`, 'g'),
  },
  {
    id: 'bearer_jwt',
    re: new RegExp(`(?<![A-Za-z0-9_-])${['ey', 'J'].join('')}[A-Za-z0-9_-]{15,}\\.[A-Za-z0-9_-]{15,}\\.[A-Za-z0-9_-]{10,}`, 'g'),
  },
]);

function roundUsd(n) {
  return Math.round(Number(n) * 1e6) / 1e6;
}

function currentMonthUtc() {
  return new Date().toISOString().slice(0, 7);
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

async function readStdinText() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseNonNegativeNumber(raw, label) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} is required`, { exitCode: 2 });
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid ${label} "${raw}": must be a finite number >= 0`,
      { exitCode: 2 },
    );
  }
  return n;
}

function readModeOctal(filePath) {
  try {
    return `0${(fs.statSync(filePath).mode & 0o777).toString(8)}`;
  } catch {
    return null;
  }
}

function assertRegularNonLinked(filePath, label) {
  let st;
  try {
    st = fs.lstatSync(filePath);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect ${label}: ${err.message}`, { exitCode: 2 });
  }
  if (st.isSymbolicLink()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink ${label}: ${filePath}`, { exitCode: 2 });
  }
  if (st.isDirectory()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `${label} is a directory: ${filePath}`, { exitCode: 2 });
  }
  if (st.nlink > 1) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Refusing hardlinked ${label} (nlink=${st.nlink}): ${filePath}`,
      { exitCode: 2 },
    );
  }
  return st;
}

export function maskSecret(val) {
  const s = String(val ?? '').replace(/[\r\n]+/g, ' ');
  const len = s.length;
  if (len === 0) return '';
  if (len <= 4) return '***';
  // Keep at most 20% prefix (capped at 8) + "***" + at most 15% suffix (capped at 6) => shown <= 35% <= 40%, masked >= 60%.
  const headLen = Math.min(Math.floor(len * 0.2), 8);
  const tailLen = Math.min(Math.floor(len * 0.15), 6);
  const head = headLen > 0 ? s.slice(0, headLen) : '';
  const tail = tailLen > 0 ? s.slice(len - tailLen) : '';
  return `${head}***${tail}`;
}

export function getVaultPath() {
  return path.join(getReelsStudioHome(), VAULT_FILE);
}

export function getVaultKeyPath() {
  return path.join(getReelsStudioHome(), VAULT_KEY_FILE);
}

export function getBudgetPath() {
  return path.join(getReelsStudioHome(), BUDGET_FILE);
}

export function getCostLedgerPath() {
  return path.join(getReelsStudioHome(), COST_LEDGER_FILE);
}

function resolveMasterKey({ createIfMissing = true } = {}) {
  const envKey = process.env.REELS_STUDIO_VAULT_KEY;
  if (typeof envKey === 'string' && envKey.trim()) {
    return { key: envKey.trim(), source: 'env', keyPath: getVaultKeyPath() };
  }

  const home = createIfMissing ? ensureHomeDir() : getReelsStudioHome();
  const keyPath = ensureContainedNonSymlink(VAULT_KEY_FILE, home);
  const st = assertRegularNonLinked(keyPath, 'vault master key file');

  if (st) {
    let raw = '';
    try {
      raw = fs.readFileSync(keyPath, 'utf8').trim();
    } catch (err) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot read vault key file: ${err.message}`, { exitCode: 2 });
    }
    if (!raw) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'Vault master key file is empty', { exitCode: 2 });
    }
    return { key: raw, source: 'file', keyPath };
  }

  if (!createIfMissing) {
    return { key: null, source: 'none', keyPath };
  }

  const generated = crypto.randomBytes(32).toString('hex');
  safeWriteText(keyPath, `${generated}\n`, { rootDir: home, mode: 0o600, rejectHardlink: true });
  return { key: generated, source: 'file', keyPath };
}

export function encryptVaultPayload(payloadObj, masterKey) {
  if (typeof masterKey !== 'string' || !masterKey) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Vault master key is required for encryption', { exitCode: 2 });
  }
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const derivedKey = crypto.scryptSync(masterKey, salt, SCRYPT_KEY_LEN, SCRYPT_PARAMS);
  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', derivedKey, iv);
    const plaintext = Buffer.from(JSON.stringify(payloadObj), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      version: 1,
      kdf: 'scrypt',
      cipher: 'aes-256-gcm',
      salt: salt.toString('hex'),
      iv: iv.toString('hex'),
      tag: tag.toString('hex'),
      ciphertext: ciphertext.toString('base64'),
    };
  } finally {
    derivedKey.fill(0);
  }
}

export function decryptVaultPayload(envelope, masterKey) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'Corrupted vault envelope: expected JSON object', { exitCode: 2 });
  }
  if (envelope.version !== 1 || envelope.kdf !== 'scrypt' || envelope.cipher !== 'aes-256-gcm') {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'Unsupported vault envelope format or cipher', { exitCode: 2 });
  }
  if (
    typeof envelope.salt !== 'string' ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.tag !== 'string' ||
    typeof envelope.ciphertext !== 'string'
  ) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'Incomplete vault envelope fields', { exitCode: 2 });
  }
  if (typeof masterKey !== 'string' || !masterKey) {
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      'Vault master key missing (set REELS_STUDIO_VAULT_KEY or restore .vault.key)',
      { exitCode: 2 },
    );
  }

  const salt = Buffer.from(envelope.salt, 'hex');
  const iv = Buffer.from(envelope.iv, 'hex');
  const tag = Buffer.from(envelope.tag, 'hex');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const derivedKey = crypto.scryptSync(masterKey, salt, SCRYPT_KEY_LEN, SCRYPT_PARAMS);

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', derivedKey, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.entries !== 'object' || Array.isArray(parsed.entries)) {
      throw new Error('Malformed vault payload');
    }
    return parsed;
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      'Failed to decrypt vault: invalid master key or tampered vault.enc.json',
      { exitCode: 2, hint: 'Verify REELS_STUDIO_VAULT_KEY or <REELS_STUDIO_HOME>/.vault.key.' },
    );
  } finally {
    derivedKey.fill(0);
  }
}

function emptyVaultData() {
  return {
    version: 1,
    updated_at: null,
    entries: {},
  };
}

function normalizeVaultEntry(rawEntry) {
  const slots = Array.isArray(rawEntry?.slots)
    ? rawEntry.slots.map((s) => String(s)).filter(Boolean)
    : [];
  const activeIdx = Number.isInteger(rawEntry?.active_index) && rawEntry.active_index >= 0 && rawEntry.active_index < slots.length
    ? rawEntry.active_index
    : 0;
  return {
    slots,
    active_index: activeIdx,
    created_at: rawEntry?.created_at || null,
    updated_at: rawEntry?.updated_at || null,
  };
}

export function loadVault({ createKeyIfMissing = false } = {}) {
  const home = getReelsStudioHome();
  const vaultPath = ensureContainedNonSymlink(VAULT_FILE, home);
  const st = assertRegularNonLinked(vaultPath, 'encrypted vault file');
  if (!st) {
    return { exists: false, path: vaultPath, data: emptyVaultData() };
  }

  let envelope;
  try {
    envelope = JSON.parse(fs.readFileSync(vaultPath, 'utf8'));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Invalid JSON in encrypted vault: ${vaultPath}`, { exitCode: 2 });
  }

  const keyInfo = resolveMasterKey({ createIfMissing: createKeyIfMissing });
  const rawPayload = decryptVaultPayload(envelope, keyInfo.key);
  const entries = {};
  for (const [k, v] of Object.entries(rawPayload.entries || {})) {
    entries[k] = normalizeVaultEntry(v);
  }

  return {
    exists: true,
    path: vaultPath,
    masterKeySource: keyInfo.source,
    data: {
      version: 1,
      updated_at: rawPayload.updated_at || null,
      entries,
    },
  };
}

export function saveVault(vaultData) {
  const home = ensureHomeDir();
  ensureDirSafe(home);
  const vaultPath = ensureContainedNonSymlink(VAULT_FILE, home);
  const keyInfo = resolveMasterKey({ createIfMissing: true });
  const payload = {
    version: 1,
    updated_at: new Date().toISOString(),
    entries: vaultData?.entries && typeof vaultData.entries === 'object' ? vaultData.entries : {},
  };
  const envelope = encryptVaultPayload(payload, keyInfo.key);
  const serialized = `${JSON.stringify(envelope, null, 2)}\n`;
  atomicWriteFile(vaultPath, Buffer.from(serialized, 'utf8'), {
    rootDir: home,
    mode: 0o600,
    rejectHardlink: true,
  });
  return {
    path: vaultPath,
    mode: readModeOctal(vaultPath),
    masterKeySource: keyInfo.source,
    keyPath: keyInfo.keyPath,
  };
}

function summarizeVaultEntry(name, entry) {
  const norm = normalizeVaultEntry(entry);
  const activeSecret = norm.slots[norm.active_index] ?? '';
  return {
    name,
    slot_count: norm.slots.length,
    active_index: norm.active_index,
    masked_preview: maskSecret(activeSecret),
    updated_at: norm.updated_at,
  };
}

function assertValidKeyName(rawName) {
  if (!rawName || typeof rawName !== 'string' || !KEY_NAME_RE.test(rawName)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid key name: "${rawName || ''}"`,
      {
        exitCode: 2,
        hint: 'Key name must match ^[A-Z][A-Z0-9_]{1,63}$ (e.g. TTS_API_KEY).',
      },
    );
  }
  return rawName;
}

function assertNoArgvSecret(args, flags, rawName) {
  if (
    args.length > 2 ||
    flags.value !== undefined ||
    flags.secret !== undefined ||
    flags.key !== undefined ||
    (typeof rawName === 'string' && rawName.includes('='))
  ) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Passing secret values via command-line argv or flags is forbidden.',
      {
        exitCode: 2,
        hint: 'Provide the secret via REELS_STUDIO_KEY_VALUE env var or pipe on stdin: printf "%s" "$VAL" | reels-studio vault set NAME',
      },
    );
  }
}

async function readSecretInput(keyName) {
  let secretVal = process.env.REELS_STUDIO_KEY_VALUE;
  if (secretVal === undefined) {
    secretVal = await readStdinText();
  }
  secretVal = String(secretVal || '').replace(/[\r\n]+$/, '');
  if (!secretVal) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `No secret value received for "${keyName}".`,
      {
        exitCode: 2,
        hint: 'Provide the secret via REELS_STUDIO_KEY_VALUE env var or stdin.',
      },
    );
  }
  return secretVal;
}

export function setVaultSecret(rawName, secretVal) {
  const name = assertValidKeyName(rawName);
  const cleanSecret = String(secretVal || '').replace(/[\r\n]+$/, '');
  if (!cleanSecret) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Secret value for "${name}" cannot be empty`, { exitCode: 2 });
  }
  const loaded = loadVault({ createKeyIfMissing: false });
  const now = new Date().toISOString();
  const existing = loaded.data.entries[name];
  if (existing && Array.isArray(existing.slots) && existing.slots.length > 0) {
    existing.slots[0] = cleanSecret;
    existing.active_index = 0;
    existing.updated_at = now;
  } else {
    loaded.data.entries[name] = {
      slots: [cleanSecret],
      active_index: 0,
      created_at: now,
      updated_at: now,
    };
  }
  const saved = saveVault(loaded.data);
  const summary = summarizeVaultEntry(name, loaded.data.entries[name]);
  return {
    action: 'set',
    ...summary,
    path: saved.path,
    mode: saved.mode,
    stored: true,
  };
}

export function addVaultSlot(rawName, secretVal) {
  const name = assertValidKeyName(rawName);
  const cleanSecret = String(secretVal || '').replace(/[\r\n]+$/, '');
  if (!cleanSecret) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Secret value for "${name}" cannot be empty`, { exitCode: 2 });
  }
  const loaded = loadVault({ createKeyIfMissing: false });
  const now = new Date().toISOString();
  const existing = loaded.data.entries[name];
  if (existing && Array.isArray(existing.slots) && existing.slots.length > 0) {
    existing.slots.push(cleanSecret);
    existing.updated_at = now;
  } else {
    loaded.data.entries[name] = {
      slots: [cleanSecret],
      active_index: 0,
      created_at: now,
      updated_at: now,
    };
  }
  const saved = saveVault(loaded.data);
  const entry = loaded.data.entries[name];
  const summary = summarizeVaultEntry(name, entry);
  return {
    action: 'add-slot',
    ...summary,
    added_slot_index: entry.slots.length - 1,
    added_masked_preview: maskSecret(cleanSecret),
    path: saved.path,
    mode: saved.mode,
    stored: true,
  };
}

export function rotateVaultSlot(rawName, targetSlot = undefined) {
  const name = assertValidKeyName(rawName);
  const loaded = loadVault({ createKeyIfMissing: false });
  const entry = loaded.data.entries[name];
  if (!entry || !Array.isArray(entry.slots) || entry.slots.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Vault entry "${name}" not found`, { exitCode: 2 });
  }
  const previousIndex = entry.active_index;
  if (targetSlot !== undefined && targetSlot !== null && String(targetSlot).trim() !== '') {
    const idx = Number.parseInt(String(targetSlot), 10);
    if (!Number.isInteger(idx) || idx < 0 || idx >= entry.slots.length) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Invalid slot index "${targetSlot}" for "${name}" (valid: 0..${entry.slots.length - 1})`,
        { exitCode: 2 },
      );
    }
    entry.active_index = idx;
  } else {
    entry.active_index = (previousIndex + 1) % entry.slots.length;
  }
  entry.updated_at = new Date().toISOString();
  const saved = saveVault(loaded.data);
  const summary = summarizeVaultEntry(name, entry);
  return {
    action: 'rotate',
    ...summary,
    previous_index: previousIndex,
    rotated: entry.slots.length > 1 || entry.active_index !== previousIndex,
    path: saved.path,
    mode: saved.mode,
  };
}

export function removeVaultSecret(rawName) {
  const name = assertValidKeyName(rawName);
  const loaded = loadVault({ createKeyIfMissing: false });
  const existed = Object.prototype.hasOwnProperty.call(loaded.data.entries, name);
  if (existed) {
    delete loaded.data.entries[name];
    saveVault(loaded.data);
  }
  return {
    action: 'rm',
    name,
    removed: existed,
    path: loaded.path,
  };
}

export function listVaultEntries() {
  const loaded = loadVault({ createKeyIfMissing: false });
  const names = Object.keys(loaded.data.entries).sort();
  const entries = names.map((name) => summarizeVaultEntry(name, loaded.data.entries[name]));
  return {
    action: 'ls',
    path: loaded.path,
    exists: loaded.exists,
    mode: readModeOctal(loaded.path),
    cipher: 'aes-256-gcm',
    kdf: 'scrypt',
    count: entries.length,
    entries,
  };
}

export function getVaultStatus() {
  const home = getReelsStudioHome();
  const vaultPath = ensureContainedNonSymlink(VAULT_FILE, home);
  const keyInfo = resolveMasterKey({ createIfMissing: false });
  const loaded = loadVault({ createKeyIfMissing: false });
  const names = Object.keys(loaded.data.entries).sort();
  const entries = names.map((name) => summarizeVaultEntry(name, loaded.data.entries[name]));
  const totalSlots = entries.reduce((acc, item) => acc + item.slot_count, 0);

  return {
    action: 'status',
    zero_paywall: ZERO_PAYWALL,
    zero_watermark: ZERO_WATERMARK,
    vault_path: vaultPath,
    exists: loaded.exists,
    mode: readModeOctal(vaultPath),
    cipher: 'aes-256-gcm',
    kdf: 'scrypt',
    master_key_source: keyInfo.source,
    key_file_path: keyInfo.keyPath,
    key_file_mode: readModeOctal(keyInfo.keyPath),
    entries_count: entries.length,
    total_slots: totalSlots,
    updated_at: loaded.data.updated_at,
    entries,
  };
}

// Internal service helper: returns the active plaintext secret for a named key (never returned via CLI/MCP).
export function getActiveVaultSecret(rawName) {
  const name = assertValidKeyName(rawName);
  const loaded = loadVault({ createKeyIfMissing: false });
  const entry = loaded.data.entries[name];
  if (!entry || !Array.isArray(entry.slots) || entry.slots.length === 0) {
    return null;
  }
  const idx = entry.active_index >= 0 && entry.active_index < entry.slots.length ? entry.active_index : 0;
  return entry.slots[idx] || null;
}

// Internal service helper: rotates to the next slot on 429 and returns the newly active plaintext secret.
export function rotateVaultSecret(rawName) {
  rotateVaultSlot(rawName);
  return getActiveVaultSecret(rawName);
}

// ─── BudgetGuard & Cost Ledger ─────────────────────────────────────────────────

export function loadCostLedger() {
  const home = getReelsStudioHome();
  const ledgerPath = ensureContainedNonSymlink(COST_LEDGER_FILE, home);
  const st = assertRegularNonLinked(ledgerPath, 'cost ledger file');
  if (!st) {
    return {
      path: ledgerPath,
      exists: false,
      data: { version: 1, currency: 'USD', entries: [] },
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Invalid JSON in cost ledger: ${ledgerPath}`, { exitCode: 2 });
  }
  const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
  return {
    path: ledgerPath,
    exists: true,
    data: {
      version: 1,
      currency: typeof parsed?.currency === 'string' ? parsed.currency : 'USD',
      entries,
    },
  };
}

export function recordCost({ provider, op, usd, videoId = null, tokens = 0, timestamp = null }) {
  const cleanProvider = typeof provider === 'string' ? provider.trim() : '';
  const cleanOp = typeof op === 'string' ? op.trim() : '';
  if (!cleanProvider || !IDENT_RE.test(cleanProvider)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --provider "${provider || ''}": must match ^[A-Za-z0-9._:-]{1,64}$`,
      { exitCode: 2 },
    );
  }
  if (!cleanOp || !IDENT_RE.test(cleanOp)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --op "${op || ''}": must match ^[A-Za-z0-9._:-]{1,64}$`,
      { exitCode: 2 },
    );
  }
  const usdVal = roundUsd(parseNonNegativeNumber(usd, '--usd'));
  let tokensVal = 0;
  if (tokens !== undefined && tokens !== null && String(tokens).trim() !== '') {
    const parsedTokens = Number(tokens);
    if (!Number.isInteger(parsedTokens) || parsedTokens < 0) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Invalid --tokens "${tokens}": must be a non-negative integer`,
        { exitCode: 2 },
      );
    }
    tokensVal = parsedTokens;
  }

  const ts = timestamp ? new Date(timestamp).toISOString() : new Date().toISOString();
  const month = ts.slice(0, 7);
  const entry = {
    id: `cost-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    timestamp: ts,
    month,
    provider: cleanProvider,
    op: cleanOp,
    usd: usdVal,
    video_id: videoId ? String(videoId).trim() : null,
    tokens: tokensVal,
  };

  const home = ensureHomeDir();
  const loaded = loadCostLedger();
  loaded.data.entries.push(entry);
  const ledgerPath = ensureContainedNonSymlink(COST_LEDGER_FILE, home);
  safeWriteText(ledgerPath, `${JSON.stringify(loaded.data, null, 2)}\n`, {
    rootDir: home,
    mode: 0o600,
    rejectHardlink: true,
  });

  const report = getCostReport({ month });
  return {
    action: 'record',
    path: ledgerPath,
    mode: readModeOctal(ledgerPath),
    entry,
    total_usd: report.total_usd,
    month_usd: report.month_usd,
    entries_count: report.entries_count,
  };
}

export function getCostReport({ month = null, limit = 20 } = {}) {
  const targetMonth = month ? String(month).trim() : currentMonthUtc();
  if (!MONTH_RE.test(targetMonth)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --month "${targetMonth}": expected YYYY-MM`,
      { exitCode: 2 },
    );
  }
  const parsedLimit = Number.parseInt(String(limit ?? 20), 10);
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 500) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --limit "${limit}": must be an integer within [1, 500]`,
      { exitCode: 2 },
    );
  }

  const loaded = loadCostLedger();
  const entries = loaded.data.entries;
  let totalUsd = 0;
  let monthUsd = 0;
  let monthCount = 0;
  const byProvider = {};

  for (const e of entries) {
    const val = Number.isFinite(Number(e?.usd)) ? Number(e.usd) : 0;
    const tok = Number.isFinite(Number(e?.tokens)) ? Number(e.tokens) : 0;
    const eMonth = typeof e?.month === 'string' && MONTH_RE.test(e.month)
      ? e.month
      : (typeof e?.timestamp === 'string' ? e.timestamp.slice(0, 7) : '');
    const prov = typeof e?.provider === 'string' && e.provider ? e.provider : 'unknown';

    totalUsd += val;
    if (!byProvider[prov]) {
      byProvider[prov] = { usd: 0, total_usd: 0, month_usd: 0, count: 0, month_count: 0, tokens: 0 };
    }
    byProvider[prov].total_usd += val;
    byProvider[prov].usd += val;
    byProvider[prov].count += 1;
    byProvider[prov].tokens += tok;

    if (eMonth === targetMonth) {
      monthUsd += val;
      monthCount += 1;
      byProvider[prov].month_usd += val;
      byProvider[prov].month_count += 1;
    }
  }

  for (const prov of Object.keys(byProvider)) {
    byProvider[prov].usd = roundUsd(byProvider[prov].usd);
    byProvider[prov].total_usd = roundUsd(byProvider[prov].total_usd);
    byProvider[prov].month_usd = roundUsd(byProvider[prov].month_usd);
  }

  const recentEntries = entries.slice(-parsedLimit).reverse();

  return {
    action: 'show',
    path: loaded.path,
    mode: readModeOctal(loaded.path),
    currency: loaded.data.currency,
    month: targetMonth,
    total_usd: roundUsd(totalUsd),
    month_usd: roundUsd(monthUsd),
    by_provider: byProvider,
    entries_count: entries.length,
    month_entries_count: monthCount,
    recent_entries: recentEntries,
  };
}

export function loadBudget() {
  const home = getReelsStudioHome();
  const budgetPath = ensureContainedNonSymlink(BUDGET_FILE, home);
  const st = assertRegularNonLinked(budgetPath, 'budget file');
  if (!st) {
    return {
      path: budgetPath,
      exists: false,
      budget: {
        ...DEFAULT_BUDGET,
        updated_at: null,
      },
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(budgetPath, 'utf8'));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Invalid JSON in budget config: ${budgetPath}`, { exitCode: 2 });
  }
  return {
    path: budgetPath,
    exists: true,
    budget: {
      monthly_limit_usd: Number.isFinite(Number(parsed?.monthly_limit_usd))
        ? roundUsd(Number(parsed.monthly_limit_usd))
        : DEFAULT_BUDGET.monthly_limit_usd,
      per_video_limit_usd: Number.isFinite(Number(parsed?.per_video_limit_usd))
        ? roundUsd(Number(parsed.per_video_limit_usd))
        : DEFAULT_BUDGET.per_video_limit_usd,
      currency: typeof parsed?.currency === 'string' && parsed.currency ? parsed.currency : DEFAULT_BUDGET.currency,
      updated_at: parsed?.updated_at || null,
    },
  };
}

export function saveBudget({ monthlyLimitUsd, perVideoLimitUsd }) {
  if (monthlyLimitUsd === undefined && perVideoLimitUsd === undefined) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'Specify at least one of --monthly <usd> or --per-video <usd>',
      { exitCode: 2 },
    );
  }
  const current = loadBudget().budget;
  const nextMonthly = monthlyLimitUsd !== undefined
    ? roundUsd(parseNonNegativeNumber(monthlyLimitUsd, '--monthly'))
    : current.monthly_limit_usd;
  const nextPerVideo = perVideoLimitUsd !== undefined
    ? roundUsd(parseNonNegativeNumber(perVideoLimitUsd, '--per-video'))
    : current.per_video_limit_usd;

  const updated = {
    monthly_limit_usd: nextMonthly,
    per_video_limit_usd: nextPerVideo,
    currency: 'USD',
    updated_at: new Date().toISOString(),
  };

  const home = ensureHomeDir();
  const budgetPath = ensureContainedNonSymlink(BUDGET_FILE, home);
  safeWriteText(budgetPath, `${JSON.stringify(updated, null, 2)}\n`, {
    rootDir: home,
    mode: 0o600,
    rejectHardlink: true,
  });

  return {
    action: 'set',
    path: budgetPath,
    mode: readModeOctal(budgetPath),
    ...updated,
  };
}

export function checkBudget(estimatedUsd, { month = null } = {}) {
  const estimated = roundUsd(parseNonNegativeNumber(estimatedUsd, '--estimated'));
  const targetMonth = month ? String(month).trim() : currentMonthUtc();
  if (!MONTH_RE.test(targetMonth)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --month "${targetMonth}": expected YYYY-MM`,
      { exitCode: 2 },
    );
  }

  const { budget } = loadBudget();
  const costReport = getCostReport({ month: targetMonth });
  const monthlySpent = costReport.month_usd;
  const remainingMonthly = roundUsd(Math.max(0, budget.monthly_limit_usd - monthlySpent));
  const projectedMonthly = roundUsd(monthlySpent + estimated);

  const exceedsPerVideo = estimated > budget.per_video_limit_usd;
  const exceedsMonthly = projectedMonthly > budget.monthly_limit_usd;
  const allowed = !exceedsPerVideo && !exceedsMonthly;

  let reason = 'Within per-video and monthly budget limits';
  if (exceedsPerVideo && exceedsMonthly) {
    reason = `Estimated cost ($${estimated}) exceeds both per-video limit ($${budget.per_video_limit_usd}) and remaining monthly budget ($${remainingMonthly})`;
  } else if (exceedsPerVideo) {
    reason = `Estimated cost ($${estimated}) exceeds per-video limit ($${budget.per_video_limit_usd})`;
  } else if (exceedsMonthly) {
    reason = `Estimated cost ($${estimated}) exceeds remaining monthly budget ($${remainingMonthly} of $${budget.monthly_limit_usd})`;
  }

  return {
    action: 'check',
    allowed,
    currency: budget.currency,
    month: targetMonth,
    estimated_usd: estimated,
    monthly_spent_usd: monthlySpent,
    monthly_limit_usd: budget.monthly_limit_usd,
    per_video_limit_usd: budget.per_video_limit_usd,
    remaining_monthly_usd: remainingMonthly,
    projected_monthly_usd: projectedMonthly,
    reason,
  };
}

// ─── Secret-Guard Scanner ──────────────────────────────────────────────────────

function scanTextContent(relFile, text, hits) {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    for (const rule of SECRET_RULES) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(line)) !== null) {
        hits.push({
          file: relFile,
          line: i + 1,
          rule: rule.id,
          masked: maskSecret(m[0]),
        });
        if (m.index === rule.re.lastIndex) {
          rule.re.lastIndex++;
        }
      }
    }
  }
}

export function scanSecrets(targetDir = process.cwd(), { failOnHit = false } = {}) {
  const absTarget = path.resolve(targetDir || process.cwd());
  let rootSt;
  try {
    rootSt = fs.lstatSync(absTarget);
  } catch (err) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Scan target not found: ${targetDir}`, { exitCode: 2 });
  }
  if (rootSt.isSymbolicLink()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing to scan symlink target: ${targetDir}`, { exitCode: 2 });
  }

  const hits = [];
  let scannedFiles = 0;
  let skippedFiles = 0;

  function inspectFile(filePath, relLabel) {
    const ext = path.extname(filePath).toLowerCase();
    if (SKIP_SCAN_EXTS.has(ext)) {
      skippedFiles++;
      return;
    }
    let st;
    try {
      st = fs.lstatSync(filePath);
    } catch {
      skippedFiles++;
      return;
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      skippedFiles++;
      return;
    }
    if (st.size > MAX_SCAN_FILE_BYTES) {
      skippedFiles++;
      return;
    }

    let buf;
    try {
      buf = fs.readFileSync(filePath);
    } catch {
      skippedFiles++;
      return;
    }

    // Skip binary files containing NUL bytes in the leading sample window
    const probeLen = Math.min(buf.length, 4096);
    if (buf.subarray(0, probeLen).includes(0)) {
      skippedFiles++;
      return;
    }

    scannedFiles++;
    scanTextContent(relLabel, buf.toString('utf8'), hits);
  }

  function walkDir(dirPath) {
    let entries;
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ent.isSymbolicLink()) {
        skippedFiles++;
        continue;
      }
      const fullPath = path.join(dirPath, ent.name);
      if (ent.isDirectory()) {
        if (SKIP_SCAN_DIRS.has(ent.name)) continue;
        walkDir(fullPath);
      } else if (ent.isFile()) {
        const rel = path.relative(absTarget, fullPath).split(path.sep).join('/');
        inspectFile(fullPath, rel);
      }
    }
  }

  if (rootSt.isFile()) {
    inspectFile(absTarget, path.basename(absTarget));
  } else if (rootSt.isDirectory()) {
    walkDir(absTarget);
  } else {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Unsupported scan target type: ${targetDir}`, { exitCode: 2 });
  }

  const report = {
    action: 'scan',
    target: absTarget,
    clean: hits.length === 0,
    scanned_files: scannedFiles,
    skipped_files: skippedFiles,
    hits_count: hits.length,
    hits,
  };

  if (failOnHit && hits.length > 0) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Secret-Guard detected ${hits.length} potential secret(s) across ${scannedFiles} file(s)`,
      {
        exitCode: 2,
        hint: 'Move credentials into the encrypted vault ("reels-studio vault set <NAME>") and scrub plaintext files.',
        detail: report,
      },
    );
  }

  return report;
}

// ─── Plugin Registration ───────────────────────────────────────────────────────

export default {
  name: 'vault',
  version: '3.0.0',
  provides: ['vault'],
  needs: ['env'],

  register(api) {
    api.registerService('vault', {
      DEFAULT_BUDGET,
      SECRET_RULES,
      maskSecret,
      getVaultPath,
      getVaultKeyPath,
      getBudgetPath,
      getCostLedgerPath,
      encryptVaultPayload,
      decryptVaultPayload,
      loadVault,
      saveVault,
      setVaultSecret,
      addVaultSlot,
      rotateVaultSlot,
      removeVaultSecret,
      listVaultEntries,
      getVaultStatus,
      getActiveVaultSecret,
      rotateVaultSecret,
      loadBudget,
      saveBudget,
      checkBudget,
      loadCostLedger,
      recordCost,
      getCostReport,
      scanSecrets,
    });

    api.registerCommand({
      name: 'vault',
      summary: 'Manage AES-256-GCM + scrypt encrypted secret vault with multi-slot 429 rotation',
      usage: 'reels-studio vault [status | ls | set <NAME> | add-slot <NAME> | rotate <NAME> [--slot <n>] | rm <NAME>]',
      async run({ args, flags }) {
        const action = args[0] || 'status';

        if (action === 'status') {
          return getVaultStatus();
        }
        if (action === 'ls') {
          return listVaultEntries();
        }
        if (action === 'set') {
          const rawName = args[1];
          assertNoArgvSecret(args, flags, rawName);
          const name = assertValidKeyName(rawName);
          const secretVal = await readSecretInput(name);
          return setVaultSecret(name, secretVal);
        }
        if (action === 'add-slot') {
          const rawName = args[1];
          assertNoArgvSecret(args, flags, rawName);
          const name = assertValidKeyName(rawName);
          const secretVal = await readSecretInput(name);
          return addVaultSlot(name, secretVal);
        }
        if (action === 'rotate') {
          const rawName = args[1];
          return rotateVaultSlot(rawName, flags.slot);
        }
        if (action === 'rm') {
          const rawName = args[1];
          return removeVaultSecret(rawName);
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown vault subcommand: "${action}"`,
          { exitCode: 2, hint: 'Use one of: status, ls, set <NAME>, add-slot <NAME>, rotate <NAME>, rm <NAME>.' },
        );
      },
    });

    api.registerCommand({
      name: 'budget',
      summary: 'BudgetGuard: view/configure monthly & per-video USD caps and preflight-check estimated costs',
      usage: 'reels-studio budget [show | set --monthly <usd> --per-video <usd> | check --estimated <usd>]',
      async run({ args, flags }) {
        const action = args[0] || 'show';
        if (action === 'show') {
          const { path: budgetPath, exists, budget } = loadBudget();
          const month = flags.month ? String(flags.month) : currentMonthUtc();
          const report = getCostReport({ month });
          return {
            action: 'show',
            path: budgetPath,
            exists,
            mode: readModeOctal(budgetPath),
            ...budget,
            month: report.month,
            monthly_spent_usd: report.month_usd,
            remaining_monthly_usd: roundUsd(Math.max(0, budget.monthly_limit_usd - report.month_usd)),
          };
        }
        if (action === 'set') {
          return saveBudget({
            monthlyLimitUsd: flags.monthly,
            perVideoLimitUsd: flags['per-video'],
          });
        }
        if (action === 'check') {
          return checkBudget(flags.estimated, { month: flags.month || null });
        }
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown budget subcommand: "${action}"`,
          { exitCode: 2, hint: 'Use one of: show, set, check.' },
        );
      },
    });

    api.registerCommand({
      name: 'cost',
      summary: 'Cost Ledger: record per-operation USD spend and aggregate monthly/provider reports',
      usage: 'reels-studio cost [show [--month YYYY-MM] [--limit 20] | record --provider <p> --op <o> --usd <n> [--video-id <id>] [--tokens <n>]]',
      async run({ args, flags }) {
        const action = args[0] || 'show';
        if (action === 'show') {
          return getCostReport({
            month: flags.month ? String(flags.month) : null,
            limit: flags.limit ?? 20,
          });
        }
        if (action === 'record') {
          return recordCost({
            provider: flags.provider,
            op: flags.op,
            usd: flags.usd,
            videoId: flags['video-id'] ?? null,
            tokens: flags.tokens ?? 0,
          });
        }
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown cost subcommand: "${action}"`,
          { exitCode: 2, hint: 'Use one of: show, record.' },
        );
      },
    });

    api.registerCommand({
      name: 'secret-scan',
      summary: 'Secret-Guard scanner: recursively detect leaked API keys, tokens, private keys, cookies & JWTs',
      usage: 'reels-studio secret-scan [dir] [--fail-on-hit]',
      async run({ args, flags }) {
        const failFlag = parseBoolFlagWithCarry(flags, 'fail-on-hit');
        const target = args[0] || (typeof flags.dir === 'string' ? flags.dir : null) || failFlag.carried || process.cwd();
        return scanSecrets(target, { failOnHit: failFlag.enabled });
      },
    });

    // ─── MCP Tools (4) ─────────────────────────────────────────────────────────

    api.registerMcpTool({
      name: 'reels_vault_status',
      description: 'Inspect encrypted vault status, list stored key metadata, rotate multi-slot keys, or remove an entry (never exposes plaintext secrets)',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'status | ls | rotate | rm (default: status)' },
          name: { type: 'string', description: 'Key name for rotate or rm' },
          slot: { type: 'number', description: 'Optional target slot index for rotate' },
        },
      },
      handler: (args = {}) => {
        const action = args.action ? String(args.action) : 'status';
        if (action === 'set' || action === 'add-slot') {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            'Storing plaintext secrets through MCP tool arguments is forbidden. Use CLI with stdin or REELS_STUDIO_KEY_VALUE.',
            { exitCode: 2 },
          );
        }
        const pos = [action];
        if (args.name) pos.push(String(args.name));
        const flags = {};
        if (args.slot !== undefined) flags.slot = String(args.slot);
        return api.kernel.runCommand('vault', pos, flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_budget_check',
      description: 'BudgetGuard: check estimated USD cost against monthly and per-video caps, or view/update budget limits',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'check | show | set (defaults to check when estimated is provided, else show)' },
          estimated: { type: 'number', description: 'Estimated cost in USD to validate' },
          monthly: { type: 'number', description: 'Monthly USD cap (for set)' },
          per_video: { type: 'number', description: 'Per-video USD cap (for set)' },
          month: { type: 'string', description: 'Optional YYYY-MM month' },
        },
      },
      handler: (args = {}) => {
        const action = args.action
          ? String(args.action)
          : (args.estimated !== undefined ? 'check' : 'show');
        const flags = {};
        if (args.estimated !== undefined) flags.estimated = String(args.estimated);
        if (args.monthly !== undefined) flags.monthly = String(args.monthly);
        if (args.per_video !== undefined) flags['per-video'] = String(args.per_video);
        if (args.month) flags.month = String(args.month);
        return api.kernel.runCommand('budget', [action], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_cost_report',
      description: 'Cost Ledger: aggregate total/monthly/per-provider USD spend or record a new cost entry',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'show | record (default: show)' },
          month: { type: 'string', description: 'Optional YYYY-MM month filter' },
          limit: { type: 'number', description: 'Maximum recent entries to return' },
          provider: { type: 'string', description: 'Provider identifier (for record)' },
          op: { type: 'string', description: 'Operation name (for record)' },
          usd: { type: 'number', description: 'Cost in USD (for record)' },
          video_id: { type: 'string', description: 'Optional video identifier (for record)' },
          tokens: { type: 'number', description: 'Optional token count (for record)' },
        },
      },
      handler: (args = {}) => {
        const action = args.action ? String(args.action) : 'show';
        const flags = {};
        if (args.month) flags.month = String(args.month);
        if (args.limit !== undefined) flags.limit = String(args.limit);
        if (args.provider) flags.provider = String(args.provider);
        if (args.op) flags.op = String(args.op);
        if (args.usd !== undefined) flags.usd = String(args.usd);
        if (args.video_id) flags['video-id'] = String(args.video_id);
        if (args.tokens !== undefined) flags.tokens = String(args.tokens);
        return api.kernel.runCommand('cost', [action], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_secret_scan',
      description: 'Secret-Guard: scan a directory or file recursively for leaked keys, tokens, private keys, cookies & JWTs with >=60% masking',
      inputSchema: {
        type: 'object',
        properties: {
          dir: { type: 'string', description: 'Directory or file path to scan (defaults to cwd)' },
          fail_on_hit: { type: 'boolean', description: 'Fail with E-reels-studio-003 when secrets are detected' },
        },
      },
      handler: (args = {}) => {
        const pos = args.dir ? [String(args.dir)] : [];
        const flags = {};
        if (args.fail_on_hit) flags['fail-on-hit'] = true;
        return api.kernel.runCommand('secret-scan', pos, flags);
      },
    });
  },
};
