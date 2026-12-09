// Reels Studio v4.2.0 — Agentic Edit-Flow, Craft Guides, Style Profile,
// 6 Software Builder Kits, Visual/Audio Perception, Text-Cut, Speed Ramp, 18-Platform Compressor & Ad Variants
// Real FFmpeg / FFprobe / MCP stdio / Security Verification (0 mocks, 0 stubs)

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ERROR_CODES } from '../engine/core/errors.mjs';
import { createKernel, VERSION } from '../engine/core/kernel.mjs';
import { handleJsonRpcMessage } from '../engine/core/mcp-server.mjs';
import { publishTransaction } from '../engine/core/paths.mjs';
import { createStudioServer } from '../engine/modules/workbench.mjs';
import {
  BUILDER_ROLES,
  CRAFT_GUIDES,
  lintEditPlanBeats,
} from '../engine/modules/edit-flow.mjs';
import {
  PLATFORM_UPLOAD_LIMITS,
  auditAdVariantSafeZone,
  buildAtempoChain,
  computeTargetBitrateKbps,
  invertCutWindows,
} from '../engine/modules/delivery-tools.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');

let WORK_DIR = '';
let SAMPLE_VID = '';
let SAMPLE_SRT = '';
let KERNEL = null;

function probeFile(filePath) {
  const res = spawnSync(
    'ffprobe',
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { encoding: 'utf8' },
  );
  assert.equal(res.status, 0, `ffprobe failed on ${filePath}: ${res.stderr}`);
  return JSON.parse(res.stdout);
}

