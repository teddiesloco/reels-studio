// Reels Studio v3.2 — Speech Module: Gemini AI Studio TTS + VieNeu-TTS v3 Turbo (48kHz ONNX), offline word-level ASR, viral-score

import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { REPO_ROOT } from '../core/kernel.mjs';
import {
  ensureDirSafe,
  guardNotOverwriteSource,
  publishTransaction,
  safeWriteText,
  withSafeTempDir,
} from '../core/paths.mjs';
import { findPythonWithPackage } from '../core/python-runtime.mjs';

export const GEMINI_DEFAULT_VOICE = 'Charon';
export const GEMINI_DEFAULT_MODEL = 'gemini-3.8-flash-tts';
export const GEMINI_FALLBACK_MODELS = Object.freeze([
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-pro-preview-tts',
]);

export const GEMINI_PRESET_VOICES = Object.freeze([
  { id: 'Charon', gender: 'Nam', tone: 'Trầm ấm, điềm đạm, đáng tin cậy', recommended_for: 'storyteller, calm, mentor' },
  { id: 'Puck', gender: 'Nam', tone: 'Tươi sáng, nhanh nhẹn, cuốn hút', recommended_for: 'energetic, hook, social' },
  { id: 'Kore', gender: 'Nữ', tone: 'Trong trẻo, mạch lạc, chuyên nghiệp', recommended_for: 'news, explainer, tutorial' },
  { id: 'Fenrir', gender: 'Nam', tone: 'Mạnh mẽ, dứt khoát, nội lực', recommended_for: 'dramatic, urgent, cta' },
  { id: 'Aoede', gender: 'Nữ', tone: 'Nhẹ nhàng, tự nhiên, truyền cảm', recommended_for: 'warm, storytelling' },
  { id: 'Leda', gender: 'Nữ', tone: 'Trẻ trung, linh hoạt, dễ nghe', recommended_for: 'social, product-demo' },
  { id: 'Orus', gender: 'Nam', tone: 'Chững chạc, rõ ràng, sắc nét', recommended_for: 'news, analysis, b2b' },
  { id: 'Zephyr', gender: 'Nữ', tone: 'Êm ái, thân thiện, thư giãn', recommended_for: 'calm, onboarding' },
]);

export const VIENEU_DEFAULT_VOICE = 'Thanh Bình';

