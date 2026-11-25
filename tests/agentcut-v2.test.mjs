// AgentCut v2.0 — Comprehensive End-to-End Test Suite (AC-01..AC-05 + Security & Clean-Room Guards)

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createKernel } from '../engine/core/kernel.mjs';
import {
  guardNotOverwriteSource,
  redactText,
  redactUrl,
  sha256File,
  withSafeTempDir,
} from '../engine/core/paths.mjs';
import { downloadToFile } from '../engine/modules/media.mjs';
import { measureLoudness } from '../engine/modules/video.mjs';
import { createStudioServer } from '../engine/modules/workbench.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN = path.join(REPO_ROOT, 'bin', 'agentcut.mjs');

let WORK_DIR;
let AGENTCUT_HOME;

function runCli(args, opts = {}) {
  const env = {
    ...process.env,
    AGENTCUT_HOME,
    ...(opts.env || {}),
  };
  const res = spawnSync(process.execPath, [BIN, ...args], {
    cwd: opts.cwd || WORK_DIR,
    env,
    input: opts.input,
    encoding: 'utf8',
    timeout: opts.timeout || 120_000,
  });
  let json = null;
  const trimmed = (res.stdout || '').trim();
  if (trimmed) {
    try {
      json = JSON.parse(trimmed);
    } catch {
      // non-json output (e.g. --help)
    }
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

function runFfmpeg(args) {
  const res = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  assert.equal(res.status, 0, `ffmpeg failed: ${res.stderr}`);
}

function ffprobeJson(filePath) {
  const res = spawnSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath], {
    encoding: 'utf8',
    timeout: 20_000,
  });
  assert.equal(res.status, 0, `ffprobe failed: ${res.stderr}`);
  return JSON.parse(res.stdout);
}

function rawHttpRequest({ port, method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

before(() => {
  WORK_DIR = fs.mkdtempSync(path.join('/tmp', 'agentcut-v2-test-'));
  AGENTCUT_HOME = path.join(WORK_DIR, 'agentcut-home');
  fs.mkdirSync(AGENTCUT_HOME, { recursive: true });
});

after(() => {
  if (WORK_DIR && fs.existsSync(WORK_DIR)) {
    fs.rmSync(WORK_DIR, { recursive: true, force: true });
  }
});

describe('AC-01: Plugin Kernel, Doctor, Fault Isolation & MCP Stdio', () => {
  test('doctor --json reports healthy toolchain with zero_paywall=true', () => {
    const r = runCli(['doctor', '--json']);
    assert.equal(r.status, 0);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.zero_paywall, true);
    assert.equal(r.json.tools.ffmpeg.available, true);
    assert.equal(r.json.tools.ffprobe.available, true);
    assert.equal(r.json.ready, true);
  });

  test('doctor returns E-agentcut-v2-001 (exit 2) when ffmpeg is missing from PATH', () => {
    const emptyPath = path.dirname(process.execPath);
    // Only run missing-ffmpeg check if ffmpeg is not inside node's exact bin dir
    if (!fs.existsSync(path.join(emptyPath, 'ffmpeg'))) {
      const r = runCli(['doctor', '--json'], { env: { PATH: emptyPath } });
      assert.equal(r.status, 2);
      assert.equal(r.json.ok, false);
      assert.equal(r.json.error.code, 'E-agentcut-v2-001');
    }
  });

  test('plugins ls lists all 9 modules and supports disable/enable; kernel isolates broken plugin', async () => {
    const ls = runCli(['plugins', 'ls', '--json']);
    assert.equal(ls.status, 0);
    assert.equal(ls.json.ok, true);
    assert.equal(ls.json.zero_paywall, true);
    assert.equal(ls.json.plugins.length, 9);
    assert.ok(ls.json.plugins.every((p) => p.status === 'active'));

    const dis = runCli(['plugins', 'disable', 'scenes', '--json']);
    assert.equal(dis.status, 0);
    assert.ok(dis.json.disabled_plugins.includes('scenes'));

    const ls2 = runCli(['plugins', 'ls', '--json']);
    const scenesRec = ls2.json.plugins.find((p) => p.name === 'scenes');
    assert.equal(scenesRec.status, 'disabled');

    const en = runCli(['plugins', 'enable', 'scenes', '--json']);
    assert.equal(en.status, 0);
    assert.ok(!en.json.disabled_plugins.includes('scenes'));

    // Fault isolation unit check
    const k = await createKernel({
      config: { disabledPlugins: [] },
      moduleEntries: [
        {
          name: 'healthy',
          provides: ['healthy'],
          needs: [],
          register(api) {
            api.registerCommand({ name: 'ping-ok', run: async () => ({ pong: true }) });
          },
        },
        {
          name: 'broken',
          provides: ['broken'],
          needs: [],
          register() {
            throw new Error('simulated module crash');
          },
        },
      ],
    });
    assert.equal(k.plugins.find((p) => p.name === 'healthy').status, 'active');
    assert.equal(k.plugins.find((p) => p.name === 'broken').status, 'error');
    const res = await k.runCommand('ping-ok', [], {});
    assert.equal(res.pong, true);
  });

  test('mcp serve handles JSON-RPC 2.0 initialize, ping, tools/list, tools/call, resources/read & errors', async () => {
    const child = spawn(process.execPath, [BIN, 'mcp', 'serve'], {
      env: { ...process.env, AGENTCUT_HOME },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const lines = [];
    let buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line) lines.push(JSON.parse(line));
      }
    });

    const messages = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', clientInfo: { name: 'test', version: '1.0' } } }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }),
      JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }),
      JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'agentcut_doctor', arguments: {} } }),
      JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'resources/list' }),
      JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'resources/read', params: { uri: 'agentcut://skill/SKILL.md' } }),
      '{bad json',
      JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'nonexistent/method' }),
    ];

    for (const m of messages) {
      child.stdin.write(`${m}\n`);
    }
    child.stdin.end();

    await new Promise((resolve) => child.on('close', resolve));

    const byId = new Map(lines.filter((m) => m.id !== null && m.id !== undefined).map((m) => [m.id, m]));
    assert.equal(byId.get(1).result.protocolVersion, '2025-03-26');
    assert.equal(byId.get(1).result.serverInfo.name, 'agentcut');
    assert.deepEqual(byId.get(2).result, {});

    const toolNames = byId.get(3).result.tools.map((t) => t.name);
    for (const expected of [
      'agentcut_doctor',
      'agentcut_inspect',
      'agentcut_viral_score',
      'agentcut_split_podcast',
      'agentcut_synth_bed',
      'agentcut_check',
      'agentcut_review_status',
      'agentcut_studio_comments',
    ]) {
      assert.ok(toolNames.includes(expected), `Missing MCP tool ${expected}`);
    }

    const docCall = JSON.parse(byId.get(4).result.content[0].text);
    assert.equal(docCall.ready, true);
    assert.equal(byId.get(4).result.isError, false);

    assert.ok(byId.get(5).result.resources.some((r) => r.uri === 'agentcut://skill/SKILL.md'));
    const skillText = byId.get(6).result.contents[0].text;
    assert.ok(skillText.includes('AgentCut v2.0'));

    const parseErr = lines.find((m) => m.error?.code === -32700);
    assert.ok(parseErr, 'Expected JSON-RPC -32700 parse error');
    assert.equal(byId.get(7).error.code, -32601);
  });

  test('mcp register writes Claude/Codex/Antigravity/DSH configs atomically', () => {
    const fakeHome = path.join(WORK_DIR, 'mcp-reg-home');
    fs.mkdirSync(fakeHome, { recursive: true });
    const r = runCli(['mcp', 'register', '--host', 'all', '--base-home', fakeHome, '--json']);
    assert.equal(r.status, 0);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.registered.length, 4);

    const claudeCfg = JSON.parse(fs.readFileSync(path.join(fakeHome, '.claude.json'), 'utf8'));
    assert.equal(claudeCfg.mcpServers.agentcut.command, 'node');
    const codexToml = fs.readFileSync(path.join(fakeHome, '.codex', 'config.toml'), 'utf8');
    assert.ok(codexToml.includes('[mcp_servers.agentcut]'));
  });
});

