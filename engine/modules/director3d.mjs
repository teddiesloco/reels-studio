// Reels Studio v3.3 — Director 3D Previs & Series Continuity Module (MIT)
// Bundled MIT offline 3D cinematography previs engine with:
// - 6-stage progressive series filmmaking guides & 8 prompt templates
// - Offline zero-dep Python + Three.js r187 / Blender Workbench 3D cinematography previs
// - <0.1s pure-math 180-degree Axis Swap, NDC framing & clipping auditor
// - Multi-pass ControlNet Depth & Normal export (--pass beauty|depth|normal, --depth-stills)
// - Human-Lock guard (locked:true preservation on re-compile)
// - Adaptive WebGL backend selector (macOS Metal ANGLE / Linux Mesa llvmpipe / SwiftShader)

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { REPO_ROOT, VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import { ensureDirSafe, guardNotOverwriteSource } from '../core/paths.mjs';
import { findPythonWithPackage } from '../core/python-runtime.mjs';

export const DIRECTOR3D_SCRIPTS_ROOT = path.join(REPO_ROOT, 'scripts');
export const DIRECTOR3D_DOCS_ROOT = path.join(REPO_ROOT, 'docs', 'director3d');

export const DIRECTOR3D_GUIDES = Object.freeze([
  { id: '01', file: 'guides/01_series_workflow.md', title: 'Series Workflow & Subagent Delegation' },
  { id: '02', file: 'guides/02_script_and_breakdown.md', title: 'Series Bible, Scripting & 10-D Audit' },
  { id: '03', file: 'guides/03_style_and_asset_bible.md', title: 'Visual Style Silos, Ghost-Mannequin & 16:9 Plates' },
  { id: '04', file: 'guides/04_cinematography_and_segmenting.md', title: 'Cinematography, 28 Camera Moves & Clip Packing' },
  { id: '05', file: 'guides/05_prompt_anatomy_and_audio.md', title: '5-Part Video Prompt Anatomy, Lip-Sync & 2-Layer SFX' },
  { id: '06', file: 'guides/06_continuity_and_qa_review.md', title: '4-Tier Seam Ladder, 17-Point QA & Surgical Revision' },
  { id: 'agent-guide', file: 'AGENT_GUIDE.md', title: '3D Previs Engine Manual, Lens Tables & JSON Schema' },
  { id: 'tpl-character', file: 'templates/character_sheet_prompts.md', title: 'Template: Ghost-Mannequin Character Sheet Prompts' },
  { id: 'tpl-scene', file: 'templates/scene_plate_prompts.md', title: 'Template: 16:9 Two-Wall Scene Plate Prompts' },
  { id: 'tpl-reverse', file: 'templates/prompt_reverse_angle.md', title: 'Template: Anti-Mirroring 180-deg Reverse Angle' },
  { id: 'tpl-prop', file: 'templates/prop_sheet_prompt.md', title: 'Template: Key Prop Sheet & Blocking Grid' },
  { id: 'tpl-storyboard', file: 'templates/episode_storyboard_template.md', title: 'Template: Episode Storyboard & State Ledger' },
  { id: 'tpl-bible', file: 'templates/series_bible_template.md', title: 'Template: Series Bible Starter' },
  { id: 'tpl-3d-to-2d', file: 'templates/prompt_3d_to_2d.md', title: 'Template: Clay-Style Isolation 3D-to-2D Prompts' },
  { id: 'tpl-continuity', file: 'templates/continuity_lock_checklist.md', title: 'Template: 4-Lock Continuity Checklist' },
]);

let cachedPlaywrightPython = undefined;

function hasPlaywrightModule(pyBin) {
  try {
    const r = spawnSync(pyBin, ['-c', 'import playwright'], { encoding: 'utf8', timeout: 5000 });
    return r.status === 0;
  } catch {
    return false;
  }
}

function resolvePythonBin({ needsPlaywright = false } = {}) {
  if (needsPlaywright) {
    const pwPy = findPythonWithPackage(['playwright'], ['REELS_STUDIO_PLAYWRIGHT_PYTHON', 'DIRECTOR3D_PYTHON']);
    if (pwPy) return pwPy;
    if (cachedPlaywrightPython !== undefined) {
      if (cachedPlaywrightPython) return cachedPlaywrightPython;
    } else {
      const probes = [
        process.env.REELS_STUDIO_PLAYWRIGHT_PYTHON,
        process.env.DIRECTOR3D_PYTHON,
        whichBin(['python3', 'python']),
        '/usr/bin/python3',
        '/opt/homebrew/bin/python3',
        '/usr/local/bin/python3',
        whichBin(['python3.12']),
        whichBin(['python3.11']),
      ].filter(Boolean);
      const seen = new Set();
      let found = null;
      for (const cand of probes) {
        const abs = path.resolve(cand);
        if (seen.has(abs) || !fs.existsSync(abs)) continue;
        seen.add(abs);
        if (hasPlaywrightModule(abs)) {
          found = abs;
          break;
        }
      }
      cachedPlaywrightPython = found;
      if (found) return found;
    }
  }
  const modernPy = whichBin(
    ['python3', 'python3.12', 'python3.11', 'python3.10', 'python'],
    ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'],
  );
  if (!modernPy) {
    throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'Python 3.10+ is required for director3d');
  }
  return modernPy;
}