export const VIENEU_PRESET_VOICES = Object.freeze([
  { id: 'Thanh Bình', slug: 'thanh-binh', gender: 'Nam', region: 'Bắc', style: 'Kể chuyện' },
  { id: 'Hải Đăng', slug: 'hai-dang', gender: 'Nam', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Thiện Minh', slug: 'thien-minh', gender: 'Nam', region: 'Bắc', style: 'Kể chuyện' },
  { id: 'Trúc Ly', slug: 'truc-ly', gender: 'Nữ', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Mai Anh', slug: 'mai-anh', gender: 'Nữ', region: 'Bắc', style: 'Tin tức' },
  { id: 'Thùy Dung', slug: 'thuy-dung', gender: 'Nữ', region: 'Nam', style: 'Tin tức' },
  { id: 'Adam bựa', slug: 'adam-bua', gender: 'Nam', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Thiền Tâm Đức', slug: 'thien-tam-duc', gender: 'Nam', region: 'Bắc', style: 'Kể chuyện' },
  { id: 'Ngọc Huyền', slug: 'ngoc-huyen', gender: 'Nữ', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Quang Sơn', slug: 'quang-son', gender: 'Nam', region: 'Trung', style: 'Tự nhiên' },
  { id: 'Ngọc Trân', slug: 'ngoc-tran', gender: 'Nữ', region: 'Trung', style: 'Tự nhiên' },
  { id: 'Minh Đức', slug: 'minh-duc', gender: 'Nam', region: 'Bắc', style: 'Tin tức' },
  { id: 'Phạm Tuyên', slug: 'pham-tuyen', gender: 'Nam', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Thái Sơn', slug: 'thai-son', gender: 'Nam', region: 'Nam', style: 'Kể chuyện' },
  { id: 'Xuân Vĩnh', slug: 'xuan-vinh', gender: 'Nam', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Ngọc Linh', slug: 'ngoc-linh', gender: 'Nữ', region: 'Bắc', style: 'Kể chuyện' },
  { id: 'Đoan Trang', slug: 'doan-trang', gender: 'Nữ', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Thục Đoan', slug: 'thuc-doan', gender: 'Nữ', region: 'Nam', style: 'Kể chuyện' },
  { id: 'Minh Triết', slug: 'minh-triet', gender: 'Nam', region: 'Nam', style: 'Tin tức' },
  { id: 'Mỹ Duyên', slug: 'my-duyen', gender: 'Nữ', region: 'Nam', style: 'Đọc truyện' },
  { id: 'Quỳnh Anh', slug: 'quynh-anh', gender: 'Nữ', region: 'Bắc', style: 'Đọc truyện' },
  { id: 'Đức Trí', slug: 'duc-tri', gender: 'Nam', region: 'Nam', style: 'Đọc truyện' },
  { id: 'Kim Thanh', slug: 'kim-thanh', gender: 'Nữ', region: 'Nam', style: 'Đọc truyện' },
  { id: 'Adam', slug: 'adam', gender: 'Nam', region: 'Nam', style: 'Tự nhiên' },
  { id: 'Quốc Tuấn', slug: 'quoc-tuan', gender: 'Nam', region: 'Bắc', style: 'Tự nhiên' },
]);

export const VOICE_EMOTION_PRESETS = Object.freeze({
  storyteller: Object.freeze({
    id: 'storyteller',
    label: 'Kể chuyện cuốn hút (Storyteller)',
    recommended_voice: 'Thanh Bình',
    temperature: 0.78,
    silence_p: 0.16,
    tempo: 1.0,
    director_notes: 'Nhịp vừa phải, nhấn nhẹ đầu câu móc nối, hạ giọng ở câu kết để giữ độ tin cậy.',
  }),
  energetic: Object.freeze({
    id: 'energetic',
    label: 'Năng lượng cao / Viral Hook (Energetic)',
    recommended_voice: 'Hải Đăng',
    temperature: 0.88,
    silence_p: 0.10,
    tempo: 1.0,
    director_notes: 'Ngắt ngắn gọn, điều nhịp dứt khoát bằng dấu câu và khoảng nghỉ 100ms, nhấn mạnh số liệu ở 3 giây đầu.',
  }),
  news: Object.freeze({
    id: 'news',
    label: 'Bản tin chuyên nghiệp (News Anchor)',
    recommended_voice: 'Mai Anh',
    temperature: 0.65,
    silence_p: 0.14,
    tempo: 1.0,
    director_notes: 'Phát âm tròn vành rõ chữ, ổn định cao độ, ngắt rõ giữa các mệnh đề dữ liệu.',
  }),
  calm: Object.freeze({
    id: 'calm',
    label: 'Điềm tĩnh / Phân tích sâu (Calm)',
    recommended_voice: 'Thiền Tâm Đức',
    temperature: 0.68,
    silence_p: 0.22,
    tempo: 1.0,
    director_notes: 'Khoảng nghỉ thoáng 220ms giữa câu, tạo không gian cho người xem tiêu hóa ý tưởng.',
  }),
  dramatic: Object.freeze({
    id: 'dramatic',
    label: 'Kịch tính / Phản đề (Dramatic)',
    recommended_voice: 'Thiện Minh',
    temperature: 0.90,
    silence_p: 0.20,
    tempo: 1.0,
    director_notes: 'Tạo đối lập nhịp bằng ngắt câu: câu dẫn chậm rãi, nghỉ 200ms trước nút thắt sự thật.',
  }),
  warm: Object.freeze({
    id: 'warm',
    label: 'Gần gũi / Chia sẻ thực chiến (Warm)',
    recommended_voice: 'Trúc Ly',
    temperature: 0.76,
    silence_p: 0.15,
    tempo: 1.0,
    director_notes: 'Giọng thân thiện như trò chuyện 1-1, tránh lên gân quảng cáo, giữ nhịp thở tự nhiên.',
  }),
  urgent: Object.freeze({
    id: 'urgent',
    label: 'Khẩn trương / Kêu gọi hành động (Urgent)',
    recommended_voice: 'Thùy Dung',
    temperature: 0.86,
    silence_p: 0.08,
    tempo: 1.0,
    director_notes: 'Nhịp nhanh gọn bằng câu ngắn, khoảng lặng tối thiểu 80ms, dồn lực vào câu CTA cuối clip.',
  }),
});

const GEMINI_SCRIPT = path.join(REPO_ROOT, 'scripts', 'gemini-tts.py');
const VIENEU_SCRIPT = path.join(REPO_ROOT, 'scripts', 'vieneu-tts.py');
const LOCAL_ASR_SCRIPT = path.join(REPO_ROOT, 'scripts', 'local-asr.py');
const GEMINI_SSH_HOST_RE = /^[a-zA-Z0-9._-]+$/;
const GEMINI_MODEL_RE = /^[a-zA-Z0-9._-]+$/;

export function validateGeminiSshHost(host) {
  const h = String(host ?? '').trim();
  if (!h || h.length > 253 || h.startsWith('-') || !GEMINI_SSH_HOST_RE.test(h)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unsafe or invalid --ssh-host "${host}" (expected ^[a-zA-Z0-9._-]+$ without leading dash)`,
      { exitCode: 2 },
    );
  }
  return h;
}

export function validateGeminiModel(model) {
  const m = String(model ?? '').trim();
  if (!m || m.length > 128 || m.startsWith('-') || !GEMINI_MODEL_RE.test(m)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Invalid Gemini --model "${model}" (expected ^[a-zA-Z0-9._-]+$)`,
      { exitCode: 2 },
    );
  }
  return m;
}

export function isGeminiExplicitlyConfigured() {
  const pyBin = whichBin(['python3', 'python']);
  if (!pyBin || !fs.existsSync(GEMINI_SCRIPT)) return false;
  return Boolean(
    String(process.env.GEMINI_API_KEY || '').trim() ||
    String(process.env.GEMINI_API_KEYS || '').trim() ||
    String(process.env.REELS_STUDIO_TTS_PROVIDER || '').trim().toLowerCase() === 'gemini' ||
    String(process.env.REELS_STUDIO_GEMINI_VPS || '').trim() === '1',
  );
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

function assertNoSymlinkAncestors(absPath, rawPath, label) {
  const parsed = path.parse(absPath);
  const relParts = absPath.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let cur = parsed.root || path.sep;
  for (let i = 0; i < relParts.length; i++) {
    cur = path.join(cur, relParts[i]);
    let lst = null;
    try {
      lst = fs.lstatSync(cur);
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect ${label} "${rawPath}": ${err.message}`, { exitCode: 2 });
    }
    if (lst.isSymbolicLink() && !isMacosRootAlias(cur)) {
      const scope = i === relParts.length - 1 ? label : `${label} parent directory`;
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink for ${scope}: ${rawPath}`, { exitCode: 2 });
    }
  }
}

function assertSafeCliPathArg(rawPath, label, { mustExist = false } = {}) {
  const s = String(rawPath ?? '');
  if (!s.trim() || s.includes('\0')) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} path must be non-empty`, { exitCode: 2 });
  }
  if (/(^|[\\/])\.\.([\\/]|$)/.test(s)) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Path traversal ("..") forbidden in ${label}: ${rawPath}`,
      { exitCode: 2 },
    );
  }
  const abs = path.resolve(s);
  assertNoSymlinkAncestors(abs, rawPath, label);
  let lst = null;
  try {
    lst = fs.lstatSync(abs);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Cannot inspect ${label} "${rawPath}": ${err.message}`, { exitCode: 2 });
    }
  }
  if (lst) {
    if (lst.isSymbolicLink()) {
      throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Refusing symlink for ${label}: ${rawPath}`, { exitCode: 2 });
    }
    if (mustExist && !lst.isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} is not a regular file: ${rawPath}`, { exitCode: 2 });
    }
  } else if (mustExist) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} not found: ${rawPath}`, { exitCode: 2 });
  }
  return abs;
}

export function resolveVieneuPython() {
  const override = process.env.REELS_STUDIO_VIENEU_PYTHON;
  if (override !== undefined) {
    const trimmed = String(override).trim();
    if (!trimmed || /^(0|false|off|none|disabled)$/i.test(trimmed)) {
      return null;
    }
  }
  return findPythonWithPackage(['vieneu'], ['REELS_STUDIO_VIENEU_PYTHON', 'VIENEU_PYTHON']);
}

