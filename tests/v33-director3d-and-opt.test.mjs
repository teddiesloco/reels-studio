// Reels Studio v3.3.0 — Director 3D Previs, ControlNet Depth/Normal, Human-Lock, Adaptive WebGL & ERP Async Queue Tests

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createKernel } from '../engine/core/kernel.mjs';
import { createStudioServer } from '../engine/modules/workbench.mjs';
import { DIRECTOR3D_GUIDES } from '../engine/modules/director3d.mjs';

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
  TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v33-director3d-'));
});

after(() => {
  if (TMP_ROOT && fs.existsSync(TMP_ROOT)) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
});

describe('Reels Studio v3.3.0 — Director 3D Previs, Multi-Pass Depth/Normal, Human-Lock & ERP Async Queue', () => {
  test('1. Kernel registers 35 active plugins, director3d CLI & 6 MCP tools (82 total), SKILL.md <= 4096 bytes', async () => {
    const kernel = await createKernel();
    assert.equal(kernel.version, '4.2.0');
    assert.equal(kernel.plugins.length, 42);
    assert.ok(kernel.plugins.every((p) => p.status === 'active'));
    assert.ok(kernel.commands.has('director3d'));

    const mcpNames = new Set(kernel.mcpTools.map((t) => t.name));
    for (const tool of [
      'reels_director3d_init',
      'reels_director3d_timing',
      'reels_director3d_compile',
      'reels_director3d_audit',
      'reels_director3d_render',
      'reels_director3d_guides',
    ]) {
      assert.ok(mcpNames.has(tool), `Missing MCP tool: ${tool}`);
    }

    const skillBytes = fs.statSync(path.join(REPO_ROOT, 'skills', 'reels-studio', 'SKILL.md')).size;
    assert.ok(skillBytes > 0 && skillBytes <= 4096, `SKILL.md must be <= 4096 bytes, got ${skillBytes}`);
  });

  test('2. director3d guides exposes all 15 progressive filmmaking guides & templates', () => {
    const ls = runCli(['director3d', 'guides', 'ls']);
    assert.equal(ls.status, 0, ls.stderr);
    assert.equal(ls.json.count, DIRECTOR3D_GUIDES.length);
    assert.equal(ls.json.count, 15);
    assert.ok(ls.json.guides.every((g) => g.exists && g.bytes > 100));

    const show = runCli(['director3d', 'guides', 'show', 'tpl-3d-to-2d']);
    assert.equal(show.status, 0, show.stderr);
    assert.ok(show.json.content.length > 200);
  });

  test('3. director3d init scaffolds multi-episode series workspace & timing audits VI/EN dialogue + storyboard', () => {
    const projDir = path.join(TMP_ROOT, 'demo-series');
    const initRes = runCli([
      'director3d', 'init', projDir,
      '--title', 'AgentSea Noir',
      '--ratio', '9:16',
      '--media', 'photoreal',
      '--episodes', '3',
      '--duration', '45',
    ]);
    assert.equal(initRes.status, 0, initRes.stderr);
    assert.equal(initRes.json.ok, true);
    assert.equal(initRes.json.zero_watermark, true);
    assert.ok(initRes.json.created_count >= 6);
    assert.ok(fs.existsSync(path.join(projDir, 'shots', 'E01.md')));
    assert.ok(fs.existsSync(path.join(projDir, 'previs', 'E01_S01_storyboard.json')));

    const sbAudit = runCli([
      'director3d', 'timing', path.join(projDir, 'shots', 'E01.md'), '--max-duration', '15',
    ]);
    assert.equal(sbAudit.status, 0, sbAudit.stderr);
    assert.equal(sbAudit.json.report.kind, 'storyboard');
    assert.equal(sbAudit.json.passed, true);

    // Vietnamese dialogue overload must be caught
    const overload = runCli([
      'director3d', 'timing',
      'LeadA: Anh đã kiểm tra toàn bộ camera hành lang tầng hầm từ nửa đêm qua tới tận sáng nay chưa?',
      '--duration', '1',
    ]);
    assert.equal(overload.status, 0, overload.stderr);
    assert.equal(overload.json.passed, false);
    assert.ok(overload.json.report.errors.some((e) => e.includes('OVERLOAD')));
  });

  test('4. director3d compile translates EN/VI storyboard to 3D scene & preserves Human-Locked shots', () => {
    const sbSrc = path.join(REPO_ROOT, 'docs', 'director3d', 'examples', 'storyboard_to_3d', 'storyboard.json');
    const scene1 = path.join(TMP_ROOT, 'compiled_v1.json');
    const comp1 = runCli(['director3d', 'compile', sbSrc, '--out', scene1]);
    assert.equal(comp1.status, 0, comp1.stderr);
    assert.equal(comp1.json.ok, true);
    assert.equal(comp1.json.shots_count, 4);
    assert.equal(comp1.json.characters_count, 2);

    // Lock shot S01 with custom director focal=85 and re-compile with --existing-scene
    const spec = JSON.parse(fs.readFileSync(scene1, 'utf8'));
    spec.shots[0].locked = true;
    spec.shots[0].camera.keys[0].focal = 85;
    fs.writeFileSync(scene1, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');

    const scene2 = path.join(TMP_ROOT, 'compiled_v2.json');
    const comp2 = runCli(['director3d', 'compile', sbSrc, '--existing-scene', scene1, '--out', scene2]);
    assert.equal(comp2.status, 0, comp2.stderr);
    assert.deepEqual(comp2.json.locked_preserved.shots, ['S01']);
    const spec2 = JSON.parse(fs.readFileSync(scene2, 'utf8'));
    assert.equal(spec2.shots[0].locked, true);
    assert.equal(spec2.shots[0].camera.keys[0].focal, 85);
  });

  test('5. director3d audit passes clean noir OTS scene and catches deliberate 180-deg Axis Swap', () => {
    const noirScene = path.join(REPO_ROOT, 'docs', 'director3d', 'examples', 'noir_diner_ots', 'scene.json');
    const okAudit = runCli(['director3d', 'audit', noirScene]);
    assert.equal(okAudit.status, 0, okAudit.stderr);
    assert.equal(okAudit.json.passed, true);
    assert.equal(okAudit.json.axis_swaps.length, 0);
    assert.equal(okAudit.json.clipping_warnings.length, 0);

    // Create a broken scene crossing the 180-deg line from +Z to -Z
    const broken = JSON.parse(fs.readFileSync(noirScene, 'utf8'));
    broken.shots = [
      { id: 'A1', label: '+Z Master', camera: { pos: [0, 1.28, 2.8], lookAt: [0, 1.0, 0], focal: 28 } },
      { id: 'A2', label: '-Z Axis Break', camera: { pos: [0, 1.28, -2.8], lookAt: [0, 1.0, 0], focal: 28 } },
    ];
    const brokenPath = path.join(TMP_ROOT, 'broken_180.json');
    fs.writeFileSync(brokenPath, JSON.stringify(broken, null, 2), 'utf8');

    const badAudit = runCli(['director3d', 'audit', brokenPath]);
    assert.equal(badAudit.status, 0, badAudit.stderr);
    assert.equal(badAudit.json.passed, false);
    assert.ok(badAudit.json.axis_swaps.length >= 1, 'Expected 180-deg axis swap warning');
  });

  test('6. director3d render generates offline Three.js HTML with Depth/Normal passes, guards source & verifies WebGL backend selector', () => {
    const noirScene = path.join(REPO_ROOT, 'docs', 'director3d', 'examples', 'noir_diner_ots', 'scene.json');
    const htmlOut = path.join(TMP_ROOT, 'noir_viewer.html');
    const ren = runCli(['director3d', 'render', noirScene, '--html', htmlOut, '--report']);
    assert.equal(ren.status, 0, ren.stderr);
    assert.equal(ren.json.outputs.html, htmlOut);
    const html = fs.readFileSync(htmlOut, 'utf8');
    assert.ok(html.includes('window.DIRECTOR3D_SPEC'));
    assert.ok(html.includes('MeshDepthMaterial'));
    assert.ok(html.includes('MeshNormalMaterial'));
    assert.ok(html.includes('Pass: Beauty'));

    // Source overwrite protection
    const overwrite = runCli(['director3d', 'render', noirScene, '--html', noirScene]);
    assert.notEqual(overwrite.status, 0);
    assert.equal(overwrite.json?.error?.code, 'E-reels-studio-005');

    // Verify adaptive WebGL backend selector directly in Python
    const glCheck = spawnSync('python3', [
      '-c',
      'import sys, json; sys.path.insert(0, "scripts"); from director3d.renderer import resolve_gl_launch; print(json.dumps({m: resolve_gl_launch(m)[0] for m in ("auto", "metal", "llvmpipe", "swiftshader")}))',
    ], { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(glCheck.status, 0, glCheck.stderr);
    const glMap = JSON.parse(glCheck.stdout.trim());
    assert.equal(glMap.metal, 'metal');
    assert.equal(glMap.llvmpipe, 'llvmpipe');
    assert.equal(glMap.swiftshader, 'swiftshader');
    if (process.platform === 'darwin') {
      assert.equal(glMap.auto, 'metal');
    }
  });

  test('7. Workbench supports REELS_STUDIO_TOKEN env, director3d actions & Bounded Async Job Queue with SSE X-Accel-Buffering: no', async () => {
    const projDir = path.join(TMP_ROOT, 'studio-erp-proj');
    fs.mkdirSync(projDir, { recursive: true });
    const noirSrc = path.join(REPO_ROOT, 'docs', 'director3d', 'examples', 'noir_diner_ots', 'scene.json');
    fs.copyFileSync(noirSrc, path.join(projDir, 'scene.json'));

    const prevTok = process.env.REELS_STUDIO_TOKEN;
    process.env.REELS_STUDIO_TOKEN = 'erp-bridge-secret-token-32chars-ok';
    const kernel = await createKernel();
    const studio = await createStudioServer({ projectDir: projDir, port: 0, kernel });
    try {
      assert.equal(studio.token, 'erp-bridge-secret-token-32chars-ok');
      const base = `http://127.0.0.1:${studio.port}`;
      const auth = { Authorization: `Bearer ${studio.token}`, 'Content-Type': 'application/json' };

      const infoRes = await fetch(`${base}/api/info`, { headers: { Authorization: `Bearer ${studio.token}` } });
      assert.equal(infoRes.status, 200);
      const info = await infoRes.json();
      assert.equal(info.workspaces_count, 18);
      assert.equal(info.async_queue.max_concurrency, 1);
      assert.equal(info.director3d_guides.length, 15);

      // Submit async job via POST /api/jobs
      const submit = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ action: 'director3d-audit', params: { scene: 'scene.json' } }),
      });
      assert.equal(submit.status, 202);
      const subJson = await submit.json();
      assert.equal(subJson.ok, true);
      assert.ok(subJson.job_id);
      assert.equal(subJson.stream_url, `/api/jobs/${subJson.job_id}/stream`);

      // Consume SSE stream and verify anti-buffering header + final done event
      const streamRes = await fetch(`${base}${subJson.stream_url}`, {
        headers: { Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(streamRes.status, 200);
      assert.ok(streamRes.headers.get('content-type').includes('text/event-stream'));
      assert.equal(streamRes.headers.get('x-accel-buffering'), 'no');
      const sseText = await streamRes.text();
      assert.ok(sseText.includes('event: job'));
      assert.ok(sseText.includes('"status":"done"'));

      const jobRes = await fetch(`${base}/api/jobs/${subJson.job_id}`, {
        headers: { Authorization: `Bearer ${studio.token}` },
      });
      assert.equal(jobRes.status, 200);
      const jobData = await jobRes.json();
      assert.equal(jobData.job.status, 'done');
      assert.equal(jobData.job.result.passed, true);
    } finally {
      await studio.close();
      if (prevTok === undefined) delete process.env.REELS_STUDIO_TOKEN;
      else process.env.REELS_STUDIO_TOKEN = prevTok;
    }
  });
});
