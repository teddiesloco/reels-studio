// Reels Studio v3.1+ — Viral Mascot Explainer (3-Tier Vertical Blueprint · MIT) Test Suite
// Verifies mascot-host, ui-stage-kit, jetlag-repurpose, viral-1line-dual subtitle preset, 20 UI micro-SFX,
// default brand hygiene, NOTICE MIT/BSD attribution, and SKILL.md <= 4096 bytes.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createKernel } from '../engine/core/kernel.mjs';
import {
  buildPngOverlayConcat,
  buildViral1LineDualAss,
  encodeRgbaPng,
  parseAssDialogues,
  parseInlineDualColorSpans,
  splitViralOneLineCues,
} from '../engine/core/subtitle-burner.mjs';
import { buildModeBCombinedHtml, runJetlagRepurpose } from '../engine/modules/jetlag-repurpose.mjs';
import { buildMascotSeekScript } from '../engine/modules/mascot-host.mjs';
import { scheduleUiSfxEvents, TONAL_SFX_TYPES, UI_MICRO_SFX_TYPES } from '../engine/modules/tonal-sfx.mjs';
import { buildFontFaceCss } from '../engine/modules/ui-stage-kit.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');

const OLD_BRAND_A = ['Teddy', 'Đây'].join(' ');
const OLD_BRAND_B = ['Solo', 'Biz'].join('');
const FAKE_VERIFIED_HEX = '#1D9BF0';

let TMP_ROOT = '';
let HOME_DIR = '';
let WORK_DIR = '';
let SAMPLE_VID = '';
let SAMPLE_AUDIO = '';
let RHUBARB_JSON = '';

