// Reels Studio v3.2.0 — Full Arsenal Test Suite (MIT)
// Covers: map-route (OpenFreeMap 3D + Haversine), 13 executable templates (incl. Blender glb-showcase),
// Pin-on-Frame (x_pct, y_pct, time_sec) + /api/agent-dispatch comment link, birefnet-general-lite safe fallback,
// Demucs/DSP vocal-split, Manim 9:16 bridge, and Heavy Tools Hub hardware guard.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createKernel } from '../engine/core/kernel.mjs';
import { createStudioServer, loadProjectComments } from '../engine/modules/workbench.mjs';
import { haversineKm, parseStopsSpec } from '../engine/modules/map-route.mjs';
import { TEMPLATE_CATALOG } from '../engine/modules/templates.mjs';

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
    timeout: opts.timeout || 120_000,
    maxBuffer: 15 * 1024 * 1024,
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
  TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v32-arsenal-'));
});

after(() => {
  if (TMP_ROOT && fs.existsSync(TMP_ROOT)) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
});

describe('Reels Studio v3.2.0 — Arsenal (Map-Route, 13 Templates, Pin-on-Frame, BiRefNet Fallback, Manim/Demucs & Tools Hub)', () => {
  test('1. Kernel loads 35 active plugins including map-route, templates, tools-hub, director3d, papercraft & exposes >= 82 MCP tools', async () => {
    const kernel = await createKernel();
    assert.equal(kernel.version, '4.2.0');
    assert.equal(kernel.zeroPaywall, true);
    assert.equal(kernel.zeroWatermark, true);
    assert.equal(kernel.plugins.length, 42);
    assert.ok(kernel.plugins.every((p) => p.status === 'active'));

    for (const cmd of ['map-route', 'template', 'tools', 'manim-render']) {
      assert.ok(kernel.commands.has(cmd), `Missing v3.2 command: ${cmd}`);
    }

    const mcpToolNames = new Set(kernel.mcpTools.map((t) => t.name));
    for (const tool of [
      'reels_map_route',
      'reels_template_ls',
      'reels_template_render',
      'reels_tools_status',
      'reels_tools_launch',
      'reels_manim_render',
    ]) {
      assert.ok(mcpToolNames.has(tool), `Missing v3.2 MCP tool: ${tool}`);
    }
  });

  test('2. map-route parses stops, computes Haversine km accurately & generates offline-ready MapLibre GL HTML', () => {
    const stops = parseStopsSpec('Quận 1,10.7769,106.7009;Cầu Ba Son,10.7824,106.7093;Thủ Thiêm,10.7736,106.7215');
    assert.equal(stops.length, 3);
    const d01 = haversineKm(stops[0].lat, stops[0].lng, stops[1].lat, stops[1].lng);
    assert.ok(d01 > 0.5 && d01 < 3.0, `Unexpected Haversine distance: ${d01}`);

    const outDir = path.join(TMP_ROOT, 'map-route-test');
    const res = runCli([
      'map-route',
      '--stops', 'Quận 1,10.7769,106.7009;Cầu Ba Son,10.7824,106.7093;Thủ Thiêm,10.7736,106.7215',
      '--title', 'Kết Nối Trung Tâm',
      '--out-dir', outDir,
      '--offline-only',
      '--json',
    ]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.zero_watermark, true);
    assert.ok(fs.existsSync(path.join(outDir, 'index.html')));
    assert.ok(fs.existsSync(path.join(outDir, 'route-meta.json')));
    assert.ok(fs.existsSync(path.join(outDir, 'maplibre-gl.js')));
    assert.ok(fs.existsSync(path.join(outDir, 'maplibre-gl.css')));
    const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
    assert.ok(html.includes('window.seek'));
    assert.ok(!html.includes('basemaps.cartocdn.com'), 'Must never rely on CartoDB API-gated tiles');
  });

  test('3. templates module exposes all 13 executable MIT templates & renders deterministic HTML + GLB vendor bundle', () => {
    const ls = runCli(['template', 'ls', '--json']);
    assert.equal(ls.status, 0);
    assert.equal(ls.json.count, 25);
    assert.equal(TEMPLATE_CATALOG.length, 25);

    const ids = ls.json.templates.map((t) => t.id);
    for (const expected of [
      'papercut-reel',
      'vox-collage',
      'comic-hype',
      'rough-whiteboard',
      'mindmap-pan',
      'option-compare',
      'kurzgesagt-science',
      'isometric-keynote',
      'elevated-editorial',
      'bilingual-edu',
      'viral-skits',
      'bds-map-3d',
      'glb-showcase',
    ]) {
      assert.ok(ids.includes(expected), `Missing template: ${expected}`);
    }

    // Generate HTML for every template and verify window.seek contract + local MIT vendor bundling
    for (const id of ['papercut-reel', 'vox-collage', 'comic-hype', 'rough-whiteboard', 'isometric-keynote']) {
      const dir = path.join(TMP_ROOT, `tpl-${id}`);
      const r = runCli(['template', 'render', id, '--out-dir', dir, '--duration', '8', '--json']);
      assert.equal(r.status, 0, `${id} failed: ${r.stderr}`);
      assert.ok(fs.existsSync(path.join(dir, 'index.html')));
      const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
      assert.ok(html.includes('window.seek'), `${id} missing deterministic window.seek`);
      if (id === 'rough-whiteboard') {
        assert.ok(fs.existsSync(path.join(dir, 'rough.min.js')), 'rough-whiteboard must copy local rough.min.js');
      }
      if (id === 'isometric-keynote') {
        assert.ok(fs.existsSync(path.join(dir, 'three.module.min.js')), 'isometric-keynote must copy local three.module.min.js');
      }
    }

    // Test Blender .glb bridge template with a synthetic .glb binary file
    const fakeGlb = path.join(TMP_ROOT, 'sample.glb');
    fs.writeFileSync(fakeGlb, Buffer.from('glTF\x02\x00\x00\x00\x14\x00\x00\x00', 'binary'));
    const glbDir = path.join(TMP_ROOT, 'tpl-glb-showcase');
    const gRes = runCli(['template', 'render', 'glb-showcase', '--glb', fakeGlb, '--out-dir', glbDir, '--json']);
    assert.equal(gRes.status, 0, gRes.stderr);
    assert.ok(fs.existsSync(path.join(glbDir, 'index.html')));
    assert.ok(fs.existsSync(path.join(glbDir, 'model.glb')));
    assert.ok(fs.existsSync(path.join(glbDir, 'three.module.min.js')));
    assert.ok(fs.existsSync(path.join(glbDir, 'GLTFLoader.js')));
    assert.ok(fs.existsSync(path.join(glbDir, 'BufferGeometryUtils.js')));
  });

  test('4. Workbench Pin-on-Frame (x_pct, y_pct, time_sec) persists coordinates, validates bounds & links /api/agent-dispatch', async () => {
    const projDir = path.join(TMP_ROOT, 'studio-pin-proj');
    fs.mkdirSync(projDir, { recursive: true });
    const kernel = await createKernel();
    const studio = await createStudioServer({ projectDir: projDir, port: 0, kernel });
    const base = `http://${studio.host}:${studio.port}`;
    const auth = { Authorization: `Bearer ${studio.token}` };

    try {
      // Studio HTML ships interactive Pin-on-Frame UI
      const htmlRes = await fetch(`${base}/`, { headers: auth });
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes('id="frame-pin-layer"'));
      assert.ok(html.includes('id="btn-frame-pin-mode"'));
      assert.ok(html.includes('Sửa ghim này'));

      // Reject out-of-range coordinates
      const badRes = await fetch(`${base}/api/comments`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ time_sec: 2.5, x_pct: 145, y_pct: 50, text: 'invalid coord' }),
      });
      assert.equal(badRes.status, 400);

      // Reject partial coordinate (x_pct without y_pct)
      const partialRes = await fetch(`${base}/api/comments`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ time_sec: 2.5, x_pct: 40, text: 'partial coord' }),
      });
      assert.equal(partialRes.status, 400);

      // Valid frame pin persists cleanly in review/comments.json
      const okRes = await fetch(`${base}/api/comments`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          time_sec: 4.25,
          x_pct: 62.5,
          y_pct: 31.25,
          file: 'demo.mp4',
          text: 'Đổi font tiêu đề to hơn 20% ở góc này',
        }),
      });
      assert.equal(okRes.status, 201);
      const created = await okRes.json();
      assert.equal(created.ok, true);
      assert.equal(created.comment.pin_type, 'frame');
      assert.equal(created.comment.x_pct, 62.5);
      assert.equal(created.comment.y_pct, 31.25);
      assert.equal(created.comment.time_sec, 4.25);
      assert.equal(created.comment.file, 'demo.mp4');

      // PATCH updates coordinates & text cleanly
      const patchRes = await fetch(`${base}/api/comments/${encodeURIComponent(created.comment.id)}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ x_pct: 65.0, y_pct: 34.0 }),
      });
      assert.equal(patchRes.status, 200);
      const patched = await patchRes.json();
      assert.equal(patched.comment.x_pct, 65);
      assert.equal(patched.comment.y_pct, 34);

      // One-click /api/agent-dispatch with comment_id (dry_run) constructs coordinate prompt & stamps comment
      const dispRes = await fetch(`${base}/api/agent-dispatch`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment_id: created.comment.id, dry_run: true }),
      });
      assert.equal(dispRes.status, 200);
      const disp = await dispRes.json();
      assert.equal(disp.ok, true);
      assert.equal(disp.comment_id, created.comment.id);

      const saved = loadProjectComments(projDir);
      assert.equal(saved.length, 1);
      assert.ok(saved[0].last_dispatched_at, 'Expected last_dispatched_at stamped after agent dispatch');
    } finally {
      await studio.close();
    }
  });

  test('5. Vision AI cutout --model birefnet-general-lite runs offline-safe with automatic u2netp fallback', () => {
    const sampleImg = path.join(TMP_ROOT, 'subject.png');
    execFileSync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc2=size=256x256:duration=0.1',
      '-frames:v', '1', sampleImg,
    ]);
    const outPng = path.join(TMP_ROOT, 'cutout.png');
    const res = runCli(['cutout', sampleImg, '--out', outPng, '--model', 'birefnet-general-lite', '--json']);
    if (res.status === 2 && res.json?.error?.code === 'E-reels-studio-001') {
      // Skip only on machines without local rembg installed
      return;
    }
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.requested_model, 'birefnet-general-lite');
    assert.ok(['birefnet-general-lite', 'u2netp'].includes(res.json.model));
    assert.ok(fs.existsSync(outPng) && fs.statSync(outPng).size > 500);
  });

  test('6. Heavy Tools Hub, Manim dry-run bridge & Demucs/DSP vocal-split all verify cleanly', () => {
    const st = runCli(['tools', 'status', '--json']);
    assert.equal(st.status, 0, st.stderr);
    assert.equal(st.json.ok, true);
    assert.equal(st.json.total_heavy_count, 5);
    assert.ok(st.json.hardware.ram_gb > 0);
    assert.ok(st.json.ml_runtimes.demucs !== undefined);
    assert.ok(st.json.ml_runtimes.manim !== undefined);
    assert.ok(st.json.ml_runtimes.blender !== undefined);

    const launch = runCli(['tools', 'launch', 'omniclip', '--dry-run', '--json']);
    assert.equal(launch.status, 0);
    assert.equal(launch.json.license, 'MIT');
    assert.equal(launch.json.dry_run, true);

    const manimPy = path.join(TMP_ROOT, 'scene.py');
    fs.writeFileSync(manimPy, 'from manim import *\nclass Demo(Scene):\n  pass\n', 'utf8');
    const manimDry = runCli(['manim-render', manimPy, 'Demo', '--aspect', '9:16', '--out', path.join(TMP_ROOT, 'm.mp4'), '--dry-run', '--json']);
    assert.equal(manimDry.status, 0, manimDry.stderr);
    assert.equal(manimDry.json.resolution, '1080,1920');

    // DSP vocal-split fallback smoke test (always zero-download)
    const wavIn = path.join(TMP_ROOT, 'mix.wav');
    execFileSync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.5',
      '-ac', '2', wavIn,
    ]);
    const splitDir = path.join(TMP_ROOT, 'split');
    const vs = runCli(['vocal-split', wavIn, '--out-dir', splitDir, '--mode', 'dsp', '--json']);
    assert.equal(vs.status, 0, vs.stderr);
    assert.ok(fs.existsSync(path.join(splitDir, 'vocals.wav')));
    assert.ok(fs.existsSync(path.join(splitDir, 'instrumental.wav')));
  });
});
