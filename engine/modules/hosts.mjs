// Reels Studio v2.0 — Hosts Module: skills, mcp (serve & register), remote (SSH/SCP)

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureHomeDir, getReelsStudioHome } from '../core/config.mjs';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { REPO_ROOT, VERSION } from '../core/kernel.mjs';
import { startStdioMcpServer } from '../core/mcp-server.mjs';
import {
  installHosts as installUniversalHosts,
  SKILL_OWNERSHIP_MANIFEST,
  serializeSkillOwnershipManifest,
} from '../../scripts/install-hosts.mjs';
import {
  atomicWriteFile,
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  redactText,
  safeWriteText,
  shellQuotePosix,
  validateRemotePath,
  validateSshHost,
} from '../core/paths.mjs';

const SKILL_MAX_BYTES = 4096;
const SKILL_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const SKILLS_ROOT = path.join(REPO_ROOT, 'skills');
const SKILL_SOURCE_DIR = path.join(SKILLS_ROOT, 'reels-studio');
const SKIP_SKILL_COPY_NAMES = new Set(['node_modules', '.DS_Store', '__pycache__', SKILL_OWNERSHIP_MANIFEST]);

const SKILL_TARGETS = Object.freeze({
  claude: ['.claude/skills/reels-studio'],
  codex: ['.codex/skills/reels-studio'],
  antigravity: ['.agents/skills/reels-studio', '.gemini/skills/reels-studio'],
  dsh: ['.dsh/skills/reels-studio'],
});

const SKILL_HOST_BASES = Object.freeze({
  claude: ['.claude/skills'],
  codex: ['.codex/skills'],
  antigravity: ['.agents/skills', '.gemini/skills'],
  dsh: ['.dsh/skills'],
});

const REMOTE_ALLOWED_SUBCOMMANDS = new Set([
  'doctor',
  'inspect',
  'synth',
  'mix',
  'compose',
  'split-podcast',
  'sub',
  'check',
  'deliver',
  'transcribe',
  'viral-score',
  'render',
  'safe-zones',
  'cut-silence',
  'audio-enhance',
  'mobile-copy',
  'vi-script',
  'batch',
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
  'batch-resume',
  'secret-scan',
  'detect-key',
  'tonal-synth',
  'tonal-auto',
]);
export const ALLOWED_REMOTE_SUBCOMMANDS = REMOTE_ALLOWED_SUBCOMMANDS;

const REMOTE_METACHAR_RE = /[;&|$`><()\r\n\\]/;
const PLAN_PATH_KEYS = new Set([
  'source',
  'src',
  'voiceover',
  'voice',
  'music',
  'subtitles',
  'overlay',
  'file',
  'path',
  'srt',
  'dict',
  'script',
  'boxes',
  'input',
  'out',
  'manifest',
]);
const SSH_AUTH_OR_NET_ERR_RE = /(permission denied\s*\(|permission denied,\s*please try again|host key verification failed|connection refused|connection timed out|could not resolve hostname|no route to host|network is unreachable)/i;
const FS_DISK_ERR_RE = /(no space left on device|read-only file system|disk quota exceeded|input\/output error|i\/o error|\beio\b|enospc|erofs|eacces|errno 5|errno 13|errno 28|errno 30|not a directory|is a directory|permission denied)/i;

export function classifyRemoteFsOrNetError(diag) {
  const safe = redactText(String(diag || ''));
  // Preserve structured E-reels-studio-005 returned by remote reels-studio invocations
  if (/E-reels-studio-005/.test(safe)) return ERROR_CODES.PATH_FORBIDDEN;
  if (SSH_AUTH_OR_NET_ERR_RE.test(safe)) return ERROR_CODES.NETWORK_OR_REMOTE;
  if (FS_DISK_ERR_RE.test(safe)) return ERROR_CODES.PATH_FORBIDDEN;
  return ERROR_CODES.NETWORK_OR_REMOTE;
}

function resolveSkillDestinations(target, baseHome, skillName = 'reels-studio') {
  const root = path.resolve(baseHome || os.homedir());
  const keys = target === 'all' ? Object.keys(SKILL_TARGETS) : [target];
  const dests = [];
  for (const k of keys) {
    const bases = SKILL_HOST_BASES[k];
    if (!bases) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Unknown skill target: "${k}"`,
        { hint: 'Valid targets: claude, codex, antigravity, dsh, workspace, all.' },
      );
    }
    for (const baseRel of bases) {
      const rel = path.join(baseRel, skillName);
      dests.push({ host: k, rel, dir: path.join(root, rel) });
    }
  }
  return { root, dests };
}

function listBundledSkills() {
  if (!fs.existsSync(SKILLS_ROOT)) return [];
  const entries = fs.readdirSync(SKILLS_ROOT, { withFileTypes: true });
  const list = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !SKILL_NAME_RE.test(entry.name)) continue;
    const dir = ensureContainedNonSymlink(entry.name, SKILLS_ROOT);
    const skillMd = path.join(dir, 'SKILL.md');
    if (!fs.existsSync(skillMd) || !fs.statSync(skillMd).isFile()) continue;
    const skillBytes = fs.statSync(skillMd).size;
    const isCoreSkill = entry.name === 'reels-studio';
    list.push({
      name: entry.name,
      path: dir,
      skill_bytes: skillBytes,
      budget_applies: isCoreSkill,
      within_budget: isCoreSkill ? skillBytes <= SKILL_MAX_BYTES : true,
      has_scripts: fs.existsSync(path.join(dir, 'scripts')),
      has_references: fs.existsSync(path.join(dir, 'references')),
    });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

function resolveNamedSkillSourceDir(name) {
  const clean = String(name || '').trim();
  if (!clean || !SKILL_NAME_RE.test(clean)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid skill name: "${name || ''}"`,
      { hint: 'Use lowercase letters, digits, hyphens, or underscores (no path separators).' },
    );
  }
  if (clean === 'reels-studio') return { dir: SKILL_SOURCE_DIR, sourceKind: 'builtin' };
  const bundledDir = ensureContainedNonSymlink(clean, SKILLS_ROOT);
  if (fs.existsSync(path.join(bundledDir, 'SKILL.md'))) {
    return { dir: bundledDir, sourceKind: 'bundled' };
  }
  const customDir = ensureContainedNonSymlink(path.join('my-skills', clean), getReelsStudioHome());
  if (fs.existsSync(path.join(customDir, 'SKILL.md'))) {
    return { dir: customDir, sourceKind: 'custom' };
  }
  throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Skill "${clean}" not found`);
}

function collectSkillTreeFiles(srcDir, relBase = '') {
  const results = [];
  const entries = fs.readdirSync(srcDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (SKIP_SKILL_COPY_NAMES.has(entry.name)) continue;
    const full = path.join(srcDir, entry.name);
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink()) continue;
    const relPath = relBase ? path.join(relBase, entry.name) : entry.name;
    if (st.isDirectory()) {
      results.push(...collectSkillTreeFiles(full, relPath));
    } else if (st.isFile()) {
      const mode = (st.mode & 0o111) !== 0 ? 0o755 : 0o644;
      results.push({ name: relPath, buf: fs.readFileSync(full), mode });
    }
  }
  return results;
}

