#!/usr/bin/env node

/**
 * Reels Studio v4.0.0 (MIT) — 6-Host Universal Installer
 * Cài đặt gọn Skill / Rule + cấu hình MCP an toàn cho đủ 6 môi trường AI Host:
 *   1. Claude Code        (~/.claude/skills/reels-studio/ + ~/.claude.json)
 *   2. OpenAI Codex       (~/.codex/skills/reels-studio/ + ~/.codex/config.toml)
 *   3. Google Antigravity (~/.gemini/skills/reels-studio/ + ~/.gemini/antigravity/mcp_config.json)
 *   4. Cursor             (~/.cursor/rules/reels-studio.mdc + ~/.cursor/mcp.json)
 *   5. OpenCode           (~/.config/opencode/skills/reels-studio/ + ~/.config/opencode/opencode.json)
 *   6. VS Code (Copilot)  (~/.vscode/skills/reels-studio/ + ~/.vscode/mcp.json)
 *
 * Bảo vệ tuyệt đối:
 *   - Chế độ --dry-run không tạo thư mục, không ghi bất kỳ file nào.
 *   - Khi ghi thật: chỉ merge duy nhất mục "reels-studio", giữ nguyên 100% cấu hình cũ.
 *   - Từ chối ghi đè symlink/hardlink trỏ ra ngoài hoặc file JSON đang lỗi cú pháp.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..');

export const SERVER_NAME = 'reels-studio';
export const SKILL_OWNERSHIP_MANIFEST = '.reels-studio-skill.json';
const PACKAGE_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version || '4.2.0';
  } catch {
    return '4.2.0';
  }
})();
export const GEMINI_COMPANION_SKILLS = Object.freeze([
  'nano-banana-parallax',
  'gemini-omni-flash-api',
  'genie-4-live-world',
  'remotion',
  'papercraft',
]);
const SKIP_COPY_NAMES = new Set(['node_modules', '.DS_Store', '__pycache__', SKILL_OWNERSHIP_MANIFEST]);

export function serializeSkillOwnershipManifest({ skillName, version = PACKAGE_VERSION, files }) {
  const normalized = [...new Set((files || []).map((f) => String(f).split(path.sep).join('/')))].sort();
  return `${JSON.stringify(
    {
      managed_by: SERVER_NAME,
      version,
      skill: skillName,
      files: normalized,
    },
    null,
    2,
  )}\n`;
}

function writeSkillOwnershipManifest(skillDir, skillName, relFiles) {
  const manifestDest = path.join(skillDir, SKILL_OWNERSHIP_MANIFEST);
  const mInfo = assertNotHostileLink(manifestDest);
  if (mInfo.isSymlink) {
    throw new Error(`Manifest đích là symlink trỏ nơi khác: ${manifestDest}`);
  }
  if (mInfo.isDirectory) {
    throw new Error(`Đường dẫn manifest đang là thư mục: ${manifestDest}`);
  }
  atomicWriteUtf8(manifestDest, serializeSkillOwnershipManifest({ skillName, files: relFiles }));
}
export const SUPPORTED_HOSTS = Object.freeze([
  'claude',
  'codex',
  'antigravity',
  'cursor',
  'opencode',
  'vscode',
]);

function ensureSafeInsideRoot(relPath, baseHome) {
  const resolvedRoot = path.resolve(baseHome);
  const resolvedTarget = path.resolve(resolvedRoot, relPath);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new Error(`Đường dẫn vượt khỏi thư mục người dùng cho phép: ${relPath}`);
  }
  return resolvedTarget;
}

function assertNotHostileLink(filePath) {
  let st;
  try {
    st = fs.lstatSync(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return { exists: false, isSymlink: false, isDirectory: false };
    throw err;
  }
  if (st.isSymbolicLink()) {
    let realTarget = null;
    try {
      realTarget = fs.realpathSync(filePath);
    } catch {
      realTarget = null;
    }
    return { exists: true, isSymlink: true, isDirectory: false, realTarget };
  }
  if (st.isDirectory()) {
    return { exists: true, isSymlink: false, isDirectory: true };
  }
  if (st.nlink > 1) {
    throw new Error(`Từ chối ghi đè hardlink để bảo vệ file hiện có: ${filePath}`);
  }
  return { exists: true, isSymlink: false, isDirectory: false };
}

function atomicWriteUtf8(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o644 });
  fs.renameSync(tmpPath, targetPath);
}

function resolveHosts(hostArg = 'all') {
  const normalized = String(hostArg || 'all').trim().toLowerCase();
  if (normalized === 'all') return [...SUPPORTED_HOSTS];
  const parts = normalized.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return [...SUPPORTED_HOSTS];
  const invalid = parts.filter((h) => !SUPPORTED_HOSTS.includes(h));
  if (invalid.length > 0) {
    throw new Error(
      `Host không hợp lệ: "${invalid.join(', ')}". Chỉ hỗ trợ: all, ${SUPPORTED_HOSTS.join(', ')}.`,
    );
  }
  return [...new Set(parts)];
}

function buildHostPlan(host, baseHome, binAbsPath, sources) {
  const mcpArgs = [binAbsPath, 'mcp', 'serve'];
  const stdEntry = {
    command: 'node',
    args: mcpArgs,
  };
  const stdMcpBlock = {
    mcpServers: {
      [SERVER_NAME]: stdEntry,
    },
  };

  if (host === 'claude') {
    const skillDir = ensureSafeInsideRoot('.claude/skills/reels-studio', baseHome);
    const mcpConfigPath = ensureSafeInsideRoot('.claude.json', baseHome);
    return {
      host,
      label: 'Claude Code',
      skillKind: 'skill',
      skillSourceDir: sources.skillSourceDir,
      skillSourcePath: sources.skillSourcePath,
      skillDir,
      skillFile: path.join(skillDir, 'SKILL.md'),
      displaySkillDir: '~/.claude/skills/reels-studio/',
      mcpConfigPath,
      displayMcpConfig: '~/.claude.json',
      mcpFormat: 'json',
      mcpRootKey: 'mcpServers',
      mcpEntry: stdEntry,
      mcpJsonBlock: stdMcpBlock,
    };
  }

  if (host === 'codex') {
    const skillDir = ensureSafeInsideRoot('.codex/skills/reels-studio', baseHome);
    const mcpConfigPath = ensureSafeInsideRoot('.codex/config.toml', baseHome);
    const tomlBlock = [
      `[mcp_servers.${SERVER_NAME}]`,
      `command = ${JSON.stringify('node')}`,
      `args = [${mcpArgs.map((a) => JSON.stringify(a)).join(', ')}]`,
    ].join('\n');
    return {
      host,
      label: 'OpenAI Codex',
      skillKind: 'skill',
      skillSourceDir: sources.skillSourceDir,
      skillSourcePath: sources.skillSourcePath,
      skillDir,
      skillFile: path.join(skillDir, 'SKILL.md'),
      displaySkillDir: '~/.codex/skills/reels-studio/',
      mcpConfigPath,
      displayMcpConfig: '~/.codex/config.toml',
      mcpFormat: 'toml',
      mcpRootKey: 'mcp_servers',
      mcpEntry: stdEntry,
      mcpJsonBlock: stdMcpBlock,
      tomlBlock,
    };
  }

  if (host === 'antigravity') {
    const skillDir = ensureSafeInsideRoot('.gemini/skills/reels-studio', baseHome);
    const mcpConfigPath = ensureSafeInsideRoot('.gemini/antigravity/mcp_config.json', baseHome);
    const companionSkills = (sources.geminiCompanionSkills || []).map((item) => {
      const targetDir = ensureSafeInsideRoot(path.join('.gemini', 'skills', item.name), baseHome);
      return {
        name: item.name,
        sourceDir: item.sourceDir,
        skillDir: targetDir,
        skillFile: path.join(targetDir, 'SKILL.md'),
        displaySkillDir: `~/.gemini/skills/${item.name}/`,
      };
    });
    return {
      host,
      label: 'Google Antigravity (agy)',
      skillKind: 'skill',
      skillSourceDir: sources.skillSourceDir,
      skillSourcePath: sources.skillSourcePath,
      skillDir,
      skillFile: path.join(skillDir, 'SKILL.md'),
      displaySkillDir: '~/.gemini/skills/reels-studio/',
      companionSkills,
      mcpConfigPath,
      displayMcpConfig: '~/.gemini/antigravity/mcp_config.json',
      mcpFormat: 'json',
      mcpRootKey: 'mcpServers',
      mcpEntry: stdEntry,
      mcpJsonBlock: stdMcpBlock,
    };
  }

  if (host === 'cursor') {
    const skillDir = ensureSafeInsideRoot('.cursor/rules', baseHome);
    const mcpConfigPath = ensureSafeInsideRoot('.cursor/mcp.json', baseHome);
    return {
      host,
      label: 'Cursor',
      skillKind: 'rule',
      skillSourcePath: sources.cursorRuleSourcePath,
      skillDir,
      skillFile: path.join(skillDir, `${SERVER_NAME}.mdc`),
      displaySkillDir: `~/.cursor/rules/${SERVER_NAME}.mdc`,
      mcpConfigPath,
      displayMcpConfig: '~/.cursor/mcp.json',
      mcpFormat: 'json',
      mcpRootKey: 'mcpServers',
      mcpEntry: stdEntry,
      mcpJsonBlock: stdMcpBlock,
    };
  }

  if (host === 'opencode') {
    const skillDir = ensureSafeInsideRoot('.config/opencode/skills/reels-studio', baseHome);
    const mcpConfigPath = ensureSafeInsideRoot('.config/opencode/opencode.json', baseHome);
    const opencodeEntry = {
      type: 'local',
      command: ['node', ...mcpArgs],
      enabled: true,
    };
    return {
      host,
      label: 'OpenCode',
      skillKind: 'skill',
      skillSourceDir: sources.skillSourceDir,
      skillSourcePath: sources.skillSourcePath,
      skillDir,
      skillFile: path.join(skillDir, 'SKILL.md'),
      displaySkillDir: '~/.config/opencode/skills/reels-studio/',
      mcpConfigPath,
      displayMcpConfig: '~/.config/opencode/opencode.json',
      mcpFormat: 'opencode-json',
      mcpRootKey: 'mcp',
      mcpEntry: opencodeEntry,
      mcpJsonBlock: {
        mcp: {
          [SERVER_NAME]: opencodeEntry,
        },
      },
    };
  }

  // vscode (VS Code Copilot / MCP)
  const skillDir = ensureSafeInsideRoot('.vscode/skills/reels-studio', baseHome);
  const mcpConfigPath = ensureSafeInsideRoot('.vscode/mcp.json', baseHome);
  const vscodeEntry = {
    type: 'stdio',
    command: 'node',
    args: mcpArgs,
  };
  return {
    host: 'vscode',
    label: 'VS Code (Copilot / MCP)',
    skillKind: 'skill',
    skillSourceDir: sources.skillSourceDir,
    skillSourcePath: sources.skillSourcePath,
    skillDir,
    skillFile: path.join(skillDir, 'SKILL.md'),
    displaySkillDir: '~/.vscode/skills/reels-studio/',
    mcpConfigPath,
    displayMcpConfig: '~/.vscode/mcp.json',
    mcpFormat: 'vscode-json',
    mcpRootKey: 'servers',
    mcpEntry: vscodeEntry,
    mcpJsonBlock: {
      servers: {
        [SERVER_NAME]: vscodeEntry,
      },
    },
  };
}

function mergeJsonMcpConfig(configPath, rootKey, mcpEntry) {
  const info = assertNotHostileLink(configPath);
  if (info.isSymlink) {
    throw new Error(`Từ chối ghi đè file cấu hình dạng symlink: ${configPath}`);
  }
  let data = {};
  if (info.exists) {
    const raw = fs.readFileSync(configPath, 'utf8');
    if (raw.trim().length > 0) {
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Root JSON phải là object');
        }
        data = parsed;
      } catch (err) {
        throw new Error(
          `File cấu hình JSON hiện có bị lỗi cú pháp (${configPath}): ${err.message}. Hủy ghi để bảo vệ cấu hình cũ.`,
        );
      }
    }
  }
  if (!data[rootKey] || typeof data[rootKey] !== 'object' || Array.isArray(data[rootKey])) {
    data[rootKey] = {};
  }
  data[rootKey][SERVER_NAME] = mcpEntry;
  atomicWriteUtf8(configPath, `${JSON.stringify(data, null, 2)}\n`);
  return { status: info.exists ? 'merged' : 'created', configPath };
}

function mergeTomlMcpConfig(configPath, tomlBlock) {
  const info = assertNotHostileLink(configPath);
  if (info.isSymlink) {
    throw new Error(`Từ chối ghi đè file cấu hình dạng symlink: ${configPath}`);
  }
  let existing = '';
  if (info.exists) {
    existing = fs.readFileSync(configPath, 'utf8');
  }
  const sectionRe = /\[mcp_servers\.(?:"reels-studio"|reels-studio)\][\s\S]*?(?=\n\[|$)/;
  const nextText = sectionRe.test(existing)
    ? existing.replace(sectionRe, tomlBlock)
    : `${existing.trimEnd()}${existing.trim() ? '\n\n' : ''}${tomlBlock}`;
  atomicWriteUtf8(configPath, `${nextText.trimEnd()}\n`);
  return { status: info.exists ? 'merged' : 'created', configPath };
}

function installSkillFile(plan) {
  let dirStat = null;
  try {
    dirStat = fs.lstatSync(plan.skillDir);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  if (dirStat && dirStat.isSymbolicLink()) {
    let realDir = null;
    try {
      realDir = fs.realpathSync(plan.skillDir);
    } catch {
      realDir = null;
    }
    if (plan.skillKind === 'skill' && realDir === plan.skillSourceDir) {
      return { status: 'already_linked', skillFile: plan.skillFile };
    }
    throw new Error(`Thư mục đích hiện là symlink trỏ nơi khác (${plan.skillDir} -> ${realDir || 'broken'}). Hủy ghi để bảo vệ.`);
  }

  const fileInfo = assertNotHostileLink(plan.skillFile);
  if (fileInfo.isSymlink) {
    if (fileInfo.realTarget === plan.skillSourcePath) {
      return { status: 'already_linked', skillFile: plan.skillFile };
    }
    throw new Error(`File đích là symlink trỏ nơi khác: ${plan.skillFile}`);
  }

  const content = fs.readFileSync(plan.skillSourcePath, 'utf8');
  atomicWriteUtf8(plan.skillFile, content);
  const installedRelFiles = ['SKILL.md'];

  // Chép kèm PLAYBOOK.md và ghi ownership manifest nếu cài gói skill (không áp dụng cho rule .mdc)
  if (plan.skillKind === 'skill' && plan.skillSourceDir) {
    const playbookSrc = path.join(plan.skillSourceDir, 'PLAYBOOK.md');
    if (fs.existsSync(playbookSrc)) {
      const playbookDest = path.join(plan.skillDir, 'PLAYBOOK.md');
      const pbInfo = assertNotHostileLink(playbookDest);
      if (!pbInfo.isSymlink) {
        atomicWriteUtf8(playbookDest, fs.readFileSync(playbookSrc, 'utf8'));
        installedRelFiles.push('PLAYBOOK.md');
      }
    }
    writeSkillOwnershipManifest(plan.skillDir, SERVER_NAME, installedRelFiles);
  }

  return { status: fileInfo.exists ? 'updated' : 'created', skillFile: plan.skillFile };
}

function atomicWriteBuffer(targetPath, buf, mode = 0o644) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, buf, { mode });
  fs.renameSync(tmpPath, targetPath);
}

function installCompanionSkillTree(item) {
  let dirStat = null;
  try {
    dirStat = fs.lstatSync(item.skillDir);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  if (dirStat && dirStat.isSymbolicLink()) {
    let realDir = null;
    try {
      realDir = fs.realpathSync(item.skillDir);
    } catch {
      realDir = null;
    }
    if (realDir === item.sourceDir) {
      return { name: item.name, status: 'already_linked', skillDir: item.skillDir, skillFile: item.skillFile, displaySkillDir: item.displaySkillDir };
    }
    throw new Error(`Thư mục đích hiện là symlink trỏ nơi khác (${item.skillDir} -> ${realDir || 'broken'}). Hủy ghi để bảo vệ.`);
  }

  const existed = fs.existsSync(item.skillFile);
  const copiedRelFiles = [];
  function copyDir(srcDir, dstDir, relBase = '') {
    const entries = fs.readdirSync(srcDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (SKIP_COPY_NAMES.has(entry.name)) continue;
      const srcPath = path.join(srcDir, entry.name);
      const dstPath = path.join(dstDir, entry.name);
      const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
      const st = fs.lstatSync(srcPath);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        const subInfo = assertNotHostileLink(dstPath);
        if (subInfo.isSymlink) {
          throw new Error(`Thư mục con đích là symlink: ${dstPath}`);
        }
        if (subInfo.exists && !subInfo.isDirectory) {
          throw new Error(`Đường dẫn đích đang là file thường, không thể tạo thư mục: ${dstPath}`);
        }
        copyDir(srcPath, dstPath, relPath);
      } else if (st.isFile()) {
        const fInfo = assertNotHostileLink(dstPath);
        if (fInfo.isSymlink) {
          throw new Error(`File đích là symlink trỏ nơi khác: ${dstPath}`);
        }
        if (fInfo.isDirectory) {
          throw new Error(`Đường dẫn đích đang là thư mục, không thể ghi file: ${dstPath}`);
        }
        const mode = (st.mode & 0o111) !== 0 ? 0o755 : 0o644;
        atomicWriteBuffer(dstPath, fs.readFileSync(srcPath), mode);
        copiedRelFiles.push(relPath);
      }
    }
  }
  copyDir(item.sourceDir, item.skillDir);
  writeSkillOwnershipManifest(item.skillDir, item.name, copiedRelFiles);
  return {
    name: item.name,
    status: existed ? 'updated' : 'created',
    skillDir: item.skillDir,
    skillFile: item.skillFile,
    displaySkillDir: item.displaySkillDir,
  };
}

export function installHosts({ host = 'all', dryRun = false, baseHome = os.homedir() } = {}) {
  const hosts = resolveHosts(host);
  const resolvedHome = path.resolve(baseHome);
  const skillSourceDir = path.join(REPO_ROOT, 'skills', 'reels-studio');
  const skillSourcePath = path.join(skillSourceDir, 'SKILL.md');
  const cursorRuleSourcePath = path.join(REPO_ROOT, '.cursor', 'rules', `${SERVER_NAME}.mdc`);
  const binAbsPath = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');
  const geminiCompanionSkills = GEMINI_COMPANION_SKILLS.map((name) => ({
    name,
    sourceDir: path.join(REPO_ROOT, 'skills', name),
  }));
  if (hosts.includes('antigravity')) {
    const missingCompanions = geminiCompanionSkills
      .filter((item) => !fs.existsSync(path.join(item.sourceDir, 'SKILL.md')))
      .map((item) => item.name);
    if (missingCompanions.length > 0) {
      throw new Error(`Thiếu Gemini companion skill bắt buộc trong skills/: ${missingCompanions.join(', ')}`);
    }
  }

  if (!fs.existsSync(skillSourcePath)) {
    throw new Error(`Không tìm thấy SKILL.md tại ${skillSourcePath}`);
  }
  if (!fs.existsSync(binAbsPath)) {
    throw new Error(`Không tìm thấy CLI entrypoint tại ${binAbsPath}`);
  }
  if (hosts.includes('cursor') && !fs.existsSync(cursorRuleSourcePath)) {
    throw new Error(`Không tìm thấy Cursor rule tại ${cursorRuleSourcePath}`);
  }

  const sources = { skillSourceDir, skillSourcePath, cursorRuleSourcePath, geminiCompanionSkills };
  const plans = hosts.map((h) => buildHostPlan(h, resolvedHome, binAbsPath, sources));
  const results = [];

  for (const plan of plans) {
    if (dryRun) {
      results.push({
        host: plan.host,
        label: plan.label,
        mode: 'dry-run',
        skillKind: plan.skillKind,
        skillDir: plan.skillDir,
        displaySkillDir: plan.displaySkillDir,
        skillFile: plan.skillFile,
        ...(plan.companionSkills?.length
          ? {
              companionSkills: plan.companionSkills.map((c) => ({
                name: c.name,
                skillDir: c.skillDir,
                skillFile: c.skillFile,
                displaySkillDir: c.displaySkillDir,
                status: 'dry-run',
              })),
            }
          : {}),
        mcpConfigPath: plan.mcpConfigPath,
        displayMcpConfig: plan.displayMcpConfig,
        mcpFormat: plan.mcpFormat,
        mcpRootKey: plan.mcpRootKey,
        mcpJsonBlock: plan.mcpJsonBlock,
        ...(plan.tomlBlock ? { tomlBlock: plan.tomlBlock } : {}),
      });
      continue;
    }

    const skillRes = installSkillFile(plan);
    const companionResults = (plan.companionSkills || []).map((c) => installCompanionSkillTree(c));
    const mcpRes = plan.mcpFormat === 'toml'
      ? mergeTomlMcpConfig(plan.mcpConfigPath, plan.tomlBlock)
      : mergeJsonMcpConfig(plan.mcpConfigPath, plan.mcpRootKey, plan.mcpEntry);

    results.push({
      host: plan.host,
      label: plan.label,
      mode: 'applied',
      skillKind: plan.skillKind,
      skillDir: plan.skillDir,
      displaySkillDir: plan.displaySkillDir,
      skillFile: skillRes.skillFile,
      skillStatus: skillRes.status,
      ...(companionResults.length ? { companionSkills: companionResults } : {}),
      mcpConfigPath: mcpRes.configPath,
      displayMcpConfig: plan.displayMcpConfig,
      mcpFormat: plan.mcpFormat,
      mcpRootKey: plan.mcpRootKey,
      mcpStatus: mcpRes.status,
      mcpJsonBlock: plan.mcpJsonBlock,
      ...(plan.tomlBlock ? { tomlBlock: plan.tomlBlock } : {}),
    });
  }

  return {
    ok: true,
    package: SERVER_NAME,
    dryRun: Boolean(dryRun),
    hosts,
    mcpServer: `${binAbsPath} mcp serve`,
    mcpJsonSnippet: {
      mcpServers: {
        [SERVER_NAME]: {
          command: 'node',
          args: [binAbsPath, 'mcp', 'serve'],
        },
      },
    },
    openCodeMcpSnippet: {
      mcp: {
        [SERVER_NAME]: {
          type: 'local',
          command: ['node', binAbsPath, 'mcp', 'serve'],
          enabled: true,
        },
      },
    },
    vscodeMcpSnippet: {
      servers: {
        [SERVER_NAME]: {
          type: 'stdio',
          command: 'node',
          args: [binAbsPath, 'mcp', 'serve'],
        },
      },
    },
    results,
  };
}

export function formatInstallReport(report) {
  const lines = [];
  lines.push('');
  lines.push(
    report.dryRun
      ? `Reels Studio v4.2 — Xem trước cài đặt ${report.hosts.length} Host (--dry-run, CHƯA ghi file nào):`
      : `Reels Studio v4.2 — Đã cài đặt an toàn cho ${report.hosts.length} Host (giữ nguyên cấu hình cũ):`,
  );
  lines.push('');

  for (const item of report.results) {
    const statusTag = report.dryRun
      ? '[DRY-RUN]'
      : `[OK · ${item.skillKind}:${item.skillStatus} · mcp:${item.mcpStatus}]`;
    lines.push(`• ${item.label} ${statusTag}`);
    lines.push(`  - ${item.skillKind === 'rule' ? 'Rule file ' : 'Skill dir '}: ${item.displaySkillDir} (${item.skillFile})`);
    if (Array.isArray(item.companionSkills)) {
      for (const comp of item.companionSkills) {
        lines.push(`  - Gemini skill (${comp.name}): ${comp.displaySkillDir} (${comp.skillFile})`);
      }
    }
    lines.push(`  - MCP config: ${item.displayMcpConfig} (${item.mcpConfigPath})`);
    if (item.tomlBlock) {
      lines.push('  - Khối Codex TOML:');
      for (const l of item.tomlBlock.split('\n')) lines.push(`      ${l}`);
    }
  }

  lines.push('');
  lines.push('1) MCP JSON chuẩn (Claude Code / Antigravity / Cursor / .mcp.json):');
  lines.push(JSON.stringify(report.mcpJsonSnippet, null, 2));
  lines.push('');
  lines.push('2) OpenCode MCP JSON (opencode.json):');
  lines.push(JSON.stringify(report.openCodeMcpSnippet, null, 2));
  lines.push('');
  lines.push('3) VS Code MCP JSON (.vscode/mcp.json):');
  lines.push(JSON.stringify(report.vscodeMcpSnippet, null, 2));
  if (report.dryRun) {
    lines.push('');
    lines.push('Chạy bỏ cờ --dry-run để ghi thật và tự động merge an toàn (không ghi đè server khác).');
  }
  lines.push('');
  return lines.join('\n');
}

function parseCliArgs(argv) {
  let host = 'all';
  let dryRun = false;
  let asJson = false;
  let baseHome = os.homedir();
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--json') {
      asJson = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--host' && i + 1 < argv.length) {
      host = argv[++i];
    } else if (arg.startsWith('--host=')) {
      host = arg.slice('--host='.length);
    } else if (arg === '--base-home' && i + 1 < argv.length) {
      baseHome = argv[++i];
    } else if (arg.startsWith('--base-home=')) {
      baseHome = arg.slice('--base-home='.length);
    }
  }
  return { host, dryRun, asJson, baseHome, help };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log('Usage: node scripts/install-hosts.mjs [--host all|claude|codex|antigravity|cursor|opencode|vscode] [--dry-run] [--json]');
      process.exit(0);
    }
    const report = installHosts(opts);
    if (opts.asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatInstallReport(report));
    }
  } catch (err) {
    console.error(`Lỗi install-hosts: ${err.message}`);
    process.exit(1);
  }
}
