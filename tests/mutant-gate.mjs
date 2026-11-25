#!/usr/bin/env node
// AgentCut v2.0 — 3-Mutant Verification Gate
// Verifies: (0) clean build PASSES 100%, and (1..3) 3 deliberate security/business-rule mutants are KILLED (FAIL).

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function copyTree(src, dest) {
  fs.cpSync(src, dest, { recursive: true });
}

function createTempCopy(label) {
  const dir = fs.mkdtempSync(path.join('/tmp', `agentcut-mutant-${label}-`));
  for (const item of ['bin', 'engine', 'skills', 'tests', 'package.json', 'LICENSE']) {
    const src = path.join(REPO_ROOT, item);
    if (fs.existsSync(src)) {
      copyTree(src, path.join(dir, item));
    }
  }
  return dir;
}

function runSuite(cwd) {
  const res = spawnSync(process.execPath, ['--test', 'tests/agentcut-v2.test.mjs'], {
    cwd,
    encoding: 'utf8',
    timeout: 180_000,
  });
  return { ok: res.status === 0, status: res.status, output: `${res.stdout}\n${res.stderr}` };
}

const MUTANTS = [
  {
    id: 'M1-watermark-guard',
    description: 'Disable watermark: true rejection in engine/modules/video.mjs',
    file: 'engine/modules/video.mjs',
    mutate(content) {
      const target = 'if (plan.watermark !== undefined && plan.watermark !== false && plan.watermark !== null)';
      if (!content.includes(target)) throw new Error('Mutant 1 anchor not found');
      return content.replace(target, 'if (false)');
    },
  },
  {
    id: 'M2-review-staleness-and-self-approval',
    description: 'Disable review SHA-256 staleness & author==reviewer guard in engine/modules/quality.mjs',
    file: 'engine/modules/quality.mjs',
    mutate(content) {
      const t1 = 'if (currentHash !== f.sha256)';
      const t2 = 'if (author.toLowerCase() === reviewer.toLowerCase())';
      if (!content.includes(t1) || !content.includes(t2)) throw new Error('Mutant 2 anchor not found');
      return content.replace(t1, 'if (false)').replace(t2, 'if (false)');
    },
  },
  {
    id: 'M3-source-hardlink-guard',
    description: 'Disable guardNotOverwriteSource protection in engine/core/paths.mjs',
    file: 'engine/core/paths.mjs',
    mutate(content) {
      const target = 'export function guardNotOverwriteSource(outPath, sources = []) {';
      if (!content.includes(target)) throw new Error('Mutant 3 anchor not found');
      return content.replace(target, `${target}\n  return path.resolve(outPath);`);
    },
  },
];

async function main() {
  const report = { clean: null, mutants: [], killed: 0, total: MUTANTS.length };

  // 0. Verify clean build PASSES 100%
  const cleanRes = runSuite(REPO_ROOT);
  report.clean = { passed: cleanRes.ok, exit_code: cleanRes.status };
  if (!cleanRes.ok) {
    process.stdout.write(`${JSON.stringify({ ok: false, phase: 'clean', report }, null, 2)}\n`);
    process.stderr.write(cleanRes.output);
    process.exit(1);
  }

  // 1..3. Verify every mutant is KILLED (test suite exits non-zero)
  for (const m of MUTANTS) {
    const tmpDir = createTempCopy(m.id);
    try {
      const targetPath = path.join(tmpDir, m.file);
      const original = fs.readFileSync(targetPath, 'utf8');
      const mutated = m.mutate(original);
      fs.writeFileSync(targetPath, mutated, 'utf8');

      const res = runSuite(tmpDir);
      const killed = !res.ok;
      if (killed) report.killed++;
      report.mutants.push({
        id: m.id,
        description: m.description,
        killed,
        exit_code: res.status,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  const allKilled = report.killed === report.total;
  process.stdout.write(`${JSON.stringify({ ok: allKilled, summary: `${report.killed}/${report.total} killed`, report }, null, 2)}\n`);
  process.exit(allKilled ? 0 : 1);
}

main().catch((err) => {
  process.stderr.write(`${err.stack || err.message}\n`);
  process.exit(1);
});
