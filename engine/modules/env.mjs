// Reels Studio v2.0 — Environment Module: doctor, setup, keys, plugins

import fs from 'node:fs';
import { getKeysPath, loadConfig, loadKeys, saveConfig, saveKeys } from '../core/config.mjs';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { ZERO_PAYWALL } from '../core/kernel.mjs';
import { validateSshHost } from '../core/paths.mjs';

const KEY_NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/;

const CHROME_MAC_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
];

export function detectTools() {
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
  const tools = {
    node: { available: nodeMajor >= 20, version: process.versions.node, path: process.execPath },
    ffmpeg: probeBin(['ffmpeg']),
    ffprobe: probeBin(['ffprobe']),
    'yt-dlp': probeBin(['yt-dlp']),
    'whisper-cli': probeBin(['whisper-cli', 'whisper']),
    'edge-tts': probeBin(['edge-tts']),
    say: probeBin(['say']),
    'espeak-ng': probeBin(['espeak-ng', 'espeak']),
    chrome: probeBin(
      [process.env.REELS_STUDIO_CHROME_BIN, 'google-chrome', 'chromium', 'chromium-browser', 'chrome'].filter(Boolean),
      CHROME_MAC_PATHS,
    ),
    ssh: probeBin(['ssh']),
  };
  return tools;
}

function probeBin(names, extraPaths = []) {
  const found = whichBin(names, extraPaths);
  return { available: Boolean(found), path: found };
}

async function readStdinText() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function runDoctor({ flags }) {
  const tools = detectTools();
  const missingCore = [];
  if (!tools.ffmpeg.available) missingCore.push('ffmpeg');
  if (!tools.ffprobe.available) missingCore.push('ffprobe');

  if (missingCore.length > 0) {
    throw new ReelsStudioError(
      ERROR_CODES.TOOL_MISSING,
      `Required media tools missing: ${missingCore.join(', ')}`,
      {
        exitCode: 2,
        hint: 'Install FFmpeg (macOS: brew install ffmpeg; Ubuntu/Debian: sudo apt-get install -y ffmpeg)',
        detail: { missing: missingCore, tools },
      },
    );
  }

  let remote = null;
  if (flags.remote) {
    const host = validateSshHost(String(flags.remote));
    if (!tools.ssh.available) {
      throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'ssh client not found on PATH', {
        exitCode: 2,
        hint: 'Install OpenSSH client to check remote hosts.',
      });
    }
    const res = await runCmd('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '--', host, 'true'], {
      timeoutMs: 10_000,
      timeoutCode: ERROR_CODES.NETWORK_OR_REMOTE,
      errorCode: ERROR_CODES.NETWORK_OR_REMOTE,
      allowFail: true,
    });
    if (!res.ok) {
      throw new ReelsStudioError(
        ERROR_CODES.NETWORK_OR_REMOTE,
        `Remote SSH host "${host}" is unreachable`,
        { exitCode: 1, hint: 'Verify SSH config, keys, and network connectivity.', detail: { host, code: res.code } },
      );
    }
    remote = { host, reachable: true };
  }

  return {
    zero_paywall: ZERO_PAYWALL,
    node: tools.node,
    tools,
    remote,
    ready: true,
  };
}

