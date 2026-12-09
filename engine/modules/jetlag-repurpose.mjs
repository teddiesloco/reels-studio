// Reels Studio v3.1 — Jetlag Repurpose & 3-Tier Viral Mascot Explainer Pipeline (Mode A + Mode B)
// MIT License · Pure Node.js >= 20 ESM (3-tier vertical layout)
// Zero external npm runtime deps, default brand: Reels Studio, 0 fake verification badge, 0 watermark

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { REPO_ROOT, VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  guardNotOverwriteSource,
  publishStagedFile,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import {
  appendSubtitleBurnFilter,
  buildViral1LineDualAss,
  detectRsvgBin,
  encodeRgbaPng,
  splitViralOneLineCues,
} from '../core/subtitle-burner.mjs';
import { synthesizeBed } from './audio.mjs';
import {
  assertDurationValue,
  assertFpsRange,
  assertRegularFileNoSymlink,
  assertStrictHexColor,
  buildMascotSeekScript,
  buildMascotSvgMarkup,
  computeAudioRms30fps,
  DEFAULT_MASCOT_BRAND,
  encodeAvatarToDataUri,
  parseRhubarbMouthCues,
  renderMascotHost,
  safeJsonForScript,
} from './mascot-host.mjs';
import { applyUiSfx, scheduleUiSfxEvents } from './tonal-sfx.mjs';
import {
  buildFontFaceCss,
  getUiStageComponent,
  renderUiStage,
  SHARED_STAGE_CSS,
} from './ui-stage-kit.mjs';
import {
  applyPass2Loudnorm as applyVideoPass2Loudnorm,
  escapeFfmpegFilterPath,
  measureLoudness,
  probeMedia,
  writeProvenance,
} from './video.mjs';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(str) {
  return String(str || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function assertPlainObject(val, label = 'value') {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} must be a JSON object`);
  }
  return val;
}

function isMacosRootAlias(curPath) {
  if (process.platform !== 'darwin') return false;
  if (curPath !== '/tmp' && curPath !== '/var' && curPath !== '/etc') return false;
  try {
    const target = fs.readlinkSync(curPath);
    return target === `private${curPath}` || target === `/private${curPath}`;
  } catch {
    return false;
  }
}

function assertSafeJetlagPath(rawPath, label, { mustExist = false, expectDir = false, leafErrorCode = ERROR_CODES.PATH_FORBIDDEN } = {}) {
  const s = String(rawPath ?? '');
  if (!s.trim() || s.includes('\0')) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} path must be non-empty`);
  }
  if (/(^|[\\/])\.\.([\\/]|$)/.test(s)) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Path traversal ("..") forbidden in ${label}: ${rawPath}`,
    );
  }
  const abs = path.resolve(s);
  const parsed = path.parse(abs);
  const relParts = abs.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let cur = parsed.root || path.sep;
  for (let i = 0; i < relParts.length; i++) {
    cur = path.join(cur, relParts[i]);
    const isLeaf = i === relParts.length - 1;
    let lst = null;
    try {
      lst = fs.lstatSync(cur);
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect ${label} "${rawPath}": ${err.message}`);
    }
    if (lst.isSymbolicLink() && !isMacosRootAlias(cur)) {
      if (isLeaf) {
        throw new ReelsStudioError(leafErrorCode, `Refusing symlink for ${label}: ${rawPath}`);
      }
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink parent directory in ${label}: ${rawPath}`);
    }
  }
  if (mustExist) {
    let lst = null;
    try {
      lst = fs.lstatSync(abs);
    } catch {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} not found: ${rawPath}`);
    }
    if (expectDir && !lst.isDirectory()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} is not a directory: ${rawPath}`);
    }
    if (!expectDir && !lst.isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} is not a regular file: ${rawPath}`);
    }
  }
  return abs;
}

function readJsonArg(rawArg, label) {
  if (rawArg === undefined || rawArg === null) return { data: null, sourcePath: '' };
  if (typeof rawArg === 'boolean' || !String(rawArg).trim()) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} requires a JSON string or file path`);
  }
  const raw = String(rawArg).trim();
  if (raw.startsWith('{') || raw.startsWith('[')) {
    try {
      return { data: JSON.parse(raw), sourcePath: '' };
    } catch {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid inline JSON for ${label}`);
    }
  }
  assertSafeJetlagPath(raw, `${label} JSON`, { mustExist: true });
  const { abs } = assertRegularFileNoSymlink(raw, `${label} JSON`);
  try {
    return { data: JSON.parse(fs.readFileSync(abs, 'utf8')), sourcePath: abs };
  } catch {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON in ${label} file: ${rawArg}`);
  }
}

function writeSilenceWav(filePath, durationSec, sampleRate = 48_000) {
  const numSamples = Math.max(1, Math.round(durationSec * sampleRate));
  const dataBytes = numSamples * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 4, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 4, 'ascii');
  buf.write('fmt ', 12, 4, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 4, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  fs.writeFileSync(filePath, buf);
}

function resolveChapterAndStageTimings(plan, stagesInput, totalDur, { forceRescale = false } = {}) {
  const rawStages = Array.isArray(stagesInput) && stagesInput.length
    ? stagesInput
    : (Array.isArray(plan?.stages) && plan.stages.length ? plan.stages : null);
  const rawChapters = Array.isArray(plan?.chapters) && plan.chapters.length ? plan.chapters : null;

  if (rawStages) {
    const items = rawStages.map((st, idx) => {
      assertPlainObject(st, `stages[${idx}]`);
      const compId = String(st.component || st.id || 'terminal-typing').trim();
      const comp = getUiStageComponent(compId);
      const chapFromPlan = rawChapters?.[idx];
      if (chapFromPlan !== undefined) {
        assertPlainObject(chapFromPlan, `chapters[${idx}]`);
      }
      return {
        index: idx,
        title: String(st.title || chapFromPlan?.title || comp.name_vi).toUpperCase(),
        component: comp.id,
        props: st.props || chapFromPlan?.props || {},
        start: Number.isFinite(Number(st.start ?? chapFromPlan?.start)) ? Number(st.start ?? chapFromPlan?.start) : null,
        end: Number.isFinite(Number(st.end ?? chapFromPlan?.end)) ? Number(st.end ?? chapFromPlan?.end) : null,
        weightDur: Number.isFinite(Number(st.duration)) && Number(st.duration) > 0
          ? Number(st.duration)
          : comp.default_duration,
      };
    });

    const allExplicit = items.every((x) => x.start !== null && x.end !== null && x.end > x.start);
    if (allExplicit && forceRescale && items.length > 0) {
      const explicitMax = Math.max(...items.map((x) => x.end), 0.1);
      const ratio = totalDur / explicitMax;
      for (let i = 0; i < items.length; i++) {
        items[i].start = Number((items[i].start * ratio).toFixed(3));
        items[i].end = i === items.length - 1
          ? Number(totalDur.toFixed(3))
          : Number((items[i].end * ratio).toFixed(3));
      }
    } else if (!allExplicit) {
      const sumW = items.reduce((acc, x) => acc + x.weightDur, 0) || 1;
      let cursor = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        it.start = Number(cursor.toFixed(3));
        const dur = i === items.length - 1
          ? Math.max(0.5, totalDur - cursor)
          : Math.max(0.5, (it.weightDur / sumW) * totalDur);
        it.end = Number((it.start + dur).toFixed(3));
        cursor = it.end;
      }
      if (items.length > 0) {
        items[items.length - 1].end = Number(totalDur.toFixed(3));
      }
    }
    return items;
  }

  // Mode A or chapters-only fallback
  const chapters = rawChapters || [
    { title: String(plan?.title || 'QUY TRÌNH TỰ ĐỘNG HÓA THỰC CHIẾN').toUpperCase() },
    { title: `LƯU LẠI · THEO DÕI ${String(plan?.brand || DEFAULT_MASCOT_BRAND).toUpperCase()}` },
  ];
  chapters.forEach((c, idx) => assertPlainObject(c, `chapters[${idx}]`));
  const allExplicit = chapters.every((c) => Number.isFinite(Number(c.start)) && Number.isFinite(Number(c.end)) && Number(c.end) > Number(c.start));
  if (allExplicit) {
    const mapped = chapters.map((c, idx) => ({
      index: idx,
      title: String(c.title || `CHƯƠNG ${idx + 1}`).toUpperCase(),
      component: c.component || null,
      props: c.props || {},
      start: Number(Number(c.start).toFixed(3)),
      end: Number(Number(c.end).toFixed(3)),
    }));
    if (forceRescale && mapped.length > 0) {
      const explicitMax = Math.max(...mapped.map((x) => x.end), 0.1);
      const ratio = totalDur / explicitMax;
      for (let i = 0; i < mapped.length; i++) {
        mapped[i].start = Number((mapped[i].start * ratio).toFixed(3));
        mapped[i].end = i === mapped.length - 1
          ? Number(totalDur.toFixed(3))
          : Number((mapped[i].end * ratio).toFixed(3));
      }
    }
    return mapped;
  }

  const ctaDur = Math.min(4.2, Math.max(2.0, totalDur * 0.22));
  const bodyCount = Math.max(1, chapters.length - 1);
  const bodyTotal = chapters.length > 1 ? Math.max(1.5, totalDur - ctaDur) : totalDur;
  const perBody = bodyTotal / bodyCount;
  let cursor = 0;
  return chapters.map((c, idx) => {
    const start = Number(cursor.toFixed(3));
    const isLast = idx === chapters.length - 1;
    const end = isLast ? Number(totalDur.toFixed(3)) : Number((cursor + perBody).toFixed(3));
    cursor = end;
    return {
      index: idx,
      title: String(c.title || `CHƯƠNG ${idx + 1}`).toUpperCase(),
      component: c.component || null,
      props: c.props || {},
      start,
      end,
    };
  });
}

function buildCaptionsFromPlan(plan, chapters, totalDur, scriptText, accentColor, { forceRescale = false } = {}) {
  let rawCaptions = [];
  if (Array.isArray(plan?.captions) && plan.captions.length) {
    const allTimed = plan.captions.every((c) => Number.isFinite(Number(c.start)) && Number.isFinite(Number(c.end)) && Number(c.end) > Number(c.start));
    if (allTimed) {
      const capMax = Math.max(...plan.captions.map((c) => Number(c.end)), 0.1);
      const ratio = forceRescale ? (totalDur / capMax) : 1;
      rawCaptions = plan.captions.map((c) => ({
        start: Number((Number(c.start) * ratio).toFixed(3)),
        end: Number((Number(c.end) * ratio).toFixed(3)),
        text: String(c.text || ''),
      }));
    } else {
      const count = plan.captions.length;
      const slice = totalDur / count;
      rawCaptions = plan.captions.map((c, i) => ({
        start: Number((i * slice).toFixed(3)),
        end: Number(((i + 1) * slice).toFixed(3)),
        text: String(c.text || c || ''),
      }));
    }
  } else if (scriptText && scriptText.trim()) {
    const sentences = scriptText
      .replace(/\r?\n/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const totalWords = sentences.reduce((a, s) => a + s.split(/\s+/).length, 0) || 1;
    let cursor = 0.1;
    const speakSpan = Math.max(0.8, totalDur - 0.3);
    rawCaptions = sentences.map((sent, i) => {
      const w = sent.split(/\s+/).length;
      const dur = i === sentences.length - 1 ? Math.max(0.4, totalDur - 0.2 - cursor) : (w / totalWords) * speakSpan;
      const item = { start: Number(cursor.toFixed(3)), end: Number((cursor + dur).toFixed(3)), text: sent };
      cursor += dur;
      return item;
    });
  } else {
    rawCaptions = chapters.map((ch) => ({
      start: ch.start,
      end: ch.end,
      text: ch.title,
    }));
  }

  return splitViralOneLineCues(rawCaptions, {
    accentColor,
    highlightWords: Array.isArray(plan?.highlight_words) ? plan.highlight_words : [],
    width: 1080,
  });
}

function renderHeaderPng(rsvgBin, outPath, { brand, chapterTitle, accent, bg = '#0D0C0B' }) {
  const safeAccent = assertStrictHexColor(accent, 'accent');
  const safeBg = assertStrictHexColor(bg, 'bg');
  const titleText = String(chapterTitle || '').toUpperCase();
  const fontSize = titleText.length > 36 ? 30 : titleText.length > 29 ? 33 : 36;
  if (rsvgBin) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="174" viewBox="0 0 1080 174">
  <rect x="0" y="0" width="1080" height="174" fill="${escapeXml(safeBg)}" />
  <text x="54" y="72" font-family="Be Vietnam Pro, SF Pro Display, -apple-system, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="25" letter-spacing="1.4" fill="#FFFFFF">${escapeXml(String(brand || DEFAULT_MASCOT_BRAND).toUpperCase())}</text>
  <text x="54" y="132" font-family="Be Vietnam Pro, SF Pro Display, -apple-system, Helvetica Neue, Arial, sans-serif" font-weight="800" font-size="${fontSize}" fill="${escapeXml(safeAccent)}">${escapeXml(titleText)}</text>
</svg>`;
    execFileSync(rsvgBin, ['-w', '1080', '-h', '174', '-o', outPath], {
      input: Buffer.from(svg, 'utf8'),
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 20000,
    });
    return;
  }
  const rgba = Buffer.alloc(1080 * 174 * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 13;
    rgba[i + 1] = 12;
    rgba[i + 2] = 11;
    rgba[i + 3] = 255;
  }
  fs.writeFileSync(outPath, encodeRgbaPng(1080, 174, rgba));
}

