// Reels Studio v3.1 — UI Stage Kit Module (6 Deterministic 1080x970 SaaS/Product UI Components)
// MIT License · Pure Node.js >= 20 ESM
// Zero external npm runtime deps, 100% deterministic window.seek(t), brand default: Reels Studio

import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { REPO_ROOT, VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  atomicWriteFile,
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import {
  assertCssHexColor,
  assertDimensionInt,
  assertDurationValue,
  assertFpsRange,
  assertRegularFileNoSymlink,
  buildMascotSvgMarkup,
  DEFAULT_MASCOT_BRAND,
  safeJsonForScript,
} from './mascot-host.mjs';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function normalizeBrandName(raw) {
  const s = String(raw || '').trim();
  return s || DEFAULT_MASCOT_BRAND;
}

function assertPlainProps(props, label = 'props') {
  if (props === undefined || props === null) return {};
  if (typeof props !== 'object' || Array.isArray(props)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} must be a JSON object`);
  }
  return props;
}

function requireArrayField(arr, label, minLen = 1, maxLen = 20) {
  if (!Array.isArray(arr) || arr.length < minLen || arr.length > maxLen) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `${label} must be an array of ${minLen}..${maxLen} items`,
    );
  }
  return arr;
}

function parsePropsFlag(rawFlag) {
  if (rawFlag === undefined || rawFlag === null) return { props: {}, sourcePath: '' };
  if (typeof rawFlag === 'boolean' || !String(rawFlag).trim()) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--props requires a JSON object string or file path');
  }
  const raw = String(rawFlag).trim();
  if (raw.startsWith('{') || raw.startsWith('[')) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Invalid inline JSON in --props');
    }
    return { props: assertPlainProps(parsed, '--props'), sourcePath: '' };
  }
  const { abs } = assertRegularFileNoSymlink(raw, 'Props JSON');
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in --props file: ${raw}`);
  }
  return { props: assertPlainProps(parsed, '--props'), sourcePath: abs };
}

export function buildFontFaceCss(fontsDir = '') {
  if (!fontsDir) return '';
  const abs = path.resolve(String(fontsDir));
  let dirStat;
  try {
    dirStat = fs.lstatSync(abs);
  } catch {
    return '';
  }
  if (dirStat.isSymbolicLink()) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Symlink fonts directory rejected: ${fontsDir}`,
    );
  }
  if (!dirStat.isDirectory()) return '';

  const rules = [];
  const mapping = [
    ['BeVietnamPro-400.ttf', 'Be Vietnam Pro', 400],
    ['BeVietnamPro-600.ttf', 'Be Vietnam Pro', 600],
    ['BeVietnamPro-700.ttf', 'Be Vietnam Pro', 700],
    ['BeVietnamPro-800.ttf', 'Be Vietnam Pro', 800],
    ['JetBrainsMono-500.ttf', 'JetBrains Mono', 500],
    ['JetBrainsMono-700.ttf', 'JetBrains Mono', 700],
  ];
  for (const [file, family, weight] of mapping) {
    const full = path.join(abs, file);
    let st;
    try {
      st = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (st.isSymbolicLink()) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Symlink font file rejected: ${full}`,
      );
    }
    ensureContainedNonSymlink(full, abs);
    if (!st.isFile()) continue;
    const b64 = fs.readFileSync(full).toString('base64');
    rules.push(
      `@font-face { font-family: "${family}"; src: url("data:font/ttf;base64,${b64}") format("truetype"); font-weight: ${weight}; font-style: normal; font-display: block; }`,
    );
  }
  return rules.join('\n');
}

export const SHARED_STAGE_CSS = `
  :root {
    --stage-bg: #0F1214;
    --win-bg: #11161A;
    --chrome-bg: #171D23;
    --card-bg: #141A20;
    --amber: #E85A2A;
    --amber-btn: #D24319;
    --lime: #C7F464;
    --lime-ink: #0D1113;
    --crimson: #C92A3E;
    --sky: #7DD3FC;
    --ink: #FFFFFF;
    --ink-soft: #E2E8F0;
    --ink-mute: #A1ACB8;
  }
  .mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace; }
  .stage-shell {
    position: relative;
    width: 1080px;
    height: 970px;
    background: var(--stage-bg);
    overflow: hidden;
    font-family: "Be Vietnam Pro", "SF Pro Display", -apple-system, Helvetica Neue, Arial, sans-serif;
    color: var(--ink);
  }
  .stage-grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(to right, rgba(255,255,255,0.036) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(255,255,255,0.036) 1px, transparent 1px);
    background-size: 48px 48px;
    pointer-events: none;
  }
  .stage-vignette {
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 48%, rgba(199,244,100,0.04) 0%, rgba(15,18,20,0) 52%, rgba(8,10,12,0.72) 100%);
    pointer-events: none;
  }
  .stage-scene {
    position: absolute;
    inset: 0;
    padding: 34px 64px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  .mac-win {
    position: relative;
    width: 936px;
    background: var(--win-bg);
    border: 1.5px solid rgba(255,255,255,0.14);
    border-radius: 18px;
    box-shadow: 0 28px 70px rgba(0,0,0,0.65);
    overflow: hidden;
  }
  .mac-bar {
    height: 46px;
    background: var(--chrome-bg);
    border-bottom: 1px solid rgba(255,255,255,0.09);
    padding: 0 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .mac-dots { display: flex; gap: 9px; align-items: center; }
  .mac-dot { width: 13px; height: 13px; border-radius: 999px; }
  .mac-title { font-size: 18px; font-weight: 500; color: var(--ink-mute); letter-spacing: 0.01em; }
  .mac-spacer { width: 54px; }
  .ui-cursor {
    position: absolute;
    width: 44px;
    height: 44px;
    pointer-events: none;
    z-index: 40;
  }
`;

function macWindowHeader(title) {
  return `<div class="mac-bar">
    <div class="mac-dots">
      <span class="mac-dot" style="background:#FF5F56"></span>
      <span class="mac-dot" style="background:#FFBD2E"></span>
      <span class="mac-dot" style="background:#27C93F"></span>
    </div>
    <div class="mac-title mono">${escapeHtml(title)}</div>
    <div class="mac-spacer"></div>
  </div>`;
}

function cursorSvg() {
  return `<svg viewBox="0 0 44 44" fill="none">
    <path d="M10 6 L10 34 L17.5 27 L23 38 L27.5 35.8 L22 25 L32 25 Z" fill="#FFFFFF" stroke="#0D0C0B" stroke-width="2.5" stroke-linejoin="round"/>
  </svg>`;
}