export default {
  name: 'env',
  version: '2.0.0',
  provides: ['env'],
  needs: [],

  register(api) {
    api.registerService('env', { detectTools, runDoctor });

    api.registerCommand({
      name: 'doctor',
      summary: 'Check local media/agent toolchain and optional remote SSH host',
      usage: 'reels-studio doctor [--remote <host>] [--json]',
      run: runDoctor,
    });

    api.registerCommand({
      name: 'setup',
      summary: 'One-step check and multi-agent skill installation',
      usage: 'reels-studio setup [--target all|claude|codex|antigravity|dsh] [--base-home <dir>] [--dry-run]',
      async run({ kernel, flags }) {
        const doctor = flags['skip-doctor'] ? { skipped: true } : await runDoctor({ flags: {} });
        const hostsSvc = kernel.getService('hosts');
        if (!hostsSvc) {
          throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'Hosts plugin is not active');
        }
        const skills = hostsSvc.installSkills({
          target: String(flags.target || 'all'),
          baseHome: flags['base-home'] ? String(flags['base-home']) : undefined,
          dryRun: Boolean(flags['dry-run']),
        });
        return { zero_paywall: ZERO_PAYWALL, doctor, skills };
      },
    });

    api.registerCommand({
      name: 'keys',
      summary: 'Manage local 0600 API keys (ls | set <name> | rm <name>; forbids argv secrets)',
      usage: 'reels-studio keys [ls | set <NAME> | rm <NAME>]',
      async run({ args, flags }) {
        const action = args[0] || 'ls';
        if (action === 'ls') {
          const keys = loadKeys();
          const keysPath = getKeysPath();
          let mode = null;
          try {
            mode = `0${(fs.statSync(keysPath).mode & 0o777).toString(8)}`;
          } catch {}
          return {
            action: 'ls',
            path: keysPath,
            mode,
            keys: Object.keys(keys).sort(),
          };
        }

        if (action === 'set') {
          const rawName = args[1];
          // Strictly reject secret values passed via argv or flags
          if (
            args.length > 2 ||
            flags.value !== undefined ||
            flags.secret !== undefined ||
            flags.key !== undefined ||
            (typeof rawName === 'string' && rawName.includes('='))
          ) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              'Passing secret values on command-line argv is forbidden.',
              {
                exitCode: 2,
                hint: 'Pass the key via REELS_STUDIO_KEY_VALUE env var or pipe it on stdin: printf "%s" "$VAL" | reels-studio keys set NAME',
              },
            );
          }
          if (!rawName || !KEY_NAME_RE.test(rawName)) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Invalid key name: "${rawName || ''}"`,
              { exitCode: 2, hint: 'Key name must match ^[A-Z][A-Z0-9_]{1,63}$ (e.g. PEXELS_API_KEY).' },
            );
          }

          let secretVal = process.env.REELS_STUDIO_KEY_VALUE;
          if (secretVal === undefined) {
            secretVal = await readStdinText();
          }
          secretVal = String(secretVal || '').replace(/[\r\n]+$/, '');
          if (!secretVal) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `No secret value received for "${rawName}".`,
              { exitCode: 2, hint: 'Provide the value via REELS_STUDIO_KEY_VALUE env var or stdin.' },
            );
          }

          const keys = loadKeys();
          keys[rawName] = secretVal;
          const savedPath = saveKeys(keys);
          const mode = `0${(fs.statSync(savedPath).mode & 0o777).toString(8)}`;
          return { action: 'set', name: rawName, path: savedPath, mode, stored: true };
        }

        if (action === 'rm') {
          const name = args[1];
          if (!name || !KEY_NAME_RE.test(name)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid key name: "${name || ''}"`);
          }
          const keys = loadKeys();
          const existed = Object.prototype.hasOwnProperty.call(keys, name);
          delete keys[name];
          const savedPath = saveKeys(keys);
          return { action: 'rm', name, removed: existed, path: savedPath };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown keys subcommand: "${action}"`,
          { hint: 'Use one of: ls, set <NAME>, rm <NAME>.' },
        );
      },
    });

    api.registerCommand({
      name: 'plugins',
      summary: 'List, enable, or disable Reels Studio kernel plugins',
      usage: 'reels-studio plugins [ls | enable <name> | disable <name>]',
      async run({ kernel, args }) {
        const action = args[0] || 'ls';
        if (action === 'ls') {
          return {
            action: 'ls',
            zero_paywall: ZERO_PAYWALL,
            plugins: kernel.plugins,
          };
        }

        const targetName = args[1];
        if (!targetName) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Plugin name is required');
        }
        const known = kernel.plugins.some((p) => p.name === targetName);
        if (!known) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown plugin: "${targetName}"`);
        }

        const cfg = loadConfig();
        const set = new Set(cfg.disabledPlugins);
        if (action === 'disable') {
          if (targetName === 'env') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Core "env" plugin cannot be disabled');
          }
          set.add(targetName);
        } else if (action === 'enable') {
          set.delete(targetName);
        } else {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown plugins subcommand: "${action}"`);
        }
        const saved = saveConfig({ disabledPlugins: [...set] });
        return { action, plugin: targetName, disabled_plugins: saved.disabledPlugins };
      },
    });
  },
};