function buildPythonEnv() {
  const existing = process.env.PYTHONPATH || '';
  const pyPath = existing ? `${DIRECTOR3D_SCRIPTS_ROOT}${path.delimiter}${existing}` : DIRECTOR3D_SCRIPTS_ROOT;
  return { ...process.env, PYTHONPATH: pyPath };
}

async function execDirector3d(cliArgs, { needsPlaywright = false, timeoutMs = 180_000, allowExitCodes = [0] } = {}) {
  const pyBin = resolvePythonBin({ needsPlaywright });
  const res = await runCmd(pyBin, ['-m', 'director3d.cli', ...cliArgs], {
    cwd: REPO_ROOT,
    env: buildPythonEnv(),
    timeoutMs,
    allowFail: true,
  });
  if (!allowExitCodes.includes(res.code)) {
    throw new ReelsStudioError(
      ERROR_CODES.RENDER_FAILED,
      `director3d failed (exit ${res.code}): ${(res.stderr || res.stdout || '').trim().slice(0, 600)}`,
    );
  }
  return { ...res, python_bin: pyBin };
}

function requireRegularFile(filePath, label) {
  const abs = path.resolve(String(filePath || ''));
  if (!filePath || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} not found: ${filePath || '(empty)'}`);
  }
  return abs;
}

function parseJsonStrict(raw, label) {
  const txt = String(raw || '').trim();
  try {
    return JSON.parse(txt);
  } catch {}
  const lines = txt.split('\n').filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith('{') || line.startsWith('[')) {
      try {
        return JSON.parse(line);
      } catch {}
    }
  }
  throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, `Failed to parse ${label} JSON`);
}

export function listDirector3dGuides() {
  const entries = DIRECTOR3D_GUIDES.map((g) => {
    const abs = path.join(DIRECTOR3D_DOCS_ROOT, g.file);
    const exists = fs.existsSync(abs);
    return {
      ...g,
      path: abs,
      exists,
      bytes: exists ? fs.statSync(abs).size : 0,
    };
  });
  return {
    version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    docs_root: DIRECTOR3D_DOCS_ROOT,
    count: entries.length,
    guides: entries,
  };
}

export function readDirector3dGuide(idOrName) {
  const key = String(idOrName || '').trim().toLowerCase();
  const hit = DIRECTOR3D_GUIDES.find(
    (g) => g.id.toLowerCase() === key || path.basename(g.file, '.md').toLowerCase() === key,
  );
  if (!hit) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown guide "${idOrName}" (valid: ${DIRECTOR3D_GUIDES.map((g) => g.id).join(', ')})`,
    );
  }
  const abs = path.join(DIRECTOR3D_DOCS_ROOT, hit.file);
  if (!fs.existsSync(abs)) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Guide file missing: ${abs}`);
  }
  const content = fs.readFileSync(abs, 'utf8');
  return {
    version: VERSION,
    id: hit.id,
    title: hit.title,
    file: hit.file,
    path: abs,
    bytes: Buffer.byteLength(content, 'utf8'),
    content,
  };
}

export async function runDirector3dInit({
  projectDir,
  title = null,
  ratio = '9:16',
  media = 'photoreal',
  episodes = 5,
  duration = 60,
  force = false,
}) {
  if (!projectDir) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'director3d init requires <project_dir>');
  }
  const absDir = path.resolve(String(projectDir));
  ensureDirSafe(absDir);
  const args = ['init', absDir, '--ratio', String(ratio), '--media', String(media), '--episodes', String(episodes), '--duration', String(duration)];
  if (title) args.push('--title', String(title));
  if (force) args.push('--force');

  const res = await execDirector3d(args);
  const created = res.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('+ '))
    .map((l) => l.slice(2).trim());

  return {
    ok: true,
    action: 'init',
    version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    project_dir: absDir,
    ratio: String(ratio),
    media: String(media),
    episodes: Number(episodes),
    duration_sec: Number(duration),
    created_count: created.length,
    created_files: created,
  };
}

export async function runDirector3dTiming({
  inputs,
  duration = null,
  minDuration = null,
  maxDuration = null,
  seconds = null,
  mode = 'normal',
}) {
  const list = Array.isArray(inputs) ? inputs.filter(Boolean).map(String) : (inputs ? [String(inputs)] : []);
  if (!list.length) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'director3d timing requires a markdown file or dialogue lines');
  }
  const args = ['timing', ...list, '--mode', String(mode || 'normal'), '--json'];
  if (duration !== null && duration !== undefined) args.push('--duration', String(duration));
  if (minDuration !== null && minDuration !== undefined) args.push('--min-duration', String(minDuration));
  if (maxDuration !== null && maxDuration !== undefined) args.push('--max-duration', String(maxDuration));
  if (seconds !== null && seconds !== undefined) args.push('--seconds', String(seconds));

  // timing exits 1 when storyboard/clip has dialogue overload errors; capture JSON cleanly
  const res = await execDirector3d(args, { allowExitCodes: [0, 1] });
  const report = parseJsonStrict(res.stdout, 'director3d timing');
  const passed = res.code === 0 && !((report.error_count || 0) > 0 || (Array.isArray(report.errors) && report.errors.length > 0));
  return {
    ok: true,
    action: 'timing',
    version: VERSION,
    passed,
    exit_code: res.code,
    report,
  };
}

export async function runDirector3dCompile({
  storyboardJson,
  segment = null,
  characters = null,
  existingScene = null,
  fps = 24,
  shortSide = 480,
  out = null,
}) {
  const sbAbs = requireRegularFile(storyboardJson, 'Storyboard JSON');
  const sources = [sbAbs];
  const args = ['compile', sbAbs, '--fps', String(fps), '--short-side', String(shortSide)];

  if (segment) args.push('--segment', String(segment));
  if (characters) {
    const chAbs = requireRegularFile(characters, 'Characters JSON');
    sources.push(chAbs);
    args.push('--characters', chAbs);
  }
  if (existingScene) {
    const exAbs = requireRegularFile(existingScene, 'Existing scene JSON');
    sources.push(exAbs);
    args.push('--existing-scene', exAbs);
  }

  let outAbs = null;
  if (out) {
    outAbs = guardNotOverwriteSource(path.resolve(String(out)), sources);
    ensureDirSafe(path.dirname(outAbs));
    args.push('-o', outAbs);
  }

  const res = await execDirector3d(args);
  const scene = outAbs
    ? JSON.parse(fs.readFileSync(outAbs, 'utf8'))
    : parseJsonStrict(res.stdout, 'director3d compile');

  return {
    ok: true,
    action: 'compile',
    version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    storyboard: sbAbs,
    out_scene: outAbs,
    scene_id: scene.id,
    shots_count: Array.isArray(scene.shots) ? scene.shots.length : 0,
    characters_count: Array.isArray(scene.characters) ? scene.characters.length : 0,
    locked_preserved: scene.lockedPreserved || null,
    scene: outAbs ? undefined : scene,
  };
}

export async function runDirector3dAudit({ sceneJson }) {
  const scAbs = requireRegularFile(sceneJson, 'Scene JSON');
  const res = await execDirector3d(['render', scAbs, '--report', '--json'], { allowExitCodes: [0, 2] });
  if (res.code === 2) {
    return {
      ok: true,
      action: 'audit',
      version: VERSION,
      scene: scAbs,
      passed: false,
      errors: res.stderr
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('[error]'))
        .map((l) => l.replace(/^\[error\]\s*/, '')),
      warnings: res.stderr
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('[warn]'))
        .map((l) => l.replace(/^\[warn\]\s*/, '')),
    };
  }
  const audit = parseJsonStrict(res.stdout, 'director3d audit');
  return {
    ok: true,
    action: 'audit',
    version: VERSION,
    scene: scAbs,
    ...audit,
  };
}

export async function runDirector3dRender({
  sceneJson,
  report = false,
  stills = null,
  sheet = null,
  emptyPlates = false,
  depthStills = false,
  passMode = 'beauty',
  html = null,
  out = null,
  clean = false,
  fps = null,
  crf = 24,
  backend = 'threejs',
  glBackend = 'auto',
  chrome = null,
}) {
  const scAbs = requireRegularFile(sceneJson, 'Scene JSON');
  const sources = [scAbs];

  if (!report && !stills && !sheet && !html && !out) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'director3d render requires at least one of --report, --stills, --sheet, --html, or --out',
    );
  }

  const args = ['render', scAbs, '--backend', String(backend || 'threejs'), '--gl-backend', String(glBackend || 'auto'), '--pass', String(passMode || 'beauty'), '--crf', String(crf ?? 24)];
  if (report) args.push('--report');

  let stillsAbs = null;
  if (stills) {
    stillsAbs = guardNotOverwriteSource(path.resolve(String(stills)), sources);
    ensureDirSafe(stillsAbs);
    args.push('--stills', stillsAbs);
  }

  let sheetAbs = null;
  if (sheet) {
    sheetAbs = guardNotOverwriteSource(path.resolve(String(sheet)), sources);
    ensureDirSafe(path.dirname(sheetAbs));
    args.push('--sheet', sheetAbs);
  }

  let htmlAbs = null;
  if (html) {
    htmlAbs = guardNotOverwriteSource(path.resolve(String(html)), sources);
    ensureDirSafe(path.dirname(htmlAbs));
    args.push('--html', htmlAbs);
  }

  let outAbs = null;
  if (out) {
    outAbs = guardNotOverwriteSource(path.resolve(String(out)), sources);
    ensureDirSafe(path.dirname(outAbs));
    args.push('-o', outAbs);
  }

  if (emptyPlates) args.push('--empty-plates');
  if (depthStills) args.push('--depth-stills');
  if (clean) args.push('--clean');
  if (fps !== null && fps !== undefined) args.push('--fps', String(fps));
  if (chrome) args.push('--chrome', String(chrome));

  const needsPlaywright = Boolean((stills || sheet || out) && backend !== 'blender');
  const res = await execDirector3d(args, { needsPlaywright, timeoutMs: 300_000 });

  const glMatch = String(res.stderr || '').match(/\[director3d\] WebGL backend:\s*(\S+)/);

  return {
    ok: true,
    action: 'render',
    version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    scene: scAbs,
    backend: String(backend || 'threejs'),
    gl_backend_used: glMatch ? glMatch[1] : (needsPlaywright ? String(glBackend || 'auto') : null),
    pass_mode: String(passMode || 'beauty'),
    clean: Boolean(clean),
    depth_stills: Boolean(depthStills),
    outputs: {
      html: htmlAbs && fs.existsSync(htmlAbs) ? htmlAbs : null,
      stills_dir: stillsAbs && fs.existsSync(stillsAbs) ? stillsAbs : null,
      sheet: sheetAbs && fs.existsSync(sheetAbs) ? sheetAbs : null,
      video: outAbs && fs.existsSync(outAbs) ? outAbs : null,
    },
    report_text: report ? res.stdout.trim() : null,
  };
}

export default {
  name: 'director3d',
  version: '3.3.0',
  provides: ['director3d'],
  needs: ['director'],

  register(api) {
    api.registerService('director3d', {
      DIRECTOR3D_GUIDES,
      listDirector3dGuides,
      readDirector3dGuide,
      runDirector3dInit,
      runDirector3dTiming,
      runDirector3dCompile,
      runDirector3dAudit,
      runDirector3dRender,
    });

    api.registerCommand({
      name: 'director3d',
      summary: 'Director 3D Previs & Series Continuity (init, timing, compile, audit 180-deg, render Three.js/Blender + Depth/Normal passes, guides)',
      usage: 'reels director3d <init|timing|compile|audit|render|guides> [args...] [--pretty]',
      async run({ args, flags }) {
        const sub = String(args[0] || 'guides').toLowerCase();

        if (sub === 'guides' || sub === 'ls') {
          const action = String(args[1] || 'ls').toLowerCase();
          if (action === 'show' || (sub === 'guides' && args[1] && action !== 'ls')) {
            const target = action === 'show' ? args[2] : args[1];
            return readDirector3dGuide(target);
          }
          return listDirector3dGuides();
        }

        if (sub === 'init') {
          return runDirector3dInit({
            projectDir: flags.dir || flags.out || args[1],
            title: flags.title || null,
            ratio: flags.ratio || '9:16',
            media: flags.media || 'photoreal',
            episodes: flags.episodes ?? 5,
            duration: flags.duration ?? 60,
            force: Boolean(flags.force),
          });
        }

        if (sub === 'timing') {
          const inputs = args.slice(1);
          if (flags.file) inputs.unshift(String(flags.file));
          if (flags.line) {
            if (Array.isArray(flags.line)) inputs.push(...flags.line.map(String));
            else inputs.push(String(flags.line));
          }
          return runDirector3dTiming({
            inputs,
            duration: flags.duration ?? null,
            minDuration: flags['min-duration'] ?? null,
            maxDuration: flags['max-duration'] ?? null,
            seconds: flags.seconds ?? null,
            mode: flags.mode || 'normal',
          });
        }

        if (sub === 'compile') {
          return runDirector3dCompile({
            storyboardJson: flags.storyboard || flags.in || args[1],
            segment: flags.segment || null,
            characters: flags.characters || null,
            existingScene: flags['existing-scene'] || null,
            fps: flags.fps ?? 24,
            shortSide: flags['short-side'] ?? 480,
            out: flags.out || null,
          });
        }

        if (sub === 'audit' || sub === 'report') {
          return runDirector3dAudit({
            sceneJson: flags.scene || flags.in || args[1],
          });
        }

        if (sub === 'render') {
          return runDirector3dRender({
            sceneJson: flags.scene || flags.in || args[1],
            report: Boolean(flags.report),
            stills: flags.stills || null,
            sheet: flags.sheet || null,
            emptyPlates: Boolean(flags['empty-plates']),
            depthStills: Boolean(flags['depth-stills']),
            passMode: flags.pass || 'beauty',
            html: flags.html || null,
            out: flags.out || null,
            clean: Boolean(flags.clean),
            fps: flags.fps ?? null,
            crf: flags.crf ?? 24,
            backend: flags.backend || 'threejs',
            glBackend: flags['gl-backend'] || 'auto',
            chrome: flags.chrome || null,
          });
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown director3d subcommand: "${sub}" (valid: init, timing, compile, audit, render, guides)`,
        );
      },
    });

    api.registerMcpTool({
      name: 'reels_director3d_init',
      description: 'Scaffold a multi-episode AI series production workspace (story/, cast/, shots/, previs/, out/) with locked visual style.',
      inputSchema: {
        type: 'object',
        required: ['dir'],
        properties: {
          dir: { type: 'string' },
          title: { type: 'string' },
          ratio: { type: 'string' },
          media: { type: 'string', enum: ['photoreal', 'anime2d', 'cg3d'] },
          episodes: { type: 'number' },
          duration: { type: 'number' },
          force: { type: 'boolean' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('director3d', ['init'], args || {});
      },
    });

    api.registerMcpTool({
      name: 'reels_director3d_timing',
      description: 'Audit multilingual (EN/VI/CJK) dialogue timing, storyboard shot sums, unbound {{Alias}} refs, and video prompt hazards.',
      inputSchema: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          lines: { type: 'array', items: { type: 'string' } },
          duration: { type: 'number' },
          'min-duration': { type: 'number' },
          'max-duration': { type: 'number' },
          seconds: { type: 'number' },
          mode: { type: 'string', enum: ['normal', 'slow'] },
        },
      },
      async handler(args) {
        const a = args || {};
        const pos = ['timing'];
        if (Array.isArray(a.lines)) pos.push(...a.lines.map(String));
        return api.kernel.runCommand('director3d', pos, a);
      },
    });

    api.registerMcpTool({
      name: 'reels_director3d_compile',
      description: 'Compile an EN/VI shot-list storyboard JSON (28 camera moves, OTS, reverse, dolly zoom) into a 3D scene.json while preserving locked shots/actors.',
      inputSchema: {
        type: 'object',
        required: ['storyboard'],
        properties: {
          storyboard: { type: 'string' },
          segment: { type: 'string' },
          characters: { type: 'string' },
          'existing-scene': { type: 'string' },
          fps: { type: 'number' },
          'short-side': { type: 'number' },
          out: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('director3d', ['compile'], args || {});
      },
    });

    api.registerMcpTool({
      name: 'reels_director3d_audit',
      description: 'Run <0.1s pure-math 3D cinematography audit on scene.json to catch 180-degree axis swaps, NDC head framing issues, and body clipping.',
      inputSchema: {
        type: 'object',
        required: ['scene'],
        properties: {
          scene: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('director3d', ['audit'], args || {});
      },
    });

    api.registerMcpTool({
      name: 'reels_director3d_render',
      description: 'Render 3D previs offline HTML viewer, stills, contact sheet, empty plates, ControlNet Depth/Normal passes, or MP4 via Three.js (Metal/llvmpipe/SwiftShader) or Blender.',
      inputSchema: {
        type: 'object',
        required: ['scene'],
        properties: {
          scene: { type: 'string' },
          report: { type: 'boolean' },
          stills: { type: 'string' },
          sheet: { type: 'string' },
          'empty-plates': { type: 'boolean' },
          'depth-stills': { type: 'boolean' },
          pass: { type: 'string', enum: ['beauty', 'depth', 'normal'] },
          html: { type: 'string' },
          out: { type: 'string' },
          clean: { type: 'boolean' },
          fps: { type: 'number' },
          crf: { type: 'number' },
          backend: { type: 'string', enum: ['threejs', 'blender'] },
          'gl-backend': { type: 'string', enum: ['auto', 'metal', 'llvmpipe', 'swiftshader'] },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('director3d', ['render'], args || {});
      },
    });

    api.registerMcpTool({
      name: 'reels_director3d_guides',
      description: 'List or progressively read the 6 AI Series Filmmaking Guides and 8 drop-in prompt templates (Ghost-Mannequin, 16:9 Plates, 3D-to-2D Clay Isolation).',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
        },
      },
      async handler(args) {
        const id = args?.id ? String(args.id) : null;
        return api.kernel.runCommand('director3d', id ? ['guides', 'show', id] : ['guides', 'ls'], {});
      },
    });
  },
};
