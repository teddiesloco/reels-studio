// Reels Studio v4.0 — Dependency-Ordered Plugin Kernel (@zero-paywall = true)

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { ReelsStudioError, ERROR_CODES } from './errors.mjs';

export const VERSION = '4.2.0';
export const ZERO_PAYWALL = true;
export const ZERO_WATERMARK = true;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..', '..');

const BUILTIN_MODULE_FILES = [
  '../modules/env.mjs',
  '../modules/hosts.mjs',
  '../modules/media.mjs',
  '../modules/speech.mjs',
  '../modules/audio.mjs',
  '../modules/video.mjs',
  '../modules/scenes.mjs',
  '../modules/quality.mjs',
  '../modules/workbench.mjs',
  '../modules/ai-gen.mjs',
  '../modules/concepts.mjs',
  '../modules/capcut.mjs',
  '../modules/postprod.mjs',
  '../modules/script-qa.mjs',
  '../modules/batch.mjs',
  '../modules/talking-head.mjs',
  '../modules/livestream.mjs',
  '../modules/hybrid-kit.mjs',
  '../modules/vault.mjs',
  '../modules/studio-ops.mjs',
  '../modules/multiformat.mjs',
  '../modules/fx-studio.mjs',
  '../modules/pipelines.mjs',
  '../modules/agent-bridge.mjs',
  '../modules/tonal-sfx.mjs',
  '../modules/director.mjs',
  '../modules/footage-pro.mjs',
  '../modules/mascot-host.mjs',
  '../modules/ui-stage-kit.mjs',
  '../modules/jetlag-repurpose.mjs',
  '../modules/map-route.mjs',
  '../modules/templates.mjs',
  '../modules/tools-hub.mjs',
  '../modules/director3d.mjs',
  '../modules/papercraft.mjs',
  '../modules/autoclip-vn.mjs',
  '../modules/quickstart.mjs',
  '../modules/code-cinema.mjs',
  '../modules/edit-flow.mjs',
  '../modules/delivery-tools.mjs',
  '../modules/viral-lab.mjs',
  '../modules/omni-assemble.mjs',
];

const BOOLEAN_FLAGS = new Set([
  'json',
  'pretty',
  'help',
  'h',
  'version',
  'v',
  'dry-run',
  'no-sheet',
  'no-loudnorm',
  'comments-ls',
  'skip-doctor',
  'capcut',
  'fail-on-hit',
  'resume',
  'retry-failed',
  'auto-mask-corners',
  'list-voices',
  'allow-download',
  'synth',
  'face-track',
  'caption-guard',
  'no-cut-silence',
  'webgl',
  'no-bgm',
  'no-blink',
  'render',
  'offline-only',
  'force',
  'report',
  'empty-plates',
  'depth-stills',
  'clean',
  'no-audio',
  'loop',
  'png-frames',
  'no-brand-badge',
  'include-deleted',
  'tts',
  'keep-svg',
  'dedup',
  'keep-pitch',
  'save-default',
  'ad-guides-read',
  'snap-words',
]);

export function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};
  let afterDoubleDash = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (afterDoubleDash) {
      positionals.push(arg);
      continue;
    }
    if (arg === '--') {
      afterDoubleDash = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const body = arg.slice(2);
      const eq = body.indexOf('=');
      if (eq !== -1) {
        const key = body.slice(0, eq);
        const val = body.slice(eq + 1);
        setFlag(flags, key, val);
      } else if (BOOLEAN_FLAGS.has(body)) {
        setFlag(flags, body, true);
      } else {
        const next = argv[i + 1];
        if (next === undefined || (next.startsWith('--') && next !== '--')) {
          setFlag(flags, body, true);
        } else {
          setFlag(flags, body, next);
          i++;
        }
      }
    } else if (arg === '-h') {
      flags.help = true;
    } else if (arg === '-v') {
      flags.version = true;
    } else {
      positionals.push(arg);
    }
  }

  return { positionals, flags };
}

function setFlag(flags, key, val) {
  if (flags[key] === undefined) {
    flags[key] = val;
  } else if (Array.isArray(flags[key])) {
    flags[key].push(val);
  } else {
    flags[key] = [flags[key], val];
  }
}

export function sortModulesByDependencies(defs) {
  const providerToName = new Map();
  for (const def of defs) {
    for (const cap of def.provides || [def.name]) {
      providerToName.set(cap, def.name);
    }
  }

  const byName = new Map(defs.map((d) => [d.name, d]));
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];
  const errors = new Map();

  function visit(name) {
    if (visited.has(name) || errors.has(name)) return;
    if (visiting.has(name)) {
      errors.set(name, `Circular plugin dependency involving "${name}"`);
      return;
    }
    visiting.add(name);
    const def = byName.get(name);
    for (const need of def.needs || []) {
      const depName = providerToName.get(need);
      if (!depName || !byName.has(depName)) {
        errors.set(name, `Missing required capability "${need}"`);
        visiting.delete(name);
        return;
      }
      visit(depName);
      if (errors.has(depName)) {
        errors.set(name, `Dependency "${depName}" failed to resolve`);
        visiting.delete(name);
        return;
      }
    }
    visiting.delete(name);
    visited.add(name);
    ordered.push(def);
  }

  for (const def of defs) {
    visit(def.name);
  }
  return { ordered, errors };
}