export async function measureEbur128(filePath, opts = {}) {
  const { runCmdImpl = runCmd } = opts;
  const res = await runCmdImpl(
    'ffmpeg',
    ['-hide_banner', '-i', path.resolve(filePath), '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'],
    { timeoutMs: 90_000, allowFail: true },
  );
  if (!res || !res.ok) {
    return { ok: false, input_i: null, input_tp: null, i_inf: false, tp_inf: false, tp_missing: true };
  }
  const stderr = String(res.stderr || '');
  const summaryPart = stderr.includes('Summary:') ? stderr.split('Summary:').pop() : stderr;
  const iMatch = summaryPart.match(/Integrated loudness:\s*[\r\n]+\s*I:\s*([-\d.]+|-inf)\s*LUFS/i);
  const tpMatch = summaryPart.match(/True peak:\s*[\r\n]+\s*Peak:\s*([-\d.]+|-inf)\s*dBFS/i);

  let inputI = null;
  let iInf = false;
  if (iMatch) {
    const tok = iMatch[1].trim().toLowerCase();
    if (tok === '-inf') {
      inputI = Number.NEGATIVE_INFINITY;
      iInf = true;
    } else {
      const iVal = Number.parseFloat(tok);
      if (Number.isFinite(iVal)) inputI = Number(iVal.toFixed(2));
    }
  }

  let inputTp = null;
  let tpInf = false;
  let tpMissing = true;
  if (tpMatch) {
    const tok = tpMatch[1].trim().toLowerCase();
    if (tok === '-inf') {
      inputTp = Number.NEGATIVE_INFINITY;
      tpInf = true;
      tpMissing = false;
    } else {
      const tpVal = Number.parseFloat(tok);
      if (Number.isFinite(tpVal)) {
        inputTp = Number(tpVal.toFixed(2));
        tpMissing = false;
      }
    }
  }

  const summaryHasNan = /\bI:\s*nan\b|\bPeak:\s*nan\b/i.test(summaryPart);

  return {
    ok: !summaryHasNan,
    invalid: summaryHasNan,
    input_i: inputI,
    input_tp: inputTp,
    i_inf: iInf,
    tp_inf: tpInf,
    tp_missing: tpMissing,
  };
}

export async function measureVolumeDetect(filePath, opts = {}) {
  const { runCmdImpl = runCmd } = opts;
  const res = await runCmdImpl(
    'ffmpeg',
    ['-hide_banner', '-i', path.resolve(filePath), '-vn', '-af', 'volumedetect', '-f', 'null', '-'],
    { timeoutMs: 90_000, allowFail: true },
  );
  if (!res || !res.ok) {
    return { ok: false, max_volume_db: null, digital_silence: false };
  }
  const stderr = String(res.stderr || '');
  const m = stderr.match(/max_volume:\s*([-\d.]+|-inf)\s*dB/i);
  if (!m) {
    return { ok: false, max_volume_db: null, digital_silence: false };
  }
  const rawToken = m[1].trim().toLowerCase();
  if (rawToken === '-inf') {
    return { ok: true, max_volume_db: Number.NEGATIVE_INFINITY, digital_silence: true };
  }
  const maxDb = Number.parseFloat(m[1]);
  if (!Number.isFinite(maxDb)) {
    return { ok: false, max_volume_db: null, digital_silence: false };
  }
  return {
    ok: true,
    max_volume_db: Number(maxDb.toFixed(2)),
    digital_silence: maxDb <= -91.0,
  };
}

export function isVerifiedDigitalSilence(eb, vol, ln = null) {
  if (!eb || eb.ok !== true || eb.invalid === true || eb.tp_missing === true) return false;
  if (Number.isNaN(eb.input_i) || Number.isNaN(eb.input_tp)) return false;
  const ebSilent = eb.input_tp === Number.NEGATIVE_INFINITY || eb.tp_inf === true;
  if (!ebSilent) return false;

  if (!vol || vol.ok !== true || vol.invalid === true || Number.isNaN(vol.max_volume_db)) return false;
  const volSilent =
    vol.max_volume_db === Number.NEGATIVE_INFINITY ||
    (vol.digital_silence === true && Number.isFinite(vol.max_volume_db) && vol.max_volume_db <= -91.0);
  if (!volSilent) return false;

  if (ln !== null && ln !== undefined) {
    if (ln.invalid === true || ln.i_invalid === true || ln.i_inf === false) return false;
    for (const field of [ln.input_i, ln.input_tp, ln.output_i, ln.output_tp]) {
      if (field !== null && field !== undefined && field !== Number.NEGATIVE_INFINITY) {
        return false;
      }
    }
    if (ln.silent !== true || ln.tp_missing === true) return false;
    if (ln.tp_inf !== true && ln.input_tp !== Number.NEGATIVE_INFINITY) return false;
  }
  return true;
}

