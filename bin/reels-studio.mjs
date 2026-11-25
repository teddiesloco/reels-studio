#!/usr/bin/env node
// Reels Studio v2.0 — CLI Entrypoint (MIT, Node.js >= 20 ESM, zero runtime deps)

import { asReelsStudioError, ReelsStudioError, ERROR_CODES } from '../engine/core/errors.mjs';
import { createKernel, parseCliArgs, VERSION, ZERO_PAYWALL } from '../engine/core/kernel.mjs';
import { redactDeep, redactText } from '../engine/core/paths.mjs';

function formatJson(obj, pretty) {
  return pretty ? JSON.stringify(obj, null, 2) : JSON.stringify(obj);
}

function sanitizeErrorPayload(ace) {
  const raw = ace.toJSON();
  const out = {
    code: raw.code,
    message: redactText(raw.message || ''),
    hint: redactText(raw.hint || ''),
  };
  if (raw.detail !== undefined) {
    out.detail = redactDeep(raw.detail);
  }
  return out;
}

function buildHelpText(kernel) {
  const lines = [
    `Reels Studio v${VERSION} (MIT) — Modular Open-Source AI-Agent Video Studio`,
    '',
    'Usage:',
    '  reels-studio <command> [subcommand] [options] [--json] [--pretty]',
    '',
    'Commands:',
  ];
  const entries = [...kernel.commands.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const cmd of entries) {
    lines.push(`  ${cmd.name.padEnd(16)} ${cmd.summary || ''}`);
  }
  lines.push('');
  lines.push('Global options:');
  lines.push('  --json           Compact single-line JSON output (default)');
  lines.push('  --pretty         Pretty-printed JSON output');
  lines.push('  --version, -v    Print version');
  lines.push('  --help, -h       Print help');
  return lines.join('\n');
}

async function main() {
  const rawArgv = process.argv.slice(2);
  const { positionals, flags } = parseCliArgs(rawArgv);
  const pretty = Boolean(flags.pretty);

  const major = Number.parseInt(process.versions.node.split('.')[0], 10);
  if (!Number.isFinite(major) || major < 20) {
    const err = new ReelsStudioError(
      ERROR_CODES.TOOL_MISSING,
      `Node.js >= 20 required (detected ${process.versions.node})`,
      { exitCode: 2, hint: 'Upgrade Node.js to v20 or newer.' },
    );
    process.stdout.write(`${formatJson({ ok: false, command: null, error: sanitizeErrorPayload(err) }, pretty)}\n`);
    process.exitCode = err.exitCode;
    return;
  }

  if (flags.version && positionals.length === 0) {
    const payload = { ok: true, command: 'version', name: 'reels-studio', version: VERSION, license: 'MIT', zero_paywall: ZERO_PAYWALL };
    process.stdout.write(`${formatJson(payload, pretty)}\n`);
    return;
  }

  const kernel = await createKernel();

  if (positionals.length === 0 || (flags.help && positionals.length === 0)) {
    if (flags.json) {
      const payload = {
        ok: true,
        command: 'help',
        version: VERSION,
        zero_paywall: ZERO_PAYWALL,
        commands: [...kernel.commands.values()].map((c) => ({
          name: c.name,
          module: c.module,
          summary: c.summary || '',
          usage: c.usage || '',
        })),
      };
      process.stdout.write(`${formatJson(payload, pretty)}\n`);
    } else {
      process.stdout.write(`${buildHelpText(kernel)}\n`);
    }
    return;
  }

  const commandName = positionals[0];
  const commandArgs = positionals.slice(1);

  if (flags.help) {
    const cmd = kernel.commands.get(commandName);
    if (!cmd) {
      const err = new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown command: "${commandName}"`);
      process.stdout.write(`${formatJson({ ok: false, command: commandName, error: sanitizeErrorPayload(err) }, pretty)}\n`);
      process.exitCode = err.exitCode;
      return;
    }
    const payload = {
      ok: true,
      command: commandName,
      module: cmd.module,
      summary: cmd.summary || '',
      usage: cmd.usage || `reels-studio ${commandName}`,
    };
    process.stdout.write(`${formatJson(payload, pretty)}\n`);
    return;
  }

  try {
    const result = await kernel.runCommand(commandName, commandArgs, flags, { rawArgv });
    if (result && result.__streamed) {
      return;
    }
    const envelope = { ok: true, command: commandName, ...(result || {}) };
    process.stdout.write(`${formatJson(envelope, pretty)}\n`);
  } catch (err) {
    const ace = asReelsStudioError(err);
    const envelope = {
      ok: false,
      command: commandName,
      error: sanitizeErrorPayload(ace),
    };
    process.stdout.write(`${formatJson(envelope, pretty)}\n`);
    process.exitCode = ace.exitCode || 1;
  }
}

main();
