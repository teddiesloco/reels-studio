// Reels Studio v4.2.0 — Nano Banana Parallax (Google Gemini, Apache-2.0) Workspace & Pipeline Integration Tests
// Verifies skill bundling, Apache-2.0 attribution, workspace .agents/skills install, Antigravity host install,
// Gemini Nano Banana 3 Interactions API dry-run, MCP resources, and real 1344x756 -> 4K RGBA WebP pipeline.

import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

import { ERROR_CODES } from '../engine/core/errors.mjs';
import { createKernel } from '../engine/core/kernel.mjs';
import { handleJsonRpcMessage } from '../engine/core/mcp-server.mjs';
import {
  buildImageProvenanceSettings,
  decodeImageResponse,
  inspectImageBufferDims,
  resolveProviderImageRequestSpec,
} from '../engine/modules/ai-gen.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');

const CANONICAL_SKILL_DIR = path.join(REPO_ROOT, 'skills', 'nano-banana-parallax');
const WORKSPACE_SKILL_DIR = path.join(REPO_ROOT, '.agents', 'skills', 'nano-banana-parallax');

const REQUIRED_SKILL_FILES = [
  'SKILL.md',
  'LICENSE',
  'NOTICE',
  path.join('references', 'prompt-recipes.md'),
  path.join('scripts', 'layer_pipeline.mjs'),
  path.join('scripts', 'qa_capture.mjs'),
  path.join('scripts', 'package.json'),
  path.join('scripts', 'package-lock.json'),
];

let TMP_DIR = '';
let KERNEL = null;

function runCli(args, opts = {}) {
  const res = spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd: opts.cwd || REPO_ROOT,
    env: { ...process.env, ...(opts.env || {}) },
    input: opts.input,
    encoding: 'utf8',
    timeout: opts.timeout || 60_000,
    maxBuffer: 12 * 1024 * 1024,
  });
  let json = null;
  const lines = String(res.stdout || '').trim().split('\n').filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      json = JSON.parse(lines[i]);
      break;
    } catch {}
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

before(async () => {
  TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-nano-parallax-'));
  KERNEL = await createKernel();
});

after(() => {
  if (TMP_DIR && fs.existsSync(TMP_DIR)) {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  }
});