export const UI_STAGE_COMPONENTS = Object.freeze([
  {
    id: 'terminal-typing',
    name_vi: 'Cửa sổ macOS Dark Terminal gõ lệnh + huy hiệu ACTIVE',
    category: 'hook',
    default_duration: 5.5,
    default_props: {
      title: 'reels-agent · guard-cli',
      command: 'reels-agent --guard strict-catalog',
      logLine: '[guard] loaded 3 catalog rules · 0 hallucinated price allowed',
      badgeLabel: 'ACTIVE',
      badgeSub: 'Catalog Guard Ready',
    },
    render(props, pfx) {
      const p = { ...this.default_props, ...assertPlainProps(props, 'terminal-typing.props') };
      if (typeof p.command !== 'string') {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'terminal-typing.command must be a string');
      }
      const html = `
      <div class="stage-scene" id="${pfx}-root" style="justify-content:flex-start;padding-top:50px;gap:34px;">
        <div style="position:relative;width:300px;height:300px;display:grid;place-items:center;" id="${pfx}-hero">
          <div style="position:absolute;inset:-18px;border-radius:999px;background:radial-gradient(circle, rgba(199,244,100,0.28) 0%, rgba(199,244,100,0.05) 48%, rgba(199,244,100,0) 74%);"></div>
          <svg width="280" height="280" viewBox="0 0 320 320" fill="none">
            <g id="${pfx}-orbit">
              <circle cx="160" cy="160" r="134" stroke="rgba(199,244,100,0.28)" stroke-width="2" stroke-dasharray="10 10" />
              <circle cx="160" cy="26" r="7" fill="#C7F464" />
              <circle cx="294" cy="160" r="5" fill="#E85A2A" />
            </g>
            <path d="M160 44 L248 80 V156 C248 214 210 258 160 278 C110 258 72 214 72 156 V80 Z" fill="#13191F" stroke="#C7F464" stroke-width="4"/>
            <path d="M126 162 L150 186 L198 134" stroke="#C7F464" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <div class="mac-win" id="${pfx}-win" style="width:900px;">
          ${macWindowHeader(p.title)}
          <div style="padding:28px 32px 30px;display:flex;flex-direction:column;gap:18px;">
            <div style="display:flex;align-items:center;gap:14px;font-size:26px;font-weight:700;color:#FFFFFF;min-height:38px;">
              <span style="width:12px;height:12px;border-radius:999px;background:#C7F464;flex-shrink:0;"></span>
              <span class="mono" id="${pfx}-cmd"></span><span id="${pfx}-caret" style="display:inline-block;width:13px;height:28px;background:#C7F464;border-radius:2px;"></span>
            </div>
            <div class="mono" id="${pfx}-log" style="font-size:21px;color:#E2E8F0;padding-left:26px;opacity:0;">${escapeHtml(p.logLine)}</div>
            <div id="${pfx}-status" style="display:flex;align-items:center;justify-content:space-between;padding:15px 22px;border-radius:12px;background:#142112;border:1.5px solid #C7F464;opacity:0;">
              <div style="font-size:22px;font-weight:700;color:#FFFFFF;">${escapeHtml(p.badgeSub)}</div>
              <div class="mono" style="font-size:20px;font-weight:800;color:#0D1113;background:#C7F464;padding:6px 16px;border-radius:999px;">${escapeHtml(p.badgeLabel)}</div>
            </div>
          </div>
        </div>
      </div>`;

      const seekFn = `
        (function(localT, dur) {
          var cmd = ${safeJsonForScript(p.command)};
          var orbitEl = document.getElementById('${pfx}-orbit');
          var cmdEl = document.getElementById('${pfx}-cmd');
          var caretEl = document.getElementById('${pfx}-caret');
          var logEl = document.getElementById('${pfx}-log');
          var statusEl = document.getElementById('${pfx}-status');
          if (!cmdEl) return;
          var pType = Math.max(0, Math.min(1, (localT - 0.25) / Math.min(1.8, dur * 0.42)));
          cmdEl.textContent = cmd.slice(0, Math.round(pType * cmd.length));
          if (caretEl) caretEl.style.opacity = Math.floor(localT * 2.5) % 2 === 0 ? '1' : '0.2';
          if (orbitEl) orbitEl.setAttribute('transform', 'rotate(' + (localT * 28).toFixed(2) + ' 160 160)');
          var pLog = Math.max(0, Math.min(1, (localT - dur * 0.42) / 0.35));
          if (logEl) {
            logEl.style.opacity = pLog.toFixed(3);
            logEl.style.transform = 'translateX(' + ((1 - pLog) * -14).toFixed(1) + 'px)';
          }
          var pSt = Math.max(0, Math.min(1, (localT - dur * 0.56) / 0.35));
          if (statusEl) {
            statusEl.style.opacity = pSt.toFixed(3);
            statusEl.style.transform = 'translateY(' + ((1 - pSt) * 14).toFixed(1) + 'px)';
          }
        })(localT, dur);
      `;
      return {
        html,
        css: '',
        seekFn,
        uiEvents(startSec, durSec) {
          return [
            { type: 'ui-keystroke', t: Number((startSec + 0.35).toFixed(3)), gain_db: -18 },
            { type: 'ui-keystroke', t: Number((startSec + 0.70).toFixed(3)), gain_db: -18 },
            { type: 'ui-keystroke', t: Number((startSec + 1.05).toFixed(3)), gain_db: -18 },
            { type: 'ui-badge-unlock', t: Number((startSec + durSec * 0.56).toFixed(3)), gain_db: -14 },
          ];
        },
      };
    },
  },
  {
    id: 'data-table-lock',
    name_vi: 'Bảng dữ liệu 6 cột + scanline + reticle khóa dòng',
    category: 'proof',
    default_duration: 6.5,
    default_props: {
      title: 'catalog-lock.json · 6 Cột Bắt Buộc',
      steps: ['01 · KHÓA DỮ LIỆU', '02 · QUÉT HỘP THƯ', '03 · BẤM DUYỆT'],
      // Neutral illustrative sample rows (zero internal pricing/catalog leakage)
      rows: [
        { sku: 'SP-01', name: 'Gói Cơ Bản', price: '490.000đ', stock: 'Còn 24', status: 'Đang mở', rule: 'Không tự giảm' },
        { sku: 'SP-02', name: 'Gói Nâng Cao', price: '1.290.000đ', stock: 'Còn 12', status: 'Đang mở', rule: 'Không tự giảm' },
        { sku: 'SP-03', name: 'Gói Doanh Nghiệp', price: '3.490.000đ', stock: 'Còn 5', status: 'Giới hạn', rule: 'Chuyển chuyên viên' },
      ],
      ruleTitle: '3 ĐIỀU CẤM BỊA KHI TRẢ LỜI KHÁCH',
      chips: ['Cấm tự giảm giá', 'Cấm hứa hẹn lố', 'Cấm đoán tồn kho'],
    },
    render(props, pfx) {
      const p = { ...this.default_props, ...assertPlainProps(props, 'data-table-lock.props') };
      const steps = requireArrayField(p.steps, 'data-table-lock.steps', 1, 6);
      const rows = requireArrayField(p.rows, 'data-table-lock.rows', 1, 10);
      const chips = requireArrayField(p.chips, 'data-table-lock.chips', 0, 8);
      const colGrid = '84px 190px 148px 106px 118px 1fr';
      const rowsHtml = rows
        .map((r, i) => {
          if (!r || typeof r !== 'object' || Array.isArray(r)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `data-table-lock.rows[${i}] must be an object`);
          }
          const stLabel = r.status !== undefined && r.status !== null && String(r.status).trim() !== ''
            ? String(r.status)
            : (i === 0 ? 'Đang khóa' : 'Đang mở');
          return `
          <div style="display:grid;grid-template-columns:${colGrid};column-gap:10px;align-items:center;padding:16px 18px;border-bottom:1px solid rgba(255,255,255,0.08);font-size:19px;background:${i === 0 ? 'rgba(199,244,100,0.06)' : 'transparent'};">
            <span class="mono" style="color:#7DD3FC;font-weight:700;">${escapeHtml(r.sku)}</span>
            <span style="font-weight:700;color:#FFFFFF;">${escapeHtml(r.name)}</span>
            <span class="mono" style="font-weight:800;color:#C7F464;">${escapeHtml(r.price)}</span>
            <span style="color:#E2E8F0;">${escapeHtml(r.stock)}</span>
            <span class="mono" style="font-size:15px;font-weight:700;color:${i === 0 ? '#C7F464' : '#7DD3FC'};">${escapeHtml(stLabel)}</span>
            <span class="mono" style="font-size:16px;color:#A1ACB8;">${escapeHtml(r.rule)}</span>
          </div>`;
        })
        .join('');
      const chipsHtml = chips
        .map((c, i) => `<span id="${pfx}-chip-${i}" style="font-size:19px;font-weight:700;padding:8px 16px;border-radius:999px;background:#271516;border:1.5px solid #C92A3E;color:#FFFFFF;opacity:0;">✕ ${escapeHtml(c)}</span>`)
        .join('');

      const html = `
      <div class="stage-scene" id="${pfx}-root" style="justify-content:flex-start;padding-top:42px;gap:22px;">
        <div style="width:936px;display:flex;gap:14px;" id="${pfx}-stepper">
          ${steps.map((s, idx) => `<div style="flex:1;padding:12px 16px;border-radius:10px;background:${idx === 0 ? '#182414' : '#141A20'};border:1.5px solid ${idx === 0 ? '#C7F464' : 'rgba(255,255,255,0.12)'};font-size:18px;font-weight:800;color:${idx === 0 ? '#C7F464' : '#A1ACB8'};text-align:center;">${escapeHtml(s)}</div>`).join('')}
        </div>
        <div class="mac-win" style="width:936px;">
          ${macWindowHeader(p.title)}
          <div style="position:relative;padding:12px 18px 18px;">
            <div style="display:grid;grid-template-columns:${colGrid};column-gap:10px;padding:10px 18px;font-size:14px;font-weight:700;color:#A1ACB8;text-transform:uppercase;border-bottom:1px solid rgba(255,255,255,0.12);">
              <span>MÃ SP</span><span>TÊN GÓI</span><span>NIÊM YẾT</span><span>TỒN KHO</span><span>TRẠNG THÁI</span><span>QUY TẮC</span>
            </div>
            ${rowsHtml}
            <div id="${pfx}-scan" style="position:absolute;left:18px;right:18px;top:52px;height:4px;background:linear-gradient(90deg, transparent, #C7F464, transparent);box-shadow:0 0 18px #C7F464;opacity:0;"></div>
            <div id="${pfx}-reticle" style="position:absolute;left:22px;right:22px;top:56px;height:66px;border:2.5px solid #C7F464;border-radius:12px;box-shadow:0 0 28px rgba(199,244,100,0.22);pointer-events:none;opacity:0;">
              <span class="mono" style="position:absolute;right:14px;top:-14px;background:#C7F464;color:#0D1113;font-size:15px;font-weight:800;padding:2px 10px;border-radius:6px;">LOCKED</span>
            </div>
          </div>
        </div>
        <div id="${pfx}-rulebar" style="width:936px;background:#171412;border:2px solid #E85A2A;border-radius:14px;padding:18px 24px;display:flex;flex-direction:column;gap:14px;opacity:0;">
          <div style="font-size:21px;font-weight:800;color:#E85A2A;">${escapeHtml(p.ruleTitle)}</div>
          <div style="display:flex;gap:14px;flex-wrap:wrap;">${chipsHtml}</div>
        </div>
      </div>`;

      const seekFn = `
        (function(localT, dur) {
          var scan = document.getElementById('${pfx}-scan');
          var ret = document.getElementById('${pfx}-reticle');
          var rulebar = document.getElementById('${pfx}-rulebar');
          if (!scan || !ret) return;
          var sStart = 0.35;
          var sDur = Math.min(1.3, dur * 0.28);
          if (localT >= sStart && localT <= sStart + sDur) {
            var sp = (localT - sStart) / sDur;
            scan.style.opacity = '0.95';
            scan.style.transform = 'translateY(' + (sp * 195).toFixed(1) + 'px)';
          } else {
            scan.style.opacity = '0';
          }
          var pLock = Math.max(0, Math.min(1, (localT - (sStart + sDur)) / 0.3));
          ret.style.opacity = pLock.toFixed(3);
          ret.style.transform = 'scale(' + (1.04 - 0.04 * pLock).toFixed(4) + ')';
          if (rulebar) {
            var pBar = Math.max(0, Math.min(1, (localT - dur * 0.50) / 0.3));
            rulebar.style.opacity = pBar.toFixed(3);
            rulebar.style.transform = 'translateY(' + ((1 - pBar) * 16).toFixed(1) + 'px)';
          }
          for (var i = 0; i < 3; i++) {
            var ch = document.getElementById('${pfx}-chip-' + i);
            if (!ch) continue;
            var cp = Math.max(0, Math.min(1, (localT - (dur * 0.56 + i * 0.25)) / 0.25));
            ch.style.opacity = cp.toFixed(3);
            ch.style.transform = 'translateY(' + ((1 - cp) * 10).toFixed(1) + 'px)';
          }
        })(localT, dur);
      `;
      return {
        html,
        css: '',
        seekFn,
        uiEvents(startSec, durSec) {
          return [
            { type: 'ui-scan-sweep', t: Number((startSec + 0.35).toFixed(3)), gain_db: -16 },
            { type: 'ui-reticle-lock', t: Number((startSec + 0.35 + Math.min(1.3, durSec * 0.28)).toFixed(3)), gain_db: -13 },
            { type: 'ui-pop', t: Number((startSec + durSec * 0.56).toFixed(3)), gain_db: -15 },
          ];
        },
      };
    },
  },
  {
    id: 'inbox-reticle',
    name_vi: 'Hộp thư phân loại tin nhắn 1 of 3 + reticle neon',
    category: 'triage',
    default_duration: 6.5,
    default_props: {
      title: 'inbox-triage · Phân loại tự động',
      items: [
        { sender: 'Khách A · Minh', msg: 'Mình chốt gói nâng cao, gửi mình hướng dẫn nhé!', tag: '★ Muốn chốt', tagBg: '#172814', tagCol: '#C7F464', tagBorder: '#C7F464' },
        { sender: 'Khách B · Lan', msg: 'Gói cơ bản dùng được mấy thiết bị vậy bạn?', tag: 'Hỏi thông tin', tagBg: '#162230', tagCol: '#7DD3FC', tagBorder: '#7DD3FC' },
        { sender: 'Tin nhắn nhầm', msg: 'Xin lỗi mình nhắn nhầm số.', tag: 'Bỏ qua ✓', tagBg: '#2B1218', tagCol: '#FFFFFF', tagBorder: '#C92A3E' },
      ],
    },
    render(props, pfx) {
      const p = { ...this.default_props, ...assertPlainProps(props, 'inbox-reticle.props') };
      const items = requireArrayField(p.items, 'inbox-reticle.items', 1, 6);
      const rows = items
        .map((it, i) => {
          if (!it || typeof it !== 'object' || Array.isArray(it)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `inbox-reticle.items[${i}] must be an object`);
          }
          const tagBg = assertCssHexColor(it.tagBg ?? '#172814', `inbox-reticle.items[${i}].tagBg`);
          const tagCol = assertCssHexColor(it.tagCol ?? '#C7F464', `inbox-reticle.items[${i}].tagCol`);
          const tagBorder = assertCssHexColor(it.tagBorder ?? '#C7F464', `inbox-reticle.items[${i}].tagBorder`);
          return `
          <div id="${pfx}-row-${i}" style="height:152px;margin-bottom:20px;padding:22px 26px;border-radius:14px;background:#151B22;border:1.5px solid rgba(255,255,255,0.1);display:flex;align-items:center;justify-content:space-between;gap:18px;position:relative;">
            <div style="display:flex;flex-direction:column;gap:8px;max-width:600px;">
              <div style="font-size:21px;font-weight:800;color:#FFFFFF;">${escapeHtml(it.sender)}</div>
              <div style="font-size:22px;color:#E2E8F0;">${escapeHtml(it.msg)}</div>
            </div>
            <div style="font-size:20px;font-weight:800;padding:10px 20px;border-radius:999px;background:${tagBg};color:${tagCol};border:1.5px solid ${tagBorder};white-space:nowrap;">${escapeHtml(it.tag)}</div>
            ${i === 2 ? `<div id="${pfx}-strike" style="position:absolute;left:24px;right:24px;top:50%;height:4px;background:#C92A3E;transform-origin:left center;transform:scaleX(0);"></div>` : ''}
          </div>`;
        })
        .join('');

      const html = `
      <div class="stage-scene" id="${pfx}-root">
        <div class="mac-win" style="width:936px;">
          ${macWindowHeader(p.title)}
          <div style="position:relative;padding:26px 26px 10px;">
            ${rows}
            <div id="${pfx}-reticle" style="position:absolute;left:18px;right:18px;top:18px;height:168px;border:3px solid #C7F464;border-radius:18px;box-shadow:0 0 32px rgba(199,244,100,0.22);pointer-events:none;opacity:0;">
              <span id="${pfx}-badge" class="mono" style="position:absolute;right:18px;top:-16px;background:#C7F464;color:#0D1113;font-size:17px;font-weight:800;padding:4px 14px;border-radius:999px;">1 of 3</span>
            </div>
          </div>
        </div>
      </div>`;

      const seekFn = `
        (function(localT, dur) {
          var ret = document.getElementById('${pfx}-reticle');
          var badge = document.getElementById('${pfx}-badge');
          var strike = document.getElementById('${pfx}-strike');
          var row2 = document.getElementById('${pfx}-row-2');
          if (!ret || !badge) return;
          for (var i = 0; i < 3; i++) {
            var r = document.getElementById('${pfx}-row-' + i);
            if (!r) continue;
            var rp = Math.max(0, Math.min(1, (localT - (0.1 + i * 0.14)) / 0.28));
            r.style.opacity = i === 2 && localT > dur * 0.72 ? '0.68' : rp.toFixed(3);
          }
          var t1 = dur * 0.18;
          var t2 = dur * 0.45;
          var t3 = dur * 0.70;
          if (localT < t1) {
            ret.style.opacity = Math.max(0, Math.min(1, localT / t1)).toFixed(3);
            ret.style.transform = 'translateY(0px)';
            badge.textContent = '1 of 3';
          } else if (localT < t2) {
            ret.style.opacity = '1';
            var p12 = Math.max(0, Math.min(1, (localT - (t2 - 0.35)) / 0.35));
            ret.style.transform = 'translateY(' + (p12 * 172).toFixed(1) + 'px)';
            badge.textContent = p12 > 0.5 ? '2 of 3' : '1 of 3';
          } else {
            ret.style.opacity = '1';
            var p23 = Math.max(0, Math.min(1, (localT - (t3 - 0.35)) / 0.35));
            ret.style.transform = 'translateY(' + (172 + p23 * 172).toFixed(1) + 'px)';
            badge.textContent = p23 > 0.5 ? '3 of 3' : '2 of 3';
          }
          if (strike) {
            var sp = Math.max(0, Math.min(1, (localT - (t3 + 0.12)) / 0.32));
            strike.style.transform = 'scaleX(' + sp.toFixed(3) + ')';
          }
          if (row2 && localT < dur * 0.72) {
            row2.style.opacity = Math.max(0, Math.min(1, (localT - 0.38) / 0.28)).toFixed(3);
          }
        })(localT, dur);
      `;
      return {
        html,
        css: '',
        seekFn,
        uiEvents(startSec, durSec) {
          return [
            { type: 'ui-reticle-lock', t: Number((startSec + durSec * 0.18).toFixed(3)), gain_db: -14 },
            { type: 'ui-reticle-lock', t: Number((startSec + durSec * 0.45).toFixed(3)), gain_db: -14 },
            { type: 'ui-error-thud', t: Number((startSec + durSec * 0.72).toFixed(3)), gain_db: -14 },
          ];
        },
      };
    },
  },
  {
    id: 'approval-click',
    name_vi: 'AI nháp sẵn + con trỏ trượt vào bấm nút duyệt có ripple',
    category: 'human-in-the-loop',
    default_duration: 6.0,
    default_props: {
      title: 'human-approval · Chủ kênh bấm duyệt cuối',
      customerText: 'Khách: "Cho mình xem thông tin gói Nâng Cao với ạ"',
      draftText: 'Dạ gói Nâng Cao niêm yết 1.290.000đ, hiện còn 12 suất kích hoạt ngay ạ.',
      refLabel: 'Nguồn: catalog-lock.json #SP-02',
      principleTitle: 'AI làm 90% · Bạn bấm nút cuối',
    },
    render(props, pfx) {
      const p = { ...this.default_props, ...assertPlainProps(props, 'approval-click.props') };
      for (const k of ['title', 'customerText', 'draftText', 'refLabel', 'principleTitle']) {
        if (typeof p[k] !== 'string') {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `approval-click.${k} must be a string`);
        }
      }
      const html = `
      <div class="stage-scene" id="${pfx}-root" style="gap:24px;">
        <div class="mac-win" style="width:936px;">
          ${macWindowHeader(p.title)}
          <div style="padding:26px 28px;display:flex;flex-direction:column;gap:20px;">
            <div style="padding:18px 24px;border-radius:14px;background:#161D24;border:1px solid rgba(255,255,255,0.1);font-size:22px;color:#E2E8F0;">${escapeHtml(p.customerText)}</div>
            <div style="position:relative;padding:24px 26px;border-radius:16px;background:#131C15;border:2px solid rgba(199,244,100,0.45);display:flex;flex-direction:column;gap:18px;">
              <div style="display:flex;align-items:center;justify-content:space-between;">
                <span class="mono" style="font-size:19px;font-weight:700;color:#C7F464;">AI DRAFT · KHỚP DỮ LIỆU GỐC</span>
                <span id="${pfx}-pill" style="font-size:18px;font-weight:800;padding:6px 14px;border-radius:8px;background:#232C22;color:#C7F464;border:1px solid rgba(199,244,100,0.45);">CHỜ DUYỆT</span>
              </div>
              <div style="font-size:25px;font-weight:600;color:#FFFFFF;line-height:1.45;background:#0D1215;border:1px solid rgba(255,255,255,0.1);border-radius:12px;padding:18px 22px;">${escapeHtml(p.draftText)}</div>
              <div style="display:flex;align-items:center;justify-content:space-between;padding-top:4px;">
                <span class="mono" style="font-size:18px;color:#A1ACB8;">${escapeHtml(p.refLabel)}</span>
                <div style="position:relative;display:inline-block;">
                  <button id="${pfx}-btn" style="background:#C7F464;color:#0D1113;font-size:24px;font-weight:800;padding:14px 32px;border-radius:12px;border:none;">Duyệt gửi</button>
                  <div id="${pfx}-ripple" style="position:absolute;inset:-8px;border-radius:18px;border:3px solid #C7F464;opacity:0;pointer-events:none;"></div>
                  <div class="ui-cursor" id="${pfx}-cursor" style="left:60px;top:24px;opacity:0;">${cursorSvg()}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div style="width:936px;background:#171412;border:2px solid #E85A2A;border-radius:14px;padding:18px 28px;display:flex;align-items:center;justify-content:space-between;">
          <span style="font-size:27px;font-weight:800;color:#FFFFFF;">${escapeHtml(p.principleTitle)}</span>
          <span class="mono" style="font-size:19px;font-weight:700;color:#E85A2A;">HUMAN-IN-THE-LOOP</span>
        </div>
      </div>`;

      const seekFn = `
        (function(localT, dur) {
          var cursor = document.getElementById('${pfx}-cursor');
          var btn = document.getElementById('${pfx}-btn');
          var pill = document.getElementById('${pfx}-pill');
          var ripple = document.getElementById('${pfx}-ripple');
          if (!cursor || !btn || !pill) return;
          var tClick = dur * 0.62;
          var tMove0 = Math.max(0.2, tClick - 0.85);
          if (localT < tMove0) {
            cursor.style.opacity = '0';
          } else if (localT < tClick) {
            var mp = (localT - tMove0) / (tClick - tMove0);
            var ease = 1 - Math.pow(1 - mp, 3);
            cursor.style.opacity = Math.min(1, mp * 2.5).toFixed(3);
            cursor.style.transform = 'translate(' + ((1 - ease) * 90).toFixed(1) + 'px,' + ((1 - ease) * 60).toFixed(1) + 'px) scale(1)';
          } else {
            var after = localT - tClick;
            var pressScale = after < 0.14 ? (1 - 0.14 * Math.sin((after / 0.14) * Math.PI)) : 1;
            cursor.style.opacity = after < 0.45 ? '1' : '0.72';
            cursor.style.transform = 'translate(' + (18 + Math.min(1, after / 0.35) * 44).toFixed(1) + 'px,' + (16 + Math.min(1, after / 0.35) * 24).toFixed(1) + 'px) scale(' + pressScale.toFixed(3) + ')';
            btn.style.transform = 'scale(' + pressScale.toFixed(3) + ')';
          }
          var approved = localT >= tClick + 0.06;
          if (approved) {
            pill.textContent = '✓ Đã gửi đúng giá gốc';
            pill.style.background = '#183316';
            pill.style.borderColor = '#C7F464';
            btn.textContent = 'Đã gửi ✓';
            btn.style.background = '#1D2C1B';
            btn.style.color = '#C7F464';
            btn.style.border = '2px solid #C7F464';
          } else {
            pill.textContent = 'CHỜ DUYỆT';
            pill.style.background = '#232C22';
            pill.style.borderColor = 'rgba(199,244,100,0.45)';
            btn.textContent = 'Duyệt gửi';
            btn.style.background = '#C7F464';
            btn.style.color = '#0D1113';
            btn.style.border = 'none';
          }
          if (ripple) {
            var rp = (localT - (tClick + 0.05)) / 0.48;
            if (rp >= 0 && rp <= 1) {
              ripple.style.opacity = (0.9 * (1 - rp)).toFixed(3);
              ripple.style.transform = 'scale(' + (0.94 + 0.40 * rp).toFixed(3) + ')';
            } else {
              ripple.style.opacity = '0';
            }
          }
        })(localT, dur);
      `;
      return {
        html,
        css: '',
        seekFn,
        uiEvents(startSec, durSec) {
          const tc = startSec + durSec * 0.62;
          return [
            { type: 'ui-click', t: Number(tc.toFixed(3)), gain_db: -13 },
            { type: 'ui-success-bell', t: Number((tc + 0.08).toFixed(3)), gain_db: -14 },
          ];
        },
      };
    },
  },
  {
    id: 'orbital-timer',
    name_vi: 'Vòng đếm quỹ đạo neon + log scheduler 4 nhịp',
    category: 'automation',
    default_duration: 5.5,
    default_props: {
      title: 'follow-up-scheduler · 4 Nhịp Tự Động',
      centerBig: '4 NHỊP',
      centerSub: 'TỰ ĐỘNG NHẮC LỊCH',
      centerPill: 'ZERO-TOUCH LOOP',
      nodes: ['3 ngày', '7 ngày', '14 ngày', '30 ngày'],
      logs: [
        'T+03d · Nhắc kiểm tra nhu cầu',
        'T+07d · Gửi case thực tế',
        'T+14d · Mời trải nghiệm mẫu',
        'T+30d · Tổng kết & làm mới',
      ],
    },
    render(props, pfx) {
      const p = { ...this.default_props, ...assertPlainProps(props, 'orbital-timer.props') };
      const nodes = requireArrayField(p.nodes, 'orbital-timer.nodes', 4, 4);
      const logs = requireArrayField(p.logs, 'orbital-timer.logs', 1, 8);
      const html = `
      <div class="stage-scene" id="${pfx}-root" style="justify-content:flex-start;padding-top:28px;gap:22px;">
        <div style="position:relative;width:520px;height:490px;display:grid;place-items:center;">
          <svg width="480" height="480" viewBox="0 0 490 490" fill="none">
            <circle cx="245" cy="245" r="176" stroke="rgba(255,255,255,0.12)" stroke-width="10" />
            <circle id="${pfx}-arc" cx="245" cy="245" r="176" stroke="#C7F464" stroke-width="10" stroke-linecap="butt" stroke-dasharray="1106" stroke-dashoffset="1106" transform="rotate(-90 245 245)" />
            <g id="${pfx}-orb" transform="translate(245 69)">
              <circle cx="0" cy="0" r="13" fill="#E85A2A" stroke="#FFFFFF" stroke-width="3" />
            </g>
          </svg>
          <div style="position:absolute;display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;">
            <div style="font-size:52px;font-weight:800;color:#C7F464;line-height:1;">${escapeHtml(p.centerBig)}</div>
            <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:0.04em;">${escapeHtml(p.centerSub)}</div>
            <div class="mono" style="margin-top:6px;font-size:15px;font-weight:700;color:#0D1113;background:#C7F464;padding:4px 12px;border-radius:999px;">${escapeHtml(p.centerPill)}</div>
          </div>
          <div id="${pfx}-n0" style="position:absolute;top:-2px;left:192px;padding:10px 18px;border-radius:12px;background:#141A20;border:2px solid #3C4856;font-size:21px;font-weight:800;color:#A1ACB8;">${escapeHtml(nodes[0])}</div>
          <div id="${pfx}-n1" style="position:absolute;top:220px;right:-66px;padding:10px 18px;border-radius:12px;background:#141A20;border:2px solid #3C4856;font-size:21px;font-weight:800;color:#A1ACB8;">${escapeHtml(nodes[1])}</div>
          <div id="${pfx}-n2" style="position:absolute;bottom:-2px;left:184px;padding:10px 18px;border-radius:12px;background:#141A20;border:2px solid #3C4856;font-size:21px;font-weight:800;color:#A1ACB8;">${escapeHtml(nodes[2])}</div>
          <div id="${pfx}-n3" style="position:absolute;top:220px;left:-68px;padding:10px 18px;border-radius:12px;background:#141A20;border:2px solid #3C4856;font-size:21px;font-weight:800;color:#A1ACB8;">${escapeHtml(nodes[3])}</div>
        </div>
        <div class="mac-win" style="width:880px;">
          ${macWindowHeader(p.title)}
          <div style="padding:16px 22px 18px;display:grid;grid-template-columns:1fr 1fr;gap:12px 22px;">
            ${logs.map((l, i) => `<div id="${pfx}-l${i}" class="mono" style="font-size:18px;font-weight:600;color:#E2E8F0;padding:10px 14px;border-radius:10px;background:#161D24;border:1px solid rgba(255,255,255,0.08);opacity:0;">${escapeHtml(l)}</div>`).join('')}
          </div>
        </div>
      </div>`;

      const seekFn = `
        (function(localT, dur) {
          var arc = document.getElementById('${pfx}-arc');
          var orb = document.getElementById('${pfx}-orb');
          if (!arc || !orb) return;
          var p = Math.max(0, Math.min(1, (localT - 0.2) / Math.max(1.2, dur - 0.7)));
          arc.setAttribute('stroke-dashoffset', (1106 * (1 - p)).toFixed(2));
          var rad = -Math.PI / 2 + p * Math.PI * 2;
          var ox = 245 + 176 * Math.cos(rad);
          var oy = 245 + 176 * Math.sin(rad);
          orb.setAttribute('transform', 'translate(' + ox.toFixed(2) + ' ' + oy.toFixed(2) + ')');
          for (var i = 0; i < 4; i++) {
            var thresh = i * 0.23;
            var active = p >= thresh;
            var nEl = document.getElementById('${pfx}-n' + i);
            var lEl = document.getElementById('${pfx}-l' + i);
            if (nEl) {
              nEl.style.borderColor = active ? '#C7F464' : '#3C4856';
              nEl.style.backgroundColor = active ? '#172614' : '#141A20';
              nEl.style.color = active ? '#C7F464' : '#A1ACB8';
            }
            if (lEl) {
              var lp = Math.max(0, Math.min(1, (p - thresh) / 0.08));
              lEl.style.opacity = active ? lp.toFixed(3) : '0';
            }
          }
        })(localT, dur);
      `;
      return {
        html,
        css: '',
        seekFn,
        uiEvents(startSec, durSec) {
          const span = Math.max(1.2, durSec - 0.7);
          return [0, 0.23, 0.46, 0.69].map((f) => ({
            type: 'ui-countdown-beep',
            t: Number((startSec + 0.2 + span * f).toFixed(3)),
            gain_db: -16,
          }));
        },
      };
    },
  },
  {
    id: 'cta-save-follow',
    name_vi: 'CTA End-card Lưu lại -> Đã lưu & Theo dõi kênh -> Đang theo dõi ✓',
    category: 'cta',
    default_duration: 4.5,
    default_props: {
      brand: DEFAULT_MASCOT_BRAND,
      handle: 'reelsstudio',
      subtitle: 'AI Automation & Video Engine',
      resourceUrl: 'agentsea.vn/blog',
      resourceVisibility: 'Công khai',
      resourceBadge: '✓ Miễn phí',
      resourceDesc: 'Trọn bộ checklist khóa cứng agent bán hàng và template workflow không bịa giá.',
      resourceFooter: ['Open-Source MIT', 'Hướng dẫn 3 bước', 'Cập nhật hàng ngày'],
    },
    render(props, pfx) {
      const p = { ...this.default_props, ...assertPlainProps(props, 'cta-save-follow.props') };
      const footer = p.resourceFooter === undefined
        ? []
        : requireArrayField(p.resourceFooter, 'cta-save-follow.resourceFooter', 0, 6);
      const brand = normalizeBrandName(p.brand);
      const handle = String(p.handle || brand.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'reelsstudio');
      const avatarSvg = buildMascotSvgMarkup({
        brand,
        accent: '#E85A2A',
        bg: '#141210',
        svgId: `${pfx}-avatar-svg`,
        idPrefix: `${pfx}-av`,
      });
      const html = `
      <div class="stage-scene" id="${pfx}-root" style="gap:30px;">
        <div style="position:relative;display:inline-block;">
          <div id="${pfx}-save-pill" style="display:inline-flex;align-items:center;gap:16px;padding:18px 42px;border-radius:22px;background:#141210;border:3px solid #E85A2A;color:#FFFFFF;font-size:36px;font-weight:800;">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
              <path id="${pfx}-bm-path" d="M6 3H18C18.55 3 19 3.45 19 4V21L12 17L5 21V4C5 3.45 5.45 3 6 3Z" stroke="#FFFFFF" stroke-width="2.2" fill="none"/>
            </svg>
            <span id="${pfx}-save-txt">Lưu lại</span>
          </div>
          <div id="${pfx}-save-ripple" style="position:absolute;inset:-10px;border-radius:28px;border:3px solid #E85A2A;opacity:0;pointer-events:none;"></div>
        </div>
        <div style="width:840px;background:#111519;border:2px solid rgba(199,244,100,0.65);border-radius:18px;padding:26px 32px;display:flex;flex-direction:column;gap:14px;box-shadow:0 0 36px rgba(199,244,100,0.12);">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <div style="display:flex;align-items:center;gap:12px;">
              <span class="mono" style="font-size:27px;font-weight:700;color:#7DD3FC;">${escapeHtml(p.resourceUrl)}</span>
              <span style="font-size:17px;font-weight:600;color:#A1ACB8;border:1px solid #485461;padding:3px 12px;border-radius:999px;">${escapeHtml(p.resourceVisibility)}</span>
            </div>
            <span style="font-size:21px;font-weight:800;background:#C7F464;color:#0D1113;padding:7px 18px;border-radius:999px;">${escapeHtml(p.resourceBadge)}</span>
          </div>
          <p style="font-size:23px;font-weight:500;color:#F1F5F9;line-height:1.42;margin:0;">${escapeHtml(p.resourceDesc)}</p>
          <div style="display:flex;align-items:center;gap:28px;font-size:18px;font-weight:600;color:#A1ACB8;">
            ${footer.map((f) => `<span>${escapeHtml(f)}</span>`).join('')}
          </div>
        </div>
        <div style="width:840px;background:#141210;border:2.5px solid #E85A2A;border-radius:22px;padding:24px 34px 28px;display:flex;flex-direction:column;gap:20px;box-shadow:0 18px 46px rgba(0,0,0,0.5);">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span class="mono" style="font-size:25px;font-weight:800;color:#FFFFFF;">&lt; ${escapeHtml(handle)}</span>
            <div style="position:relative;display:inline-block;">
              <button id="${pfx}-follow-btn" style="background:#D24319;color:#FFFFFF;font-size:23px;font-weight:800;padding:12px 32px;border-radius:999px;border:2px solid #D24319;">Theo dõi</button>
              <div id="${pfx}-follow-ripple" style="position:absolute;inset:-8px;border-radius:999px;border:3px solid #C7F464;opacity:0;pointer-events:none;"></div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:26px;">
            <div style="width:108px;height:108px;border-radius:999px;background:radial-gradient(circle, rgba(232,90,42,0.34), rgba(20,18,16,0.95));border:2.5px solid #E85A2A;display:grid;place-items:center;overflow:hidden;flex-shrink:0;">
              <div style="width:94px;height:94px;">${avatarSvg}</div>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <div style="font-size:38px;font-weight:800;color:#FFFFFF;line-height:1.1;">${escapeHtml(brand)}</div>
              <div style="font-size:22px;font-weight:600;color:#A1ACB8;">${escapeHtml(p.subtitle)}</div>
            </div>
          </div>
        </div>
        <div class="ui-cursor" id="${pfx}-cursor" style="left:510px;top:160px;opacity:0;">${cursorSvg()}</div>
      </div>`;

      const seekFn = `
        (function(localT, dur) {
          var tSave = Math.min(dur * 0.25, 0.85);
          var tFollow = Math.min(dur * 0.62, tSave + 1.15);
          var savePill = document.getElementById('${pfx}-save-pill');
          var saveTxt = document.getElementById('${pfx}-save-txt');
          var bmPath = document.getElementById('${pfx}-bm-path');
          var saveRip = document.getElementById('${pfx}-save-ripple');
          var followBtn = document.getElementById('${pfx}-follow-btn');
          var followRip = document.getElementById('${pfx}-follow-ripple');
          var cursor = document.getElementById('${pfx}-cursor');
          if (!savePill || !followBtn || !cursor) return;

          if (localT < 0.18) {
            cursor.style.opacity = '0';
          } else if (localT < tSave) {
            var p1 = (localT - 0.18) / Math.max(0.15, tSave - 0.18);
            var e1 = 1 - Math.pow(1 - p1, 3);
            cursor.style.opacity = Math.min(1, p1 * 2.2).toFixed(3);
            cursor.style.transform = 'translate(' + ((1 - e1) * 90).toFixed(1) + 'px,' + ((1 - e1) * -45).toFixed(1) + 'px) scale(1)';
          } else if (localT < tFollow) {
            var moveSpan = Math.max(0.3, tFollow - (tSave + 0.22));
            var p2 = Math.max(0, Math.min(1, (localT - (tSave + 0.22)) / moveSpan));
            var e2 = p2 < 0.5 ? 4 * p2 * p2 * p2 : 1 - Math.pow(-2 * p2 + 2, 3) / 2;
            var press1 = (localT - tSave) < 0.14 ? (1 - 0.15 * Math.sin(((localT - tSave) / 0.14) * Math.PI)) : 1;
            cursor.style.opacity = '1';
            cursor.style.transform = 'translate(' + (e2 * 268).toFixed(1) + 'px,' + (e2 * 395).toFixed(1) + 'px) scale(' + press1.toFixed(3) + ')';
            savePill.style.transform = 'scale(' + press1.toFixed(3) + ')';
          } else {
            var af = localT - tFollow;
            var press2 = af < 0.14 ? (1 - 0.15 * Math.sin((af / 0.14) * Math.PI)) : 1;
            cursor.style.opacity = af < 0.45 ? '1' : '0.72';
            cursor.style.transform = 'translate(' + (292 + Math.min(1, af / 0.3) * 42).toFixed(1) + 'px,' + (412 + Math.min(1, af / 0.3) * 32).toFixed(1) + 'px) scale(' + press2.toFixed(3) + ')';
            followBtn.style.transform = 'scale(' + press2.toFixed(3) + ')';
          }

          var saved = localT >= tSave + 0.05;
          savePill.style.backgroundColor = saved ? '#D24319' : '#141210';
          if (saveTxt) saveTxt.textContent = saved ? 'Đã lưu' : 'Lưu lại';
          if (bmPath) bmPath.setAttribute('fill', saved ? '#FFFFFF' : 'none');

          var followed = localT >= tFollow + 0.05;
          followBtn.textContent = followed ? 'Đang theo dõi ✓' : 'Theo dõi';
          followBtn.style.backgroundColor = followed ? '#1B2618' : '#D24319';
          followBtn.style.borderColor = followed ? '#C7F464' : '#D24319';
          followBtn.style.color = followed ? '#C7F464' : '#FFFFFF';

          if (saveRip) {
            var sr = (localT - (tSave + 0.04)) / 0.45;
            if (sr >= 0 && sr <= 1) {
              saveRip.style.opacity = (0.9 * (1 - sr)).toFixed(3);
              saveRip.style.transform = 'scale(' + (0.95 + 0.34 * sr).toFixed(3) + ')';
            } else {
              saveRip.style.opacity = '0';
            }
          }
          if (followRip) {
            var fr = (localT - (tFollow + 0.04)) / 0.45;
            if (fr >= 0 && fr <= 1) {
              followRip.style.opacity = (0.9 * (1 - fr)).toFixed(3);
              followRip.style.transform = 'scale(' + (0.95 + 0.35 * fr).toFixed(3) + ')';
            } else {
              followRip.style.opacity = '0';
            }
          }
        })(localT, dur);
      `;
      return {
        html,
        css: '',
        seekFn,
        uiEvents(startSec, durSec) {
          const tSave = startSec + Math.min(durSec * 0.25, 0.85);
          const tFollow = startSec + Math.min(durSec * 0.62, Math.min(durSec * 0.25, 0.85) + 1.15);
          return [
            { type: 'ui-bookmark-snap', t: Number(tSave.toFixed(3)), gain_db: -13 },
            { type: 'ui-follow-chime', t: Number(tFollow.toFixed(3)), gain_db: -13 },
          ];
        },
      };
    },
  },
]);

