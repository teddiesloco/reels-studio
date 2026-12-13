// Reels Studio v3.1.0 — Pro Features & Arena Upgrade Test Suite
// Verifies vocal-split (DSP 48kHz), podcast-viz 4 modes (waves/bars/radial/particles),
// director & voice-direct, delogo between(t), caption-guard, cutout/text-behind/popout-split CLI & MCP registration.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createKernel } from '../engine/core/kernel.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');

let TMP_ROOT = '';
let HOME_DIR = '';
let WORK_DIR = '';
let SAMPLE_VID = '';
let SAMPLE_AUDIO = '';

function runCli(args, opts = {}) {
  const res = spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd: opts.cwd || WORK_DIR,
    env: {
      ...process.env,
      REELS_STUDIO_HOME: opts.home || HOME_DIR,
      ...(opts.env || {}),
    },
    encoding: 'utf8',
    timeout: opts.timeout || 90_000,
  });
  let json = null;
  const trimmed = String(res.stdout || '').trim();
  if (trimmed) {
    try {
      json = JSON.parse(trimmed);
    } catch {
      // non-JSON output
    }
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

function runFfmpeg(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe', timeout: 45_000 });
}

before(() => {
  TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v31-test-'));
  HOME_DIR = path.join(TMP_ROOT, 'home');
  WORK_DIR = path.join(TMP_ROOT, 'work');
  fs.mkdirSync(HOME_DIR, { recursive: true });
  fs.mkdirSync(WORK_DIR, { recursive: true });

  SAMPLE_VID = path.join(WORK_DIR, 'sample.mp4');
  runFfmpeg([
    '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:duration=2.0:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2.0',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2',
    SAMPLE_VID,
  ]);

  SAMPLE_AUDIO = path.join(WORK_DIR, 'sample_stereo.wav');
  runFfmpeg([
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.6',
    '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=1.6',
    '-filter_complex', '[0:a][1:a]amerge=inputs=2[aout]',
    '-map', '[aout]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
    SAMPLE_AUDIO,
  ]);
});

after(() => {
  if (TMP_ROOT && fs.existsSync(TMP_ROOT)) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
});

describe('Reels Studio v3.1 Pro Features', () => {
  test('Kernel registers 27 plugins, >= 82 CLI commands, and >= 42 module MCP tools (61 total via MCP stdio)', async () => {
    const kernel = await createKernel();
    const plugins = [...kernel.plugins.values()];
    const cmds = [...kernel.commands.values()];
    const tools = [...kernel.mcpTools.values()];

    assert.ok(plugins.length >= 27, `Expected >= 27 plugins, got ${plugins.length}`);
    assert.ok(cmds.length >= 82, `Expected >= 82 CLI commands, got ${cmds.length}`);
    assert.ok(tools.length >= 42, `Expected >= 42 module MCP tools, got ${tools.length}`);

    const cmdNames = new Set(cmds.map((c) => c.name));
    for (const req of ['vocal-split', 'cutout', 'text-behind', 'popout-split', 'delogo', 'face-track', 'depth-25d', 'director', 'voice-direct']) {
      assert.ok(cmdNames.has(req), `Missing CLI command: ${req}`);
    }
    const toolNames = new Set(tools.map((t) => t.name));
    for (const req of ['reels_vocal_split', 'reels_cutout', 'reels_text_behind', 'reels_popout_split', 'reels_director_brief', 'reels_voice_direct']) {
      assert.ok(toolNames.has(req), `Missing MCP tool: ${req}`);
    }
  });

  test('vocal-split produces valid 48kHz vocals.wav and instrumental.wav stems offline', () => {
    const outDir = path.join(WORK_DIR, 'stems');
    const res = runCli(['vocal-split', SAMPLE_AUDIO, '--out-dir', outDir, '--mode', 'dsp']);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.equal(res.json?.engine, 'ffmpeg-dsp-midside');
    assert.equal(res.json?.sample_rate, 48000);
    assert.ok(fs.existsSync(path.join(outDir, 'vocals.wav')));
    assert.ok(fs.existsSync(path.join(outDir, 'instrumental.wav')));
    assert.ok(fs.statSync(path.join(outDir, 'vocals.wav')).size > 10_000);
    assert.ok(fs.statSync(path.join(outDir, 'instrumental.wav')).size > 10_000);
  });

  test('podcast-viz supports all 4 visual modes: waves, bars, radial, particles', () => {
    for (const style of ['waves', 'bars', 'radial', 'particles']) {
      const outPath = path.join(WORK_DIR, `viz-${style}.mp4`);
      const res = runCli(['podcast-viz', SAMPLE_AUDIO, '--style', style, '--color', '#38BDF8', '--bg', '#070B14', '--out', outPath, '--dry-run']);
      assert.equal(res.status, 0, `Style ${style} failed: ${res.stderr || res.stdout}`);
      assert.equal(res.json?.style, style);
      assert.ok(typeof res.json?.filter_complex === 'string' && res.json.filter_complex.length > 20);
    }
    // Render a real MP4 for radial mode to confirm FFmpeg filtergraph executes cleanly
    const radialMp4 = path.join(WORK_DIR, 'viz-radial-real.mp4');
    const realRes = runCli(['podcast-viz', SAMPLE_AUDIO, '--style', 'radial', '--color', '#38BDF8', '--bg', '#070B14', '--out', radialMp4]);
    assert.equal(realRes.status, 0, realRes.stderr || realRes.stdout);
    assert.ok(fs.existsSync(radialMp4) && fs.statSync(radialMp4).size > 10_000);
  });

  test('delogo with between(t) time window and caption-guard execute cleanly on real MP4', () => {
    const delogoOut = path.join(WORK_DIR, 'delogo.mp4');
    const dl = runCli(['delogo', SAMPLE_VID, '--box', '20,20,120,60@0.2-1.5', '--mode', 'blur', '--out', delogoOut]);
    assert.equal(dl.status, 0, dl.stderr || dl.stdout);
    assert.ok(fs.existsSync(delogoOut));
    assert.ok(fs.existsSync(`${delogoOut}.provenance.json`));

    const guardSheet = path.join(WORK_DIR, 'guard.jpg');
    const cg = runCli(['caption-guard', delogoOut, '--out-sheet', guardSheet]);
    assert.equal(cg.status, 0, cg.stderr || cg.stdout);
    assert.ok(typeof cg.json?.score === 'number');
    assert.ok(fs.existsSync(guardSheet));
  });

  test('director and voice-direct return structured cinema briefs and emotion presets', () => {
    const briefDir = path.join(WORK_DIR, 'brief-out');
    const dirRes = runCli(['director', 'brief', '--topic', 'Nhà máy video AI 3D', '--style', 'apple-keynote', '--duration', '16', '--out', briefDir]);
    assert.equal(dirRes.status, 0, dirRes.stderr || dirRes.stdout);
    assert.ok(fs.existsSync(path.join(briefDir, 'director-brief.json')));

    const vdRes = runCli(['voice-direct', '--emotion', 'energetic', '--text', 'Xin chào mọi người, đây là giọng bốn mươi tám kilohertz.']);
    assert.equal(vdRes.status, 0, vdRes.stderr || vdRes.stdout);
    assert.equal(vdRes.json?.emotion?.id, 'energetic');
  });

  test('popout-split and text-behind validate required flags cleanly', () => {
    const poMissing = runCli(['popout-split']);
    assert.notEqual(poMissing.status, 0);
    const tbMissing = runCli(['text-behind', SAMPLE_VID]);
    assert.notEqual(tbMissing.status, 0);
  });
});