describe('Reels Studio v4.2.0 — Gemini nano-banana-parallax Skill Integration (Apache-2.0)', () => {
  test('1. Canonical & workspace .agents/skills bundles match 100%, preserve Apache-2.0 attribution & keep root 0-dep', () => {
    for (const rel of REQUIRED_SKILL_FILES) {
      const canonicalFile = path.join(CANONICAL_SKILL_DIR, rel);
      const workspaceFile = path.join(WORKSPACE_SKILL_DIR, rel);
      assert.ok(fs.existsSync(canonicalFile), `Missing canonical skill file: ${rel}`);
      assert.ok(fs.existsSync(workspaceFile), `Missing workspace skill file: ${rel}`);
      assert.deepEqual(
        fs.readFileSync(canonicalFile),
        fs.readFileSync(workspaceFile),
        `Workspace skill drift detected in ${rel}`,
      );
    }

    const licenseTxt = fs.readFileSync(path.join(CANONICAL_SKILL_DIR, 'LICENSE'), 'utf8');
    assert.ok(licenseTxt.includes('Apache License') && licenseTxt.includes('Version 2.0'));

    const skillNotice = fs.readFileSync(path.join(CANONICAL_SKILL_DIR, 'NOTICE'), 'utf8');
    assert.ok(skillNotice.includes('Google LLC') && skillNotice.includes('google-gemini/demolab') && skillNotice.includes('Apache'));

    const rootNotice = fs.readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    assert.ok(rootNotice.includes('Nano Banana Parallax') && rootNotice.includes('Google LLC') && rootNotice.includes('Apache License 2.0'));

    const skillMd = fs.readFileSync(path.join(CANONICAL_SKILL_DIR, 'SKILL.md'), 'utf8');
    assert.ok(skillMd.includes('name: nano-banana-parallax'));
    assert.ok(skillMd.includes('gemini-nano-banana-3'));
    assert.ok(skillMd.includes('--flip-x'));

    // Root package stays zero runtime dependencies and lists both skills/ & workspace .agents/skills/
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.dependencies, undefined);
    assert.ok(pkg.files.includes('skills/'));
    assert.ok(pkg.files.includes('.agents/skills/'));

    // Companion official Google video/3D skills + built-in MIT Three.js papercraft synced in both skills/ and .agents/skills/
    const extraWorkspaceSkills = [
      { name: 'remotion', files: ['SKILL.md', 'LICENSE', 'NOTICE', path.join('examples', 'WalkthroughComposition.tsx'), path.join('scripts', 'download-stitch-asset.sh')] },
      { name: 'gemini-omni-flash-api', files: ['SKILL.md', 'LICENSE', 'NOTICE', path.join('scripts', 'upload_file.py'), path.join('scripts', 'video', 'generate_video.py')] },
      { name: 'genie-4-live-world', files: ['SKILL.md', 'LICENSE', 'NOTICE'] },
      { name: 'papercraft', files: ['SKILL.md', 'NOTICE'] },
    ];
    for (const sk of extraWorkspaceSkills) {
      for (const rel of sk.files) {
        const cFile = path.join(REPO_ROOT, 'skills', sk.name, rel);
        const wFile = path.join(REPO_ROOT, '.agents', 'skills', sk.name, rel);
        assert.ok(fs.existsSync(cFile), `Missing canonical ${sk.name}/${rel}`);
        assert.ok(fs.existsSync(wFile), `Missing workspace .agents/skills/${sk.name}/${rel}`);
        assert.deepEqual(fs.readFileSync(cFile), fs.readFileSync(wFile), `Drift in ${sk.name}/${rel}`);
      }
    }

    // Plugin & Gemini extension manifests stay compliant
    const claudePlugin = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
    for (const expectedSkill of ['./skills/nano-banana-parallax', './skills/gemini-omni-flash-api', './skills/genie-4-live-world', './skills/remotion', './skills/papercraft']) {
      assert.ok(claudePlugin.skills.includes(expectedSkill), `plugin.json missing ${expectedSkill}`);
    }

    const geminiExt = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'gemini-extension.json'), 'utf8'));
    assert.equal(geminiExt.contextFileName, 'skills/reels-studio/SKILL.md');
    assert.ok(geminiExt.description.includes('nano-banana-parallax'));

    // Main reels-studio SKILL.md stays <= 4096 bytes
    const mainSkillBytes = fs.statSync(path.join(REPO_ROOT, 'skills', 'reels-studio', 'SKILL.md')).size;
    assert.ok(mainSkillBytes > 0 && mainSkillBytes <= 4096, `Main SKILL.md exceeded 4096 B: ${mainSkillBytes}`);

    // Remotion asset helper script must pass Stitch API key via stdin (-K -), never via -H argv, and reject quotes/backslashes/newlines
    const dlScriptPath = path.join(REPO_ROOT, 'skills', 'remotion', 'scripts', 'download-stitch-asset.sh');
    const dlScript = fs.readFileSync(dlScriptPath, 'utf8');
    assert.ok(dlScript.includes('CURL_EXTRA=(-K -)') && !dlScript.includes('-H "X-Goog-Api-Key'), 'download-stitch-asset.sh must not pass API key in argv');
    const bashCheck = spawnSync('bash', ['-n', dlScriptPath], { encoding: 'utf8' });
    assert.equal(bashCheck.status, 0, bashCheck.stderr);
    for (const badKey of ['bad"quote', 'bad\\slash', 'bad\nline']) {
      const badRes = spawnSync('bash', [dlScriptPath, 'https://stitch.googleapis.com/v1/projects/p/screens/s:download', path.join(TMP_DIR, 'stitch-bad.png')], {
        env: { ...process.env, STITCH_API_KEY: badKey },
        encoding: 'utf8',
      });
      assert.equal(badRes.status, 1, `download-stitch-asset.sh must reject unsafe STITCH_API_KEY: ${JSON.stringify(badKey)}`);
    }

    // P1 regression: download-stitch-asset.sh must NEVER delete/corrupt a pre-existing output file on download OR JSON-unwrap failure
    const stitchDir = path.join(TMP_DIR, 'stitch-preserve');
    fs.mkdirSync(stitchDir, { recursive: true });
    const existingAsset = path.join(stitchDir, 'screen.png');
    fs.writeFileSync(existingAsset, 'EXISTING-PRECIOUS-ASSET', 'utf8');

    // (a) Download failure preserves existing file and leaves no temp file behind
    const failBinDir = path.join(TMP_DIR, 'fake-curl-fail-bin');
    fs.mkdirSync(failBinDir, { recursive: true });
    const failCurl = path.join(failBinDir, 'curl');
    fs.writeFileSync(failCurl, '#!/bin/bash\nexit 22\n', { mode: 0o755 });
    const dlFailRes = spawnSync('bash', [dlScriptPath, 'https://storage.googleapis.com/stitch/fail.png', existingAsset], {
      env: { ...process.env, PATH: `${failBinDir}:${process.env.PATH}` },
      encoding: 'utf8',
    });
    assert.notEqual(dlFailRes.status, 0);
    assert.equal(fs.readFileSync(existingAsset, 'utf8'), 'EXISTING-PRECIOUS-ASSET', 'Download failure must preserve existing output file');
    assert.deepEqual(fs.readdirSync(stitchDir), ['screen.png'], 'Download failure must clean up temp file');

    // (b) Stitch JSON unwrap failure preserves existing file and cleans up temp file
    const badJsonBinDir = path.join(TMP_DIR, 'fake-curl-badjson-bin');
    fs.mkdirSync(badJsonBinDir, { recursive: true });
    const badJsonCurl = path.join(badJsonBinDir, 'curl');
    fs.writeFileSync(
      badJsonCurl,
      '#!/bin/bash\nout=""\nwhile [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then out="$2"; shift 2; else shift; fi; done\nprintf "{not-valid-json" > "$out"\nexit 0\n',
      { mode: 0o755 },
    );
    const unwrapFailRes = spawnSync(
      'bash',
      [dlScriptPath, 'https://stitch.googleapis.com/v1/projects/p/screens/s:download', existingAsset],
      {
        env: { ...process.env, STITCH_API_KEY: 'valid-test-key', PATH: `${badJsonBinDir}:${process.env.PATH}` },
        encoding: 'utf8',
      },
    );
    assert.notEqual(unwrapFailRes.status, 0);
    assert.equal(fs.readFileSync(existingAsset, 'utf8'), 'EXISTING-PRECIOUS-ASSET', 'JSON unwrap failure must preserve existing output file');
    assert.deepEqual(fs.readdirSync(stitchDir), ['screen.png'], 'JSON unwrap failure must clean up temp file');

    // npm pack --dry-run must NEVER bundle any node_modules files from workspace or canonical skills
    const packRes = spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 30_000, maxBuffer: 12 * 1024 * 1024 });
    assert.equal(packRes.status, 0, packRes.stderr || packRes.stdout);
    const packMeta = JSON.parse(packRes.stdout)[0];
    const leakedNodeModules = (packMeta.files || []).filter((f) => String(f.path).includes('node_modules'));
    assert.deepEqual(leakedNodeModules, [], `npm pack leaked node_modules files: ${leakedNodeModules.length}`);

    // Canonical skills/ directory must stay free of node_modules so mutant-gate & npm pack remain clean
    assert.equal(fs.existsSync(path.join(CANONICAL_SKILL_DIR, 'scripts', 'node_modules')), false);
  });

  test('2. reels skills ls/show/install/uninstall support workspace .agents/skills & enforce symlink/traversal guards', () => {
    const ls = runCli(['skills', 'ls', '--json']);
    assert.equal(ls.status, 0, ls.stderr || ls.stdout);
    const bundledNames = (ls.json.bundled_skills || []).map((s) => s.name);
    for (const expected of ['nano-banana-parallax', 'gemini-omni-flash-api', 'genie-4-live-world', 'remotion', 'papercraft']) {
      assert.ok(bundledNames.includes(expected), `Missing ${expected} in bundled_skills: ${bundledNames}`);
    }
    const nanoMeta = ls.json.bundled_skills.find((s) => s.name === 'nano-banana-parallax');
    assert.equal(nanoMeta.has_scripts, true);
    assert.equal(nanoMeta.has_references, true);

    const show = runCli(['skills', 'show', 'nano-banana-parallax', '--json']);
    assert.equal(show.status, 0, show.stderr || show.stdout);
    assert.equal(show.json.name, 'nano-banana-parallax');
    assert.equal(show.json.source, 'bundled');
    assert.ok(show.json.content.includes('Nano Banana Parallax'));

    const trav = runCli(['skills', 'show', '../package.json', '--json']);
    assert.notEqual(trav.status, 0);
    assert.equal(trav.json?.error?.code, ERROR_CODES.INPUT_INVALID);

    // Install workspace-scoped skill into an isolated project
    const projWs = path.join(TMP_DIR, 'demo-workspace-project');
    fs.mkdirSync(projWs, { recursive: true });
    const dryWs = runCli(['skills', 'install', '--skill', 'nano-banana-parallax', '--workspace', projWs, '--dry-run']);
    assert.equal(dryWs.status, 0, dryWs.stderr || dryWs.stdout);
    assert.equal(dryWs.json.dry_run, true);
    assert.equal(fs.existsSync(path.join(projWs, '.agents')), false, '--dry-run must not write files');

    const insWs = runCli(['skills', 'install', '--skill', 'nano-banana-parallax', '--workspace', projWs]);
    assert.equal(insWs.status, 0, insWs.stderr || insWs.stdout);
    assert.equal(insWs.json.scope, 'workspace');
    assert.equal(insWs.json.skill, 'nano-banana-parallax');
    const wsTarget = path.join(projWs, '.agents', 'skills', 'nano-banana-parallax');
    for (const rel of REQUIRED_SKILL_FILES) {
      assert.ok(fs.existsSync(path.join(wsTarget, rel)), `Workspace install missing ${rel}`);
    }
    assert.ok(fs.existsSync(path.join(wsTarget, '.reels-studio-skill.json')), 'Missing workspace ownership manifest');
    assert.equal(fs.existsSync(path.join(wsTarget, 'scripts', 'node_modules')), false);

    // P1 regression: uninstall --dry-run must NOT delete any files
    const dryUn = runCli(['skills', 'uninstall', '--skill', 'nano-banana-parallax', '--workspace', projWs, '--dry-run']);
    assert.equal(dryUn.status, 0, dryUn.stderr || dryUn.stdout);
    assert.equal(dryUn.json.dry_run, true);
    assert.equal(dryUn.json.removed[0].would_remove, true);
    assert.equal(dryUn.json.removed[0].removed, false);
    assert.ok(fs.existsSync(path.join(wsTarget, 'SKILL.md')), '--dry-run must keep SKILL.md intact');

    // P1 regression: uninstall preserves extra user-owned files inside workspace skill dir
    const userNote = path.join(wsTarget, 'my-custom-notes.txt');
    fs.writeFileSync(userNote, 'keep-me', 'utf8');
    const unPreserve = runCli(['skills', 'uninstall', '--skill', 'nano-banana-parallax', '--workspace', projWs]);
    assert.equal(unPreserve.status, 0, unPreserve.stderr || unPreserve.stdout);
    assert.equal(unPreserve.json.removed[0].preserved_unmanaged, true);
    assert.equal(fs.existsSync(path.join(wsTarget, 'SKILL.md')), false);
    assert.equal(fs.readFileSync(userNote, 'utf8'), 'keep-me', 'User-owned file must be preserved');
    fs.rmSync(userNote);
    fs.rmdirSync(wsTarget);

    // Clean re-install + clean uninstall removes entire directory
    const reIns = runCli(['skills', 'install', '--skill', 'nano-banana-parallax', '--workspace', projWs]);
    assert.equal(reIns.status, 0, reIns.stderr || reIns.stdout);
    const unWs = runCli(['skills', 'uninstall', '--skill', 'nano-banana-parallax', '--workspace', projWs]);
    assert.equal(unWs.status, 0, unWs.stderr || unWs.stdout);
    assert.equal(unWs.json.removed[0].removed, true);
    assert.equal(unWs.json.removed[0].preserved_unmanaged, false);
    assert.equal(fs.existsSync(wsTarget), false);

    // P1 regression: refuse to uninstall an unmanaged user skill directory (missing .reels-studio-skill.json)
    const userSkillDir = path.join(projWs, '.agents', 'skills', 'user-own-skill');
    fs.mkdirSync(userSkillDir, { recursive: true });
    fs.writeFileSync(path.join(userSkillDir, 'SKILL.md'), '# User Skill\n', 'utf8');
    const unmanagedFail = runCli(['skills', 'uninstall', '--skill', 'user-own-skill', '--workspace', projWs]);
    assert.notEqual(unmanagedFail.status, 0);
    assert.equal(unmanagedFail.json?.error?.code, ERROR_CODES.PATH_FORBIDDEN);
    assert.ok(fs.existsSync(path.join(userSkillDir, 'SKILL.md')), 'Unmanaged user skill must remain untouched');

    // P1 regression (host-scoped): skills install/uninstall --target antigravity enforces ownership manifest, --dry-run & preserves user files
    const hostHome = path.join(TMP_DIR, 'host-uninstall-home');
    fs.mkdirSync(hostHome, { recursive: true });
    const insHost = runCli(['skills', 'install', '--skill', 'nano-banana-parallax', '--target', 'antigravity', '--base-home', hostHome]);
    assert.equal(insHost.status, 0, insHost.stderr || insHost.stdout);
    assert.equal(insHost.json.within_budget, true);
    const hostGeminiDir = path.join(hostHome, '.gemini', 'skills', 'nano-banana-parallax');
    assert.ok(fs.existsSync(path.join(hostGeminiDir, '.reels-studio-skill.json')));

    const dryUnHost = runCli(['skills', 'uninstall', '--skill', 'nano-banana-parallax', '--target', 'antigravity', '--base-home', hostHome, '--dry-run']);
    assert.equal(dryUnHost.status, 0, dryUnHost.stderr || dryUnHost.stdout);
    assert.equal(dryUnHost.json.dry_run, true);
    assert.ok(dryUnHost.json.removed.every((r) => r.would_remove === true && r.removed === false));
    assert.ok(fs.existsSync(path.join(hostGeminiDir, 'SKILL.md')), 'Host uninstall --dry-run must not delete files');

    const hostUserFile = path.join(hostGeminiDir, 'custom-user-note.md');
    fs.writeFileSync(hostUserFile, 'keep-host-note', 'utf8');
    const unHostPreserve = runCli(['skills', 'uninstall', '--skill', 'nano-banana-parallax', '--target', 'antigravity', '--base-home', hostHome]);
    assert.equal(unHostPreserve.status, 0, unHostPreserve.stderr || unHostPreserve.stdout);
    assert.equal(fs.existsSync(path.join(hostGeminiDir, 'SKILL.md')), false);
    assert.equal(fs.readFileSync(hostUserFile, 'utf8'), 'keep-host-note', 'Host uninstall must preserve unmanaged user file');

    // Host-scoped unmanaged user skill must be refused before any mutation
    const hostUnmanagedDir = path.join(hostHome, '.gemini', 'skills', 'user-host-skill');
    fs.mkdirSync(hostUnmanagedDir, { recursive: true });
    fs.writeFileSync(path.join(hostUnmanagedDir, 'SKILL.md'), '# Host User Skill\n', 'utf8');
    const hostUnmanagedFail = runCli(['skills', 'uninstall', '--skill', 'user-host-skill', '--target', 'antigravity', '--base-home', hostHome]);
    assert.notEqual(hostUnmanagedFail.status, 0);
    assert.equal(hostUnmanagedFail.json?.error?.code, ERROR_CODES.PATH_FORBIDDEN);
    assert.ok(fs.existsSync(path.join(hostUnmanagedDir, 'SKILL.md')), 'Unmanaged host skill must remain untouched');

    // Refuse symlinked workspace root
    const symWs = path.join(TMP_DIR, 'sym-workspace');
    fs.symlinkSync(projWs, symWs);
    const symFail = runCli(['skills', 'install', '--skill', 'nano-banana-parallax', '--workspace', symWs]);
    assert.equal(symFail.status, 2);
    assert.equal(symFail.json?.error?.code, ERROR_CODES.PATH_FORBIDDEN);
  });

  test('3. reels install-hosts --host antigravity installs companion nano-banana-parallax skill safely & respects --dry-run', () => {
    const tmpHome = path.join(TMP_DIR, 'antigravity-home');
    fs.mkdirSync(tmpHome, { recursive: true });

    const dry = runCli(['install-hosts', '--host', 'antigravity', '--dry-run', '--base-home', tmpHome]);
    assert.equal(dry.status, 0, dry.stderr || dry.stdout);
    assert.equal(dry.json.results.length, 1);
    assert.ok(dry.json.results[0].companionSkills.some((c) => c.name === 'nano-banana-parallax'));
    assert.equal(fs.readdirSync(tmpHome).length, 0, 'install-hosts --dry-run must not write files');

    const apply = runCli(['install-hosts', '--host', 'antigravity', '--base-home', tmpHome]);
    assert.equal(apply.status, 0, apply.stderr || apply.stdout);
    assert.ok(fs.existsSync(path.join(tmpHome, '.gemini', 'skills', 'reels-studio', 'SKILL.md')));
    for (const rel of REQUIRED_SKILL_FILES) {
      assert.ok(
        fs.existsSync(path.join(tmpHome, '.gemini', 'skills', 'nano-banana-parallax', rel)),
        `Antigravity host install missing companion file: ${rel}`,
      );
    }
    for (const compName of ['gemini-omni-flash-api', 'genie-4-live-world', 'remotion', 'papercraft']) {
      assert.ok(
        fs.existsSync(path.join(tmpHome, '.gemini', 'skills', compName, 'SKILL.md')),
        `Antigravity host install missing companion skill: ${compName}`,
      );
    }

    // Idempotency regression: running install-hosts a SECOND time over existing references/ & scripts/ directories must succeed
    const apply2 = runCli(['install-hosts', '--host', 'antigravity', '--base-home', tmpHome]);
    assert.equal(apply2.status, 0, `2nd idempotent install-hosts run failed: ${apply2.stderr || apply2.stdout}`);
    assert.equal(apply2.json.ok, true);
    assert.ok(apply2.json.results[0].companionSkills.every((c) => c.status === 'updated'));

    // P2 regression: install-hosts writes ownership manifest so skills uninstall works end-to-end (--dry-run -> uninstall)
    const coreDir = path.join(tmpHome, '.gemini', 'skills', 'reels-studio');
    const compDir = path.join(tmpHome, '.gemini', 'skills', 'nano-banana-parallax');
    assert.ok(fs.existsSync(path.join(coreDir, '.reels-studio-skill.json')), 'install-hosts must write ownership manifest for core skill');
    assert.ok(fs.existsSync(path.join(compDir, '.reels-studio-skill.json')), 'install-hosts must write ownership manifest for companion skill');

    const compDryUn = runCli(['skills', 'uninstall', '--skill', 'nano-banana-parallax', '--target', 'antigravity', '--base-home', tmpHome, '--dry-run']);
    assert.equal(compDryUn.status, 0, compDryUn.stderr || compDryUn.stdout);
    const compGeminiDry = compDryUn.json.removed.find((r) => r.dir === compDir);
    assert.equal(compGeminiDry?.would_remove, true);
    assert.ok(fs.existsSync(path.join(compDir, 'SKILL.md')));

    const userCompNote = path.join(compDir, 'user-custom.txt');
    fs.writeFileSync(userCompNote, 'preserve-after-install-hosts', 'utf8');
    const compUn = runCli(['skills', 'uninstall', '--skill', 'nano-banana-parallax', '--target', 'antigravity', '--base-home', tmpHome]);
    assert.equal(compUn.status, 0, compUn.stderr || compUn.stdout);
    assert.equal(fs.existsSync(path.join(compDir, 'SKILL.md')), false);
    assert.equal(fs.readFileSync(userCompNote, 'utf8'), 'preserve-after-install-hosts');

    const coreDryUn = runCli(['skills', 'uninstall', '--target', 'antigravity', '--base-home', tmpHome, '--dry-run']);
    assert.equal(coreDryUn.status, 0, coreDryUn.stderr || coreDryUn.stdout);
    const coreUn = runCli(['skills', 'uninstall', '--target', 'antigravity', '--base-home', tmpHome]);
    assert.equal(coreUn.status, 0, coreUn.stderr || coreUn.stdout);
    assert.equal(fs.existsSync(coreDir), false);
  });

  test('4. reels image supports gemini-nano-banana-3 v1beta interactions dry-run & MCP exposes skill resources', async () => {
    const modelsRes = await KERNEL.runCommand('models', ['ls'], {});
    const geminiProvider = modelsRes.image_providers.find((p) => p.id === 'gemini');
    assert.ok(geminiProvider);
    assert.ok(geminiProvider.recommended_models.includes('gemini-nano-banana-3'));

    // Nano Banana 3 dry-run resolves v1beta/interactions with requested_size tier (1K/2K/4K) without fabricating exact requested pixels
    for (const tier of ['1K', '2K', '4K']) {
      const nanoDry = await KERNEL.runCommand('image', ['create'], {
        provider: 'gemini',
        model: 'gemini-nano-banana-3',
        aspect: '16:9',
        size: tier,
        background: 'transparent',
        thinking: 'medium',
        prompt: 'Foreground botanical branch anchored bottom-right on transparent RGBA PNG',
        out: path.join(TMP_DIR, `layer-near-${tier}.png`),
        'dry-run': true,
      });
      assert.equal(nanoDry.provider, 'gemini');
      assert.equal(nanoDry.model, 'gemini-nano-banana-3');
      assert.equal(nanoDry.design_width, 1920);
      assert.equal(nanoDry.design_height, 1080);
      assert.equal(nanoDry.requested_width, null);
      assert.equal(nanoDry.requested_height, null);
      assert.equal(nanoDry.requested_size, tier);
      assert.equal(nanoDry.background, 'transparent');
      assert.equal(nanoDry.endpoint, 'https://generativelanguage.googleapis.com/v1beta/interactions');
    }

    // Backwards-compatibility: default gemini image model remains imagen-3.0-generate-002 on :predict
    const legacyDry = await KERNEL.runCommand('image', ['create'], {
      provider: 'gemini',
      aspect: '9:16',
      prompt: 'Legacy imagen check',
      out: path.join(TMP_DIR, 'legacy.png'),
      'dry-run': true,
    });
    assert.equal(legacyDry.model, 'imagen-3.0-generate-002');
    assert.equal(legacyDry.requested_width, null);
    assert.equal(legacyDry.requested_height, null);
    assert.equal(legacyDry.requested_size, null);
    assert.ok(legacyDry.endpoint.endsWith('/models/imagen-3.0-generate-002:predict'));

    // P2 regression: reject Nano Banana options on unsupported providers/models
    await assert.rejects(
      () => KERNEL.runCommand('image', ['create'], {
        provider: 'pollinations',
        background: 'transparent',
        prompt: 'Should fail on pollinations',
        out: path.join(TMP_DIR, 'bad-opt.png'),
        'dry-run': true,
      }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );
    await assert.rejects(
      () => KERNEL.runCommand('image', ['create'], {
        provider: 'gemini',
        model: 'imagen-3.0-generate-002',
        background: 'transparent',
        prompt: 'Should fail on imagen',
        out: path.join(TMP_DIR, 'bad-imagen-opt.png'),
        'dry-run': true,
      }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    // P2 regression: deterministic request/response test for gemini-nano-banana-3 Interactions API + real PNG header parser
    const fakePng = Buffer.alloc(32, 0);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(fakePng, 0);
    fakePng.writeUInt32BE(13, 8);
    fakePng.write('IHDR', 12, 'ascii');
    fakePng.writeUInt32BE(1344, 16);
    fakePng.writeUInt32BE(756, 20);
    const parsedDims = inspectImageBufferDims(fakePng);
    assert.deepEqual(parsedDims, { format: 'png', width: 1344, height: 756 });

    // Also verify JPEG with 0xFF padding bytes and SOF0 header
    const fakeJpeg = Buffer.from([
      0xff, 0xd8, // SOI
      0xff, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, // padded APP0
      0xff, 0xc0, 0x00, 0x0b, 0x08, 0x04, 0x38, 0x07, 0x80, 0x03, 0x01, 0x11, 0x00, // SOF0: 1920x1080
      0xff, 0xd9, // EOI
    ]);
    assert.deepEqual(inspectImageBufferDims(fakeJpeg), { format: 'jpeg', width: 1920, height: 1080 });

    const seenReqs = [];
    const mkFetch = (payloadObj) => async (url, init) => {
      seenReqs.push({ url, init, parsedBody: JSON.parse(init.body) });
      const raw = Buffer.from(JSON.stringify(payloadObj), 'utf8');
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        arrayBuffer: async () => raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
      };
    };

    const outDirect = await decodeImageResponse('gemini', 'https://generativelanguage.googleapis.com/v1beta/interactions', {
      prompt: 'Foreground branch',
      model: 'gemini-nano-banana-3',
      dims: { width: 3840, height: 2160 },
      apiKey: 'test-key-redacted',
      aspect: '16:9',
      background: 'transparent',
      imageSize: '4K',
      thinkingLevel: 'high',
      refImages: [{ mime: 'image/png', base64: fakePng.toString('base64') }],
      fetchImpl: mkFetch({ output_image: { data: fakePng.toString('base64') } }),
    });
    assert.deepEqual(outDirect, fakePng);
    assert.equal(seenReqs[0].init.redirect, 'error');
    assert.equal(seenReqs[0].init.headers['x-goog-api-key'], 'test-key-redacted');
    assert.equal(seenReqs[0].parsedBody.model, 'gemini-nano-banana-3');
    assert.equal(seenReqs[0].parsedBody.input.length, 2);
    assert.equal(seenReqs[0].parsedBody.response_format.background, 'transparent');
    assert.equal(seenReqs[0].parsedBody.response_format.image_size, '4K');
    const nanoSpec = resolveProviderImageRequestSpec('gemini', 'gemini-nano-banana-3', {
      dims: { width: 1920, height: 1080, openaiSize: '1792x1024' },
      imageSize: '4K',
    });
    const nanoProv = buildImageProvenanceSettings({
      providerId: 'gemini',
      model: 'gemini-nano-banana-3',
      aspect: '16:9',
      reqSpec: nanoSpec,
      actualDims: inspectImageBufferDims(outDirect),
      isNanoBanana: true,
      background: 'transparent',
      imageSize: '4K',
      thinkingLevel: 'high',
      refCount: 1,
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/interactions',
    });
    assert.equal(nanoProv.requested_size, seenReqs[0].parsedBody.response_format.image_size);
    assert.equal(nanoProv.requested_width, null);
    assert.equal(nanoProv.requested_height, null);
    assert.equal(nanoProv.actual_width, 1344);
    assert.equal(nanoProv.actual_height, 756);

    // P2 regression: real end-to-end openai-compat 16:9 image create verifies request body size ("1792x1024") matches provenance
    const capturedOpenAiReqs = [];
    const openAiSrv = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        capturedOpenAiReqs.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ b64_json: fakePng.toString('base64') }] }));
      });
    });
    await new Promise((resolve) => openAiSrv.listen(0, '127.0.0.1', resolve));
    const openAiPort = openAiSrv.address().port;
    const prevOpenAiKey = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'local-mock-key-for-test';
    try {
      const openAiOut = path.join(TMP_DIR, 'openai-16x9.png');
      const created = await KERNEL.runCommand('image', ['create'], {
        provider: 'openai-compat',
        model: 'gpt-image-1',
        aspect: '16:9',
        'base-url': `http://127.0.0.1:${openAiPort}/v1`,
        prompt: 'Verify provenance matches request size',
        out: openAiOut,
      });
      assert.equal(capturedOpenAiReqs.length, 1);
      assert.equal(capturedOpenAiReqs[0].size, '1792x1024');
      const provJson = JSON.parse(fs.readFileSync(created.provenance, 'utf8'));
      assert.equal(provJson.settings.design_width, 1920);
      assert.equal(provJson.settings.design_height, 1080);
      assert.equal(provJson.settings.requested_size, capturedOpenAiReqs[0].size);
      assert.equal(provJson.settings.requested_width, 1792);
      assert.equal(provJson.settings.requested_height, 1024);
      assert.equal(provJson.settings.actual_width, 1344);
      assert.equal(provJson.settings.actual_height, 756);
      assert.equal(provJson.settings.width, 1344);
      assert.equal(provJson.settings.height, 756);
    } finally {
      if (prevOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOpenAiKey;
      await new Promise((resolve) => openAiSrv.close(resolve));
    }

    // Also verify steps[].content[] extraction fallback
    const outStep = await decodeImageResponse('gemini', 'https://generativelanguage.googleapis.com/v1beta/interactions', {
      prompt: 'Scene base',
      model: 'gemini-nano-banana-3',
      dims: { width: 3840, height: 2160 },
      apiKey: 'test-key-redacted',
      aspect: '16:9',
      background: 'opaque',
      imageSize: '4K',
      thinkingLevel: 'medium',
      fetchImpl: mkFetch({ steps: [{ type: 'model_output', content: [{ type: 'image', data: fakePng.toString('base64') }] }] }),
    });
    assert.deepEqual(outStep, fakePng);

    // GOOGLE_API_KEY fallback reported truthfully in models ls
    const cliModelsWithGoogleKey = runCli(['models', 'ls', '--json'], {
      env: { GEMINI_API_KEY: '', GOOGLE_API_KEY: 'dummy-google-key-for-test' },
    });
    assert.equal(cliModelsWithGoogleKey.status, 0);
    const gemProv = cliModelsWithGoogleKey.json.image_providers.find((p) => p.id === 'gemini');
    assert.equal(gemProv.key_configured, true);

    // Anti-exfiltration guard: custom --base-url rejected for official gemini provider
    await assert.rejects(
      () => KERNEL.runCommand('image', ['create'], {
        provider: 'gemini',
        model: 'gemini-nano-banana-3',
        'base-url': 'https://evil.example.com/v1',
        prompt: 'Should fail',
        out: path.join(TMP_DIR, 'bad.png'),
        'dry-run': true,
      }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    // MCP JSON-RPC resources expose nano-banana-parallax SKILL.md and prompt-recipes.md
    const listResp = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 501, method: 'resources/list' },
      { tools: KERNEL.mcpTools, resources: KERNEL.mcpResources },
    );
    const uris = listResp.result.resources.map((r) => r.uri);
    for (const expectedUri of [
      'reels-studio://skill/nano-banana-parallax/SKILL.md',
      'reels-studio://skill/nano-banana-parallax/prompt-recipes.md',
      'reels-studio://skill/gemini-omni-flash-api/SKILL.md',
      'reels-studio://skill/genie-4-live-world/SKILL.md',
      'reels-studio://skill/remotion/SKILL.md',
      'reels-studio://skill/papercraft/SKILL.md',
    ]) {
      assert.ok(uris.includes(expectedUri), `Missing MCP resource: ${expectedUri}`);
    }

    const readResp = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 502,
        method: 'resources/read',
        params: { uri: 'reels-studio://skill/nano-banana-parallax/SKILL.md' },
      },
      { tools: KERNEL.mcpTools, resources: KERNEL.mcpResources },
    );
    assert.ok(readResp.result.contents[0].text.includes('Nano Banana Parallax'));
  });

  test('5. Workspace layer_pipeline.mjs runs real 1344x756 -> 4K WebP export, RGBA clean --flip-x, inspect-alpha & WCAG contrast', async (t) => {
    const scriptsDir = path.join(WORKSPACE_SKILL_DIR, 'scripts');
    const sharpPkg = path.join(scriptsDir, 'node_modules', 'sharp', 'package.json');
    if (!fs.existsSync(sharpPkg)) {
      if (process.env.REELS_STUDIO_STRICT_PARALLAX_QA === '1') {
        assert.fail('REELS_STUDIO_STRICT_PARALLAX_QA=1 set but isolated sharp is not installed');
      }
      t.skip('Isolated workspace scripts/node_modules not installed in this environment');
      return;
    }

    const scriptsRequire = createRequire(path.join(scriptsDir, 'package.json'));
    const sharp = scriptsRequire('sharp');
    const pipeScript = path.join(scriptsDir, 'layer_pipeline.mjs');

    // Create synthetic 1344x756 base plate (dark navy sky on upper half for high contrast)
    const rawW = 1344;
    const rawH = 756;
    const baseRaw = path.join(TMP_DIR, 's1_scene_raw.png');
    await sharp({
      create: { width: rawW, height: rawH, channels: 3, background: { r: 14, g: 22, b: 36 } },
    })
      .png()
      .toFile(baseRaw);

    const outBaseWebp = path.join(TMP_DIR, 's1-scene-3840.webp');
    const expRes = spawnSync(process.execPath, [pipeScript, 'export-base', '--src', baseRaw, '--out', outBaseWebp], {
      encoding: 'utf8',
    });
    assert.equal(expRes.status, 0, expRes.stderr || expRes.stdout);
    const baseMeta = await sharp(outBaseWebp).metadata();
    assert.equal(baseMeta.width, 3840);
    assert.equal(baseMeta.height, 2160);
    assert.equal(baseMeta.format, 'webp');

    // Create synthetic 1344x756 RGBA foreground anchored along left & bottom borders
    const rgbaBuf = Buffer.alloc(rawW * rawH * 4, 0);
    for (let y = Math.floor(rawH * 0.55); y < rawH; y++) {
      for (let x = 0; x < Math.floor(rawW * 0.28); x++) {
        const i = (y * rawW + x) * 4;
        rgbaBuf[i] = 38;
        rgbaBuf[i + 1] = 52;
        rgbaBuf[i + 2] = 44;
        rgbaBuf[i + 3] = 255;
      }
    }
    const midRaw = path.join(TMP_DIR, 's1_mid_raw.png');
    await sharp(rgbaBuf, { raw: { width: rawW, height: rawH, channels: 4 } }).png().toFile(midRaw);

    // Clean & mirror horizontally (--flip-x, used for 429 quota fallback finale reuse)
    const outMidWebp = path.join(TMP_DIR, 's1-mid-flipped-3840.webp');
    const cleanRes = spawnSync(
      process.execPath,
      [pipeScript, 'clean-rgba', '--src', midRaw, '--bleed', '12,16,14', '--flip-x', '--out', outMidWebp],
      { encoding: 'utf8' },
    );
    assert.equal(cleanRes.status, 0, cleanRes.stderr || cleanRes.stdout);
    const midMeta = await sharp(outMidWebp).metadata();
    assert.equal(midMeta.width, 3840);
    assert.equal(midMeta.height, 2160);
    assert.equal(midMeta.hasAlpha, true);

    // Inspect alpha confirms flip-x moved anchor from left+bottom -> right+bottom
    const alphaRes = spawnSync(process.execPath, [pipeScript, 'inspect-alpha', '--src', outMidWebp], {
      encoding: 'utf8',
    });
    assert.equal(alphaRes.status, 0, alphaRes.stderr || alphaRes.stdout);
    assert.ok(alphaRes.stdout.includes('right, bottom'), `Expected mirrored anchor right, bottom; got:\n${alphaRes.stdout}`);

    // Pixel contrast check: bright off-white ink on dark navy passes; dark ink on dark navy fails
    const passRes = spawnSync(
      process.execPath,
      [pipeScript, 'check-contrast', '--image', baseRaw, '--region', 'headline|#F4EFE6|80,60,640,180|44|700'],
      { encoding: 'utf8' },
    );
    assert.equal(passRes.status, 0, passRes.stderr || passRes.stdout);
    assert.ok(passRes.stdout.includes('PIXEL-CONTRAST AUDIT PASSED.'));

    const failRes = spawnSync(
      process.execPath,
      [pipeScript, 'check-contrast', '--image', baseRaw, '--region', 'bad-ink|#1A2434|80,60,640,180|16|400'],
      { encoding: 'utf8' },
    );
    assert.equal(failRes.status, 1, 'Low-contrast text must fail check-contrast with exit code 1');
    assert.ok(failRes.stdout.includes('PIXEL-CONTRAST AUDIT FAILED.'));
  });

  test('6. Workspace qa_capture.mjs runs real Playwright multi-viewport capture (1440x900, 1366x768, 390x844, reducedMotion) & WCAG audit', { timeout: 60_000 }, async (t) => {
    const scriptsDir = path.join(WORKSPACE_SKILL_DIR, 'scripts');
    const pwPkg = path.join(scriptsDir, 'node_modules', 'playwright', 'package.json');
    if (!fs.existsSync(pwPkg)) {
      if (process.env.REELS_STUDIO_STRICT_PARALLAX_QA === '1') {
        assert.fail('REELS_STUDIO_STRICT_PARALLAX_QA=1 set but isolated playwright is not installed');
      }
      t.skip('Isolated workspace scripts/node_modules playwright not installed in this environment');
      return;
    }
    const scriptsRequire = createRequire(path.join(scriptsDir, 'package.json'));
    const { chromium } = scriptsRequire('playwright');
    let browserProbe = null;
    try {
      browserProbe = await chromium.launch({ headless: true });
    } catch {
      if (process.env.REELS_STUDIO_STRICT_PARALLAX_QA === '1') {
        assert.fail('REELS_STUDIO_STRICT_PARALLAX_QA=1 set but Playwright Chromium binary is unavailable');
      }
      t.skip('Playwright Chromium headless binary not installed in this environment');
      return;
    } finally {
      if (browserProbe) await browserProbe.close();
    }

    const sampleHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nano Banana Parallax QA Smoke</title>
<style>
  html, body { margin: 0; height: 100%; background: #0d1624; color: #f5f1e8; font-family: system-ui, -apple-system, sans-serif; }
  .stage { position: fixed; inset: 0; padding: 64px; box-sizing: border-box; display: flex; flex-direction: column; justify-content: flex-start; gap: 16px; }
  h1 { margin: 0; font-size: clamp(2.2rem, min(5vw, 8dvh), 4rem); font-weight: 700; color: #f5f1e8; }
  p { margin: 0; max-width: 520px; font-size: 18px; line-height: 1.5; color: #e6dfd1; }
</style>
</head>
<body>
  <main class="stage">
    <h1 class="cover-title">Coastal Light</h1>
    <p id="copy">Clean multi-plane depth with verified contrast across desktop and mobile viewports.</p>
  </main>
  <script>
    const params = new URLSearchParams(location.search);
    const p = Number(params.get('p') || '0');
    document.getElementById('copy').dataset.scrollP = String(p);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.body.id = 'screenshot-ready';
    }));
  </script>
</body>
</html>`;

    const srv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(sampleHtml);
    });
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = srv.address().port;
    const qaOutDir = path.join(TMP_DIR, 'qa-smoke-out');
    const qaScript = path.join(scriptsDir, 'qa_capture.mjs');

    try {
      const qaRes = await execFileAsync(
        process.execPath,
        [
          qaScript,
          '--url', `http://127.0.0.1:${port}`,
          '--out-dir', qaOutDir,
          '--chapters', '0.00,0.50',
          '--reduced-motion-p', '0.00',
        ],
        { encoding: 'utf8', timeout: 55_000, maxBuffer: 8 * 1024 * 1024 },
      );
      assert.ok(qaRes.stdout.includes('=== QA SUMMARY ==='), qaRes.stdout);
      const reportPath = path.join(qaOutDir, 'qa_report.json');
      assert.ok(fs.existsSync(reportPath));
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      assert.equal(report.allPassed, true);
      assert.equal(report.pageErrors.length, 0);
      assert.equal(report.captures.length, 7); // 3 viewports x 2 chapters + 1 reducedMotion
      assert.equal(report.contrastAudits.length, 4); // 2 desktop viewports x 2 chapters
      assert.ok(report.contrastAudits.every((a) => a.passed));
    } finally {
      await new Promise((resolve) => srv.close(resolve));
    }
  });
});