const COMPONENT_MAP = new Map(UI_STAGE_COMPONENTS.map((c) => [c.id, c]));

export function listUiStageComponents() {
  return UI_STAGE_COMPONENTS.map((c) => ({
    id: c.id,
    name_vi: c.name_vi,
    category: c.category,
    default_duration: c.default_duration,
    default_props: c.default_props,
  }));
}

export function getUiStageComponent(componentId) {
  const key = String(componentId || '').trim().toLowerCase();
  const comp = COMPONENT_MAP.get(key);
  if (!comp) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown UI stage component "${componentId}" (valid: ${UI_STAGE_COMPONENTS.map((c) => c.id).join(', ')})`,
    );
  }
  return comp;
}

export function buildStandaloneStageHtml(componentId, {
  props = {},
  duration = null,
  fps = 30,
  width = 1080,
  height = 970,
  brand = DEFAULT_MASCOT_BRAND,
  fontsDir = '',
} = {}) {
  const comp = getUiStageComponent(componentId);
  const safeWidth = assertDimensionInt(width, 'width', 64, 4096, true);
  const safeHeight = assertDimensionInt(height, 'height', 64, 4096, true);
  const safeFps = assertFpsRange(fps);
  const dur = duration !== null && duration !== undefined
    ? assertDurationValue(duration, { allowZero: false, label: 'duration' })
    : comp.default_duration;
  const cleanProps = assertPlainProps(props, 'props');
  const mergedProps = { ...comp.default_props, ...cleanProps, brand: normalizeBrandName(cleanProps.brand || brand) };
  const rendered = comp.render(mergedProps, 'st');
  const fontFaceCss = buildFontFaceCss(fontsDir);

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${safeWidth}, height=${safeHeight}" />
  <title>${escapeHtml(comp.id)} · ${escapeHtml(mergedProps.brand)}</title>
  <style>
    ${fontFaceCss}
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: ${safeWidth}px; height: ${safeHeight}px; background: #0F1214; overflow: hidden; }
    ${SHARED_STAGE_CSS}
    ${rendered.css || ''}
  </style>
</head>
<body data-duration="${dur.toFixed(3)}">
  <div class="stage-shell" style="width:${safeWidth}px;height:${safeHeight}px;">
    <div class="stage-grid"></div>
    <div class="stage-vignette"></div>
    ${rendered.html}
  </div>
  <script>
    window.DURATION = ${dur.toFixed(3)};
    window.FPS = ${safeFps};
    window.seek = function(t) {
      var localT = Math.max(0, Math.min(${dur.toFixed(3)}, Number(t) || 0));
      var dur = ${dur.toFixed(3)};
      ${rendered.seekFn}
    };
    window.seek(0);
    window.ready = true;
  </script>
</body>
</html>
`;
}