const HOOK_PATTERNS = [
  /\?/,
  /!/,
  /\b\d+(?:[%xXkKmM]|\s*(?:bước|cách|lý do|bí mật|sai lầm|steps|ways|reasons|mistakes|seconds|giây))\b/i,
  /\b(bí mật|sai lầm|tại sao|đừng bao giờ|sự thật|cách làm|không ai nói|chú ý|cảnh báo)\b/i,
  /\b(secret|mistake|why|never|stop|truth|how to|nobody tells|warning|here is)\b/i,
];

function formatSrtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function parseSrtOrVtt(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const blocks = text.split(/\n{2,}/);
  const cues = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines[0].toUpperCase().startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;

    let timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) continue;

    const m = lines[timeIdx].match(
      /(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{3})/,
    );
    if (!m) continue;

    const startH = m[1] ? Number.parseInt(m[1], 10) : 0;
    const start = startH * 3600 + Number.parseInt(m[2], 10) * 60 + Number.parseInt(m[3], 10) + Number.parseInt(m[4], 10) / 1000;
    const endH = m[5] ? Number.parseInt(m[5], 10) : 0;
    const end = endH * 3600 + Number.parseInt(m[6], 10) * 60 + Number.parseInt(m[7], 10) + Number.parseInt(m[8], 10) / 1000;
    const body = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (!body || end <= start) continue;

    cues.push({
      id: cues.length + 1,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      text: body,
    });
  }
  return cues;
}

export function buildSrtFromSegments(segments) {
  return segments
    .map((seg, idx) => `${idx + 1}\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n${seg.text}`)
    .join('\n\n') + (segments.length ? '\n' : '');
}

function splitIntoTimingSegments(text, totalDuration) {
  const sentences = text
    .split(/(?<=[.!?。\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const parts = sentences.length ? sentences : [text.trim()];
  const weights = parts.map((p) => Math.max(1, p.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const dur = Math.max(0.5, totalDuration);

  let cursor = 0;
  return parts.map((part, idx) => {
    const share = (weights[idx] / totalWeight) * dur;
    const start = cursor;
    const end = idx === parts.length - 1 ? dur : cursor + share;
    cursor = end;
    return {
      id: idx + 1,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      text: part,
    };
  });
}

function normalizeWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

// Pluggable TTS Adapter Registry
const ttsAdapters = new Map();

export function registerTtsAdapter(name, adapter) {
  ttsAdapters.set(name, adapter);
}

registerTtsAdapter('edge', {
  isAvailable: () => Boolean(whichBin(['edge-tts'])),
  async synth({ text, voice, outPath, tmpDir }) {
    const rawMp3 = path.join(tmpDir, 'edge.mp3');
    await runCmd('edge-tts', ['--voice', voice || 'vi-VN-HoaiMyNeural', '--text', text, '--write-media', rawMp3], {
      timeoutMs: 90_000,
    });
    await convertAudioToTarget(rawMp3, outPath);
  },
});

registerTtsAdapter('say', {
  isAvailable: () => Boolean(whichBin(['say'])),
  async synth({ text, voice, outPath, tmpDir }) {
    const aiff = path.join(tmpDir, 'say.aiff');
    const args = ['-o', aiff];
    if (voice && !voice.includes('Neural')) {
      args.push('-v', voice);
    }
    args.push(text);
    await runCmd('say', args, { timeoutMs: 60_000 });
    await convertAudioToTarget(aiff, outPath);
  },
});

registerTtsAdapter('espeak', {
  isAvailable: () => Boolean(whichBin(['espeak-ng', 'espeak'])),
  async synth({ text, voice, outPath, tmpDir }) {
    const bin = whichBin(['espeak-ng', 'espeak']);
    const wav = path.join(tmpDir, 'espeak.wav');
    const args = ['-w', wav];
    if (voice && /^[a-z]{2}(-[a-z]{2})?$/i.test(voice)) {
      args.push('-v', voice);
    }
    args.push(text);
    await runCmd(bin, args, { timeoutMs: 60_000 });
    await convertAudioToTarget(wav, outPath);
  },
});

registerTtsAdapter('gemini', {
  isAvailable: () => Boolean(whichBin(['python3', 'python']) && fs.existsSync(GEMINI_SCRIPT)),
  async synth({ text, voice, emotion, model, style, sshHost, keySource, remoteEnvFile, tempo, explicitTempo, outPath, tmpDir }) {
    const pyBin = whichBin(['python3', 'python']);
    if (!pyBin || !fs.existsSync(GEMINI_SCRIPT)) {
      throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'Python 3 or scripts/gemini-tts.py not found', {
        exitCode: 2,
        hint: 'Ensure python3 and scripts/gemini-tts.py are available.',
      });
    }
    const txtFile = path.join(tmpDir, 'gemini_input.txt');
    const rawWav = path.join(tmpDir, 'gemini_48k.wav');
    fs.writeFileSync(txtFile, text, 'utf8');

    const pyArgs = [
      GEMINI_SCRIPT,
      '--text-file', txtFile,
      '--out', rawWav,
      '--voice', voice || GEMINI_DEFAULT_VOICE,
      '--key-source', keySource || 'env',
    ];
    if (model) pyArgs.push('--model', model);
    if (emotion) pyArgs.push('--emotion', emotion);
    if (style) pyArgs.push('--style', style);
    if (sshHost) pyArgs.push('--ssh-host', sshHost);
    if (remoteEnvFile) pyArgs.push('--remote-env-file', remoteEnvFile);

    const res = await runCmd(pyBin, pyArgs, { timeoutMs: 240_000, allowFail: true });
    let meta = null;
    const lines = String(res.stdout || '').trim().split(/\r?\n/).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        meta = JSON.parse(lines[i]);
        break;
      } catch {}
    }
    if (!res.ok || !meta || !meta.ok || !fs.existsSync(rawWav)) {
      const errDetail = meta?.error || res.stderr || res.stdout || `exit ${res.code}`;
      throw new ReelsStudioError(
        ERROR_CODES.RENDER_FAILED,
        `Gemini TTS synthesis failed: ${errDetail}`,
      );
    }

    const isWav = /\.wav$/i.test(outPath);
    const applyTempo = Boolean(
      explicitTempo && Number.isFinite(Number(tempo)) && Math.abs(Number(tempo) - 1.0) > 1e-6,
    );
    if (isWav && !applyTempo) {
      fs.copyFileSync(rawWav, outPath);
    } else {
      await convertAudioToTarget(rawWav, outPath, {
        tempo,
        explicitTempo,
        softenVieneu: false,
      });
    }
    return meta;
  },
});

registerTtsAdapter('vieneu', {
  isAvailable: () => Boolean(resolveVieneuPython() || whichBin(['vieneu-tts', 'vieneu'])),
  async synth({ text, voice, refAudio, mode, temperature, silenceP, tempo, explicitTempo, rawVoice, allowDownload, outPath, tmpDir }) {
    const pyBin = resolveVieneuPython();
    const rawWav = path.join(tmpDir, 'vieneu_raw.wav');

    if (pyBin && fs.existsSync(VIENEU_SCRIPT)) {
      const txtFile = path.join(tmpDir, 'vieneu_input.txt');
      fs.writeFileSync(txtFile, text, 'utf8');
      const pyArgs = [
        VIENEU_SCRIPT,
        '--text-file', txtFile,
        '--out', rawWav,
        '--mode', mode || 'v3turbo',
      ];
      if (refAudio) {
        pyArgs.push('--ref-audio', refAudio);
      } else if (voice) {
        pyArgs.push('--voice', voice);
      }
      if (Number.isFinite(temperature)) pyArgs.push('--temperature', String(temperature));
      if (Number.isFinite(silenceP)) pyArgs.push('--silence-p', String(silenceP));
      if (allowDownload) pyArgs.push('--allow-download');

      const res = await runCmd(pyBin, pyArgs, { timeoutMs: 240_000 });
      let meta = null;
      const lines = String(res.stdout || '').trim().split(/\r?\n/).filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          meta = JSON.parse(lines[i]);
          break;
        } catch {}
      }
      if (!meta || !meta.ok || !fs.existsSync(rawWav)) {
        throw new ReelsStudioError(
          ERROR_CODES.RENDER_FAILED,
          `VieNeu-TTS synthesis failed: ${meta?.error || res.stderr || 'no output wav produced'}`,
        );
      }
      await convertAudioToTarget(rawWav, outPath, { tempo, explicitTempo, softenVieneu: !rawVoice });
      return meta;
    }

    const bin = whichBin(['vieneu-tts', 'vieneu']);
    if (!bin) {
      throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'VieNeu-TTS Python runtime not found', {
        exitCode: 2,
        hint: 'Install `vieneu` in a virtualenv and set REELS_STUDIO_VIENEU_PYTHON=/path/to/venv/bin/python.',
      });
    }
    const args = ['--text', text, '--out', rawWav];
    if (voice) args.push('--voice', voice);
    await runCmd(bin, args, { timeoutMs: 180_000 });
    await convertAudioToTarget(rawWav, outPath, { tempo, explicitTempo, softenVieneu: !rawVoice });
    return { voice: voice || VIENEU_DEFAULT_VOICE, mode: mode || 'v3turbo', sample_rate: 48000 };
  },
});