export async function applyPass2Loudnorm(rawWav, normWav, totalDur, measured, opts = {}) {
  const {
    targetLufs = -14,
    truePeak = -1.5,
    lra = 7,
    lufsTolerance = 0.5,
    runCmdImpl = runCmd,
    pass2Runner = applyVideoPass2Loudnorm,
    measureLoudnessImpl = measureLoudness,
    measureEbur128Impl = measureEbur128,
    measureVolumeDetectImpl = measureVolumeDetect,
  } = opts;

  const dur = Math.max(0.05, Number(totalDur) || 1.0);
  const limitLin = Math.max(0.0625, Math.min(1.0, 10 ** ((truePeak - 0.15) / 20)));
  const renderLinearGain = async (dstPath, gainDb) => {
    const filter = [
      `volume=${gainDb.toFixed(3)}dB`,
      'aresample=192000',
      `alimiter=limit=${limitLin.toFixed(4)}:attack=1:release=50:level=disabled:latency=true`,
      'aresample=48000',
      `atrim=0:${dur.toFixed(3)}`,
      'asetpts=PTS-STARTPTS',
    ].join(',');
    await runCmdImpl(
      'ffmpeg',
      ['-y', '-hide_banner', '-loglevel', 'error', '-i', rawWav, '-af', filter, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', dstPath],
      { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );
  };

  if (!measured || measured.silent || !Number.isFinite(measured.input_i)) {
    const canProbeRaw =
      opts.measureEbur128Impl !== undefined ||
      opts.measureVolumeDetectImpl !== undefined ||
      (runCmdImpl === runCmd && rawWav && fs.existsSync(rawWav));
    if (!canProbeRaw) {
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        'Audio silence verification failed: unable to verify digital silence on missing/unreadable input.',
      );
    }

    const rawEb = await measureEbur128Impl(rawWav, { runCmdImpl });
    const rawVol = await measureVolumeDetectImpl(rawWav, { runCmdImpl });
    if (isVerifiedDigitalSilence(rawEb, rawVol, measured)) {
      return {
        applied: false,
        linear: false,
        normalization_type: null,
        targets_met: false,
        true_peak_capped: false,
        loudness_shortfall_lu: null,
        verified_silence: true,
        note: 'Verified digital silence skipped loudness normalization.',
        reason: 'silent_audio',
      };
    }
    if (!rawEb?.ok || rawEb.tp_missing === true || !rawVol?.ok) {
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        'Audio silence verification failed: non-finite, missing, or failed silence/peak meter on input WAV.',
      );
    }

    const rawVolPeak = rawVol?.ok && Number.isFinite(rawVol.max_volume_db) && !rawVol.digital_silence
      ? Number(rawVol.max_volume_db)
      : null;
    const rawPeakCandidates = [rawEb?.input_tp, rawVolPeak, measured?.input_tp].filter((x) => Number.isFinite(x));
    if (!rawPeakCandidates.length) {
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        'Audio peak verification failed: non-finite true-peak measurement on ungated input.',
      );
    }
    const rawPeak = Math.max(...rawPeakCandidates);
    let gainDb = rawPeak > truePeak ? Math.max(-48, Number((truePeak - rawPeak - 0.15).toFixed(3))) : 0;

    try {
      await renderLinearGain(normWav, gainDb);
    } catch (err) {
      if (fs.existsSync(normWav)) fs.unlinkSync(normWav);
      throw err;
    }

    const measureUngatedOutput = async (wavPath) => {
      const eb = await measureEbur128Impl(wavPath, { runCmdImpl });
      const vol = await measureVolumeDetectImpl(wavPath, { runCmdImpl });
      const ln = await measureLoudnessImpl(wavPath, { targetLufs, truePeak, lra });
      const verifiedSilence = isVerifiedDigitalSilence(eb, vol, ln);
      const ebI = Number.isFinite(eb?.input_i) ? Number(eb.input_i) : null;
      const lnI = Number.isFinite(ln?.input_i) ? Number(ln.input_i) : null;
      const ebTp = eb?.ok === true && eb.tp_missing !== true && Number.isFinite(eb?.input_tp) ? Number(eb.input_tp) : null;
      const lnTp = Number.isFinite(ln?.input_tp) ? Number(ln.input_tp) : null;
      const volDb = vol?.ok && Number.isFinite(vol.max_volume_db) && !vol.digital_silence ? Number(vol.max_volume_db) : null;
      const effTp = !verifiedSilence && eb?.ok === true && eb.tp_missing !== true && vol?.ok === true && Number.isFinite(ebTp)
        ? Math.max(...[ebTp, lnTp, volDb].filter((x) => Number.isFinite(x)))
        : null;
      return { ebI, lnI, ebTp, effTp, verifiedSilence };
    };

    let m = await measureUngatedOutput(normWav);
    for (let iter = 0; iter < 2; iter++) {
      if (m.verifiedSilence || !Number.isFinite(m.effTp) || m.effTp <= truePeak) break;
      const attDb = Number((m.effTp - truePeak + 0.1).toFixed(3));
      const trimWav = `${normWav}.tptrim.wav`;
      try {
        await runCmdImpl(
          'ffmpeg',
          [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-i', normWav,
            '-af', `volume=-${attDb}dB,atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS`,
            '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
            trimWav,
          ],
          { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED },
        );
        fs.renameSync(trimWav, normWav);
      } finally {
        if (fs.existsSync(trimWav)) fs.unlinkSync(trimWav);
      }
      gainDb = Number((gainDb - attDb).toFixed(3));
      m = await measureUngatedOutput(normWav);
    }

    if (!m.verifiedSilence && !Number.isFinite(m.effTp)) {
      if (fs.existsSync(normWav)) fs.unlinkSync(normWav);
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        'Audio master verification failed: non-finite true-peak measurement on ungated peak track.',
      );
    }
    if (!m.verifiedSilence && m.effTp > truePeak) {
      if (fs.existsSync(normWav)) fs.unlinkSync(normWav);
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        `Audio master exceeded hard true-peak ceiling (${truePeak} dBTP) on ungated peak track: measured ${m.effTp} dBTP.`,
      );
    }

    return {
      applied: true,
      linear: true,
      normalization_type: 'pure_linear_gain',
      target_lufs: targetLufs,
      target_tp: truePeak,
      measured_i: null,
      measured_tp: rawPeak,
      gain_db: Number(gainDb.toFixed(3)),
      output_i: m.lnI ?? m.ebI,
      output_tp: m.verifiedSilence ? null : m.effTp,
      ebur128_i: m.ebI,
      ebur128_tp: m.ebTp,
      targets_met: false,
      true_peak_capped: true,
      loudness_shortfall_lu: null,
      peak_only_ungated: true,
      verified_silence: Boolean(m.verifiedSilence),
      fallback_reason: 'ungated_finite_peak',
      note: `Ungated short burst/transient enforced under hard true-peak ceiling (${truePeak} dBTP; measured ${m.effTp} dBTP).`,
    };
  }

  const deltaDb = targetLufs - measured.input_i;
  const predictedTp = Number.isFinite(measured.input_tp) ? measured.input_tp + deltaDb : Number.POSITIVE_INFINITY;
  const predictedHeadroomExceeded = predictedTp > truePeak;
  let fallbackReason = predictedHeadroomExceeded ? 'predicted_true_peak_headroom' : 'blocked_dynamic_agc';

  if (!predictedHeadroomExceeded) {
    const pass2 = await pass2Runner(rawWav, normWav, dur, measured, { targetLufs, truePeak, lra });
    if (pass2 && pass2.applied && pass2.linear === true && pass2.normalization_type === 'linear') {
      const canMeasureEb = opts.measureEbur128Impl !== undefined || (runCmdImpl === runCmd && pass2Runner === applyVideoPass2Loudnorm && fs.existsSync(normWav));
      const eb = canMeasureEb ? await measureEbur128Impl(normWav, { runCmdImpl }) : null;
      const lnI = Number.isFinite(pass2.output_i) ? Number(pass2.output_i) : null;
      const ebI = Number.isFinite(eb?.input_i) ? Number(eb.input_i) : null;
      const finalI = lnI ?? ebI;
      const lnTp = Number.isFinite(pass2.output_tp) ? Number(pass2.output_tp) : null;
      const ebTp = Number.isFinite(eb?.input_tp) ? Number(eb.input_tp) : null;
      let effTp = null;
      if (canMeasureEb) {
        if (eb?.ok === true && eb.tp_missing !== true && Number.isFinite(ebTp)) {
          effTp = Number.isFinite(lnTp) ? Math.max(lnTp, ebTp) : ebTp;
        }
      } else {
        effTp = lnTp;
      }

      if (Number.isFinite(finalI) && Number.isFinite(effTp) && effTp <= truePeak) {
        const targetsMet = Boolean(Math.abs(finalI - targetLufs) <= lufsTolerance && effTp <= truePeak);
        const shortfall = Number(Math.max(0, targetLufs - finalI).toFixed(2));
        return {
          ...pass2,
          output_i: finalI,
          output_tp: effTp,
          target_tp: truePeak,
          ebur128_i: ebI,
          ebur128_tp: ebTp,
          targets_met: targetsMet,
          true_peak_capped: false,
          loudness_shortfall_lu: shortfall,
          note: targetsMet === false
            ? `True-peak ceiling (${truePeak} dBTP) prevented reaching ${targetLufs} LUFS within +/-${lufsTolerance} LU (actual: ${finalI} LUFS, ${effTp} dBTP; shortfall ${shortfall} LU).`
            : null,
        };
      }
      if (fs.existsSync(normWav)) fs.unlinkSync(normWav);
      fallbackReason = !Number.isFinite(finalI) || !Number.isFinite(effTp)
        ? 'pass2_nonfinite_measurement'
        : 'pass2_true_peak_exceeded';
    }
  }

  // Fallback to pure linear gain + 4x oversampled true-peak limiter (never dynamic AGC pumping)
  const measureOutput = async (wavPath) => {
    const ln = await measureLoudnessImpl(wavPath, { targetLufs, truePeak, lra });
    const canEb = opts.measureEbur128Impl !== undefined || (runCmdImpl === runCmd && fs.existsSync(wavPath));
    const eb = canEb ? await measureEbur128Impl(wavPath, { runCmdImpl }) : null;
    const lnI = Number.isFinite(ln?.input_i) ? Number(ln.input_i) : null;
    const ebI = Number.isFinite(eb?.input_i) ? Number(eb.input_i) : null;
    const lnTp = Number.isFinite(ln?.input_tp) ? Number(ln.input_tp) : null;
    const ebTp = Number.isFinite(eb?.input_tp) ? Number(eb.input_tp) : null;
    let effTp = null;
    if (canEb) {
      if (eb?.ok === true && eb.tp_missing !== true && Number.isFinite(ebTp)) {
        effTp = Number.isFinite(lnTp) ? Math.max(lnTp, ebTp) : ebTp;
      }
    } else {
      effTp = lnTp;
    }
    return {
      lnI,
      ebI,
      lnTp,
      ebTp,
      effI: lnI ?? ebI,
      effTp,
    };
  };

  let gainDb = Math.max(-24, Math.min(24, deltaDb));
  await renderLinearGain(normWav, gainDb);
  let m = await measureOutput(normWav);

  if (Number.isFinite(m.effI) && Math.abs(m.effI - targetLufs) > 0.35) {
    const maxPositiveGain = Math.min(24, Math.max(deltaDb + 6, deltaDb));
    const candGain = Math.max(-24, Math.min(maxPositiveGain, gainDb + (targetLufs - m.effI)));
    if (Math.abs(candGain - gainDb) > 0.05) {
      const candWav = `${normWav}.cand.wav`;
      try {
        await renderLinearGain(candWav, candGain);
        const candM = await measureOutput(candWav);
        if (Number.isFinite(candM.effI) && Math.abs(candM.effI - targetLufs) < Math.abs(m.effI - targetLufs)) {
          fs.renameSync(candWav, normWav);
          gainDb = candGain;
          m = candM;
        }
      } finally {
        if (fs.existsSync(candWav)) fs.unlinkSync(candWav);
      }
    }
  }

  let tpTrimApplied = false;
  for (let iter = 0; iter < 2; iter++) {
    if (!Number.isFinite(m.effTp) || m.effTp <= truePeak) break;
    const attDb = Number((m.effTp - truePeak + 0.1).toFixed(3));
    const trimWav = `${normWav}.tptrim.wav`;
    try {
      await runCmdImpl(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', normWav,
          '-af', `volume=-${attDb}dB,atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS`,
          '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
          trimWav,
        ],
        { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
      fs.renameSync(trimWav, normWav);
    } finally {
      if (fs.existsSync(trimWav)) fs.unlinkSync(trimWav);
    }
    gainDb = Number((gainDb - attDb).toFixed(3));
    tpTrimApplied = true;
    m = await measureOutput(normWav);
  }

  const finalI = m.effI;
  const finalTp = m.effTp;
  if (!Number.isFinite(finalI) || !Number.isFinite(finalTp)) {
    if (fs.existsSync(normWav)) fs.unlinkSync(normWav);
    throw new ReelsStudioError(
      ERROR_CODES.RENDER_FAILED,
      `Audio master verification failed: non-finite measurement after linear gain (loudness=${finalI}, true_peak=${finalTp}).`,
    );
  }
  if (finalTp > truePeak) {
    if (fs.existsSync(normWav)) fs.unlinkSync(normWav);
    throw new ReelsStudioError(
      ERROR_CODES.RENDER_FAILED,
      `Audio master exceeded hard true-peak ceiling (${truePeak} dBTP) after linear attenuation: measured ${finalTp} dBTP (${finalI} LUFS).`,
    );
  }
  const targetsMet = Boolean(
    Math.abs(finalI - targetLufs) <= lufsTolerance &&
    finalTp <= truePeak
  );
  const loudnessShortfallLu = Number(Math.max(0, targetLufs - finalI).toFixed(2));
  const truePeakCapped = Boolean(
    !targetsMet &&
    (tpTrimApplied || predictedHeadroomExceeded || finalTp >= truePeak - 0.35)
  );
  const note = targetsMet
    ? null
    : `Crest factor / true-peak ceiling (${truePeak} dBTP) prevented reaching ${targetLufs} LUFS within +/-${lufsTolerance} LU (actual: ${finalI} LUFS, ${finalTp} dBTP; shortfall ${loudnessShortfallLu} LU); preserved hard true-peak ceiling.`;

  return {
    applied: true,
    linear: true,
    normalization_type: 'pure_linear_gain',
    target_lufs: targetLufs,
    target_tp: truePeak,
    measured_i: measured.input_i,
    measured_tp: Number.isFinite(measured.input_tp) ? measured.input_tp : null,
    gain_db: Number(gainDb.toFixed(3)),
    output_i: m.lnI ?? m.ebI,
    output_tp: m.lnTp ?? m.ebTp,
    ebur128_i: m.ebI,
    ebur128_tp: m.ebTp,
    targets_met: targetsMet,
    true_peak_capped: truePeakCapped,
    loudness_shortfall_lu: loudnessShortfallLu,
    note,
    fallback_reason: fallbackReason,
  };
}