describe('AC-02: Offline DSP Synth (bed + 7 sfx) & FFmpeg Sidechain Mix', () => {
  test('synth bed is deterministic by seed and produces valid 48kHz stereo WAV + beat grid', () => {
    const bed1 = path.join(WORK_DIR, 'bed1.wav');
    const bed2 = path.join(WORK_DIR, 'bed2.wav');

    const r1 = runCli(['synth', 'bed', '--out', bed1, '--duration', '4', '--bpm', '112', '--seed', 'alpha-42', '--key', 'Am']);
    const r2 = runCli(['synth', 'bed', '--out', bed2, '--duration', '4', '--bpm', '112', '--seed', 'alpha-42', '--key', 'Am']);
    assert.equal(r1.status, 0);
    assert.equal(r2.status, 0);
    assert.equal(sha256File(bed1), sha256File(bed2), 'Same seed must yield byte-identical WAV');

    const probe = ffprobeJson(bed1);
    const a = probe.streams.find((s) => s.codec_type === 'audio');
    assert.equal(Number(a.sample_rate), 48000);
    assert.equal(Number(a.channels), 2);

    const grid = JSON.parse(fs.readFileSync(r1.json.grid, 'utf8'));
    assert.equal(grid.bpm, 112);
    assert.equal(grid.sections.length, 5);
    assert.ok(grid.beats.length >= 7);
  });

  test('synth sfx generates all 7 one-shot SFX WAVs and rejects invalid SFX name', () => {
    for (const name of ['whoosh', 'pop', 'riser', 'boom', 'chime', 'click', 'tick']) {
      const out = path.join(WORK_DIR, `sfx-${name}.wav`);
      const r = runCli(['synth', 'sfx', '--name', name, '--out', out, '--duration', '0.4']);
      assert.equal(r.status, 0, `SFX ${name} failed: ${r.stdout}`);
      assert.ok(fs.statSync(out).size > 1000);
    }
    const bad = runCli(['synth', 'sfx', '--name', 'laserbeam', '--out', path.join(WORK_DIR, 'bad.wav')]);
    assert.equal(bad.status, 2);
    assert.equal(bad.json.error.code, 'E-agentcut-v2-003');
  });

  test('mix combines voice + sidechain-ducked bed + SFX cue, and rejects invalid mix schema', () => {
    const voiceWav = path.join(WORK_DIR, 'voice.wav');
    runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=260:sample_rate=48000:duration=3', '-ac', '2', '-af', 'volume=-12dB', voiceWav]);

    const mixPlanPath = path.join(WORK_DIR, 'mix.json');
    fs.writeFileSync(
      mixPlanPath,
      JSON.stringify({
        voice: { path: voiceWav, gain_db: 0 },
        music: { path: path.join(WORK_DIR, 'bed1.wav'), gain_db: -10 },
        cues: [{ path: path.join(WORK_DIR, 'sfx-whoosh.wav'), at: 1.0, gain_db: -3 }],
        duration: 3,
        fade_out: 0.3,
      }),
    );

    const masterWav = path.join(WORK_DIR, 'master.wav');
    const r = runCli(['mix', '--plan', mixPlanPath, '--out', masterWav]);
    assert.equal(r.status, 0, r.stdout);
    assert.equal(r.json.ducking, true);
    assert.equal(r.json.cues_count, 1);
    const probe = ffprobeJson(masterWav);
    assert.ok(Math.abs(Number(probe.format.duration) - 3.0) < 0.15);

    // Invalid mix schema -> E-agentcut-v2-003
    const badPlan = path.join(WORK_DIR, 'bad-mix.json');
    fs.writeFileSync(badPlan, JSON.stringify({ cues: 'not-an-array' }));
    const badRes = runCli(['mix', '--plan', badPlan, '--out', path.join(WORK_DIR, 'bad-master.wav')]);
    assert.equal(badRes.status, 2);
    assert.equal(badRes.json.error.code, 'E-agentcut-v2-003');
  });
});