export function buildAudioTargetFilterChain({ tempo = 1.0, explicitTempo = false, softenVieneu = false } = {}) {
  const filters = [];
  const parsedTempo = Number(tempo);
  if (
    explicitTempo === true &&
    Number.isFinite(parsedTempo) &&
    Math.abs(parsedTempo - 1.0) > 1e-6 &&
    parsedTempo >= 0.5 &&
    parsedTempo <= 2.0
  ) {
    filters.push(`atempo=${parsedTempo.toFixed(3)}`);
  }
  if (softenVieneu === true) {
    filters.push('highpass=f=75', 'highshelf=f=6500:g=-2.5');
  }
  return filters.join(',');
}

async function convertAudioToTarget(srcAudio, outPath, opts = {}) {
  const isWav = /\.wav$/i.test(outPath);
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', srcAudio];
  const filterStr = buildAudioTargetFilterChain(opts);
  if (filterStr) {
    args.push('-filter:a', filterStr);
  }
  args.push('-ar', '48000', '-ac', '2');
  if (isWav) {
    args.push('-c:a', 'pcm_s16le', outPath);
  } else {
    args.push('-c:a', 'libmp3lame', '-b:a', '192k', outPath);
  }
  await runCmd('ffmpeg', args, { timeoutMs: 60_000 });
}

function scoreWindow(segments) {
  const text = segments.map((s) => s.text).join(' ').trim();
  const duration = Math.max(0.1, segments[segments.length - 1].end - segments[0].start);
  const words = normalizeWords(text);
  const wps = words.length / duration;

  let score = 0;
  const reasons = [];

  let hookHits = 0;
  for (const re of HOOK_PATTERNS) {
    if (re.test(text)) hookHits++;
  }
  score += Math.min(35, hookHits * 10);
  if (hookHits > 0) reasons.push(`hook_signals:${hookHits}`);

  const openText = segments
    .filter((s) => s.start - segments[0].start <= 3.5)
    .map((s) => s.text)
    .join(' ');
  let openHits = 0;
  for (const re of HOOK_PATTERNS) {
    if (re.test(openText)) openHits++;
  }
  score += Math.min(25, openHits * 12);
  if (openHits > 0) reasons.push('strong_opening');

  if (wps >= 2.0 && wps <= 4.0) {
    score += 20;
    reasons.push('optimal_pacing');
  } else if (wps >= 1.2 && wps <= 5.0) {
    score += 10;
  }

  if (/[.!?。]$/.test(text)) {
    score += 10;
    reasons.push('clean_ending');
  }

  if (duration >= 18 && duration <= 45) {
    score += 10;
  }

  return {
    score: Math.min(100, Math.round(score)),
    words: words.length,
    wps: Number(wps.toFixed(2)),
    reasons,
    hook_preview: text.slice(0, 140),
  };
}