async function prepareMasterAudioTrack({
  voiceoverPath,
  totalDur,
  bgmKey = 'Am',
  noBgm = false,
  uiEvents = [],
  fps = 30,
  tmpDir,
}) {
  const safeFps = assertFpsRange(fps);
  const durStr = totalDur.toFixed(3);
  let voCleanPath = null;
  let hasSpeech = false;

  if (voiceoverPath && fs.existsSync(voiceoverPath)) {
    hasSpeech = true;
    voCleanPath = path.join(tmpDir, 'vo_clean.wav');
    await runCmd(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', voiceoverPath,
        '-vn',
        '-af', `aformat=sample_rates=48000:channel_layouts=stereo,highpass=f=85,acompressor=threshold=-18dB:ratio=3:attack=8:release=120:makeup=2,apad=whole_dur=${durStr},atrim=0:${durStr},asetpts=PTS-STARTPTS`,
        '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
        voCleanPath,
      ],
      { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED },
    );
  } else {
    voCleanPath = path.join(tmpDir, 'vo_silent.wav');
    writeSilenceWav(voCleanPath, totalDur);
  }

  let baseMixPath = voCleanPath;

  if (!noBgm) {
    const bedBuilt = synthesizeBed({
      duration: Math.max(1.5, totalDur + 0.2),
      bpm: 96,
      seed: 'reels-studio-3tier-pad',
      key: bgmKey || 'Am',
    });
    const bedRawPath = path.join(tmpDir, 'bgm_raw.wav');
    fs.writeFileSync(bedRawPath, bedBuilt.wavBuffer);

    const fadeOutStart = Math.max(0.1, totalDur - 0.55).toFixed(3);
    const bedMixPath = path.join(tmpDir, 'vo_bgm.wav');

    if (hasSpeech) {
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', voCleanPath,
          '-i', bedRawPath,
          '-filter_complex',
          `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${durStr},asetpts=PTS-STARTPTS,highpass=f=60,lowpass=f=950,volume=-16dB,afade=t=out:st=${fadeOutStart}:d=0.5[bgm];` +
            `[0:a]asplit=2[vo_sc][vo_main];` +
            `[bgm][vo_sc]sidechaincompress=threshold=0.015:ratio=4.5:attack=15:release=220[bgm_duck];` +
            `[vo_main][bgm_duck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`,
          '-map', '[aout]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
          bedMixPath,
        ],
        { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
    } else {
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', bedRawPath,
          '-af', `aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${durStr},asetpts=PTS-STARTPTS,highpass=f=60,lowpass=f=950,volume=-14dB,afade=t=out:st=${fadeOutStart}:d=0.5`,
          '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
          bedMixPath,
        ],
        { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
    }
    baseMixPath = bedMixPath;
  }

  let withSfxPath = baseMixPath;
  const boundedEvents = (uiEvents || []).filter((e) => Number(e.t) >= 0 && Number(e.t) <= totalDur - 0.05);
  let sfxPlan = { count: 0, events: [] };
  if (boundedEvents.length > 0) {
    withSfxPath = path.join(tmpDir, 'vo_bgm_sfx.wav');
    const sfxRes = await applyUiSfx({
      input: baseMixPath,
      events: boundedEvents,
      outPath: withSfxPath,
      leadFrames: 2,
      fps: safeFps,
      defaultGainDb: -15,
    });
    sfxPlan = { count: sfxRes.count, events: sfxRes.events };
  }

  const preMasterPath = path.join(tmpDir, 'master_pre_hp.wav');
  await runCmd(
    'ffmpeg',
    [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', withSfxPath,
      '-af', `highpass=f=45,atrim=0:${durStr},asetpts=PTS-STARTPTS`,
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      preMasterPath,
    ],
    { timeoutMs: 90_000, errorCode: ERROR_CODES.RENDER_FAILED },
  );

  const finalMasterPath = path.join(tmpDir, 'master_audio.wav');
  const measured = await measureLoudness(preMasterPath, { targetLufs: -14, truePeak: -1.5, lra: 7 });
  const normRes = await applyPass2Loudnorm(preMasterPath, finalMasterPath, totalDur, measured, {
    targetLufs: -14,
    truePeak: -1.5,
    lra: 7,
  });
  if (!normRes.applied) {
    fs.copyFileSync(preMasterPath, finalMasterPath);
  }
  return {
    masterPath: finalMasterPath,
    loudness: normRes,
    sfxPlan,
  };
}

export function buildModeBCombinedHtml({
  brand,
  accent,
  dividerColor,
  chapters,
  captions,
  totalDur,
  fps,
  mascotMode,
  rmsData,
  mouthCues,
  avatarDataUri,
  enableBlink,
  fontsDir,
}) {
  const fontFaceCss = buildFontFaceCss(fontsDir);
  const safeBrand = String(brand || DEFAULT_MASCOT_BRAND);
  const safeAccent = assertStrictHexColor(accent, 'accent');
  const safeDivider = assertStrictHexColor(dividerColor, 'dividerColor');
  const safeFps = assertFpsRange(fps);

  const chapterDivs = chapters
    .map((c, idx) => `<div class="chap-item" id="chap-${idx}" style="opacity:${idx === 0 ? '1' : '0'};">${escapeHtml(c.title)}</div>`)
    .join('\n');

  const stageFragments = chapters.map((ch, idx) => {
    const compId = ch.component || (idx === chapters.length - 1 ? 'cta-save-follow' : 'terminal-typing');
    const comp = getUiStageComponent(compId);
    const mergedProps = { ...comp.default_props, ...(ch.props || {}), brand: safeBrand };
    const pfx = `st${idx}`;
    const rendered = comp.render(mergedProps, pfx);
    const dur = Math.max(0.2, ch.end - ch.start);
    return {
      idx,
      pfx,
      start: ch.start,
      end: ch.end,
      dur,
      html: `<div class="stage-slot" id="slot-${idx}" style="opacity:${idx === 0 ? '1' : '0'};">${rendered.html}</div>`,
      css: rendered.css || '',
      seekFn: rendered.seekFn,
      uiEvents: rendered.uiEvents(ch.start, dur),
    };
  });

  const mascotSvg = buildMascotSvgMarkup({
    brand: safeBrand,
    accent: safeAccent,
    bg: '#0D0C0B',
    avatarDataUri,
    showMouth: Array.isArray(mouthCues) && mouthCues.length > 0,
    svgId: 'mascot-svg',
    idPrefix: 'mascot',
  });
  const mascotScript = buildMascotSeekScript({
    mode: mascotMode,
    duration: totalDur,
    rmsData,
    mouthCues,
    enableBlink,
  });

  const captionsData = captions.map((c) => ({
    start: c.start,
    end: c.end,
    fontSize: c.fittedFontSize || 38,
    spans: c.spans,
  }));

  const seekStageBlocks = stageFragments
    .map((sf) => `
      var s${sf.idx} = document.getElementById('slot-${sf.idx}');
      if (s${sf.idx}) {
        var inWin = t >= ${sf.start.toFixed(3)} && (t < ${sf.end.toFixed(3)} || ${sf.idx === stageFragments.length - 1 ? 'true' : 'false'});
        if (inWin) {
          s${sf.idx}.style.opacity = '1';
          s${sf.idx}.style.visibility = 'visible';
          var localT = Math.max(0, t - ${sf.start.toFixed(3)});
          var dur = ${sf.dur.toFixed(3)};
          ${sf.seekFn}
        } else {
          s${sf.idx}.style.opacity = '0';
          s${sf.idx}.style.visibility = 'hidden';
        }
      }
    `)
    .join('\n');

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=1080, height=1920" />
  <title>${escapeHtml(safeBrand)} · 3-Tier Viral Explainer</title>
  <style>
    ${fontFaceCss}
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 1080px; height: 1920px; background: #0D0C0B; overflow: hidden; }
    ${SHARED_STAGE_CSS}
    ${stageFragments.map((sf) => sf.css).join('\n')}
    #root {
      position: relative;
      width: 1080px;
      height: 1920px;
      background: #0D0C0B;
      color: #FFFFFF;
      font-family: "Be Vietnam Pro", "SF Pro Display", -apple-system, Helvetica Neue, Arial, sans-serif;
      overflow: hidden;
    }
    #header-tier {
      position: absolute;
      top: 0; left: 0; width: 1080px; height: 174px;
      background: #0D0C0B;
      padding: 34px 54px 0;
      z-index: 20;
    }
    #brand-kicker {
      font-size: 25px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #FFFFFF;
      text-transform: uppercase;
      line-height: 1.2;
    }
    #chapter-viewport {
      position: relative;
      height: 58px;
      margin-top: 8px;
      overflow: hidden;
    }
    .chap-item {
      position: absolute;
      inset: 0;
      line-height: 56px;
      font-size: 35px;
      font-weight: 800;
      letter-spacing: -0.015em;
      color: ${safeAccent};
      text-transform: uppercase;
      white-space: nowrap;
    }
    .divider-line {
      position: absolute;
      left: 0; width: 1080px; height: 6px;
      background: ${safeDivider};
      z-index: 25;
    }
    #stage-viewport {
      position: absolute;
      top: 180px; left: 0; width: 1080px; height: 970px;
      background: #0F1214;
      overflow: hidden;
      z-index: 10;
    }
    .stage-slot {
      position: absolute;
      inset: 0;
    }
    #bottom-tier {
      position: absolute;
      top: 1156px; left: 0; width: 1080px; height: 764px;
      background: #0D0C0B;
      z-index: 15;
    }
    #caption-line {
      position: absolute;
      top: 86px; left: 60px; width: 960px; height: 56px;
      display: block;
      text-align: center;
      font-weight: 800;
      font-size: 38px;
      line-height: 56px;
      white-space: pre;
      text-shadow: 0 3px 10px rgba(0,0,0,0.75);
    }
    #mascot-wrap {
      position: absolute;
      top: 184px; left: 330px; width: 420px; height: 420px;
      display: grid;
      place-items: center;
    }
    #mascot-svg {
      width: 420px;
      height: 420px;
      display: block;
    }
  </style>