export async function createKernel(options = {}) {
  const config = options.config ?? loadConfig();
  const disabledSet = new Set(config.disabledPlugins || []);

  const loadedDefs = [];
  const pluginRecords = [];

  const entries = options.moduleEntries ?? BUILTIN_MODULE_FILES;
  for (const entry of entries) {
    if (typeof entry === 'string') {
      try {
        const mod = await import(entry);
        const def = mod.default || mod.plugin;
        if (!def || !def.name || typeof def.register !== 'function') {
          throw new Error(`Invalid module export in ${entry}`);
        }
        loadedDefs.push(def);
      } catch (err) {
        pluginRecords.push({
          name: path.basename(entry, '.mjs'),
          version: VERSION,
          status: 'error',
          provides: [],
          needs: [],
          commands: [],
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } else if (entry && typeof entry === 'object') {
      if (!entry.name || typeof entry.register !== 'function') {
        pluginRecords.push({
          name: entry.name || 'unknown',
          version: VERSION,
          status: 'error',
          provides: [],
          needs: [],
          commands: [],
          error: 'Plugin object missing name or register()',
        });
      } else {
        loadedDefs.push(entry);
      }
    }
  }

  const { ordered, errors: depErrors } = sortModulesByDependencies(loadedDefs);
  for (const [name, msg] of depErrors.entries()) {
    const def = loadedDefs.find((d) => d.name === name);
    pluginRecords.push({
      name,
      version: def?.version || VERSION,
      status: 'error',
      provides: def?.provides || [],
      needs: def?.needs || [],
      commands: [],
      error: msg,
    });
  }

  const commands = new Map();
  const services = new Map();
  const mcpTools = [];
  const mcpResources = [];
  const activeProviders = new Set();

  const kernel = {
    version: VERSION,
    repoRoot: REPO_ROOT,
    zeroPaywall: ZERO_PAYWALL,
    zeroWatermark: ZERO_WATERMARK,
    commands,
    services,
    mcpTools,
    mcpResources,
    plugins: pluginRecords,

    getService(name) {
      return services.get(name);
    },

    async runCommand(commandName, args, flags = {}, extra = {}) {
      const cmd = commands.get(commandName);
      if (!cmd) {
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown command: "${commandName}"`,
          { hint: `Run "reels-studio --help" to list available commands.` },
        );
      }
      const run = async (subCmd, subArgs = [], subFlags = null, subExtra = {}) => {
        if (subFlags === null && Array.isArray(subArgs)) {
          const parsed = parseCliArgs(subArgs);
          return kernel.runCommand(subCmd, parsed.positionals, parsed.flags, {
            rawArgv: [subCmd, ...subArgs],
            ...subExtra,
          });
        }
        return kernel.runCommand(subCmd, subArgs, subFlags || {}, subExtra);
      };
      return cmd.run({ kernel, args, flags, extra, run });
    },
  };

  for (const def of ordered) {
    const provides = def.provides || [def.name];
    const needs = def.needs || [];

    if (disabledSet.has(def.name)) {
      pluginRecords.push({
        name: def.name,
        version: def.version || VERSION,
        status: 'disabled',
        provides,
        needs,
        commands: [],
      });
      continue;
    }

    const missingActive = needs.find((n) => !activeProviders.has(n));
    if (missingActive) {
      pluginRecords.push({
        name: def.name,
        version: def.version || VERSION,
        status: 'error',
        provides,
        needs,
        commands: [],
        error: `Required capability "${missingActive}" is disabled or failed to load`,
      });
      continue;
    }

    const modCommands = [];
    const stagedCommands = [];
    const stagedTools = [];
    const stagedResources = [];
    const stagedServices = [];

    const api = {
      kernel,
      registerCommand(cmdDef) {
        stagedCommands.push(cmdDef);
      },
      registerService(serviceName, svc) {
        stagedServices.push([serviceName, svc]);
      },
      registerMcpTool(toolDef) {
        stagedTools.push(toolDef);
      },
      registerMcpResource(resDef) {
        stagedResources.push(resDef);
      },
    };

    try {
      await def.register(api);
      for (const cmdDef of stagedCommands) {
        commands.set(cmdDef.name, { ...cmdDef, module: def.name });
        modCommands.push(cmdDef.name);
      }
      for (const [svcName, svc] of stagedServices) {
        services.set(svcName, svc);
      }
      for (const tool of stagedTools) {
        mcpTools.push(tool);
      }
      for (const res of stagedResources) {
        mcpResources.push(res);
      }
      for (const cap of provides) {
        activeProviders.add(cap);
      }
      pluginRecords.push({
        name: def.name,
        version: def.version || VERSION,
        status: 'active',
        provides,
        needs,
        commands: modCommands,
      });
    } catch (err) {
      // Isolate broken plugin cleanly so healthy modules keep working
      pluginRecords.push({
        name: def.name,
        version: def.version || VERSION,
        status: 'error',
        provides,
        needs,
        commands: [],
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return kernel;
}