export default {
  name: 'speech',
  version: '3.1.0',
  provides: ['speech'],
  needs: ['media'],

  register(api) {
    api.registerService('speech', {
      parseSrtOrVtt,
      buildSrtFromSegments,
      registerTtsAdapter,
      buildAudioTargetFilterChain,
      validateGeminiSshHost,
      validateGeminiModel,
      isGeminiExplicitlyConfigured,
      GEMINI_DEFAULT_VOICE,
      GEMINI_DEFAULT_MODEL,
      GEMINI_FALLBACK_MODELS,
      GEMINI_PRESET_VOICES,
      VIENEU_PRESET_VOICES,
      VOICE_EMOTION_PRESETS,
      resolveVieneuPython,
    });

    api.registerCommand({
      name: 'tts',
      summary: 'Generate 48kHz voiceover audio + synced SRT (Gemini AI Studio TTS + VieNeu-TTS v3 Turbo clean + 7 emotions)',
      usage: 'reels-studio tts [--list-voices] --text <text|@file> --out <file.wav|mp3> [--provider auto|gemini|vieneu|edge|say|espeak] [--voice <name>] [--model <id>] [--style <prompt>] [--key-source auto|env|vps] [--ssh-host <host>] [--ref-audio <wav|mp3>] [--emotion storyteller|energetic|news|calm|dramatic|warm|urgent] [--mode v3turbo|v3nano] [--tempo <n>] [--raw-voice] [--dict <dict.json>]',
      async run({ flags }) {
        const listProv = flags.provider ? String(flags.provider).trim().toLowerCase() : '';
        if (flags['list-voices']) {
          if (listProv === 'gemini') {
            return {
              provider: 'gemini',
              available: ttsAdapters.get('gemini')?.isAvailable() ?? false,
              configured: isGeminiExplicitlyConfigured(),
              default_voice: GEMINI_DEFAULT_VOICE,
              default_model: GEMINI_DEFAULT_MODEL,
              fallback_models: GEMINI_FALLBACK_MODELS,
              sample_rate: 48000,
              channels: 2,
              voices_count: GEMINI_PRESET_VOICES.length,
              voices: GEMINI_PRESET_VOICES,
              emotion_presets: Object.values(VOICE_EMOTION_PRESETS),
            };
          }
          const pyBin = resolveVieneuPython();
          return {
            provider: 'vieneu',
            available: Boolean(pyBin),
            python: pyBin,
            default_voice: VIENEU_DEFAULT_VOICE,
            sample_rate: 48000,
            voices_count: VIENEU_PRESET_VOICES.length,
            voices: VIENEU_PRESET_VOICES,
            emotion_presets: Object.values(VOICE_EMOTION_PRESETS),
          };
        }

        const rawTextArg = flags.text ? String(flags.text) : '';
        const outArg = flags.out ? String(flags.out) : '';
        if (!rawTextArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--text <text|@file> is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.mp3|wav> is required');
        if (!/\.(mp3|wav)$/i.test(outArg)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out must end in .mp3 or .wav');
        }

        const envKeySource = String(process.env.REELS_STUDIO_GEMINI_KEY_SOURCE || '').trim().toLowerCase();
        const defaultKeySource = ['auto', 'env', 'vps'].includes(envKeySource) ? envKeySource : 'env';
        const keySource = flags['key-source'] !== undefined ? String(flags['key-source']).trim().toLowerCase() : defaultKeySource;
        if (!['auto', 'env', 'vps'].includes(keySource)) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Unknown --key-source "${flags['key-source']}" (valid: auto, env, vps)`,
            { exitCode: 2 },
          );
        }
        const envSshHost = String(process.env.REELS_STUDIO_GEMINI_SSH_HOST || '').trim();
        const sshHost = flags['ssh-host'] !== undefined
          ? validateGeminiSshHost(flags['ssh-host'])
          : (envSshHost ? validateGeminiSshHost(envSshHost) : '');
        if (keySource === 'vps' && !sshHost) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            '--ssh-host <host> (or REELS_STUDIO_GEMINI_SSH_HOST) is required when --key-source vps',
            { exitCode: 2 },
          );
        }
        const remoteEnvFile = flags['remote-env-file'] !== undefined ? String(flags['remote-env-file']).trim() : '';
        if (remoteEnvFile) {
          if (!remoteEnvFile.startsWith('/') || remoteEnvFile.includes('\0') || /\s/.test(remoteEnvFile) || /(^|[\\/])\.\.([\\/]|$)/.test(remoteEnvFile)) {
            throw new ReelsStudioError(ERROR_CODES.PATH_FORBIDDEN, `Unsafe --remote-env-file path: ${remoteEnvFile}`, { exitCode: 2 });
          }
        }
        const geminiModel = flags.model !== undefined ? validateGeminiModel(flags.model) : GEMINI_DEFAULT_MODEL;
        const rawVoice = flags['raw-voice'] === true || String(flags['raw-voice'] || '').trim().toLowerCase() === 'true';

        const explicitTempo = flags.tempo !== undefined;
        let tempo = 1.0;
        if (explicitTempo) {
          tempo = Number.parseFloat(String(flags.tempo));
          if (!Number.isFinite(tempo) || tempo < 0.5 || tempo > 2.0) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Invalid --tempo "${flags.tempo}": expected finite number in [0.5, 2.0]`,
              { exitCode: 2 },
            );
          }
        }

        const sources = [];
        let refAudioPath = null;
        if (flags['ref-audio']) {
          refAudioPath = assertSafeCliPathArg(String(flags['ref-audio']), '--ref-audio', { mustExist: true });
          sources.push(refAudioPath);
        }

        let emotionPreset = null;
        if (flags.emotion) {
          const key = String(flags.emotion).trim().toLowerCase();
          emotionPreset = VOICE_EMOTION_PRESETS[key];
          if (!emotionPreset) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown --emotion "${flags.emotion}" (valid: ${Object.keys(VOICE_EMOTION_PRESETS).join(', ')})`,
            );
          }
        }

        let spokenText = rawTextArg;
        if (rawTextArg.startsWith('@')) {
          const scriptPath = assertSafeCliPathArg(rawTextArg.slice(1), '--text @file', { mustExist: true });
          sources.push(scriptPath);
          spokenText = fs.readFileSync(scriptPath, 'utf8');
        }

        let replacementsApplied = 0;
        if (flags.dict) {
          const dictPath = assertSafeCliPathArg(String(flags.dict), '--dict', { mustExist: true });
          sources.push(dictPath);
          let dictObj;
          try {
            dictObj = JSON.parse(fs.readFileSync(dictPath, 'utf8'));
          } catch {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Invalid JSON in --dict file');
          }
          if (!dictObj || typeof dictObj !== 'object' || Array.isArray(dictObj)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--dict must be a JSON object mapping terms to pronunciations');
          }
          for (const [term, replacement] of Object.entries(dictObj)) {
            if (!term || typeof replacement !== 'string') continue;
            const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const re = new RegExp(escaped, 'gi');
            spokenText = spokenText.replace(re, () => {
              replacementsApplied++;
              return replacement;
            });
          }
        }

        spokenText = spokenText.trim();
        if (!spokenText) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'TTS text is empty after trimming');
        }

        const absOut = assertSafeCliPathArg(outArg, '--out', { mustExist: false });
        const baseNoExt = absOut.replace(/\.(mp3|wav)$/i, '');
        const srtPath = `${baseNoExt}.srt`;
        const jsonPath = `${baseNoExt}.json`;

        // Protect @script, --dict, --ref-audio, and linked destinations for audio + srt + json sidecars
        guardNotOverwriteSource(absOut, sources);
        guardNotOverwriteSource(srtPath, sources);
        guardNotOverwriteSource(jsonPath, sources);

        const reqProvider = String(flags.provider || (refAudioPath ? 'vieneu' : 'auto')).trim().toLowerCase();
        let chosenName = null;
        if (reqProvider === 'auto') {
          const autoOrder = isGeminiExplicitlyConfigured()
            ? ['gemini', 'vieneu', 'say', 'espeak']
            : ['vieneu', 'say', 'espeak'];
          for (const name of autoOrder) {
            if (ttsAdapters.get(name)?.isAvailable()) {
              chosenName = name;
              break;
            }
          }
        } else {
          const adapter = ttsAdapters.get(reqProvider);
          if (!adapter) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown TTS provider: "${reqProvider}"`);
          }
          if (!adapter.isAvailable()) {
            throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, `Requested TTS provider "${reqProvider}" is not installed`, {
              exitCode: 2,
              hint: 'Install VieNeu-TTS (`pip install vieneu`) or edge-tts / espeak-ng, or use --provider gemini / --provider auto.',
            });
          }
          chosenName = reqProvider;
        }

        if (!chosenName) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'No TTS engine found (gemini, vieneu, edge-tts, say, espeak-ng)', {
            exitCode: 2,
            hint: 'Install VieNeu-TTS (`pip install vieneu`), edge-tts / espeak-ng, or configure Gemini TTS.',
          });
        }

        const defaultVoiceForProvider =
          chosenName === 'gemini'
            ? GEMINI_DEFAULT_VOICE
            : chosenName === 'vieneu'
              ? (emotionPreset?.recommended_voice || VIENEU_DEFAULT_VOICE)
              : 'vi-VN-HoaiMyNeural';
        const voice = flags.voice ? String(flags.voice) : defaultVoiceForProvider;
        const mode = flags.mode ? String(flags.mode) : 'v3turbo';
        const temperature = flags.temperature !== undefined
          ? Number.parseFloat(String(flags.temperature))
          : (emotionPreset ? emotionPreset.temperature : undefined);
        const silenceP = flags['silence-p'] !== undefined
          ? Number.parseFloat(String(flags['silence-p']))
          : (emotionPreset ? emotionPreset.silence_p : undefined);
        const outExt = path.extname(absOut).toLowerCase() || '.wav';
        const atempoApplied = Boolean(
          explicitTempo &&
            Math.abs(tempo - 1.0) > 1e-6 &&
            (chosenName === 'vieneu' || chosenName === 'gemini'),
        );
        const softenFilterApplied = chosenName === 'vieneu' && !rawVoice;

        let duration = 1.0;
        let segments = [];
        let adapterMeta = null;
        await withSafeTempDir('reels-studio-tts', async (tmpDir) => {
          // Collision-free staged name (never collides with adapter intermediates like edge.mp3 / espeak.wav / say.aiff)
          const tmpOut = path.join(tmpDir, `staged_tts_output${outExt}`);
          adapterMeta = await ttsAdapters.get(chosenName).synth({
            text: spokenText,
            voice,
            refAudio: refAudioPath,
            mode,
            temperature,
            silenceP,
            tempo,
            explicitTempo,
            rawVoice,
            emotion: emotionPreset?.id || (flags.emotion ? String(flags.emotion) : 'storyteller'),
            model: geminiModel,
            style: flags.style ? String(flags.style) : '',
            sshHost,
            keySource,
            remoteEnvFile,
            allowDownload: Boolean(flags['allow-download']),
            outPath: tmpOut,
            tmpDir,
          });

          // Probe staged audio FIRST before touching any final destination
          const probe = await runCmd(
            'ffprobe',
            ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', tmpOut],
            { timeoutMs: 15_000 },
          );
          duration = Number.parseFloat(probe.stdout) || 1.0;
          segments = splitIntoTimingSegments(spokenText, duration);

          // Stage .srt and .json inside tmpDir, then publish all 3 outputs transactionally with rollback
          const tmpSrt = path.join(tmpDir, 'staged_tts_output.srt');
          const tmpJson = path.join(tmpDir, 'staged_tts_output.json');
          fs.writeFileSync(tmpSrt, buildSrtFromSegments(segments), 'utf8');
          fs.writeFileSync(
            tmpJson,
            `${JSON.stringify({
              provider: chosenName,
              voice: adapterMeta?.voice || voice,
              model_used: adapterMeta?.model_used || null,
              key_slot_used: adapterMeta?.key_slot_used || null,
              key_source: adapterMeta?.key_source || (chosenName === 'gemini' ? keySource : null),
              remote_cleanup_ok: typeof adapterMeta?.remote_cleanup_ok === 'boolean' ? adapterMeta.remote_cleanup_ok : null,
              cloned: Boolean(refAudioPath),
              emotion: emotionPreset?.id || null,
              director_notes: emotionPreset?.director_notes || null,
              tempo: Number(tempo.toFixed(3)),
              atempo_applied: atempoApplied,
              soften_filter_applied: softenFilterApplied,
              raw_voice: rawVoice,
              sample_rate: 48000,
              duration: Number(duration.toFixed(3)),
              segments,
            }, null, 2)}\n`,
            'utf8',
          );

          publishTransaction([
            { stagedPath: tmpOut, destPath: absOut, sources: [...sources, srtPath, jsonPath] },
            { stagedPath: tmpSrt, destPath: srtPath, sources: [...sources, absOut, jsonPath] },
            { stagedPath: tmpJson, destPath: jsonPath, sources: [...sources, absOut, srtPath] },
          ]);
        });

        return {
          provider: chosenName,
          voice: adapterMeta?.voice || voice,
          model_used: adapterMeta?.model_used || null,
          key_slot_used: adapterMeta?.key_slot_used || null,
          key_source: adapterMeta?.key_source || (chosenName === 'gemini' ? keySource : null),
          remote_cleanup_ok: typeof adapterMeta?.remote_cleanup_ok === 'boolean' ? adapterMeta.remote_cleanup_ok : null,
          cloned: Boolean(refAudioPath),
          emotion: emotionPreset?.id || null,
          director_notes: emotionPreset?.director_notes || null,
          tempo: Number(tempo.toFixed(3)),
          atempo_applied: atempoApplied,
          soften_filter_applied: softenFilterApplied,
          raw_voice: rawVoice,
          sample_rate: 48000,
          out: absOut,
          srt: srtPath,
          meta: jsonPath,
          duration: Number(duration.toFixed(3)),
          replacements_applied: replacementsApplied,
        };
      },
    });

    api.registerCommand({
      name: 'transcribe',
      summary: 'Offline word-level ASR (faster-whisper / parakeet-mlx / whisper-cli) or SRT/VTT import with coverage check',
      usage: 'reels-studio transcribe <media> --out <dir> [--engine auto|faster-whisper|parakeet|whisper-cli] [--model small|base|large-v3] [--lang auto|vi|en] [--srt-in <file>] [--script <file>]',
      async run({ args, flags }) {
        const mediaArg = args[0];
        const outDir = flags.out ? path.resolve(String(flags.out)) : null;
        if (!outDir) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <dir> is required');

        const sources = [];
        let segments = [];
        let sourceKind = 'whisper';
        let detectedLang = String(flags.lang || 'auto');

        if (flags['srt-in']) {
          const srtIn = path.resolve(String(flags['srt-in']));
          if (!fs.existsSync(srtIn) || !fs.statSync(srtIn).isFile()) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `SRT/VTT file not found: ${flags['srt-in']}`);
          }
          sources.push(srtIn);
          if (mediaArg) sources.push(path.resolve(mediaArg));
          segments = parseSrtOrVtt(fs.readFileSync(srtIn, 'utf8'));
          if (!segments.length) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'No valid subtitle cues found in --srt-in');
          }
          sourceKind = 'srt_import';
        } else {
          if (!mediaArg) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input media file (or --srt-in) is required');
          }
          const absMedia = path.resolve(mediaArg);
          if (!fs.existsSync(absMedia) || !fs.statSync(absMedia).isFile()) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Media file not found: ${mediaArg}`);
          }
          sources.push(absMedia);

          const reqEngine = String(flags.engine || 'auto').toLowerCase();
          const fwPy = findPythonWithPackage(['faster_whisper'], ['REELS_STUDIO_ASR_PYTHON']);
          const pkPy = findPythonWithPackage(['parakeet_mlx'], ['REELS_STUDIO_ASR_PYTHON']);
          const whisperBin = whichBin(['whisper-cli', 'whisper']);

          let chosenEngine = null;
          let chosenPy = null;
          if (reqEngine === 'auto') {
            if (fwPy) {
              chosenEngine = 'faster-whisper';
              chosenPy = fwPy;
            } else if (pkPy) {
              chosenEngine = 'parakeet';
              chosenPy = pkPy;
            } else if (whisperBin) {
              chosenEngine = 'whisper-cli';
            }
          } else if (reqEngine === 'faster-whisper') {
            if (!fwPy) {
              throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'faster-whisper Python runtime not found', {
                exitCode: 2,
                hint: 'Install `faster-whisper` or use --engine whisper-cli / --srt-in.',
              });
            }
            chosenEngine = 'faster-whisper';
            chosenPy = fwPy;
          } else if (reqEngine === 'parakeet') {
            if (!pkPy) {
              throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'parakeet-mlx Python runtime not found', {
                exitCode: 2,
                hint: 'Install `parakeet-mlx` on Apple Silicon or use --engine faster-whisper / --srt-in.',
              });
            }
            chosenEngine = 'parakeet';
            chosenPy = pkPy;
          } else if (reqEngine === 'whisper-cli') {
            if (!whisperBin) {
              throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'whisper-cli not found on PATH', {
                exitCode: 2,
                hint: 'Install whisper.cpp (`brew install whisper-cpp`) or supply an existing subtitle via --srt-in.',
              });
            }
            chosenEngine = 'whisper-cli';
          } else {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown --engine "${reqEngine}" (valid: auto, faster-whisper, parakeet, whisper-cli)`,
            );
          }

          if (!chosenEngine) {
            throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'No local ASR engine found (faster-whisper, parakeet-mlx, whisper-cli)', {
              exitCode: 2,
              hint: 'Install faster-whisper / parakeet-mlx / whisper-cpp, or supply an existing subtitle via --srt-in.',
            });
          }

          await withSafeTempDir('reels-studio-stt', async (tmpDir) => {
            const wav16 = path.join(tmpDir, 'audio16k.wav');
            await runCmd(
              'ffmpeg',
              ['-y', '-hide_banner', '-loglevel', 'error', '-i', absMedia, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav16],
              { timeoutMs: 90_000 },
            );

            if (chosenEngine === 'whisper-cli') {
              const prefix = path.join(tmpDir, 'out');
              const wArgs = ['-f', wav16, '-osrt', '-of', prefix];
              if (flags.lang && String(flags.lang) !== 'auto') {
                wArgs.push('-l', String(flags.lang));
              }
              await runCmd(whisperBin, wArgs, { timeoutMs: 300_000 });
              const srtGenerated = `${prefix}.srt`;
              if (!fs.existsSync(srtGenerated)) {
                throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'whisper-cli did not produce an SRT output');
              }
              segments = parseSrtOrVtt(fs.readFileSync(srtGenerated, 'utf8'));
              sourceKind = 'whisper-cli';
            } else {
              const pyArgs = [
                LOCAL_ASR_SCRIPT,
                '--audio', wav16,
                '--engine', chosenEngine,
                '--lang', String(flags.lang || 'auto'),
                '--model', String(flags.model || 'small'),
              ];
              if (flags['allow-download']) pyArgs.push('--allow-download');
              const res = await runCmd(chosenPy, pyArgs, { timeoutMs: 300_000 });
              let parsedAsr = null;
              const lines = String(res.stdout || '').trim().split(/\r?\n/).filter(Boolean);
              for (let i = lines.length - 1; i >= 0; i--) {
                try {
                  parsedAsr = JSON.parse(lines[i]);
                  break;
                } catch {}
              }
              if (!parsedAsr || !parsedAsr.ok) {
                throw new ReelsStudioError(
                  ERROR_CODES.RENDER_FAILED,
                  `Local ASR (${chosenEngine}) failed: ${parsedAsr?.error || res.stderr || 'invalid output'}`,
                );
              }
              segments = parsedAsr.segments || [];
              sourceKind = parsedAsr.engine || chosenEngine;
              if (parsedAsr.language) detectedLang = parsedAsr.language;
            }
          });
        }

        let scriptCoverage = null;
        if (flags.script) {
          const scriptPath = path.resolve(String(flags.script));
          if (!fs.existsSync(scriptPath)) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Script file not found: ${flags.script}`);
          }
          sources.push(scriptPath);
          const scriptWords = normalizeWords(fs.readFileSync(scriptPath, 'utf8'));
          const transWordSet = new Set(normalizeWords(segments.map((s) => s.text).join(' ')));
          const covered = scriptWords.filter((w) => transWordSet.has(w)).length;
          const missing = [...new Set(scriptWords.filter((w) => !transWordSet.has(w)))].slice(0, 20);
          scriptCoverage = {
            script_words: scriptWords.length,
            covered_words: covered,
            ratio: scriptWords.length ? Number((covered / scriptWords.length).toFixed(4)) : 1,
            missing_sample: missing,
          };
        }

        ensureDirSafe(outDir);
        const jsonOut = guardNotOverwriteSource(path.join(outDir, 'transcript.json'), sources);
        const srtOut = guardNotOverwriteSource(path.join(outDir, 'transcript.srt'), sources);

        const wordCount = segments.reduce((acc, s) => acc + (Array.isArray(s.words) ? s.words.length : 0), 0);
        const payload = {
          version: '3.1.0',
          source_kind: sourceKind,
          language: detectedLang,
          duration: segments.length ? segments[segments.length - 1].end : 0,
          word_timestamps_count: wordCount,
          segments,
          script_coverage: scriptCoverage,
        };
        safeWriteText(jsonOut, `${JSON.stringify(payload, null, 2)}\n`, { rootDir: outDir, sources });
        safeWriteText(srtOut, buildSrtFromSegments(segments), { rootDir: outDir, sources });

        return {
          out: outDir,
          engine: sourceKind,
          language: detectedLang,
          transcript: jsonOut,
          srt: srtOut,
          segments_count: segments.length,
          word_timestamps_count: wordCount,
          script_coverage: scriptCoverage,
        };
      },
    });

    api.registerCommand({
      name: 'viral-score',
      summary: 'Rank non-overlapping high-hook viral clip candidates from transcript.json',
      usage: 'reels-studio viral-score <transcript.json> [--out <file>] [--top 3] [--min-sec 15] [--max-sec 60]',
      async run({ args, flags }) {
        const input = args[0];
        if (!input) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'transcript.json path is required');
        const absIn = path.resolve(input);
        if (!fs.existsSync(absIn)) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Transcript not found: ${input}`);
        }

        const top = Number.parseInt(String(flags.top ?? '3'), 10);
        const minSec = Number.parseFloat(String(flags['min-sec'] ?? '15'));
        const maxSec = Number.parseFloat(String(flags['max-sec'] ?? '60'));
        if (!Number.isFinite(top) || top < 1 || !Number.isFinite(minSec) || minSec <= 0 || !Number.isFinite(maxSec) || maxSec < minSec) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            'Invalid viral-score thresholds (--top >= 1, 0 < --min-sec <= --max-sec)',
          );
        }

        let parsed;
        try {
          parsed = JSON.parse(fs.readFileSync(absIn, 'utf8'));
        } catch {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Invalid JSON in transcript file');
        }
        const segments = Array.isArray(parsed) ? parsed : parsed?.segments;
        if (!Array.isArray(segments) || segments.length === 0) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Transcript contains no segments');
        }

        const candidates = [];
        for (let i = 0; i < segments.length; i++) {
          for (let j = i; j < segments.length; j++) {
            const start = Number(segments[i].start);
            const end = Number(segments[j].end);
            const dur = end - start;
            if (dur < minSec) continue;
            if (dur > maxSec) break;
            const windowSegs = segments.slice(i, j + 1);
            const stats = scoreWindow(windowSegs);
            candidates.push({
              start: Number(start.toFixed(3)),
              end: Number(end.toFixed(3)),
              duration: Number(dur.toFixed(3)),
              ...stats,
            });
          }
        }

        candidates.sort((a, b) => b.score - a.score || a.start - b.start);

        const selected = [];
        for (const cand of candidates) {
          const overlaps = selected.some((chosen) => cand.start < chosen.end && cand.end > chosen.start);
          if (!overlaps) {
            selected.push({ rank: selected.length + 1, ...cand });
            if (selected.length >= top) break;
          }
        }

        let outPath = null;
        if (flags.out) {
          outPath = guardNotOverwriteSource(String(flags.out), [absIn]);
          safeWriteText(outPath, `${JSON.stringify({ source: absIn, top, min_sec: minSec, max_sec: maxSec, clips: selected }, null, 2)}\n`, {
            sources: [absIn],
          });
        }

        return {
          transcript: absIn,
          candidates_evaluated: candidates.length,
          clips: selected,
          out: outPath,
        };
      },
    });

    api.registerMcpTool({
      name: 'reels_tts',
      description: 'Synthesize 48kHz Vietnamese/multilingual voiceover via Gemini AI Studio TTS or VieNeu-TTS v3 Turbo (0-atempo clean presets + 7 emotions) or list voices.',
      inputSchema: {
        type: 'object',
        properties: {
          'list-voices': { type: 'boolean' },
          text: { type: 'string' },
          out: { type: 'string' },
          provider: { type: 'string' },
          voice: { type: 'string' },
          model: { type: 'string' },
          style: { type: 'string' },
          'key-source': { type: 'string' },
          'ssh-host': { type: 'string' },
          'raw-voice': { type: 'boolean' },
          tempo: { type: 'number' },
          'ref-audio': { type: 'string' },
          emotion: { type: 'string' },
          mode: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('tts', [], args || {});
      },
    });

    api.registerMcpTool({
      name: 'reels_transcribe',
      description: 'Run offline word-level ASR (faster-whisper / parakeet-mlx / whisper-cli) or import SRT/VTT with optional script coverage check.',
      inputSchema: {
        type: 'object',
        required: ['out'],
        properties: {
          media: { type: 'string' },
          out: { type: 'string' },
          engine: { type: 'string' },
          model: { type: 'string' },
          lang: { type: 'string' },
          'srt-in': { type: 'string' },
          script: { type: 'string' },
        },
      },
      async handler(args) {
        const media = args?.media ? [String(args.media)] : [];
        return api.kernel.runCommand('transcribe', media, args || {});
      },
    });
  },
};
