// Reels Studio v4.1 — Quickstart Wizard, 30 Vietnamese Director Prompts & 1-Click Studio UX Test Suite

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { ERROR_CODES, ReelsStudioError } from '../engine/core/errors.mjs';
import { createKernel } from '../engine/core/kernel.mjs';
import {
  DIRECTOR_PROMPTS,
  PROMPT_CATEGORIES,
  QUICK_GOALS,
  autoDetectGoal,
  stripVietnameseDiacritics,
} from '../engine/modules/quickstart.mjs';
import { createStudioServer } from '../engine/modules/workbench.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

let TMP_ROOT = '';

async function loadKernelWithQuickstart() {
  const defaultKernel = await createKernel();
  if (defaultKernel.commands.has('quick') && defaultKernel.commands.has('prompts')) {
    return defaultKernel;
  }
  return createKernel({
    moduleEntries: [
      '../modules/env.mjs',
      '../modules/scenes.mjs',
      '../modules/templates.mjs',
      '../modules/script-qa.mjs',
      '../modules/quickstart.mjs',
    ],
  });
}

before(() => {
  TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v41-quickstart-'));
});

after(() => {
  if (TMP_ROOT && fs.existsSync(TMP_ROOT)) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
});

describe('Reels Studio v4.1 — Suite 1: Quickstart Wizard (reels quick + MCP reels_quick)', () => {
  test('1. Kernel activates quickstart plugin cleanly with quick & prompts commands and MCP tools', async () => {
    const kernel = await loadKernelWithQuickstart();
    const rec = kernel.plugins.find((p) => p.name === 'quickstart');
    assert.ok(rec, 'quickstart plugin record must exist');
    assert.equal(rec.status, 'active');
    assert.deepEqual(rec.provides, ['quickstart']);
    assert.deepEqual(rec.needs, ['env', 'templates', 'script-qa']);
    assert.ok(kernel.commands.has('quick'));
    assert.ok(kernel.commands.has('prompts'));

    const toolNames = new Set(kernel.mcpTools.map((t) => t.name));
    assert.ok(toolNames.has('reels_quick'));
    assert.ok(toolNames.has('reels_prompts'));
    assert.equal(QUICK_GOALS.length, 8);
  });

  test('2. reels quick auto-detects >= 7 Vietnamese goals/industries, selects valid templates & builds validated 35-45 word scripts', async () => {
    const kernel = await loadKernelWithQuickstart();
    const tplLs = await kernel.runCommand('template', ['ls'], {});
    const validTemplateIds = new Set(tplLs.templates.map((t) => t.id));

    const cases = [
      {
        topic: 'Căn hộ mới gần vành đai 3 kết nối trung tâm',
        expectedGoal: 'bds',
        expectedTemplates: ['bds-map-3d', 'realestate-roi-sheet'],
      },
      {
        topic: 'Quán cà phê sân vườn mới mở ưu đãi combo món sáng',
        expectedGoal: 'fnb',
        expectedTemplates: ['fnb-menu-promo', 'step-by-step-recipe', 'comic-hype'],
      },
      {
        topic: 'Shop thời trang giảm giá chốt đơn cuối tuần',
        expectedGoal: 'ban-hang',
        expectedTemplates: ['ecommerce-flash-sale', 'before-after-case', 'comic-hype'],
      },
      {
        topic: 'Ra mắt phần mềm AI Agent tự động viết code cho lập trình viên',
        expectedGoal: 'cong-nghe',
        expectedTemplates: ['saas-feature-bento', 'isometric-keynote'],
      },
      {
        topic: 'Cắt đoạn podcast tâm sự cùng chuyên gia tâm lý',
        expectedGoal: 'podcast',
        expectedTemplates: ['podcast-quote-audiogram', 'personal-brand-story', 'elevated-editorial'],
      },
      {
        topic: 'Bài giảng tiếng Anh giao tiếp công sở và nghiên cứu từ vựng',
        expectedGoal: 'hoc-thuat',
        expectedTemplates: ['bilingual-edu', 'paper-arxiv-walkthrough'],
      },
      {
        topic: 'Ai cũng nên giữ thói quen đọc sách 20 phút mỗi sáng',
        expectedGoal: 'chia-se',
        expectedTemplates: ['elevated-editorial', 'personal-brand-story', 'papercut-reel'],
      },
    ];

    for (const c of cases) {
      assert.equal(autoDetectGoal(c.topic), c.expectedGoal, `autoDetectGoal mismatch for: ${c.topic}`);
      const res = await kernel.runCommand('quick', [c.topic], {});
      assert.equal(res.ok, true);
      assert.equal(res.detected_goal, c.expectedGoal);
      assert.ok(validTemplateIds.has(res.recommended_template), `Recommended template ${res.recommended_template} must exist in template ls`);
      assert.ok(
        c.expectedTemplates.includes(res.recommended_template),
        `Expected ${res.recommended_template} to be one of ${c.expectedTemplates.join(', ')} for goal ${c.expectedGoal}`,
      );
      assert.equal(res.zero_watermark, true);
      assert.equal(res.zero_paywall, true);

      // Script pacing & hook constraints
      assert.ok(res.script.hook_word_count <= 8, `Hook must be <= 8 words, got ${res.script.hook_word_count}: "${res.script.hook}"`);
      assert.equal(res.script.points.length, 3);
      assert.ok(
        res.script.word_count >= 35 && res.script.word_count <= 45,
        `Starter narration should be ~35-45 words, got ${res.script.word_count}: "${res.script.narration}"`,
      );
      assert.equal(res.script.qa_verdict, 'ready');
      assert.ok(res.script.qa_score >= 85, `Expected QA score >= 85, got ${res.script.qa_score}`);
    }
  });

  test('3. reels quick --out-dir scaffolds real index.html, script.txt & quick-guide.json (3-step guide) + works via MCP tool', async () => {
    const kernel = await loadKernelWithQuickstart();
    const outDir = path.join(TMP_ROOT, 'quick-bds-demo');

    const res = await kernel.runCommand('quick', ['Dự án căn hộ xanh ven sông gần vành đai'], {
      'out-dir': outDir,
      duration: '14',
    });

    assert.equal(res.ok, true);
    assert.equal(res.detected_goal, 'bds');
    assert.equal(res.duration_sec, 14);
    assert.ok(fs.existsSync(path.join(outDir, 'index.html')));
    assert.ok(fs.existsSync(path.join(outDir, 'template-data.json')));
    assert.ok(fs.existsSync(path.join(outDir, 'script.txt')));
    assert.ok(fs.existsSync(path.join(outDir, 'quick-guide.json')));

    const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
    assert.ok(html.includes('window.seek'), 'Rendered quickstart index.html must expose deterministic window.seek');
    assert.ok(html.includes('Dự án căn hộ xanh ven sông gần vành đai'));

    const guide = JSON.parse(fs.readFileSync(path.join(outDir, 'quick-guide.json'), 'utf8'));
    assert.equal(guide.schema, 'reels-studio.quick-guide.v1');
    assert.equal(guide.zero_watermark, true);
    assert.equal(guide.zero_paywall, true);
    assert.equal(guide.detected_goal, 'bds');
    assert.equal(guide.next_steps_vi.length, 3);
    assert.ok(guide.next_steps_vi[0].command.includes('reels tts'));
    assert.ok(guide.next_steps_vi[1].command.includes('reels theme-swap'));
    assert.ok(guide.next_steps_vi[2].command.includes('reels studio'));

    // MCP reels_quick invocation
    const mcpQuick = kernel.mcpTools.find((t) => t.name === 'reels_quick');
    const mcpOutDir = path.join(TMP_ROOT, 'quick-mcp-fnb');
    const mcpRes = await mcpQuick.handler({
      topic: 'Quán trà sữa nướng mới mở giảm 20%',
      out_dir: mcpOutDir,
      duration: 12,
    });
    assert.equal(mcpRes.detected_goal, 'fnb');
    assert.ok(fs.existsSync(path.join(mcpOutDir, 'index.html')));
    assert.ok(fs.existsSync(path.join(mcpOutDir, 'quick-guide.json')));

    // Input validation guards
    await assert.rejects(
      () => kernel.runCommand('quick', [''], {}),
      (err) => err instanceof ReelsStudioError && err.code === ERROR_CODES.INPUT_INVALID,
    );
    await assert.rejects(
      () => kernel.runCommand('quick', ['Chủ đề thử nghiệm'], { goal: 'khong-ton-tai' }),
      (err) => err instanceof ReelsStudioError && err.code === ERROR_CODES.INPUT_INVALID,
    );
    await assert.rejects(
      () => kernel.runCommand('quick', ['Chủ đề thử nghiệm'], { template: 'non-existent-tpl' }),
      (err) => err instanceof ReelsStudioError && err.code === ERROR_CODES.INPUT_INVALID,
    );
  });
});

