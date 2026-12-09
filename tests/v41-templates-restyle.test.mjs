// Reels Studio v4.1 — 25 Executable MIT Templates & Multi-Style Restyle Test Suite
// Lightweight 8GB-RAM safe verification: zero Chromium headless launches, full V8 JS syntax check,
// accent-insensitive Vietnamese search, 5-pack 1-to-N restyle + gallery.html, and MCP stdio tools.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { ERROR_CODES } from '../engine/core/errors.mjs';
import { createKernel } from '../engine/core/kernel.mjs';
import { handleJsonRpcMessage } from '../engine/core/mcp-server.mjs';
import {
  RESTYLE_PACKS,
  TEMPLATE_CATALOG,
  buildTemplateHtml,
  filterTemplates,
  mapBriefToTemplateData,
  normalizeViSearch,
} from '../engine/modules/templates.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');
const TEMPLATES_SRC_PATH = path.join(REPO_ROOT, 'engine', 'modules', 'templates.mjs');

const CJK_REGEX = /[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/u;
const VIETNAMESE_DIACRITIC_REGEX = /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i;

let TMP_ROOT = '';
let SHARED_KERNEL = null;

function runCli(args, opts = {}) {
  const res = spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd: opts.cwd || REPO_ROOT,
    env: { ...process.env, ...(opts.env || {}) },
    encoding: 'utf8',
    timeout: opts.timeout || 30_000,
    maxBuffer: 10 * 1024 * 1024,
  });
  let json = null;
  const lines = String(res.stdout || '').trim().split('\n').filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      json = JSON.parse(lines[i]);
      break;
    } catch {
      // ignore non-json line
    }
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

