#!/usr/bin/env node
// Reels Studio v2.0 — 4-Mutant Verification Gate
// Verifies: (0) clean build PASSES 100%, and (1..4) all 4 security/business-rule mutants are independently KILLED by real test failures (# fail >= 1).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function copyTree(src, dest) {
  fs.cpSync(src, dest, {
    recursive: true,
    filter(p) {
      const base = path.basename(p);
      return base !== 'node_modules' && base !== '__pycache__';
    },
  });
}

function createTempCopy(label) {
  const dir = fs.mkdtempSync(path.join('/tmp', `reels-studio-mutant-${label}-`));
  for (const item of ['bin', 'engine', 'scripts', 'skills', 'tests', 'package.json', 'LICENSE']) {
    const src = path.join(REPO_ROOT, item);
    if (fs.existsSync(src)) {
      copyTree(src, path.join(dir, item));
    }
  }
  return dir;
}

function parseTapCounts(output) {
  const text = String(output || '');
  const passMatches = [...text.matchAll(/(?:^|\n)(?:#|ℹ)\s*pass\s+(\d+)/g)];
  const failMatches = [...text.matchAll(/(?:^|\n)(?:#|ℹ)\s*fail\s+(\d+)/g)];
  const passCount = passMatches.length ? Number.parseInt(passMatches[passMatches.length - 1][1], 10) : 0;
  const failCount = failMatches.length ? Number.parseInt(failMatches[failMatches.length - 1][1], 10) : 0;
  return { passCount, failCount };
}

// Strict TAP failed-block parser:
// - Every `not ok <N>` block MUST have a properly terminated YAML block (`---` followed by matching `...`).
// - Suite rollup blocks (`type: 'suite'` + `failureType: 'subtestsFailed'`) are containers, not leaf tests.
// - EVERY failed leaf `not ok` block MUST declare an explicit YAML key `/^\s+code:\s*'?ERR_ASSERTION'?\s*$/m`
//   (rejects unclosed YAML, arbitrary AssertionError text in error messages, or non-assertion failure codes).
export function hasAssertionKillInFailedTapBlock(output) {
  const lines = String(output || '').split(/\r?\n/);
  let leafFailures = 0;

  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*not ok\s+\d+\b/.test(lines[i])) continue;

    let j = i + 1;
    while (j < lines.length && lines[j].trim() === '') j++;
    if (j >= lines.length || !/^\s*---\s*$/.test(lines[j])) {
      return false; // missing YAML block
    }
    j++;
    const yamlLines = [];
    let closed = false;
    while (j < lines.length) {
      if (/^\s*\.\.\.\s*$/.test(lines[j])) {
        closed = true;
        break;
      }
      yamlLines.push(lines[j]);
      j++;
    }
    if (!closed) {
      return false; // unclosed YAML diagnostic block
    }

    const yamlBlock = yamlLines.join('\n');
    const isSuiteRollup =
      /^\s+type:\s*'?suite'?\s*$/m.test(yamlBlock) &&
      /^\s+failureType:\s*'?subtestsFailed'?\s*$/m.test(yamlBlock);
    if (isSuiteRollup) {
      i = j;
      continue;
    }

    leafFailures++;
    if (!/^\s+code:\s*'?ERR_ASSERTION'?\s*$/m.test(yamlBlock)) {
      return false; // failed leaf block is NOT an explicit ERR_ASSERTION failure
    }
    i = j;
  }

  return leafFailures >= 1;
}

function runSuiteAsync(cwd, timeoutMs = 360_000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', 'tests/reels-studio.test.mjs'], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {}
    }, timeoutMs);
    timer.unref?.();

    child.stdout.on('data', (c) => out.push(c));
    child.stderr.on('data', (c) => err.push(c));
    child.on('close', (code) => {
      clearTimeout(timer);
      const output = `${Buffer.concat(out).toString('utf8')}\n${Buffer.concat(err).toString('utf8')}`;
      const { passCount, failCount } = parseTapCounts(output);
      resolve({
        ok: code === 0 && !timedOut && failCount === 0 && passCount > 0,
        status: code,
        timedOut,
        passCount,
        failCount,
        output,
      });
    });
  });
}