describe('Reels Studio v4.1 — Suite 2: 30 Built-In Vietnamese Director Prompts (reels prompts + MCP reels_prompts)', () => {
  test('4. reels prompts ls exposes 30 prompts across 6 categories, accent-insensitive search & clean variable filling', async () => {
    const kernel = await loadKernelWithQuickstart();

    const allRes = await kernel.runCommand('prompts', ['ls'], {});
    assert.equal(allRes.ok, true);
    assert.ok(allRes.total >= 30, `Expected >= 30 built-in prompts, got ${allRes.total}`);
    assert.equal(allRes.prompts.length, DIRECTOR_PROMPTS.length);
    assert.equal(PROMPT_CATEGORIES.length, 6);

    const expectedCats = ['ban-hang', 'xay-kenh', 'bat-dong-san', 'fnb-local', 'cat-clip-podcast', '3d-ban-do'];
    for (const cat of expectedCats) {
      const catRes = await kernel.runCommand('prompts', ['ls'], { category: cat });
      assert.ok(catRes.count >= 5, `Category ${cat} must contain >= 5 prompts, got ${catRes.count}`);
      assert.ok(catRes.prompts.every((p) => p.category === cat));
    }

    // Verify 4-part Director structure & variable contract on every single prompt
    const seenIds = new Set();
    for (const p of allRes.prompts) {
      assert.ok(!seenIds.has(p.id), `Duplicate prompt id: ${p.id}`);
      seenIds.add(p.id);
      assert.deepEqual(p.variables, ['topic', 'niche', 'cta']);
      assert.ok(p.title_vi.length > 10);
      assert.ok(p.recommended_command.includes('reels '));
      assert.ok(p.prompt_template.includes('{{topic}}'));
      assert.ok(p.prompt_template.includes('{{niche}}'));
      assert.ok(p.prompt_template.includes('{{cta}}'));
      assert.ok(p.prompt_template.includes('[1.'));
      assert.ok(p.prompt_template.includes('[2.'));
      assert.ok(p.prompt_template.includes('[3.'));
      assert.ok(p.prompt_template.includes('[4.'));
    }

    // Accent-insensitive Vietnamese search (--search)
    assert.equal(stripVietnameseDiacritics('Bất Động Sản & Bản Đồ 3D'), 'bat dong san & ban do 3d');
    const searchNoAccent = await kernel.runCommand('prompts', ['ls'], { search: 'ca phe' });
    const searchWithAccent = await kernel.runCommand('prompts', ['ls'], { search: 'cà phê' });
    assert.ok(searchNoAccent.count >= 1, 'Accentless search "ca phe" must find F&B coffee prompt');
    assert.equal(searchNoAccent.count, searchWithAccent.count);

    const searchPapercut = await kernel.runCommand('prompts', ['ls'], { search: 'cat giay' });
    assert.ok(searchPapercut.count >= 1, 'Accentless search "cat giay" must match Hoạt hình cắt giấy');

    // prompts show <id>
    const shown = await kernel.runCommand('prompts', ['show', 'bh-01-pas-3s'], {});
    assert.equal(shown.ok, true);
    assert.equal(shown.prompt.id, 'bh-01-pas-3s');

    // prompts fill <id> with explicit topic, niche, cta
    const filled = await kernel.runCommand('prompts', ['fill', 'bh-02-so-sanh-4-lua-chon'], {
      topic: 'Máy pha cà phê viên nén mini cho văn phòng',
      niche: 'trưởng nhóm hành chính và dân công sở',
      cta: 'Nhắn Zalo nhận máy dùng thử 7 ngày miễn phí',
    });
    assert.equal(filled.ok, true);
    assert.ok(filled.filled_prompt.includes('Máy pha cà phê viên nén mini cho văn phòng'));
    assert.ok(filled.filled_prompt.includes('trưởng nhóm hành chính và dân công sở'));
    assert.ok(filled.filled_prompt.includes('Nhắn Zalo nhận máy dùng thử 7 ngày miễn phí'));
    assert.ok(!filled.filled_prompt.includes('{{'));
    assert.ok(filled.cli_command.includes('Máy pha cà phê viên nén mini cho văn phòng'));
    assert.ok(!filled.cli_command.includes('{{'));

    // prompts fill <id> via MCP tool with only topic (auto-fills sensible Vietnamese defaults for niche & cta)
    const mcpPrompts = kernel.mcpTools.find((t) => t.name === 'reels_prompts');
    const mcpFill = await mcpPrompts.handler({
      action: 'fill',
      id: 'td-01-hoat-hinh-cat-giay-3-lop',
      topic: 'Hiệu ứng lãi kép của thói quen đọc sách',
    });
    assert.equal(mcpFill.ok, true);
    assert.ok(mcpFill.filled_prompt.includes('Hiệu ứng lãi kép của thói quen đọc sách'));
    assert.ok(!mcpFill.filled_prompt.includes('{{'));
    assert.ok(!mcpFill.cli_command.includes('{{'));
  });
});

