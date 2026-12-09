// Reels Studio v2.0 — Scenes Module: Chrome HTML render, 9:16 safe-zones, motion-init

import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { REPO_ROOT, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  atomicWriteFile,
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  safeWriteText,
  withSafeTempDir,
} from '../core/paths.mjs';

const CHROME_MAC_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
];

const BASE_MARGINS_9X16 = Object.freeze({
  tiktok: { top: 150, bottom: 380, left: 40, right: 160 },
  reels: { top: 210, bottom: 360, left: 40, right: 140 },
  shorts: { top: 160, bottom: 400, left: 40, right: 150 },
  universal: { top: 210, bottom: 400, left: 40, right: 160 },
});

const MOTION_TEMPLATES = new Set(['hook-intro', 'podcast-caption', 'stat-card']);

function detectChromeBin() {
  const found = whichBin(
    [process.env.REELS_STUDIO_CHROME_BIN, 'google-chrome', 'chromium', 'chromium-browser', 'chrome'].filter(Boolean),
    CHROME_MAC_PATHS,
  );
  if (!found) return null;
  try {
    return fs.realpathSync(found);
  } catch {
    return found;
  }
}

function rectsIntersect(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function computeSafeZones({ width = 1080, height = 1920, platform = 'universal' }) {
  const base = BASE_MARGINS_9X16[platform];
  if (!base) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown platform "${platform}" (use tiktok, reels, shorts, or universal)`,
    );
  }
  const sx = width / 1080;
  const sy = height / 1920;

  const top = Math.round(base.top * sy);
  const bottom = Math.round(base.bottom * sy);
  const left = Math.round(base.left * sx);
  const right = Math.round(base.right * sx);

  const safeRect = {
    x: left,
    y: top,
    width: Math.max(0, width - left - right),
    height: Math.max(0, height - top - bottom),
  };

  const dangerZones = [
    { name: 'top_bar', x: 0, y: 0, width, height: top },
    { name: 'bottom_ui', x: 0, y: height - bottom, width, height: bottom },
    { name: 'left_edge', x: 0, y: 0, width: left, height },
    { name: 'right_actions', x: width - right, y: 0, width: right, height },
  ];

  return { width, height, platform, scale: { x: Number(sx.toFixed(4)), y: Number(sy.toFixed(4)) }, margins: { top, bottom, left, right }, safe_rect: safeRect, danger_zones: dangerZones };
}

function buildMotionHtml(template) {
  const headline =
    template === 'stat-card'
      ? '+312% Retention'
      : template === 'podcast-caption'
        ? 'Live Podcast Highlight'
        : 'Stop Doing It Manually';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=1080,height=1920" />
  <title>Reels Studio Motion — ${template}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 1080px; height: 1920px; background: transparent; overflow: hidden; font-family: system-ui, -apple-system, sans-serif; }
    .safe { position: absolute; top: 210px; left: 40px; right: 160px; bottom: 400px; display: flex; align-items: center; justify-content: center; }
    .card { background: rgba(11, 18, 32, 0.88); border: 2px solid #38bdf8; border-radius: 28px; padding: 48px 56px; color: #f8fafc; text-align: center; animation: pop 0.45s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
    .kicker { font-size: 28px; letter-spacing: 0.14em; text-transform: uppercase; color: #38bdf8; margin-bottom: 16px; }
    h1 { font-size: 68px; line-height: 1.12; font-weight: 800; }
    @keyframes pop { from { opacity: 0; transform: translateY(36px) scale(0.95); } to { opacity: 1; transform: translateY(0) scale(1); } }
  </style>
</head>
<body>
  <div class="safe">
    <div class="card">
      <div class="kicker">${template}</div>
      <h1>${headline}</h1>
    </div>
  </div>
</body>
</html>
`;
}

function buildRemotionTsx(template) {
  return `// Reels Studio v2 — Transparent Motion Overlay Starter (${template}, MIT)
import React from 'react';

export const OverlayScene: React.FC<{ frame?: number; fps?: number; title?: string }> = ({
  frame = 0,
  fps = 30,
  title = '${template}',
}) => {
  const progress = Math.min(1, frame / Math.max(1, fps * 0.4));
  return (
    <div
      style={{
        width: 1080,
        height: 1920,
        backgroundColor: 'transparent',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '210px 160px 400px 40px',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div
        style={{
          opacity: progress,
          transform: \`translateY(\${(1 - progress) * 28}px)\`,
          background: 'rgba(11,18,32,0.88)',
          border: '2px solid #38bdf8',
          borderRadius: 24,
          padding: '40px 52px',
          color: '#f8fafc',
          fontSize: 60,
          fontWeight: 800,
        }}
      >
        {title}
      </div>
    </div>
  );
};
`;
}

export default {
  name: 'scenes',
  version: '2.0.0',
  provides: ['scenes'],
  needs: ['env'],

  register(api) {
    api.registerService('scenes', { computeSafeZones, detectChromeBin });

    api.registerCommand({
      name: 'render',
      summary: 'Render an HTML/CSS/SVG page to PNG via Headless Chrome/Chromium',
      usage: 'reels-studio render <page.html> --out <file.png> [--width 1080] [--height 1920]',
      async run({ args, flags }) {
        const pageArg = args[0];
        const outArg = flags.out ? String(flags.out) : '';
        if (!pageArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'HTML page path is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.png> is required');

        const absPage = path.resolve(pageArg);
        if (!fs.existsSync(absPage) || !fs.statSync(absPage).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `HTML page not found: ${pageArg}`);
        }
        const absOut = guardNotOverwriteSource(outArg, [absPage]);

        const width = Number.parseInt(String(flags.width ?? '1080'), 10);
        const height = Number.parseInt(String(flags.height ?? '1920'), 10);
        if (!Number.isFinite(width) || width < 64 || !Number.isFinite(height) || height < 64) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--width and --height must be integers >= 64');
        }

        const chromeBin = detectChromeBin();
        if (!chromeBin) {
          throw new ReelsStudioError(
            ERROR_CODES.TOOL_MISSING,
            'Headless Chrome/Chromium not found on this machine',
            {
              exitCode: 2,
              hint: 'Install Google Chrome or Chromium, or set REELS_STUDIO_CHROME_BIN=/path/to/chrome.',
            },
          );
        }

        await withSafeTempDir('reels-studio-render', async (tmpDir) => {
          const tmpPng = path.join(tmpDir, 'frame.png');
          await runCmd(
            chromeBin,
            [
              '--headless=new',
              '--disable-gpu',
              '--no-sandbox',
              '--hide-scrollbars',
              '--default-background-color=00000000',
              `--window-size=${width},${height}`,
              `--screenshot=${tmpPng}`,
              `file://${absPage}`,
            ],
            { timeoutMs: 45_000, errorCode: ERROR_CODES.RENDER_FAILED },
          );
          if (!fs.existsSync(tmpPng)) {
            throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'Chrome completed without writing screenshot PNG');
          }
          atomicWriteFile(absOut, fs.readFileSync(tmpPng), { rejectHardlink: true });
        });

        return {
          out: absOut,
          source: absPage,
          width,
          height,
          browser: chromeBin,
        };
      },
    });

    api.registerCommand({
      name: 'safe-zones',
      summary: 'Compute linearly scaled 9:16 platform safe zones and detect UI box collisions',
      usage: 'reels-studio safe-zones --width 1080 --height 1920 [--platform tiktok|reels|shorts|universal] [--boxes <boxes.json>]',
      async run({ flags }) {
        const width = Number.parseInt(String(flags.width ?? '1080'), 10);
        const height = Number.parseInt(String(flags.height ?? '1920'), 10);
        if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--width and --height must be positive integers');
        }
        const platform = String(flags.platform || 'universal');
        const zones = computeSafeZones({ width, height, platform });

        const collisions = [];
        let boxesChecked = 0;

        if (flags.boxes) {
          const boxesPath = path.resolve(String(flags.boxes));
          if (!fs.existsSync(boxesPath)) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Boxes file not found: ${flags.boxes}`);
          }
          let parsed;
          try {
            parsed = JSON.parse(fs.readFileSync(boxesPath, 'utf8'));
          } catch {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Invalid JSON in --boxes file');
          }
          const boxes = Array.isArray(parsed) ? parsed : parsed?.boxes;
          if (!Array.isArray(boxes)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--boxes must be a JSON array or { boxes: [...] }');
          }

          boxesChecked = boxes.length;
          for (let i = 0; i < boxes.length; i++) {
            const b = boxes[i];
            const box = {
              id: b.id || b.label || `box-${i + 1}`,
              x: Number(b.x),
              y: Number(b.y),
              width: Number(b.width),
              height: Number(b.height),
            };
            if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) {
              throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid box geometry at index ${i}`);
            }

            const hits = [];
            if (box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height) {
              hits.push('out_of_bounds');
            }
            for (const dz of zones.danger_zones) {
              if (rectsIntersect(box, dz)) {
                hits.push(dz.name);
              }
            }
            if (hits.length > 0) {
              collisions.push({ id: box.id, box, zones: hits });
            }
          }
        }

        return {
          ...zones,
          boxes_checked: boxesChecked,
          collisions,
          pass: collisions.length === 0,
        };
      },
    });

    api.registerCommand({
      name: 'motion-init',
      summary: 'Scaffold a transparent HTML/GSAP + Remotion motion overlay starter',
      usage: 'reels-studio motion-init <dir> [--template hook-intro|podcast-caption|stat-card]',
      async run({ args, flags }) {
        const dirArg = args[0];
        if (!dirArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Target directory is required');
        const template = String(flags.template || 'hook-intro');
        if (!MOTION_TEMPLATES.has(template)) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Unknown --template "${template}" (use hook-intro, podcast-caption, or stat-card)`,
          );
        }

        const absDir = ensureDirSafe(dirArg);

        const htmlPath = ensureContainedNonSymlink('scene.html', absDir);
        const tsxPath = ensureContainedNonSymlink('remotion-template.tsx', absDir);
        const manifestPath = ensureContainedNonSymlink('manifest.json', absDir);

        safeWriteText(htmlPath, buildMotionHtml(template), { rootDir: absDir });
        safeWriteText(tsxPath, buildRemotionTsx(template), { rootDir: absDir });
        safeWriteText(
          manifestPath,
          `${JSON.stringify({ template, width: 1080, height: 1920, fps: 30, duration_sec: 4, transparent: true }, null, 2)}\n`,
          { rootDir: absDir },
        );

        return {
          dir: absDir,
          template,
          files: [htmlPath, tsxPath, manifestPath],
        };
      },
    });

    api.registerCommand({
      name: 'motion-render',
      summary: 'Render deterministic 30/60fps HTML/GSAP/Canvas/SVG motion video to MP4 via local Playwright Chromium + FFmpeg',
      usage: 'reels-studio motion-render <film.html> --out <out.mp4> [--width 1080] [--height 1920] [--fps 30] [--duration 0] [--audio <track.wav>] [--contact-sheet <sheet.jpg>] [--dry-run]',
      async run({ args, flags }) {
        const htmlArg = args[0] || (flags.html ? String(flags.html) : '');
        const outArg = flags.out ? String(flags.out) : '';
        if (!htmlArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'HTML film path is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <out.mp4> is required');

        const absHtml = path.resolve(htmlArg);
        if (!fs.existsSync(absHtml) || !fs.statSync(absHtml).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `HTML film not found: ${htmlArg}`);
        }
        const absAudio = flags.audio ? path.resolve(String(flags.audio)) : '';
        if (absAudio && (!fs.existsSync(absAudio) || !fs.statSync(absAudio).isFile())) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Audio file not found: ${flags.audio}`);
        }
        const sources = [absHtml, absAudio].filter(Boolean);
        const absOut = guardNotOverwriteSource(outArg, sources);
        const absSheet = flags['contact-sheet']
          ? guardNotOverwriteSource(String(flags['contact-sheet']), [...sources, absOut])
          : '';

        const width = Number.parseInt(String(flags.width ?? '1080'), 10);
        const height = Number.parseInt(String(flags.height ?? '1920'), 10);
        const fps = Number.parseInt(String(flags.fps ?? '30'), 10);
        const duration = Number.parseFloat(String(flags.duration ?? '0'));
        if (!Number.isFinite(width) || width < 64 || !Number.isFinite(height) || height < 64) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--width and --height must be integers >= 64');
        }
        if (!Number.isFinite(fps) || fps < 1 || fps > 60) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--fps must be between 1 and 60');
        }
        if (!Number.isFinite(duration) || duration < 0) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--duration must be >= 0 (0 = auto-detect)');
        }

        const scriptPath = path.join(REPO_ROOT, 'scripts', 'render-html-motion.py');
        if (!fs.existsSync(scriptPath)) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, `Renderer script missing: ${scriptPath}`);
        }

        const pyArgs = [
          scriptPath,
          absHtml,
          '--out', absOut,
          '--width', String(width),
          '--height', String(height),
          '--fps', String(fps),
          '--duration', String(duration),
        ];
        if (absAudio) pyArgs.push('--audio', absAudio);
        if (absSheet) pyArgs.push('--contact-sheet', absSheet);
        if (flags.selector) pyArgs.push('--selector', String(flags.selector));
        if (flags.query) pyArgs.push('--query', String(flags.query));
        if (flags.webgl) pyArgs.push('--webgl');
        if (flags['gl-backend']) pyArgs.push('--gl-backend', String(flags['gl-backend']));

        if (flags['dry-run']) {
          return {
            ok: true,
            command: 'motion-render',
            dry_run: true,
            html: absHtml,
            out: absOut,
            audio: absAudio || null,
            contact_sheet: absSheet || null,
            width,
            height,
            fps,
            duration,
            renderer: scriptPath,
            zero_watermark: ZERO_WATERMARK,
            zero_paywall: ZERO_PAYWALL,
          };
        }

        const pyBin = whichBin(['python3', 'python']);
        if (!pyBin) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'python3 is required for Playwright Chromium motion-render', { exitCode: 2 });
        }
        await runCmd(pyBin, pyArgs, { timeoutMs: 600_000, errorCode: ERROR_CODES.RENDER_FAILED });
        if (!fs.existsSync(absOut) || fs.statSync(absOut).size === 0) {
          throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'motion-render exited without producing MP4');
        }
        const sizeBytes = fs.statSync(absOut).size;
        return {
          ok: true,
          command: 'motion-render',
          html: absHtml,
          out: absOut,
          contact_sheet: absSheet || null,
          width,
          height,
          fps,
          size_bytes: sizeBytes,
          size_mb: Number((sizeBytes / (1024 * 1024)).toFixed(3)),
          zero_watermark: ZERO_WATERMARK,
          zero_paywall: ZERO_PAYWALL,
        };
      },
    });

    api.registerMcpTool({
      name: 'reels_motion_render',
      description: 'Render a deterministic 30/60fps HTML/GSAP/Canvas motion composition (seek(t), HyperFrames, Bang-Motion, Comic Hype, Explainer) to MP4 via local Playwright Chromium + FFmpeg',
      inputSchema: {
        type: 'object',
        required: ['html', 'out'],
        properties: {
          html: { type: 'string', description: 'Path to HTML motion composition (index.html or film.html)' },
          out: { type: 'string', description: 'Output MP4 path' },
          width: { type: 'number' },
          height: { type: 'number' },
          fps: { type: 'number' },
          duration: { type: 'number', description: 'Seconds (0 = auto-detect from timeline)' },
          audio: { type: 'string', description: 'Optional audio WAV/M4A/MP3 to mux' },
          contact_sheet: { type: 'string', description: 'Optional 12-frame contact sheet JPG path' },
          webgl: { type: 'boolean', description: 'Enable WebGL / Three.js rendering (SwiftShader ANGLE)' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = { out: args.out };
        if (args.width !== undefined) flags.width = String(args.width);
        if (args.height !== undefined) flags.height = String(args.height);
        if (args.fps !== undefined) flags.fps = String(args.fps);
        if (args.duration !== undefined) flags.duration = String(args.duration);
        if (args.audio) flags.audio = String(args.audio);
        if (args.contact_sheet) flags['contact-sheet'] = String(args.contact_sheet);
        if (args.webgl) flags.webgl = true;
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('motion-render', [args.html], flags);
      },
    });
  },
};