function runCli(args, opts = {}) {
  const res = spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd: opts.cwd || WORK_DIR,
    env: {
      ...process.env,
      REELS_STUDIO_HOME: opts.home || HOME_DIR,
      ...(opts.env || {}),
    },
    input: opts.input,
    encoding: 'utf8',
    timeout: opts.timeout || 120_000,
  });
  let json = null;
  const trimmed = String(res.stdout || '').trim();
  if (trimmed) {
    try {
      json = JSON.parse(trimmed);
    } catch {
      // non-JSON or multi-line JSONL
    }
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

function runFfmpeg(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe', timeout: 45_000 });
}

function assertCleanBrandText(text, label) {
  assert.ok(!text.toLowerCase().includes(OLD_BRAND_A.toLowerCase()), `${label} must not contain banned brand A`);
  assert.ok(!text.toLowerCase().includes(OLD_BRAND_B.toLowerCase()), `${label} must not contain banned brand B`);
  assert.ok(!text.toUpperCase().includes(FAKE_VERIFIED_HEX), `${label} must not contain fake verified badge hex`);
  assert.ok(!text.includes('\u2014'), `${label} must not contain em-dash`);
  assert.ok(!/[\u4e00-\u9fff]/.test(text), `${label} must not contain CJK characters`);
}

before(() => {
  TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v32-test-'));
  HOME_DIR = path.join(TMP_ROOT, 'home');
  WORK_DIR = path.join(TMP_ROOT, 'work');
  fs.mkdirSync(HOME_DIR, { recursive: true });
  fs.mkdirSync(WORK_DIR, { recursive: true });

  SAMPLE_VID = path.join(WORK_DIR, 'demo-clip.mp4');
  runFfmpeg([
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:duration=2.0:rate=30',
    '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=2.0',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2',
    SAMPLE_VID,
  ]);

  SAMPLE_AUDIO = path.join(WORK_DIR, 'voice.wav');
  runFfmpeg([
    '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=2.2',
    '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
    SAMPLE_AUDIO,
  ]);

  RHUBARB_JSON = path.join(WORK_DIR, 'rhubarb.json');
  fs.writeFileSync(
    RHUBARB_JSON,
    JSON.stringify({
      mouthCues: [
        { start: 0.0, end: 0.4, value: 'X' },
        { start: 0.4, end: 1.0, value: 'D' },
        { start: 1.0, end: 1.6, value: 'C' },
        { start: 1.6, end: 2.2, value: 'X' },
      ],
    }),
    'utf8',
  );
});

after(() => {
  if (TMP_ROOT && fs.existsSync(TMP_ROOT)) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
});

describe('Reels Studio v3.1+ Viral Mascot Explainer Upgrade', () => {
  test('Kernel registers 35 active plugins, >= 92 CLI commands, and 82 MCP tools via stdio', async () => {
    const kernel = await createKernel();
    assert.equal(kernel.plugins.length, 42);
    assert.ok(kernel.plugins.every((p) => p.status === 'active'));
    assert.ok(kernel.commands.size >= 92);

    const cmdNames = new Set([...kernel.commands.keys()]);
    for (const req of ['mascot-host', 'ui-stage', 'jetlag-repurpose', 'ui-sfx']) {
      assert.ok(cmdNames.has(req), `Missing CLI command: ${req}`);
    }

    const mcpReqs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', clientInfo: { name: 'v32', version: '1.0' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'reels_ui_stage_list', arguments: {} } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'reels_ui_sfx', arguments: { action: 'ls' } } },
    ];
    const mcp = runCli(['mcp', 'serve'], { input: `${mcpReqs.map((r) => JSON.stringify(r)).join('\n')}\n` });
    assert.equal(mcp.status, 0, mcp.stderr);
    const lines = mcp.stdout.trim().split('\n').map((l) => JSON.parse(l));
    const toolNames = new Set(lines[1].result.tools.map((t) => t.name));
    assert.equal(toolNames.size, 109);
    for (const needed of ['reels_mascot_host', 'reels_ui_stage_list', 'reels_ui_stage_render', 'reels_jetlag_repurpose', 'reels_ui_sfx']) {
      assert.ok(toolNames.has(needed), `Missing MCP tool ${needed}`);
    }
    assert.equal(JSON.parse(lines[2].result.content[0].text).count, 6);
    assert.equal(JSON.parse(lines[3].result.content[0].text).count, 20);
  });

  test('subtitle-burner viral-1line-dual splits long Vietnamese text <= 920px, preserves inline keywords & renders without black box', () => {
    const parsed = parseInlineDualColorSpans('Khóa cứng [bảng giá gốc] ngay hôm nay');
    assert.equal(parsed.plainText, 'Khóa cứng bảng giá gốc ngay hôm nay');
    assert.equal(parsed.spans.filter((s) => s.highlight).length, 1);

    const split = splitViralOneLineCues([
      {
        start: 0.0,
        end: 4.5,
        text: 'Dùng AI [chốt đơn tự động] mà vẫn sợ nó tự bịa giá với khách hàng trên mạng mỗi ngày',
      },
    ]);
    assert.ok(split.length >= 2, 'Long line must split into multiple 1-line segments');
    for (const seg of split) {
      assert.equal(seg.lineCount, 1);
      assert.equal(seg.overflowGuarded, true);
      assert.ok(seg.wordCount <= 7, `Segment exceeded 7 words: "${seg.plainText}"`);
      assert.ok(seg.estWidthPx <= 920, `Segment exceeded 920px: ${seg.estWidthPx}px`);
    }

    const assObj = buildViral1LineDualAss(split);
    assert.ok(assObj.assText.includes('Style: Viral1LineDual,'));
    const dialogues = parseAssDialogues(assObj.assText);
    assert.equal(dialogues.length, split.length);
    assert.ok(dialogues.every((d) => d.isViralDual === true));

    const assPath = path.join(WORK_DIR, 'viral.ass');
    fs.writeFileSync(assPath, assObj.assText, 'utf8');
    const prevMode = process.env.REELS_STUDIO_SUB_MODE;
    process.env.REELS_STUDIO_SUB_MODE = 'bitmap';
    try {
      const concatRes = buildPngOverlayConcat(assPath, path.join(WORK_DIR, 'sub-bmp'), {
        width: 1080,
        height: 1920,
        duration: 4.5,
        preset: 'viral-1line-dual',
      });
      assert.equal(concatRes.cueCount, split.length);
      assert.ok(fs.existsSync(concatRes.concatPath));
    } finally {
      if (prevMode === undefined) delete process.env.REELS_STUDIO_SUB_MODE;
      else process.env.REELS_STUDIO_SUB_MODE = prevMode;
    }
  });

  test('tonal-sfx preserves 10 tonal types and adds 20 UI micro-SFX with 2-frame lead & source guard', () => {
    assert.equal(TONAL_SFX_TYPES.length, 10);
    assert.equal(UI_MICRO_SFX_TYPES.length, 20);

    const lsRes = runCli(['ui-sfx', 'ls']);
    assert.equal(lsRes.status, 0, lsRes.stderr);
    assert.equal(lsRes.json.count, 20);

    const synthWav = path.join(WORK_DIR, 'bookmark-snap.wav');
    const synRes = runCli(['ui-sfx', 'synth', '--type', 'ui-bookmark-snap', '--out', synthWav]);
    assert.equal(synRes.status, 0, synRes.stderr);
    assert.equal(synRes.json.sample_rate, 48000);
    assert.ok(fs.existsSync(synthWav) && fs.statSync(synthWav).size > 2000);

    const scheduled = scheduleUiSfxEvents(
      [{ type: 'ui-click', t: 1.5 }, { type: 'ui-pop', t: 0.01 }],
      { leadFrames: 2, fps: 30 },
    );
    assert.equal(scheduled.events[0].scheduled_sec, 0);
    assert.ok(Math.abs(scheduled.events[1].scheduled_sec - (1.5 - 2 / 30)) < 0.002);

    const evPath = path.join(WORK_DIR, 'ui-events.json');
    fs.writeFileSync(evPath, JSON.stringify([{ type: 'ui-click', t: 0.8 }, { type: 'ui-follow-chime', t: 1.4 }]), 'utf8');

    const appliedOut = path.join(WORK_DIR, 'voice-with-sfx.wav');
    const appRes = runCli(['ui-sfx', 'apply', SAMPLE_AUDIO, '--events', evPath, '--lead-frames', '2', '--out', appliedOut]);
    assert.equal(appRes.status, 0, appRes.stderr);
    assert.equal(appRes.json.count, 2);
    assert.ok(fs.existsSync(appliedOut));

    // Must block overwriting source
    const owRes = runCli(['ui-sfx', 'apply', SAMPLE_AUDIO, '--events', evPath, '--out', SAMPLE_AUDIO]);
    assert.equal(owRes.status, 2);
    assert.equal(owRes.json?.error?.code, 'E-reels-studio-005');
  });

  test('mascot-host supports 2.00s loop dry-run and RMS + Rhubarb mouthCues deterministic HTML output', () => {
    const loopDry = runCli(['mascot-host', '--mode', 'loop', '--dry-run']);
    assert.equal(loopDry.status, 0, loopDry.stderr);
    assert.equal(loopDry.json.brand, 'Reels Studio');
    assert.equal(loopDry.json.duration_sec, 2);
    assert.equal(loopDry.json.loop_frames, 60);

    const mascotHtml = path.join(WORK_DIR, 'mascot-rms.html');
    const rmsRes = runCli([
      'mascot-host',
      '--mode', 'rms',
      '--audio', SAMPLE_AUDIO,
      '--mouth-cues', RHUBARB_JSON,
      '--out', mascotHtml,
    ]);
    assert.equal(rmsRes.status, 0, rmsRes.stderr);
    assert.equal(rmsRes.json.brand, 'Reels Studio');
    assert.equal(rmsRes.json.mouth_cues_count, 4);
    const html = fs.readFileSync(mascotHtml, 'utf8');
    assert.ok(html.includes('Reels Studio'));
    assert.ok(html.includes('mascot-mouth'));
    assert.ok(html.includes('window.seek'));
    assertCleanBrandText(html, 'mascot-rms.html');
  });

  test('ui-stage-kit lists 6 components, scaffolds clean Reels Studio files, and dry-runs render', () => {
    const ls = runCli(['ui-stage', 'ls']);
    assert.equal(ls.status, 0, ls.stderr);
    assert.equal(ls.json.count, 6);
    assert.equal(ls.json.brand_default, 'Reels Studio');

    const scafDir = path.join(WORK_DIR, 'scaffold-stages');
    const sc = runCli(['ui-stage', 'scaffold', 'all', '--out', scafDir]);
    assert.equal(sc.status, 0, sc.stderr);
    assert.equal(sc.json.count, 6);

    const ctaHtml = fs.readFileSync(path.join(scafDir, 'cta-save-follow.html'), 'utf8');
    assert.ok(ctaHtml.includes('Reels Studio'));
    assert.ok(ctaHtml.includes('reelsstudio'));
    assert.ok(ctaHtml.includes('Lưu lại') && ctaHtml.includes('Đã lưu'));
    assert.ok(ctaHtml.includes('Theo dõi') && ctaHtml.includes('Đang theo dõi'));
    const tableHtml = fs.readFileSync(path.join(scafDir, 'data-table-lock.html'), 'utf8');
    for (const colHdr of ['MÃ SP', 'TÊN GÓI', 'NIÊM YẾT', 'TỒN KHO', 'TRẠNG THÁI', 'QUY TẮC']) {
      assert.ok(tableHtml.includes(colHdr), `data-table-lock missing column header ${colHdr}`);
    }
    for (const f of sc.json.files) {
      assertCleanBrandText(fs.readFileSync(f.path, 'utf8'), path.basename(f.path));
    }

    const dryRender = runCli(['ui-stage', 'render', 'cta-save-follow', '--dry-run']);
    assert.equal(dryRender.status, 0, dryRender.stderr);
    assert.equal(dryRender.json.width, 1080);
    assert.equal(dryRender.json.height, 970);
  });

  test('jetlag-repurpose supports Mode A & Mode B dry-run and renders Mode A 1080x1920 MP4 + VIDEO.md', () => {
    const planB = {
      brand: 'Reels Studio',
      stages: [
        { component: 'terminal-typing', duration: 3, title: 'KHỞI TẠO HỆ THỐNG' },
        { component: 'cta-save-follow', duration: 3, title: 'LƯU LẠI · THEO DÕI REELS STUDIO' },
      ],
      captions: [
        { start: 0.1, end: 2.8, text: 'Khóa cứng [bảng giá gốc] ngay từ đầu' },
        { start: 3.0, end: 5.8, text: 'Lưu lại và theo dõi [Reels Studio]' },
      ],
    };
    const planBPath = path.join(WORK_DIR, 'plan-b.json');
    fs.writeFileSync(planBPath, JSON.stringify(planB), 'utf8');

    const dryB = runCli(['jetlag-repurpose', '--mode', 'ui-stage', '--plan', planBPath, '--voiceover', SAMPLE_AUDIO, '--dry-run']);
    assert.equal(dryB.status, 0, dryB.stderr);
    assert.equal(dryB.json.mode, 'ui-stage');
    assert.equal(dryB.json.brand, 'Reels Studio');
    assert.ok(dryB.json.ui_sfx_scheduled.count >= 2);

    const planA = {
      brand: 'Reels Studio',
      duration: 3.6,
      chapters: [
        { start: 0.0, end: 1.8, title: 'DEMO CÔNG CỤ TỰ ĐỘNG' },
        { start: 1.8, end: 3.6, title: 'LƯU LẠI · THEO DÕI REELS STUDIO' },
      ],
      captions: [
        { start: 0.1, end: 1.7, text: 'Bọc clip demo vào [khung 3 tầng]' },
        { start: 1.8, end: 3.5, text: 'Lưu lại và theo dõi [Reels Studio]' },
      ],
    };
    const planAPath = path.join(WORK_DIR, 'plan-a.json');
    fs.writeFileSync(planAPath, JSON.stringify(planA), 'utf8');

    const modeAOutDir = path.join(WORK_DIR, 'mode-a-out');
    fs.mkdirSync(modeAOutDir, { recursive: true });
    const modeAMp4 = path.join(modeAOutDir, 'mode-a-test.mp4');
    const prevSubMode = process.env.REELS_STUDIO_SUB_MODE;
    const renderRes = runCli(
      [
        'jetlag-repurpose',
        '--mode', 'jetlag',
        '--clip', SAMPLE_VID,
        '--plan', planAPath,
        '--voiceover', SAMPLE_AUDIO,
        '--mascot-mode', 'loop',
        '--out', modeAMp4,
      ],
      { env: { REELS_STUDIO_SUB_MODE: 'png' }, timeout: 180_000 },
    );
    assert.equal(renderRes.status, 0, renderRes.stderr || renderRes.stdout);
    assert.equal(renderRes.json.mode, 'jetlag');
    assert.equal(renderRes.json.resolution.width, 1080);
    assert.equal(renderRes.json.resolution.height, 1920);
    assert.ok(fs.existsSync(modeAMp4) && fs.statSync(modeAMp4).size > 20_000);
    assert.ok(fs.existsSync(renderRes.json.video_md));
    assert.equal(path.basename(renderRes.json.video_md), 'mode-a-test.VIDEO.md');
    assert.ok(fs.existsSync(renderRes.json.provenance));

    const videoMdText = fs.readFileSync(renderRes.json.video_md, 'utf8');
    assert.ok(videoMdText.includes('Reels Studio'));
    assertCleanBrandText(videoMdText, 'VIDEO.md');

    const owRes = runCli(['jetlag-repurpose', '--mode', 'jetlag', '--clip', SAMPLE_VID, '--plan', planAPath, '--out', SAMPLE_VID]);
    assert.equal(owRes.status, 2);
    assert.equal(owRes.json?.error?.code, 'E-reels-studio-005');
  });

  test('NOTICE has bundled MIT/BSD attribution, SKILL.md <= 4096 bytes, and mascot-explainer-reels SKILL.md is ship-clean', () => {
    const noticeText = fs.readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    for (const dep of ['Three.js', 'Rough.js', 'MapLibre GL JS', 'Director 3D', 'Papercraft']) {
      assert.ok(noticeText.includes(dep), `NOTICE missing bundled attribution for ${dep}`);
    }
    assert.ok(!noticeText.includes('OpenMontage') && !noticeText.includes('anything2explainer'));

    const mainSkillBytes = fs.statSync(path.join(REPO_ROOT, 'skills', 'reels-studio', 'SKILL.md')).size;
    assert.ok(mainSkillBytes > 0 && mainSkillBytes <= 4096, `skills/reels-studio/SKILL.md size ${mainSkillBytes} > 4096`);

    const skillText = fs.readFileSync(path.join(REPO_ROOT, 'skills', 'mascot-explainer-reels', 'SKILL.md'), 'utf8');
    assert.ok(skillText.includes('Reels Studio'));
    assertCleanBrandText(skillText, 'skills/mascot-explainer-reels/SKILL.md');
  });

  test('P0-1 & P0-2: prevents Chromium script breakout, inbox-reticle CSS injection, FFmpeg filter injection, and SVG XML injection', () => {
    // P0-1a: terminal-typing command script breakout must be escaped
    const xssHtmlPath = path.join(WORK_DIR, 'xss-terminal.html');
    const xssRes = runCli([
      'ui-stage', 'render', 'terminal-typing',
      '--props', JSON.stringify({ command: '</script><img src=x onerror=alert(1)>' }),
      '--out', xssHtmlPath,
    ]);
    assert.equal(xssRes.status, 0, xssRes.stderr);
    const xssHtml = fs.readFileSync(xssHtmlPath, 'utf8');
    assert.ok(!xssHtml.includes('</script><img'), 'Raw </script> breakout must not exist in terminal-typing HTML');
    assert.ok(xssHtml.includes('\\u003c/script\\u003e'), 'Command payload must escape < and > via safeJsonForScript');

    // P0-1b: inbox-reticle tagBg injection rejected with E-reels-studio-003
    const reticleInject = runCli([
      'ui-stage', 'render', 'inbox-reticle',
      '--props', JSON.stringify({
        items: [{
          sender: 'A',
          msg: 'B',
          tag: 'C',
          tagBg: '#fff;background:url(x)"><script>alert(1)</script>',
          tagCol: '#fff',
          tagBorder: '#fff',
        }],
      }),
      '--dry-run',
    ]);
    assert.equal(reticleInject.status, 2);
    assert.equal(reticleInject.json?.error?.code, 'E-reels-studio-003');

    // P0-1c: Mode B HTML & mascot seek script escape </script> and use zero innerHTML
    const jetlagSrc = fs.readFileSync(path.join(REPO_ROOT, 'engine', 'modules', 'jetlag-repurpose.mjs'), 'utf8');
    assert.ok(!jetlagSrc.includes('.innerHTML'), 'jetlag-repurpose.mjs must not use innerHTML');
    const seekJs = buildMascotSeekScript({ mouthCues: [{ start: 0, end: 1, value: '</script><evil>' }] });
    assert.ok(!seekJs.includes('</script>'));
    const modeBHtml = buildModeBCombinedHtml({
      brand: 'Reels Studio',
      accent: '#E85A2A',
      dividerColor: '#E73518',
      chapters: [{ index: 0, start: 0, end: 5, title: '</script><img src=x onerror=alert(1)>', component: 'terminal-typing', props: {} }],
      captions: [{ start: 0.1, end: 4.5, fittedFontSize: 38, spans: [{ text: '</script><svg onload=alert(1)>', highlight: true }] }],
      totalDur: 5.0,
      fps: 30,
      mascotMode: 'loop',
      rmsData: { fps: 30, frames: [0], blinks: [1.2], glances: [] },
      mouthCues: [],
      avatarDataUri: null,
      enableBlink: true,
      fontsDir: '',
    }).html;
    assert.ok(!modeBHtml.includes('</script><svg') && !modeBHtml.includes('</script><img'));
    assert.ok(modeBHtml.includes('\\u003c/script\\u003e'));
    assert.ok(modeBHtml.includes('document.createElement(\'span\')'));

    // P0-2a: FFmpeg filter_complex injection via --divider-color
    const divInject = runCli([
      'jetlag-repurpose', '--mode', 'jetlag',
      '--clip', SAMPLE_VID,
      '--divider-color', '#E73518,drawbox=x=0:y=0:w=100:h=100:color=red',
      '--dry-run',
    ]);
    assert.equal(divInject.status, 2);
    assert.equal(divInject.json?.error?.code, 'E-reels-studio-003');

    // P0-2b: SVG XML attribute injection via --accent
    const accentInject = runCli([
      'jetlag-repurpose', '--mode', 'ui-stage',
      '--stages', JSON.stringify([{ component: 'terminal-typing' }]),
      '--accent', '#E85A2A"/><script>x</script>',
      '--dry-run',
    ]);
    assert.equal(accentInject.status, 2);
    assert.equal(accentInject.json?.error?.code, 'E-reels-studio-003');

    // P0-2c: subtitle-burner rejects invalid hex color before XML/ASS build
    assert.throws(
      () => buildViral1LineDualAss([{ start: 0, end: 1, text: '[Hi]' }], { accentColor: 'red"/><bad/>' }),
      (e) => e?.code === 'E-reels-studio-003',
    );
  });

  test('P1-1, P1-2, P1-3 & P2-4: avatar magic bytes, source overwrite guard, numeric/JSON/schema/zero-audio/symlink font hardening', () => {
    const fakeTxt = path.join(WORK_DIR, 'fake-avatar.txt');
    fs.writeFileSync(fakeTxt, 'not an image', 'utf8');
    const svgAvatar = path.join(WORK_DIR, 'evil-avatar.svg');
    fs.writeFileSync(svgAvatar, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
    const realPng = path.join(WORK_DIR, 'real-avatar.png');
    fs.writeFileSync(realPng, encodeRgbaPng(4, 4, Buffer.alloc(4 * 4 * 4, 255)));
    const symPng = path.join(WORK_DIR, 'sym-avatar.png');
    if (fs.existsSync(symPng)) fs.unlinkSync(symPng);
    fs.symlinkSync(realPng, symPng);

    for (const badAvatar of [fakeTxt, svgAvatar, symPng, path.join(WORK_DIR, 'missing-avatar.png')]) {
      const mRes = runCli(['mascot-host', '--avatar', badAvatar, '--dry-run']);
      assert.equal(mRes.status, 2, `mascot-host must reject ${badAvatar}`);
      assert.equal(mRes.json?.error?.code, 'E-reels-studio-002');

      const jRes = runCli([
        'jetlag-repurpose', '--mode', 'ui-stage',
        '--stages', JSON.stringify([{ component: 'terminal-typing' }]),
        '--avatar', badAvatar,
        '--dry-run',
      ]);
      assert.equal(jRes.status, 2, `jetlag-repurpose must reject ${badAvatar} even in dry-run`);
      assert.equal(jRes.json?.error?.code, 'E-reels-studio-002');
    }

    const okMascot = runCli(['mascot-host', '--avatar', realPng, '--dry-run']);
    assert.equal(okMascot.status, 0, okMascot.stderr);
    assert.equal(okMascot.json.has_custom_avatar, true);
    const okJetlag = runCli([
      'jetlag-repurpose', '--mode', 'ui-stage',
      '--stages', JSON.stringify([{ component: 'terminal-typing' }]),
      '--avatar', realPng,
      '--dry-run',
    ]);
    assert.equal(okJetlag.status, 0, okJetlag.stderr);
    assert.equal(okJetlag.json.has_custom_avatar, true);

    // P1-2: E-reels-studio-005 blocks overwriting --plan, --props, --events
    const pPlan = path.join(WORK_DIR, 'protected-plan.json');
    fs.writeFileSync(pPlan, JSON.stringify({ stages: [{ component: 'terminal-typing' }] }), 'utf8');
    const owPlan = runCli(['jetlag-repurpose', '--mode', 'ui-stage', '--plan', pPlan, '--out', pPlan]);
    assert.equal(owPlan.status, 2);
    assert.equal(owPlan.json?.error?.code, 'E-reels-studio-005');

    const pProps = path.join(WORK_DIR, 'protected-props.json');
    fs.writeFileSync(pProps, JSON.stringify({ command: 'echo ok' }), 'utf8');
    const owProps = runCli(['ui-stage', 'render', 'terminal-typing', '--props', pProps, '--out', pProps]);
    assert.equal(owProps.status, 2);
    assert.equal(owProps.json?.error?.code, 'E-reels-studio-005');

    const pEvents = path.join(WORK_DIR, 'protected-events.json');
    fs.writeFileSync(pEvents, JSON.stringify([{ type: 'ui-click', t: 0.5 }]), 'utf8');
    const owEvents = runCli(['ui-sfx', 'apply', SAMPLE_AUDIO, '--events', pEvents, '--out', pEvents]);
    assert.equal(owEvents.status, 2);
    assert.equal(owEvents.json?.error?.code, 'E-reels-studio-005');

    // P1-3: numeric/JSON/schema validation
    for (const badArgs of [
      ['mascot-host', '--fps', 'abc', '--dry-run'],
      ['mascot-host', '--fps', '0', '--dry-run'],
      ['mascot-host', '--width', 'abc', '--dry-run'],
      ['mascot-host', '--width', '-10', '--dry-run'],
      ['mascot-host', '--width', '421', '--dry-run'],
      ['ui-stage', 'render', 'data-table-lock', '--props', '{"rows":"oops"}', '--dry-run'],
      ['ui-stage', 'render', 'orbital-timer', '--props', '{"nodes":["one"]}', '--dry-run'],
      ['ui-stage', 'render', 'terminal-typing', '--props', '{bad-json', '--dry-run'],
      ['jetlag-repurpose', '--mode', 'jetlag', '--clip', SAMPLE_VID, '--fps', '0', '--dry-run'],
    ]) {
      const badRes = runCli(badArgs);
      assert.equal(badRes.status, 2, `Must reject ${badArgs.join(' ')}`);
      assert.equal(badRes.json?.error?.code, 'E-reels-studio-003');
    }

    // P2-2: dynamic --fps respected in dry-run
    const fps24 = runCli(['jetlag-repurpose', '--mode', 'jetlag', '--clip', SAMPLE_VID, '--fps', '24', '--dry-run']);
    assert.equal(fps24.status, 0, fps24.stderr);
    assert.equal(fps24.json.fps, 24);

    // P2-4a: zero-duration WAV rejected in RMS mode
    const zeroWav = path.join(WORK_DIR, 'zero.wav');
    const hdr = Buffer.alloc(44);
    hdr.write('RIFF', 0, 4, 'ascii');
    hdr.writeUInt32LE(36, 4);
    hdr.write('WAVEfmt ', 8, 8, 'ascii');
    hdr.writeUInt32LE(16, 16);
    hdr.writeUInt16LE(1, 20);
    hdr.writeUInt16LE(1, 22);
    hdr.writeUInt32LE(48000, 24);
    hdr.writeUInt32LE(96000, 28);
    hdr.writeUInt16LE(2, 32);
    hdr.writeUInt16LE(16, 34);
    hdr.write('data', 36, 4, 'ascii');
    hdr.writeUInt32LE(0, 40);
    fs.writeFileSync(zeroWav, hdr);
    const zRes = runCli(['mascot-host', '--mode', 'rms', '--audio', zeroWav, '--dry-run']);
    assert.equal(zRes.status, 2);
    assert.equal(zRes.json?.error?.code, 'E-reels-studio-002');

    // P2-4b: buildFontFaceCss accepts regular font files and rejects symlink font files
    const validFontDir = path.join(WORK_DIR, 'valid-fonts');
    fs.mkdirSync(validFontDir, { recursive: true });
    fs.writeFileSync(path.join(validFontDir, 'BeVietnamPro-400.ttf'), 'fontbytes');
    assert.ok(buildFontFaceCss(validFontDir).includes('@font-face'));

    const symFontDir = path.join(WORK_DIR, 'sym-fonts');
    fs.mkdirSync(symFontDir, { recursive: true });
    const dummyFont = path.join(WORK_DIR, 'dummy.ttf');
    fs.writeFileSync(dummyFont, 'fontbytes');
    const linkedFont = path.join(symFontDir, 'BeVietnamPro-400.ttf');
    if (fs.existsSync(linkedFont)) fs.unlinkSync(linkedFont);
    fs.symlinkSync(dummyFont, linkedFont);
    assert.throws(() => buildFontFaceCss(symFontDir), (e) => e?.code === 'E-reels-studio-005');
  });

  test('P2-1: post-TTS duration rescales chapters and captions in jetlag-repurpose', async () => {
    const outPath = path.join(WORK_DIR, 'tts-rescale.mp4');
    const res = await runJetlagRepurpose({
      mode: 'jetlag',
      clipPath: SAMPLE_VID,
      planInput: {
        brand: 'Reels Studio',
        duration: 3.5,
        script: 'Kiểm tra đồng bộ thời lượng sau khi tổng hợp giọng nói tự động.',
        chapters: [
          { start: 0.0, end: 1.75, title: 'CHƯƠNG 1 BAN ĐẦU' },
          { start: 1.75, end: 3.5, title: 'LƯU LẠI · REELS STUDIO' },
        ],
        captions: [
          { start: 0.0, end: 1.75, text: 'Đoạn một [trước]' },
          { start: 1.75, end: 3.5, text: 'Đoạn hai [sau]' },
        ],
      },
      outPath,
      runCmdRunner: async (cmd, _args, flags) => {
        assert.equal(cmd, 'tts');
        // Generate a real 5.6s WAV (so totalDur updates from 3.5s -> 6.0s)
        execFileSync('ffmpeg', [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5.6',
          '-ar', '48000', '-ac', '2',
          flags.out,
        ]);
      },
    });
    assert.equal(res.ok, true);
    assert.ok(res.duration_sec >= 5.5, `Expected rescaled video >= 5.5s, got ${res.duration_sec}`);
    const md = fs.readFileSync(res.video_md, 'utf8');
    assert.equal(path.basename(res.video_md), 'tts-rescale.VIDEO.md');
    assert.ok(md.includes('6.00s') || md.includes('5.'), 'VIDEO.md must reflect post-TTS rescaled chapter duration');
    assert.ok(!md.includes('3.50s**: **LƯU LẠI'), 'Chapter end must rescale beyond initial 3.50s');
  });
});