function loadSkillPackFiles(srcDir, { enforceBudget = true, includeTree = false } = {}) {
  const skillPath = path.join(srcDir, 'SKILL.md');
  if (!fs.existsSync(skillPath)) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `SKILL.md not found in ${srcDir}`);
  }
  const skillBuf = fs.readFileSync(skillPath);
  if (enforceBudget && skillBuf.byteLength > SKILL_MAX_BYTES) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `SKILL.md exceeds ${SKILL_MAX_BYTES}-byte limit (${skillBuf.byteLength} bytes)`,
    );
  }
  if (includeTree) {
    return { skillBytes: skillBuf.byteLength, files: collectSkillTreeFiles(srcDir) };
  }
  const files = [{ name: 'SKILL.md', buf: skillBuf, mode: 0o644 }];
  const playbookPath = path.join(srcDir, 'PLAYBOOK.md');
  if (fs.existsSync(playbookPath)) {
    files.push({ name: 'PLAYBOOK.md', buf: fs.readFileSync(playbookPath), mode: 0o644 });
  }
  return { skillBytes: skillBuf.byteLength, files };
}

function writeSkillFilesToDest(destRel, root, files, dryRun) {
  ensureContainedNonSymlink(destRel, root);
  const writtenFiles = [];
  for (const f of files) {
    const destFile = ensureContainedNonSymlink(path.join(destRel, f.name), root);
    try {
      const st = fs.lstatSync(destFile);
      if (st.isSymbolicLink()) {
        throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink target: ${destFile}`);
      }
      if (st.nlink > 1) {
        throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing hardlink clobber: ${destFile}`);
      }
    } catch (err) {
      if (err instanceof ReelsStudioError) throw err;
    }
    if (!dryRun) {
      atomicWriteFile(destFile, f.buf, { rootDir: root, rejectHardlink: true, mode: f.mode ?? 0o644 });
    }
    writtenFiles.push(destFile);
  }
  return writtenFiles;
}

function buildSkillOwnershipManifestEntry(skillName, files) {
  return {
    name: SKILL_OWNERSHIP_MANIFEST,
    buf: Buffer.from(
      serializeSkillOwnershipManifest({
        skillName,
        version: VERSION,
        files: files.map((f) => f.name),
      }),
      'utf8',
    ),
    mode: 0o644,
  };
}