const MUTANTS = [
  {
    id: 'M1-watermark-guard',
    description: 'Disable watermark: true rejection in engine/modules/video.mjs',
    file: 'engine/modules/video.mjs',
    mutate(content) {
      const target = 'if (plan.watermark !== undefined && plan.watermark !== false && plan.watermark !== null)';
      if (!content.includes(target)) throw new Error('M1 anchor not found');
      return content.replace(target, 'if (false)');
    },
  },
  {
    id: 'M2a-review-self-approval',
    description: 'Disable author == reviewer self-approval guard in engine/modules/quality.mjs',
    file: 'engine/modules/quality.mjs',
    mutate(content) {
      const target = 'if (author.toLowerCase() === reviewer.toLowerCase())';
      if (!content.includes(target)) throw new Error('M2a anchor not found');
      return content.replace(target, 'if (false)');
    },
  },
  {
    id: 'M2b-review-sha256-staleness',
    description: 'Disable SHA-256 mismatch staleness check in engine/modules/quality.mjs',
    file: 'engine/modules/quality.mjs',
    mutate(content) {
      const target = 'if (currentHash !== f.sha256)';
      if (!content.includes(target)) throw new Error('M2b anchor not found');
      return content.replace(target, 'if (false)');
    },
  },
  {
    id: 'M3-source-hardlink-guard',
    description: 'Disable guardNotOverwriteSource protection in engine/core/paths.mjs',
    file: 'engine/core/paths.mjs',
    mutate(content) {
      const target = 'export function guardNotOverwriteSource(outPath, sources = []) {';
      if (!content.includes(target)) throw new Error('M3 anchor not found');
      return content.replace(target, `${target}\n  return path.resolve(outPath);`);
    },
  },
];

async function runMutant(m) {
  const tmpDir = createTempCopy(m.id);
  try {
    const targetPath = path.join(tmpDir, m.file);
    const original = fs.readFileSync(targetPath, 'utf8');
    const mutated = m.mutate(original);
    fs.writeFileSync(targetPath, mutated, 'utf8');

    const res = await runSuiteAsync(tmpDir);
    // Require genuine assertion kill inside a TAP `not ok` YAML diagnostic block (+ # fail >= 1 + pass >= 1 + no timeout)
    const assertionKill = hasAssertionKillInFailedTapBlock(res.output);
    const killed = !res.ok && !res.timedOut && res.failCount >= 1 && res.passCount >= 1 && assertionKill;
    return {
      id: m.id,
      description: m.description,
      killed,
      assertion_kill: assertionKill,
      exit_code: res.status,
      pass_count: res.passCount,
      fail_count: res.failCount,
      timed_out: res.timedOut,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const report = { clean: null, mutants: [], killed: 0, total: MUTANTS.length };

  // 0. Verify clean build PASSES 100%
  const cleanRes = await runSuiteAsync(REPO_ROOT);
  report.clean = {
    passed: cleanRes.ok,
    exit_code: cleanRes.status,
    pass_count: cleanRes.passCount,
    fail_count: cleanRes.failCount,
  };
  if (!cleanRes.ok) {
    process.stdout.write(`${JSON.stringify({ ok: false, phase: 'clean', report }, null, 2)}\n`);
    process.stderr.write(cleanRes.output);
    process.exit(1);
  }

  // 1..4. Run mutants sequentially to avoid multi-threaded libx264 CPU/RAM thrashing
  for (const m of MUTANTS) {
    const r = await runMutant(m);
    if (r.killed) report.killed++;
    report.mutants.push(r);
  }

  const allKilled = report.killed === report.total;
  process.stdout.write(
    `${JSON.stringify({ ok: allKilled, summary: `${report.killed}/${report.total} killed`, report }, null, 2)}\n`,
  );
  process.exit(allKilled ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`${err.stack || err.message}\n`);
    process.exit(1);
  });
}
