import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const BUNDLED_IART_SKILLS = [
  'iart-repo-launch-video',
  'iart-talking-head-b-roll',
  'iart-chart-animation',
  'iart-animated-infographic',
  'iart-javascript-animation',
];

const ALL_CONSOLIDATED_SKILLS = [
  'canvas-video-animate',
  ...BUNDLED_IART_SKILLS,
  'threejs-3d-director',
];

describe('Reels Studio v4.2 — Consolidated Procedural Video, Motion Skills & 3D Hub Bundle', () => {
  test('1. All 7 consolidated video/motion/3D skills exist with SKILL.md <= 4096 B, LICENSE, 0 CJK, 0 /Users/ leaks, and 0 empty files', () => {
    const hanRe = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
    const localUserPathRe = /\/Users\/[a-zA-Z0-9._-]+/;

    for (const skill of ALL_CONSOLIDATED_SKILLS) {
      const dir = path.join(REPO_ROOT, 'skills', skill);
      assert.ok(fs.existsSync(dir), `Missing skill directory: skills/${skill}`);

      const skillMdPath = path.join(dir, 'SKILL.md');
      assert.ok(fs.existsSync(skillMdPath), `Missing SKILL.md in skills/${skill}`);
      const size = fs.statSync(skillMdPath).size;
      assert.ok(size > 200 && size <= 4096, `skills/${skill}/SKILL.md must be 201..4096 bytes, got ${size}`);

      const licensePath = path.join(dir, 'LICENSE');
      assert.ok(fs.existsSync(licensePath), `Missing LICENSE in skills/${skill}`);

      if (BUNDLED_IART_SKILLS.includes(skill)) {
        const playbookPath = path.join(dir, 'PLAYBOOK.md');
        assert.ok(fs.existsSync(playbookPath), `Missing PLAYBOOK.md in skills/${skill}`);
        assert.ok(fs.statSync(playbookPath).size > 4096, `PLAYBOOK.md in skills/${skill} should preserve full upstream manual`);
        assert.ok(fs.existsSync(path.join(dir, 'NOTICE')), `Missing NOTICE in skills/${skill}`);
      }

      const walk = (cur) => {
        for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
          const full = path.join(cur, entry.name);
          if (entry.isDirectory()) {
            walk(full);
            continue;
          }
          const st = fs.statSync(full);
          const rel = path.relative(REPO_ROOT, full);
          assert.ok(st.size > 0, `Empty 0-byte file should not be shipped: ${rel}`);
          const ext = path.extname(entry.name).toLowerCase();
          if (['.md', '.mjs', '.js', '.py', '.sh', '.html', '.css', '.json', '.txt'].includes(ext) || entry.name === 'LICENSE' || entry.name === 'NOTICE') {
            const text = fs.readFileSync(full, 'utf8');
            assert.equal(hanRe.test(text), false, `CJK character found in ${rel}`);
            assert.equal(localUserPathRe.test(text), false, `Hardcoded /Users/ path found in ${rel}`);
          }
        }
      };
      walk(dir);
    }
  });

  test('2. NOTICE and companion doc record full MIT attribution for all consolidated video packs', () => {
    const notice = fs.readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    assert.ok(notice.includes('https://github.com/cth9191/animate'), 'NOTICE missing cth9191/animate attribution');
    assert.ok(notice.includes('https://github.com/iart-ai/motion-skills'), 'NOTICE missing iart-ai/motion-skills attribution');
    assert.ok(notice.includes('skills/threejs-3d-director/'), 'NOTICE missing threejs-3d-director attribution');

    const doc = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'procedural-canvas-and-motion-packs.md'), 'utf8');
    for (const skill of ALL_CONSOLIDATED_SKILLS) {
      assert.ok(doc.includes(`skills/${skill}/`), `Companion doc missing reference to skills/${skill}/`);
    }
  });

  test('3. Bundled iart-talking-head-b-roll timing unit tests pass (8/8)', () => {
    const testFile = path.join(REPO_ROOT, 'skills', 'iart-talking-head-b-roll', 'scripts', 'timing.test.mjs');
    const r = spawnSync(process.execPath, ['--test', testFile], { encoding: 'utf8' });
    assert.equal(r.status, 0, `timing.test.mjs failed:\n${r.stdout}\n${r.stderr}`);
  });
});