function assertValidEmbeddedScripts(html, label) {
  const scriptTagRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let inlineCount = 0;
  while ((match = scriptTagRe.exec(html)) !== null) {
    const attrs = match[1] || '';
    const code = (match[2] || '').trim();
    if (/\bsrc\s*=/i.test(attrs) && !code) {
      continue;
    }
    inlineCount++;
    const isModule = /\btype\s*=\s*["']module["']/i.test(attrs);
    if (isModule) {
      const check = spawnSync(process.execPath, ['--input-type=module', '--check'], {
        input: code,
        encoding: 'utf8',
        timeout: 10_000,
      });
      assert.equal(
        check.status,
        0,
        `Embedded ESM syntax error in ${label}: ${check.stderr || check.stdout}`,
      );
    } else {
      assert.doesNotThrow(
        () => new vm.Script(code, { filename: `${label}-inline-${inlineCount}.js` }),
        `Embedded JS syntax error in ${label}`,
      );
    }
  }
  assert.ok(inlineCount >= 1, `Expected at least 1 inline <script> in ${label}`);
}

before(async () => {
  TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v41-templates-'));
  SHARED_KERNEL = await createKernel();
});

after(() => {
  if (TMP_ROOT && fs.existsSync(TMP_ROOT)) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
});

describe('Reels Studio v4.1 — 25 Executable MIT Templates & Multi-Style Restyle Engine', () => {
  test('1. TEMPLATE_CATALOG exposes all 25 templates (13 core + 12 new) with zero CJK & backward compatibility', () => {
    assert.equal(TEMPLATE_CATALOG.length, 25);

    const srcContent = fs.readFileSync(TEMPLATES_SRC_PATH, 'utf8');
    assert.equal(CJK_REGEX.test(srcContent), false, 'templates.mjs must contain zero CJK characters');

    const expectedLegacy13 = [
      ['papercut-reel', 'explainer'],
      ['vox-collage', 'documentary'],
      ['comic-hype', 'ads'],
      ['rough-whiteboard', 'education'],
      ['mindmap-pan', 'education'],
      ['option-compare', 'comparison'],
      ['kurzgesagt-science', 'science'],
      ['isometric-keynote', '3d-launch'],
      ['elevated-editorial', 'editorial'],
      ['bilingual-edu', 'education'],
      ['viral-skits', 'viral'],
      ['bds-map-3d', 'realestate'],
      ['glb-showcase', '3d-blender'],
    ];

    const expectedNew12 = [
      ['fnb-menu-promo', 'ads', false],
      ['saas-feature-bento', '3d-launch', false],
      ['finance-ticker-chart', 'comparison', false],
      ['paper-arxiv-walkthrough', 'science', false],
      ['ecommerce-flash-sale', 'ads', false],
      ['podcast-quote-audiogram', 'editorial', false],
      ['before-after-case', 'comparison', false],
      ['step-by-step-recipe', 'education', false],
      ['news-breaking-digest', 'documentary', false],
      ['personal-brand-story', 'editorial', false],
      ['checklist-lead-magnet', 'viral', false],
      ['realestate-roi-sheet', 'realestate', false],
    ];

    const byId = new Map(TEMPLATE_CATALOG.map((t) => [t.id, t]));
    for (const [id, cat] of expectedLegacy13) {
      assert.ok(byId.has(id), `Missing legacy template: ${id}`);
      assert.equal(byId.get(id).category, cat, `Category mismatch for ${id}`);
    }
    for (const [id, cat, webgl] of expectedNew12) {
      assert.ok(byId.has(id), `Missing new v4.1 template: ${id}`);
      assert.equal(byId.get(id).category, cat, `Category mismatch for ${id}`);
      assert.equal(byId.get(id).webgl, webgl, `WebGL flag mismatch for ${id}`);
    }
  });

  test('2. Every single one of the 25 templates renders valid 1080x1920 HTML with window.seek, window.__duration, Vietnamese text, zero CDN & valid V8 JS', async () => {
    for (const tpl of TEMPLATE_CATALOG) {
      const outDir = path.join(TMP_ROOT, `single-${tpl.id}`);
      const res = await SHARED_KERNEL.runCommand('template', ['render', tpl.id], {
        'out-dir': outDir,
      });

      assert.equal(res.template, tpl.id);
      assert.equal(res.zero_watermark, true);
      assert.equal(res.zero_paywall, true);

      const htmlPath = path.join(outDir, 'index.html');
      const jsonPath = path.join(outDir, 'template-data.json');
      assert.ok(fs.existsSync(htmlPath), `Missing index.html for ${tpl.id}`);
      assert.ok(fs.existsSync(jsonPath), `Missing template-data.json for ${tpl.id}`);

      for (const vf of tpl.vendor || []) {
        assert.ok(fs.existsSync(path.join(outDir, vf)), `Missing bundled vendor ${vf} for ${tpl.id}`);
      }

      const html = fs.readFileSync(htmlPath, 'utf8');
      assert.ok(html.includes('window.seek'), `${tpl.id} HTML must expose window.seek`);
      assert.ok(html.includes('window.__duration'), `${tpl.id} HTML must expose window.__duration`);
      assert.ok(html.includes('1080') && html.includes('1920'), `${tpl.id} HTML must target 1080x1920`);
      assert.ok(VIETNAMESE_DIACRITIC_REGEX.test(html), `${tpl.id} HTML must contain accented Vietnamese text`);
      assert.equal(CJK_REGEX.test(html), false, `${tpl.id} HTML must contain zero CJK characters`);
      assert.equal(/https?:\/\//i.test(html), false, `${tpl.id} HTML must not load any external CDN URL`);

      assertValidEmbeddedScripts(html, tpl.id);

      // Verify mapBriefToTemplateData injects custom points cleanly across all 25 templates
      const mapped = mapBriefToTemplateData(tpl.id, {
        title: `Tiêu đề thử nghiệm ${tpl.id}`,
        points: ['Ý kiểm chứng alpha', 'Ý kiểm chứng beta', 'Ý kiểm chứng gamma'],
      });
      const customBuilt = buildTemplateHtml(tpl.id, mapped);
      assert.ok(customBuilt.html.includes('Ý kiểm chứng alpha'), `${tpl.id} failed to render mapped point 1`);
      assert.ok(customBuilt.html.includes('Ý kiểm chứng beta'), `${tpl.id} failed to render mapped point 2`);
      assert.ok(customBuilt.html.includes('Ý kiểm chứng gamma'), `${tpl.id} failed to render mapped point 3`);
      assertValidEmbeddedScripts(customBuilt.html, `${tpl.id}-mapped`);
    }
  });

  test('3. template ls (--category, --search) and template search <keyword> filter accurately without Vietnamese accent sensitivity', async () => {
    assert.equal(normalizeViSearch('Cà Phê & Bất Động Sản Đắk Lắk'), 'ca phe & bat dong san dak lak');

    const allRes = runCli(['template', 'ls', '--json']);
    assert.equal(allRes.status, 0, allRes.stderr);
    assert.equal(allRes.json.ok, true);
    assert.equal(allRes.json.count, 25);
    assert.equal(allRes.json.total, 25);

    // Filter by category
    const adsRes = await SHARED_KERNEL.runCommand('template', ['ls'], { category: 'ads' });
    const adsIds = adsRes.templates.map((t) => t.id);
    assert.deepEqual(adsIds.sort(), ['comic-hype', 'ecommerce-flash-sale', 'fnb-menu-promo']);

    const eduRes = await SHARED_KERNEL.runCommand('template', ['ls'], { category: 'education' });
    assert.equal(eduRes.count, 4);
    assert.ok(eduRes.templates.some((t) => t.id === 'step-by-step-recipe'));

    // Accent-insensitive Vietnamese search on template ls --search
    const fnbNoAccent = await SHARED_KERNEL.runCommand('template', ['ls'], { search: 'ca phe' });
    assert.ok(fnbNoAccent.count >= 1);
    assert.ok(fnbNoAccent.templates.some((t) => t.id === 'fnb-menu-promo'));

    const bdsSearch = await SHARED_KERNEL.runCommand('template', ['ls'], { search: 'dong tien bds' });
    assert.equal(bdsSearch.count, 1);
    assert.equal(bdsSearch.templates[0].id, 'realestate-roi-sheet');

    // Combined --category and --search
    const cmpSearch = filterTemplates({ category: 'comparison', search: 'truoc sau' });
    assert.equal(cmpSearch.length, 1);
    assert.equal(cmpSearch[0].id, 'before-after-case');

    // Alias: reels-studio template search <tu-khoa> via CLI
    const cliSearch = runCli(['template', 'search', 'podcast', '--json']);
    assert.equal(cliSearch.status, 0, cliSearch.stderr);
    assert.equal(cliSearch.json.ok, true);
    assert.equal(cliSearch.json.count, 1);
    assert.equal(cliSearch.json.templates[0].id, 'podcast-quote-audiogram');

    const arxivSearch = await SHARED_KERNEL.runCommand('template', ['search', 'bai', 'bao', 'khoa', 'hoc'], {});
    assert.equal(arxivSearch.count, 1);
    assert.equal(arxivSearch.templates[0].id, 'paper-arxiv-walkthrough');
  });

  test('4. template restyle generates 4 distinct style folders + gallery.html with shared title & points present in every style', async () => {
    const restyleDir = path.join(TMP_ROOT, 'restyle-business-cli');
    const sharedTitle = 'Tự Động Hóa Bán Hàng Đa Kênh 2026';
    const sharedPoints = [
      'Chốt đơn tự động trong 10 giây đầu tiên',
      'Đồng bộ tồn kho thời gian thực không lệch sổ',
      'Tiết kiệm 75% chi phí vận hành trực ca đêm',
    ];

    const cliRes = runCli([
      'template',
      'restyle',
      '--out-dir',
      restyleDir,
      '--title',
      sharedTitle,
      '--subtitle',
      'Triển khai gọn trên máy chủ riêng của doanh nghiệp',
      '--kicker',
      'CHIẾN LƯỢC TĂNG TRƯỞNG',
      '--points',
      sharedPoints.join(';'),
      '--duration',
      '10',
      '--json',
    ]);

    assert.equal(cliRes.status, 0, cliRes.stderr || cliRes.stdout);
    assert.equal(cliRes.json.ok, true);
    assert.equal(cliRes.json.mode, 'restyle');
    assert.equal(cliRes.json.pack, 'business');
    assert.equal(cliRes.json.count, 4);
    assert.equal(cliRes.json.zero_watermark, true);

    const galleryPath = path.join(restyleDir, 'gallery.html');
    const manifestPath = path.join(restyleDir, 'restyle-manifest.json');
    assert.ok(fs.existsSync(galleryPath), 'gallery.html must be generated');
    assert.ok(fs.existsSync(manifestPath), 'restyle-manifest.json must be generated');

    const galleryHtml = fs.readFileSync(galleryPath, 'utf8');
    assert.ok(galleryHtml.includes(sharedTitle));
    assert.equal(CJK_REGEX.test(galleryHtml), false);
    assert.equal(/https?:\/\//i.test(galleryHtml), false, 'gallery.html must have zero external CDN');
    assertValidEmbeddedScripts(galleryHtml, 'gallery.html');

    const expectedBusinessIds = RESTYLE_PACKS.business;
    assert.equal(expectedBusinessIds.length, 4);

    for (const tplId of expectedBusinessIds) {
      assert.ok(
        galleryHtml.includes(`./${tplId}/index.html`),
        `gallery.html must embed preview iframe for ${tplId}`,
      );
      const styleHtmlPath = path.join(restyleDir, tplId, 'index.html');
      assert.ok(fs.existsSync(styleHtmlPath), `Missing subfolder index.html for ${tplId}`);
      const styleHtml = fs.readFileSync(styleHtmlPath, 'utf8');
      assert.ok(styleHtml.includes(sharedTitle), `${tplId} missing shared title`);
      for (const pt of sharedPoints) {
        assert.ok(styleHtml.includes(pt), `${tplId} missing restyled point "${pt}"`);
      }
      assertValidEmbeddedScripts(styleHtml, `restyle-${tplId}`);
    }

    // Verify all 5 preset packs are defined with 4 distinct valid templates & education pack copies rough.min.js
    for (const packName of ['business', 'education', 'ads', 'realestate', 'creator']) {
      assert.equal(RESTYLE_PACKS[packName].length, 4);
      assert.equal(new Set(RESTYLE_PACKS[packName]).size, 4);
    }

    const eduDir = path.join(TMP_ROOT, 'restyle-edu');
    const eduRes = await SHARED_KERNEL.runCommand('template', ['restyle'], {
      'out-dir': eduDir,
      pack: 'education',
      title: 'Quy Trình Ôn Tập Chủ Động',
      points: 'Đọc lướt khung chương;Tự đặt câu hỏi;Hệ thống hóa bằng sơ đồ;Kiểm tra ngắt quãng',
    });
    assert.equal(eduRes.count, 4);
    assert.ok(fs.existsSync(path.join(eduDir, 'rough-whiteboard', 'rough.min.js')));

    // Verify invalid pack throws INPUT_INVALID
    await assert.rejects(
      () =>
        SHARED_KERNEL.runCommand('template', ['restyle'], {
          'out-dir': path.join(TMP_ROOT, 'bad-pack'),
          pack: 'non-existent-pack',
        }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );
  });

  test('5. MCP reels_template_restyle and reels_template_ls execute cleanly through JSON-RPC kernel handler', async () => {
    const mcpCtx = {
      serverName: 'reels-studio',
      serverVersion: SHARED_KERNEL.version,
      tools: SHARED_KERNEL.mcpTools,
      resources: SHARED_KERNEL.mcpResources,
    };

    const toolsListReply = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
      mcpCtx,
    );
    const toolNames = new Set(toolsListReply.result.tools.map((t) => t.name));
    assert.ok(toolNames.has('reels_template_ls'));
    assert.ok(toolNames.has('reels_template_render'));
    assert.ok(toolNames.has('reels_template_restyle'));

    // Call reels_template_ls with search filter via MCP
    const lsReply = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'reels_template_ls',
          arguments: { category: 'ads', search: 'flash sale' },
        },
      },
      mcpCtx,
    );
    assert.equal(lsReply.result.isError, false);
    const lsPayload = JSON.parse(lsReply.result.content[0].text);
    assert.equal(lsPayload.count, 1);
    assert.equal(lsPayload.templates[0].id, 'ecommerce-flash-sale');

    // Call reels_template_restyle via MCP
    const mcpOutDir = path.join(TMP_ROOT, 'mcp-restyle-creator');
    const mcpPoints = [
      'Ghi lại trải nghiệm thực tế mỗi tuần',
      'Đúc kết thành khung hành động 3 bước',
      'Tặng biểu mẫu thực hành ngay dưới bình luận',
    ];
    const restyleReply = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'reels_template_restyle',
          arguments: {
            out_dir: mcpOutDir,
            pack: 'creator',
            title: 'Xây Kênh Chuyên Gia Bền Vững',
            kicker: 'NHÂN HIỆU THỰC CHIẾN',
            points: mcpPoints,
            duration: 12,
          },
        },
      },
      mcpCtx,
    );

    assert.equal(restyleReply.result.isError, false, restyleReply.result.content[0]?.text);
    const restylePayload = JSON.parse(restyleReply.result.content[0].text);
    assert.equal(restylePayload.mode, 'restyle');
    assert.equal(restylePayload.pack, 'creator');
    assert.equal(restylePayload.count, 4);
    assert.ok(fs.existsSync(restylePayload.gallery));

    for (const style of restylePayload.styles) {
      const html = fs.readFileSync(style.html, 'utf8');
      assert.ok(html.includes('Xây Kênh Chuyên Gia Bền Vững'));
      for (const pt of mcpPoints) {
        assert.ok(html.includes(pt), `MCP restyle style ${style.template} missing point "${pt}"`);
      }
    }
  });
});