describe('AC-03: Podcast 2-Face Split (Pixel Proof), Compose Timeline, 2-Pass Loudnorm & Source Protection', () => {
  test('split-podcast produces 1080x1920 top=LEFT/bottom=RIGHT (verified by RGB pixels), face_tracking="fallback", -14 LUFS & provenance', async () => {
    const podcastIn = path.join(WORK_DIR, 'podcast-16x9.mp4');
    // Left half = vivid RED (#E02020), Right half = vivid BLUE (#2040E0), audio = -22dB tone
    runFfmpeg([
      '-f', 'lavfi', '-i', 'color=c=0xE02020:s=960x1080:d=3:r=30',
      '-f', 'lavfi', '-i', 'color=c=0x2040E0:s=960x1080:d=3:r=30',
      '-f', 'lavfi', '-i', 'sine=frequency=320:sample_rate=48000:duration=3',
      '-filter_complex', '[0:v][1:v]hstack=inputs=2[v];[2:a]aformat=channel_layouts=stereo,volume=-22dB[a]',
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      podcastIn,
    ]);

    const srtFile = path.join(WORK_DIR, 'podcast.srt');
    fs.writeFileSync(srtFile, '1\n00:00:00,200 --> 00:00:02,600\nThis secret workflow saves hours!\n');

    const shortOut = path.join(WORK_DIR, 'podcast-short.mp4');
    const r = runCli([
      'split-podcast', podcastIn,
      '--out', shortOut,
      '--layout', 'split-2face',
      '--subs', srtFile,
      '--style', 'hormozi',
      '--highlight', 'secret',
      '--title', 'STOP EDITING MANUALLY',
    ]);
    assert.equal(r.status, 0, r.stdout);
    assert.equal(r.json.width, 1080);
    assert.equal(r.json.height, 1920);
    assert.equal(r.json.watermark, false);
    assert.equal(r.json.face_tracking, 'fallback');
    assert.equal(typeof r.json.face_tracking_detail, 'object');
    assert.equal(r.json.loudnorm.applied, true);
    assert.ok(fs.existsSync(r.json.provenance));

    const probe = ffprobeJson(shortOut);
    const vs = probe.streams.find((s) => s.codec_type === 'video');
    assert.equal(vs.width, 1080);
    assert.equal(vs.height, 1920);

    // Pixel proof: extract 1 raw RGB24 frame at t=1.0s and sample top (540,300) and bottom (540,1500)
    const rawRgb = path.join(WORK_DIR, 'frame.rgb');
    runFfmpeg(['-ss', '1.0', '-i', shortOut, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', rawRgb]);
    const pixels = fs.readFileSync(rawRgb);
    const sample = (x, y) => {
      const off = (y * 1080 + x) * 3;
      return { r: pixels[off], g: pixels[off + 1], b: pixels[off + 2] };
    };
    const topPx = sample(540, 300);
    const botPx = sample(540, 1500);
    assert.ok(topPx.r > 170 && topPx.b < 90, `Top panel should be RED from left half, got ${JSON.stringify(topPx)}`);
    assert.ok(botPx.b > 170 && botPx.r < 90, `Bottom panel should be BLUE from right half, got ${JSON.stringify(botPx)}`);

    // Loudness verification around -14 LUFS
    const measured = await measureLoudness(shortOut);
    assert.equal(measured.silent, false);
    assert.ok(measured.input_i > -17.0 && measured.input_i < -11.0, `Expected ~ -14 LUFS, got ${measured.input_i}`);
  });

  test('compose compiles video + image Ken Burns + overlay + voiceover + music + subs with schema & source guards', async () => {
    const clipIn = path.join(WORK_DIR, 'clip1.mp4');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=2:rate=30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      clipIn,
    ]);
    const stillImg = path.join(WORK_DIR, 'still.png');
    runFfmpeg(['-f', 'lavfi', '-i', 'color=c=0x1e293b:s=640x640:d=1', '-frames:v', '1', stillImg]);
    const overlayPng = path.join(WORK_DIR, 'overlay.png');
    runFfmpeg(['-f', 'lavfi', '-i', 'color=c=0x38bdf8@0.5:s=200x80:d=1,format=rgba', '-frames:v', '1', overlayPng]);

    const planPath = path.join(WORK_DIR, 'timeline.json');
    fs.writeFileSync(
      planPath,
      JSON.stringify({
        aspect: '9:16',
        fps: 30,
        watermark: false,
        clips: [
          { src: clipIn, start: 0, duration: 1.5 },
          { src: stillImg, duration: 1.5, ken_burns: true },
        ],
        voiceover: path.join(WORK_DIR, 'voice.wav'),
        music: { src: path.join(WORK_DIR, 'bed1.wav'), gain_db: -12 },
        subtitles: { src: path.join(WORK_DIR, 'podcast.srt'), style: 'karaoke', highlight_words: ['secret'] },
        overlay: overlayPng,
        title: 'AGENTCUT DEMO',
      }),
    );

    const outMp4 = path.join(WORK_DIR, 'composed.mp4');
    const r = runCli(['compose', '--plan', planPath, '--out', outMp4]);
    assert.equal(r.status, 0, r.stdout);
    assert.equal(r.json.watermark, false);
    assert.equal(r.json.width, 1080);
    assert.equal(r.json.height, 1920);
    assert.ok(fs.existsSync(r.json.provenance));

    const prov = JSON.parse(fs.readFileSync(r.json.provenance, 'utf8'));
    assert.equal(prov.zero_watermark, true);
    assert.ok(prov.sources.length >= 6);

    // Reject watermark: true -> E-agentcut-v2-003
    const wmPlan = path.join(WORK_DIR, 'wm-plan.json');
    fs.writeFileSync(wmPlan, JSON.stringify({ watermark: true, clips: [{ src: clipIn }] }));
    const wmRes = runCli(['compose', '--plan', wmPlan, '--out', path.join(WORK_DIR, 'wm-out.mp4')]);
    assert.equal(wmRes.status, 2);
    assert.equal(wmRes.json.error.code, 'E-agentcut-v2-003');

    // Reject falsy non-list highlight_words ("", false, 0) -> E-agentcut-v2-003
    for (const badHw of ['', false, 0, null]) {
      const hwPlan = path.join(WORK_DIR, 'hw-plan.json');
      fs.writeFileSync(hwPlan, JSON.stringify({ clips: [{ src: clipIn }], highlight_words: badHw }));
      const hwRes = runCli(['compose', '--plan', hwPlan, '--out', path.join(WORK_DIR, 'hw-out.mp4')]);
      assert.equal(hwRes.status, 2);
      assert.equal(hwRes.json.error.code, 'E-agentcut-v2-003');
    }

    // Reject non-string clip src -> E-agentcut-v2-003
    const nsPlan = path.join(WORK_DIR, 'ns-plan.json');
    fs.writeFileSync(nsPlan, JSON.stringify({ clips: [{ src: 12345 }] }));
    const nsRes = runCli(['compose', '--plan', nsPlan, '--out', path.join(WORK_DIR, 'ns-out.mp4')]);
    assert.equal(nsRes.status, 2);
    assert.equal(nsRes.json.error.code, 'E-agentcut-v2-003');

    // Source overwrite protection: direct path, symlink, and HARDLINK -> E-agentcut-v2-005
    const directRes = runCli(['compose', '--plan', planPath, '--out', clipIn]);
    assert.equal(directRes.status, 2);
    assert.equal(directRes.json.error.code, 'E-agentcut-v2-005');

    const symTarget = path.join(WORK_DIR, 'clip-symlink.mp4');
    fs.symlinkSync(clipIn, symTarget);
    const symRes = runCli(['compose', '--plan', planPath, '--out', symTarget]);
    assert.equal(symRes.status, 2);
    assert.equal(symRes.json.error.code, 'E-agentcut-v2-005');

    const hardTarget = path.join(WORK_DIR, 'clip-hardlink.mp4');
    fs.linkSync(clipIn, hardTarget);
    const hardRes = runCli(['compose', '--plan', planPath, '--out', hardTarget]);
    assert.equal(hardRes.status, 2);
    assert.equal(hardRes.json.error.code, 'E-agentcut-v2-005');

    // Also verify withSafeTempDir avoids apostrophe-containing TMPDIR
    const uglyTmp = path.join(WORK_DIR, "bad'tmp:dir");
    fs.mkdirSync(uglyTmp, { recursive: true });
    const prevTmp = process.env.TMPDIR;
    process.env.TMPDIR = uglyTmp;
    try {
      await withSafeTempDir('safe-check', async (dir) => {
        assert.ok(!dir.includes("'"), `Temp dir must avoid apostrophe: ${dir}`);
        assert.ok(!dir.includes(':'), `Temp dir must avoid colon: ${dir}`);
      });
    } finally {
      if (prevTmp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = prevTmp;
    }
  });
});

describe('AC-04: Deep QC (check), SHA-256 Review Gates, Deliver, Redact, Safe-Zones & Viral Score', () => {
  test('check is read-only, review detects self-approval & 1-byte SHA-256 staleness, deliver outputs MP4 + 12-frame contact sheet', () => {
    const srcVideo = path.join(WORK_DIR, 'composed.mp4');
    const hashBefore = sha256File(srcVideo);

    const chk = runCli(['check', srcVideo, '--size', '1080x1920', '--fps', '30', '--lufs', '-14']);
    assert.equal(chk.status, 0, chk.stdout);
    assert.ok(['ready', 'look', 'not_ready'].includes(chk.json.verdict));
    assert.equal(sha256File(srcVideo), hashBefore, 'check must be strictly read-only');

    // Review gates
    const projDir = path.join(WORK_DIR, 'review-proj');
    fs.mkdirSync(projDir, { recursive: true });
    const artifactFile = path.join(projDir, 'cut.mp4');
    fs.copyFileSync(srcVideo, artifactFile);

    // Author == Reviewer forbidden -> E-agentcut-v2-003
    const selfRev = runCli([
      'review', 'stamp', '--project', projDir, '--gate', 'B',
      '--author', 'Alice', '--reviewer', 'alice', '--files', artifactFile,
    ]);
    assert.equal(selfRev.status, 2);
    assert.equal(selfRev.json.error.code, 'E-agentcut-v2-003');

    // Valid independent stamp
    const okRev = runCli([
      'review', 'stamp', '--project', projDir, '--gate', 'B',
      '--author', 'alice', '--reviewer', 'bob', '--files', artifactFile, '--notes', 'LGTM',
    ]);
    assert.equal(okRev.status, 0, okRev.stdout);

    const stFresh = runCli(['review', 'status', '--project', projDir]);
    assert.equal(stFresh.status, 0);
    assert.equal(stFresh.json.gates.B.status, 'stamped');
    assert.equal(stFresh.json.has_stale, false);

    // Mutate 1 byte -> must become stale immediately!
    const fd = fs.openSync(artifactFile, 'r+');
    const b = Buffer.alloc(1);
    fs.readSync(fd, b, 0, 1, 0);
    b[0] = b[0] ^ 0xff;
    fs.writeSync(fd, b, 0, 1, 0);
    fs.closeSync(fd);

    const stStale = runCli(['review', 'status', '--project', projDir]);
    assert.equal(stStale.status, 0);
    assert.equal(stStale.json.gates.B.status, 'stale');
    assert.equal(stStale.json.has_stale, true);
    assert.equal(stStale.json.gates.B.changed_files.length, 1);

    // Deliver + 12-frame contact sheet
    const delivered = path.join(WORK_DIR, 'final-delivered.mp4');
    const sheet = path.join(WORK_DIR, 'final-sheet.jpg');
    const del = runCli(['deliver', srcVideo, '--out', delivered, '--contact-sheet', sheet, '--lufs', '-14']);
    assert.equal(del.status, 0, del.stdout);
    assert.equal(del.json.watermark, false);
    assert.ok(fs.existsSync(delivered));
    assert.ok(fs.existsSync(sheet));
    assert.ok(fs.existsSync(del.json.provenance));

    const sheetProbe = ffprobeJson(sheet);
    const sv = sheetProbe.streams.find((s) => s.codec_type === 'video');
    assert.ok(sv.width >= 720 && sv.height >= 400, 'Contact sheet should be a 4x3 multi-frame grid');
  });

  test('redact blur + gate, safe-zones collisions, transcribe + viral-score, fetch + inspect work end-to-end', () => {
    const proj = path.join(WORK_DIR, 'privacy-proj');
    fs.mkdirSync(proj, { recursive: true });
    const rawImg = path.join(WORK_DIR, 'still.png');
    const rawHash = sha256File(rawImg);
    const blurredImg = path.join(proj, 'blurred.png');

    const red = runCli(['redact', 'apply', '--input', rawImg, '--regions', '40,40,120,80', '--out', blurredImg, '--project', proj]);
    assert.equal(red.status, 0, red.stdout);
    assert.equal(sha256File(rawImg), rawHash, 'redact apply must not modify source');

    const gatePass = runCli(['redact', 'gate', '--project', proj, '--files', blurredImg]);
    assert.equal(gatePass.status, 0);
    assert.equal(gatePass.json.passed, true);

    const gateFail = runCli(['redact', 'gate', '--project', proj, '--files', rawImg]);
    assert.equal(gateFail.status, 2);
    assert.equal(gateFail.json.error.code, 'E-agentcut-v2-003');

    const mark = runCli(['redact', 'mark-clean', '--project', proj, '--files', rawImg]);
    assert.equal(mark.status, 0);
    const gatePass2 = runCli(['redact', 'gate', '--project', proj, '--files', `${blurredImg},${rawImg}`]);
    assert.equal(gatePass2.status, 0);

    // Safe-zones
    const boxesPath = path.join(WORK_DIR, 'boxes.json');
    fs.writeFileSync(
      boxesPath,
      JSON.stringify([
        { id: 'safe-center', x: 100, y: 500, width: 700, height: 300 },
        { id: 'danger-bottom', x: 100, y: 1650, width: 500, height: 200 },
      ]),
    );
    const sz = runCli(['safe-zones', '--width', '1080', '--height', '1920', '--platform', 'universal', '--boxes', boxesPath]);
    assert.equal(sz.status, 0);
    assert.equal(sz.json.pass, false);
    assert.equal(sz.json.collisions.length, 1);
    assert.equal(sz.json.collisions[0].id, 'danger-bottom');

    // Transcribe (--srt-in + --script) & viral-score non-overlapping windows
    const multiSrt = path.join(WORK_DIR, 'multi.srt');
    fs.writeFileSync(
      multiSrt,
      [
        '1\n00:00:00,000 --> 00:00:08,000\nWhy do 90% of creators make this fatal mistake?',
        '2\n00:00:08,000 --> 00:00:18,000\nHere are 3 steps to fix your workflow fast.',
        '3\n00:00:20,000 --> 00:00:30,000\nNever ignore loudness normalization in your videos!',
        '4\n00:00:30,000 --> 00:00:40,000\nThis simple secret doubled our retention rate.',
      ].join('\n\n') + '\n',
    );
    const scriptFile = path.join(WORK_DIR, 'script.txt');
    fs.writeFileSync(scriptFile, 'Why do 90% of creators make this fatal mistake? Here are 3 steps to fix your workflow fast.');

    const sttDir = path.join(WORK_DIR, 'stt-out');
    const tr = runCli(['transcribe', '--srt-in', multiSrt, '--script', scriptFile, '--out', sttDir]);
    assert.equal(tr.status, 0, tr.stdout);
    assert.ok(tr.json.script_coverage.ratio > 0.9);

    const vs = runCli(['viral-score', tr.json.transcript, '--top', '2', '--min-sec', '15', '--max-sec', '25']);
    assert.equal(vs.status, 0, vs.stdout);
    assert.equal(vs.json.clips.length, 2);
    const [c1, c2] = vs.json.clips;
    assert.ok(c1.end <= c2.start || c2.end <= c1.start, 'Selected viral clips must not overlap');

    // Fetch + inspect
    const fetchDir = path.join(WORK_DIR, 'fetched');
    const fRes = runCli(['fetch', path.join(WORK_DIR, 'clip1.mp4'), '--out', fetchDir, '--frames', '2']);
    assert.equal(fRes.status, 0, fRes.stdout);
    assert.ok(fs.existsSync(fRes.json.meta));

    const ins = runCli(['inspect', path.join(WORK_DIR, 'clip1.mp4'), '--no-sheet']);
    assert.equal(ins.status, 0, ins.stdout);
    assert.equal(ins.json.video.width, 640);
  });
});

describe('AC-05: Local Studio Security, Multi-Agent Skills, Keys Guard, Remote Injection & URL Redaction', () => {
  test('Studio binds 127.0.0.1, enforces token/Host/Origin, serves UI data-testid & timestamped comments', async () => {
    const proj = path.join(WORK_DIR, 'studio-proj');
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(WORK_DIR, 'composed.mp4'), path.join(proj, 'cut.mp4'));

    const studio = await createStudioServer({ projectDir: proj, port: 0 });
    try {
      assert.equal(studio.host, '127.0.0.1');
      assert.ok(studio.port > 0);
      const validHost = `127.0.0.1:${studio.port}`;

      // Missing token -> 401
      const noTok = await rawHttpRequest({ port: studio.port, path: '/api/state', headers: { Host: validHost } });
      assert.equal(noTok.status, 401);

      // Wrong token -> 401
      const badTok = await rawHttpRequest({
        port: studio.port,
        path: '/api/state',
        headers: { Host: validHost, Authorization: 'Bearer wrong-token' },
      });
      assert.equal(badTok.status, 401);

      // DNS rebinding Host attack -> 403
      const badHost = await rawHttpRequest({
        port: studio.port,
        path: '/api/state',
        headers: { Host: `evil.attacker.test:${studio.port}`, Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(badHost.status, 403);

      // Cross-origin CSRF attack -> 403
      const badOrigin = await rawHttpRequest({
        port: studio.port,
        method: 'POST',
        path: '/api/comments',
        headers: {
          Host: validHost,
          Origin: 'https://evil.attacker.test',
          Authorization: `Bearer ${studio.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ time_sec: 1.5, text: 'csrf attempt' }),
      });
      assert.equal(badOrigin.status, 403);

      // UI page contains all 4 required data-testid markers
      const ui = await rawHttpRequest({
        port: studio.port,
        path: `/?token=${encodeURIComponent(studio.token)}`,
        headers: { Host: validHost },
      });
      assert.equal(ui.status, 200);
      for (const id of ['studio-gate-bar', 'studio-video-player', 'studio-qc-panel', 'studio-comment-form']) {
        assert.ok(ui.text.includes(`data-testid="${id}"`), `Missing UI data-testid=${id}`);
      }

      // Valid POST comment + GET state + PATCH resolve
      const created = await rawHttpRequest({
        port: studio.port,
        method: 'POST',
        path: '/api/comments',
        headers: {
          Host: validHost,
          Origin: `http://${validHost}`,
          Authorization: `Bearer ${studio.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ time_sec: 4.2, text: 'Tighten hook caption' }),
      });
      assert.equal(created.status, 201);
      const cid = created.json.comment.id;

      const state = await rawHttpRequest({
        port: studio.port,
        path: '/api/state',
        headers: { Host: validHost, Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(state.status, 200);
      assert.equal(state.json.comments.length, 1);

      const patched = await rawHttpRequest({
        port: studio.port,
        method: 'PATCH',
        path: `/api/comments/${encodeURIComponent(cid)}`,
        headers: {
          Host: validHost,
          Authorization: `Bearer ${studio.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ resolved: true }),
      });
      assert.equal(patched.status, 200);
      assert.equal(patched.json.comment.resolved, true);

      // Path traversal on /api/media/ blocked with 403
      const trav = await rawHttpRequest({
        port: studio.port,
        path: '/api/media/..%2F..%2Fetc%2Fpasswd',
        headers: { Host: validHost, Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(trav.status, 403);
    } finally {
      await studio.close();
    }
  });

  test('skills install installs SKILL.md <= 4096 bytes to all 4 hosts and refuses symlink & hardlink clobber', () => {
    const skillBytes = fs.statSync(path.join(REPO_ROOT, 'skills', 'agentcut', 'SKILL.md')).size;
    assert.ok(skillBytes > 0 && skillBytes <= 4096, `SKILL.md must be <= 4096 bytes, got ${skillBytes}`);

    const cleanHome = path.join(WORK_DIR, 'skills-home');
    fs.mkdirSync(cleanHome, { recursive: true });
    const ins = runCli(['skills', 'install', '--target', 'all', '--base-home', cleanHome]);
    assert.equal(ins.status, 0, ins.stdout);
    assert.equal(ins.json.installed.length, 5);
    assert.ok(fs.existsSync(path.join(cleanHome, '.claude/skills/agentcut/SKILL.md')));
    assert.ok(fs.existsSync(path.join(cleanHome, '.codex/skills/agentcut/SKILL.md')));
    assert.ok(fs.existsSync(path.join(cleanHome, '.agents/skills/agentcut/SKILL.md')));
    assert.ok(fs.existsSync(path.join(cleanHome, '.gemini/skills/agentcut/SKILL.md')));
    assert.ok(fs.existsSync(path.join(cleanHome, '.dsh/skills/agentcut/SKILL.md')));

    // Symlink escape refusal -> E-agentcut-v2-005
    const symHome = path.join(WORK_DIR, 'skills-sym-home');
    const outsideDir = path.join(WORK_DIR, 'outside-target');
    fs.mkdirSync(path.join(symHome, '.claude/skills'), { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.symlinkSync(outsideDir, path.join(symHome, '.claude/skills/agentcut'));
    const symRes = runCli(['skills', 'install', '--target', 'claude', '--base-home', symHome]);
    assert.equal(symRes.status, 2);
    assert.equal(symRes.json.error.code, 'E-agentcut-v2-005');

    // Hardlink clobber refusal -> E-agentcut-v2-005
    const hlHome = path.join(WORK_DIR, 'skills-hl-home');
    const hlDir = path.join(hlHome, '.claude/skills/agentcut');
    fs.mkdirSync(hlDir, { recursive: true });
    const victimFile = path.join(WORK_DIR, 'precious-victim.txt');
    fs.writeFileSync(victimFile, 'DO NOT CLOBBER');
    fs.linkSync(victimFile, path.join(hlDir, 'SKILL.md'));
    const hlRes = runCli(['skills', 'install', '--target', 'claude', '--base-home', hlHome]);
    assert.equal(hlRes.status, 2);
    assert.equal(hlRes.json.error.code, 'E-agentcut-v2-005');
    assert.equal(fs.readFileSync(victimFile, 'utf8'), 'DO NOT CLOBBER');
  });

  test('keys set rejects argv secrets (E-agentcut-v2-003) and stores env/stdin keys with 0600 permissions', () => {
    const argvLeak = runCli(['keys', 'set', 'PEXELS_API_KEY', 'supersecret123']);
    assert.equal(argvLeak.status, 2);
    assert.equal(argvLeak.json.error.code, 'E-agentcut-v2-003');

    const eqLeak = runCli(['keys', 'set', 'PEXELS_API_KEY=supersecret123']);
    assert.equal(eqLeak.status, 2);
    assert.equal(eqLeak.json.error.code, 'E-agentcut-v2-003');

    const okSet = runCli(['keys', 'set', 'PEXELS_API_KEY'], { env: { AGENTCUT_KEY_VALUE: 'test-token-value' } });
    assert.equal(okSet.status, 0, okSet.stdout);
    assert.equal(okSet.json.mode, '0600');

    const ls = runCli(['keys', 'ls']);
    assert.equal(ls.status, 0);
    assert.ok(ls.json.keys.includes('PEXELS_API_KEY'));
    assert.ok(!ls.stdout.includes('test-token-value'), 'keys ls must never leak secret values');

    const rm = runCli(['keys', 'rm', 'PEXELS_API_KEY']);
    assert.equal(rm.status, 0);
    assert.equal(rm.json.removed, true);
  });

  test('remote rejects SSH/SCP flag injection, traversal & shell metachars, and plans safe --dry-run', () => {
    // Leading-dash host -> E-agentcut-v2-006
    const h1 = runCli(['remote', '--host', '-oProxyCommand=id', '--cmd', 'doctor']);
    assert.equal(h1.status, 1);
    assert.equal(h1.json.error.code, 'E-agentcut-v2-006');

    // Host metachar -> E-agentcut-v2-006
    const h2 = runCli(['remote', '--host', 'vps;whoami', '--cmd', 'doctor']);
    assert.equal(h2.status, 1);
    assert.equal(h2.json.error.code, 'E-agentcut-v2-006');

    // Traversal in remote-workdir -> E-agentcut-v2-005
    const p1 = runCli(['remote', '--host', 'vps-cloud', '--remote-workdir', '../../etc', '--cmd', 'doctor']);
    assert.equal(p1.status, 2);
    assert.equal(p1.json.error.code, 'E-agentcut-v2-005');

    // Leading-dash pull -> E-agentcut-v2-005
    const p2 = runCli(['remote', '--host', 'vps-cloud', '--pull', '-rf', '--cmd', 'doctor']);
    assert.equal(p2.status, 2);
    assert.equal(p2.json.error.code, 'E-agentcut-v2-005');

    // Shell metachar in --cmd -> E-agentcut-v2-005
    const c1 = runCli(['remote', '--host', 'vps-cloud', '--cmd', 'doctor; rm -rf /']);
    assert.equal(c1.status, 2);
    assert.equal(c1.json.error.code, 'E-agentcut-v2-005');

    // Disallowed subcommand -> E-agentcut-v2-003
    const c2 = runCli(['remote', '--host', 'vps-cloud', '--cmd', 'keys ls']);
    assert.equal(c2.status, 2);
    assert.equal(c2.json.error.code, 'E-agentcut-v2-003');

    // Safe dry-run
    const ok = runCli(['remote', '--host', 'vps-cloud', '--cmd', 'doctor --json', '--dry-run']);
    assert.equal(ok.status, 0, ok.stdout);
    const ddIdx = ok.json.ssh_args.indexOf('--');
    assert.ok(ddIdx !== -1 && ok.json.ssh_args[ddIdx + 1] === 'vps-cloud');
  });

  test('redactUrl & redactText handle adjacent single-quoted URLs, uppercase, apostrophes & userinfo; downloadToFile separates 006 vs 005', async () => {
    // Adjacent single-quoted URLs must NEVER merge and BOTH secrets must be redacted
    const adj = "'https://a.example/x?api_key=123''https://b.example/y?token=456'";
    const adjOut = redactText(adj);
    assert.equal(adjOut, "'https://a.example/x?api_key=REDACTED''https://b.example/y?token=REDACTED'");

    const commaAdj = "'https://a.example/p?key=1','https://b.example/q?secret=2'";
    assert.equal(
      redactText(commaAdj),
      "'https://a.example/p?key=REDACTED','https://b.example/q?secret=REDACTED'",
    );

    // Uppercase scheme + userinfo + apostrophe inside URL + multiple sensitive keys
    const tricky = "Fetch HTTPS://alice:p4ss@Example.com/o'reilly?API_KEY=abc&sig=def&safe=ok now";
    const trickyOut = redactText(tricky);
    assert.ok(trickyOut.includes('https://***@example.com/o\'reilly?API_KEY=REDACTED&sig=REDACTED&safe=ok'), trickyOut);
    assert.ok(!trickyOut.includes('p4ss') && !trickyOut.includes('abc') && !trickyOut.includes('def'));

    assert.equal(
      redactUrl('https://user:pw@cdn.example/v.mp4?auth=xyz&cred=999&v=1'),
      'https://***@cdn.example/v.mp4?auth=REDACTED&cred=REDACTED&v=1',
    );

    // downloadToFile error separation: network/HTTP -> E-agentcut-v2-006 (redacted), disk -> E-agentcut-v2-005
    await assert.rejects(
      () =>
        downloadToFile('https://u:p@api.example/x?api_key=topsecret', path.join(WORK_DIR, 'net-fail.bin'), {
          fetchImpl: async () => ({ ok: false, status: 503, statusText: 'Unavailable' }),
        }),
      (err) => {
        assert.equal(err.code, 'E-agentcut-v2-006');
        assert.ok(!err.message.includes('topsecret') && !err.message.includes(':p@'));
        return true;
      },
    );

    const dirAsFile = path.join(WORK_DIR, 'disk-dir-target');
    fs.mkdirSync(dirAsFile, { recursive: true });
    await assert.rejects(
      () =>
        downloadToFile('https://api.example/ok?token=hide', dirAsFile, {
          fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }),
        }),
      (err) => {
        assert.equal(err.code, 'E-agentcut-v2-005');
        return true;
      },
    );

    // Direct unit check on guardNotOverwriteSource hardlink refusal
    const srcA = path.join(WORK_DIR, 'guard-src.txt');
    const hlA = path.join(WORK_DIR, 'guard-hl.txt');
    fs.writeFileSync(srcA, 'immutable');
    fs.linkSync(srcA, hlA);
    assert.throws(() => guardNotOverwriteSource(hlA, [srcA]), (e) => e.code === 'E-agentcut-v2-005');
  });
});