</head>
<body data-duration="${totalDur.toFixed(3)}">
  <div id="root">
    <header id="header-tier">
      <div id="brand-kicker">${escapeHtml(safeBrand.toUpperCase())}</div>
      <div id="chapter-viewport">${chapterDivs}</div>
    </header>
    <div class="divider-line" style="top:174px;"></div>
    <main id="stage-viewport">
      <div class="stage-grid"></div>
      <div class="stage-vignette"></div>
      ${stageFragments.map((sf) => sf.html).join('\n')}
    </main>
    <div class="divider-line" style="top:1150px;"></div>
    <footer id="bottom-tier">
      <div id="caption-line"></div>
      <div id="mascot-wrap">${mascotSvg}</div>
    </footer>
  </div>
  <script>
    window.DURATION = ${totalDur.toFixed(3)};
    window.FPS = ${safeFps};
    var CHAPTERS_META = ${safeJsonForScript(chapters.map((c, idx) => ({ idx, start: c.start, end: c.end, title: c.title })))};
    var CAPTIONS_DATA = ${safeJsonForScript(captionsData)};
    var ACCENT_COLOR = ${safeJsonForScript(safeAccent)};
    ${mascotScript}
    function updateHeaderAndCaptions(t) {
      for (var i = 0; i < CHAPTERS_META.length; i++) {
        var c = CHAPTERS_META[i];
        var el = document.getElementById('chap-' + c.idx);
        if (!el) continue;
        var active = t >= c.start && (t < c.end || i === CHAPTERS_META.length - 1);
        el.style.opacity = active ? '1' : '0';
        if (c.title.length > 36) el.style.fontSize = '29px';
        else if (c.title.length > 30) el.style.fontSize = '32px';
      }
      var capEl = document.getElementById('caption-line');
      if (capEl) {
        var found = null;
        var foundIdx = -1;
        for (var j = 0; j < CAPTIONS_DATA.length; j++) {
          if (t >= CAPTIONS_DATA[j].start && t <= CAPTIONS_DATA[j].end) {
            found = CAPTIONS_DATA[j];
            foundIdx = j;
            break;
          }
        }
        if (!found) {
          capEl.textContent = '';
          capEl.removeAttribute('data-cache');
          capEl.style.opacity = '0';
        } else {
          capEl.style.opacity = '1';
          capEl.style.fontSize = (found.fontSize || 38) + 'px';
          var cacheKey = foundIdx + ':' + found.start + ':' + found.end;
          if (capEl.getAttribute('data-cache') !== cacheKey) {
            capEl.textContent = '';
            for (var k = 0; k < found.spans.length; k++) {
              var sp = found.spans[k];
              var spEl = document.createElement('span');
              spEl.style.color = sp.highlight ? ACCENT_COLOR : '#FFFFFF';
              spEl.textContent = sp.text;
              capEl.appendChild(spEl);
            }
            capEl.setAttribute('data-cache', cacheKey);
          }
        }
      }
    }
    window.seek = function(tRaw) {
      var t = Math.max(0, Math.min(${totalDur.toFixed(3)}, Number(tRaw) || 0));
      updateHeaderAndCaptions(t);
      ${seekStageBlocks}
      updateMascotRig(t);
    };
    window.seek(0);
    window.ready = true;
  </script>
</body>
</html>
`;

  const allUiEvents = stageFragments.flatMap((sf) => sf.uiEvents);
  return { html, allUiEvents };
}

function renderVideoMdDoc({ mode, brand, fps = 30, dividerColor = '#E73518', totalDur, chapters, captions, uiEvents, outPath }) {
  const lines = [
    `# ${path.basename(outPath)}.VIDEO.md · ${brand} 3-Tier Viral Mascot Explainer (${mode === 'ui-stage' ? 'Mode B: UI Stage' : 'Mode A: Jetlag'})`,
    '',
    `- **Thương hiệu:** ${brand}`,
    `- **Định dạng:** 1080x1920 (9:16), ${fps}fps, -14 LUFS`,
    `- **Thời lượng:** ${totalDur.toFixed(2)}s`,
    `- **Tệp xuất:** ${path.basename(outPath)}`,
    `- **Bố cục 3 tầng dọc:** Header \`0..173px\` · Vạch \`6px ${dividerColor}\` · Proof Stage \`180..1149px (1080x970)\` · Vạch \`6px ${dividerColor}\` · Subtitle + Mascot \`1156..1919px\``,
    '',
    '## Danh sách Chương (Chapters)',
    ...chapters.map((c, i) => `${i + 1}. \`${c.start.toFixed(2)}s - ${c.end.toFixed(2)}s\`: **${c.title}**${c.component ? ` (\`${c.component}\`)` : ''}`),
    '',
    '## Phụ đề 1 Dòng 2 Màu (viral-1line-dual)',
    ...captions.map((c, i) => `${i + 1}. \`${c.start.toFixed(2)}s - ${c.end.toFixed(2)}s\` (${c.wordCount} từ, ~${c.estWidthPx}px): ${c.text}`),
    '',
    '## UI Micro-SFX Events (đặt sớm 2 frame)',
    ...(uiEvents.length
      ? uiEvents.map((e, i) => `${i + 1}. \`t=${Number(e.t).toFixed(3)}s\` · \`${e.type}\` (${e.gain_db ?? -15} dB)`)
      : ['- Không có sự kiện UI rời rạc']),
    '',
  ];
  return `${lines.join('\n')}`;
}