export function scaffoldUiStage({ component = 'all', outDir, brand = DEFAULT_MASCOT_BRAND, fontsDir = '' } = {}) {
  if (!outDir) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <dir> is required for scaffold');
  }
  const absDir = ensureDirSafe(outDir);
  const targetList = String(component || 'all').toLowerCase() === 'all'
    ? UI_STAGE_COMPONENTS
    : [getUiStageComponent(component)];

  const written = [];
  for (const comp of targetList) {
    const fileName = `${comp.id}.html`;
    const filePath = ensureContainedNonSymlink(fileName, absDir);
    const html = buildStandaloneStageHtml(comp.id, { brand, fontsDir });
    safeWriteText(filePath, html, { rootDir: absDir });
    written.push({ id: comp.id, path: filePath, duration_sec: comp.default_duration });
  }
  const manifestPath = ensureContainedNonSymlink('stages-manifest.json', absDir);
  safeWriteText(
    manifestPath,
    `${JSON.stringify({ schema: 'reels-studio.ui-stage-kit.v1', brand: normalizeBrandName(brand), width: 1080, height: 970, components: written }, null, 2)}\n`,
    { rootDir: absDir },
  );

  return {
    ok: true,
    action: 'scaffold',
    brand: normalizeBrandName(brand),
    dir: absDir,
    count: written.length,
    manifest: manifestPath,
    files: written,
  };
}

