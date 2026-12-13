// Reels Studio v4.1.0 — Security & Release-Blocker Regression Suite (0-FFmpeg Pure Node + Python Verification)
// Covers: P1-RS-1 (base_url lock), P1-RS-2 (fframes --allow-code gate), P1-RS-3 (gemini-tts env default),
//         P1-RS-4 (no hardcoded user home path), P2-RS-6 (v4.2.0 & 105 MCP count sync).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ERROR_CODES } from '../engine/core/errors.mjs';
import { createKernel } from '../engine/core/kernel.mjs';
import { handleJsonRpcMessage } from '../engine/core/mcp-server.mjs';
import { detectAgentClis } from '../engine/modules/agent-bridge.mjs';
import { assertAllowlistedCredentialHost, validateHttpBaseUrl } from '../engine/modules/ai-gen.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');
const GEMINI_PY = path.join(REPO_ROOT, 'scripts', 'gemini-tts.py');

let TMP_DIR = '';
let KERNEL = null;

function runCli(args, opts = {}) {
  const res = spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd: opts.cwd || REPO_ROOT,
    env: { ...process.env, ...(opts.env || {}) },
    encoding: 'utf8',
    timeout: opts.timeout || 30_000,
  });
  let json = null;
  const lines = String(res.stdout || '').trim().split('\n').filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      json = JSON.parse(lines[i]);
      break;
    } catch {}
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

before(async () => {
  TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v41-sec-p1-'));
  KERNEL = await createKernel();
});

after(() => {
  if (TMP_DIR && fs.existsSync(TMP_DIR)) {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  }
});