export async function runJetlagRepurpose({
  mode = 'auto',
  clipPath = '',
  planInput = null,
  stagesInput = null,
  voiceoverPath = '',
  scriptInput = '',
  mascotMode = 'loop',
  mouthCuesPath = '',
  avatarPath = '',
  brand = DEFAULT_MASCOT_BRAND,
  accent,
  dividerColor,
  bgmKey = 'Am',
  noBgm = false,
  enableBlink = true,
  fontsDir = '',
  fps = 30,
  contactSheetPath = '',
  outPath = '',
  dryRun = false,
  runCmdRunner = null,
} = {}) {
  const planRes = typeof planInput === 'string' || typeof planInput === 'boolean'
    ? readJsonArg(planInput, '--plan')
    : { data: planInput ? assertPlainObject(planInput, 'plan') : {}, sourcePath: '' };
  const plan = planRes.data ? assertPlainObject(planRes.data, '--plan') : {};
  const planSourcePath = planRes.sourcePath;

  const stagesRes = typeof stagesInput === 'string' || typeof stagesInput === 'boolean'
    ? readJsonArg(stagesInput, '--stages')
    : { data: stagesInput, sourcePath: '' };
  const stages = stagesRes.data ?? null;
  const stagesSourcePath = stagesRes.sourcePath;
  if (stages !== null && !Array.isArray(stages)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--stages must be a JSON array');
  }
  if (plan.stages !== undefined && !Array.isArray(plan.stages)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'plan.stages must be an array');
  }
  if (plan.chapters !== undefined && !Array.isArray(plan.chapters)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'plan.chapters must be an array');
  }
  if (plan.captions !== undefined && !Array.isArray(plan.captions)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'plan.captions must be an array');
  }
  if (plan.ui_events !== undefined && !Array.isArray(plan.ui_events)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'plan.ui_events must be an array');
  }
  if (plan.highlight_words !== undefined && !Array.isArray(plan.highlight_words)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'plan.highlight_words must be an array');
  }
  if (plan.duration !== undefined && plan.duration !== null) {
    assertDurationValue(plan.duration, { allowZero: true, label: 'plan.duration' });
  }

  const safeFps = assertFpsRange(fps);
  const resolvedMascotMode = String(mascotMode || 'loop').toLowerCase().trim();
  if (resolvedMascotMode !== 'loop' && resolvedMascotMode !== 'rms') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown mascot-mode "${mascotMode}" (valid: loop, rms)`);
  }

  const resolvedBrand = String(brand || plan?.brand || DEFAULT_MASCOT_BRAND).trim() || DEFAULT_MASCOT_BRAND;
  const rawAccent = accent !== undefined ? accent : (plan?.accent !== undefined ? plan.accent : '#E85A2A');
  const rawDivider = dividerColor !== undefined ? dividerColor : (plan?.divider_color !== undefined ? plan.divider_color : '#E73518');
  const resolvedAccent = assertStrictHexColor(rawAccent, 'accent');
  const resolvedDivider = assertStrictHexColor(rawDivider, 'dividerColor');
  const resolvedBgmKey = String(bgmKey || plan?.bgm_key || 'Am').trim();

  let resolvedMode = String(mode || 'auto').toLowerCase().trim();
  if (resolvedMode === 'auto') {
    resolvedMode = clipPath ? 'jetlag' : ((stages || plan?.stages) ? 'ui-stage' : 'jetlag');
  }
  if (resolvedMode !== 'jetlag' && resolvedMode !== 'ui-stage') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown mode "${mode}" (valid: jetlag, ui-stage, auto)`);
  }

  let absClip = '';
  let clipMeta = null;
  if (resolvedMode === 'jetlag') {
    if (!clipPath) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--clip <demo.mp4> is required for jetlag mode');
    }
    assertSafeJetlagPath(clipPath, 'Source clip', { mustExist: true });
    const checkedClip = assertRegularFileNoSymlink(clipPath, 'Source clip');
    absClip = checkedClip.abs;
    clipMeta = await probeMedia(absClip);
  }

  let scriptText = String(plan?.script || '');
  const scriptSourcePaths = [];
  if (scriptInput) {
    const rawS = String(scriptInput);
    if (rawS.startsWith('@')) {
      assertSafeJetlagPath(rawS.slice(1), 'Script file', { mustExist: true });
      const checkedScript = assertRegularFileNoSymlink(rawS.slice(1), 'Script file');
      scriptSourcePaths.push(checkedScript.abs);
      scriptText = fs.readFileSync(checkedScript.abs, 'utf8');
    } else {
      scriptText = rawS;
    }
  }

  let absVoice = '';
  let voDur = 0;
  if (voiceoverPath) {
    assertSafeJetlagPath(voiceoverPath, 'Voiceover file', { mustExist: true });
    const checkedVoice = assertRegularFileNoSymlink(voiceoverPath, 'Voiceover file');
    absVoice = checkedVoice.abs;
    const voMeta = await probeMedia(absVoice);
    if (!voMeta.audioStream || !Number.isFinite(voMeta.duration) || voMeta.duration <= 0.01) {
      throw new ReelsStudioError(
        ERROR_CODES.SOURCE_INVALID,
        `Voiceover has no playable audio stream or zero duration: ${voiceoverPath}`,
      );
    }
    voDur = voMeta.duration;
  }

  // Validate mascot avatar, mouth cues, and fonts BEFORE dryRun returns
  let absMouthCues = '';
  if (mouthCuesPath) {
    absMouthCues = assertSafeJetlagPath(mouthCuesPath, 'Mouth cues file', { mustExist: true });
  }
  let absAvatar = '';
  if (avatarPath) {
    absAvatar = assertSafeJetlagPath(avatarPath, 'Avatar file', { mustExist: true, leafErrorCode: ERROR_CODES.SOURCE_INVALID });
  }
  let absFontsDir = '';
  if (fontsDir) {
    absFontsDir = assertSafeJetlagPath(fontsDir, 'Fonts directory', { mustExist: true, expectDir: true });
  }
  const mouthCues = absMouthCues ? parseRhubarbMouthCues(absMouthCues) : [];
  const avatarDataUri = absAvatar ? encodeAvatarToDataUri(absAvatar) : null;
  if (absFontsDir) buildFontFaceCss(absFontsDir);

  // Estimate duration when voiceover is generated or omitted
  let totalDur = Number(plan?.duration || 0);
  if (voDur > 0.3) {
    totalDur = voDur + 0.4;
  } else if (!(totalDur > 0)) {
    const stArr = Array.isArray(stages) ? stages : (Array.isArray(plan?.stages) ? plan.stages : null);
    if (stArr && stArr.length) {
      totalDur = stArr.reduce((acc, s, idx) => {
        assertPlainObject(s, `stages[${idx}]`);
        const comp = getUiStageComponent(String(s.component || s.id || 'terminal-typing'));
        return acc + (Number(s.duration) > 0 ? Number(s.duration) : comp.default_duration);
      }, 0);
    } else if (scriptText.trim()) {
      const words = scriptText.trim().split(/\s+/).filter(Boolean).length;
      totalDur = Math.max(6, words / 3.4 + 1.0);
    } else if (clipMeta?.duration) {
      totalDur = Math.max(4, clipMeta.duration + 3.8);
    } else {
      totalDur = 12;
    }
  }
  totalDur = Number(Math.max(3.0, totalDur).toFixed(3));

  function buildTimeline(durSec, { forceRescale = false } = {}) {
    const chapters = resolveChapterAndStageTimings(plan, stages, durSec, { forceRescale });
    const captions = buildCaptionsFromPlan(plan, chapters, durSec, scriptText, resolvedAccent, { forceRescale });
    const chapterEvents = chapters
      .slice(1)
      .map((c) => ({ type: 'ui-chapter-tick', t: Number(c.start.toFixed(3)), gain_db: -16 }));
    const customEvents = Array.isArray(plan?.ui_events) ? plan.ui_events : [];
    const combinedUiEvents = [...chapterEvents, ...customEvents];
    if (resolvedMode === 'ui-stage') {
      for (const ch of chapters) {
        const comp = getUiStageComponent(ch.component || 'terminal-typing');
        const frag = comp.render({ ...comp.default_props, ...(ch.props || {}), brand: resolvedBrand }, `ev${ch.index}`);
        combinedUiEvents.push(...frag.uiEvents(ch.start, Math.max(0.2, ch.end - ch.start)));
      }
    } else if (chapters.length > 0) {
      const lastChap = chapters[chapters.length - 1];
      const ctaComp = getUiStageComponent('cta-save-follow');
      const frag = ctaComp.render({ ...ctaComp.default_props, ...(lastChap.props || {}), brand: resolvedBrand }, 'ev_cta');
      combinedUiEvents.push(...frag.uiEvents(lastChap.start, Math.max(1.5, lastChap.end - lastChap.start)));
    }
    const sfxSchedule = scheduleUiSfxEvents(combinedUiEvents, { leadFrames: 2, fps: safeFps, defaultGainDb: -15 });
    return { chapters, captions, combinedUiEvents, sfxSchedule };
  }

  let timeline = buildTimeline(totalDur);

  if (outPath) {
    assertSafeJetlagPath(outPath, '--out', { mustExist: false });
  }
  if (contactSheetPath) {
    assertSafeJetlagPath(contactSheetPath, '--contact-sheet', { mustExist: false });
  }

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      mode: resolvedMode,
      brand: resolvedBrand,
      mascot_mode: resolvedMascotMode,
      duration_sec: totalDur,
      fps: safeFps,
      chapters_count: timeline.chapters.length,
      chapters: timeline.chapters,
      captions_count: timeline.captions.length,
      captions: timeline.captions,
      ui_sfx_scheduled: timeline.sfxSchedule,
      has_voiceover: Boolean(absVoice),
      will_synthesize_tts: Boolean(!absVoice && scriptText.trim()),
      has_custom_avatar: Boolean(avatarDataUri),
      mouth_cues_count: mouthCues.length,
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
    };
  }

  if (!outPath) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <final.mp4> is required when not using --dry-run');
  }
  const sources = [
    planSourcePath,
    stagesSourcePath,
    absClip,
    absVoice,
    absMouthCues,
    absAvatar,
    ...scriptSourcePaths,
  ].filter(Boolean);
  const absOut = guardNotOverwriteSource(outPath, sources);
  const outParsed = path.parse(absOut);
  const videoMdPath = guardNotOverwriteSource(path.join(outParsed.dir, `${outParsed.name}.VIDEO.md`), [...sources, absOut]);
  const provenancePath = guardNotOverwriteSource(`${absOut}.provenance.json`, [...sources, absOut, videoMdPath]);
  const absSheet = contactSheetPath
    ? guardNotOverwriteSource(contactSheetPath, [...sources, absOut, videoMdPath, provenancePath])
    : '';

  const renderSummary = await withSafeTempDir('reels-jetlag', async (tmpDir) => {
    let workingVoice = absVoice;
    if (!workingVoice && scriptText.trim() && typeof runCmdRunner === 'function') {
      const synthWav = path.join(tmpDir, 'vo_tts.wav');
      await runCmdRunner('tts', [], {
        text: scriptText,
        out: synthWav,
        provider: 'auto',
        emotion: 'storyteller',
      });
      if (fs.existsSync(synthWav)) {
        workingVoice = synthWav;
        const m = await probeMedia(workingVoice);
        if (m.duration > 0.3) {
          const newDur = Number((m.duration + 0.4).toFixed(3));
          if (Math.abs(newDur - totalDur) > 0.05) {
            totalDur = newDur;
            timeline = buildTimeline(totalDur, { forceRescale: true });
          }
        }
      }
    }

    const masterAudio = await prepareMasterAudioTrack({
      voiceoverPath: workingVoice,
      totalDur,
      bgmKey: resolvedBgmKey,
      noBgm,
      uiEvents: timeline.combinedUiEvents,
      fps: safeFps,
      tmpDir,
    });

    const stagedMp4 = path.join(tmpDir, 'final_3tier.mp4');

    if (resolvedMode === 'ui-stage') {
      const rmsSource = workingVoice || masterAudio.masterPath;
      const rmsData = resolvedMascotMode === 'rms'
        ? await computeAudioRms30fps(rmsSource, {
            fps: safeFps,
            chapterStarts: timeline.chapters.slice(1).map((c) => c.start),
            enableBlink,
          })
        : {
            fps: safeFps,
            duration: totalDur,
            frames: [0],
            blinks: enableBlink ? [1.45] : [],
            glances: [],
          };

      const built = buildModeBCombinedHtml({
        brand: resolvedBrand,
        accent: resolvedAccent,
        dividerColor: resolvedDivider,
        chapters: timeline.chapters,
        captions: timeline.captions,
        totalDur,
        fps: safeFps,
        mascotMode: resolvedMascotMode,
        rmsData,
        mouthCues,
        avatarDataUri,
        enableBlink,
        fontsDir,
      });

      const htmlPath = path.join(tmpDir, 'mode_b_3tier.html');
      fs.writeFileSync(htmlPath, built.html, 'utf8');

      const pyBin = whichBin(['python3', 'python']);
      const rendererPath = path.join(REPO_ROOT, 'scripts', 'render-html-motion.py');
      if (!pyBin || !fs.existsSync(rendererPath)) {
        throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'python3 + render-html-motion.py required for Mode B render', { exitCode: 2 });
      }
      const pyArgs = [
        rendererPath,
        htmlPath,
        '--out', stagedMp4,
        '--width', '1080',
        '--height', '1920',
        '--fps', String(safeFps),
        '--duration', String(totalDur),
        '--audio', masterAudio.masterPath,
      ];
      await runCmd(pyBin, pyArgs, { timeoutMs: Math.max(600_000, Math.min(1_800_000, Math.ceil(totalDur * safeFps * 1250))), errorCode: ERROR_CODES.RENDER_FAILED });
    } else {
      // Mode A: Jetlag composite around source clip + CTA end-card + 3-tier wrapper
      const chapters = timeline.chapters;
      const captions = timeline.captions;
      const ctaDur = chapters.length > 1
        ? Math.max(1.8, chapters[chapters.length - 1].end - chapters[chapters.length - 1].start)
        : Math.min(3.8, Math.max(1.8, totalDur * 0.25));
      const clipBodyDur = Math.max(1.0, Number((totalDur - ctaDur).toFixed(3)));
      const actualCtaDur = Number((totalDur - clipBodyDur).toFixed(3));

      const bodyStageMp4 = path.join(tmpDir, 'stage_body.mp4');
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-stream_loop', '-1',
          '-i', absClip,
          '-t', clipBodyDur.toFixed(3),
          '-an',
          '-vf', `scale=1080:970:force_original_aspect_ratio=decrease,pad=1080:970:(ow-iw)/2:(oh-ih)/2:color=#08080C,fps=${safeFps},setsar=1,format=yuv420p`,
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
          bodyStageMp4,
        ],
        { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );

      const ctaStageMp4 = path.join(tmpDir, 'stage_cta.mp4');
      const lastChap = chapters[chapters.length - 1] || {};
      await renderUiStage({
        component: 'cta-save-follow',
        props: { ...(lastChap.props || {}), brand: resolvedBrand },
        outPath: ctaStageMp4,
        duration: actualCtaDur,
        fps: safeFps,
        width: 1080,
        height: 970,
        brand: resolvedBrand,
        fontsDir,
      });

      const stageConcatList = path.join(tmpDir, 'stage_concat.txt');
      fs.writeFileSync(
        stageConcatList,
        `file '${bodyStageMp4.replace(/'/g, "'\\''")}'\nfile '${ctaStageMp4.replace(/'/g, "'\\''")}'\n`,
        'utf8',
      );
      const stageCombinedMp4 = path.join(tmpDir, 'stage_combined.mp4');
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'concat', '-safe', '0', '-i', stageConcatList,
          '-vf', `fps=${safeFps},scale=1080:970,setsar=1,format=yuv420p`,
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
          stageCombinedMp4,
        ],
        { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );

      // Header PNGs per chapter -> ffconcat
      const rsvgBin = detectRsvgBin();
      const headerDir = path.join(tmpDir, 'headers');
      fs.mkdirSync(headerDir, { recursive: true });
      const headerLines = ['ffconcat version 1.0'];
      let lastHeaderPng = '';
      for (let i = 0; i < chapters.length; i++) {
        const ch = chapters[i];
        const dt = Math.max(0.1, (ch.end - ch.start));
        const hPng = path.join(headerDir, `chap_${i}.png`);
        renderHeaderPng(rsvgBin, hPng, { brand: resolvedBrand, chapterTitle: ch.title, accent: resolvedAccent });
        headerLines.push(`file '${hPng.replace(/'/g, "'\\''")}'`);
        headerLines.push(`duration ${dt.toFixed(3)}`);
        lastHeaderPng = hPng;
      }
      if (lastHeaderPng) {
        headerLines.push(`file '${lastHeaderPng.replace(/'/g, "'\\''")}'`);
      }
      const headerConcatPath = path.join(headerDir, 'headers.ffconcat');
      fs.writeFileSync(headerConcatPath, `${headerLines.join('\n')}\n`, 'utf8');

      // Mascot overlay video
      const mascotMp4 = path.join(tmpDir, 'mascot.mp4');
      const useRms = resolvedMascotMode === 'rms';
      await renderMascotHost({
        mode: useRms ? 'rms' : 'loop',
        audioPath: useRms ? (workingVoice || masterAudio.masterPath) : '',
        mouthCuesPath,
        brand: resolvedBrand,
        avatarPath,
        accent: resolvedAccent,
        bg: '#0D0C0B',
        width: 420,
        height: 420,
        fps: safeFps,
        duration: useRms ? totalDur : 2.0,
        enableBlink,
        outPath: mascotMp4,
      });

      // Viral 1-line dual-color subtitles ASS
      const assObj = buildViral1LineDualAss(captions, {
        width: 1080,
        height: 1920,
        accentColor: resolvedAccent,
        baselineYRatio: 0.662,
      });
      const assPath = path.join(tmpDir, 'viral_subs.ass');
      fs.writeFileSync(assPath, assObj.assText, 'utf8');

      const ffArgs = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', `color=c=#0D0C0B:s=1080x1920:r=${safeFps}:d=${totalDur.toFixed(3)}`,
        '-i', stageCombinedMp4,
        '-f', 'concat', '-safe', '0', '-i', headerConcatPath,
        '-stream_loop', '-1', '-i', mascotMp4,
        '-i', masterAudio.masterPath,
      ];

      const vFilters = [
        `[0:v]drawbox=x=0:y=174:w=1080:h=6:color=${resolvedDivider}:t=fill,drawbox=x=0:y=1150:w=1080:h=6:color=${resolvedDivider}:t=fill[v_bg]`,
        `[v_bg][2:v]overlay=0:0:eof_action=pass[v_hdr]`,
        `[v_hdr][1:v]overlay=0:180:shortest=1[v_stg]`,
        `[v_stg][3:v]overlay=330:1360:shortest=1[v_msc]`,
      ];

      const subRes = appendSubtitleBurnFilter({
        assPath,
        escapeFilterPath: escapeFfmpegFilterPath,
        ffArgs,
        vFilters,
        curV: 'v_msc',
        outTag: 'v_final',
        width: 1080,
        height: 1920,
        duration: totalDur,
        tmpDir,
        preset: 'viral-1line-dual',
        accentColor: resolvedAccent,
        yCenter: 1272,
      });

      ffArgs.push(
        '-filter_complex', vFilters.join(';'),
        '-map', `[${subRes.outTag}]`,
        '-map', '4:a:0',
        '-t', totalDur.toFixed(3),
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
        '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
        '-movflags', '+faststart',
        stagedMp4,
      );

      await runCmd('ffmpeg', ffArgs, { timeoutMs: 240_000, errorCode: ERROR_CODES.RENDER_FAILED });
    }

    {
      const aacBitrate = resolvedMode === 'ui-stage' ? '256k' : '192k';
      const targetTp = -1.5;
      const expectGatedLoudness = Boolean(masterAudio.loudness?.applied && !masterAudio.loudness?.peak_only_ungated);
      const readPostAacStats = async (mp4Path) => {
        const postEb = await measureEbur128(mp4Path);
        const postLn = await measureLoudness(mp4Path, { targetLufs: -14, truePeak: targetTp, lra: 7 });
        const postVol = (!expectGatedLoudness || postLn?.silent || !Number.isFinite(postEb?.input_tp) || postEb?.tp_missing === true)
          ? await measureVolumeDetect(mp4Path)
          : null;
        const ebTp = postEb?.ok === true && postEb.tp_missing !== true && Number.isFinite(postEb?.input_tp)
          ? Number(postEb.input_tp)
          : null;
        const lnTp = Number.isFinite(postLn?.input_tp) ? Number(postLn.input_tp) : null;
        const volNonSilentDb = postVol?.ok === true && Number.isFinite(postVol?.max_volume_db) && !postVol.digital_silence
          ? Number(postVol.max_volume_db)
          : null;
        const finitePeaks = [ebTp, lnTp, volNonSilentDb].filter((x) => Number.isFinite(x));

        const hasEb = postEb?.ok === true && postEb?.invalid !== true && postEb.tp_missing !== true && Number.isFinite(postEb?.input_i) && Number.isFinite(ebTp);
        const hasLn = !postLn?.invalid && !postLn?.silent && Number.isFinite(postLn?.input_i) && Number.isFinite(lnTp);
        if (expectGatedLoudness) {
          const effTp = hasEb && hasLn ? Math.max(ebTp, lnTp) : null;
          const effI = hasEb && hasLn ? postLn.input_i : null;
          const observedPeak = finitePeaks.length ? Math.max(...finitePeaks) : null;
          return { postEb, postLn, postVol, effTp, effI, observedPeak, verifiedSilence: false };
        }

        const verifiedSilence =
          finitePeaks.length === 0 &&
          postLn?.invalid !== true &&
          postEb?.invalid !== true &&
          isVerifiedDigitalSilence(postEb, postVol, postLn);
        if (verifiedSilence) {
          return { postEb, postLn, postVol, effTp: null, effI: null, observedPeak: null, verifiedSilence: true };
        }
        if (postEb?.ok === true && postEb.tp_missing !== true && postVol?.ok === true && Number.isFinite(ebTp)) {
          const effTp = Math.max(...[ebTp, lnTp, volNonSilentDb].filter((x) => Number.isFinite(x)));
          const effI = Number.isFinite(postLn?.input_i)
            ? Number(postLn.input_i)
            : (Number.isFinite(postEb?.input_i) ? Number(postEb.input_i) : null);
          return { postEb, postLn, postVol, effTp, effI, observedPeak: effTp, verifiedSilence: false };
        }
        return {
          postEb,
          postLn,
          postVol,
          effTp: null,
          effI: null,
          observedPeak: finitePeaks.length ? Math.max(...finitePeaks) : null,
          verifiedSilence: false,
        };
      };

      let post = await readPostAacStats(stagedMp4);
      let postAacTrimDb = 0;

      for (let iter = 0; iter < 2; iter++) {
        if (post.verifiedSilence || !Number.isFinite(post.effTp) || post.effTp <= targetTp) break;
        const trimDb = Number((post.effTp - targetTp + 0.15).toFixed(3));
        postAacTrimDb = Number((postAacTrimDb + trimDb).toFixed(3));
        const tpSafeMp4 = path.join(tmpDir, `staged_tptrim_${iter}.mp4`);
        await runCmd(
          'ffmpeg',
          [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-i', stagedMp4,
            '-c:v', 'copy',
            '-af', `volume=-${trimDb}dB`,
            '-c:a', 'aac', '-b:a', aacBitrate, '-ar', '48000', '-ac', '2',
            '-movflags', '+faststart',
            tpSafeMp4,
          ],
          { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
        );
        fs.renameSync(tpSafeMp4, stagedMp4);
        post = await readPostAacStats(stagedMp4);
      }

      if (expectGatedLoudness) {
        if (!Number.isFinite(post.effI) || !Number.isFinite(post.effTp)) {
          if (fs.existsSync(stagedMp4)) fs.unlinkSync(stagedMp4);
          throw new ReelsStudioError(
            ERROR_CODES.RENDER_FAILED,
            `Post-AAC verification failed: non-finite loudness or true-peak measurement on staged MP4 (loudness=${post.effI}, true_peak=${post.effTp}).`,
          );
        }
        if (post.effTp > targetTp) {
          if (fs.existsSync(stagedMp4)) fs.unlinkSync(stagedMp4);
          throw new ReelsStudioError(
            ERROR_CODES.RENDER_FAILED,
            `Post-AAC output exceeded hard true-peak ceiling (${targetTp} dBTP) after ${postAacTrimDb} dB linear trim: measured ${post.effTp} dBTP (${post.effI} LUFS).`,
          );
        }

        const finalTargetsMet = Math.abs(post.effI - (-14)) <= 0.5 && post.effTp <= targetTp;
        const finalShortfall = Number(Math.max(0, -14 - post.effI).toFixed(2));
        masterAudio.loudness = {
          ...masterAudio.loudness,
          output_i: post.effI,
          output_tp: Number.isFinite(post.postLn?.input_tp) ? post.postLn.input_tp : post.effTp,
          ebur128_i: Number.isFinite(post.postEb?.input_i) ? post.postEb.input_i : null,
          ebur128_tp: Number.isFinite(post.postEb?.input_tp) ? post.postEb.input_tp : null,
          post_aac_trim_db: postAacTrimDb,
          targets_met: finalTargetsMet,
          true_peak_capped: Boolean(!finalTargetsMet && (postAacTrimDb > 0 || masterAudio.loudness.true_peak_capped)),
          loudness_shortfall_lu: finalShortfall,
          note: finalTargetsMet
            ? null
            : `Post-AAC true-peak ceiling (${targetTp} dBTP) kept while loudness reached ${post.effI} LUFS (${post.effTp} dBTP; shortfall ${finalShortfall} LU).`,
        };
      } else if (post.verifiedSilence) {
        masterAudio.loudness = {
          ...masterAudio.loudness,
          verified_silence: true,
          post_aac_trim_db: postAacTrimDb,
        };
      } else {
        if (!Number.isFinite(post.effTp)) {
          if (fs.existsSync(stagedMp4)) fs.unlinkSync(stagedMp4);
          throw new ReelsStudioError(
            ERROR_CODES.RENDER_FAILED,
            `Post-AAC verification failed: non-finite or inconsistent true-peak measurement on staged MP4 (ebur128_tp=${post.postEb?.input_tp ?? 'null'}, tp_missing=${Boolean(post.postEb?.tp_missing)}, loudnorm_tp=${post.postLn?.input_tp ?? 'null'}, observed_peak=${post.observedPeak ?? 'null'}).`,
          );
        }
        if (post.effTp > targetTp) {
          if (fs.existsSync(stagedMp4)) fs.unlinkSync(stagedMp4);
          throw new ReelsStudioError(
            ERROR_CODES.RENDER_FAILED,
            `Post-AAC output exceeded hard true-peak ceiling (${targetTp} dBTP) after ${postAacTrimDb} dB linear trim: measured ${post.effTp} dBTP.`,
          );
        }
        masterAudio.loudness = {
          ...masterAudio.loudness,
          applied: true,
          linear: true,
          normalization_type: masterAudio.loudness?.normalization_type || 'pure_linear_gain',
          peak_only_ungated: true,
          verified_silence: false,
          output_i: post.effI,
          output_tp: post.effTp,
          ebur128_i: Number.isFinite(post.postEb?.input_i) ? post.postEb.input_i : null,
          ebur128_tp: Number.isFinite(post.postEb?.input_tp) ? post.postEb.input_tp : null,
          post_aac_trim_db: postAacTrimDb,
          targets_met: false,
          true_peak_capped: true,
          loudness_shortfall_lu: null,
          note: `Post-AAC ungated true-peak ceiling (${targetTp} dBTP) kept (measured ${post.effTp} dBTP).`,
        };
      }
    }

    let stagedSheet = '';
    if (absSheet) {
      stagedSheet = path.join(tmpDir, `staged_contact_sheet${path.extname(absSheet) || '.jpg'}`);
      const sampleFps = (12.0 / Math.max(totalDur, 0.5)).toFixed(4);
      await runCmd(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', stagedMp4,
          '-vf', `fps=${sampleFps},scale=360:-1,tile=4x3:padding=6:color=#0b0f19`,
          '-frames:v', '1',
          stagedSheet,
        ],
        { timeoutMs: 60_000, errorCode: ERROR_CODES.RENDER_FAILED },
      );
    }

    publishStagedFile(stagedMp4, absOut, { sources });
    if (stagedSheet && absSheet) {
      publishStagedFile(stagedSheet, absSheet, { sources: [...sources, absOut, videoMdPath, provenancePath] });
    }
    return {
      loudness: masterAudio.loudness,
      sfxCount: masterAudio.sfxPlan.count,
    };
  });

  const videoMdText = renderVideoMdDoc({
    mode: resolvedMode,
    brand: resolvedBrand,
    fps: safeFps,
    dividerColor: resolvedDivider,
    totalDur,
    chapters: timeline.chapters,
    captions: timeline.captions,
    uiEvents: timeline.combinedUiEvents,
    outPath: absOut,
  });
  safeWriteText(videoMdPath, videoMdText, { sources: [...sources, absOut] });

  const provPath = writeProvenance(absOut, {
    command: 'jetlag-repurpose',
    sources,
    settings: {
      mode: resolvedMode,
      brand: resolvedBrand,
      mascot_mode: resolvedMascotMode,
      duration_sec: totalDur,
      fps: safeFps,
      chapters_count: timeline.chapters.length,
      captions_count: timeline.captions.length,
      loudness: renderSummary.loudness,
      sfx_count: renderSummary.sfxCount,
    },
  });

  const outMeta = await probeMedia(absOut);
  return {
    ok: true,
    command: 'jetlag-repurpose',
    mode: resolvedMode,
    brand: resolvedBrand,
    mascot_mode: resolvedMascotMode,
    out: absOut,
    out_sha256: sha256File(absOut),
    provenance: provPath,
    video_md: videoMdPath,
    contact_sheet: absSheet || null,
    resolution: { width: outMeta.width, height: outMeta.height },
    fps: outMeta.fps,
    duration_sec: outMeta.duration,
    chapters_count: timeline.chapters.length,
    captions_count: timeline.captions.length,
    ui_sfx_count: renderSummary.sfxCount,
    loudness: renderSummary.loudness,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
  };
}

