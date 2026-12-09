// Reels Studio v3.0 — Agent Bridge Module: agent status, bind, dispatch
// Pure Node.js >= 20 ESM, zero external deps, MIT License (@zero-paywall = true, @zero-watermark = true)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  redactText,
  safeWriteText,
} from '../core/paths.mjs';

const AGENT_NAMES = Object.freeze(['antigravity', 'codex', 'claude']);
const BIND_TARGETS = new Set(['antigravity', 'codex', 'claude', 'all']);
const DISPATCH_AGENTS = new Set(['auto', 'antigravity', 'codex', 'claude']);
const MAX_PROMPT_LENGTH = 16_000;
const SKILL_MAX_BYTES = 4096;

const AGENT_SKILL_PATHS = Object.freeze({
  antigravity: ['.agents/skills/reels-studio/SKILL.md', '.gemini/skills/reels-studio/SKILL.md'],
  codex: ['.codex/skills/reels-studio/SKILL.md'],
  claude: ['.claude/skills/reels-studio/SKILL.md'],
});

const AGENT_MCP_PATHS = Object.freeze({
  antigravity: { rel: '.gemini/antigravity/mcp_config.json', format: 'json' },
  codex: { rel: '.codex/config.toml', format: 'toml' },
  claude: { rel: '.claude.json', format: 'json' },
});

const MARKER_BEGIN = '<!-- REELS-STUDIO:BEGIN -->';
const MARKER_END = '<!-- REELS-STUDIO:END -->';

const FIVE_LAYER_SKILL_METADATA = Object.freeze({
  schema: 'reels-studio-skill-layers/v1',
  version: '3.0.0',
  zero_paywall: ZERO_PAYWALL,
  zero_watermark: ZERO_WATERMARK,
  skill_max_bytes: SKILL_MAX_BYTES,
  layers: [
    {
      layer: 'instruction',
      artifact: 'SKILL.md',
      role: 'Compact top-level agent manual strictly <= 4096 bytes',
    },
    {
      layer: 'component',
      artifact: 'PLAYBOOK.md',
      role: 'Reusable CLI commands, MCP tool schemas, and media recipes',
    },
    {
      layer: 'workflow',
      commands: ['product-video', 'doc-video', 'screen-edit', 'podcast-viz', 'dub', 'channel', 'score'],
      role: 'End-to-end deterministic video production pipelines',
    },
    {
      layer: 'validator',
      guards: ['guardNotOverwriteSource', 'ensureContainedNonSymlink', 'source_data_sanitizer', 'vi-script'],
      role: 'Pre-execution path safety, prompt-injection fencing, and script validation',
    },
    {
      layer: 'quality_gate',
      checks: ['score', 'check', 'review'],
      role: '6-criteria rubric scoring, -14 LUFS audio verification, zero-watermark enforcement',
    },
  ],
});

function parseBoolFlag(val, defaultVal = false) {
  if (val === undefined || val === null) return defaultVal;
  if (typeof val === 'boolean') return val;
  const norm = String(val).trim().toLowerCase();
  if (norm === '' || norm === 'true' || norm === '1' || norm === 'yes') return true;
  if (norm === 'false' || norm === '0' || norm === 'no') return false;
  return Boolean(val);
}

export function detectAgentClis() {
  const userLocalAgy = path.join(os.homedir(), '.local', 'bin', 'agy');
  const antigravityBin = whichBin(
    ['agy', 'antigravity'],
    [userLocalAgy, '/usr/local/bin/agy', '/opt/homebrew/bin/agy'],
  );
  const codexBin = whichBin(
    ['codex'],
    ['/opt/homebrew/bin/codex', '/usr/local/bin/codex'],
  );
  const claudeBin = whichBin(
    ['claude'],
    ['/opt/homebrew/bin/claude', '/usr/local/bin/claude'],
  );

  return {
    antigravity: { available: Boolean(antigravityBin), bin: antigravityBin },
    codex: { available: Boolean(codexBin), bin: codexBin },
    claude: { available: Boolean(claudeBin), bin: claudeBin },
  };
}