export function installSkills({ target = 'all', baseHome, dryRun = false, skill = 'reels-studio', workspace = null } = {}) {
  const skillName = String(skill || 'reels-studio').trim();
  const isCore = skillName === 'reels-studio';
  const { dir: sourceDir } = resolveNamedSkillSourceDir(skillName);
  const { skillBytes, files } = loadSkillPackFiles(sourceDir, {
    enforceBudget: isCore,
    includeTree: !isCore,
  });
  const filesWithManifest = [...files, buildSkillOwnershipManifestEntry(skillName, files)];

  if (workspace || target === 'workspace') {
    const wsArg = String(workspace || '').trim();
    if (!wsArg) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        '--workspace <project-dir> is required when installing a workspace-scoped skill',
      );
    }
    const wsRoot = path.resolve(wsArg);
    try {
      const wsSt = fs.lstatSync(wsRoot);
      if (wsSt.isSymbolicLink()) {
        throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink workspace root: ${wsRoot}`);
      }
      if (!wsSt.isDirectory()) {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Workspace path is not a directory: ${wsRoot}`);
      }
    } catch (err) {
      if (err instanceof ReelsStudioError) throw err;
      if (err.code !== 'ENOENT') {
        throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect workspace "${wsRoot}": ${err.message}`);
      }
      if (!dryRun) ensureDirSafe(wsRoot);
    }
    const relDest = path.join('.agents', 'skills', skillName);
    const writtenFiles = writeSkillFilesToDest(relDest, wsRoot, filesWithManifest, dryRun);
    return {
      action: 'install',
      scope: 'workspace',
      skill: skillName,
      dry_run: dryRun,
      skill_bytes: skillBytes,
      within_budget: isCore ? skillBytes <= SKILL_MAX_BYTES : true,
      installed: [{ host: 'workspace', dir: path.join(wsRoot, relDest), files: writtenFiles }],
    };
  }

  const { root, dests } = resolveSkillDestinations(target, baseHome, skillName);
  const installed = [];

  for (const d of dests) {
    const writtenFiles = writeSkillFilesToDest(d.rel, root, filesWithManifest, dryRun);
    installed.push({ host: d.host, dir: d.dir, files: writtenFiles });
  }

  return {
    action: 'install',
    ...(isCore ? {} : { skill: skillName }),
    dry_run: dryRun,
    skill_bytes: skillBytes,
    within_budget: isCore ? skillBytes <= SKILL_MAX_BYTES : true,
    installed,
  };
}

function pruneEmptyDirsUp(startDir, stopDir) {
  let cur = path.resolve(startDir);
  const boundary = path.resolve(stopDir);
  while (cur === boundary || cur.startsWith(`${boundary}${path.sep}`)) {
    try {
      if (fs.readdirSync(cur).length === 0) {
        fs.rmdirSync(cur);
      } else {
        break;
      }
    } catch {
      break;
    }
    if (cur === boundary) break;
    cur = path.dirname(cur);
  }
}

function inspectManagedSkillUninstall(relSkillDir, root, skillName, host) {
  const safeDir = ensureContainedNonSymlink(relSkillDir, root);
  if (!fs.existsSync(safeDir)) {
    return { host, safeDir, exists: false, trackedFiles: [] };
  }
  const dirSt = fs.lstatSync(safeDir);
  if (dirSt.isSymbolicLink() || !dirSt.isDirectory()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing non-directory skill target: ${safeDir}`);
  }
  const manifestPath = ensureContainedNonSymlink(path.join(relSkillDir, SKILL_OWNERSHIP_MANIFEST), root);
  if (!fs.existsSync(manifestPath)) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Refusing to uninstall unmanaged skill directory (missing ${SKILL_OWNERSHIP_MANIFEST}): ${safeDir}`,
      { hint: 'Only skills installed by reels-studio are eligible for automatic uninstall.' },
    );
  }
  const manifestSt = fs.lstatSync(manifestPath);
  if (manifestSt.isSymbolicLink() || !manifestSt.isFile()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing non-regular ownership manifest: ${manifestPath}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Corrupted ownership manifest: ${manifestPath}`);
  }
  if (manifest?.managed_by !== 'reels-studio' || manifest?.skill !== skillName || !Array.isArray(manifest?.files)) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Ownership mismatch in ${manifestPath} (expected skill "${skillName}" managed by reels-studio)`,
    );
  }
  const seenFiles = new Set();
  const trackedFiles = [];
  for (const relF of [...manifest.files, SKILL_OWNERSHIP_MANIFEST]) {
    const cleanRel = String(relF || '').trim();
    if (!cleanRel || cleanRel.startsWith('/') || cleanRel.includes('..') || cleanRel.includes('\\') || cleanRel.includes('\0')) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Invalid file entry in ownership manifest: "${cleanRel}"`);
    }
    const absFile = ensureContainedNonSymlink(path.join(relSkillDir, cleanRel), root);
    if (seenFiles.has(absFile)) continue;
    seenFiles.add(absFile);
    if (fs.existsSync(absFile)) {
      const st = fs.lstatSync(absFile);
      if (st.isSymbolicLink() || !st.isFile()) {
        throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing non-regular uninstall target: ${absFile}`);
      }
      trackedFiles.push(absFile);
    }
  }
  return { host, safeDir, exists: true, trackedFiles };
}

function applyManagedSkillUninstall(plan, dryRun) {
  if (!plan.exists) {
    return { host: plan.host, dir: plan.safeDir, removed: false, files_removed: 0, preserved_unmanaged: false };
  }
  if (dryRun) {
    return {
      host: plan.host,
      dir: plan.safeDir,
      would_remove: true,
      removed: false,
      files_count: plan.trackedFiles.length,
    };
  }
  for (const absFile of plan.trackedFiles) {
    fs.unlinkSync(absFile);
    pruneEmptyDirsUp(path.dirname(absFile), plan.safeDir);
  }
  const dirStillExists = fs.existsSync(plan.safeDir);
  return {
    host: plan.host,
    dir: plan.safeDir,
    removed: !dirStillExists,
    files_removed: plan.trackedFiles.length,
    preserved_unmanaged: dirStillExists,
  };
}

function uninstallSkills({ target = 'all', baseHome, dryRun = false, skill = 'reels-studio', workspace = null } = {}) {
  const skillName = String(skill || 'reels-studio').trim();
  if (!SKILL_NAME_RE.test(skillName)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid skill name: "${skillName}"`);
  }
  if (workspace || target === 'workspace') {
    const wsArg = String(workspace || '').trim();
    if (!wsArg) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--workspace <project-dir> is required');
    }
    const wsRoot = path.resolve(wsArg);
    try {
      const wsSt = fs.lstatSync(wsRoot);
      if (wsSt.isSymbolicLink()) {
        throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink workspace root: ${wsRoot}`);
      }
    } catch (err) {
      if (err instanceof ReelsStudioError) throw err;
    }
    const relSkillDir = path.join('.agents', 'skills', skillName);
    const plan = inspectManagedSkillUninstall(relSkillDir, wsRoot, skillName, 'workspace');
    return {
      action: 'uninstall',
      scope: 'workspace',
      skill: skillName,
      dry_run: dryRun,
      removed: [applyManagedSkillUninstall(plan, dryRun)],
    };
  }

  const { root, dests } = resolveSkillDestinations(target, baseHome, skillName);
  // Two-phase: validate ownership across all target hosts before mutating any directory.
  const plans = dests.map((d) => inspectManagedSkillUninstall(d.rel, root, skillName, d.host));
  const removed = plans.map((plan) => applyManagedSkillUninstall(plan, dryRun));
  return {
    action: 'uninstall',
    ...(skillName === 'reels-studio' ? {} : { skill: skillName }),
    dry_run: dryRun,
    removed,
  };
}

function saveCustomSkill(name, fromDir) {
  if (!name || !SKILL_NAME_RE.test(name)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid custom skill name: "${name || ''}"`,
      { hint: 'Use lowercase letters, digits, hyphens, or underscores.' },
    );
  }
  if (!fromDir || !fs.existsSync(fromDir) || !fs.statSync(fromDir).isDirectory()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Source skill directory not found: "${fromDir || ''}"`);
  }
  const { skillBytes, files } = loadSkillPackFiles(path.resolve(fromDir));
  const home = ensureHomeDir();
  const relDest = path.join('my-skills', name);
  ensureContainedNonSymlink(relDest, home);

  const savedFiles = [];
  for (const f of files) {
    const dest = ensureContainedNonSymlink(path.join(relDest, f.name), home);
    atomicWriteFile(dest, f.buf, { rootDir: home, rejectHardlink: true, mode: 0o644 });
    savedFiles.push(dest);
  }
  return { action: 'save', name, skill_bytes: skillBytes, dir: path.join(home, relDest), files: savedFiles };
}

function registerMcpHost({ host = 'all', baseHome, dryRun = false } = {}) {
  const root = path.resolve(baseHome || os.homedir());
  const binPath = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');
  const targets = host === 'all' ? ['claude', 'codex', 'antigravity', 'dsh'] : [host];
  const validHosts = new Set(['claude', 'codex', 'antigravity', 'dsh']);
  for (const h of targets) {
    if (!validHosts.has(h)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown MCP host: "${h}"`, {
        hint: 'Valid hosts: claude, codex, antigravity, dsh, all.',
      });
    }
  }

  const entryObj = { command: 'node', args: [binPath, 'mcp', 'serve'] };
  const registered = [];

  for (const h of targets) {
    if (h === 'codex') {
      const rel = '.codex/config.toml';
      const targetPath = ensureContainedNonSymlink(rel, root);
      let existing = '';
      if (fs.existsSync(targetPath)) {
        const st = fs.lstatSync(targetPath);
        if (st.isSymbolicLink() || st.nlink > 1) {
          throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink/hardlink config: ${targetPath}`);
        }
        existing = fs.readFileSync(targetPath, 'utf8');
      }
      const tomlBlock = [
        '[mcp_servers.reels-studio]',
        `command = ${JSON.stringify('node')}`,
        `args = [${JSON.stringify(binPath)}, "mcp", "serve"]`,
        '',
      ].join('\n');

      const sectionRe = /\[mcp_servers\.reels-studio\][\s\S]*?(?=\n\[|$)/;
      const nextText = sectionRe.test(existing)
        ? existing.replace(sectionRe, tomlBlock.trimEnd())
        : `${existing.trimEnd()}${existing.trim() ? '\n\n' : ''}${tomlBlock}`;

      if (!dryRun) {
        safeWriteText(targetPath, `${nextText.trimEnd()}\n`, { rootDir: root, rejectHardlink: true });
      }
      registered.push({ host: h, config: targetPath, format: 'toml' });
      continue;
    }

    const relMap = {
      claude: '.claude.json',
      antigravity: '.gemini/antigravity/mcp_config.json',
      dsh: '.dsh/mcp.json',
    };
    const rel = relMap[h];
    const targetPath = ensureContainedNonSymlink(rel, root);
    let data = {};
    if (fs.existsSync(targetPath)) {
      const st = fs.lstatSync(targetPath);
      if (st.isSymbolicLink() || st.nlink > 1) {
        throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink/hardlink config: ${targetPath}`);
      }
      try {
        data = JSON.parse(fs.readFileSync(targetPath, 'utf8')) || {};
      } catch {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Existing JSON config is invalid: ${targetPath}`);
      }
    }
    if (!data.mcpServers || typeof data.mcpServers !== 'object') {
      data.mcpServers = {};
    }
    data.mcpServers['reels-studio'] = entryObj;
    if (!dryRun) {
      safeWriteText(targetPath, `${JSON.stringify(data, null, 2)}\n`, { rootDir: root, rejectHardlink: true });
    }
    registered.push({ host: h, config: targetPath, format: 'json' });
  }

  return { action: 'register', dry_run: dryRun, registered };
}

function assertConfinedRemoteArg(value, label) {
  const trimmed = String(value || '').trim();
  const stripped = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (!stripped) return;
  if (stripped.startsWith('/') || stripped.startsWith('~') || stripped.includes('\\')) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Disallowed absolute or home-relative path in ${label}: "${value}"`,
      { hint: 'Confine remote worker paths to relative paths inside remote_workdir.' },
    );
  }
  const segs = stripped.split('/');
  if (segs.includes('..') || stripped.includes('..')) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Parent traversal ("..") forbidden in ${label}: "${value}"`,
    );
  }
}

function tokenizeRemoteCmd(cmdStr) {
  if (typeof cmdStr !== 'string' || !cmdStr.trim()) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Remote --cmd string is required');
  }
  if (REMOTE_METACHAR_RE.test(cmdStr)) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      'Remote --cmd contains forbidden shell metacharacters',
      { hint: 'Pass a single allowlisted Reels Studio subcommand without shell operators.' },
    );
  }

  const tokens = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < cmdStr.length; i++) {
    const ch = cmdStr[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (quote) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Unclosed quote in remote --cmd');
  }
  if (cur.length > 0) tokens.push(cur);

  if (tokens.length === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Remote --cmd is empty');
  }
  const sub = tokens[0];
  if (!REMOTE_ALLOWED_SUBCOMMANDS.has(sub)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Remote subcommand "${sub}" is not allowlisted`,
      { hint: `Allowed remote subcommands: ${[...REMOTE_ALLOWED_SUBCOMMANDS].join(', ')}` },
    );
  }

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq !== -1) {
        assertConfinedRemoteArg(tok.slice(eq + 1), `remote --cmd (${tok.slice(0, eq)})`);
      }
    } else {
      assertConfinedRemoteArg(tok, 'remote --cmd');
    }
  }

  return tokens;
}

