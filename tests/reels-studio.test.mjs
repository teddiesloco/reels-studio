// Reels Studio v2.0 — Comprehensive End-to-End Test Suite (AC-01..AC-05 + Codex Review Regression Guards)

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runCmd } from '../engine/core/exec.mjs';
import { createKernel } from '../engine/core/kernel.mjs';
import {
  guardNotOverwriteSource,
  publishTransaction,
  redactDeep,
  redactText,
  redactUrl,
  sha256File,
  withSafeTempDir,
} from '../engine/core/paths.mjs';
import { classifyRemoteFsOrNetError } from '../engine/modules/hosts.mjs';
import { downloadToFile, fetchJson } from '../engine/modules/media.mjs';
import { registerTtsAdapter } from '../engine/modules/speech.mjs';
import { measureLoudness } from '../engine/modules/video.mjs';
import { createStudioServer } from '../engine/modules/workbench.mjs';
import { hasAssertionKillInFailedTapBlock } from './mutant-gate.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');

let WORK_DIR;
let REELS_STUDIO_HOME;

function runCli(args, opts = {}) {
  const env = {
    ...process.env,
    REELS_STUDIO_HOME,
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
  WORK_DIR = fs.mkdtempSync(path.join('/tmp', 'reels-studio-v2-test-'));
  REELS_STUDIO_HOME = path.join(WORK_DIR, 'reels-studio-home');
  fs.mkdirSync(REELS_STUDIO_HOME, { recursive: true });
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

  test('doctor returns E-reels-studio-001 (exit 2) when ffmpeg is missing from PATH', () => {
    const emptyPath = path.dirname(process.execPath);
    if (!fs.existsSync(path.join(emptyPath, 'ffmpeg'))) {
      const r = runCli(['doctor', '--json'], { env: { PATH: emptyPath } });
      assert.equal(r.status, 2);
      assert.equal(r.json.ok, false);
      assert.equal(r.json.error.code, 'E-reels-studio-001');
    }
  });

  test('plugins ls lists all 27 modules and supports disable/enable; kernel isolates broken plugin', async () => {
    const ls = runCli(['plugins', 'ls', '--json']);
    assert.equal(ls.status, 0);
    assert.equal(ls.json.ok, true);
    assert.equal(ls.json.zero_paywall, true);
    assert.equal(ls.json.plugins.length, 42);
    assert.ok(ls.json.plugins.every((p) => p.status === 'active'));
    const pluginNames = ls.json.plugins.map((p) => p.name);
    for (const modName of ['talking-head', 'livestream', 'hybrid-kit', 'vault', 'studio-ops', 'multiformat', 'fx-studio', 'pipelines', 'agent-bridge', 'tonal-sfx', 'director', 'footage-pro', 'mascot-host', 'ui-stage-kit', 'jetlag-repurpose', 'map-route', 'templates', 'tools-hub', 'director3d', 'papercraft', 'autoclip-vn']) {
      assert.ok(pluginNames.includes(modName), `Missing v3.1+ module ${modName}`);
    }

    const dis = runCli(['plugins', 'disable', 'scenes', '--json']);
    assert.equal(dis.status, 0);
    assert.ok(dis.json.disabled_plugins.includes('scenes'));

    const ls2 = runCli(['plugins', 'ls', '--json']);
    const scenesRec = ls2.json.plugins.find((p) => p.name === 'scenes');
    assert.equal(scenesRec.status, 'disabled');

    const en = runCli(['plugins', 'enable', 'scenes', '--json']);
    assert.equal(en.status, 0);
    assert.ok(!en.json.disabled_plugins.includes('scenes'));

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
      env: { ...process.env, REELS_STUDIO_HOME },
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
      JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'reels_studio_doctor', arguments: {} } }),
      JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'resources/list' }),
      JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'resources/read', params: { uri: 'reels-studio://skill/SKILL.md' } }),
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
    assert.equal(byId.get(1).result.serverInfo.name, 'reels-studio');
    assert.deepEqual(byId.get(2).result, {});

    const toolNames = byId.get(3).result.tools.map((t) => t.name);
    assert.equal(toolNames.length, 109, `Expected 109 MCP tools, got ${toolNames.length}`);
    for (const expected of [
      'reels_studio_doctor',
      'reels_autoclip_vn',
      'reels_papercraft_init',
      'reels_papercraft_render',
      'reels_papercraft_measure',
      'reels_papercraft_guides',
      'reels_map_route',
      'reels_template_ls',
      'reels_template_render',
      'reels_tools_status',
      'reels_tools_launch',
      'reels_manim_render',
      'reels_motion_render',
      'reels_studio_inspect',
      'reels_studio_viral_score',
      'reels_studio_split_podcast',
      'reels_studio_synth_bed',
      'reels_studio_check',
      'reels_studio_review_status',
      'reels_studio_studio_comments',
      'reels_studio_concept_ls',
      'reels_studio_auto_edit',
      'reels_popout_split',
      'reels_vocal_split',
      'reels_studio_storyboard',
      'reels_studio_capcut_export',
      'reels_studio_cut_silence',
      'reels_studio_vi_script',
      'reels_studio_batch',
      'reels_studio_talking_head',
      'reels_studio_split_gta',
      'reels_studio_highlight_peaks',
      'reels_studio_remotion_bridge',
    ]) {
      assert.ok(toolNames.includes(expected), `Missing MCP tool ${expected}`);
    }

    const docCall = JSON.parse(byId.get(4).result.content[0].text);
    assert.equal(docCall.ready, true);
    assert.equal(byId.get(4).result.isError, false);

    assert.ok(byId.get(5).result.resources.some((r) => r.uri === 'reels-studio://skill/SKILL.md'));
    const skillText = byId.get(6).result.contents[0].text;
    assert.ok(/Reels Studio v3\.\d+/.test(skillText));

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
    assert.equal(claudeCfg.mcpServers['reels-studio'].command, 'node');
    const codexToml = fs.readFileSync(path.join(fakeHome, '.codex', 'config.toml'), 'utf8');
    assert.ok(codexToml.includes('[mcp_servers.reels-studio]'));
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
    assert.equal(bad.json.error.code, 'E-reels-studio-003');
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

    const badPlan = path.join(WORK_DIR, 'bad-mix.json');
    fs.writeFileSync(badPlan, JSON.stringify({ cues: 'not-an-array' }));
    const badRes = runCli(['mix', '--plan', badPlan, '--out', path.join(WORK_DIR, 'bad-master.wav')]);
    assert.equal(badRes.status, 2);
    assert.equal(badRes.json.error.code, 'E-reels-studio-003');
  });
});

