// AgentCut v2.0 — Home Config & 0600 Secret Key Store

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AgentCutError, ERROR_CODES } from './errors.mjs';
import { ensureContainedNonSymlink, safeWriteText } from './paths.mjs';

export function getAgentCutHome() {
  const custom = process.env.AGENTCUT_HOME;
  if (custom && custom.trim()) {
    return path.resolve(custom.trim());
  }
  return path.join(os.homedir(), '.agentcut');
}

export function ensureHomeDir() {
  const home = getAgentCutHome();
  try {
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  } catch (err) {
    throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Cannot create AgentCut home dir "${home}": ${err.message}`);
  }
  return home;
}

export function getConfigPath() {
  return path.join(getAgentCutHome(), 'config.json');
}

export function getKeysPath() {
  return path.join(getAgentCutHome(), 'keys.env');
}

export function loadConfig() {
  const cfgPath = getConfigPath();
  try {
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      disabledPlugins: Array.isArray(parsed.disabledPlugins) ? parsed.disabledPlugins : [],
    };
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { disabledPlugins: [] };
    }
    return { disabledPlugins: [] };
  }
}

export function saveConfig(cfg) {
  const home = ensureHomeDir();
  const cfgPath = ensureContainedNonSymlink('config.json', home);
  const normalized = {
    disabledPlugins: Array.isArray(cfg?.disabledPlugins)
      ? [...new Set(cfg.disabledPlugins.map(String))]
      : [],
  };
  safeWriteText(cfgPath, `${JSON.stringify(normalized, null, 2)}\n`, { rootDir: home, mode: 0o600 });
  return normalized;
}

export function loadKeys() {
  const keysPath = getKeysPath();
  const keys = {};
  let raw = '';
  try {
    raw = fs.readFileSync(keysPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return keys;
    throw new AgentCutError(ERROR_CODES.PATH_FORBIDDEN, `Cannot read keys file: ${err.message}`);
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1);
    if (k) keys[k] = v;
  }
  return keys;
}

export function saveKeys(map) {
  const home = ensureHomeDir();
  const keysPath = ensureContainedNonSymlink('keys.env', home);
  const lines = Object.keys(map)
    .sort()
    .map((k) => `${k}=${String(map[k]).replace(/[\r\n]/g, '')}`);
  const content = lines.length ? `${lines.join('\n')}\n` : '';
  safeWriteText(keysPath, content, { rootDir: home, mode: 0o600 });
  return keysPath;
}

export function getKey(name) {
  if (process.env[name] && process.env[name].trim()) {
    return process.env[name].trim();
  }
  const stored = loadKeys();
  return stored[name] || null;
}