describe('Reels Studio v4.1 — Suite 3: Studio Web UX (quickPromptGallery, 1-Click Copy, Inline JS Syntax & Zero-CJK)', () => {
  test('5. studio.html renders quickPromptGallery, quickTopicInput, >= 12 viral cards, valid inline JS & Zero-CJK across v4.1 files', async () => {
    const projDir = path.join(TMP_ROOT, 'studio-v41-ux');
    fs.mkdirSync(projDir, { recursive: true });
    const kernel = await loadKernelWithQuickstart();
    const studio = await createStudioServer({ projectDir: projDir, port: 0, kernel });

    try {
      const res = await fetch(`http://${studio.host}:${studio.port}/?token=${encodeURIComponent(studio.token)}`);
      assert.equal(res.status, 200);
      const html = await res.text();

      for (const requiredMarker of [
        'id="quickPromptGallery"',
        'id="quickTopicInput"',
        'Bắt Đầu Nhanh: Chọn Mẫu Video &amp; Kho Prompt Tiếng Việt (1-Chạm)',
        'Bước 1: Chọn mục tiêu/mẫu',
        'Bước 2: Nhập chủ đề hoặc bấm Copy Prompt',
        'Bước 3: Xem thử &amp; Ghim sửa trực tiếp trên khung hình',
        'Bán hàng &amp; Ads',
        'BĐS &amp; Bản đồ 3D',
        'F&amp;B &amp; Cửa hàng',
        'Xây kênh Chuyên gia',
        'Cắt Clip Dài &amp; CapCut',
        'Hoạt hình 3D &amp; Cắt giấy',
        'Copy Prompt cho AI',
        'Copy Lệnh Chạy Ngay',
      ]) {
        assert.ok(html.includes(requiredMarker), `studio.html missing v4.1 UX marker: ${requiredMarker}`);
      }

      const cardMatches = html.match(/<article[^>]+class="quick-prompt-card"/g) || [];
      const copyPromptBtns = html.match(/<button[^>]+data-qaction="copy-prompt"/g) || [];
      const copyCmdBtns = html.match(/<button[^>]+data-qaction="copy-cmd"/g) || [];
      assert.ok(cardMatches.length >= 12, `Expected >= 12 quick-prompt-card elements, got ${cardMatches.length}`);
      assert.equal(copyPromptBtns.length, cardMatches.length);
      assert.equal(copyCmdBtns.length, cardMatches.length);

      // Parse inline <script> inside studio.html to guarantee 0 JS syntax errors
      const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
      assert.ok(scriptMatch && scriptMatch[1].length > 1000, 'Expected main inline <script> block in studio.html');
      assert.doesNotThrow(() => new vm.Script(scriptMatch[1], { filename: 'studio.html' }));
    } finally {
      await studio.close();
    }

    // Zero Chinese/Han characters across all v4.1 files
    const CJK_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
    for (const rel of [
      'engine/modules/quickstart.mjs',
      'engine/web/studio.html',
      'tests/v41-quickstart-ux.test.mjs',
    ]) {
      const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      assert.equal(CJK_RE.test(content), false, `Unexpected Han character found in ${rel}`);
    }
  });
});