before(async () => {
  WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v42-upgrade-'));
  SAMPLE_VID = path.join(WORK_DIR, 'sample-6s.mp4');
  SAMPLE_SRT = path.join(WORK_DIR, 'sample.srt');

  // Generate real 6.0s video with alternating audio speech-like tone (0-2s), silence (2-4s), tone (4-6s)
  const mk = spawnSync(
    'ffmpeg',
    [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=6.0',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.0',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=2.0',
      '-f', 'lavfi', '-i', 'sine=frequency=660:duration=2.0',
      '-filter_complex', '[1:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.35[a1];[2:a]aformat=sample_rates=48000:channel_layouts=stereo[a2];[3:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.35[a3];[a1][a2][a3]concat=n=3:v=0:a=1[aout]',
      '-map', '0:v', '-map', '[aout]',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2',
      SAMPLE_VID,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(mk.status, 0, `Failed to build sample video: ${mk.stderr}`);

  fs.writeFileSync(
    SAMPLE_SRT,
    [
      '1',
      '00:00:00,000 --> 00:00:01,950',
      'Thứ nhất, đây là bản demo chạy trực tiếp trên máy bạn.',
      '',
      '2',
      '00:00:04,050 --> 00:00:05,900',
      'Thứ hai, xuất video sắc nét không hề có watermark.',
      '',
    ].join('\n'),
    'utf8',
  );

  KERNEL = await createKernel();
});

after(() => {
  if (WORK_DIR && fs.existsSync(WORK_DIR)) {
    fs.rmSync(WORK_DIR, { recursive: true, force: true });
  }
});

describe('Reels Studio v4.2.0 — Agentic Edit-Flow, Craft Guides, Style Profile, Builder Kits & Delivery Tools', () => {
  test('1. Kernel registers 40 active plugins, 115 CLI commands, 105 MCP tools, SKILL.md <= 4096 B, 0 CJK & 0 runtime deps', () => {
    assert.equal(VERSION, '4.2.0');
    assert.equal(KERNEL.plugins.length, 40);
    assert.equal(KERNEL.plugins.filter((p) => p.status === 'active').length, 40);
    assert.equal(KERNEL.commands.size, 115);

    for (const cmd of [
      'edit-flow', 'guide', 'style-profile', 'builder-kit',
      'filmstrip', 'audio-levels', 'keep-windows', 'review-join',
      'speed-ramp', 'platform-limits', 'compress-target', 'ad-variants',
    ]) {
      assert.ok(KERNEL.commands.has(cmd), `Missing CLI command: ${cmd}`);
    }

    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, '4.2.0');
    assert.equal(Object.keys(pkg.dependencies || {}).length, 0);

    const skillPath = path.join(REPO_ROOT, 'skills', 'reels-studio', 'SKILL.md');
    const skillBytes = fs.statSync(skillPath).size;
    assert.ok(skillBytes <= 4096, `SKILL.md must stay <= 4096 bytes, got ${skillBytes}`);

    // Zero Han/CJK characters across ALL shipped text files in the entire repository
    const hanRe = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
    const cjkViolations = [];
    const cjkSkipDirs = new Set(['.git', 'node_modules', 'demo-out', '__pycache__', '.pytest_cache', 'vendor']);
    const cjkExts = new Set(['.mjs', '.js', '.cjs', '.ts', '.tsx', '.py', '.md', '.json', '.html', '.css', '.txt', '.sh', '.bat', '.command', '.mdc', '.yml', '.yaml']);
    (function scanCjk(dir) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (cjkSkipDirs.has(e.name)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) scanCjk(full);
        else {
          const ext = path.extname(e.name).toLowerCase();
          if (!cjkExts.has(ext) && e.name !== 'NOTICE' && e.name !== 'LICENSE') continue;
          const txt = fs.readFileSync(full, 'utf8');
          if (hanRe.test(txt)) cjkViolations.push(path.relative(REPO_ROOT, full));
        }
      }
    })(REPO_ROOT);
    assert.deepEqual(cjkViolations, [], `Found Han/CJK characters in: ${cjkViolations.join(', ')}`);
  });

  test('2. Hard-gated edit-flow enforces brief -> plan coherence lint -> script/rough checkpoints -> real FFmpeg assemble + undo/redo/checkpoint', async () => {
    const projDir = path.join(WORK_DIR, 'proj-flow');
    fs.mkdirSync(projDir, { recursive: true });

    // Refuses assemble before brief/plan
    await assert.rejects(
      () => KERNEL.runCommand('edit-flow', ['assemble'], { 'project-dir': projDir, source: SAMPLE_VID, out: path.join(projDir, 'early.mp4') }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    // Start brief returns intake questions
    const intake = await KERNEL.runCommand('edit-flow', ['start-brief'], { 'project-dir': projDir });
    assert.equal(intake.kind, 'edit');
    assert.ok(intake.questions.length >= 5);

    // Submit brief with script + rough checkpoints
    const briefRes = await KERNEL.runCommand('edit-flow', ['submit-brief'], {
      'project-dir': projDir,
      goal: 'Demo sản phẩm 4 giây sắc nét',
      platform: 'reels',
      'target-sec': 4,
      approvals: 'script,rough',
    });
    assert.equal(briefRes.stage, 'plan');
    assert.equal(briefRes.recipe.aspect, '9:16');

    // Coherence lint rejects mid-sentence dangling cut AND dangling "thứ hai" without "thứ nhất"
    const badLint = lintEditPlanBeats([
      { media_id: 'm1', start: 0, end: 1.5, kind: 'speech', text: 'Thứ hai chúng ta làm và' },
    ]);
    assert.equal(badLint.ok, false);
    assert.ok(badLint.issues.length >= 2);

    await assert.rejects(
      () => KERNEL.runCommand('edit-flow', ['submit-plan'], {
        'project-dir': projDir,
        summary: 'Bad cut',
        beats: JSON.stringify([{ media_id: 'm1', start: 0, end: 1.5, kind: 'speech', text: 'Câu bị cụt nhưng' }]),
      }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    // Valid plan with visual hook + speech beats passes lint & pauses at script_checkpoint
    const planRes = await KERNEL.runCommand('edit-flow', ['submit-plan'], {
      'project-dir': projDir,
      summary: 'Bản quay 6s có 2 đoạn nói chính và 2s lặng ở giữa',
      dropping: 'Bỏ đoạn lặng 2.0-4.0s',
      beats: JSON.stringify([
        { media_id: 'm1', start: 0.0, end: 1.8, kind: 'speech', text: 'Thứ nhất, đây là bản demo chạy trực tiếp trên máy bạn.', why: 'Mở đầu trực diện' },
        { media_id: 'm1', start: 4.1, end: 5.8, kind: 'speech', text: 'Thứ hai, xuất video sắc nét không hề có watermark.', why: 'Kết thúc bằng giá trị' },
      ]),
    });
    assert.equal(planRes.stage, 'script_checkpoint');
    assert.equal(planRes.beats_count, 2);
    assert.ok(planRes.script.includes('Thứ nhất') && planRes.script.includes('Thứ hai'));

    // Save checkpoint before approving
    const cp = await KERNEL.runCommand('edit-flow', ['checkpoint'], { 'project-dir': projDir, label: 'pre-approve' });
    assert.ok(cp.id.startsWith('cp-'));

    // Assemble still refuses until script approved
    await assert.rejects(
      () => KERNEL.runCommand('edit-flow', ['assemble'], { 'project-dir': projDir, source: SAMPLE_VID, out: path.join(projDir, 'blocked.mp4') }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    // Approve script -> assemble real FFmpeg MP4 -> pauses at rough_checkpoint -> approve rough
    const app1 = await KERNEL.runCommand('edit-flow', ['approve'], { 'project-dir': projDir, stage: 'script' });
    assert.equal(app1.stage, 'structure');

    const assembledOut = path.join(projDir, 'assembled.mp4');
    const asm = await KERNEL.runCommand('edit-flow', ['assemble'], {
      'project-dir': projDir,
      source: SAMPLE_VID,
      out: assembledOut,
      width: 640,
      height: 360,
    });
    assert.equal(asm.stage, 'rough_checkpoint');
    assert.equal(asm.beats_assembled, 2);
    assert.ok(fs.existsSync(assembledOut));
    assert.ok(fs.existsSync(asm.provenance));
    const pr = probeFile(assembledOut);
    const outDur = Number.parseFloat(pr.format.duration);
    assert.ok(outDur >= 3.0 && outDur <= 4.1, `Expected ~3.5s assembled video, got ${outDur}s`);

    const app2 = await KERNEL.runCommand('edit-flow', ['approve'], { 'project-dir': projDir, stage: 'rough' });
    assert.equal(app2.stage, 'polish');

    // Undo & redo work cleanly
    const u = await KERNEL.runCommand('edit-flow', ['undo'], { 'project-dir': projDir });
    assert.equal(u.changed, true);
    assert.equal(u.stage, 'rough_checkpoint');
    const r = await KERNEL.runCommand('edit-flow', ['redo'], { 'project-dir': projDir });
    assert.equal(r.changed, true);
    assert.equal(r.stage, 'polish');

    // Restore checkpoint rolls back cleanly
    const rest = await KERNEL.runCommand('edit-flow', ['restore'], { 'project-dir': projDir, id: cp.id });
    assert.equal(rest.stage, 'script_checkpoint');
  });

  test('3. Craft Library (19 guides + design-pool), Ad Brief gate, Persistent Style Profile & 6 Builder Kits work cleanly', async () => {
    const projDir = path.join(WORK_DIR, 'proj-ad');
    fs.mkdirSync(projDir, { recursive: true });

    const gLs = await KERNEL.runCommand('guide', ['ls'], {});
    assert.equal(gLs.total, 19);
    assert.equal(CRAFT_GUIDES.length, 19);

    const gSearch = await KERNEL.runCommand('guide', ['search', 'quang cao'], {});
    assert.ok(gSearch.total >= 2);

    // Ad brief refuses before reading ad-creative + design-pool
    await assert.rejects(
      () => KERNEL.runCommand('edit-flow', ['submit-brief'], {
        'project-dir': projDir,
        kind: 'ad',
        'brand-name': 'AgentSea',
        'brand-colors': '#0B1120,#F97316',
        offer: 'Tự động hóa video không watermark',
        platform: 'reels',
      }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    // Read both guides with --project-dir, then ad brief succeeds
    const gAd = await KERNEL.runCommand('guide', ['show', 'ad-creative'], { 'project-dir': projDir });
    assert.equal(gAd.slug, 'ad-creative');
    const gPool = await KERNEL.runCommand('guide', ['show', 'design-pool'], { 'project-dir': projDir });
    assert.ok(gPool.pool && gPool.pool.font_pairs.length >= 8 && gPool.pool.palettes.length >= 8);

    const adBrief = await KERNEL.runCommand('edit-flow', ['submit-brief'], {
      'project-dir': projDir,
      kind: 'ad',
      'brand-name': 'AgentSea',
      'brand-colors': '#0B1120,#F97316,#F8FAFC',
      offer: 'Dựng 5 biến thể quảng cáo trong 60 giây',
      platform: 'reels',
    });
    assert.equal(adBrief.recipe.kind, 'ad');
    assert.equal(adBrief.stage, 'plan');

    // Style profile: set project notes & winning hooks, verify agent update lock
    const sp1 = await KERNEL.runCommand('style-profile', ['set'], {
      'project-dir': projDir,
      scope: 'project',
      patch: JSON.stringify({ brand_name: 'AgentSea', winning_hooks: ['Hook thắng #1: Demo trong 2 giây'], ai_may_update: false }),
    });
    assert.equal(sp1.effective.brand_name, 'AgentSea');
    assert.equal(sp1.effective.winning_hooks[0], 'Hook thắng #1: Demo trong 2 giây');

    await assert.rejects(
      () => KERNEL.runCommand('style-profile', ['set'], {
        'project-dir': projDir,
        scope: 'project',
        caller: 'agent',
        patch: JSON.stringify({ notes: ['Should be refused when ai_may_update=false'] }),
      }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    // Builder kits: 6 roles + scaffold output
    const bkLs = await KERNEL.runCommand('builder-kit', ['ls'], {});
    assert.equal(bkLs.total, 6);
    assert.equal(Object.keys(BUILDER_ROLES).length, 6);

    const bkOut = path.join(WORK_DIR, 'builder-dev');
    const bkPlan = await KERNEL.runCommand('builder-kit', ['plan', 'developers'], {
      topic: 'PR demo sửa lỗi cache',
      source: SAMPLE_VID,
      'out-dir': bkOut,
    });
    assert.equal(bkPlan.role, 'developers');
    assert.equal(bkPlan.written_files.length, 3);
    assert.ok(fs.existsSync(path.join(bkOut, 'WORKFLOW.md')));
  });

  test('4. Visual/Audio Perception (filmstrip, audio-levels, review-join) & Text-Cut (keep-windows + speed-ramp) execute real FFmpeg', async () => {
    // 1. Filmstrip contact-sheet
    const stripPath = path.join(WORK_DIR, 'filmstrip.jpg');
    const fsRes = await KERNEL.runCommand('filmstrip', [SAMPLE_VID], { out: stripPath, frames: 6, cols: 3, dedup: true });
    assert.ok(fs.existsSync(stripPath));
    assert.ok(fsRes.size_bytes > 1000);
    assert.equal(fsRes.tiles.length, 6);

    // 2. Audio levels detects the real 2.0s–4.0s silent span
    const alRes = await KERNEL.runCommand('audio-levels', [SAMPLE_VID], { 'bin-ms': 100, 'silence-db': -35 });
    assert.equal(alRes.has_audio, true);
    assert.ok(alRes.bins.length >= 50);
    assert.ok(alRes.silent_spans.length >= 1, 'Must detect middle silent span');
    const midSilence = alRes.silent_spans.find((s) => s.start >= 1.7 && s.end <= 4.3);
    assert.ok(midSilence && midSilence.duration >= 1.5, `Expected ~2s silent span, got ${JSON.stringify(alRes.silent_spans)}`);

    // 3. keep-windows cuts the middle silence with policy=cut and transcript word-boundary snap
    const keptOut = path.join(WORK_DIR, 'kept.mp4');
    const kwRes = await KERNEL.runCommand('keep-windows', [SAMPLE_VID], {
      windows: '2.0-4.0',
      policy: 'cut',
      transcript: SAMPLE_SRT,
      out: keptOut,
    });
    assert.ok(fs.existsSync(keptOut));
    assert.ok(kwRes.duration_after >= 3.4 && kwRes.duration_after <= 4.4, `Expected ~4s after cutting 2s, got ${kwRes.duration_after}s`);
    assert.equal(kwRes.remaining_lines.length, 2);
    assert.equal(kwRes.join_points_sec.length, 1);

    // 4. review-join inspects the cut join point with before/after/pair JPEG + WAV
    const joinDir = path.join(WORK_DIR, 'join-check');
    const rjRes = await KERNEL.runCommand('review-join', [keptOut], { at: kwRes.join_points_sec[0], 'out-dir': joinDir });
    assert.ok(fs.existsSync(rjRes.before_image));
    assert.ok(fs.existsSync(rjRes.after_image));
    assert.ok(fs.existsSync(rjRes.pair_image));
    assert.ok(rjRes.audio_clip && fs.existsSync(rjRes.audio_clip));

    // 5. speed-ramp multi-segment (4x spinner middle + 1x bookends) with pitch-preserved atempo chaining
    assert.equal(buildAtempoChain(4.0), 'atempo=2.0,atempo=2.0');
    assert.equal(buildAtempoChain(0.25), 'atempo=0.5,atempo=0.5');
    assert.deepEqual(invertCutWindows([{ start: 2, end: 4 }], 6), [{ start: 0, end: 2 }, { start: 4, end: 6 }]);

    const rampOut = path.join(WORK_DIR, 'ramped.mp4');
    const srRes = await KERNEL.runCommand('speed-ramp', [SAMPLE_VID], {
      segments: '0-2:1,2-4:4,4-6:1',
      'keep-pitch': true,
      out: rampOut,
    });
    assert.ok(fs.existsSync(rampOut));
    assert.equal(srRes.keep_pitch, true);
    assert.ok(srRes.duration_after >= 4.0 && srRes.duration_after <= 5.0, `Expected ~4.5s ramped duration, got ${srRes.duration_after}s`);

    // Source overwrite guard enforced
    await assert.rejects(
      () => KERNEL.runCommand('keep-windows', [SAMPLE_VID], { windows: '0-2', out: SAMPLE_VID }),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );
  });

  test('5. 18-Platform Limits, Exact Target-MB Compressor, 5-Structure Ad Variants & MCP JSON-RPC calls', async () => {
    // 1. Platform limits catalog
    const plAll = await KERNEL.runCommand('platform-limits', [], {});
    assert.equal(plAll.total, 18);
    assert.equal(Object.keys(PLATFORM_UPLOAD_LIMITS).length, 18);
    const plApp = await KERNEL.runCommand('platform-limits', ['appstore-iphone'], {});
    assert.equal(plApp.platform.recommended_width, 886);
    assert.equal(plApp.platform.recommended_height, 1920);
    assert.equal(plApp.platform.recommended_fps, 30);

    // 2. Target-MB compressor fits strict 0.5 MB cap cleanly
    const calc = computeTargetBitrateKbps({ durationSec: 10, targetMb: 10, audioKbps: 96 });
    assert.equal(calc.target_bytes, 10 * 1024 * 1024);

    const compOut = path.join(WORK_DIR, 'compressed-github.mp4');
    const compRes = await KERNEL.runCommand('compress-target', [SAMPLE_VID], {
      'target-mb': 0.5,
      out: compOut,
    });
    assert.ok(fs.existsSync(compOut));
    assert.equal(compRes.fits_limit, true, `Compressed size ${compRes.size_after_bytes} must fit <= ${compRes.target_bytes}`);

    // 3. Ad variants generates 5 structurally distinct collages + board + safe zone audit
    const adsDir = path.join(WORK_DIR, 'ad-batch');
    const adsRes = await KERNEL.runCommand('ad-variants', [], {
      brand: 'AgentSea',
      offer: 'Xuất video sạch 48kHz trong 60 giây',
      audience: 'Solo founder và đội sản phẩm',
      cta: 'Dùng miễn phí',
      'out-dir': adsDir,
      count: 5,
    });
    assert.equal(adsRes.distinct_structures, 5);
    assert.equal(adsRes.all_safe_zones_passed, true);
    assert.ok(fs.existsSync(adsRes.board_html));
    const uniqueStructs = new Set(adsRes.variants.map((v) => v.structure));
    assert.equal(uniqueStructs.size, 5, '5 variants must have 5 distinct visual structures');
    for (const v of adsRes.variants) {
      const html = fs.readFileSync(v.html_file, 'utf8');
      assert.ok(html.includes('window.seek') && html.includes('window.__duration'));
      assert.ok(v.safe_zone_audit.top_clear_pct >= 14 && v.safe_zone_audit.bottom_clear_pct >= 25);
    }

    // 4. MCP stdio JSON-RPC calls for new tools succeed cleanly
    const rpcGuide = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 201, method: 'tools/call', params: { name: 'reels_guide', arguments: { action: 'show', topic: 'design-pool' } } },
      { tools: KERNEL.mcpTools },
    );
    assert.equal(Boolean(rpcGuide.result?.isError), false);
    const guidePayload = JSON.parse(rpcGuide.result.content[0].text);
    assert.equal(guidePayload.slug, 'design-pool');

    const rpcLimits = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 202, method: 'tools/call', params: { name: 'reels_platform_limits', arguments: { platform: 'github' } } },
      { tools: KERNEL.mcpTools },
    );
    assert.equal(Boolean(rpcLimits.result?.isError), false);
    const limitsPayload = JSON.parse(rpcLimits.result.content[0].text);
    assert.equal(limitsPayload.platform.max_mb, 10);
  });

  test('6. Ship-Readiness Hygiene Gate & P1 Security Regressions (symlink, stale-plan, compress cap, ad overflow)', async () => {
    // 6a. Structural hygiene scan across repository including YAML workflows (zero real personal/internal literals in VCS)
    const bannedPatterns = [
      { label: 'internal-process-term', re: /\b(?:rea[_-]?(?:mini|sweep|measure|house|cleanroom)|clean[-]?room)\b/i },
      { label: 'hardcoded-macos-home', re: /\/Users\/[A-Za-z0-9._-]+\// },
      { label: 'hardcoded-linux-root-workspace', re: /\/root\/[A-Za-z0-9._-]+\// },
      { label: 'public-ipv4-literal', re: /\b(?!127\.0\.0\.|0\.0\.0\.|10\.|100\.64\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|192\.0\.0\.|192\.0\.2\.|198\.1[89]\.|198\.51\.100\.|203\.0\.113\.|169\.254\.|224\.0\.0\.|240\.0\.0\.|255\.255\.255\.|8\.8\.8\.8|1\.1\.1\.1|93\.184\.216\.34)(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/ },
    ];
    const skipDirs = new Set(['.git', 'node_modules', 'demo-out', '__pycache__', '.pytest_cache', 'vendor']);
    const textExts = new Set(['.mjs', '.js', '.cjs', '.ts', '.tsx', '.py', '.md', '.json', '.html', '.css', '.txt', '.sh', '.bat', '.command', '.mdc', '.yml', '.yaml']);
    const violations = [];

    function walk(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (skipDirs.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        const ext = path.extname(entry.name).toLowerCase();
        if (!textExts.has(ext) && entry.name !== 'NOTICE' && entry.name !== 'LICENSE') continue;
        const rel = path.relative(REPO_ROOT, full);
        if (rel === 'tests/v42-agent-workflow-delivery.test.mjs') continue;
        const content = fs.readFileSync(full, 'utf8');
        for (const rule of bannedPatterns) {
          const m = content.match(rule.re);
          if (m) {
            violations.push(`${rel}: matched ${rule.label} (${m[0]})`);
          }
        }
      }
    }
    walk(REPO_ROOT);
    assert.deepEqual(violations, [], `Ship-readiness leak(s) found:\n${violations.join('\n')}`);

    // 6b. P1-2: Symlinked media input is rejected in filmstrip AND split-podcast (never traversed)
    const symIn = path.join(WORK_DIR, 'sym-input.mp4');
    fs.symlinkSync(SAMPLE_VID, symIn);
    await assert.rejects(
      () => KERNEL.runCommand('filmstrip', [symIn], { out: path.join(WORK_DIR, 'sym-strip.jpg') }),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );
    await assert.rejects(
      () => KERNEL.runCommand('split-podcast', [symIn], { out: path.join(WORK_DIR, 'sym-pod.mp4') }),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );

    // 6b2. P1-1: keep-windows protects auxiliary --transcript and --windows JSON inputs from overwrite
    const winJsonPath = path.join(WORK_DIR, 'aux-windows.json');
    fs.writeFileSync(winJsonPath, JSON.stringify([{ start: 0, end: 1.5 }]), 'utf8');
    await assert.rejects(
      () => KERNEL.runCommand('keep-windows', [SAMPLE_VID], { windows: winJsonPath, transcript: SAMPLE_SRT, out: SAMPLE_SRT }),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );
    await assert.rejects(
      () => KERNEL.runCommand('keep-windows', [SAMPLE_VID], { windows: winJsonPath, out: winJsonPath }),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );

    // 6c. P1-3: Resubmitting a brief invalidates stale plan; undo/restore invalidates approval after MP4 overwrite; export verifies SHA & path + MCP schema includes export
    const pDir = path.join(WORK_DIR, 'stale-plan-proj');
    fs.mkdirSync(pDir, { recursive: true });
    await KERNEL.runCommand('edit-flow', ['submit-brief'], { 'project-dir': pDir, goal: 'Brief 1', platform: 'reels', approvals: 'script,rough' });
    await KERNEL.runCommand('edit-flow', ['submit-plan'], {
      'project-dir': pDir,
      summary: 'Plan 1',
      beats: JSON.stringify([{ media_id: 'm1', start: 0, end: 1.2, kind: 'speech', text: 'Câu hoàn chỉnh đầu tiên.' }]),
    });
    await KERNEL.runCommand('edit-flow', ['approve'], { 'project-dir': pDir, stage: 'script' });
    await KERNEL.runCommand('edit-flow', ['submit-brief'], { 'project-dir': pDir, goal: 'Brief 2 changed', platform: 'reels', approvals: 'script,rough' });
    await assert.rejects(
      () => KERNEL.runCommand('edit-flow', ['assemble'], { 'project-dir': pDir, source: SAMPLE_VID, out: path.join(pDir, 'bypass.mp4') }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );
    await KERNEL.runCommand('edit-flow', ['submit-plan'], {
      'project-dir': pDir,
      summary: 'Plan 2',
      beats: JSON.stringify([{ media_id: 'm1', start: 0, end: 1.2, kind: 'speech', text: 'Câu mới sau khi sửa brief.' }]),
    });
    await KERNEL.runCommand('edit-flow', ['approve'], { 'project-dir': pDir, stage: 'script' });
    const asmOut = path.join(pDir, 'final.mp4');
    const asmOk = await KERNEL.runCommand('edit-flow', ['assemble'], { 'project-dir': pDir, source: SAMPLE_VID, out: asmOut, width: 320, height: 180 });
    assert.equal(asmOk.stage, 'rough_checkpoint');
    await KERNEL.runCommand('edit-flow', ['approve'], { 'project-dir': pDir, stage: 'rough' });
    const cpApproved = await KERNEL.runCommand('edit-flow', ['checkpoint'], { 'project-dir': pDir, label: 'approved-cut' });
    // Re-assemble overwrites the same MP4 path with different content; restoring earlier checkpoint must invalidate stale approval
    await KERNEL.runCommand('edit-flow', ['submit-plan'], {
      'project-dir': pDir,
      summary: 'Plan 3 changed',
      beats: JSON.stringify([{ media_id: 'm1', start: 0.4, end: 2.0, kind: 'speech', text: 'Câu thứ ba làm thay đổi tệp xuất.' }]),
    });
    await KERNEL.runCommand('edit-flow', ['approve'], { 'project-dir': pDir, stage: 'script' });
    await KERNEL.runCommand('edit-flow', ['assemble'], { 'project-dir': pDir, source: SAMPLE_VID, out: asmOut, width: 320, height: 180 });
    const restored = await KERNEL.runCommand('edit-flow', ['restore'], { 'project-dir': pDir, id: cpApproved.id });
    assert.equal(restored.artifact_integrity.intact, false, 'Restoring stale checkpoint after MP4 replacement must flag mismatch');
    assert.equal(restored.stage, 'structure', 'Stale approval must not remain polish after MP4 changed on disk');
    await assert.rejects(
      () => KERNEL.runCommand('edit-flow', ['export'], { 'project-dir': pDir, out: asmOut }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );
    // Clean assemble -> approve rough -> export rejects unrelated --out path, passes via MCP on verified artifact
    await KERNEL.runCommand('edit-flow', ['assemble'], { 'project-dir': pDir, source: SAMPLE_VID, out: asmOut, width: 320, height: 180 });
    await KERNEL.runCommand('edit-flow', ['approve'], { 'project-dir': pDir, stage: 'rough' });
    const unrelatedFile = path.join(pDir, 'other.mp4');
    fs.copyFileSync(SAMPLE_VID, unrelatedFile);
    await assert.rejects(
      () => KERNEL.runCommand('edit-flow', ['export'], { 'project-dir': pDir, out: unrelatedFile }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );
    const mcpExport = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 421,
        method: 'tools/call',
        params: { name: 'reels_edit_flow', arguments: { action: 'export', project_dir: pDir, out: asmOut } },
      },
      { tools: KERNEL.mcpTools },
    );
    assert.equal(Boolean(mcpExport.result?.isError), false, JSON.stringify(mcpExport));
    const mcpExportPayload = JSON.parse(mcpExport.result.content[0].text);
    assert.equal(mcpExportPayload.stage, 'export');
    assert.ok(mcpExportPayload.verified_sha256);

    // 6d. P1-4 & P2: compress-target enforces platform cap, fails closed, uses true 2-pass, and YouTube 262144 MB bitrate calc works
    const ytCalc = computeTargetBitrateKbps({ durationSec: 3600, targetMb: PLATFORM_UPLOAD_LIMITS.youtube.max_mb, audioKbps: 192 });
    assert.ok(ytCalc.video_kbps > 0);
    await assert.rejects(
      () => KERNEL.runCommand('compress-target', [SAMPLE_VID], { platform: 'github', 'target-mb': 25, out: path.join(WORK_DIR, 'over-cap.mp4') }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );
    const okTwoPassOut = path.join(WORK_DIR, 'two-pass-ok.mp4');
    const okTwoPass = await KERNEL.runCommand('compress-target', [SAMPLE_VID], { platform: 'github', out: okTwoPassOut });
    assert.equal(okTwoPass.two_pass, true);
    assert.ok(okTwoPass.passes >= 2);
    const tinyOut = path.join(WORK_DIR, 'impossible-tiny.mp4');
    await assert.rejects(
      () => KERNEL.runCommand('compress-target', [SAMPLE_VID], { 'target-mb': 0.11, 'audio-kbps': 256, out: tinyOut }),
      (err) => err.code === ERROR_CODES.RENDER_FAILED,
    );
    assert.equal(fs.existsSync(tinyOut), false, 'Oversized output must not be published');

    // 6e. P1-5: ad-variants rejects count != 5, audits per-structure geometry, keeps hero visible on preview, and has zero fabricated proof stats
    await assert.rejects(
      () => KERNEL.runCommand('ad-variants', [], { brand: 'Reels Studio', offer: 'Short offer', count: 3, 'out-dir': path.join(WORK_DIR, 'bad-cnt') }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );
    const perAudit = auditAdVariantSafeZone({ brand: 'Reels Studio', offer: 'Dựng video sạch nhanh', audience: 'Đội sản xuất', cta: 'Thử ngay', width: 1080, height: 1920 });
    const uniqueHeights = new Set(perAudit.per_structure.map((s) => s.estimated_content_height_px));
    assert.ok(uniqueHeights.size >= 4, `Expected distinct per-structure height estimates, got ${uniqueHeights.size}`);
    const adCleanDir = path.join(WORK_DIR, 'ads-truthful');
    const adClean = await KERNEL.runCommand('ad-variants', [], { brand: 'Reels Studio', offer: 'Dựng video sạch nhanh', 'out-dir': adCleanDir });
    const proofHtml = fs.readFileSync(path.join(adCleanDir, '03-stat-hero-proof.html'), 'utf8');
    assert.equal(proofHtml.includes('4.9/5'), false, 'Must not fabricate unverified 4.9/5 rating');
    assert.equal(proofHtml.includes('10×'), false, 'Must not fabricate unverified 10x stat');
    const boardHtml = fs.readFileSync(adClean.board_html, 'utf8');
    assert.ok(boardHtml.includes('?t=1.2'), 'Board preview must open variants at visible frame t > 0');
    const longOffer = 'Ưu đãi cực lớn '.repeat(120);
    const auditFail = auditAdVariantSafeZone({ brand: 'Reels Studio', offer: longOffer, audience: 'All', cta: 'Now', width: 1080, height: 1920 });
    assert.equal(auditFail.passed, false);
    assert.ok(auditFail.overflow_px > 0);
    await assert.rejects(
      () => KERNEL.runCommand('ad-variants', [], { brand: 'Reels Studio', offer: longOffer, 'out-dir': path.join(WORK_DIR, 'overflow-ads') }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    // 6f. P1-7: NOTICE preserves upstream Rough.js copyright & MapLibre BSD-3-Clause terms
    const noticeTxt = fs.readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    assert.ok(noticeTxt.includes('Preet Shihn'), 'NOTICE must include Rough.js copyright attribution');
    assert.ok(noticeTxt.includes('MapLibre contributors') && noticeTxt.includes('Redistribution and use in source and binary forms'), 'NOTICE must include MapLibre BSD-3-Clause terms');

    // 6g. P1-1: publishTransaction supports sibling-dest guards without self-collision AND blocks source overwrite on omitted/batch sources
    const txDir = path.join(WORK_DIR, 'tx-guard-regression');
    fs.mkdirSync(txDir, { recursive: true });
    const txSrc = path.join(txDir, 'input.mp4');
    fs.writeFileSync(txSrc, 'SRC_BYTES');
    const stA = path.join(txDir, 'stage-a.bin');
    const stB = path.join(txDir, 'stage-b.bin');
    fs.writeFileSync(stA, 'OUT_A');
    fs.writeFileSync(stB, 'OUT_B');
    const dstA = path.join(txDir, 'out.mp4');
    const dstB = path.join(txDir, 'out.mp4.provenance.json');
    publishTransaction([
      { stagedPath: stA, destPath: dstA, sources: [txSrc, dstB] },
      { stagedPath: stB, destPath: dstB, sources: [txSrc, dstA] },
    ]);
    assert.equal(fs.readFileSync(dstA, 'utf8'), 'OUT_A');
    assert.equal(fs.readFileSync(dstB, 'utf8'), 'OUT_B');

    const stC = path.join(txDir, 'stage-c.bin');
    const stD = path.join(txDir, 'stage-d.bin');
    fs.writeFileSync(stC, 'OUT_C');
    fs.writeFileSync(stD, 'CLOBBER_SRC');
    assert.throws(
      () => publishTransaction([
        { stagedPath: stC, destPath: path.join(txDir, 'other.mp4'), sources: [txSrc] },
        { stagedPath: stD, destPath: txSrc },
      ]),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );
    assert.throws(
      () => publishTransaction([
        { stagedPath: stC, destPath: path.join(txDir, 'other2.mp4'), sources: [path.join(txDir, 'unrelated.txt')] },
        { stagedPath: stD, destPath: txSrc, sources: [path.join(txDir, 'unrelated.txt')] },
      ], { sources: [txSrc] }),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );
    assert.equal(fs.readFileSync(txSrc, 'utf8'), 'SRC_BYTES', 'Protected source must remain untouched');

    // 6h. Workbench live HTTP v4.2 actions & all 6 documented data-testid controls in studio.html
    const studioHtml = fs.readFileSync(path.join(REPO_ROOT, 'engine', 'web', 'studio.html'), 'utf8');
    for (const testId of [
      'reels-v42-brief-btn',
      'reels-v42-plan-btn',
      'reels-v42-assemble-btn',
      'reels-v42-filmstrip-btn',
      'reels-v42-compress-btn',
      'reels-v42-variants-btn',
    ]) {
      assert.ok(studioHtml.includes(`data-testid="${testId}"`), `studio.html missing data-testid="${testId}"`);
    }
    const wbProj = path.join(WORK_DIR, 'wb-v42-proj');
    fs.mkdirSync(wbProj, { recursive: true });
    fs.copyFileSync(SAMPLE_VID, path.join(wbProj, 'raw.mp4'));
    const srv = await createStudioServer({ projectDir: wbProj, port: 0, kernel: KERNEL });
    const base = `http://127.0.0.1:${srv.port}`;
    const hdrs = { 'Content-Type': 'application/json', Authorization: `Bearer ${srv.token}` };
    try {
      const r1 = await fetch(`${base}/api/action`, {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({ action: 'edit-flow', sub: 'submit-brief', goal: 'Demo WB v4.2', platform: 'reels' }),
      });
      const j1 = await r1.json();
      assert.equal(r1.status, 200, JSON.stringify(j1));
      assert.equal(j1.result.stage, 'plan');

      const r2 = await fetch(`${base}/api/action`, {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({
          action: 'edit-flow',
          sub: 'submit-plan',
          summary: 'WB Plan',
          beats: [{ media_id: 'm1', start: 0, end: 1.2, kind: 'speech', text: 'Câu dựng chuẩn từ Workbench.' }],
        }),
      });
      const j2 = await r2.json();
      assert.equal(r2.status, 200, JSON.stringify(j2));
      assert.equal(j2.result.stage, 'structure');

      const r3 = await fetch(`${base}/api/action`, {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({ action: 'platform-limits', platform: 'github' }),
      });
      const j3 = await r3.json();
      assert.equal(r3.status, 200, JSON.stringify(j3));
      assert.equal(j3.result.platform.max_mb, 10);

      const r4 = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({ action: 'assemble', source: 'raw.mp4', out: 'out.mp4', width: 320, height: 180 }),
      });
      const j4 = await r4.json();
      assert.equal(r4.status, 202, JSON.stringify(j4));
      assert.ok(j4.job_id);
      // Poll until job finishes
      let jobState = j4.job;
      for (let k = 0; k < 40 && jobState.status !== 'done' && jobState.status !== 'error'; k++) {
        await new Promise((r) => setTimeout(r, 150));
        const jr = await fetch(`${base}/api/jobs/${j4.job_id}`, { headers: { Authorization: `Bearer ${srv.token}` } });
        jobState = (await jr.json()).job;
      }
      assert.equal(jobState.status, 'done', JSON.stringify(jobState));
      assert.ok(fs.existsSync(path.join(wbProj, 'out.mp4')));
    } finally {
      await srv.close();
    }
  });
});