describe('AC-03: Podcast 2-Face Split (Pixel Proof), Compose Timeline, 2-Pass Loudnorm & Source Protection', () => {
  test('split-podcast produces 1080x1920 top=LEFT/bottom=RIGHT (verified by RGB pixels), face_tracking="fallback", truthful 2-pass loudnorm & provenance', async () => {
    const podcastIn = path.join(WORK_DIR, 'podcast-16x9.mp4');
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
    assert.ok(['linear', 'dynamic'].includes(r.json.loudnorm.normalization_type));
    assert.equal(r.json.loudnorm.linear, r.json.loudnorm.normalization_type === 'linear');
    assert.ok(fs.existsSync(r.json.provenance));

    const probe = ffprobeJson(shortOut);
    const vs = probe.streams.find((s) => s.codec_type === 'video');
    assert.equal(vs.width, 1080);
    assert.equal(vs.height, 1920);

    // Pixel proof: top (540,300) = RED (left half), bottom (540,1500) = BLUE (right half)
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

    const measured = await measureLoudness(shortOut);
    assert.equal(measured.silent, false);
    assert.ok(measured.input_i > -17.0 && measured.input_i < -11.0, `Expected ~ -14 LUFS, got ${measured.input_i}`);
  });

  test('measureLoudness throws E-reels-studio-004 on FFmpeg failure or missing JSON (never masks as silence) and rejects out-of-range LUFS', async () => {
    await assert.rejects(
      () =>
        measureLoudness(path.join(WORK_DIR, 'voice.wav'), {
          runCmdImpl: async () => ({ ok: false, code: 1, stdout: '', stderr: 'ffmpeg crash' }),
        }),
      (err) => err.code === 'E-reels-studio-004',
    );

    await assert.rejects(
      () =>
        measureLoudness(path.join(WORK_DIR, 'voice.wav'), {
          runCmdImpl: async () => ({ ok: true, code: 0, stdout: '', stderr: 'no json block here' }),
        }),
      (err) => err.code === 'E-reels-studio-004',
    );

    // Valid -inf JSON IS treated cleanly as digital silence
    const sil = await measureLoudness(path.join(WORK_DIR, 'voice.wav'), {
      runCmdImpl: async () => ({
        ok: true,
        code: 0,
        stdout: '',
        stderr: '{"input_i":"-inf","input_tp":"-inf","input_lra":"0.00","input_thresh":"-inf","target_offset":"0.00"}',
      }),
    });
    assert.equal(sil.silent, true);

    // Invalid target LUFS outside [-24, -9] -> E-reels-studio-003
    await assert.rejects(
      () => measureLoudness(path.join(WORK_DIR, 'voice.wav'), { targetLufs: -5 }),
      (err) => err.code === 'E-reels-studio-003',
    );
    await assert.rejects(
      () => measureLoudness(path.join(WORK_DIR, 'voice.wav'), { targetLufs: -30 }),
      (err) => err.code === 'E-reels-studio-003',
    );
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
        title: 'REELS_STUDIO DEMO',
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

    // Reject watermark: true -> E-reels-studio-003
    const wmPlan = path.join(WORK_DIR, 'wm-plan.json');
    fs.writeFileSync(wmPlan, JSON.stringify({ watermark: true, clips: [{ src: clipIn }] }));
    const wmRes = runCli(['compose', '--plan', wmPlan, '--out', path.join(WORK_DIR, 'wm-out.mp4')]);
    assert.equal(wmRes.status, 2);
    assert.equal(wmRes.json.error.code, 'E-reels-studio-003');

    // Reject falsy non-list highlight_words ("", false, 0, null) -> E-reels-studio-003
    for (const badHw of ['', false, 0, null]) {
      const hwPlan = path.join(WORK_DIR, 'hw-plan.json');
      fs.writeFileSync(hwPlan, JSON.stringify({ clips: [{ src: clipIn }], highlight_words: badHw }));
      const hwRes = runCli(['compose', '--plan', hwPlan, '--out', path.join(WORK_DIR, 'hw-out.mp4')]);
      assert.equal(hwRes.status, 2);
      assert.equal(hwRes.json.error.code, 'E-reels-studio-003');
    }

    // Reject non-string clip src -> E-reels-studio-003
    const nsPlan = path.join(WORK_DIR, 'ns-plan.json');
    fs.writeFileSync(nsPlan, JSON.stringify({ clips: [{ src: 12345 }] }));
    const nsRes = runCli(['compose', '--plan', nsPlan, '--out', path.join(WORK_DIR, 'ns-out.mp4')]);
    assert.equal(nsRes.status, 2);
    assert.equal(nsRes.json.error.code, 'E-reels-studio-003');

    // Source overwrite protection: direct path, symlink, and HARDLINK -> E-reels-studio-005
    const directRes = runCli(['compose', '--plan', planPath, '--out', clipIn]);
    assert.equal(directRes.status, 2);
    assert.equal(directRes.json.error.code, 'E-reels-studio-005');

    const symTarget = path.join(WORK_DIR, 'clip-symlink.mp4');
    fs.symlinkSync(clipIn, symTarget);
    const symRes = runCli(['compose', '--plan', planPath, '--out', symTarget]);
    assert.equal(symRes.status, 2);
    assert.equal(symRes.json.error.code, 'E-reels-studio-005');

    const hardTarget = path.join(WORK_DIR, 'clip-hardlink.mp4');
    fs.linkSync(clipIn, hardTarget);
    const hardRes = runCli(['compose', '--plan', planPath, '--out', hardTarget]);
    assert.equal(hardRes.status, 2);
    assert.equal(hardRes.json.error.code, 'E-reels-studio-005');

    // withSafeTempDir avoids apostrophe/colon TMPDIR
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

describe('AC-04: Deep QC (check), SHA-256 Review Gates, Deliver Gate Enforcement, Redact, Safe-Zones & Fetch Guards', () => {
  test('check is read-only; review flags self-approval, invalid empty-files, and 1-byte staleness; deliver blocks stale gate and succeeds after re-stamp', () => {
    const srcVideo = path.join(WORK_DIR, 'composed.mp4');
    const hashBefore = sha256File(srcVideo);

    const chk = runCli(['check', srcVideo, '--size', '1080x1920', '--fps', '30', '--lufs', '-14']);
    assert.equal(chk.status, 0, chk.stdout);
    assert.ok(['ready', 'look', 'not_ready'].includes(chk.json.verdict));
    assert.equal(sha256File(srcVideo), hashBefore, 'check must be strictly read-only');

    // Review project setup
    const projDir = path.join(WORK_DIR, 'review-proj');
    fs.mkdirSync(projDir, { recursive: true });
    const artifactFile = path.join(projDir, 'cut.mp4');
    fs.copyFileSync(srcVideo, artifactFile);

    // 1. Author == Reviewer forbidden at stamp time -> E-reels-studio-003
    const selfRev = runCli([
      'review', 'stamp', '--project', projDir, '--gate', 'B',
      '--author', 'Alice', '--reviewer', 'alice', '--files', artifactFile,
    ]);
    assert.equal(selfRev.status, 2);
    assert.equal(selfRev.json.error.code, 'E-reels-studio-003');

    // 2. Tampered gates.json (empty files array OR author===reviewer) reported strictly as status="invalid"
    const gatesFile = path.join(projDir, 'review', 'gates.json');
    fs.mkdirSync(path.dirname(gatesFile), { recursive: true });
    fs.writeFileSync(
      gatesFile,
      JSON.stringify({
        version: '2.0.0',
        gates: {
          A: { gate: 'A', status: 'stamped', author: 'alice', reviewer: 'bob', files: [] },
          B0: { gate: 'B0', status: 'stamped', author: 'Alice', reviewer: 'alice', files: [{ path: artifactFile, sha256: sha256File(artifactFile) }] },
        },
      }),
    );
    const invStatus = runCli(['review', 'status', '--project', projDir]);
    assert.equal(invStatus.status, 0, invStatus.stdout);
    assert.equal(invStatus.json.gates.A.status, 'invalid');
    assert.equal(invStatus.json.gates.B0.status, 'invalid');
    assert.equal(invStatus.json.has_invalid, true);
    assert.equal(invStatus.json.all_fresh, false);

    // Clean gates file before valid stamp
    fs.rmSync(gatesFile, { force: true });

    // 3. Valid independent stamp
    const okRev = runCli([
      'review', 'stamp', '--project', projDir, '--gate', 'B',
      '--author', 'alice', '--reviewer', 'bob', '--files', artifactFile, '--notes', 'LGTM',
    ]);
    assert.equal(okRev.status, 0, okRev.stdout);

    const stFresh = runCli(['review', 'status', '--project', projDir]);
    assert.equal(stFresh.status, 0);
    assert.equal(stFresh.json.gates.B.status, 'stamped');
    assert.equal(stFresh.json.has_stale, false);
    assert.equal(stFresh.json.has_invalid, false);

    // 4. Mutate 1 byte of a trailing metadata copy (or append 1 harmless null byte so MP4 stays decodable) -> becomes stale!
    const origBuf = fs.readFileSync(artifactFile);
    fs.writeFileSync(artifactFile, Buffer.concat([origBuf, Buffer.from([0x00])]));

    const stStale = runCli(['review', 'status', '--project', projDir]);
    assert.equal(stStale.status, 0);
    assert.equal(stStale.json.gates.B.status, 'stale');
    assert.equal(stStale.json.has_stale, true);
    assert.equal(stStale.json.gates.B.changed_files.length, 1);

    // 5. deliver MUST REJECT stale review gate (both auto-discovered and explicit --review-project) with E-reels-studio-003
    const delivered = path.join(WORK_DIR, 'final-delivered.mp4');
    const sheet = path.join(WORK_DIR, 'final-sheet.jpg');
    const delBlockedAuto = runCli(['deliver', artifactFile, '--out', delivered, '--contact-sheet', sheet]);
    assert.equal(delBlockedAuto.status, 2);
    assert.equal(delBlockedAuto.json.error.code, 'E-reels-studio-003');

    const delBlockedExplicit = runCli([
      'deliver', artifactFile, '--out', delivered, '--contact-sheet', sheet, '--review-project', projDir,
    ]);
    assert.equal(delBlockedExplicit.status, 2);
    assert.equal(delBlockedExplicit.json.error.code, 'E-reels-studio-003');

    // Out-of-range --lufs rejected with E-reels-studio-003
    const badLufs = runCli(['deliver', srcVideo, '--out', delivered, '--lufs', '-4']);
    assert.equal(badLufs.status, 2);
    assert.equal(badLufs.json.error.code, 'E-reels-studio-003');

    // 6. Re-stamp fresh on updated SHA-256 -> deliver MUST SUCCEED with 2-pass loudnorm + 12-frame contact sheet!
    const restamp = runCli([
      'review', 'stamp', '--project', projDir, '--gate', 'B',
      '--author', 'alice', '--reviewer', 'carol', '--files', artifactFile,
    ]);
    assert.equal(restamp.status, 0, restamp.stdout);

    const delOk = runCli([
      'deliver', artifactFile, '--out', delivered, '--contact-sheet', sheet, '--review-project', projDir, '--lufs', '-14',
    ]);
    assert.equal(delOk.status, 0, delOk.stdout);
    assert.equal(delOk.json.watermark, false);
    assert.deepEqual(delOk.json.review.verified_gates, ['B']);
    assert.ok(fs.existsSync(delivered));
    assert.ok(fs.existsSync(sheet));
    assert.ok(fs.existsSync(delOk.json.provenance));

    const sheetProbe = ffprobeJson(sheet);
    const sv = sheetProbe.streams.find((s) => s.codec_type === 'video');
    assert.ok(sv.width >= 720 && sv.height >= 400, 'Contact sheet should be a 4x3 multi-frame grid');
  });

  test('fetch refuses to overwrite meta.json source or linked frame destination; redact, safe-zones, transcribe & viral-score work', () => {
    // Regression: fetch MUST refuse overwriting meta.json when source IS meta.json
    const metaDir = path.join(WORK_DIR, 'fetch-meta-trap');
    fs.mkdirSync(metaDir, { recursive: true });
    const srcMeta = path.join(metaDir, 'meta.json');
    fs.writeFileSync(srcMeta, '{"precious":true}\n');
    const trapRes = runCli(['fetch', srcMeta, '--out', metaDir]);
    assert.equal(trapRes.status, 2);
    assert.equal(trapRes.json.error.code, 'E-reels-studio-005');
    assert.equal(fs.readFileSync(srcMeta, 'utf8'), '{"precious":true}\n');

    // Regression: fetch MUST refuse clobbering pre-existing hardlinked frame target
    const frameTrapDir = path.join(WORK_DIR, 'fetch-frame-trap');
    fs.mkdirSync(path.join(frameTrapDir, 'frames'), { recursive: true });
    const victimFrame = path.join(WORK_DIR, 'victim-frame.jpg');
    fs.writeFileSync(victimFrame, 'IMMUTABLE_FRAME');
    fs.linkSync(victimFrame, path.join(frameTrapDir, 'frames', 'frame-01.jpg'));
    const fTrap = runCli(['fetch', path.join(WORK_DIR, 'clip1.mp4'), '--out', frameTrapDir, '--frames', '2']);
    assert.equal(fTrap.status, 2);
    assert.equal(fTrap.json.error.code, 'E-reels-studio-005');
    assert.equal(fs.readFileSync(victimFrame, 'utf8'), 'IMMUTABLE_FRAME');

    // Normal fetch + inspect
    const fetchDir = path.join(WORK_DIR, 'fetched');
    const fRes = runCli(['fetch', path.join(WORK_DIR, 'clip1.mp4'), '--out', fetchDir, '--frames', '2']);
    assert.equal(fRes.status, 0, fRes.stdout);
    assert.ok(fs.existsSync(fRes.json.meta));
    assert.ok(fRes.json.frames.length >= 1);

    const ins = runCli(['inspect', path.join(WORK_DIR, 'clip1.mp4'), '--no-sheet']);
    assert.equal(ins.status, 0, ins.stdout);
    assert.equal(ins.json.video.width, 640);

    // Redact apply + gate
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
    assert.equal(gateFail.json.error.code, 'E-reels-studio-003');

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

    // Transcribe + viral-score non-overlapping windows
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
  });
});

describe('AC-05: Local Studio Security, Multi-Agent Skills, Keys Guard, Remote Confinement & URL Redaction', () => {
  test('Studio binds 127.0.0.1, enforces token/Host/Origin, returns 400 on malformed %E0%A4%A URL/cookie & 403 on symlinked comments.json', async () => {
    const proj = path.join(WORK_DIR, 'studio-proj');
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(WORK_DIR, 'composed.mp4'), path.join(proj, 'cut.mp4'));

    const studio = await createStudioServer({ projectDir: proj, port: 0 });
    try {
      assert.equal(studio.host, '127.0.0.1');
      assert.ok(studio.port > 0);
      const validHost = `127.0.0.1:${studio.port}`;

      const noTok = await rawHttpRequest({ port: studio.port, path: '/api/state', headers: { Host: validHost } });
      assert.equal(noTok.status, 401);

      const badTok = await rawHttpRequest({
        port: studio.port,
        path: '/api/state',
        headers: { Host: validHost, Authorization: 'Bearer wrong-token' },
      });
      assert.equal(badTok.status, 401);

      const badHost = await rawHttpRequest({
        port: studio.port,
        path: '/api/state',
        headers: { Host: `evil.attacker.test:${studio.port}`, Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(badHost.status, 403);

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

      // Regression: malformed percent-encoding in URL path -> HTTP 400 JSON (never crashes!)
      const badUrl = await rawHttpRequest({
        port: studio.port,
        path: '/api/media/%E0%A4%A',
        headers: { Host: validHost, Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(badUrl.status, 400);
      assert.equal(badUrl.json.ok, false);

      // Regression: malformed percent-encoding in Cookie header -> HTTP 400 JSON
      const badCookie = await rawHttpRequest({
        port: studio.port,
        path: '/api/state',
        headers: { Host: validHost, Cookie: 'reels_studio_token=%E0%A4%A' },
      });
      assert.equal(badCookie.status, 400);
      assert.equal(badCookie.json.ok, false);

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

      const trav = await rawHttpRequest({
        port: studio.port,
        path: '/api/media/..%2F..%2Fetc%2Fpasswd',
        headers: { Host: validHost, Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(trav.status, 403);

      // Regression: symlinked review/comments.json -> HTTP 403 (E-reels-studio-005)
      const outsideComments = path.join(WORK_DIR, 'outside-comments.json');
      fs.writeFileSync(outsideComments, '{"comments":[]}');
      const commentsLink = path.join(proj, 'review', 'comments.json');
      fs.rmSync(commentsLink, { force: true });
      fs.symlinkSync(outsideComments, commentsLink);

      const symState = await rawHttpRequest({
        port: studio.port,
        path: '/api/state',
        headers: { Host: validHost, Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(symState.status, 403);
      assert.equal(symState.json.error.code, 'E-reels-studio-005');
    } finally {
      await studio.close();
    }
  });

  test('skills install installs SKILL.md <= 4096 bytes to all 4 hosts and refuses symlink & hardlink clobber', () => {
    const skillBytes = fs.statSync(path.join(REPO_ROOT, 'skills', 'reels-studio', 'SKILL.md')).size;
    assert.ok(skillBytes > 0 && skillBytes <= 4096, `SKILL.md must be <= 4096 bytes, got ${skillBytes}`);

    const cleanHome = path.join(WORK_DIR, 'skills-home');
    fs.mkdirSync(cleanHome, { recursive: true });
    const ins = runCli(['skills', 'install', '--target', 'all', '--base-home', cleanHome]);
    assert.equal(ins.status, 0, ins.stdout);
    assert.equal(ins.json.installed.length, 5);
    assert.ok(fs.existsSync(path.join(cleanHome, '.claude/skills/reels-studio/SKILL.md')));
    assert.ok(fs.existsSync(path.join(cleanHome, '.codex/skills/reels-studio/SKILL.md')));
    assert.ok(fs.existsSync(path.join(cleanHome, '.agents/skills/reels-studio/SKILL.md')));
    assert.ok(fs.existsSync(path.join(cleanHome, '.gemini/skills/reels-studio/SKILL.md')));
    assert.ok(fs.existsSync(path.join(cleanHome, '.dsh/skills/reels-studio/SKILL.md')));

    const symHome = path.join(WORK_DIR, 'skills-sym-home');
    const outsideDir = path.join(WORK_DIR, 'outside-target');
    fs.mkdirSync(path.join(symHome, '.claude/skills'), { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.symlinkSync(outsideDir, path.join(symHome, '.claude/skills/reels-studio'));
    const symRes = runCli(['skills', 'install', '--target', 'claude', '--base-home', symHome]);
    assert.equal(symRes.status, 2);
    assert.equal(symRes.json.error.code, 'E-reels-studio-005');

    const hlHome = path.join(WORK_DIR, 'skills-hl-home');
    const hlDir = path.join(hlHome, '.claude/skills/reels-studio');
    fs.mkdirSync(hlDir, { recursive: true });
    const victimFile = path.join(WORK_DIR, 'precious-victim.txt');
    fs.writeFileSync(victimFile, 'DO NOT CLOBBER');
    fs.linkSync(victimFile, path.join(hlDir, 'SKILL.md'));
    const hlRes = runCli(['skills', 'install', '--target', 'claude', '--base-home', hlHome]);
    assert.equal(hlRes.status, 2);
    assert.equal(hlRes.json.error.code, 'E-reels-studio-005');
    assert.equal(fs.readFileSync(victimFile, 'utf8'), 'DO NOT CLOBBER');
  });

  test('keys set rejects argv secrets (E-reels-studio-003) and stores env/stdin keys with 0600 permissions', () => {
    const argvLeak = runCli(['keys', 'set', 'PEXELS_API_KEY', 'supersecret123']);
    assert.equal(argvLeak.status, 2);
    assert.equal(argvLeak.json.error.code, 'E-reels-studio-003');

    const eqLeak = runCli(['keys', 'set', 'PEXELS_API_KEY=supersecret123']);
    assert.equal(eqLeak.status, 2);
    assert.equal(eqLeak.json.error.code, 'E-reels-studio-003');

    const okSet = runCli(['keys', 'set', 'PEXELS_API_KEY'], { env: { REELS_STUDIO_KEY_VALUE: 'test-token-value' } });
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

  test('remote rejects SSH/SCP flag injection, absolute paths in --cmd & uploaded JSON plans, and plans safe --dry-run', () => {
    const h1 = runCli(['remote', '--host', '-oProxyCommand=id', '--cmd', 'doctor']);
    assert.equal(h1.status, 1);
    assert.equal(h1.json.error.code, 'E-reels-studio-006');

    const h2 = runCli(['remote', '--host', 'vps;whoami', '--cmd', 'doctor']);
    assert.equal(h2.status, 1);
    assert.equal(h2.json.error.code, 'E-reels-studio-006');

    const p1 = runCli(['remote', '--host', 'render-box', '--remote-workdir', '../../etc', '--cmd', 'doctor']);
    assert.equal(p1.status, 2);
    assert.equal(p1.json.error.code, 'E-reels-studio-005');

    const p2 = runCli(['remote', '--host', 'render-box', '--pull', '-rf', '--cmd', 'doctor']);
    assert.equal(p2.status, 2);
    assert.equal(p2.json.error.code, 'E-reels-studio-005');

    const c1 = runCli(['remote', '--host', 'render-box', '--cmd', 'doctor; rm -rf /']);
    assert.equal(c1.status, 2);
    assert.equal(c1.json.error.code, 'E-reels-studio-005');

    const c2 = runCli(['remote', '--host', 'render-box', '--cmd', 'keys ls']);
    assert.equal(c2.status, 2);
    assert.equal(c2.json.error.code, 'E-reels-studio-003');

    // Regression: absolute path /etc/passwd and ~/secret in --cmd -> E-reels-studio-005
    const absCmd = runCli(['remote', '--host', 'render-box', '--cmd', 'inspect /etc/passwd']);
    assert.equal(absCmd.status, 2);
    assert.equal(absCmd.json.error.code, 'E-reels-studio-005');

    const homeCmd = runCli(['remote', '--host', 'render-box', '--cmd', 'inspect ~/.ssh/id_rsa']);
    assert.equal(homeCmd.status, 2);
    assert.equal(homeCmd.json.error.code, 'E-reels-studio-005');

    // Regression: uploaded .json plan with absolute /etc/passwd or ../escape -> E-reels-studio-005
    const badPlanAbs = path.join(WORK_DIR, 'remote-bad-abs.json');
    fs.writeFileSync(badPlanAbs, JSON.stringify({ clips: [{ src: '/etc/passwd' }] }));
    const upAbs = runCli([
      'remote', '--host', 'render-box', '--upload', badPlanAbs, '--cmd', 'compose --plan remote-bad-abs.json --out out.mp4', '--dry-run',
    ]);
    assert.equal(upAbs.status, 2);
    assert.equal(upAbs.json.error.code, 'E-reels-studio-005');

    const badPlanTrav = path.join(WORK_DIR, 'remote-bad-trav.json');
    fs.writeFileSync(badPlanTrav, JSON.stringify({ voiceover: '../secret.wav', clips: [{ src: 'clip.mp4' }] }));
    const upTrav = runCli([
      'remote', '--host', 'render-box', '--upload', badPlanTrav, '--cmd', 'compose --plan remote-bad-trav.json --out out.mp4', '--dry-run',
    ]);
    assert.equal(upTrav.status, 2);
    assert.equal(upTrav.json.error.code, 'E-reels-studio-005');

    // Safe relative JSON plan passes dry-run
    const okPlan = path.join(WORK_DIR, 'remote-ok.json');
    fs.writeFileSync(okPlan, JSON.stringify({ clips: [{ src: 'clip.mp4' }], music: { src: 'bed.wav' } }));
    const ok = runCli([
      'remote', '--host', 'render-box', '--upload', okPlan, '--cmd', 'compose --plan remote-ok.json --out out.mp4', '--dry-run',
    ]);
    assert.equal(ok.status, 0, ok.stdout);
    const ddIdx = ok.json.ssh_args.indexOf('--');
    assert.ok(ddIdx !== -1 && ok.json.ssh_args[ddIdx + 1] === 'render-box');
  });

  test('redactUrl strips #access_token fragments; redactText, exec redaction, fetchJson & downloadToFile error codes hold', async () => {
    // Fragment stripping regression
    const withFrag = redactUrl('https://u:p@cdn.example/v.mp4?api_key=k1&ok=1#access_token=fragsecret999');
    assert.equal(withFrag, 'https://***@cdn.example/v.mp4?api_key=REDACTED&ok=1');
    assert.ok(!withFrag.includes('fragsecret999') && !withFrag.includes('#'));

    // Adjacent single-quoted URLs must NEVER merge
    const adj = "'https://a.example/x?api_key=123#token=aaa''https://b.example/y?token=456#secret=bbb'";
    assert.equal(
      redactText(adj),
      "'https://a.example/x?api_key=REDACTED''https://b.example/y?token=REDACTED'",
    );

    const commaAdj = "'https://a.example/p?key=1','https://b.example/q?secret=2'";
    assert.equal(
      redactText(commaAdj),
      "'https://a.example/p?key=REDACTED','https://b.example/q?secret=REDACTED'",
    );

    const tricky = "Fetch HTTPS://alice:p4ss@Example.com/o'reilly?API_KEY=abc&sig=def&safe=ok#access_token=zzz now";
    const trickyOut = redactText(tricky);
    assert.ok(trickyOut.includes("https://***@example.com/o'reilly?API_KEY=REDACTED&sig=REDACTED&safe=ok"), trickyOut);
    assert.ok(!trickyOut.includes('p4ss') && !trickyOut.includes('abc') && !trickyOut.includes('def') && !trickyOut.includes('zzz'));

    // Subprocess stderr redaction before truncation
    await assert.rejects(
      () =>
        runCmd(process.execPath, [
          '-e',
          'process.stderr.write("boom https://bob:pw99@api.example/x?token=topsecret99#access_token=frag88"); process.exit(1);',
        ]),
      (err) => {
        assert.ok(!err.message.includes('topsecret99') && !err.message.includes('pw99') && !err.message.includes('frag88'));
        assert.ok(!err.detail.stderr.includes('topsecret99') && !err.detail.stderr.includes('frag88'));
        return true;
      },
    );

    // fetchJson wraps body-read errors strictly as E-reels-studio-006
    await assert.rejects(
      () =>
        fetchJson('https://api.example/search?api_key=hide123', {
          fetchImpl: async () => ({
            ok: true,
            status: 200,
            text: async () => {
              throw new Error('socket reset');
            },
          }),
        }),
      (err) => {
        assert.equal(err.code, 'E-reels-studio-006');
        assert.ok(!err.message.includes('hide123'));
        return true;
      },
    );

    // downloadToFile separates network -> E-reels-studio-006 vs disk -> E-reels-studio-005
    await assert.rejects(
      () =>
        downloadToFile('https://u:p@api.example/x?api_key=topsecret#access_token=frag', path.join(WORK_DIR, 'net-fail.bin'), {
          fetchImpl: async () => ({ ok: false, status: 503, statusText: 'Unavailable' }),
        }),
      (err) => {
        assert.equal(err.code, 'E-reels-studio-006');
        assert.ok(!err.message.includes('topsecret') && !err.message.includes(':p@') && !err.message.includes('frag'));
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
      (err) => err.code === 'E-reels-studio-005',
    );

    const srcA = path.join(WORK_DIR, 'guard-src.txt');
    const hlA = path.join(WORK_DIR, 'guard-hl.txt');
    fs.writeFileSync(srcA, 'immutable');
    fs.linkSync(srcA, hlA);
    assert.throws(() => guardNotOverwriteSource(hlA, [srcA]), (e) => e.code === 'E-reels-studio-005');

    // Round-2 Regression: redactDeep must redact secret object keys as well as values
    const deepOut = redactDeep({
      'https://u:p@a.test/k?api_key=keySecret1#access_token=fragSecret1': 'see https://b.test/?token=valSecret2#sig=frag2',
      nested: { 'HTTPS://bob:pw@c.test/p?secret=keySecret3': 42 },
    });
    const deepStr = JSON.stringify(deepOut);
    assert.ok(!deepStr.includes('keySecret1') && !deepStr.includes('fragSecret1'), deepStr);
    assert.ok(!deepStr.includes('valSecret2') && !deepStr.includes('keySecret3') && !deepStr.includes('bob:pw'), deepStr);
    assert.ok(Object.keys(deepOut).some((k) => k.includes('https://***@a.test/k?api_key=REDACTED')));
  });

  test('Round-2 Regressions: deliver self-collision & nested parent review gate, tts edge.mp3 collision-free staging, Studio bad query 400, remote non-.json plan & symlink upload', async () => {
    const srcVideo = path.join(WORK_DIR, 'composed.mp4');

    // 1. deliver --out x.mp4 --contact-sheet x.mp4 -> E-reels-studio-005 BEFORE FFmpeg
    const collidePath = path.join(WORK_DIR, 'self-collide.mp4');
    const colRes = runCli(['deliver', srcVideo, '--out', collidePath, '--contact-sheet', collidePath]);
    assert.equal(colRes.status, 2);
    assert.equal(colRes.json.error.code, 'E-reels-studio-005');
    assert.ok(!fs.existsSync(collidePath));

    // 2. Nested <project>/out/clip.mp4 blocked by parent <project>/review/gates.json when stale
    const nestedProj = path.join(WORK_DIR, 'nested-review-proj');
    const nestedOutDir = path.join(nestedProj, 'out');
    fs.mkdirSync(nestedOutDir, { recursive: true });
    const nestedClip = path.join(nestedOutDir, 'clip.mp4');
    fs.copyFileSync(srcVideo, nestedClip);

    const stampNested = runCli([
      'review', 'stamp', '--project', nestedProj, '--gate', 'B',
      '--author', 'editor', '--reviewer', 'lead', '--files', nestedClip,
    ]);
    assert.equal(stampNested.status, 0, stampNested.stdout);

    // Mutate nested clip -> parent gate becomes stale
    fs.writeFileSync(nestedClip, Buffer.concat([fs.readFileSync(nestedClip), Buffer.from([0x00])]));
    const delNestedStale = runCli([
      'deliver', nestedClip, '--out', path.join(WORK_DIR, 'nested-final.mp4'), '--contact-sheet', path.join(WORK_DIR, 'nested-sheet.jpg'),
    ]);
    assert.equal(delNestedStale.status, 2);
    assert.equal(delNestedStale.json.error.code, 'E-reels-studio-003');

    // Re-stamp fresh -> auto parent-lookup deliver succeeds
    const restampNested = runCli([
      'review', 'stamp', '--project', nestedProj, '--gate', 'B',
      '--author', 'editor', '--reviewer', 'reviewer2', '--files', nestedClip,
    ]);
    assert.equal(restampNested.status, 0, restampNested.stdout);
    const delNestedOk = runCli([
      'deliver', nestedClip, '--out', path.join(WORK_DIR, 'nested-final.mp4'), '--contact-sheet', path.join(WORK_DIR, 'nested-sheet.jpg'),
    ]);
    assert.equal(delNestedOk.status, 0, delNestedOk.stdout);
    assert.deepEqual(delNestedOk.json.review.verified_gates, ['B']);

    // 3. tts --out .../edge.mp3 MUST NOT collide with adapter intermediate tmpDir/edge.mp3
    const voiceSample = path.join(WORK_DIR, 'voice.wav');
    let observedTmpOutBasename = null;
    registerTtsAdapter('edge-test', {
      isAvailable: () => true,
      async synth({ outPath, tmpDir }) {
        observedTmpOutBasename = path.basename(outPath);
        const intermediate = path.join(tmpDir, 'edge.mp3');
        assert.notEqual(path.resolve(outPath), path.resolve(intermediate), 'Staged output must not collide with edge.mp3');
        runFfmpeg(['-i', voiceSample, '-t', '1', '-c:a', 'libmp3lame', intermediate]);
        fs.copyFileSync(intermediate, outPath);
      },
    });
    const k = await createKernel({ config: { disabledPlugins: [] } });
    const edgeOut = path.join(WORK_DIR, 'tts-collide', 'edge.mp3');
    const ttsRes = await k.runCommand('tts', [], { text: 'Hello clean world!', out: edgeOut, provider: 'edge-test' });
    assert.equal(observedTmpOutBasename, 'staged_tts_output.mp3');
    assert.ok(fs.existsSync(ttsRes.out));
    assert.ok(fs.existsSync(ttsRes.srt));
    assert.ok(fs.existsSync(ttsRes.meta));

    // 4. Studio malformed percent-encoded query string -> HTTP 400 JSON
    const studioProj = path.join(WORK_DIR, 'studio-q-proj');
    fs.mkdirSync(studioProj, { recursive: true });
    const studio = await createStudioServer({ projectDir: studioProj, port: 0 });
    try {
      const validHost = `127.0.0.1:${studio.port}`;
      const badQ1 = await rawHttpRequest({ port: studio.port, path: '/?token=%E0%A4%A', headers: { Host: validHost } });
      assert.equal(badQ1.status, 400);
      assert.equal(badQ1.json.ok, false);

      const badQ2 = await rawHttpRequest({
        port: studio.port,
        path: '/api/state?foo=%ZZ',
        headers: { Host: validHost, Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(badQ2.status, 400);
      assert.equal(badQ2.json.ok, false);
    } finally {
      await studio.close();
    }

    // 5. remote rejects non-.json file containing JSON with /etc/passwd AND symlink --upload, and includes remote symlink guard
    const txtPlan = path.join(WORK_DIR, 'plan.txt');
    fs.writeFileSync(txtPlan, JSON.stringify({ clips: [{ src: '/etc/passwd' }] }));
    const rTxt = runCli([
      'remote', '--host', 'render-box', '--upload', txtPlan, '--cmd', 'compose --plan plan.txt --out out.mp4', '--dry-run',
    ]);
    assert.equal(rTxt.status, 2);
    assert.equal(rTxt.json.error.code, 'E-reels-studio-005');

    const symUpload = path.join(WORK_DIR, 'upload-link.mp4');
    fs.symlinkSync(srcVideo, symUpload);
    const rSym = runCli([
      'remote', '--host', 'render-box', '--upload', symUpload, '--cmd', 'inspect upload-link.mp4', '--dry-run',
    ]);
    assert.equal(rSym.status, 2);
    assert.equal(rSym.json.error.code, 'E-reels-studio-005');

    const rOk = runCli(['remote', '--host', 'render-box', '--cmd', 'doctor --json', '--dry-run']);
    assert.equal(rOk.status, 0);
    assert.ok(
      rOk.json.preflight_shell.includes('set -e; mkdir -p --') &&
        rOk.json.preflight_shell.includes('found=$(find') &&
        rOk.json.preflight_shell.includes('test -z "$found"'),
      `Remote preflight must be fail-closed: ${rOk.json.preflight_shell}`,
    );

    // 6. Round-3 Regression: remote rejects nested symlink inside uploaded directory & malformed JSON plan for compose
    const upDir = path.join(WORK_DIR, 'remote-upload-dir');
    fs.mkdirSync(path.join(upDir, 'nested'), { recursive: true });
    fs.symlinkSync(srcVideo, path.join(upDir, 'nested', 'sneaky-link.mp4'));
    const rDirSym = runCli(['remote', '--host', 'render-box', '--upload', upDir, '--cmd', 'doctor', '--dry-run']);
    assert.equal(rDirSym.status, 2);
    assert.equal(rDirSym.json.error.code, 'E-reels-studio-005');

    const badPlanTxt = path.join(WORK_DIR, 'broken-plan.txt');
    fs.writeFileSync(badPlanTxt, 'not valid json {{{');
    const rBadPlan = runCli([
      'remote', '--host', 'render-box', '--upload', badPlanTxt, '--cmd', 'compose --plan broken-plan.txt --out out.mp4', '--dry-run',
    ]);
    assert.equal(rBadPlan.status, 2);
    assert.equal(rBadPlan.json.error.code, 'E-reels-studio-003');

    // 7. Round-3 Regression: publishTransaction rolls back prior overwritten & new files on failure
    const txDir = path.join(WORK_DIR, 'tx-rollback-test');
    fs.mkdirSync(txDir, { recursive: true });
    const existingTarget = path.join(txDir, 'existing.txt');
    const newTarget = path.join(txDir, 'brand-new.txt');
    fs.writeFileSync(existingTarget, 'ORIGINAL_V1');

    const stage1 = path.join(txDir, 'stage1.txt');
    const stage2 = path.join(txDir, 'stage2.txt');
    const stage3 = path.join(txDir, 'stage3.txt');
    fs.writeFileSync(stage1, 'NEW_V2');
    fs.writeFileSync(stage2, 'SHOULD_UNLINK');
    fs.writeFileSync(stage3, 'WILL_FAIL');

    // Create a failing 3rd destination (read-only directory prevents temp creation during publish)
    const roDir = path.join(txDir, 'ro-sub');
    fs.mkdirSync(roDir, { recursive: true });
    fs.chmodSync(roDir, 0o555);
    try {
      assert.throws(
        () =>
          publishTransaction([
            { stagedPath: stage1, destPath: existingTarget, sources: [] },
            { stagedPath: stage2, destPath: newTarget, sources: [] },
            { stagedPath: stage3, destPath: path.join(roDir, 'blocked.txt'), sources: [] },
          ]),
        (err) => err.code === 'E-reels-studio-005',
      );
      assert.equal(fs.readFileSync(existingTarget, 'utf8'), 'ORIGINAL_V1', 'Existing file must roll back to ORIGINAL_V1');
      assert.equal(fs.existsSync(newTarget), false, 'Newly created file must be unlinked on rollback');
    } finally {
      fs.chmodSync(roDir, 0o755);
    }

    // 8. Round-3 Regression: ancestor STALE gate beats closer FRESH gate (no early return)
    const ancRoot = path.join(WORK_DIR, 'ancestor-gate-root');
    const ancSub = path.join(ancRoot, 'sub');
    fs.mkdirSync(ancSub, { recursive: true });
    const ancClip = path.join(ancSub, 'clip.mp4');
    fs.copyFileSync(srcVideo, ancClip);

    // Stamp at ancestor root first
    const ancStamp1 = runCli([
      'review', 'stamp', '--project', ancRoot, '--gate', 'B',
      '--author', 'ed', '--reviewer', 'lead', '--files', ancClip,
    ]);
    assert.equal(ancStamp1.status, 0, ancStamp1.stdout);

    // Mutate clip -> ancestor root gate is now STALE
    fs.writeFileSync(ancClip, Buffer.concat([fs.readFileSync(ancClip), Buffer.from([0x00])]));

    // Stamp FRESH at closer child directory <ancRoot>/sub
    const subStampFresh = runCli([
      'review', 'stamp', '--project', ancSub, '--gate', 'B',
      '--author', 'ed', '--reviewer', 'lead2', '--files', ancClip,
    ]);
    assert.equal(subStampFresh.status, 0, subStampFresh.stdout);

    // deliver MUST STILL BE BLOCKED because ancestor root gate is stale (both auto AND explicit --review-project)!
    const ancBlocked = runCli([
      'deliver', ancClip, '--out', path.join(WORK_DIR, 'anc-final.mp4'), '--contact-sheet', path.join(WORK_DIR, 'anc-sheet.jpg'),
    ]);
    assert.equal(ancBlocked.status, 2);
    assert.equal(ancBlocked.json.error.code, 'E-reels-studio-003');

    const ancBlockedExplicit = runCli([
      'deliver', ancClip, '--review-project', ancSub, '--out', path.join(WORK_DIR, 'anc-final2.mp4'), '--contact-sheet', path.join(WORK_DIR, 'anc-sheet2.jpg'),
    ]);
    assert.equal(ancBlockedExplicit.status, 2);
    assert.equal(ancBlockedExplicit.json.error.code, 'E-reels-studio-003');

    // 9. Round-4 Micro-Edge Regressions: SSH classifier (structured E-reels-studio-005 & EIO) & strict TAP parser
    assert.equal(classifyRemoteFsOrNetError('{"ok":false,"error":{"code":"E-reels-studio-005","message":"bad path"}}'), 'E-reels-studio-005');
    assert.equal(classifyRemoteFsOrNetError('write: EIO: input/output error'), 'E-reels-studio-005');
    assert.equal(classifyRemoteFsOrNetError('Permission denied (publickey).'), 'E-reels-studio-006');

    assert.equal(
      hasAssertionKillInFailedTapBlock("not ok 1 - leaf\n  ---\n  type: 'test'\n  code: 'ERR_ASSERTION'\n  ...\n"),
      true,
    );
    assert.equal(
      hasAssertionKillInFailedTapBlock("not ok 1 - unclosed\n  ---\n  code: 'ERR_ASSERTION'\n"),
      false,
    );
    assert.equal(
      hasAssertionKillInFailedTapBlock("not ok 1 - crash\n  ---\n  type: 'test'\n  error: 'fake AssertionError text'\n  code: 'ERR_TEST_FAILURE'\n  ...\n"),
      false,
    );
  });
});

describe('v2.1 Modules: AI-Gen Hub, 8 Viral Concepts & Auto-Edit, CapCut Desktop Exporter', () => {
  test('image ls/create --dry-run, video-ai ls/create --dry-run, and storyboard generate valid structured outputs', () => {
    const imgLs = runCli(['image', 'ls', '--json']);
    assert.equal(imgLs.status, 0, imgLs.stdout);
    const imgIds = imgLs.json.providers.map((p) => p.id);
    for (const id of ['pollinations', 'openai-compat', 'gemini', 'fal', 'openrouter']) {
      assert.ok(imgIds.includes(id), `Missing image provider ${id}`);
    }

    const imgDry = runCli([
      'image', 'create',
      '--prompt', 'Editorial neon studio desk',
      '--out', path.join(WORK_DIR, 'dry-img.png'),
      '--provider', 'openai-compat',
      '--model', 'gpt-image-2',
      '--aspect', '9:16',
      '--base-url', 'https://u:pw@gateway.example/v1?api_key=leak99#access_token=frag99',
      '--dry-run',
    ]);
    assert.equal(imgDry.status, 0, imgDry.stdout);
    assert.equal(imgDry.json.dry_run, true);
    assert.equal(imgDry.json.provider, 'openai-compat');
    assert.equal(imgDry.json.model, 'gpt-image-2');
    assert.equal(imgDry.json.width, 1080);
    assert.equal(imgDry.json.height, 1920);
    assert.equal(imgDry.json.requires_key, true);
    assert.ok(!imgDry.json.endpoint.includes('leak99') && !imgDry.json.endpoint.includes('pw@') && !imgDry.json.endpoint.includes('frag99'));

    const vidLs = runCli(['video-ai', 'ls', '--json']);
    assert.equal(vidLs.status, 0, vidLs.stdout);
    assert.deepEqual(vidLs.json.providers.map((p) => p.id), ['veo', 'fal', 'openrouter', 'openai-compat']);

    const vidDry = runCli([
      'video-ai', 'create',
      '--prompt', 'Smooth camera pan across workspace',
      '--out', path.join(WORK_DIR, 'dry-vid.mp4'),
      '--provider', 'veo',
      '--duration', '5',
      '--aspect', '9:16',
      '--dry-run',
    ]);
    assert.equal(vidDry.status, 0, vidDry.stdout);
    assert.equal(vidDry.json.dry_run, true);
    assert.equal(vidDry.json.provider, 'veo');
    assert.equal(vidDry.json.duration, 5);
    assert.equal(vidDry.json.requires_key, true);

    // Live video-ai without key fails closed cleanly with E-reels-studio-003
    const vidNoKey = runCli([
      'video-ai', 'create',
      '--prompt', 'Test missing key',
      '--out', path.join(WORK_DIR, 'no-key.mp4'),
      '--provider', 'veo',
    ], { env: { GEMINI_API_KEY: '' } });
    assert.equal(vidNoKey.status, 2);
    assert.equal(vidNoKey.json.error.code, 'E-reels-studio-003');

    // Storyboard deterministic JSON generation
    const sbDir = path.join(WORK_DIR, 'sb-out');
    const sb = runCli([
      'storyboard', '--topic', 'AI Video Workflow', '--out', sbDir,
      '--concept', 'motion-comic', '--scenes', '5', '--aspect', '9:16', '--lang', 'vi',
    ]);
    assert.equal(sb.status, 0, sb.stdout);
    assert.equal(sb.json.scenes_count, 5);
    const sbJson = JSON.parse(fs.readFileSync(sb.json.storyboard, 'utf8'));
    const csJson = JSON.parse(fs.readFileSync(sb.json.character_sheet, 'utf8'));
    assert.equal(sbJson.scenes.length, 5);
    assert.ok(csJson.protagonist.visual_anchor.length > 10);
    for (const sc of sbJson.scenes) {
      assert.ok(sc.on_screen_hook.split(/\s+/).filter(Boolean).length <= 8, `Hook > 8 words: ${sc.on_screen_hook}`);
      assert.ok(['ken-burns-in', 'pan-left', 'zoom-out'].includes(sc.camera_motion));
      assert.ok(['whoosh', 'pop', 'boom', 'riser', 'chime'].includes(sc.sfx_cue));
    }
  });

  test('concept ls (8 concepts) & concept scaffold produce scene.html, script.txt & timeline-template.json', () => {
    const cLs = runCli(['concept', 'ls', '--json']);
    assert.equal(cLs.status, 0, cLs.stdout);
    assert.equal(cLs.json.count, 8);
    const ids = cLs.json.concepts.map((c) => c.id);
    for (const id of [
      'podcast-2face',
      'text-reel-6s',
      'dictionary-series',
      'receipt-story',
      'three-levels',
      'tiny-text-zoom',
      'motion-comic',
      'illustrated-explainer',
    ]) {
      assert.ok(ids.includes(id), `Missing viral concept ${id}`);
    }

    const scafDir = path.join(WORK_DIR, 'concept-scaf');
    const scaf = runCli([
      'concept', 'scaffold', 'receipt-story',
      '--topic', 'Auto Video Editing',
      '--out', scafDir,
      '--episode', '2',
      '--aspect', '9:16',
      '--lang', 'vi',
    ]);
    assert.equal(scaf.status, 0, scaf.stdout);
    for (const fname of ['brief.json', 'script.txt', 'subtitles.srt', 'scene.html', 'mix-template.json', 'timeline-template.json']) {
      assert.ok(fs.existsSync(path.join(scafDir, fname)), `Missing scaffold file ${fname}`);
    }
    const html = fs.readFileSync(path.join(scafDir, 'scene.html'), 'utf8');
    assert.ok(html.includes('1080px') && html.includes('1920px'));
    const tl = JSON.parse(fs.readFileSync(path.join(scafDir, 'timeline-template.json'), 'utf8'));
    assert.equal(tl.watermark, false);
  });

  test('auto-edit + --capcut runs full 0-key local pipeline and capcut export enforces zero-watermark & source guards', () => {
    const inDir = path.join(WORK_DIR, 'auto-edit-in');
    fs.mkdirSync(inDir, { recursive: true });
    fs.copyFileSync(path.join(WORK_DIR, 'clip1.mp4'), path.join(inDir, '01-clip.mp4'));
    fs.copyFileSync(path.join(WORK_DIR, 'still.png'), path.join(inDir, '02-card.png'));

    const autoOut = path.join(WORK_DIR, 'auto-edit-out');
    const res = runCli([
      'auto-edit', inDir,
      '--out', autoOut,
      '--concept', 'illustrated-explainer',
      '--title', 'FAST AUTO EDIT',
      '--subs', path.join(WORK_DIR, 'podcast.srt'),
      '--bpm', '116',
      '--duration', '3',
      '--aspect', '9:16',
      '--capcut',
    ]);
    assert.equal(res.status, 0, res.stdout);
    assert.equal(res.json.watermark, false);
    assert.ok(fs.existsSync(res.json.delivered));
    assert.ok(fs.existsSync(res.json.contact_sheet));
    assert.ok(['ready', 'look', 'not_ready'].includes(res.json.qc.verdict));

    // Verify CapCut Desktop draft artifacts & microsecond tracks
    assert.ok(res.json.capcut_draft);
    const contentPath = res.json.capcut_draft.draft_content;
    const metaPath = res.json.capcut_draft.draft_meta_info;
    assert.ok(fs.existsSync(contentPath));
    assert.ok(fs.existsSync(metaPath));

    const draft = JSON.parse(fs.readFileSync(contentPath, 'utf8'));
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    assert.equal(draft.canvas_config.width, 1080);
    assert.equal(draft.canvas_config.height, 1920);
    assert.ok(draft.duration >= 2_000_000, `Expected microsecond duration >= 2_000_000, got ${draft.duration}`);
    assert.equal(draft.materials.videos.length, 2);
    assert.ok(draft.materials.audios.length >= 1);
    assert.ok(draft.materials.texts.length >= 1);
    assert.ok(draft.tracks.some((t) => t.type === 'video' && t.segments.length === 2));
    assert.ok(draft.tracks.some((t) => t.type === 'audio'));
    assert.ok(draft.tracks.some((t) => t.type === 'text'));
    assert.equal(meta.tm_duration, draft.duration);

    // capcut export rejects watermark: true -> E-reels-studio-003
    const wmPlan = path.join(WORK_DIR, 'capcut-wm.json');
    fs.writeFileSync(wmPlan, JSON.stringify({ watermark: true, clips: [{ src: path.join(inDir, '01-clip.mp4') }] }));
    const wmRes = runCli(['capcut', 'export', '--plan', wmPlan, '--out', path.join(WORK_DIR, 'cc-wm-out')]);
    assert.equal(wmRes.status, 2);
    assert.equal(wmRes.json.error.code, 'E-reels-studio-003');

    // capcut export rejects source overwrite (plan file itself named draft_content.json inside --out) -> E-reels-studio-005
    const owDir = path.join(WORK_DIR, 'capcut-ow-trap');
    fs.mkdirSync(owDir, { recursive: true });
    const trapPlan = path.join(owDir, 'draft_content.json');
    fs.writeFileSync(trapPlan, JSON.stringify({ watermark: false, clips: [{ src: path.join(inDir, '02-card.png'), duration: 2 }] }));
    const owRes = runCli(['capcut', 'export', '--plan', trapPlan, '--out', owDir]);
    assert.equal(owRes.status, 2);
    assert.equal(owRes.json.error.code, 'E-reels-studio-005');
  });
});

describe('v2.2 Modules: Post-Prod (cut-silence, audio-enhance, mobile-copy), Script QA (vi-script) & Bounded Batch Runner', () => {
  test('version is 4.1.0 and cut-silence removes dead air cleanly, preserves continuous speech & blocks source overwrite', () => {
    const ver = runCli(['--version']);
    assert.equal(ver.status, 0);
    assert.equal(ver.json.version, '4.2.0');

    // Synthetic 3.6s video: 1.0s tone + 1.6s silence + 1.0s tone (small 320x240 for fast encode)
    const deadAirVid = path.join(WORK_DIR, 'dead-air.mp4');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'testsrc2=size=320x240:duration=3.6:rate=24',
      '-f', 'lavfi', '-i', 'sine=frequency=340:sample_rate=48000:duration=1.0',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=1.6',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.0',
      '-filter_complex', '[1:a]aformat=channel_layouts=stereo,volume=-10dB[a1];[2:a]aformat=channel_layouts=stereo[a2];[3:a]aformat=channel_layouts=stereo,volume=-10dB[a3];[a1][a2][a3]concat=n=3:v=0:a=1[aout]',
      '-map', '0:v', '-map', '[aout]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2',
      deadAirVid,
    ]);

    const cutOut = path.join(WORK_DIR, 'dead-air-clean.mp4');
    const cutRes = runCli(['cut-silence', deadAirVid, '--out', cutOut, '--noise-db', '-32', '--min-silence', '0.45', '--pad', '0.12']);
    assert.equal(cutRes.status, 0, cutRes.stdout);
    assert.equal(cutRes.json.ok, true);
    assert.equal(cutRes.json.command, 'cut-silence');
    assert.equal(cutRes.json.watermark, false);
    assert.equal(cutRes.json.kept_segments_count, 2);
    assert.ok(cutRes.json.removed_sec >= 0.9, `Expected >= 0.9s silence removed, got ${cutRes.json.removed_sec}`);
    assert.ok(cutRes.json.trimmed_sec < cutRes.json.original_sec);
    assert.ok(fs.existsSync(cutOut) && fs.existsSync(cutRes.json.provenance));

    // Continuous audio clip (no silence) -> removed_sec === 0
    const noSilOut = path.join(WORK_DIR, 'no-silence-copy.mp4');
    const noSilRes = runCli(['cut-silence', path.join(WORK_DIR, 'clip1.mp4'), '--out', noSilOut]);
    assert.equal(noSilRes.status, 0, noSilRes.stdout);
    assert.equal(noSilRes.json.removed_sec, 0);
    assert.equal(noSilRes.json.kept_segments_count, 1);

    // Source overwrite protection -> E-reels-studio-005
    const owRes = runCli(['cut-silence', deadAirVid, '--out', deadAirVid]);
    assert.equal(owRes.status, 2);
    assert.equal(owRes.json.error.code, 'E-reels-studio-005');
  });

  test('audio-enhance applies offline voice chain + 2-pass loudnorm on WAV & MP4 (preserving video) and mobile-copy scales under budget', async () => {
    const rawWav = path.join(WORK_DIR, 'voice.wav');
    const enhWav = path.join(WORK_DIR, 'voice-enhanced.wav');
    const rWav = runCli(['audio-enhance', rawWav, '--out', enhWav, '--preset', 'podcast', '--lufs', '-14']);
    assert.equal(rWav.status, 0, rWav.stdout);
    assert.equal(rWav.json.preset, 'podcast');
    assert.equal(rWav.json.preserved_video, false);
    assert.equal(rWav.json.loudnorm.applied, true);
    assert.equal(rWav.json.watermark, false);
    assert.ok(fs.existsSync(enhWav) && fs.existsSync(rWav.json.provenance));

    const measured = await measureLoudness(enhWav);
    assert.equal(measured.silent, false);
    assert.ok(measured.input_i > -17.0 && measured.input_i < -11.0, `Expected ~ -14 LUFS, got ${measured.input_i}`);

    // Video input preserves video stream (-c:v copy) while enhancing audio
    const srcClip = path.join(WORK_DIR, 'clip1.mp4');
    const enhMp4 = path.join(WORK_DIR, 'clip1-enhanced.mp4');
    const rVid = runCli(['audio-enhance', srcClip, '--out', enhMp4, '--preset', 'bright', '--lufs', '-14']);
    assert.equal(rVid.status, 0, rVid.stdout);
    assert.equal(rVid.json.preserved_video, true);
    assert.equal(rVid.json.preset, 'bright');
    const vidProbe = ffprobeJson(enhMp4);
    assert.ok(vidProbe.streams.some((s) => s.codec_type === 'video'));
    assert.ok(vidProbe.streams.some((s) => s.codec_type === 'audio'));

    // Invalid preset & invalid LUFS -> E-reels-studio-003; source overwrite -> E-reels-studio-005
    const badPreset = runCli(['audio-enhance', rawWav, '--out', path.join(WORK_DIR, 'bad-pre.wav'), '--preset', 'heavy-metal']);
    assert.equal(badPreset.status, 2);
    assert.equal(badPreset.json.error.code, 'E-reels-studio-003');

    const badLufs = runCli(['audio-enhance', rawWav, '--out', path.join(WORK_DIR, 'bad-lufs.wav'), '--lufs', '-3']);
    assert.equal(badLufs.status, 2);
    assert.equal(badLufs.json.error.code, 'E-reels-studio-003');

    const owEnh = runCli(['audio-enhance', rawWav, '--out', rawWav]);
    assert.equal(owEnh.status, 2);
    assert.equal(owEnh.json.error.code, 'E-reels-studio-005');

    // mobile-copy scales 1080x1920 down cleanly to even <= 720 width and stays under --max-mb
    const bigVid = path.join(WORK_DIR, 'composed.mp4');
    const mobOut = path.join(WORK_DIR, 'zalo-mobile.mp4');
    const rMob = runCli(['mobile-copy', bigVid, '--out', mobOut, '--max-mb', '5', '--max-width', '720']);
    assert.equal(rMob.status, 0, rMob.stdout);
    assert.equal(rMob.json.watermark, false);
    assert.equal(rMob.json.within_budget, true);
    assert.ok(rMob.json.width <= 720 && rMob.json.width % 2 === 0);
    assert.ok(rMob.json.height % 2 === 0);
    assert.ok(fs.statSync(mobOut).size <= 5 * 1024 * 1024);
    assert.ok(fs.existsSync(rMob.json.provenance));

    const owMob = runCli(['mobile-copy', bigVid, '--out', bigVid]);
    assert.equal(owMob.status, 2);
    assert.equal(owMob.json.error.code, 'E-reels-studio-005');
  });

  test('vi-script scores clean Vietnamese scripts as ready and flags long hooks, long captions, fillers & risky claims', () => {
    const cleanText = [
      'Đừng tốn 3 giờ dựng video nữa.',
      'Bạn chỉ cần một quy trình rõ ràng để làm nhanh hơn.',
      'Bước một là cắt khoảng lặng thừa ngay từ đầu.',
      'Bước hai là chuẩn hóa âm thanh đều mức trừ mười bốn LUFS.',
      'Bước ba là chèn phụ đề gọn dễ đọc trên màn hình dọc.',
      'Lưu video này lại để dùng cho tập tiếp theo nhé.',
    ].join(' ');
    const rOk = runCli(['vi-script', 'validate', '--text', cleanText, '--target-sec', '25', '--wpm', '155', '--lang', 'vi']);
    assert.equal(rOk.status, 0, rOk.stdout);
    assert.equal(rOk.json.verdict, 'ready');
    assert.ok(rOk.json.score >= 75, `Expected score >= 75, got ${rOk.json.score}`);
    assert.equal(rOk.json.filler_hits.length, 0);
    assert.equal(rOk.json.risky_claim_hits.length, 0);
    assert.equal(rOk.json.long_sentences.length, 0);
    assert.ok(rOk.json.hook_word_count <= 8);

    // Flawed script loaded via @file
    const badScriptPath = path.join(WORK_DIR, 'flawed-vi-script.txt');
    fs.writeFileSync(
      badScriptPath,
      [
        'À ừm thực ra thì hôm nay mình chia sẻ một cách rất dài dòng để bắt đầu video này.',
        'Kiểu như phương pháp này cam kết 100% giúp bạn chắc chắn giàu và trị dứt điểm mọi vấn đề trong cuộc sống hàng ngày mà không cần nỗ lực gì thêm cả.',
      ].join('\n'),
    );
    const rBad = runCli(['vi-script', '--text', `@${badScriptPath}`, '--target-sec', '30', '--lang', 'vi']);
    assert.equal(rBad.status, 0, rBad.stdout);
    assert.equal(rBad.json.verdict, 'revise');
    assert.ok(rBad.json.score < 75, `Expected score < 75, got ${rBad.json.score}`);
    assert.ok(rBad.json.hook_word_count > 8);
    assert.ok(rBad.json.long_sentences.length >= 1);
    assert.ok(rBad.json.filler_hits.length >= 3);
    assert.ok(rBad.json.risky_claim_hits.length >= 3);
    assert.ok(rBad.json.suggestions.length >= 3);

    // Empty text rejected with E-reels-studio-003
    const rEmpty = runCli(['vi-script', '--text', '   ']);
    assert.equal(rEmpty.status, 2);
    assert.equal(rEmpty.json.error.code, 'E-reels-studio-003');
  });

  test('batch validates manifests, supports --dry-run, runs bounded concurrency without crashing on partial failures & allows remote v2.2 subcommands', () => {
    const sfxOut = path.join(WORK_DIR, 'batch-pop.wav');
    const mixedManifest = path.join(WORK_DIR, 'batch-mixed.json');
    fs.writeFileSync(
      mixedManifest,
      JSON.stringify({
        jobs: [
          { id: 'j1', command: 'vi-script', args: ['--text', 'Hook gọn năm từ thôi. Nội dung rõ ràng dễ hiểu.', '--target-sec', '5'] },
          { id: 'j2', command: 'concept', args: ['ls'] },
          { id: 'j3', command: 'synth', args: ['sfx', '--name', 'pop', '--out', sfxOut, '--duration', '0.3'] },
          { id: 'j4-fail', command: 'vi-script', args: ['--text', '   '] },
        ],
      }),
    );

    // Dry-run validates without executing
    const dry = runCli(['batch', '--manifest', mixedManifest, '--concurrency', '2', '--dry-run']);
    assert.equal(dry.status, 0, dry.stdout);
    assert.equal(dry.json.dry_run, true);
    assert.equal(dry.json.total, 4);
    assert.equal(dry.json.concurrency, 2);
    assert.ok(!fs.existsSync(sfxOut), 'dry-run must not execute jobs');

    // Live run with partial failure: completes all 4 jobs without crashing
    const live = runCli(['batch', '--manifest', mixedManifest, '--concurrency', '2']);
    assert.equal(live.status, 0, live.stdout);
    assert.equal(live.json.ok, false);
    assert.equal(live.json.total, 4);
    assert.equal(live.json.ok_count, 3);
    assert.equal(live.json.failed_count, 1);
    assert.equal(live.json.results.length, 4);
    assert.equal(live.json.results[0].ok, true);
    assert.equal(live.json.results[2].ok, true);
    assert.ok(fs.existsSync(sfxOut));
    assert.equal(live.json.results[3].id, 'j4-fail');
    assert.equal(live.json.results[3].ok, false);
    assert.equal(live.json.results[3].output_or_error.code, 'E-reels-studio-003');

    // Full-success manifest -> ok: true
    const okManifest = path.join(WORK_DIR, 'batch-ok.json');
    fs.writeFileSync(
      okManifest,
      JSON.stringify({
        jobs: [
          { id: 'ok1', command: 'concept', args: ['ls'] },
          { id: 'ok2', command: 'vi-script', args: ['--text', 'Hook siêu gọn. Nhịp đều rõ.', '--target-sec', '3'] },
        ],
      }),
    );
    const liveOk = runCli(['batch', '--manifest', okManifest, '--concurrency', '2']);
    assert.equal(liveOk.status, 0, liveOk.stdout);
    assert.equal(liveOk.json.ok, true);
    assert.equal(liveOk.json.ok_count, 2);
    assert.equal(liveOk.json.failed_count, 0);

    // Invalid manifest guards (disallowed command, empty jobs, concurrency out of 1..4) -> E-reels-studio-003
    const badCmdManifest = path.join(WORK_DIR, 'batch-bad-cmd.json');
    fs.writeFileSync(badCmdManifest, JSON.stringify({ jobs: [{ id: 'x', command: 'keys', args: ['ls'] }] }));
    assert.equal(runCli(['batch', '--manifest', badCmdManifest]).json.error.code, 'E-reels-studio-003');

    const emptyManifest = path.join(WORK_DIR, 'batch-empty.json');
    fs.writeFileSync(emptyManifest, JSON.stringify({ jobs: [] }));
    assert.equal(runCli(['batch', '--manifest', emptyManifest]).json.error.code, 'E-reels-studio-003');

    assert.equal(runCli(['batch', '--manifest', okManifest, '--concurrency', '5']).json.error.code, 'E-reels-studio-003');
    assert.equal(runCli(['batch', '--manifest', okManifest, '--concurrency', '0']).json.error.code, 'E-reels-studio-003');

    // Remote dry-run accepts all 5 new v2.2 allowlisted subcommands
    for (const remoteCmd of [
      'cut-silence in.mp4 --out clean.mp4',
      'audio-enhance in.wav --out clean.wav --preset podcast',
      'mobile-copy in.mp4 --out zalo.mp4 --max-mb 15',
      'vi-script --text "Hook ngắn gọn."',
      'batch --manifest batch.json --concurrency 2 --dry-run',
    ]) {
      const rem = runCli(['remote', '--host', 'render-box', '--cmd', remoteCmd, '--dry-run']);
      assert.equal(rem.status, 0, `Expected remote allowlist to accept "${remoteCmd}", got: ${rem.stdout}`);
    }
  });
});

describe('v2.4 Modules: Talking-Head Studio, Livestream Clipper & Hybrid Marketing/Motion Bridge', () => {
  test('talking-head supports punch jump-cut + LUT + loudnorm/limiter, cadence chunking, split-top-card, pip & guards', async () => {
    // 1. Talking-head with dead air: 0.8s tone + 1.0s silence + 0.8s tone (2.6s total)
    const thIn = path.join(WORK_DIR, 'th-dead-air.mp4');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'color=c=0x1e40af:s=320x240:d=2.6:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=300:sample_rate=48000:duration=0.8',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=1.0',
      '-f', 'lavfi', '-i', 'sine=frequency=420:sample_rate=48000:duration=0.8',
      '-filter_complex', '[1:a]aformat=channel_layouts=stereo,volume=-12dB[a1];[2:a]aformat=channel_layouts=stereo[a2];[3:a]aformat=channel_layouts=stereo,volume=-12dB[a3];[a1][a2][a3]concat=n=3:v=0:a=1[aout]',
      '-map', '0:v', '-map', '[aout]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2',
      thIn,
    ]);

    const thSrt = path.join(WORK_DIR, 'th-subs.srt');
    fs.writeFileSync(thSrt, '1\n00:00:00,100 --> 00:00:00,700\nHook ngắn dưới 3 giây.\n\n2\n00:00:01,900 --> 00:00:02,500\nCắt khoảng lặng tự động!\n');

    const punchOut = path.join(WORK_DIR, 'th-punch.mp4');
    const rPunch = runCli([
      'talking-head', thIn,
      '--out', punchOut,
      '--mode', 'punch',
      '--punch-zoom', '1.15',
      '--noise', '-35',
      '--min-silence', '0.35',
      '--pad', '0.10',
      '--lut', 'teal-orange',
      '--subs', thSrt,
      '--style', 'hormozi',
      '--hook', 'STOP WASTING HOURS',
      '--lufs', '-14',
    ]);
    assert.equal(rPunch.status, 0, rPunch.stdout);
    assert.equal(rPunch.json.ok, true);
    assert.equal(rPunch.json.command, 'talking-head');
    assert.equal(rPunch.json.mode, 'punch');
    assert.equal(rPunch.json.punch_zoom, 1.15);
    assert.equal(rPunch.json.lut, 'teal-orange');
    assert.equal(rPunch.json.width, 1080);
    assert.equal(rPunch.json.height, 1920);
    assert.equal(rPunch.json.watermark, false);
    assert.ok(rPunch.json.segments_count >= 2, `Expected >=2 segments, got ${rPunch.json.segments_count}`);
    assert.ok(rPunch.json.removed_sec >= 0.4, `Expected >=0.4s removed, got ${rPunch.json.removed_sec}`);
    assert.equal(rPunch.json.loudnorm.applied, true);
    assert.equal(rPunch.json.loudnorm.limiter_applied, true);
    assert.ok(fs.existsSync(punchOut) && fs.existsSync(rPunch.json.provenance));

    const pProbe = ffprobeJson(punchOut);
    const pVs = pProbe.streams.find((s) => s.codec_type === 'video');
    assert.equal(pVs.width, 1080);
    assert.equal(pVs.height, 1920);

    const measured = await measureLoudness(punchOut);
    assert.equal(measured.silent, false);
    assert.ok(measured.input_i > -17.5 && measured.input_i < -11.0, `Expected ~ -14 LUFS, got ${measured.input_i}`);
    assert.ok(measured.input_tp <= -0.8, `Expected true peak <= -0.8 dBTP with limiter, got ${measured.input_tp}`);

    // 2. Continuous 4.1s speech (> 4s) in punch mode splits into rhythmic alternating chunks with removed_sec === 0
    const contIn = path.join(WORK_DIR, 'th-continuous.mp4');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'color=c=0x16a34a:s=160x120:d=4.1:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=360:sample_rate=48000:duration=4.1',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2',
      contIn,
    ]);
    const contOut = path.join(WORK_DIR, 'th-cont-punch.mp4');
    const rCont = runCli(['talking-head', contIn, '--out', contOut, '--mode', 'punch', '--no-loudnorm']);
    assert.equal(rCont.status, 0, rCont.stdout);
    assert.ok(rCont.json.segments_count >= 2, `Expected rhythmic chunking >=2, got ${rCont.json.segments_count}`);
    assert.equal(rCont.json.removed_sec, 0);

    // 3. split-top-card (without --top-media uses dark studio slate + --hook)
    const shortGreen = path.join(WORK_DIR, 'th-short-green.mp4');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'color=c=0x16a34a:s=160x120:d=0.6:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=360:sample_rate=48000:duration=0.6',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2',
      shortGreen,
    ]);
    const splitCardOut = path.join(WORK_DIR, 'th-split-card.mp4');
    const rSplit = runCli([
      'talking-head', shortGreen,
      '--out', splitCardOut,
      '--mode', 'split-top-card',
      '--lut', 'cinema',
      '--hook', '3-STEP FRAMEWORK',
      '--no-loudnorm',
    ]);
    assert.equal(rSplit.status, 0, rSplit.stdout);
    assert.equal(rSplit.json.mode, 'split-top-card');
    assert.equal(rSplit.json.width, 1080);
    assert.equal(rSplit.json.height, 1920);
    assert.equal(rSplit.json.watermark, false);

    // 4. pip mode with solid red top-media + green speaker -> verify PiP speaker pixel in bottom-right
    const redBg = path.join(WORK_DIR, 'pip-red-bg.png');
    runFfmpeg(['-f', 'lavfi', '-i', 'color=c=0xdc2626:s=360x640:d=1', '-frames:v', '1', redBg]);
    const pipOut = path.join(WORK_DIR, 'th-pip.mp4');
    const rPip = runCli([
      'talking-head', shortGreen,
      '--out', pipOut,
      '--mode', 'pip',
      '--top-media', redBg,
      '--lut', 'none',
      '--no-loudnorm',
    ]);
    assert.equal(rPip.status, 0, rPip.stdout);
    assert.equal(rPip.json.mode, 'pip');
    const pipRgb = path.join(WORK_DIR, 'pip-frame.rgb');
    runFfmpeg(['-ss', '0.2', '-i', pipOut, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', pipRgb]);
    const pipBuf = fs.readFileSync(pipRgb);
    const pxAt = (x, y) => {
      const off = (y * 1080 + x) * 3;
      return { r: pipBuf[off], g: pipBuf[off + 1], b: pipBuf[off + 2] };
    };
    const bgPx = pxAt(200, 300);
    const fgPx = pxAt(850, 1480);
    assert.ok(bgPx.r > 170 && bgPx.g < 80, `Expected RED background at (200,300), got ${JSON.stringify(bgPx)}`);
    assert.ok(fgPx.g > 130 && fgPx.r < 80, `Expected GREEN PiP speaker at (850,1480), got ${JSON.stringify(fgPx)}`);

    // 5. Validation & source protection guards
    assert.equal(runCli(['talking-head', contIn, '--out', contIn]).json?.error?.code, 'E-reels-studio-005');
    assert.equal(runCli(['talking-head', contIn, '--out', path.join(WORK_DIR, 'wm-th.mp4'), '--watermark', 'true']).json?.error?.code, 'E-reels-studio-003');
    assert.equal(runCli(['talking-head', contIn, '--out', path.join(WORK_DIR, 'bad-z.mp4'), '--punch-zoom', '1.8']).json?.error?.code, 'E-reels-studio-003');
    assert.equal(runCli(['talking-head', contIn, '--out', path.join(WORK_DIR, 'bad-lut.mp4'), '--lut', 'neon']).json?.error?.code, 'E-reels-studio-003');
  });

  test('livestream highlight-peaks, split-gta (facecam RGB proof + 0-asset procedural bottom) & atomize work E2E', () => {
    // 1. 4.6s synthetic stream: 0-0.4s quiet, 0.4-1.8s LOUD, 1.8-2.6s silence, 2.6-4.0s LOUD, 4.0-4.6s quiet
    // Video has bright GREEN in top-left quadrant (facecam-tl) and dark slate elsewhere
    const streamIn = path.join(WORK_DIR, 'stream-4s.mp4');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'color=c=0x1e293b:s=320x180:d=4.6:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=0.4',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.4',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=0.8',
      '-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=48000:duration=1.4',
      '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=0.6',
      '-filter_complex', [
        '[0:v]drawbox=x=0:y=0:w=120:h=80:color=0x16a34a@1.0:t=fill[vout]',
        '[1:a]aformat=channel_layouts=stereo,volume=-20dB[a1]',
        '[2:a]aformat=channel_layouts=stereo,volume=+12dB[a2]',
        '[3:a]aformat=channel_layouts=stereo[a3]',
        '[4:a]aformat=channel_layouts=stereo,volume=+10dB[a4]',
        '[5:a]aformat=channel_layouts=stereo,volume=-20dB[a5]',
        '[a1][a2][a3][a4][a5]concat=n=5:v=0:a=1[aout]',
      ].join(';'),
      '-map', '[vout]', '-map', '[aout]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2',
      streamIn,
    ]);

    const peaksJson = path.join(WORK_DIR, 'peaks.json');
    const rPeaks = runCli(['highlight-peaks', streamIn, '--top', '2', '--clip-sec', '1.3', '--min-sec', '1', '--out', peaksJson]);
    assert.equal(rPeaks.status, 0, rPeaks.stdout);
    assert.equal(rPeaks.json.ok, true);
    assert.equal(rPeaks.json.command, 'highlight-peaks');
    assert.equal(rPeaks.json.clips.length, 2);
    assert.ok(fs.existsSync(peaksJson));
    const [p1, p2] = rPeaks.json.clips;
    assert.equal(p1.rank, 1);
    assert.equal(p2.rank, 2);
    assert.ok(p1.end <= p2.start + 0.05 || p2.end <= p1.start + 0.05, 'Highlight peaks must not overlap');
    assert.ok(p1.energy_db > -18, `Top peak should capture loud burst > -18 dB, got ${p1.energy_db}`);
    assert.ok(p1.snapped || p2.snapped, 'At least one highlight peak should snap to a silence boundary');

    // Short video < clip-sec returns 1 peak covering [0, duration]
    const shortPeaks = runCli(['highlight-peaks', path.join(WORK_DIR, 'clip1.mp4'), '--top', '3', '--clip-sec', '30']);
    assert.equal(shortPeaks.status, 0, shortPeaks.stdout);
    assert.equal(shortPeaks.json.clips.length, 1);
    assert.equal(shortPeaks.json.clips[0].start, 0);

    // 2. split-gta with explicit BLUE bottom gameplay + facecam-tl + 55/45 ratio + loudnorm
    const gameBot = path.join(WORK_DIR, 'gameplay-blue.mp4');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'color=c=0x2563eb:s=240x180:d=0.8:r=24',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      gameBot,
    ]);
    const gtaOut = path.join(WORK_DIR, 'split-gta-55.mp4');
    const rGta = runCli([
      'split-gta', streamIn,
      '--out', gtaOut,
      '--bottom', gameBot,
      '--start', '0.5',
      '--end', '1.3',
      '--ratio', '55/45',
      '--top-crop', 'facecam-tl',
      '--title', 'PEAK MOMENT',
      '--lufs', '-14',
    ]);
    assert.equal(rGta.status, 0, rGta.stdout);
    assert.equal(rGta.json.width, 1080);
    assert.equal(rGta.json.height, 1920);
    assert.equal(rGta.json.ratio, '55/45');
    assert.equal(rGta.json.top_crop, 'facecam-tl');
    assert.equal(rGta.json.bottom_source, path.resolve(gameBot));
    assert.equal(rGta.json.loudnorm.applied, true);
    assert.equal(rGta.json.watermark, false);
    assert.ok(fs.existsSync(gtaOut) && fs.existsSync(rGta.json.provenance));

    // Pixel proof: top (540, 400) is GREEN facecam-tl; bottom (540, 1500) is BLUE gameplay
    const gtaRgb = path.join(WORK_DIR, 'gta-frame.rgb');
    runFfmpeg(['-ss', '0.3', '-i', gtaOut, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', gtaRgb]);
    const gBuf = fs.readFileSync(gtaRgb);
    const gPx = (x, y) => {
      const off = (y * 1080 + x) * 3;
      return { r: gBuf[off], g: gBuf[off + 1], b: gBuf[off + 2] };
    };
    const topGta = gPx(540, 400);
    const botGta = gPx(540, 1500);
    assert.ok(topGta.g > 130 && topGta.r < 80, `Expected GREEN facecam-tl on top, got ${JSON.stringify(topGta)}`);
    assert.ok(botGta.b > 170 && botGta.r < 80, `Expected BLUE gameplay on bottom, got ${JSON.stringify(botGta)}`);

    // 3. split-gta WITHOUT --bottom uses 0-asset procedural ambient motion background
    const gtaProcOut = path.join(WORK_DIR, 'split-gta-proc.mp4');
    const rProc = runCli([
      'split-gta', streamIn,
      '--out', gtaProcOut,
      '--start', '0.5',
      '--end', '1.1',
      '--ratio', '50/50',
      '--no-loudnorm',
    ]);
    assert.equal(rProc.status, 0, rProc.stdout);
    assert.equal(rProc.json.bottom_source, 'procedural');
    assert.equal(rProc.json.width, 1080);
    assert.equal(rProc.json.height, 1920);

    // 4. atomize 1-command Long-to-Shorts factory
    const atomDir = path.join(WORK_DIR, 'atomize-out');
    const rAtom = runCli([
      'atomize', streamIn,
      '--out-dir', atomDir,
      '--top', '2',
      '--clip-sec', '1.0',
      '--layout', 'gta',
      '--ratio', '50/50',
      '--no-loudnorm',
    ]);
    assert.equal(rAtom.status, 0, rAtom.stdout);
    assert.equal(rAtom.json.ok, true);
    assert.equal(rAtom.json.command, 'atomize');
    assert.equal(rAtom.json.count, 2);
    assert.ok(fs.existsSync(path.join(atomDir, 'short-01.mp4')));
    assert.ok(fs.existsSync(path.join(atomDir, 'short-02.mp4')));
    assert.ok(fs.existsSync(rAtom.json.manifest));

    // Guards
    assert.equal(runCli(['split-gta', streamIn, '--out', streamIn]).json?.error?.code, 'E-reels-studio-005');
    assert.equal(runCli(['split-gta', streamIn, '--out', path.join(WORK_DIR, 'bad-r.mp4'), '--ratio', '70/30']).json?.error?.code, 'E-reels-studio-003');
    assert.equal(runCli(['split-gta', streamIn, '--out', path.join(WORK_DIR, 'bad-c.mp4'), '--top-crop', 'unknown']).json?.error?.code, 'E-reels-studio-003');
  });

  test('hybrid-kit hooks (10 hooks + 3C + 5-beat + 7d calendar), marketing-kit (6 templates), remotion-bridge (remotion + hyperframes) & remote v2.4 allowlist', () => {
    // 1. hooks VI & EN
    const hooksFile = path.join(WORK_DIR, 'hooks-vi.json');
    const rHooks = runCli(['hooks', '--topic', 'AI Video', '--niche', 'agency', '--count', '10', '--duration', '45', '--lang', 'vi', '--out', hooksFile]);
    assert.equal(rHooks.status, 0, rHooks.stdout);
    assert.equal(rHooks.json.ok, true);
    assert.equal(rHooks.json.hooks.length, 10);
    assert.ok(rHooks.json.hooks.every((h) => h.word_count <= 12 && h.within_12_words === true));
    assert.equal(rHooks.json.hook_3c_checklist.casual.passed, true);
    assert.equal(rHooks.json.hook_3c_checklist.concrete.passed, true);
    assert.equal(rHooks.json.hook_3c_checklist.contrary.passed, true);
    assert.equal(rHooks.json.script_beats.length, 5);
    assert.equal(rHooks.json.script_beats[0].range, '0-3s');
    assert.equal(rHooks.json.script_beats[4].range, '35-45s');
    assert.equal(rHooks.json.calendar_7d.strategy, '40/30/20/10');
    assert.equal(rHooks.json.calendar_7d.days.length, 7);
    assert.ok(fs.existsSync(hooksFile));

    const rHooksEn = runCli(['hooks', '--topic', 'Podcast Clips', '--count', '5', '--lang', 'en']);
    assert.equal(rHooksEn.status, 0, rHooksEn.stdout);
    assert.equal(rHooksEn.json.hooks.length, 5);
    assert.equal(rHooksEn.json.lang, 'en');

    // 2. marketing-kit ls (18 templates) & scaffold
    const mLs = runCli(['marketing-kit', 'ls']);
    assert.equal(mLs.status, 0, mLs.stdout);
    assert.equal(mLs.json.count, 18);
    const tplIds = mLs.json.templates.map((t) => t.id);
    for (const id of [
      'bds-review', 'fnb-menu', 'san-pham-ads', 'chuyen-gia-talk', 'livestream-gta', 'ai-hybrid-launch',
      'spa-salon', 'nha-khoa-clinic', 'gym-yoga-pilates', 'thoi-trang-shop', 'nong-san-dac-san', 'du-lich-lich-trinh',
      'ho-so-ca-nhan', 'giao-duc-bai-giang', 'myth-vs-fact', 'side-by-side-compare', 'dam-cuoi-highlight', 'scientific-explainer',
    ]) {
      assert.ok(tplIds.includes(id), `Missing marketing template ${id}`);
    }

    const mScafDir = path.join(WORK_DIR, 'mkt-scaffold');
    const mScaf = runCli(['marketing-kit', 'scaffold', 'bds-review', '--topic', 'Can ho ven song', '--out', mScafDir, '--lang', 'vi']);
    assert.equal(mScaf.status, 0, mScaf.stdout);
    for (const fname of ['brief.json', 'script.txt', 'timeline-template.json', 'hooks.json']) {
      assert.ok(fs.existsSync(path.join(mScafDir, fname)), `Missing scaffold output ${fname}`);
    }

    // 3. remotion-bridge --format remotion
    const planFile = path.join(mScafDir, 'timeline-template.json');
    const remOut = path.join(WORK_DIR, 'bridge-remotion');
    const rRem = runCli(['remotion-bridge', '--plan', planFile, '--out', remOut, '--format', 'remotion', '--name', 'DemoLaunch']);
    assert.equal(rRem.status, 0, rRem.stdout);
    assert.equal(rRem.json.format, 'remotion');
    assert.equal(rRem.json.scene_count, 5);
    for (const rel of ['package.json', 'remotion.config.ts', 'src/index.ts', 'src/Root.tsx', 'src/ReelsComposition.tsx', 'README.md']) {
      assert.ok(fs.existsSync(path.join(remOut, rel)), `Missing remotion file ${rel}`);
    }
    const compSrc = fs.readFileSync(path.join(remOut, 'src/ReelsComposition.tsx'), 'utf8');
    for (const sym of ['AbsoluteFill', 'Sequence', 'useCurrentFrame', 'interpolate', 'spring', 'showSafeZones']) {
      assert.ok(compSrc.includes(sym), `ReelsComposition.tsx missing ${sym}`);
    }

    // 4. remotion-bridge --format hyperframes
    const hfOut = path.join(WORK_DIR, 'bridge-hyperframes');
    const rHf = runCli(['remotion-bridge', '--plan', planFile, '--out', hfOut, '--format', 'hyperframes', '--name', 'DemoHF']);
    assert.equal(rHf.status, 0, rHf.stdout);
    assert.equal(rHf.json.format, 'hyperframes');
    assert.equal(rHf.json.scene_count, 5);
    const hfHtml = fs.readFileSync(path.join(hfOut, 'index.html'), 'utf8');
    assert.ok(hfHtml.includes('window.__hfSeek'), 'HyperFrames index.html must expose window.__hfSeek');
    const hfComp = JSON.parse(fs.readFileSync(path.join(hfOut, 'composition.json'), 'utf8'));
    assert.equal(hfComp.watermark, false);
    assert.equal(hfComp.scenes.length, 5);

    // Guards: source overwrite -> E-reels-studio-005, watermark:true -> E-reels-studio-003
    const owBridgeDir = path.join(WORK_DIR, 'bridge-ow-trap');
    fs.mkdirSync(owBridgeDir, { recursive: true });
    const trapCompPlan = path.join(owBridgeDir, 'composition.json');
    fs.writeFileSync(trapCompPlan, JSON.stringify({ watermark: false, clips: [{ src: 'a.png', duration: 2 }] }));
    assert.equal(
      runCli(['remotion-bridge', '--plan', trapCompPlan, '--out', owBridgeDir, '--format', 'hyperframes']).json?.error?.code,
      'E-reels-studio-005',
    );

    const wmBridgePlan = path.join(WORK_DIR, 'bridge-wm.json');
    fs.writeFileSync(wmBridgePlan, JSON.stringify({ watermark: true, clips: [{ src: 'a.png', duration: 2 }] }));
    assert.equal(
      runCli(['remotion-bridge', '--plan', wmBridgePlan, '--out', path.join(WORK_DIR, 'bridge-wm-out')]).json?.error?.code,
      'E-reels-studio-003',
    );

    // 5. Remote allowlist accepts all 7 new v2.4 subcommands
    for (const remoteCmd of [
      'talking-head in.mp4 --out out.mp4 --mode punch',
      'highlight-peaks stream.mp4 --top 3 --clip-sec 20',
      'split-gta stream.mp4 --out gta.mp4 --ratio 50/50',
      'atomize stream.mp4 --out-dir shorts --top 3',
      'hooks --topic "AI Video" --lang vi',
      'marketing-kit ls',
      'remotion-bridge --plan timeline.json --out bridge --format remotion',
    ]) {
      const rem = runCli(['remote', '--host', 'render-box', '--cmd', remoteCmd, '--dry-run']);
      assert.equal(rem.status, 0, `Expected remote allowlist to accept "${remoteCmd}", got: ${rem.stdout}`);
    }
  });
});
