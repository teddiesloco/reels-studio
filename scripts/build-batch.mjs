#!/usr/bin/env node
// Reels Studio — build-batch: dựng lô nội dung thật từ spec JSON (0 token AI).
//   node scripts/build-batch.mjs <spec.json> <outdir>
// Carousel: HTML → PNG 1080x1350 (Playwright Chromium). Video: slide PNG 1080x1920 → MP4 30fps + nhạc nền synth, kiểm brand-check.
// Mọi chữ đi qua lint nhãn hiệu; có lỗi chặn thì dừng. Không đăng gì.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND_KIT } from '../engine/modules/viral-patterns.mjs';
import { lintText } from '../engine/modules/viral-lab.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'reels-studio.mjs');
const [specPath, outDir] = process.argv.slice(2);
if (!specPath || !outDir) { console.error('usage: build-batch.mjs <spec.json> <outdir>'); process.exit(2); }
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const handle = spec.handle || 'Teddy100x';
const P = BRAND_KIT.palette;
fs.mkdirSync(outDir, { recursive: true });

let chromium;
try { chromium = createRequire(import.meta.url)('playwright').chromium; } catch { console.error('Cần Playwright + Chromium để dựng ảnh (npm i playwright).'); process.exit(2); }

const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');

function slideHtml({ w, h, kicker, headline, body, index, total, accent = P.primary }) {
  const pad = Math.round(w * 0.09);
  return `<!doctype html><html lang="vi"><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:${w}px;height:${h}px;background:radial-gradient(90% 60% at 50% 25%,#2a1456 0%,${P.ink} 70%);color:${P.paper};font-family:"Inter","DejaVu Sans",sans-serif;overflow:hidden;position:relative}
.bar{position:absolute;left:${pad}px;top:${Math.round(h * 0.075)}px;width:120px;height:10px;background:${accent};border-radius:5px}
.k{position:absolute;left:${pad}px;top:${Math.round(h * 0.075) + 34}px;font-size:34px;letter-spacing:.08em;text-transform:uppercase;color:${P.secondary};font-weight:700}
.box{position:absolute;left:${pad}px;right:${pad}px;top:${Math.round(h * 0.2)}px;bottom:${Math.round(h * 0.2)}px;display:flex;flex-direction:column;justify-content:center;gap:34px}
.h{font-weight:800;line-height:1.12;color:#fff}
.b{font-weight:500;line-height:1.4;color:${P.paper};opacity:.92}
.foot{position:absolute;left:${pad}px;right:${pad}px;bottom:${Math.round(h * 0.07)}px;display:flex;justify-content:space-between;font-size:30px;color:${P.paper};opacity:.75;font-weight:600}
.dot{color:${accent}}
</style><body>
<div class="bar"></div><div class="k">${esc(kicker || '')}</div>
<div class="box"><div class="h" id="h">${esc(headline)}</div>${body ? `<div class="b" id="b">${esc(body)}</div>` : ''}</div>
<div class="foot"><span><span class="dot">●</span> ${esc(handle)}</span><span>${index ? `${index}/${total}` : ''}</span></div>
</body></html>`;
}

const browser = await chromium.launch();
const results = { carousels: [], videos: [], lint: [] };
const lintAll = (id, text) => {
  const r = lintText(text, { channel: 'fb-post' });
  results.lint.push({ id, ok: r.ok, findings: r.findings });
  if (!r.ok) { console.error(`LINT CHẶN ${id}:`, JSON.stringify(r.findings.filter((f) => f.level === 'block'))); process.exitCode = 1; }
};

async function shoot(page, html, file, w, h) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(html, { waitUntil: 'load' });
  // Co chữ cho vừa khung SAU khi font tải xong (tránh đo sai khi máy bận)
  await page.evaluate(async (start) => {
    await document.fonts.ready;
    const box = document.querySelector('.box'), hEl = document.getElementById('h'), bEl = document.getElementById('b');
    let hs = start.h, bs = start.b;
    const fit = () => { hEl.style.fontSize = `${hs}px`; if (bEl) bEl.style.fontSize = `${bs}px`; return box.scrollHeight <= box.clientHeight + 2; };
    while (!fit() && hs > 34) { hs -= 3; bs = Math.max(26, bs - 1); }
  }, { h: Math.round(w * 0.092), b: Math.round(w * 0.043) });
  await page.screenshot({ path: file });
}