export async function renderUiStage({
  component,
  props = {},
  outPath = '',
  duration = null,
  fps = 30,
  width = 1080,
  height = 970,
  brand = DEFAULT_MASCOT_BRAND,
  fontsDir = '',
  dryRun = false,
  sourcePaths = [],
} = {}) {
  const comp = getUiStageComponent(component);
  const safeWidth = assertDimensionInt(width, 'width', 64, 4096, true);
  const safeHeight = assertDimensionInt(height, 'height', 64, 4096, true);
  const safeFps = assertFpsRange(fps);
  const dur = duration !== null && duration !== undefined
    ? assertDurationValue(duration, { allowZero: false, label: 'duration' })
    : comp.default_duration;
  const cleanProps = assertPlainProps(props, 'props');
  const html = buildStandaloneStageHtml(comp.id, {
    props: cleanProps,
    duration: dur,
    fps: safeFps,
    width: safeWidth,
    height: safeHeight,
    brand,
    fontsDir,
  });

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      component: comp.id,
      brand: normalizeBrandName(cleanProps.brand || brand),
      width: safeWidth,
      height: safeHeight,
      fps: safeFps,
      duration_sec: dur,
      html_bytes: Buffer.byteLength(html, 'utf8'),
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
    };
  }

  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <stage.mp4|html> is required when not using --dry-run');
  }
  const sources = (sourcePaths || []).filter(Boolean).map((p) => path.resolve(p));
  const absOut = guardNotOverwriteSource(outPath, sources);
  const ext = path.extname(absOut).toLowerCase();
  if (ext === '.html' || ext === '.htm') {
    atomicWriteFile(absOut, html, { sources });
    return {
      ok: true,
      component: comp.id,
      brand: normalizeBrandName(cleanProps.brand || brand),
      width: safeWidth,
      height: safeHeight,
      fps: safeFps,
      duration_sec: dur,
      out: absOut,
      sha256: sha256File(absOut),
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
    };
  }

  const pyBin = whichBin(['python3', 'python']);
  const rendererPath = path.join(REPO_ROOT, 'scripts', 'render-html-motion.py');
  if (!pyBin || !fs.existsSync(rendererPath)) {
    throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'python3 + render-html-motion.py required for MP4 stage render', { exitCode: 2 });
  }

  await withSafeTempDir('reels-ui-stage', async (tmpDir) => {
    const htmlFile = path.join(tmpDir, `${comp.id}.html`);
    const stagedMp4 = path.join(tmpDir, `${comp.id}.mp4`);
    fs.writeFileSync(htmlFile, html, 'utf8');
    await runCmd(
      pyBin,
      [
        rendererPath,
        htmlFile,
        '--out', stagedMp4,
        '--width', String(safeWidth),
        '--height', String(safeHeight),
        '--fps', String(safeFps),
        '--duration', String(dur),
      ],
      { timeoutMs: 240_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );
    publishStagedFile(stagedMp4, absOut, { sources });
  });

  return {
    ok: true,
    component: comp.id,
    brand: normalizeBrandName(cleanProps.brand || brand),
    width: safeWidth,
    height: safeHeight,
    fps: safeFps,
    duration_sec: dur,
    out: absOut,
    sha256: sha256File(absOut),
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

export default {
  name: 'ui-stage-kit',
  version: VERSION,
  provides: ['ui-stage-kit'],
  needs: ['env', 'scenes'],

  register(api) {
    api.registerService('ui-stage-kit', {
      UI_STAGE_COMPONENTS,
      SHARED_STAGE_CSS,
      buildFontFaceCss,
      listUiStageComponents,
      getUiStageComponent,
      buildStandaloneStageHtml,
      scaffoldUiStage,
      renderUiStage,
    });

    api.registerCommand({
      name: 'ui-stage',
      summary: 'List, scaffold, or render 6 seekable 1080x970 Proof Stage UI components (MIT)',
      usage: 'reels-studio ui-stage <ls | scaffold [component|all] --out <dir> | render <component> --out <out.mp4|html> [--props json] [--duration 5] [--brand "Reels Studio"] [--dry-run]>',
      async run({ args, flags }) {
        const sub = String(args[0] || 'ls').toLowerCase();
        if (sub === 'ls' || sub === 'list') {
          const list = listUiStageComponents();
          return {
            action: 'ls',
            count: list.length,
            brand_default: DEFAULT_MASCOT_BRAND,
            components: list,
          };
        }
        if (sub === 'scaffold') {
          return scaffoldUiStage({
            component: args[1] || (flags.component ? String(flags.component) : 'all'),
            outDir: flags.out ? String(flags.out) : '',
            brand: flags.brand ? String(flags.brand) : DEFAULT_MASCOT_BRAND,
            fontsDir: flags['fonts-dir'] ? String(flags['fonts-dir']) : '',
          });
        }
        if (sub === 'render') {
          const component = args[1] || (flags.component ? String(flags.component) : '');
          if (!component) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Component name is required (e.g. terminal-typing, cta-save-follow)');
          }
          const { props, sourcePath } = parsePropsFlag(flags.props);
          return renderUiStage({
            component,
            props,
            outPath: flags.out ? String(flags.out) : '',
            duration: flags.duration !== undefined ? flags.duration : null,
            fps: flags.fps !== undefined ? flags.fps : 30,
            width: flags.width !== undefined ? flags.width : 1080,
            height: flags.height !== undefined ? flags.height : 970,
            brand: flags.brand ? String(flags.brand) : DEFAULT_MASCOT_BRAND,
            fontsDir: flags['fonts-dir'] ? String(flags['fonts-dir']) : '',
            dryRun: Boolean(flags['dry-run']),
            sourcePaths: sourcePath ? [sourcePath] : [],
          });
        }
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown ui-stage subcommand "${sub}" (valid: ls, scaffold, render)`);
      },
    });

    api.registerMcpTool({
      name: 'reels_ui_stage_list',
      description: 'List all 6 deterministic 1080x970 Proof Stage UI components (terminal-typing, data-table-lock, inbox-reticle, approval-click, orbital-timer, cta-save-follow)',
      inputSchema: { type: 'object', properties: {} },
      handler: () => api.kernel.runCommand('ui-stage', ['ls'], {}),
    });

    api.registerMcpTool({
      name: 'reels_ui_stage_render',
      description: 'Scaffold or render a 1080x970 Proof Stage UI component to HTML or MP4',
      inputSchema: {
        type: 'object',
        required: ['component'],
        properties: {
          action: { type: 'string', description: 'render | scaffold' },
          component: { type: 'string' },
          props: { type: 'object' },
          out: { type: 'string' },
          duration: { type: 'number' },
          fps: { type: 'number' },
          width: { type: 'number' },
          height: { type: 'number' },
          brand: { type: 'string' },
          fonts_dir: { type: 'string' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const action = String(args.action || 'render').toLowerCase();
        const flags = {};
        if (args.out) flags.out = String(args.out);
        if (args.props) flags.props = JSON.stringify(args.props);
        if (args.duration !== undefined) flags.duration = String(args.duration);
        if (args.fps !== undefined) flags.fps = String(args.fps);
        if (args.width !== undefined) flags.width = String(args.width);
        if (args.height !== undefined) flags.height = String(args.height);
        if (args.brand) flags.brand = String(args.brand);
        if (args.fonts_dir) flags['fonts-dir'] = String(args.fonts_dir);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('ui-stage', [action, String(args.component || '')], flags);
      },
    });
  },
};
