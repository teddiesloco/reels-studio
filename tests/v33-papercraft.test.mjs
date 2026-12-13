// Reels Studio v3.3.0 — Pop-Up Papercraft MIT Integration, Offline Three.js r187 & 9:16 Reels Smoke Tests

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createKernel } from '../engine/core/kernel.mjs';
import { PAPERCRAFT_GUIDES } from '../engine/modules/papercraft.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');

let TMP_ROOT;

function runCli(args, opts = {}) {
  const res = spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd: opts.cwd || REPO_ROOT,
    env: { ...process.env, ...(opts.env || {}) },
    input: opts.input,
    encoding: 'utf8',
    timeout: opts.timeout || (process.env.CI ? 330_000 : 180_000),
    maxBuffer: 20 * 1024 * 1024,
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

before(() => {
  TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v33-papercraft-'));
});

after(() => {
  if (TMP_ROOT && fs.existsSync(TMP_ROOT)) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
});

describe('Reels Studio v3.3.0 — Pop-Up Papercraft (MIT, Offline Three.js r187 & 9:16 Reels)', () => {
  test('1. Kernel registers papercraft plugin (35 active), 92 CLI commands, 4 MCP tools (82 total) & SKILL.md <= 4096 bytes', async () => {
    const kernel = await createKernel();
    assert.equal(kernel.version, '4.2.0');
    assert.equal(kernel.plugins.length, 42);
    assert.ok(kernel.plugins.every((p) => p.status === 'active'));
    assert.ok(kernel.commands.has('papercraft'));
    assert.ok(kernel.commands.size >= 92);

    const mcpNames = new Set(kernel.mcpTools.map((t) => t.name));
    for (const tool of [
      'reels_papercraft_init',
      'reels_papercraft_render',
      'reels_papercraft_measure',
      'reels_papercraft_guides',
    ]) {
      assert.ok(mcpNames.has(tool), `Missing MCP tool: ${tool}`);
    }

    const mcpReqs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', clientInfo: { name: 'pc-test', version: '1.0' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'reels_papercraft_guides', arguments: {} } },
    ];
    const mcp = runCli(['mcp', 'serve'], { input: `${mcpReqs.map((r) => JSON.stringify(r)).join('\n')}\n` });
    assert.equal(mcp.status, 0, mcp.stderr);
    const msgs = mcp.stdout.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(msgs[1].result.tools.length, 109);
    const guidesPayload = JSON.parse(msgs[2].result.content[0].text);
    assert.equal(guidesPayload.count, 16);

    const mainSkillBytes = fs.statSync(path.join(REPO_ROOT, 'skills', 'reels-studio', 'SKILL.md')).size;
    assert.ok(mainSkillBytes > 0 && mainSkillBytes <= 4096, `SKILL.md exceeded 4096 bytes: ${mainSkillBytes}`);
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'skills', 'papercraft', 'SKILL.md')));
  });

  test('2. MIT License and attribution NOTICE files preserve Papercraft & Three.js copyright', () => {
    const reqFiles = [
      path.join(REPO_ROOT, 'scripts', 'papercraft', 'LICENSE'),
      path.join(REPO_ROOT, 'scripts', 'papercraft', 'NOTICE'),
      path.join(REPO_ROOT, 'skills', 'papercraft', 'NOTICE'),
      path.join(REPO_ROOT, 'NOTICE'),
    ];
    for (const f of reqFiles) {
      assert.ok(fs.existsSync(f), `Missing MIT attribution file: ${f}`);
      const txt = fs.readFileSync(f, 'utf8');
      assert.ok(/MIT/i.test(txt), `Expected MIT in ${f}`);
      assert.ok(/Shikhar/i.test(txt), `Expected Shikhar copyright in ${f}`);
    }
    const rootNotice = fs.readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    assert.ok(rootNotice.includes('Papercraft'));
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'scripts', 'papercraft', 'assets', 'vendor', 'three.module.min.js')));
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'scripts', 'papercraft', 'assets', 'vendor', 'LICENSE')));
  });

  test('3. guides ls/show, lights presets & path-traversal rejection', () => {
    const ls = runCli(['papercraft', 'guides', 'ls']);
    assert.equal(ls.status, 0, ls.stderr);
    assert.equal(ls.json.count, PAPERCRAFT_GUIDES.length);
    assert.equal(ls.json.count, 16);
    assert.ok(ls.json.guides.every((g) => g.exists && g.bytes > 500));

    const show = runCli(['papercraft', 'guides', 'show', 'look']);
    assert.equal(show.status, 0, show.stderr);
    assert.ok(show.json.content.length > 500);

    const trav = runCli(['papercraft', 'guides', 'show', '../../package.json']);
    assert.notEqual(trav.status, 0);
    assert.equal(trav.json?.error?.code, 'E-reels-studio-003');

    const lights = runCli(['papercraft', 'lights']);
    assert.equal(lights.status, 0, lights.stderr);
    const names = new Set(lights.json.presets.map((p) => p.name));
    for (const req of ['day', 'golden-hour', 'dusk', 'night']) {
      assert.ok(names.has(req), `Missing light preset: ${req}`);
    }
  });

  test('4. init scaffolds offline 3D/2D projects without CDN links and enforces watermark/symlink/overwrite guards', () => {
    const proj3d = path.join(TMP_ROOT, 'proj-reel-9x16');
    const init3d = runCli([
      'papercraft', 'init', proj3d,
      '--preset', 'reel-9x16',
      '--brand', 'Reels Studio',
      '--title', 'Hải Đăng Pop-Up',
      '--mood', 'golden',
      '--duration', '4',
      '--fps', '30',
    ]);
    assert.equal(init3d.status, 0, init3d.stderr);
    assert.equal(init3d.json.ok, true);
    assert.equal(init3d.json.zero_watermark, true);
    assert.equal(init3d.json.offline_threejs, true);
    assert.equal(init3d.json.brand, 'Reels Studio');

    for (const rel of [
      'index.html',
      'scene.js',
      'harness.js',
      'papercraft.json',
      'NOTICE',
      'LICENSE',
      path.join('vendor', 'three.module.min.js'),
      path.join('lib', 'paperkit-3d.js'),
      path.join('lib', 'paperkit-2d.js'),
      path.join('lib', 'paper-music.js'),
    ]) {
      assert.ok(fs.existsSync(path.join(proj3d, rel)), `Missing scaffolded file: ${rel}`);
    }
    const html3d = fs.readFileSync(path.join(proj3d, 'index.html'), 'utf8');
    assert.ok(!html3d.includes('cdn.jsdelivr.net'), 'Scaffolded HTML must be 100% offline (no CDN URL)');
    assert.ok(html3d.includes('./vendor/three.module.min.js'));

    // 2D popup template scaffold
    const proj2d = path.join(TMP_ROOT, 'proj-popup-2d');
    const init2d = runCli(['papercraft', 'init', proj2d, '--mode', '2d', '--preset', 'popup-2d']);
    assert.equal(init2d.status, 0, init2d.stderr);
    assert.ok(fs.existsSync(path.join(proj2d, 'harness-2d.js')));
    assert.ok(fs.existsSync(path.join(proj2d, 'scene.js')));

    // Watermark rejection
    const wmFail = runCli(['papercraft', 'init', path.join(TMP_ROOT, 'wm-bad'), '--watermark', 'true']);
    assert.notEqual(wmFail.status, 0);
    assert.equal(wmFail.json?.error?.code, 'E-reels-studio-003');

    // Symlink target dir rejection
    const symDir = path.join(TMP_ROOT, 'sym-proj');
    fs.symlinkSync(proj3d, symDir);
    const symFail = runCli(['papercraft', 'init', symDir, '--force']);
    assert.notEqual(symFail.status, 0);
    assert.equal(symFail.json?.error?.code, 'E-reels-studio-005');

    // Source overwrite protection on render --out
    const owFail = runCli(['papercraft', 'render', proj3d, '--out', path.join(proj3d, 'index.html')]);
    assert.notEqual(owFail.status, 0);
    assert.equal(owFail.json?.error?.code, 'E-reels-studio-005');
  });

  test('5. Engine-free papercraft core modules (2D shapes, FlapSpring, PaperSound, felt-piano) run cleanly in Node', async () => {
    const libDir = path.join(REPO_ROOT, 'scripts', 'papercraft', 'assets', 'lib');
    const P2 = await import(pathToFileURL(path.join(libDir, 'paperkit-2d.js')).href);
    const PM = await import(pathToFileURL(path.join(libDir, 'paper-motion.js')).href);
    const PS = await import(pathToFileURL(path.join(libDir, 'paper-sound.js')).href);
    const PMU = await import(pathToFileURL(path.join(libDir, 'paper-music.js')).href);

    const hex = P2.shape.ngon(6, 2.2);
    const val = P2.validateOutline(hex);
    assert.equal(val.ok, true);

    const sp = new PM.FlapSpring({ p: 0, size: 0.4 });
    sp.set(1);
    for (let i = 0; i < 180; i++) sp.step(1 / 60);
    assert.ok(Math.abs(sp.p - 1) < 0.05, `FlapSpring did not settle near 1, got ${sp.p}`);

    const flap = PS.synthFlap({ size: 0.45, up: true, seed: 7, sr: 48000 });
    assert.ok(flap instanceof Float32Array && flap.length > 1000);
    assert.ok(flap.every((v) => Number.isFinite(v)));

    const note = PMU.synthFeltPiano(60, 17, 48000);
    assert.ok(note instanceof Float32Array && note.length > 10000);
    assert.ok(note.every((v) => Number.isFinite(v)));
  });

  test('6. End-to-end 9:16 Reels smoke render (1080x1920, 30fps, audio, brand badge, 0 black frames) & measure.py', { timeout: process.env.CI ? 360_000 : 180_000 }, () => {
    const projDir = path.join(TMP_ROOT, 'proj-reel-9x16');
    const outMp4 = path.join(TMP_ROOT, 'smoke-papercraft-9x16.mp4');
    const outSheet = path.join(TMP_ROOT, 'smoke-papercraft-9x16-sheet.png');

    const ren = runCli([
      'papercraft', 'render', projDir,
      '--size', 'reel',
      '--duration', '2',
      '--fps', '30',
      '--audio',
      '--lufs', '-14',
      '--brand', 'Reels Studio',
      '--out', outMp4,
      '--contact-sheet', outSheet,
    ]);
    assert.equal(ren.status, 0, ren.stderr || ren.stdout);
    assert.equal(ren.json.ok, true);
    assert.equal(ren.json.zero_watermark, true);
    assert.equal(ren.json.width, 1080);
    assert.equal(ren.json.height, 1920);
    assert.equal(ren.json.has_audio, true);
    assert.equal(ren.json.black_segments_count, 0);
    assert.ok(fs.existsSync(outMp4) && fs.statSync(outMp4).size > 30_000);
    assert.ok(fs.existsSync(outSheet) && fs.statSync(outSheet).size > 10_000);

    const probe = JSON.parse(
      execFileSync('ffprobe', [
        '-v', 'error',
        '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels',
        '-of', 'json',
        outMp4,
      ], { encoding: 'utf8' }),
    );
    const v = probe.streams.find((s) => s.codec_type === 'video');
    const a = probe.streams.find((s) => s.codec_type === 'audio');
    assert.equal(v.codec_name, 'h264');
    assert.equal(Number(v.width), 1080);
    assert.equal(Number(v.height), 1920);
    assert.equal(v.r_frame_rate, '30/1');
    assert.equal(a.codec_name, 'aac');
    assert.equal(Number(a.sample_rate), 48000);
    assert.equal(Number(a.channels), 2);

    // Measure look metrics on contact sheet
    const meas = runCli(['papercraft', 'measure', outSheet, '--profile', 'storybook']);
    assert.equal(meas.status, 0, meas.stderr || meas.stdout);
    assert.equal(meas.json.ok, true);
    assert.ok(meas.json.metrics && typeof meas.json.metrics === 'object');
  });
});
