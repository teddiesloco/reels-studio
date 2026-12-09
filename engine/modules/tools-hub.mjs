// Reels Studio v3.2 — Heavy Tools Hub & Manim Bridge (MIT)
// Manages optional local MIT/Apache-2.0 tools (~/.agents/packs/heavy-tools, Blender 5.3, Manim, Demucs)
// with hardware/RAM/disk safety advisories before launching heavy builds.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import { guardNotOverwriteSource, publishStagedFile, withSafeTempDir } from '../core/paths.mjs';
import { detectLocalMlRuntimes, findVenvBinary } from '../core/python-runtime.mjs';

export const HEAVY_TOOLS_CATALOG = Object.freeze([
  {
    id: 'omniclip',
    name: 'OmniClip (Local WebCodecs NLE)',
    repo: 'omni-media/omniclip',
    license: 'MIT',
    dirName: 'omniclip',
    minRamGb: 4,
    minDiskGb: 1,
    launchCmd: 'npm install && npm start',
    description: 'Browser-based open-source timeline video editor (WebCodecs + MIT).',
  },
  {
    id: 'musetalk',
    name: 'MuseTalk (Real-Time Lip-Sync)',
    repo: 'TMElyralab/MuseTalk',
    license: 'MIT',
    dirName: 'musetalk',
    minRamGb: 12,
    minDiskGb: 8,
    launchCmd: 'python app.py',
    description: 'High-fidelity audio-driven lip-sync model (recommend GPU / >=12GB RAM).',
  },
  {
    id: 'rust-blender-mcp',
    name: 'Rust Blender MCP',
    repo: 'EL4CTEO/rust-blender-mcp',
    license: 'Apache-2.0',
    dirName: 'rust-blender-mcp',
    minRamGb: 4,
    minDiskGb: 1,
    launchCmd: 'cargo run --release',
    description: 'High-speed Rust MCP bridge for Blender 5.x automation.',
  },
  {
    id: 'pascal-editor',
    name: 'Pascal 3D Archviz / BIM Editor',
    repo: 'pascalorg/editor',
    license: 'MIT',
    dirName: 'pascal-editor',
    minRamGb: 8,
    minDiskGb: 2,
    launchCmd: 'pnpm install && pnpm dev',
    description: '3D architectural / interior / BIM scene builder exporting straight to Three.js/GLB.',
  },
  {
    id: 'comfyui-mcp',
    name: 'ComfyUI MCP Bridge',
    repo: 'artokun/comfyui-mcp',
    license: 'MIT',
    dirName: 'comfyui-mcp',
    minRamGb: 12,
    minDiskGb: 10,
    launchCmd: 'uv run comfyui-mcp',
    description: 'MCP automation bridge connecting AI agents to local/remote ComfyUI pipelines.',
  },
]);

const TOOLS_BY_ID = new Map(HEAVY_TOOLS_CATALOG.map((t) => [t.id, t]));

export function getPacksRoot() {
  return process.env.REELS_STUDIO_PACKS_DIR
    ? path.resolve(process.env.REELS_STUDIO_PACKS_DIR)
    : path.join(os.homedir(), '.agents', 'packs');
}

export function inspectHardwareProfile() {
  const ramGb = Number((os.totalmem() / (1024 ** 3)).toFixed(2));
  const cpus = os.cpus()?.length || 1;
  let freeDiskGb = null;
  try {
    if (typeof fs.statfsSync === 'function') {
      const st = fs.statfsSync(os.homedir());
      freeDiskGb = Number(((st.bavail * st.bsize) / (1024 ** 3)).toFixed(2));
    }
  } catch {}
  const appleSilicon = process.platform === 'darwin' && os.arch() === 'arm64';
  const advisories = [];
  if (ramGb <= 8.5) {
    advisories.push('RAM <= 8GB: Tránh chạy đồng thời Blender/ComfyUI/MuseTalk cùng Chrome render; ưu tiên headless từng bước.');
  }
  if (freeDiskGb !== null && freeDiskGb < 15) {
    advisories.push(`Dung lượng đĩa trống thấp (${freeDiskGb} GB): Kiểm tra trước khi tải checkpoint AI lớn.`);
  }
  return {
    platform: process.platform,
    arch: os.arch(),
    apple_silicon: appleSilicon,
    cpu_cores: cpus,
    ram_gb: ramGb,
    free_disk_gb: freeDiskGb,
    advisories,
  };
}