function checkMcpRegistered(root, agentName) {
  const cfg = AGENT_MCP_PATHS[agentName];
  if (!cfg) return { registered: false, config_path: null };
  const absCfg = path.join(root, cfg.rel);
  if (!fs.existsSync(absCfg)) {
    return { registered: false, config_path: absCfg };
  }
  try {
    const raw = fs.readFileSync(absCfg, 'utf8');
    if (cfg.format === 'toml') {
      return {
        registered: /\[mcp_servers\.reels-studio\]/.test(raw),
        config_path: absCfg,
      };
    }
    const parsed = JSON.parse(raw);
    return {
      registered: Boolean(parsed && typeof parsed === 'object' && parsed.mcpServers && parsed.mcpServers['reels-studio']),
      config_path: absCfg,
    };
  } catch {
    return { registered: false, config_path: absCfg };
  }
}

export function getAgentStatus({ baseHome } = {}) {
  const root = path.resolve(baseHome || os.homedir());
  const clis = detectAgentClis();
  const agents = {};

  for (const name of AGENT_NAMES) {
    const cli = clis[name];
    const relPaths = AGENT_SKILL_PATHS[name];
    const checkedSkills = relPaths.map((rel) => {
      const abs = path.join(root, rel);
      const exists = fs.existsSync(abs);
      let bytes = null;
      if (exists) {
        try {
          bytes = fs.statSync(abs).size;
        } catch {
          bytes = null;
        }
      }
      return { path: abs, installed: exists, bytes };
    });

    const skillInstalled = checkedSkills.some((s) => s.installed);
    const mcpInfo = checkMcpRegistered(root, name);
    const ready = Boolean(cli.available && skillInstalled && mcpInfo.registered);

    agents[name] = {
      cli,
      skill_installed: skillInstalled,
      skill_paths: checkedSkills,
      mcp_registered: mcpInfo.registered,
      mcp_config: mcpInfo.config_path,
      ready,
    };
  }

  return {
    ok: true,
    action: 'status',
    version: VERSION,
    base_home: root,
    agents,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

function buildProjectBridgeBlock() {
  return [
    MARKER_BEGIN,
    '## Reels Studio v3.0.0 — Agent Bridge',
    '- CLI entry: `reels-studio` (`--json` default, `--pretty` for readable output)',
    '- MCP server: `reels-studio mcp serve` (pure zero-dep stdio JSON-RPC 2.0)',
    '- Pipelines: `product-video`, `doc-video`, `screen-edit`, `podcast-viz`, `dub`, `channel`, `score`',
    '- Agent bridge: `agent status`, `agent bind`, `agent dispatch`',
    '- Security: `shell: false` subprocesses, `<source_data>` sanitizer, source-overwrite guard (`E-reels-studio-005`), zero-watermark, zero-paywall',
    MARKER_END,
  ].join('\n');
}

function upsertMarkedProjectFile(projectRoot, fileName, blockText, dryRun) {
  const targetPath = ensureContainedNonSymlink(fileName, projectRoot);
  let existed = false;
  let existing = '';

  try {
    const st = fs.lstatSync(targetPath);
    if (st.isSymbolicLink()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink project file: ${targetPath}`);
    }
    if (st.isDirectory()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Project file path is a directory: ${targetPath}`);
    }
    if (st.nlink > 1) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing hardlinked project file: ${targetPath}`);
    }
    existed = true;
    existing = fs.readFileSync(targetPath, 'utf8');
  } catch (err) {
    if (err instanceof ReelsStudioError) throw err;
    if (err.code !== 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect project file "${targetPath}": ${err.message}`);
    }
  }

  const markerRe = /<!--\s*REELS-STUDIO:BEGIN\s*-->[\s\S]*?<!--\s*REELS-STUDIO:END\s*-->/;
  let nextText;
  let mode;
  if (!existed) {
    nextText = `${blockText}\n`;
    mode = 'created';
  } else if (markerRe.test(existing)) {
    nextText = existing.replace(markerRe, blockText);
    if (!nextText.endsWith('\n')) nextText += '\n';
    mode = 'updated';
  } else {
    const trimmed = existing.trimEnd();
    nextText = trimmed ? `${trimmed}\n\n${blockText}\n` : `${blockText}\n`;
    mode = 'appended';
  }

  if (!dryRun) {
    safeWriteText(targetPath, nextText, { rootDir: projectRoot, rejectHardlink: true, mode: 0o644 });
  }

  return {
    file: targetPath,
    name: fileName,
    action: mode,
    written: !dryRun,
  };
}