const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const c of (process.env.SKIP_CAROUSEL ? [] : spec.carousels || [])) {
  const dir = path.join(outDir, 'carousel', c.id); fs.mkdirSync(dir, { recursive: true });
  const files = [];
  for (const [i, s] of c.slides.entries()) {
    lintAll(`${c.id}#${i + 1}`, `${s.kicker || ''} ${s.headline} ${s.body || ''}`);
    const f = path.join(dir, `slide-${String(i + 1).padStart(2, '0')}.png`);
    await shoot(page, slideHtml({ w: 1080, h: 1350, ...s, index: i + 1, total: c.slides.length }), f, 1080, 1350);
    files.push(f);
  }
  results.carousels.push({ id: c.id, files });
}

for (const v of spec.videos || []) {
  const dir = path.join(outDir, 'video', v.id); fs.mkdirSync(dir, { recursive: true });
  const parts = [];
  for (const [i, s] of v.slides.entries()) {
    lintAll(`${v.id}#${i + 1}`, `${s.kicker || ''} ${s.headline} ${s.body || ''}`);
    const png = path.join(dir, `f${i + 1}.png`);
    await shoot(page, slideHtml({ w: 1080, h: 1920, ...s }), png, 1080, 1920);
    const seg = path.join(dir, `seg${i + 1}.mp4`);
    const d = s.dur || 3;
    const r = spawnSync('ffmpeg', ['-y', '-loop', '1', '-framerate', '30', '-t', String(d), '-i', png, '-vf', `scale=1080:1920,fade=t=in:st=0:d=0.25,fade=t=out:st=${Math.max(d - 0.25, 0)}:d=0.25,format=yuv420p`, '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', seg], { encoding: 'utf8' });
    if (r.status !== 0) { console.error(r.stderr.slice(-400)); process.exit(1); }
    parts.push(seg);
  }
  const total = v.slides.reduce((a, s) => a + (s.dur || 3), 0);
  const list = path.join(dir, 'list.txt'); fs.writeFileSync(list, parts.map((p) => `file '${p}'`).join('\n'));
  const silent = path.join(dir, 'silent.mp4');
  spawnSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
  const bed = path.join(dir, 'bed.wav');
  const sb = spawnSync(process.execPath, [BIN, 'synth', 'bed', '--out', bed, '--duration', String(Math.ceil(total)), '--bpm', String(v.bpm || 100), '--seed', v.id], { encoding: 'utf8' });
  if (sb.status !== 0) { console.error(sb.stderr || sb.stdout); process.exit(1); }
  const out = path.join(outDir, 'video', `${v.id}.mp4`);
  const mx = spawnSync('ffmpeg', ['-y', '-i', silent, '-i', bed, '-filter_complex', '[1:a]loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=out:st=' + Math.max(total - 1, 0) + ':d=1[a]', '-map', '0:v', '-map', '[a]', '-t', String(total), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', out], { encoding: 'utf8' });
  if (mx.status !== 0) { console.error(mx.stderr.slice(-400)); process.exit(1); }
  const bc = spawnSync(process.execPath, [BIN, 'brand-check', '--video', out, '--handle', handle], { encoding: 'utf8' });
  let ok = false; try { ok = JSON.parse(bc.stdout).ok; } catch {}
  results.videos.push({ id: v.id, file: out, seconds: total, brand_check_ok: ok });
  if (!ok) process.exitCode = 1;
  for (const f of fs.readdirSync(dir)) if (/^(f\d+\.png|seg\d+\.mp4|list\.txt|silent\.mp4|bed\.wav)$/.test(f)) fs.rmSync(path.join(dir, f));
  fs.rmSync(dir, { recursive: true, force: true });
}
await browser.close();
fs.writeFileSync(path.join(outDir, 'build-report.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify({ carousels: results.carousels.length, videos: results.videos.map((v) => ({ id: v.id, seconds: v.seconds, brand_check_ok: v.brand_check_ok })), lint_blocked: results.lint.filter((l) => !l.ok).length }));