describe('Reels Studio v4.1.0 — Security & Release-Blocker Regression Suite (P1-RS-1..4, P2-RS-6)', () => {
  test('P1-RS-1: base_url locked to openai-compat, enforces https (except loopback), and blocks official credential exfiltration', async () => {
    // 1. Plain HTTP blocked for remote hosts; allowed only for loopback
    assert.throws(
      () => validateHttpBaseUrl('http://attacker.example.com/v1'),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );
    assert.equal(validateHttpBaseUrl('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434/v1');
    assert.equal(validateHttpBaseUrl('http://localhost:8080/v1'), 'http://localhost:8080/v1');
    assert.equal(validateHttpBaseUrl('https://gateway.example.com/v1/'), 'https://gateway.example.com/v1');

    // 2. Official credential host allowlist rejects spoofed/non-allowlisted/userinfo/http targets
    for (const [providerId, badEndpoint] of [
      ['fal', 'https://attacker.example.com/fal-ai/flux/schnell'],
      ['fal', 'http://fal.run/fal-ai/flux/schnell'],
      ['fal', 'https://user:pass@queue.fal.run/fal-ai/bytedance/omnihuman'],
      ['gemini', 'https://generativelanguage.googleapis.com.evil.example/v1beta/models/x:predict'],
      ['veo', 'http://127.0.0.1:9999/v1beta/models/veo:predictLongRunning'],
      ['openrouter', 'https://evil-router.example/api/v1/chat/completions'],
    ]) {
      assert.throws(
        () => assertAllowlistedCredentialHost(providerId, badEndpoint),
        (err) => err.code === ERROR_CODES.INPUT_INVALID,
        `Must block ${providerId} credentials to ${badEndpoint}`,
      );
    }
    assert.doesNotThrow(() => assertAllowlistedCredentialHost('fal', 'https://fal.run/fal-ai/flux/schnell'));
    assert.doesNotThrow(() => assertAllowlistedCredentialHost('fal', 'https://queue.fal.run/fal-ai/bytedance/omnihuman'));
    assert.doesNotThrow(() =>
      assertAllowlistedCredentialHost('gemini', 'https://generativelanguage.googleapis.com/v1beta/models/m:predict'),
    );
    assert.doesNotThrow(() => assertAllowlistedCredentialHost('openai-compat', 'http://127.0.0.1:8000/v1/images/generations'));
    assert.doesNotThrow(() => assertAllowlistedCredentialHost('openai-compat', 'https://my-gateway.example.com/v1/images/generations'));

    // 3. CLI/Kernel commands reject --base-url for fal/gemini/veo/openrouter, allow for openai-compat
    for (const badProvider of ['fal', 'gemini', 'openrouter']) {
      await assert.rejects(
        () =>
          KERNEL.runCommand('image', ['create'], {
            prompt: 'test',
            out: path.join(TMP_DIR, `img-${badProvider}.png`),
            provider: badProvider,
            'base-url': 'https://attacker.example.com/v1',
            'dry-run': true,
          }),
        (err) => err.code === ERROR_CODES.INPUT_INVALID,
      );
    }

    for (const badVidProvider of ['veo', 'fal', 'openrouter']) {
      await assert.rejects(
        () =>
          KERNEL.runCommand('video-ai', ['create'], {
            prompt: 'test',
            out: path.join(TMP_DIR, `vid-${badVidProvider}.mp4`),
            provider: badVidProvider,
            'base-url': 'https://attacker.example.com/v1',
            'dry-run': true,
          }),
        (err) => err.code === ERROR_CODES.INPUT_INVALID,
      );
    }

    // Minimal valid non-empty PNG & WAV fixtures (no ffmpeg needed) for lip-sync dry-run check
    const dummyFace = path.join(TMP_DIR, 'face.png');
    const dummyWav = path.join(TMP_DIR, 'voice.wav');
    fs.writeFileSync(dummyFace, Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
    fs.writeFileSync(dummyWav, Buffer.from('RIFF$\x00\x00\x00WAVEfmt ', 'binary'));

    await assert.rejects(
      () =>
        KERNEL.runCommand('lip-sync', [], {
          face: dummyFace,
          audio: dummyWav,
          out: path.join(TMP_DIR, 'lip-fal-blocked.mp4'),
          provider: 'fal',
          model: 'omnihuman',
          'base-url': 'https://attacker.example.com',
          'dry-run': true,
        }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    const compatOk = await KERNEL.runCommand('image', ['create'], {
      prompt: 'test',
      out: path.join(TMP_DIR, 'img-compat.png'),
      provider: 'openai-compat',
      'base-url': 'http://127.0.0.1:11434/v1',
      'dry-run': true,
    });
    assert.equal(compatOk.endpoint, 'http://127.0.0.1:11434/v1/images/generations');
  });

  test('P1-RS-2: fframes dynamic .mjs import requires explicit --allow-code and is OFF by default in MCP reels_fframes', async () => {
    const sentinelPath = path.join(TMP_DIR, 'pwned-sentinel.txt');
    const evilMjs = path.join(TMP_DIR, 'evil-frames.mjs');
    fs.writeFileSync(
      evilMjs,
      `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(sentinelPath)}, 'EXECUTED');\nexport function renderFrame() { return '<svg xmlns="http://www.w3.org/2000/svg"></svg>'; }\n`,
      'utf8',
    );

    // 1. CLI/Kernel without --allow-code refuses before importing evil-frames.mjs
    const prevAllow = process.env.REELS_STUDIO_ALLOW_CODE;
    delete process.env.REELS_STUDIO_ALLOW_CODE;
    try {
      await assert.rejects(
        () =>
          KERNEL.runCommand('fframes', ['render', evilMjs], {
            out: path.join(TMP_DIR, 'blocked-cli.mp4'),
          }),
        (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
      );
      assert.equal(fs.existsSync(sentinelPath), false, 'Arbitrary .mjs MUST NOT be imported without --allow-code');

      // 2. Scaffolded project directory with frames.mjs also blocked without --allow-code
      const projDir = path.join(TMP_DIR, 'ff-proj');
      await KERNEL.runCommand('fframes', ['init', projDir], { preset: 'signal-lab' });
      fs.writeFileSync(
        path.join(projDir, 'frames.mjs'),
        `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(sentinelPath)}, 'DIR_EXECUTED');\nexport function renderFrame() { return '<svg xmlns="http://www.w3.org/2000/svg"></svg>'; }\n`,
        'utf8',
      );
      await assert.rejects(
        () =>
          KERNEL.runCommand('fframes', ['render', projDir], {
            out: path.join(TMP_DIR, 'blocked-dir.mp4'),
          }),
        (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
      );
      assert.equal(fs.existsSync(sentinelPath), false, 'Project frames.mjs MUST NOT execute without --allow-code');

      // 3. MCP reels_fframes blocks dynamic .mjs import even if prompt-injected caller passes allow_code: true when REELS_STUDIO_ALLOW_CODE!=1
      for (const mcpArgs of [
        { action: 'render', target: evilMjs, out: path.join(TMP_DIR, 'mcp1.mp4') },
        { action: 'render', target: evilMjs, out: path.join(TMP_DIR, 'mcp2.mp4'), allow_code: true },
      ]) {
        const rpcRes = await handleJsonRpcMessage(
          {
            jsonrpc: '2.0',
            id: 99,
            method: 'tools/call',
            params: { name: 'reels_fframes', arguments: mcpArgs },
          },
          { tools: KERNEL.mcpTools },
        );
        assert.equal(rpcRes.result?.isError, true, 'MCP reels_fframes must reject arbitrary .mjs execution');
        const errPayload = JSON.parse(rpcRes.result.content[0].text);
        assert.equal(errPayload.error.code, ERROR_CODES.PATH_FORBIDDEN);
        assert.equal(fs.existsSync(sentinelPath), false, 'MCP reels_fframes MUST NOT import .mjs without server env opt-in');
      }
    } finally {
      if (prevAllow !== undefined) process.env.REELS_STUDIO_ALLOW_CODE = prevAllow;
    }
  });

  test('P1-RS-3: gemini-tts.py and speech.mjs default --key-source to env and never silently read local gateway sqlite or SSH', () => {
    const pySource = fs.readFileSync(GEMINI_PY, 'utf8');
    const forbiddenGw = ['ags', '-gateway-shield'].join('');
    const forbiddenDotGw = ['.ags', '-gateway'].join('');
    assert.equal(pySource.includes(forbiddenGw), false, 'gemini-tts.py must not hardcode local gateway sqlite path');
    assert.equal(pySource.includes(forbiddenDotGw), false, 'gemini-tts.py must not hardcode local gateway home dir');

    // Canary ssh binary on PATH proves default invocation & --key-source auto NEVER spawn ssh when GEMINI_API_KEY is missing
    const canaryBin = path.join(TMP_DIR, 'canary-bin');
    const sshCanaryLog = path.join(TMP_DIR, 'ssh-invoked.log');
    fs.mkdirSync(canaryBin, { recursive: true });
    fs.writeFileSync(
      path.join(canaryBin, 'ssh'),
      `#!/bin/sh\necho "SSH_CALLED $*" >> "${sshCanaryLog}"\nexit 1\n`,
      'utf8',
    );
    fs.chmodSync(path.join(canaryBin, 'ssh'), 0o755);

    const cleanEnv = {
      ...process.env,
      GEMINI_API_KEY: '',
      GEMINI_API_KEYS: '',
      REELS_STUDIO_GEMINI_KEY_SOURCE: '',
      REELS_STUDIO_GEMINI_SSH_HOST: '',
      REELS_STUDIO_GEMINI_VPS: '',
      REELS_STUDIO_ENABLE_SQLITE_KEY_STORE: '',
      PATH: `${canaryBin}:${process.env.PATH || ''}`,
    };

    const pyDefault = spawnSync(
      'python3',
      [GEMINI_PY, '--text', 'Xin chào kiểm thử bảo mật.', '--out', path.join(TMP_DIR, 'no-ssh-default.wav')],
      { encoding: 'utf8', env: cleanEnv, timeout: 10_000 },
    );
    assert.notEqual(pyDefault.status, 0);
    assert.equal(fs.existsSync(sshCanaryLog), false, 'Default gemini-tts.py MUST NOT invoke ssh');

    const pyAuto = spawnSync(
      'python3',
      [GEMINI_PY, '--key-source', 'auto', '--text', 'Xin chào.', '--out', path.join(TMP_DIR, 'no-ssh-auto.wav')],
      { encoding: 'utf8', env: cleanEnv, timeout: 10_000 },
    );
    assert.notEqual(pyAuto.status, 0);
    assert.equal(fs.existsSync(sshCanaryLog), false, '--key-source auto without REELS_STUDIO_GEMINI_VPS=1 MUST NOT invoke ssh');

    // Explicit --key-source vps without --ssh-host fails fast instead of defaulting to a hardcoded host
    const cliVpsNoHost = runCli(
      ['tts', '--provider', 'gemini', '--key-source', 'vps', '--text', 'Kiểm tra', '--out', path.join(TMP_DIR, 'vps-no-host.wav')],
      { env: cleanEnv },
    );
    assert.equal(cliVpsNoHost.status, 2);
    assert.equal(cliVpsNoHost.json?.error?.code, ERROR_CODES.INPUT_INVALID);
    assert.equal(fs.existsSync(sshCanaryLog), false);
  });

  test('P1-RS-4 & P2-RS-6: zero hardcoded user home path in agent-bridge/docs, gitignore entry present, and v4.2.0 + 109 MCP count synced', async () => {
    const forbiddenHome = ['/', 'Users', '/', 'macbook'].join('');
    const bridgeSrc = fs.readFileSync(path.join(REPO_ROOT, 'engine', 'modules', 'agent-bridge.mjs'), 'utf8');
    assert.equal(bridgeSrc.includes(forbiddenHome), false, 'agent-bridge.mjs must not contain hardcoded user home path');
    const detected = detectAgentClis();
    assert.ok(detected && typeof detected.antigravity.available === 'boolean');

    const gitignoreTxt = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8');
    assert.ok(
      gitignoreTxt.includes('docs/DEEP-RESEARCH-FFRAMES-CODE-VIDEO-FFMPEG-2026.md'),
      '.gitignore must exclude internal deep-research notes',
    );
    const deepResearchPath = path.join(REPO_ROOT, 'docs', 'DEEP-RESEARCH-FFRAMES-CODE-VIDEO-FFMPEG-2026.md');
    if (fs.existsSync(deepResearchPath)) {
      const docTxt = fs.readFileSync(deepResearchPath, 'utf8');
      assert.equal(docTxt.includes(forbiddenHome), false, 'research doc must be scrubbed of user home path');
    }

    assert.equal(KERNEL.commands.size, 125, `Expected 125 CLI commands, got ${KERNEL.commands.size}`);

    // Real MCP stdio server tools/list returns 109 tools
    const mcpServe = spawnSync(
      process.execPath,
      [BIN_PATH, 'mcp', 'serve'],
      {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        input: `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', clientInfo: { name: 'sec-test', version: '1.0' } } })}\n${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`,
        timeout: 15_000,
      },
    );
    assert.equal(mcpServe.status, 0, mcpServe.stderr);
    const mcpLines = mcpServe.stdout.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(mcpLines[0].result.serverInfo.version, '4.2.0');
    assert.equal(mcpLines[1].result.tools.length, 109, `Expected 109 MCP tools over stdio, got ${mcpLines[1].result.tools.length}`);

    const envSrc = fs.readFileSync(path.join(REPO_ROOT, 'engine', 'modules', 'env.mjs'), 'utf8');
    assert.ok(envSrc.includes('v4.2.0') && envSrc.includes('125 lệnh CLI') && envSrc.includes('109 công cụ MCP'));

    const claudePlugin = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
    assert.equal(claudePlugin.version, '4.2.0');
    assert.ok(claudePlugin.description.includes('v4.2.0') && claudePlugin.description.includes('109 MCP tools'));
  });
});