function installFiveLayerMetadata(skillInstallResults, baseHome, dryRun) {
  const root = path.resolve(baseHome || os.homedir());
  const payload = `${JSON.stringify(FIVE_LAYER_SKILL_METADATA, null, 2)}\n`;
  const written = [];

  for (const res of skillInstallResults) {
    for (const entry of res.installed || []) {
      const relLayer = path.relative(root, path.join(entry.dir, 'layers.json'));
      const destPath = ensureContainedNonSymlink(relLayer, root);
      if (dryRun) {
        written.push({ host: entry.host, path: destPath, written: false, dry_run: true });
        continue;
      }
      try {
        safeWriteText(destPath, payload, { rootDir: root, rejectHardlink: true, mode: 0o644 });
        written.push({ host: entry.host, path: destPath, written: true });
      } catch (err) {
        if (err instanceof ReelsStudioError && err.code === ERROR_CODES.PATH_FORBIDDEN && /symlink|hardlink|escapes/i.test(err.message)) {
          throw err;
        }
        // Gracefully report unwritable metadata destination without breaking core bind
        written.push({ host: entry.host, path: destPath, written: false, skipped_reason: err.message });
      }
    }
  }
  return written;
}

export function buildDispatchPlan({
  agent = 'auto',
  prompt,
  cwd = process.cwd(),
  timeoutSec = 120,
  dryRun = false,
  detectedClis = null,
} = {}) {
  const reqAgent = String(agent || 'auto').toLowerCase().trim();
  if (!DISPATCH_AGENTS.has(reqAgent)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid --agent "${reqAgent}" (valid: auto, antigravity, codex, claude)`,
    );
  }

  if (prompt === undefined || prompt === null || typeof prompt !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--prompt "<text>" is required');
  }
  const cleanPrompt = prompt.replace(/\0/g, '').trim();
  if (!cleanPrompt) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--prompt must not be empty');
  }
  if (cleanPrompt.startsWith('-')) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      '--prompt must not start with "-" (CLI option injection guard)',
      { hint: 'Start the prompt with regular text rather than a flag prefix.' },
    );
  }
  if (cleanPrompt.length > MAX_PROMPT_LENGTH) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `--prompt exceeds maximum length of ${MAX_PROMPT_LENGTH} characters (got ${cleanPrompt.length})`,
    );
  }

  const timeoutNum = Number.parseInt(String(timeoutSec ?? 120), 10);
  if (!Number.isInteger(timeoutNum) || timeoutNum < 5 || timeoutNum > 600) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--timeout-sec must be an integer in [5, 600]');
  }

  const absCwd = path.resolve(String(cwd || process.cwd()));
  let cwdStat;
  try {
    cwdStat = fs.statSync(absCwd);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Working directory not found: ${cwd}`);
  }
  if (!cwdStat.isDirectory()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `--cwd must be a directory: ${cwd}`);
  }

  const clis = detectedClis || detectAgentClis();
  let chosen = null;
  let cliAvailable = false;
  let bin = null;

  if (reqAgent === 'auto') {
    for (const candidate of AGENT_NAMES) {
      if (clis[candidate]?.available) {
        chosen = candidate;
        cliAvailable = true;
        bin = clis[candidate].bin;
        break;
      }
    }
    if (!chosen) {
      if (dryRun) {
        chosen = 'antigravity';
        cliAvailable = false;
        bin = 'antigravity';
      } else {
        throw new ReelsStudioError(
          ERROR_CODES.TOOL_MISSING,
          'No supported agent CLI found on PATH (agy/antigravity, codex, claude)',
          {
            exitCode: 2,
            hint: 'Install agy (Antigravity CLI), codex, or claude CLI, or pass --dry-run to preview.',
          },
        );
      }
    }
  } else {
    chosen = reqAgent;
    const entry = clis[chosen];
    cliAvailable = Boolean(entry?.available);
    bin = entry?.bin || chosen;
    if (!cliAvailable && !dryRun) {
      throw new ReelsStudioError(
        ERROR_CODES.TOOL_MISSING,
        `Requested agent CLI "${chosen}" is not installed on PATH`,
        {
          exitCode: 2,
          hint: `Install the "${chosen}" CLI or run with --agent auto / --dry-run.`,
        },
      );
    }
  }

  let args;
  if (chosen === 'antigravity') {
    args = ['--print-timeout', `${timeoutNum}s`, '-p', cleanPrompt];
  } else if (chosen === 'codex') {
    args = ['exec', '--', cleanPrompt];
  } else {
    args = ['-p', '--', cleanPrompt];
  }

  return {
    agent: chosen,
    cli_available: cliAvailable,
    bin: bin || chosen,
    args,
    argv: [bin || chosen, ...args],
    cwd: absCwd,
    timeout_sec: timeoutNum,
    shell: false,
  };
}