export default {
  name: 'jetlag-repurpose',
  version: VERSION,
  provides: ['jetlag-repurpose'],
  needs: ['env', 'video', 'audio', 'speech', 'scenes', 'tonal-sfx', 'mascot-host', 'ui-stage-kit'],

  register(api) {
    api.registerService('jetlag-repurpose', {
      runJetlagRepurpose,
      applyPass2Loudnorm,
      measureEbur128,
    });

    api.registerCommand({
      name: 'jetlag-repurpose',
      summary: 'Wrap demo clip (Mode A) or ui-stage-kit components (Mode B) into 3-tier 1080x1920 vertical mascot explainer',
      usage: 'reels-studio jetlag-repurpose [--mode jetlag|ui-stage|auto] [--clip demo.mp4] [--stages stages.json] [--plan plan.json] [--voiceover vo.wav] [--script text|@file] [--mascot-mode loop|rms] [--brand "Reels Studio"] [--out out.mp4] [--dry-run]',
      async run({ flags, run }) {
        return runJetlagRepurpose({
          mode: flags.mode ? String(flags.mode) : 'auto',
          clipPath: flags.clip ? String(flags.clip) : '',
          planInput: flags.plan !== undefined ? flags.plan : null,
          stagesInput: flags.stages !== undefined ? flags.stages : null,
          voiceoverPath: flags.voiceover ? String(flags.voiceover) : '',
          scriptInput: flags.script ? String(flags.script) : '',
          mascotMode: flags['mascot-mode'] ? String(flags['mascot-mode']) : 'loop',
          mouthCuesPath: flags['mouth-cues'] ? String(flags['mouth-cues']) : '',
          avatarPath: flags.avatar ? String(flags.avatar) : '',
          brand: flags.brand ? String(flags.brand) : DEFAULT_MASCOT_BRAND,
          accent: flags.accent !== undefined ? flags.accent : undefined,
          dividerColor: flags['divider-color'] !== undefined ? flags['divider-color'] : undefined,
          bgmKey: flags['bgm-key'] ? String(flags['bgm-key']) : 'Am',
          noBgm: Boolean(flags['no-bgm']),
          enableBlink: !flags['no-blink'],
          fontsDir: flags['fonts-dir'] ? String(flags['fonts-dir']) : '',
          fps: flags.fps !== undefined ? flags.fps : 30,
          contactSheetPath: flags['contact-sheet'] ? String(flags['contact-sheet']) : '',
          outPath: flags.out ? String(flags.out) : '',
          dryRun: Boolean(flags['dry-run']),
          runCmdRunner: run,
        });
      },
    });

    api.registerMcpTool({
      name: 'reels_jetlag_repurpose',
      description: 'Produce 3-tier vertical 1080x1920 viral mascot explainer (Mode A demo clip or Mode B ui-stage-kit components) with customizable branding, 1-line dual-color subtitles, 20 UI micro-SFX, and -14 LUFS master',
      inputSchema: {
        type: 'object',
        properties: {
          mode: { type: 'string', description: 'auto | jetlag | ui-stage' },
          clip: { type: 'string' },
          plan: { type: 'string' },
          stages: { type: 'string' },
          voiceover: { type: 'string' },
          script: { type: 'string' },
          mascot_mode: { type: 'string', description: 'loop | rms' },
          mouth_cues: { type: 'string' },
          avatar: { type: 'string' },
          brand: { type: 'string' },
          accent: { type: 'string' },
          divider_color: { type: 'string' },
          fps: { type: 'number' },
          bgm_key: { type: 'string' },
          no_bgm: { type: 'boolean' },
          fonts_dir: { type: 'string' },
          contact_sheet: { type: 'string' },
          out: { type: 'string' },
          dry_run: { type: 'boolean' },
        },
      },
      handler: (args = {}) => {
        const flags = {};
        if (args.mode !== undefined) flags.mode = String(args.mode);
        if (args.clip !== undefined) flags.clip = String(args.clip);
        if (args.plan !== undefined) flags.plan = typeof args.plan === 'string' ? args.plan : JSON.stringify(args.plan);
        if (args.stages !== undefined) flags.stages = typeof args.stages === 'string' ? args.stages : JSON.stringify(args.stages);
        if (args.voiceover !== undefined) flags.voiceover = String(args.voiceover);
        if (args.script !== undefined) flags.script = String(args.script);
        if (args.mascot_mode !== undefined) flags['mascot-mode'] = String(args.mascot_mode);
        if (args.mouth_cues !== undefined) flags['mouth-cues'] = String(args.mouth_cues);
        if (args.avatar !== undefined) flags.avatar = String(args.avatar);
        if (args.brand !== undefined) flags.brand = String(args.brand);
        if (args.accent !== undefined) flags.accent = String(args.accent);
        if (args.divider_color !== undefined) flags['divider-color'] = String(args.divider_color);
        if (args.fps !== undefined) flags.fps = String(args.fps);
        if (args.bgm_key !== undefined) flags['bgm-key'] = String(args.bgm_key);
        if (args.no_bgm) flags['no-bgm'] = true;
        if (args.fonts_dir) flags['fonts-dir'] = String(args.fonts_dir);
        if (args.contact_sheet) flags['contact-sheet'] = String(args.contact_sheet);
        if (args.out) flags.out = String(args.out);
        if (args.dry_run) flags['dry-run'] = true;
        return api.kernel.runCommand('jetlag-repurpose', [], flags);
      },
    });
  },
};
