// Reels Studio v4.1 — Code-Cinema, fframes SVG High-Speed Engine, Code-Cards & Viral FFmpeg Test Suite
// Real FFmpeg / FFprobe / rsvg-convert verification (0 mocks, 0 stubs)

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createKernel } from '../engine/core/kernel.mjs';
import { sha256File } from '../engine/core/paths.mjs';
import { computeCodeMorphPlan, resolveTranscriptAnchors } from '../engine/modules/code-cinema.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');

let WORK_DIR = '';
let SAMPLE_WAV = '';
let CLIP_A = '';
let CLIP_B = '';
let CLIP_C = '';

function runCli(args, opts = {}) {
  const res = spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    input: opts.input,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
    timeout: opts.timeout || 120_000,
  });
  let json = null;
  const trimmed = (res.stdout || '').trim();
  if (trimmed) {
    const lastLine = trimmed.split('\n').pop();
    try {
      json = JSON.parse(lastLine);
    } catch {
      try {
        json = JSON.parse(trimmed);
      } catch {
        json = null;
      }
    }
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

function probeFile(filePath) {
  const res = spawnSync(
    'ffprobe',
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { encoding: 'utf8' },
  );
  assert.equal(res.status, 0, `ffprobe failed on ${filePath}: ${res.stderr}`);
  return JSON.parse(res.stdout);
}

before(() => {
  WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v41-code-cinema-'));
  SAMPLE_WAV = path.join(WORK_DIR, 'voice-sample.wav');
  CLIP_A = path.join(WORK_DIR, 'clip-a.mp4');
  CLIP_B = path.join(WORK_DIR, 'clip-b.mp4');
  CLIP_C = path.join(WORK_DIR, 'clip-c.mp4');

  const mkWav = spawnSync(
    'ffmpeg',
    ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.1', '-ar', '48000', '-ac', '1', SAMPLE_WAV],
    { encoding: 'utf8' },
  );
  assert.equal(mkWav.status, 0, mkWav.stderr);

  for (const [dest, srcFilter, freq] of [
    [CLIP_A, 'testsrc=size=320x180:rate=15:duration=1.0', 330],
    [CLIP_B, 'testsrc2=size=320x180:rate=15:duration=1.0', 520],
    [CLIP_C, 'color=c=#1e293b:size=320x180:rate=15:duration=1.0', 660],
  ]) {
    const mk = spawnSync(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', srcFilter,
        '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=1.0`,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast',
        '-c:a', 'aac', '-ar', '48000', '-ac', '2',
        dest,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(mk.status, 0, mk.stderr);
  }
});

after(() => {
  if (WORK_DIR && fs.existsSync(WORK_DIR)) {
    fs.rmSync(WORK_DIR, { recursive: true, force: true });
  }
});

describe('Reels Studio v4.1 — Code-Cinema, fframes SVG, Code-Cards & Viral FFmpeg', () => {
  test('1. Kernel, NOTICE MIT/BSD attribution, 0 runtime deps, SKILL.md <= 4096B, 0 Han chars & MCP stdio', async () => {
    const kernel = await createKernel();
    const rec = kernel.plugins.find((p) => p.name === 'code-cinema');
    assert.ok(rec, 'code-cinema plugin must be registered');
    assert.equal(rec.status, 'active');

    for (const cmd of ['fframes', 'code-video', 'code-card', 'ffmpeg-viral']) {
      assert.ok(kernel.commands.has(cmd), `Missing CLI command: ${cmd}`);
    }
    const mcpNames = new Set(kernel.mcpTools.map((t) => t.name));
    for (const tool of ['reels_fframes', 'reels_code_video', 'reels_code_card', 'reels_ffmpeg_viral']) {
      assert.ok(mcpNames.has(tool), `Missing MCP tool: ${tool}`);
    }

    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(Object.keys(pkg.dependencies || {}).length, 0, 'package.json must have 0 runtime dependencies');

    const skillPath = path.join(REPO_ROOT, 'skills', 'reels-studio', 'SKILL.md');
    const skillSize = fs.statSync(skillPath).size;
    assert.ok(skillSize > 0 && skillSize <= 4096, `SKILL.md must be <= 4096 bytes, got ${skillSize}`);

    const notice = fs.readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    for (const dep of ['Three.js', 'Rough.js', 'MapLibre GL JS', 'MIT License']) {
      assert.ok(notice.includes(dep), `NOTICE missing attribution for ${dep}`);
    }
    const forbiddenLicenseRe = /\b(A?GPL|LGPL|SSPL)\b/i;
    assert.equal(forbiddenLicenseRe.test(notice), false, 'NOTICE must not contain restricted license tokens');

    const cjkRe = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
    for (const rel of [
      'engine/modules/code-cinema.mjs',
      'skills/reels-studio/SKILL.md',
      'tests/v41-code-cinema-fframes.test.mjs',
    ]) {
      const txt = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      assert.equal(cjkRe.test(txt), false, `Unexpected Han character found in ${rel}`);
    }

    // Exercise MCP tools over stdio JSON-RPC
    const mcpReqs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', clientInfo: { name: 'v41-cc', version: '1.0' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'reels_fframes', arguments: { action: 'presets' } } },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'reels_code_card', arguments: { action: 'ls' } } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'reels_ffmpeg_viral', arguments: { action: 'ls' } } },
    ];
    const mcp = runCli(['mcp', 'serve'], { input: `${mcpReqs.map((r) => JSON.stringify(r)).join('\n')}\n` });
    assert.equal(mcp.status, 0, mcp.stderr);
    const lines = mcp.stdout.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(JSON.parse(lines[1].result.content[0].text).presets_count, 4);
    assert.equal(JSON.parse(lines[2].result.content[0].text).templates_count, 6);
    assert.equal(JSON.parse(lines[3].result.content[0].text).presets_count, 12);
  });

  test('2. reels fframes init & render: dual Rust Cargo+svgr! scaffold + 0-Chromium audio-reactive SVG->MP4 for all 4 presets', () => {
    const projDir = path.join(WORK_DIR, 'fframes-signal');
    const initRes = runCli([
      'fframes', 'init', projDir,
      '--preset', 'signal-lab',
      '--aspect', '16:9',
      '--fps', '12',
      '--duration', '1.0',
      '--title', 'Optical Telemetry',
    ]);
    assert.equal(initRes.status, 0, initRes.stderr);
    assert.equal(initRes.json.ok, true);

    const cargoTxt = fs.readFileSync(path.join(projDir, 'Cargo.toml'), 'utf8');
    const mainRsTxt = fs.readFileSync(path.join(projDir, 'src', 'main.rs'), 'utf8');
    const framesMjsTxt = fs.readFileSync(path.join(projDir, 'frames.mjs'), 'utf8');
    assert.ok(cargoTxt.includes('fframes ='));
    assert.ok(mainRsTxt.includes('impl Video'));
    assert.ok(mainRsTxt.includes('fframes::svgr!'));
    assert.ok(mainRsTxt.includes('fframes::timeline!'));
    assert.ok(mainRsTxt.includes('AudioMap'));
    assert.ok(framesMjsTxt.includes('export function renderFrame'));

    const outMp4 = path.join(WORK_DIR, 'fframes-signal-out.mp4');
    const renderRes = runCli([
      'fframes', 'render', projDir,
      '--allow-code',
      '--audio', SAMPLE_WAV,
      '--width', '640',
      '--height', '360',
      '--fps', '12',
      '--duration', '1.0',
      '--workers', '4',
      '--out', outMp4,
    ]);
    assert.equal(renderRes.status, 0, renderRes.stderr);
    assert.equal(renderRes.json.ok, true);
    assert.equal(renderRes.json.zero_chromium, true);
    assert.equal(renderRes.json.audio_reactive, true);
    assert.ok(renderRes.json.audio_rms_peak > 0.05, 'Expected decoded PCM audioRms peak > 0.05');
    assert.ok(renderRes.json.audio_rms_samples.some((v) => v > 0));

    const probe = probeFile(outMp4);
    const vStream = probe.streams.find((s) => s.codec_type === 'video');
    const aStream = probe.streams.find((s) => s.codec_type === 'audio');
    assert.ok(vStream && vStream.width === 640 && vStream.height === 360);
    assert.ok(aStream && aStream.codec_name === 'aac');

    // Render remaining 3 built-in presets (magic-code, visualize-value, kinetic-keynote) in 9:16
    for (const preset of ['magic-code', 'visualize-value', 'kinetic-keynote']) {
      const pOut = path.join(WORK_DIR, `fframes-${preset}.mp4`);
      const pRes = runCli([
        'fframes', 'render',
        '--preset', preset,
        '--aspect', '9:16',
        '--width', '360',
        '--height', '640',
        '--fps', '10',
        '--duration', '0.5',
        '--out', pOut,
      ]);
      assert.equal(pRes.status, 0, `${preset} failed: ${pRes.stderr}`);
      const pp = probeFile(pOut);
      const pv = pp.streams.find((s) => s.codec_type === 'video');
      assert.equal(pv.width, 360);
      assert.equal(pv.height, 640);
    }

    // Source overwrite protection
    const owRes = runCli(['fframes', 'render', projDir, '--audio', SAMPLE_WAV, '--out', SAMPLE_WAV]);
    assert.equal(owRes.status, 2);
    assert.equal(owRes.json?.error?.code, 'E-reels-studio-005');
  });

  test('3. reels code-video morph-plan, deterministic init, word-level cue anchoring & non-destructive overrides render', () => {
    const beforeCode = `function fetchUser(id) {\n  return db.query(id);\n}`;
    const afterCode = `export async function fetchUser(id, cache) {\n  const hit = await cache.get(id);\n  return hit ?? db.query(id);\n}`;

    const morphOut = path.join(WORK_DIR, 'morph-plan.json');
    const mpRes = runCli([
      'code-video', 'morph-plan',
      '--before', beforeCode,
      '--after', afterCode,
      '--lang', 'ts',
      '--out', morphOut,
    ]);
    assert.equal(mpRes.status, 0, mpRes.stderr);
    assert.equal(mpRes.json.ok, true);
    assert.ok(mpRes.json.summary.matched_tokens >= 6);
    assert.ok(mpRes.json.summary.moved_tokens >= 2);
    assert.ok(mpRes.json.summary.enter_tokens >= 5);
    assert.ok(fs.existsSync(morphOut));

    // Direct unit check on computeCodeMorphPlan + resolveTranscriptAnchors
    const directPlan = computeCodeMorphPlan('const a = 1;', 'const b = ref(1);');
    assert.ok(directPlan.moves.some((m) => m.text === 'const' && m.action === 'stay'));
    assert.ok(directPlan.moves.some((m) => m.text === '1' && m.action === 'move'));
    assert.ok(directPlan.exits.some((x) => x.text === 'a'));
    assert.ok(directPlan.enters.some((e) => e.text === 'ref'));

    const resolved = resolveTranscriptAnchors(
      [{ id: 'm1', event: 'morph', anchor_phrase: 'biến hình token', fallback_sec: 2.0 }],
      {
        segments: [
          {
            start: 0.0,
            end: 1.5,
            words: [
              { word: 'Bắt', start: 0.05, end: 0.2 },
              { word: 'đầu', start: 0.21, end: 0.35 },
              { word: 'biến', start: 0.42, end: 0.58 },
              { word: 'hình', start: 0.59, end: 0.75 },
              { word: 'token', start: 0.76, end: 0.98 },
            ],
          },
        ],
      },
      4.0,
    );
    assert.equal(resolved[0].matched, true);
    assert.equal(resolved[0].resolved_sec, 0.42);

    // Full code-video project init + render with overrides & transcript
    const filmDir = path.join(WORK_DIR, 'code-video-proj');
    const initRes = runCli(['code-video', 'init', filmDir, '--aspect', '16:9', '--duration', '1.0']);
    assert.equal(initRes.status, 0, initRes.stderr);
    for (const f of ['film.html', 'overrides.json', 'MOTION.md', 'anchors.json', 'morph.json']) {
      assert.ok(fs.existsSync(path.join(filmDir, f)), `Missing initialized file ${f}`);
    }
    const filmHtmlPath = path.join(filmDir, 'film.html');
    const hashBefore = sha256File(filmHtmlPath);

    const customOverridesPath = path.join(WORK_DIR, 'custom-overrides.json');
    fs.writeFileSync(
      customOverridesPath,
      JSON.stringify([
        { at: '#headline', text: 'Overridden Title Without Touching HTML', style: { color: '#10B981' }, t: [12, 0], s: 1.02 },
        { fade: [0.15, 0.15] },
      ]),
    );

    const asrPath = path.join(WORK_DIR, 'asr.json');
    fs.writeFileSync(
      asrPath,
      JSON.stringify({
        segments: [
          {
            start: 0.0,
            end: 1.0,
            words: [
              { word: 'Ngay', start: 0.05, end: 0.2 },
              { word: 'lúc', start: 0.2, end: 0.34 },
              { word: 'biến', start: 0.36, end: 0.5 },
              { word: 'hình', start: 0.5, end: 0.65 },
              { word: 'token', start: 0.65, end: 0.85 },
            ],
          },
        ],
      }),
    );

    const filmMp4 = path.join(WORK_DIR, 'code-video-rendered.mp4');
    const renderRes = runCli([
      'code-video', 'render', filmDir,
      '--overrides', customOverridesPath,
      '--transcript', asrPath,
      '--audio', SAMPLE_WAV,
      '--width', '640',
      '--height', '360',
      '--fps', '10',
      '--duration', '1.0',
      '--out', filmMp4,
    ]);
    assert.equal(renderRes.status, 0, renderRes.stderr);
    assert.equal(renderRes.json.source_untouched, true);
    assert.equal(sha256File(filmHtmlPath), hashBefore, 'film.html must remain byte-for-byte untouched');
    const morphCue = renderRes.json.resolved_anchors.find((a) => a.event === 'morph');
    assert.equal(morphCue.matched, true);
    assert.equal(morphCue.resolved_sec, 0.36);

    const probe = probeFile(filmMp4);
    assert.ok(probe.streams.some((s) => s.codec_type === 'video' && s.width === 640));
    assert.ok(probe.streams.some((s) => s.codec_type === 'audio'));
  });

  test('4. reels code-card render: all 6 templates (including 4 visualize-value variants, XML escaping & 1080x1350 x-carousel)', () => {
    const singleTemplates = [
      ['code-snap', ['--code', 'const ok = a < b && c > d ? "safe" : \'escaped\';', '--lang', 'ts']],
      ['visualize-value', ['--variant', 'signal-vs-noise']],
      ['visualize-value', ['--variant', 'compound-loop']],
      ['visualize-value', ['--variant', 'leverage-split']],
      ['visualize-value', ['--variant', 'monolith-vs-modular']],
      ['bento-grid', ['--title', '30x Vector Speed']],
      ['git-diff', []],
      ['arch-flow', []],
    ];

    let idx = 0;
    for (const [tpl, extra] of singleTemplates) {
      const outPng = path.join(WORK_DIR, `card-${idx++}-${tpl}.png`);
      const res = runCli(['code-card', 'render', tpl, ...extra, '--out', outPng]);
      assert.equal(res.status, 0, `code-card ${tpl} failed: ${res.stderr}`);
      assert.equal(res.json.ok, true);
      assert.equal(res.json.zero_chromium, true);
      const buf = fs.readFileSync(outPng);
      assert.equal(buf.subarray(0, 4).toString('hex'), '89504e47', 'Must be a valid PNG file');
      const p = probeFile(outPng);
      assert.equal(p.streams[0].width, 1600);
      assert.equal(p.streams[0].height, 1000);
    }

    // 6th template: x-carousel (4 slides at 1080x1350 4:5)
    const carouselDir = path.join(WORK_DIR, 'x-carousel-deck');
    const carRes = runCli(['code-card', 'render', 'x-carousel', '--out-dir', carouselDir]);
    assert.equal(carRes.status, 0, carRes.stderr);
    assert.equal(carRes.json.slides_count, 4);
    assert.equal(carRes.json.width, 1080);
    assert.equal(carRes.json.height, 1350);
    for (const slidePath of carRes.json.files) {
      assert.ok(fs.existsSync(slidePath));
      const p = probeFile(slidePath);
      assert.equal(p.streams[0].width, 1080);
      assert.equal(p.streams[0].height, 1350);
    }
  });

  test('5. reels ffmpeg-viral apply (all key filtergraphs + split-wipe-ab) & xfade-chain (custom-iris + acrossfade sync)', () => {
    const presetsToVerify = [
      ['screen-studio-zoom', ['--params', JSON.stringify({ zoom: 1.5, focus_x: 0.65, focus_y: 0.4 })]],
      ['whip-pan-blur', []],
      ['film-halation', []],
      ['crt-phosphor', []],
      ['glitch-rgb', ['--params', JSON.stringify({ start: 0.1, end: 0.5 })]],
      ['speed-ramp', []],
      ['audiogram-wave', []],
      ['vignette-cinema', []],
      ['split-wipe-ab', ['--compare', CLIP_B]],
      ['shutter-ghost', []],
      ['focus-spotlight', []],
      ['anamorphic-flare', []],
    ];

    for (const [preset, extra] of presetsToVerify) {
      const outVid = path.join(WORK_DIR, `fx-${preset}.mp4`);
      const res = runCli(['ffmpeg-viral', 'apply', CLIP_A, '--preset', preset, ...extra, '--out', outVid]);
      assert.equal(res.status, 0, `ffmpeg-viral ${preset} failed: ${res.stdout} ${res.stderr}`);
      assert.equal(res.json.ok, true);
      const p = probeFile(outVid);
      assert.ok(p.streams.some((s) => s.codec_type === 'video' && s.width === 320 && s.height === 180));
    }

    // xfade-chain with 3 clips using mathematical custom-iris + audio acrossfade
    const chainOut = path.join(WORK_DIR, 'chain-custom-iris.mp4');
    const chainRes = runCli([
      'ffmpeg-viral', 'xfade-chain',
      CLIP_A, CLIP_B, CLIP_C,
      '--transition', 'custom-iris',
      '--duration', '0.25',
      '--out', chainOut,
    ]);
    assert.equal(chainRes.status, 0, chainRes.stderr);
    assert.equal(chainRes.json.ok, true);
    assert.equal(chainRes.json.clips_count, 3);
    assert.equal(chainRes.json.audio_synced, true);
    assert.equal(chainRes.json.offsets.length, 2);
    assert.ok(Math.abs(chainRes.json.expected_duration - 2.5) < 0.15);
    assert.ok(Math.abs(chainRes.json.actual_duration - chainRes.json.expected_duration) < 0.2);

    const cp = probeFile(chainOut);
    assert.ok(cp.streams.some((s) => s.codec_type === 'video'));
    assert.ok(cp.streams.some((s) => s.codec_type === 'audio'));

    // Source overwrite guard on xfade-chain
    const owChain = runCli([
      'ffmpeg-viral', 'xfade-chain',
      CLIP_A, CLIP_B,
      '--out', CLIP_B,
    ]);
    assert.equal(owChain.status, 2);
    assert.equal(owChain.json?.error?.code, 'E-reels-studio-005');
  });
});