export async function dispatchToAgent(opts = {}) {
  const dryRun = Boolean(opts.dryRun);
  const plan = buildDispatchPlan({ ...opts, dryRun });

  if (dryRun) {
    return {
      ok: true,
      action: 'dispatch',
      dry_run: true,
      agent: plan.agent,
      cli_available: plan.cli_available,
      bin: plan.bin,
      args: plan.args,
      argv: plan.argv,
      cwd: plan.cwd,
      timeout_sec: plan.timeout_sec,
      shell: false,
    };
  }

  const res = await runCmd(plan.bin, plan.args, {
    cwd: plan.cwd,
    timeoutMs: plan.timeout_sec * 1000,
    allowFail: false,
  });

  return {
    ok: true,
    action: 'dispatch',
    dry_run: false,
    agent: plan.agent,
    bin: plan.bin,
    cwd: plan.cwd,
    timeout_sec: plan.timeout_sec,
    shell: false,
    exit_code: res.code,
    stdout: redactText(res.stdout),
    stderr: redactText(res.stderr),
  };
}

export default {
  name: 'agent-bridge',
  version: '3.0.0',
  provides: ['agent-bridge'],
  needs: ['env', 'hosts'],

  register(api) {
    api.registerService('agent-bridge', {
      detectAgentClis,
      buildDispatchPlan,
      dispatchToAgent,
      getAgentStatus,
    });

    api.registerCommand({
      name: 'agent',
      summary: 'Inspect, bind (skills + MCP + project markers), and safely dispatch prompts to Antigravity, Codex, or Claude CLI',
      usage: 'reels-studio agent [status [--base-home <dir>] | bind --target antigravity|codex|claude|all [--base-home <dir>] [--project <dir>] [--dry-run] | dispatch --agent auto|antigravity|codex|claude --prompt "<...>" [--cwd <dir>] [--timeout-sec 120] [--dry-run]]',
      async run({ kernel, args, flags }) {
        const action = String(args[0] || 'status').toLowerCase().trim();
        const baseHome = flags['base-home'] ? String(flags['base-home']) : undefined;

        if (action === 'status') {
          return getAgentStatus({ baseHome });
        }

        if (action === 'bind') {
          const target = String(flags.target || 'all').toLowerCase().trim();
          if (!BIND_TARGETS.has(target)) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Invalid --target "${target}" (valid: antigravity, codex, claude, all)`,
            );
          }

          const hostsSvc = kernel.getService('hosts');
          if (!hostsSvc || typeof hostsSvc.installSkills !== 'function' || typeof hostsSvc.registerMcpHost !== 'function') {
            throw new ReelsStudioError(
              ERROR_CODES.TOOL_MISSING,
              'Required "hosts" service is unavailable in kernel',
              { exitCode: 2 },
            );
          }

          const dryRun = parseBoolFlag(flags['dry-run'], false);
          const targets = target === 'all' ? [...AGENT_NAMES] : [target];

          const skills = [];
          const mcp = [];
          for (const t of targets) {
            skills.push(hostsSvc.installSkills({ target: t, baseHome, dryRun }));
            mcp.push(hostsSvc.registerMcpHost({ host: t, baseHome, dryRun }));
          }

          const layersInstalled = installFiveLayerMetadata(skills, baseHome, dryRun);

          const projectFiles = [];
          if (flags.project) {
            const projectRoot = path.resolve(String(flags.project));
            let st;
            try {
              st = fs.statSync(projectRoot);
            } catch {
              throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Project directory not found: ${flags.project}`);
            }
            if (!st.isDirectory()) {
              throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `--project must be a directory: ${flags.project}`);
            }
            const blockText = buildProjectBridgeBlock();
            projectFiles.push(upsertMarkedProjectFile(projectRoot, 'AGENTS.md', blockText, dryRun));
            projectFiles.push(upsertMarkedProjectFile(projectRoot, 'CLAUDE.md', blockText, dryRun));
          }

          const status = getAgentStatus({ baseHome });
          return {
            ok: true,
            action: 'bind',
            target,
            targets,
            dry_run: dryRun,
            skills,
            mcp,
            layers: layersInstalled,
            project_files: projectFiles,
            status,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };
        }

        if (action === 'dispatch') {
          return dispatchToAgent({
            agent: flags.agent ? String(flags.agent) : 'auto',
            prompt: flags.prompt !== undefined ? String(flags.prompt) : undefined,
            cwd: flags.cwd ? String(flags.cwd) : process.cwd(),
            timeoutSec: flags['timeout-sec'] ?? 120,
            dryRun: parseBoolFlag(flags['dry-run'], false),
          });
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown agent subcommand: "${action}"`,
          { hint: 'Use one of: status, bind, dispatch.' },
        );
      },
    });

    // 2 MCP Tools
    api.registerMcpTool({
      name: 'reels_agent_status',
      description: 'Check CLI availability, installed skills, and MCP registration status for Antigravity, Codex, and Claude',
      inputSchema: {
        type: 'object',
        properties: {
          base_home: { type: 'string', description: 'Optional override for home directory' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.base_home) flags['base-home'] = String(args.base_home);
        return api.kernel.runCommand('agent', ['status'], flags);
      },
    });

    api.registerMcpTool({
      name: 'reels_agent_bind',
      description: 'Bind Reels Studio skills (<= 4096B SKILL.md + 5-layer metadata), MCP config, and optional project AGENTS.md/CLAUDE.md markers',
      inputSchema: {
        type: 'object',
        properties: {
          target: { type: 'string', description: 'antigravity | codex | claude | all' },
          base_home: { type: 'string', description: 'Optional override for home directory' },
          project: { type: 'string', description: 'Optional project directory to upsert AGENTS.md & CLAUDE.md markers' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.target) flags.target = String(args.target);
        if (args.base_home) flags['base-home'] = String(args.base_home);
        if (args.project) flags.project = String(args.project);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('agent', ['bind'], flags);
      },
    });
  },
};