function validateParsedPlanPaths(parsed, labelPrefix) {
  function inspectNode(node, currentKey = '') {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      const trimmed = node.trim();
      const looksEscapingPath =
        trimmed.startsWith('/') ||
        trimmed.startsWith('~') ||
        trimmed.split('/').includes('..') ||
        trimmed.includes('\\');
      if (PLAN_PATH_KEYS.has(currentKey.toLowerCase()) || looksEscapingPath) {
        assertConfinedRemoteArg(node, `${labelPrefix}${currentKey ? ` (${currentKey})` : ''}`);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        inspectNode(item, currentKey);
      }
      return;
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        inspectNode(v, k);
      }
    }
  }
  inspectNode(parsed, '');
}

function validateUploadedFile(absLocal, requireJson = false) {
  let lst;
  try {
    lst = fs.lstatSync(absLocal);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Upload file not found: ${absLocal}`);
    }
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect upload path "${absLocal}": ${err.message}`);
  }
  if (lst.isSymbolicLink()) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink upload target: ${absLocal}`);
  }
  if (lst.isDirectory()) {
    if (requireJson) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Referenced plan must be a regular JSON file, not a directory: ${absLocal}`);
    }
    let entries;
    try {
      entries = fs.readdirSync(absLocal);
    } catch (err) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot read upload directory "${absLocal}": ${err.message}`);
    }
    for (const name of entries) {
      validateUploadedFile(path.join(absLocal, name), false);
    }
    return { isDir: true };
  }
  if (!lst.isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Upload target must be a regular file or directory: ${absLocal}`);
  }

  // Extension-independent JSON inspection: try JSON.parse on ANY regular file <= 2 MB
  const isJsonExt = /\.json$/i.test(absLocal);
  if (lst.size > 2 * 1024 * 1024) {
    if (requireJson || isJsonExt) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Uploaded plan file exceeds 2MB limit: ${path.basename(absLocal)}`);
    }
    return { isDir: false };
  }

  let rawText;
  try {
    rawText = fs.readFileSync(absLocal, 'utf8');
  } catch (err) {
    throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot read upload file "${absLocal}": ${err.message}`);
  }

  const cleanText = rawText.replace(/^\uFEFF/, '');
  let parsed;
  try {
    parsed = JSON.parse(cleanText);
  } catch {
    if (isJsonExt || requireJson) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Uploaded plan is malformed JSON: ${path.basename(absLocal)}`);
    }
    return { isDir: false };
  }
  if (parsed && typeof parsed === 'object') {
    validateParsedPlanPaths(parsed, `uploaded plan "${path.basename(absLocal)}"`);
  }
  return { isDir: false };
}

function buildBuiltinMcpTools(kernel) {
  return [
    {
      name: 'reels_studio_doctor',
      description: 'Inspect local FFmpeg/Node toolchain and optional SSH remote host',
      inputSchema: {
        type: 'object',
        properties: { remote: { type: 'string', description: 'Optional SSH host alias' } },
      },
      handler: (args = {}) => kernel.runCommand('doctor', [], args.remote ? { remote: args.remote } : {}),
    },
    {
      name: 'reels_studio_inspect',
      description: 'Inspect video/audio streams, LUFS loudness, silences, and scene cuts',
      inputSchema: {
        type: 'object',
        required: ['file'],
        properties: {
          file: { type: 'string' },
          out_dir: { type: 'string' },
          no_sheet: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.out_dir) flags['out-dir'] = args.out_dir;
        if (args.no_sheet) flags['no-sheet'] = true;
        return kernel.runCommand('inspect', [args.file], flags);
      },
    },
    {
      name: 'reels_studio_viral_score',
      description: 'Rank non-overlapping high-hook windows from transcript.json',
      inputSchema: {
        type: 'object',
        required: ['transcript'],
        properties: {
          transcript: { type: 'string' },
          top: { type: 'number' },
          min_sec: { type: 'number' },
          max_sec: { type: 'number' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.top !== undefined) flags.top = String(args.top);
        if (args.min_sec !== undefined) flags['min-sec'] = String(args.min_sec);
        if (args.max_sec !== undefined) flags['max-sec'] = String(args.max_sec);
        return kernel.runCommand('viral-score', [args.transcript], flags);
      },
    },
    {
      name: 'reels_studio_split_podcast',
      description: 'Split horizontal 16:9 podcast into vertical 9:16 2-face Shorts with center subtitles',
      inputSchema: {
        type: 'object',
        required: ['video', 'out'],
        properties: {
          video: { type: 'string' },
          out: { type: 'string' },
          start: { type: 'number' },
          end: { type: 'number' },
          layout: { type: 'string' },
          subs: { type: 'string' },
          style: { type: 'string' },
          title: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        const flags = { out: args.out };
        if (args.start !== undefined) flags.start = String(args.start);
        if (args.end !== undefined) flags.end = String(args.end);
        if (args.layout) flags.layout = args.layout;
        if (args.subs) flags.subs = args.subs;
        if (args.style) flags.style = args.style;
        if (args.title) flags.title = args.title;
        return kernel.runCommand('split-podcast', [args.video], flags);
      },
    },
    {
      name: 'reels_studio_synth_bed',
      description: 'Synthesize deterministic offline 48kHz stereo music bed WAV and beat grid',
      inputSchema: {
        type: 'object',
        required: ['out'],
        properties: {
          out: { type: 'string' },
          duration: { type: 'number' },
          bpm: { type: 'number' },
          seed: { type: 'string' },
          key: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        const flags = { out: args.out };
        if (args.duration !== undefined) flags.duration = String(args.duration);
        if (args.bpm !== undefined) flags.bpm = String(args.bpm);
        if (args.seed) flags.seed = args.seed;
        if (args.key) flags.key = args.key;
        return kernel.runCommand('synth', ['bed'], flags);
      },
    },
    {
      name: 'reels_studio_check',
      description: 'Run read-only deep QC check (black/freeze/silence/LUFS/drift) on a video',
      inputSchema: {
        type: 'object',
        required: ['video'],
        properties: {
          video: { type: 'string' },
          lufs: { type: 'number' },
          size: { type: 'string' },
          fps: { type: 'number' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.lufs !== undefined) flags.lufs = String(args.lufs);
        if (args.size) flags.size = args.size;
        if (args.fps !== undefined) flags.fps = String(args.fps);
        return kernel.runCommand('check', [args.video], flags);
      },
    },
    {
      name: 'reels_studio_review_status',
      description: 'Verify SHA-256 review gate freshness (A/B0/B/C) for a project',
      inputSchema: {
        type: 'object',
        required: ['project'],
        properties: { project: { type: 'string' } },
      },
      handler: (args = {}) => kernel.runCommand('review', ['status'], { project: args.project }),
    },
    {
      name: 'reels_studio_studio_comments',
      description: 'Read timestamped Local Studio review comments for a project',
      inputSchema: {
        type: 'object',
        required: ['project'],
        properties: { project: { type: 'string' } },
      },
      handler: (args = {}) => kernel.runCommand('studio', [], { project: args.project, 'comments-ls': true }),
    },
    {
      name: 'reels_studio_concept_ls',
      description: 'List all 8 built-in viral video concepts optimized for sends/reach and watch-time',
      inputSchema: { type: 'object', properties: {} },
      handler: () => kernel.runCommand('concept', ['ls'], {}),
    },
    {
      name: 'reels_studio_auto_edit',
      description: 'Run 1-command 0-key automated edit (DSP bed/SFX, compose/podcast split, -14 LUFS deliver, QC & optional CapCut export)',
      inputSchema: {
        type: 'object',
        required: ['input', 'out'],
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
          concept: { type: 'string' },
          title: { type: 'string' },
          subs: { type: 'string' },
          bpm: { type: 'number' },
          duration: { type: 'number' },
          aspect: { type: 'string' },
          capcut: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = { out: args.out };
        if (args.concept) flags.concept = args.concept;
        if (args.title) flags.title = args.title;
        if (args.subs) flags.subs = args.subs;
        if (args.bpm !== undefined) flags.bpm = String(args.bpm);
        if (args.duration !== undefined) flags.duration = String(args.duration);
        if (args.aspect) flags.aspect = args.aspect;
        if (args.capcut) flags.capcut = true;
        return kernel.runCommand('auto-edit', [args.input], flags);
      },
    },
    {
      name: 'reels_studio_storyboard',
      description: 'Generate deterministic storyboard.json and character-sheet.json for AI video production',
      inputSchema: {
        type: 'object',
        required: ['topic', 'out'],
        properties: {
          topic: { type: 'string' },
          out: { type: 'string' },
          concept: { type: 'string' },
          scenes: { type: 'number' },
          aspect: { type: 'string' },
          lang: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        const flags = { topic: args.topic, out: args.out };
        if (args.concept) flags.concept = args.concept;
        if (args.scenes !== undefined) flags.scenes = String(args.scenes);
        if (args.aspect) flags.aspect = args.aspect;
        if (args.lang) flags.lang = args.lang;
        return kernel.runCommand('storyboard', [], flags);
      },
    },
    {
      name: 'reels_studio_capcut_export',
      description: 'Export a timeline.json into a CapCut Desktop draft project (draft_content.json + draft_meta_info.json)',
      inputSchema: {
        type: 'object',
        required: ['plan', 'out'],
        properties: {
          plan: { type: 'string' },
          out: { type: 'string' },
          name: { type: 'string' },
          aspect: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        const flags = { plan: args.plan, out: args.out };
        if (args.name) flags.name = args.name;
        if (args.aspect) flags.aspect = args.aspect;
        return kernel.runCommand('capcut', ['export'], flags);
      },
    },
    {
      name: 'reels_studio_cut_silence',
      description: 'Jump-cut dead-air silences from a video via FFmpeg silencedetect with padding & provenance',
      inputSchema: {
        type: 'object',
        required: ['video', 'out'],
        properties: {
          video: { type: 'string' },
          out: { type: 'string' },
          noise_db: { type: 'number' },
          min_silence: { type: 'number' },
          pad: { type: 'number' },
        },
      },
      handler: (args = {}) => {
        const flags = { out: args.out };
        if (args.noise_db !== undefined) flags['noise-db'] = String(args.noise_db);
        if (args.min_silence !== undefined) flags['min-silence'] = String(args.min_silence);
        if (args.pad !== undefined) flags.pad = String(args.pad);
        return kernel.runCommand('cut-silence', [args.video], flags);
      },
    },
    {
      name: 'reels_studio_vi_script',
      description: 'Validate Vietnamese or English short-form video scripts (pacing, hook, caption wrap, fillers, risky claims)',
      inputSchema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string', description: 'Direct script text or @path/to/script.txt' },
          target_sec: { type: 'number' },
          wpm: { type: 'number' },
          max_hook_words: { type: 'number' },
          lang: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        const flags = { text: args.text };
        if (args.target_sec !== undefined) flags['target-sec'] = String(args.target_sec);
        if (args.wpm !== undefined) flags.wpm = String(args.wpm);
        if (args.max_hook_words !== undefined) flags['max-hook-words'] = String(args.max_hook_words);
        if (args.lang) flags.lang = args.lang;
        return kernel.runCommand('vi-script', ['validate'], flags);
      },
    },
    {
      name: 'reels_studio_batch',
      description: 'Run a bounded-concurrency batch manifest of allowlisted Reels Studio jobs',
      inputSchema: {
        type: 'object',
        required: ['manifest'],
        properties: {
          manifest: { type: 'string' },
          concurrency: { type: 'number' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = { manifest: args.manifest };
        if (args.concurrency !== undefined) flags.concurrency = String(args.concurrency);
        if (args.dry_run) flags['dry-run'] = true;
        return kernel.runCommand('batch', [], flags);
      },
    },
    {
      name: 'reels_studio_talking_head',
      description: 'Edit vertical 9:16 talking-head video with silence jump-cuts, punch-in zoom, split-top-card/PiP layouts, SDR LUTs & -14 LUFS',
      inputSchema: {
        type: 'object',
        required: ['input', 'out'],
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
          mode: { type: 'string', description: 'punch | split-top-card | pip' },
          punch_zoom: { type: 'number' },
          noise: { type: 'number' },
          min_silence: { type: 'number' },
          pad: { type: 'number' },
          lut: { type: 'string', description: 'none | cinema | warm | teal-orange | crisp' },
          subs: { type: 'string' },
          style: { type: 'string' },
          hook: { type: 'string' },
          top_media: { type: 'string' },
          lufs: { type: 'number' },
          no_loudnorm: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = { out: args.out };
        if (args.mode) flags.mode = args.mode;
        if (args.punch_zoom !== undefined) flags['punch-zoom'] = String(args.punch_zoom);
        if (args.noise !== undefined) flags.noise = String(args.noise);
        if (args.min_silence !== undefined) flags['min-silence'] = String(args.min_silence);
        if (args.pad !== undefined) flags.pad = String(args.pad);
        if (args.lut) flags.lut = args.lut;
        if (args.subs) flags.subs = args.subs;
        if (args.style) flags.style = args.style;
        if (args.hook) flags.hook = args.hook;
        if (args.top_media) flags['top-media'] = args.top_media;
        if (args.lufs !== undefined) flags.lufs = String(args.lufs);
        if (args.no_loudnorm) flags['no-loudnorm'] = true;
        return kernel.runCommand('talking-head', [args.input], flags);
      },
    },
    {
      name: 'reels_studio_split_gta',
      description: 'Build 1080x1920 vertical split-screen retention Shorts with facecam/center top and gameplay or procedural ambient bottom',
      inputSchema: {
        type: 'object',
        required: ['input', 'out'],
        properties: {
          input: { type: 'string' },
          out: { type: 'string' },
          bottom: { type: 'string' },
          start: { type: 'number' },
          end: { type: 'number' },
          ratio: { type: 'string', description: '50/50 | 55/45' },
          top_crop: { type: 'string', description: 'center | facecam-tl | facecam-tr | facecam-bl | facecam-br' },
          subs: { type: 'string' },
          style: { type: 'string' },
          title: { type: 'string' },
          lufs: { type: 'number' },
          no_loudnorm: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = { out: args.out };
        if (args.bottom) flags.bottom = args.bottom;
        if (args.start !== undefined) flags.start = String(args.start);
        if (args.end !== undefined) flags.end = String(args.end);
        if (args.ratio) flags.ratio = args.ratio;
        if (args.top_crop) flags['top-crop'] = args.top_crop;
        if (args.subs) flags.subs = args.subs;
        if (args.style) flags.style = args.style;
        if (args.title) flags.title = args.title;
        if (args.lufs !== undefined) flags.lufs = String(args.lufs);
        if (args.no_loudnorm) flags['no-loudnorm'] = true;
        return kernel.runCommand('split-gta', [args.input], flags);
      },
    },
    {
      name: 'reels_studio_highlight_peaks',
      description: 'Find top N non-overlapping highest-energy audio clip windows with silence-aware boundary snapping',
      inputSchema: {
        type: 'object',
        required: ['input'],
        properties: {
          input: { type: 'string' },
          top: { type: 'number' },
          clip_sec: { type: 'number' },
          min_sec: { type: 'number' },
          noise: { type: 'number' },
          out: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.top !== undefined) flags.top = String(args.top);
        if (args.clip_sec !== undefined) flags['clip-sec'] = String(args.clip_sec);
        if (args.min_sec !== undefined) flags['min-sec'] = String(args.min_sec);
        if (args.noise !== undefined) flags.noise = String(args.noise);
        if (args.out) flags.out = args.out;
        return kernel.runCommand('highlight-peaks', [args.input], flags);
      },
    },
    {
      name: 'reels_studio_remotion_bridge',
      description: 'Generate a Remotion TSX or deterministic HyperFrames HTML starter from a timeline or storyboard JSON plan',
      inputSchema: {
        type: 'object',
        required: ['plan', 'out'],
        properties: {
          plan: { type: 'string' },
          out: { type: 'string' },
          format: { type: 'string', description: 'remotion | hyperframes' },
          name: { type: 'string' },
        },
      },
      handler: (args = {}) => {
        const flags = { plan: args.plan, out: args.out };
        if (args.format) flags.format = args.format;
        if (args.name) flags.name = args.name;
        return kernel.runCommand('remotion-bridge', [], flags);
      },
    },
  ];
}

function buildBuiltinMcpResources() {
  const resources = [
    {
      uri: 'reels-studio://skill/SKILL.md',
      name: 'Reels Studio SKILL.md',
      description: 'Compact multi-agent Reels Studio v4.2 skill manual (<= 4096 bytes)',
      mimeType: 'text/markdown',
      read: () => fs.readFileSync(path.join(SKILL_SOURCE_DIR, 'SKILL.md'), 'utf8'),
    },
    {
      uri: 'reels-studio://skill/PLAYBOOK.md',
      name: 'Reels Studio PLAYBOOK.md',
      description: 'Production recipes for Podcast 2-Face, DSP Synth, Chrome Scenes, Review Gates & VPS offload',
      mimeType: 'text/markdown',
      read: () => fs.readFileSync(path.join(SKILL_SOURCE_DIR, 'PLAYBOOK.md'), 'utf8'),
    },
  ];
  const nanoSkillDir = path.join(SKILLS_ROOT, 'nano-banana-parallax');
  const nanoSkillMd = path.join(nanoSkillDir, 'SKILL.md');
  const nanoRecipesMd = path.join(nanoSkillDir, 'references', 'prompt-recipes.md');
  if (fs.existsSync(nanoSkillMd)) {
    resources.push({
      uri: 'reels-studio://skill/nano-banana-parallax/SKILL.md',
      name: 'Nano Banana Parallax SKILL.md (Google Gemini, Apache-2.0)',
      description: '4K multi-plane 2.5D parallax storytelling workflow using Gemini Nano Banana 3 native RGBA transparency & Playwright contrast QA',
      mimeType: 'text/markdown',
      read: () => fs.readFileSync(nanoSkillMd, 'utf8'),
    });
  }
  if (fs.existsSync(nanoRecipesMd)) {
    resources.push({
      uri: 'reels-studio://skill/nano-banana-parallax/prompt-recipes.md',
      name: 'Nano Banana Parallax Prompt Recipes (Google Gemini, Apache-2.0)',
      description: 'Style anchors, sightline-aware prompt patterns for z-scene/z-mid/z-near/z-wipe, and visual QA troubleshooting',
      mimeType: 'text/markdown',
      read: () => fs.readFileSync(nanoRecipesMd, 'utf8'),
    });
  }
  const extraSkillResources = [
    {
      slug: 'gemini-omni-flash-api',
      name: 'Gemini Omni 1.2 Flash Video SKILL.md (Google Gemini, Apache-2.0)',
      description: 'Generative video editing, text/image/reference-to-video, two-frame transitions & extensions up to 30s via gemini-omni-1.2-flash',
    },
    {
      slug: 'genie-4-live-world',
      name: 'Genie 4 Live World SKILL.md (Google Gemini, Apache-2.0)',
      description: 'Real-time interactive 16:9 24fps + 48kHz stereo 3D/video world generation over Live Interactions API (models/genie-4)',
    },
    {
      slug: 'remotion',
      name: 'Stitch to Remotion Walkthrough Videos SKILL.md (Google Labs, Apache-2.0)',
      description: 'Generate programmatic Remotion React walkthrough videos with transitions, zooming, and overlays',
    },
    {
      slug: 'papercraft',
      name: 'Pop-Up Papercraft 3D/2D Reels SKILL.md (MIT, Three.js r187)',
      description: 'Offline Three.js r187 / Canvas 2D pop-up paper-cut diorama & 9:16 Reels module with procedural foley and felt-piano music',
    },
  ];
  for (const item of extraSkillResources) {
    const skillMd = path.join(SKILLS_ROOT, item.slug, 'SKILL.md');
    if (fs.existsSync(skillMd)) {
      resources.push({
        uri: `reels-studio://skill/${item.slug}/SKILL.md`,
        name: item.name,
        description: item.description,
        mimeType: 'text/markdown',
        read: () => fs.readFileSync(skillMd, 'utf8'),
      });
    }
  }
  return resources;
}