export function collectToolsStatus() {
  const packsRoot = getPacksRoot();
  const heavyRoot = path.join(packsRoot, 'heavy-tools');
  const hardware = inspectHardwareProfile();
  const ml = detectLocalMlRuntimes();

  let skillPacksCount = 0;
  try {
    if (fs.existsSync(packsRoot)) {
      skillPacksCount = fs
        .readdirSync(packsRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name !== 'heavy-tools' && !d.name.startsWith('.')).length;
    }
  } catch {}

  const heavyTools = HEAVY_TOOLS_CATALOG.map((spec) => {
    const toolDir = path.join(heavyRoot, spec.dirName);
    const installed = fs.existsSync(toolDir) && fs.statSync(toolDir).isDirectory();
    const ramOk = hardware.ram_gb >= spec.minRamGb;
    const diskOk = hardware.free_disk_gb === null ? true : hardware.free_disk_gb >= spec.minDiskGb;
    return {
      id: spec.id,
      name: spec.name,
      repo: spec.repo,
      license: spec.license,
      installed,
      path: installed ? toolDir : null,
      launch_cmd: spec.launchCmd,
      hardware_ready: ramOk && diskOk,
      hardware_note: !ramOk
        ? `Cần khuyến nghị >= ${spec.minRamGb}GB RAM (máy hiện ${hardware.ram_gb}GB)`
        : !diskOk
          ? `Cần trống >= ${spec.minDiskGb}GB đĩa`
          : 'Đủ cấu hình chạy cục bộ',
    };
  });

  return {
    version: VERSION,
    packs_root: packsRoot,
    heavy_tools_root: heavyRoot,
    skill_packs_installed: skillPacksCount,
    hardware,
    ml_runtimes: ml,
    heavy_tools: heavyTools,
    installed_heavy_count: heavyTools.filter((t) => t.installed).length,
    total_heavy_count: heavyTools.length,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

const MANIM_ASPECTS = Object.freeze({
  '9:16': '1080,1920',
  '16:9': '1920,1080',
  '1:1': '1080,1080',
});

export default {
  name: 'tools-hub',
  version: '3.2.0',
  provides: ['tools-hub'],
  needs: ['env'],

  register(api) {
    api.registerService('tools-hub', {
      HEAVY_TOOLS_CATALOG,
      inspectHardwareProfile,
      collectToolsStatus,
    });

    api.registerCommand({
      name: 'tools',
      summary: 'Inspect hardware readiness, local ML runtimes (Manim/Demucs/Blender), and MIT heavy-tools hub',
      usage: 'reels-studio tools <status | launch <tool-id> [--dry-run]>',
      async run({ args, flags }) {
        const sub = String(args[0] || 'status').toLowerCase();
        if (sub === 'status' || sub === 'ls' || sub === 'list') {
          return collectToolsStatus();
        }
        if (sub === 'launch') {
          const toolId = String(args[1] || flags.id || '').trim().toLowerCase();
          if (!toolId) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Tool ID required (valid: ${[...TOOLS_BY_ID.keys(), 'blender', 'manim'].join(', ')})`,
            );
          }
          const hardware = inspectHardwareProfile();
          if (toolId === 'blender' || toolId === 'manim') {
            const bin = toolId === 'blender'
              ? whichBin(['blender'])
              : findVenvBinary(['manim'], ['REELS_STUDIO_MANIM_PYTHON']);
            if (!bin) {
              throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, `${toolId} is not installed locally`, { exitCode: 2 });
            }
            return {
              tool: toolId,
              installed: true,
              binary: bin,
              dry_run: true,
              hardware,
              command: toolId === 'blender' ? `${bin} --background --python <scene.py>` : `${bin} render <scene.py> <Scene>`,
              zero_watermark: ZERO_WATERMARK,
            };
          }

          const spec = TOOLS_BY_ID.get(toolId);
          if (!spec) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown heavy tool "${toolId}" (valid: ${[...TOOLS_BY_ID.keys(), 'blender', 'manim'].join(', ')})`,
            );
          }
          const toolDir = path.join(getPacksRoot(), 'heavy-tools', spec.dirName);
          const installed = fs.existsSync(toolDir) && fs.statSync(toolDir).isDirectory();
          const ramWarning = hardware.ram_gb < spec.minRamGb
            ? `Cảnh báo: ${spec.name} khuyến nghị >= ${spec.minRamGb}GB RAM (máy hiện có ${hardware.ram_gb}GB).`
            : null;
          return {
            tool: spec.id,
            name: spec.name,
            license: spec.license,
            installed,
            cwd: toolDir,
            dry_run: true,
            hardware,
            warning: ramWarning,
            command: installed
              ? `cd "${toolDir}" && ${spec.launchCmd}`
              : `git clone --depth 1 https://github.com/${spec.repo}.git "${toolDir}" && cd "${toolDir}" && ${spec.launchCmd}`,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };
        }

        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown tools subcommand "${sub}" (valid: status, launch)`);
      },
    });

    api.registerCommand({
      name: 'manim-render',
      summary: 'Render a Manim Community (MIT 3Blue1Brown) Python scene cleanly to 9:16 or 16:9 MP4',
      usage: 'reels-studio manim-render <scene.py> [SceneClass] --out <out.mp4> [--aspect 9:16|16:9|1:1] [--fps 30] [--dry-run]',
      async run({ args, flags }) {
        const scriptArg = args[0] || flags.script || flags.in;
        const sceneClass = String(args[1] || flags.scene || '').trim();
        const outArg = flags.out ? String(flags.out) : '';
        if (!scriptArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Manim Python script <scene.py> is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');
        if (sceneClass && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(sceneClass)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid Manim SceneClass "${sceneClass}" (must match Python identifier)`);
        }

        const absScript = path.resolve(String(scriptArg));
        if (!fs.existsSync(absScript) || !fs.statSync(absScript).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Manim script not found: ${scriptArg}`);
        }
        const absOut = path.resolve(outArg);
        guardNotOverwriteSource(absOut, [absScript]);

        const aspect = String(flags.aspect || '9:16');
        const resolution = MANIM_ASPECTS[aspect];
        if (!resolution) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --aspect "${aspect}" (valid: 9:16, 16:9, 1:1)`);
        }
        const fps = Math.max(15, Math.min(60, Number.parseInt(String(flags.fps || 30), 10) || 30));
        const manimBin = findVenvBinary(['manim'], ['REELS_STUDIO_MANIM_PYTHON']);

        const cmdArgs = ['render', '-r', resolution, '--fps', String(fps), '--format', 'mp4', absScript];
        if (sceneClass) cmdArgs.push(sceneClass);

        if (flags['dry-run']) {
          return {
            dry_run: true,
            manim_available: Boolean(manimBin),
            manim_bin: manimBin,
            script: absScript,
            scene: sceneClass || 'auto',
            aspect,
            resolution,
            fps,
            out: absOut,
            command: [manimBin || 'manim', ...cmdArgs].join(' '),
          };
        }

        if (!manimBin) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'manim is not installed in PATH or ~/.reels-studio/venv', {
            exitCode: 2,
            hint: 'Install MIT Manim Community: uv pip install --python ~/.reels-studio/venv/bin/python manim',
          });
        }

        await withSafeTempDir('reels-studio-manim', async (tmpDir) => {
          const mediaDir = path.join(tmpDir, 'media');
          const runArgs = [
            'render',
            '--media_dir', mediaDir,
            '-r', resolution,
            '--fps', String(fps),
            '--format', 'mp4',
            '-o', 'manim_out.mp4',
            absScript,
          ];
          if (sceneClass) runArgs.push(sceneClass);
          await runCmd(manimBin, runArgs, { timeoutMs: 300_000 });

          // Locate rendered mp4 recursively inside mediaDir
          const foundMp4 = [];
          const walk = (dir) => {
            if (!fs.existsSync(dir)) return;
            for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
              const p = path.join(dir, ent.name);
              if (ent.isDirectory()) walk(p);
              else if (ent.isFile() && ent.name.endsWith('.mp4') && !p.includes('partial_movie_files')) foundMp4.push(p);
            }
          };
          walk(mediaDir);
          if (!foundMp4.length) {
            throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'Manim finished without producing an MP4 file');
          }
          publishStagedFile(foundMp4[0], absOut, { sources: [absScript] });
        });

        return {
          script: absScript,
          scene: sceneClass || 'auto',
          aspect,
          resolution,
          fps,
          out: absOut,
          engine: 'manim-community-mit',
          zero_watermark: ZERO_WATERMARK,
          zero_paywall: ZERO_PAYWALL,
        };
      },
    });

    api.registerMcpTool({
      name: 'reels_tools_status',
      description: 'Inspect Apple Silicon hardware readiness, local ML runtimes (VieNeu, Rembg, Demucs, Manim, Blender), and 5 MIT heavy-tools packs.',
      inputSchema: { type: 'object', properties: {} },
      async handler() {
        return api.kernel.runCommand('tools', ['status'], {});
      },
    });

    api.registerMcpTool({
      name: 'reels_tools_launch',
      description: 'Prepare safe launch command & hardware safety check for any MIT heavy tool (omniclip, musetalk, rust-blender-mcp, pascal-editor, comfyui-mcp, blender, manim).',
      inputSchema: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
          dry_run: { type: 'boolean' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('tools', ['launch', String(args.id)], { 'dry-run': args.dry_run !== false });
      },
    });

    api.registerMcpTool({
      name: 'reels_manim_render',
      description: 'Render a Manim Community (MIT 3Blue1Brown) Python animation script to 9:16 or 16:9 MP4.',
      inputSchema: {
        type: 'object',
        required: ['script', 'out'],
        properties: {
          script: { type: 'string' },
          scene: { type: 'string' },
          out: { type: 'string' },
          aspect: { type: 'string', enum: ['9:16', '16:9', '1:1'] },
          fps: { type: 'number' },
          dry_run: { type: 'boolean' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('manim-render', [String(args.script), ...(args.scene ? [String(args.scene)] : [])], {
          out: args.out,
          aspect: args.aspect || '9:16',
          fps: args.fps || 30,
          ...(args.dry_run ? { 'dry-run': true } : {}),
        });
      },
    });
  },
};
