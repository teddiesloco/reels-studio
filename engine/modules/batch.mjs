// Reels Studio v2.2 — Bounded-Concurrency Batch Runner Module

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError, asReelsStudioError } from '../core/errors.mjs';
import { parseCliArgs } from '../core/kernel.mjs';
import { redactText } from '../core/paths.mjs';

export const BATCH_ALLOWED_COMMANDS = Object.freeze(
  new Set([
    'auto-edit',
    'split-podcast',
    'cut-silence',
    'audio-enhance',
    'mobile-copy',
    'vi-script',
    'synth',
    'mix',
    'compose',
    'deliver',
    'check',
    'capcut',
    'storyboard',
    'image',
    'concept',
    'inspect',
    'talking-head',
    'highlight-peaks',
    'split-gta',
    'atomize',
    'hooks',
    'marketing-kit',
    'remotion-bridge',
    'export-multi',
    'insert-broll',
    'safe-cut',
    'fx',
    'styles',
    'theme-swap',
    'product-video',
    'doc-video',
    'screen-edit',
    'podcast-viz',
    'dub',
    'channel',
    'score',
    'brand',
    'character',
    'blueprint',
    'detect-key',
    'tonal-synth',
    'tonal-auto',
  ]),
);

const MIN_CONCURRENCY = 1;
const MAX_CONCURRENCY = 4;
const DEFAULT_CONCURRENCY = 2;

export function parseConcurrency(rawVal = DEFAULT_CONCURRENCY) {
  const str = String(rawVal).trim();
  const num = Number.parseInt(str, 10);
  if (!Number.isFinite(num) || str !== String(num) || num < MIN_CONCURRENCY || num > MAX_CONCURRENCY) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --concurrency "${rawVal}": must be an integer within [${MIN_CONCURRENCY}, ${MAX_CONCURRENCY}]`,
      { hint: 'Recommended concurrency is 2 for 8 GB laptops.' },
    );
  }
  return num;
}

export function validateBatchManifest(rawManifest) {
  if (!rawManifest || typeof rawManifest !== 'object' || Array.isArray(rawManifest)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Batch manifest must be a JSON object with a "jobs" array');
  }
  if (!Array.isArray(rawManifest.jobs) || rawManifest.jobs.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Batch manifest "jobs" must be a non-empty array');
  }

  const seenIds = new Set();
  const validatedJobs = rawManifest.jobs.map((job, idx) => {
    if (!job || typeof job !== 'object' || Array.isArray(job)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `jobs[${idx}] must be an object`);
    }
    if (typeof job.id !== 'string' || !job.id.trim()) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `jobs[${idx}].id must be a non-empty string`);
    }
    const id = job.id.trim();
    if (seenIds.has(id)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Duplicate job id in batch manifest: "${id}"`);
    }
    seenIds.add(id);

    if (typeof job.command !== 'string' || !job.command.trim()) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `jobs[${idx}].command must be a non-empty string`);
    }
    const command = job.command.trim();
    if (!BATCH_ALLOWED_COMMANDS.has(command)) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Job "${id}" uses disallowed batch command "${command}"`,
        { hint: `Allowed batch commands: ${[...BATCH_ALLOWED_COMMANDS].join(', ')}` },
      );
    }

    if (!Array.isArray(job.args) || !job.args.every((a) => typeof a === 'string')) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `jobs[${idx}].args must be an array of strings`);
    }

    return { id, command, args: [...job.args] };
  });

  return validatedJobs;
}

export async function runBatchJobs({ jobs, concurrency, runJob }) {
  const results = new Array(jobs.length);
  let nextIdx = 0;

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= jobs.length) return;
      const job = jobs[idx];
      const startedAt = Date.now();
      try {
        const output = await runJob(job.command, job.args);
        results[idx] = {
          id: job.id,
          command: job.command,
          ok: true,
          duration_ms: Date.now() - startedAt,
          output_or_error: output,
        };
      } catch (err) {
        const ace = asReelsStudioError(err);
        results[idx] = {
          id: job.id,
          command: job.command,
          ok: false,
          duration_ms: Date.now() - startedAt,
          output_or_error: {
            code: ace.code,
            message: redactText(ace.message || ''),
            hint: redactText(ace.hint || ''),
          },
        };
      }
    }
  }

  const poolSize = Math.min(concurrency, jobs.length);
  await Promise.all(Array.from({ length: poolSize }, () => worker()));

  const okCount = results.filter((r) => r.ok).length;
  const failedCount = results.length - okCount;

  return {
    ok: failedCount === 0,
    command: 'batch',
    concurrency,
    total: results.length,
    ok_count: okCount,
    failed_count: failedCount,
    results,
  };
}

export default {
  name: 'batch',
  version: '2.2.0',
  provides: ['batch'],
  needs: ['env'],

  register(api) {
    api.registerService('batch', {
      BATCH_ALLOWED_COMMANDS,
      parseConcurrency,
      validateBatchManifest,
      runBatchJobs,
    });

    api.registerCommand({
      name: 'batch',
      summary: 'Execute a bounded-concurrency batch manifest of allowlisted Reels Studio jobs',
      usage: 'reels-studio batch --manifest <batch.json> [--concurrency 2] [--dry-run]',
      async run(ctx) {
        const { kernel, flags } = ctx;
        const manifestArg = flags.manifest ? String(flags.manifest) : '';
        if (!manifestArg) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--manifest <batch.json> is required');
        }

        const absManifest = path.resolve(manifestArg);
        if (!fs.existsSync(absManifest) || !fs.statSync(absManifest).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Batch manifest not found: ${manifestArg}`);
        }

        let rawManifest;
        try {
          rawManifest = JSON.parse(fs.readFileSync(absManifest, 'utf8').replace(/^\uFEFF/, ''));
        } catch {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in batch manifest: ${manifestArg}`);
        }

        const jobs = validateBatchManifest(rawManifest);
        const concurrency = parseConcurrency(flags.concurrency ?? rawManifest.concurrency ?? DEFAULT_CONCURRENCY);

        if (flags['dry-run']) {
          return {
            ok: true,
            command: 'batch',
            dry_run: true,
            manifest: absManifest,
            concurrency,
            total: jobs.length,
            jobs: jobs.map((j, idx) => ({
              index: idx,
              id: j.id,
              command: j.command,
              args: j.args,
            })),
          };
        }

        const runJob = typeof ctx.run === 'function'
          ? (cmd, rawArgs) => ctx.run(cmd, rawArgs)
          : (cmd, rawArgs) => {
              const parsed = parseCliArgs(rawArgs);
              return kernel.runCommand(cmd, parsed.positionals, parsed.flags, { rawArgv: [cmd, ...rawArgs] });
            };

        const report = await runBatchJobs({ jobs, concurrency, runJob });
        return { ...report, manifest: absManifest };
      },
    });
  },
};