export default {
  name: 'hosts',
  version: '2.0.0',
  provides: ['hosts'],
  needs: ['env'],

  register(api) {
    api.registerService('hosts', { installSkills, uninstallSkills, registerMcpHost });

    for (const r of buildBuiltinMcpResources()) {
      api.registerMcpResource(r);
    }

    api.registerCommand({
      name: 'skills',
      summary: 'Manage Reels Studio & Gemini bundled skills across Claude Code, Codex, Antigravity, DSH, and project workspaces',
      usage: 'reels-studio skills [ls | install [--skill <name>] [--target all|claude|codex|antigravity|dsh|workspace] [--workspace <dir>] | uninstall | show [name] | save <name> --from <dir>]',
      async run({ args, flags }) {
        const action = args[0] || 'ls';
        const baseHome = flags['base-home'] ? String(flags['base-home']) : undefined;

        if (action === 'ls') {
          const { skillBytes } = loadSkillPackFiles(SKILL_SOURCE_DIR);
          const { dests } = resolveSkillDestinations('all', baseHome);
          const bundledSkills = listBundledSkills();
          const customDir = path.join(getReelsStudioHome(), 'my-skills');
          let customSkills = [];
          if (fs.existsSync(customDir)) {
            customSkills = fs
              .readdirSync(customDir, { withFileTypes: true })
              .filter((e) => e.isDirectory())
              .map((e) => e.name);
          }
          return {
            action: 'ls',
            builtin: {
              name: 'reels-studio',
              path: SKILL_SOURCE_DIR,
              skill_bytes: skillBytes,
              within_budget: skillBytes <= SKILL_MAX_BYTES,
            },
            bundled_skills: bundledSkills,
            targets: dests.map((d) => ({
              host: d.host,
              dir: d.dir,
              installed: fs.existsSync(path.join(d.dir, 'SKILL.md')),
            })),
            custom_skills: customSkills,
          };
        }

        if (action === 'install') {
          return installSkills({
            target: String(flags.target || (flags.workspace ? 'workspace' : 'all')),
            baseHome,
            dryRun: Boolean(flags['dry-run']),
            skill: flags.skill ? String(flags.skill) : 'reels-studio',
            workspace: flags.workspace ? String(flags.workspace) : null,
          });
        }

        if (action === 'uninstall') {
          return uninstallSkills({
            target: String(flags.target || (flags.workspace ? 'workspace' : 'all')),
            baseHome,
            dryRun: Boolean(flags['dry-run']),
            skill: flags.skill ? String(flags.skill) : 'reels-studio',
            workspace: flags.workspace ? String(flags.workspace) : null,
          });
        }

        if (action === 'show') {
          const name = args[1] || 'reels-studio';
          const { dir, sourceKind } = resolveNamedSkillSourceDir(name);
          const filePath = path.join(dir, 'SKILL.md');
          const content = fs.readFileSync(filePath, 'utf8');
          return { action: 'show', name, source: sourceKind, bytes: Buffer.byteLength(content, 'utf8'), content };
        }

        if (action === 'save') {
          return saveCustomSkill(args[1], flags.from ? String(flags.from) : '');
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown skills subcommand: "${action}"`,
          { hint: 'Use one of: ls, install, uninstall, show, save.' },
        );
      },
    });

    api.registerCommand({
      name: 'install-hosts',
      summary: 'Install SKILL.md/Rule + safe MCP config across all 6 AI hosts (Claude, Codex, Antigravity, Cursor, OpenCode, VS Code)',
      usage: 'reels-studio install-hosts [--host all|claude|codex|antigravity|cursor|opencode|vscode] [--dry-run] [--base-home <dir>]',
      async run({ flags }) {
        try {
          return installUniversalHosts({
            host: String(flags.host || 'all'),
            dryRun: Boolean(flags['dry-run']),
            baseHome: flags['base-home'] ? String(flags['base-home']) : undefined,
          });
        } catch (err) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            err instanceof Error ? err.message : String(err),
            { hint: 'Hỗ trợ: all, claude, codex, antigravity, cursor, opencode, vscode.' },
          );
        }
      },
    });

    api.registerCommand({
      name: 'mcp',
      summary: 'Serve zero-dep JSON-RPC 2.0 MCP over stdio or register into agent host configs',
      usage: 'reels-studio mcp [serve | register --host claude|codex|antigravity|dsh|all]',
      async run({ kernel, args, flags }) {
        const action = args[0] || 'serve';
        if (action === 'serve') {
          const builtinTools = buildBuiltinMcpTools(kernel);
          const seenNames = new Set(builtinTools.map((t) => t.name));
          const mergedTools = [...builtinTools];
          for (const t of kernel.mcpTools) {
            if (!seenNames.has(t.name)) {
              seenNames.add(t.name);
              mergedTools.push(t);
            }
          }
          await startStdioMcpServer({
            serverName: 'reels-studio',
            serverVersion: VERSION,
            tools: mergedTools,
            resources: kernel.mcpResources,
          });
          return { __streamed: true };
        }
        if (action === 'register') {
          return registerMcpHost({
            host: String(flags.host || 'all'),
            baseHome: flags['base-home'] ? String(flags['base-home']) : undefined,
            dryRun: Boolean(flags['dry-run']),
          });
        }
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown mcp subcommand: "${action}"`);
      },
    });

    api.registerCommand({
      name: 'remote',
      summary: 'Safely offload allowlisted Reels Studio commands to a Linux VPS via SSH/SCP',
      usage: 'reels-studio remote --host <ssh-host> --cmd "<subcommand ...>" [--upload <path>] [--pull <remote-path>] [--pull-dir <dir>] [--remote-workdir <dir>] [--dry-run]',
      async run({ flags }) {
        const host = validateSshHost(flags.host ? String(flags.host) : '');
        const remoteWorkdir = validateRemotePath(
          String(flags['remote-workdir'] || 'reels-studio-work'),
          'remote-workdir',
          false,
        );
        const cmdTokens = tokenizeRemoteCmd(flags.cmd ? String(flags.cmd) : '');

        const cmdSub = cmdTokens[0];
        const isPlanSubcmd = cmdSub === 'compose' || cmdSub === 'mix' || cmdSub === 'batch' || cmdSub === 'remotion-bridge';
        const referencedPlanNames = new Set();
        for (let i = 1; i < cmdTokens.length; i++) {
          const t = cmdTokens[i];
          if ((t === '--plan' || t === '--manifest') && cmdTokens[i + 1]) {
            referencedPlanNames.add(path.basename(cmdTokens[i + 1]));
          } else if (t.startsWith('--plan=')) {
            referencedPlanNames.add(path.basename(t.slice('--plan='.length)));
          } else if (t.startsWith('--manifest=')) {
            referencedPlanNames.add(path.basename(t.slice('--manifest='.length)));
          }
        }

        const uploads = flags.upload
          ? (Array.isArray(flags.upload) ? flags.upload : [flags.upload]).map(String)
          : [];
        const uploadOps = [];
        for (const u of uploads) {
          const absLocal = path.resolve(u);
          const base = path.basename(absLocal);
          const requireJson = isPlanSubcmd && referencedPlanNames.has(base);
          const { isDir } = validateUploadedFile(absLocal, requireJson);
          validateRemotePath(base, 'upload filename', true);
          const remoteTarget = `${remoteWorkdir}/${base}`;
          validateRemotePath(remoteTarget, 'upload target', true);
          const scpFlags = isDir ? ['-r', '-o', 'BatchMode=yes', '--'] : ['-o', 'BatchMode=yes', '--'];
          uploadOps.push({
            local: absLocal,
            remote: remoteTarget,
            scpArgs: [...scpFlags, absLocal, `${host}:${remoteTarget}`],
          });
        }

        let pullOp = null;
        if (flags.pull) {
          const pullRel = validateRemotePath(String(flags.pull), 'pull path', true);
          if (pullRel.startsWith('/') || pullRel.startsWith('~')) {
            throw new ReelsStudioError(
              ERROR_CODES.PATH_FORBIDDEN,
              `Remote --pull path must be relative inside remote_workdir: "${pullRel}"`,
            );
          }
          const pullDir = path.resolve(String(flags['pull-dir'] || '.'));
          const leafName = path.basename(pullRel);
          const localDest = ensureContainedNonSymlink(leafName, pullDir);
          guardNotOverwriteSource(localDest, uploadOps.map((o) => o.local));
          const remoteSrc = `${remoteWorkdir}/${pullRel}`;
          validateRemotePath(remoteSrc, 'pull source', true);
          pullOp = {
            remote: remoteSrc,
            local: localDest,
            leafName,
            pullDir,
            scpArgs: ['-o', 'BatchMode=yes', '--', `${host}:${remoteSrc}`, localDest],
          };
        }

        const quotedWork = shellQuotePosix(remoteWorkdir);
        const quotedCmd = ['reels-studio', ...cmdTokens].map(shellQuotePosix).join(' ');
        // Fail-closed remote symlink preflight: fails if mkdir/find errors OR if any symlink exists in remote_workdir
        const preflightShell = `set -e; mkdir -p -- ${quotedWork}; found=$(find ${quotedWork} -type l); test -z "$found"`;
        const remoteShell = `${preflightShell}; cd -- ${quotedWork} && ${quotedCmd}`;
        const sshArgs = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '--', host, remoteShell];

        if (flags['dry-run']) {
          return {
            dry_run: true,
            host,
            remote_workdir: remoteWorkdir,
            preflight_shell: preflightShell,
            uploads: uploadOps.map((o) => o.scpArgs),
            ssh_args: sshArgs,
            pull: pullOp ? pullOp.scpArgs : null,
          };
        }

        // Run fail-closed symlink preflight BEFORE any SCP upload
        if (uploadOps.length > 0) {
          const preRes = await runCmd('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '--', host, preflightShell], {
            timeoutMs: 20_000,
            timeoutCode: ERROR_CODES.NETWORK_OR_REMOTE,
            errorCode: ERROR_CODES.NETWORK_OR_REMOTE,
            allowFail: true,
          });
          if (!preRes.ok) {
            const diag = redactText(`${preRes.stderr}\n${preRes.stdout}`);
            throw new ReelsStudioError(classifyRemoteFsOrNetError(diag), `Remote preflight failed: ${diag.slice(-500)}`);
          }
          for (const op of uploadOps) {
            const upRes = await runCmd('scp', op.scpArgs, {
              timeoutMs: 120_000,
              timeoutCode: ERROR_CODES.NETWORK_OR_REMOTE,
              errorCode: ERROR_CODES.NETWORK_OR_REMOTE,
              allowFail: true,
            });
            if (!upRes.ok) {
              const diag = redactText(`${upRes.stderr}\n${upRes.stdout}`);
              throw new ReelsStudioError(classifyRemoteFsOrNetError(diag), `SCP upload failed: ${diag.slice(-500)}`);
            }
          }
        }

        const sshRes = await runCmd('ssh', sshArgs, {
          timeoutMs: 300_000,
          timeoutCode: ERROR_CODES.NETWORK_OR_REMOTE,
          errorCode: ERROR_CODES.NETWORK_OR_REMOTE,
          allowFail: true,
        });
        if (!sshRes.ok) {
          const diag = redactText(`${sshRes.stderr}\n${sshRes.stdout}`);
          throw new ReelsStudioError(classifyRemoteFsOrNetError(diag), `Remote command failed: ${diag.slice(-500)}`);
        }

        let pulledFile = null;
        if (pullOp) {
          ensureDirSafe(pullOp.pullDir);
          guardNotOverwriteSource(pullOp.local, uploadOps.map((o) => o.local));
          const stageDirName = `.reels-studio-pull-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
          const stageDir = ensureDirSafe(path.join(pullOp.pullDir, stageDirName), pullOp.pullDir);
          const stagedFile = path.join(stageDir, pullOp.leafName);
          try {
            const pullRes = await runCmd('scp', ['-o', 'BatchMode=yes', '--', `${host}:${pullOp.remote}`, stagedFile], {
              timeoutMs: 120_000,
              timeoutCode: ERROR_CODES.NETWORK_OR_REMOTE,
              errorCode: ERROR_CODES.NETWORK_OR_REMOTE,
              allowFail: true,
            });
            if (!pullRes.ok) {
              const diag = redactText(`${pullRes.stderr}\n${pullRes.stdout}`);
              throw new ReelsStudioError(classifyRemoteFsOrNetError(diag), `SCP pull failed: ${diag.slice(-500)}`);
            }
            pulledFile = publishStagedFile(stagedFile, pullOp.local, {
              rootDir: pullOp.pullDir,
              sources: uploadOps.map((o) => o.local),
            });
          } finally {
            try {
              fs.rmSync(stageDir, { recursive: true, force: true });
            } catch {}
          }
        }

        return {
          host,
          remote_workdir: remoteWorkdir,
          stdout: redactText(sshRes.stdout.trim()),
          pulled: pulledFile,
        };
      },
    });
  },
};
