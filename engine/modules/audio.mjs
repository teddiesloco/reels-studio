// Reels Studio v2.0 — Audio Module: 100% Offline Node.js DSP Synth (bed + 7 SFX) & FFmpeg Sidechain Mix

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import { findVenvBinary } from '../core/python-runtime.mjs';
import {
  atomicWriteFile,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishStagedFile,
  publishTransaction,
  safeWriteText,
  withSafeTempDir,
} from '../core/paths.mjs';

const SAMPLE_RATE = 48_000;
const CHANNELS = 2;

const SFX_NAMES = new Set(['whoosh', 'pop', 'riser', 'boom', 'chime', 'click', 'tick']);

const NOTE_SEMITONES = Object.freeze({
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4,
  F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
});

function createPrng(seedText) {
  const digest = crypto.createHash('sha256').update(String(seedText || 'reels-studio')).digest();
  let state = digest.readUInt32LE(0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function parseMusicalKey(keyStr) {
  const m = String(keyStr || 'Am').trim().match(/^([A-Ga-g])([#b]?)(m?)$/);
  if (!m) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid musical key: "${keyStr}" (e.g. Am, Cm, C, G)`);
  }
  const noteName = m[1].toUpperCase() + m[2];
  const minor = m[3] === 'm';
  const semitone = NOTE_SEMITONES[noteName];
  const rootMidi = 48 + semitone;
  const progression = minor
    ? [
        [0, 3, 7, 10],
        [-4, 0, 3, 7],
        [-2, 2, 5, 10],
        [-5, -2, 2, 7],
      ]
    : [
        [0, 4, 7, 11],
        [-3, 0, 4, 7],
        [-7, -3, 0, 4],
        [-5, -1, 2, 7],
      ];
  return { name: `${noteName}${minor ? 'm' : ''}`, rootMidi, minor, progression };
}

function encodeStereoWav(left, right, sampleRate = SAMPLE_RATE) {
  const numSamples = left.length;
  const dataBytes = numSamples * CHANNELS * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0, 4, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 4, 'ascii');
  buf.write('fmt ', 12, 4, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(CHANNELS, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * CHANNELS * 2, 28);
  buf.writeUInt16LE(CHANNELS * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 4, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const l = Math.tanh(left[i]);
    const r = Math.tanh(right[i]);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(l * 32767))), offset);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(r * 32767))), offset + 2);
    offset += 4;
  }
  return buf;
}

function getSectionAt(frac) {
  if (frac < 0.15) return 'intro';
  if (frac < 0.35) return 'build';
  if (frac < 0.50) return 'break';
  if (frac < 0.85) return 'drop';
  return 'outro';
}

export function synthesizeBed({ duration = 12, bpm = 112, seed = 'reels-studio-bed', key = 'Am' }) {
  const keyInfo = parseMusicalKey(key);
  const rand = createPrng(`${seed}:${bpm}:${keyInfo.name}:${duration}`);
  const totalSamples = Math.round(duration * SAMPLE_RATE);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  const beatDur = 60 / bpm;
  const barDur = beatDur * 4;
  const numBeats = Math.ceil(duration / beatDur);
  const beats = [];

  for (let b = 0; b < numBeats; b++) {
    const t = b * beatDur;
    if (t >= duration) break;
    const section = getSectionAt(t / duration);
    beats.push({
      index: b,
      time: Number(t.toFixed(4)),
      bar: Math.floor(b / 4) + 1,
      beat: (b % 4) + 1,
      section,
    });
  }

  const sections = [
    { name: 'intro', start: 0, end: Number((duration * 0.15).toFixed(3)) },
    { name: 'build', start: Number((duration * 0.15).toFixed(3)), end: Number((duration * 0.35).toFixed(3)) },
    { name: 'break', start: Number((duration * 0.35).toFixed(3)), end: Number((duration * 0.50).toFixed(3)) },
    { name: 'drop', start: Number((duration * 0.50).toFixed(3)), end: Number((duration * 0.85).toFixed(3)) },
    { name: 'outro', start: Number((duration * 0.85).toFixed(3)), end: Number(duration.toFixed(3)) },
  ];

  const detuneL = 1 + (rand() - 0.5) * 0.004;
  const detuneR = 1 - (rand() - 0.5) * 0.004;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / SAMPLE_RATE;
    const frac = t / duration;
    const section = getSectionAt(frac);
    const barIdx = Math.floor(t / barDur);
    const chord = keyInfo.progression[barIdx % keyInfo.progression.length];
    const barPhase = (t % barDur) / barDur;
    const chordEnv = Math.sin(Math.min(1, barPhase * 8) * (Math.PI / 2)) * (1 - 0.18 * barPhase);

    const padGain =
      section === 'drop' ? 0.24 : section === 'build' ? 0.20 : section === 'break' ? 0.18 : 0.14;

    let padL = 0;
    let padR = 0;
    for (let n = 0; n < chord.length; n++) {
      const freq = midiToHz(keyInfo.rootMidi + 12 + chord[n]);
      const pL = 2 * Math.PI * freq * detuneL * t;
      const pR = 2 * Math.PI * freq * detuneR * t;
      const voiceL = Math.sin(pL) * 0.7 + Math.sin(pL * 2) * 0.2;
      const voiceR = Math.sin(pR) * 0.7 + Math.sin(pR * 2) * 0.2;
      const pan = n % 2 === 0 ? 0.6 : 0.4;
      padL += voiceL * pan;
      padR += voiceR * (1 - pan);
    }
    padL = (padL / chord.length) * padGain * chordEnv;
    padR = (padR / chord.length) * padGain * chordEnv;

    let bass = 0;
    if (section === 'build' || section === 'drop' || section === 'outro') {
      const eighth = beatDur / 2;
      const stepPhase = (t % eighth) / eighth;
      const bassFreq = midiToHz(keyInfo.rootMidi - 12 + chord[0]);
      const bassEnv = Math.exp(-stepPhase * 3.8);
      const bassLevel = section === 'drop' ? 0.28 : section === 'build' ? 0.19 : 0.12;
      bass = (Math.sin(2 * Math.PI * bassFreq * t) * 0.85 + Math.sin(4 * Math.PI * bassFreq * t) * 0.15) * bassEnv * bassLevel;
    }

    left[i] += padL + bass;
    right[i] += padR + bass;
  }

  const hatStepDur = beatDur / 2;
  const totalHatSteps = Math.floor(duration / hatStepDur);

  for (const b of beats) {
    const startIdx = Math.floor(b.time * SAMPLE_RATE);

    const playKick = b.section === 'drop' || (b.section === 'build' && (b.beat === 1 || b.beat === 3));
    if (playKick) {
      const kickLen = Math.min(Math.floor(0.22 * SAMPLE_RATE), totalSamples - startIdx);
      let phase = 0;
      for (let k = 0; k < kickLen; k++) {
        const kt = k / SAMPLE_RATE;
        const freq = 42 + 95 * Math.exp(-kt * 28);
        phase += (2 * Math.PI * freq) / SAMPLE_RATE;
        const env = Math.exp(-kt * 14);
        const click = kt < 0.004 ? (1 - kt / 0.004) * 0.25 : 0;
        const sample = (Math.sin(phase) * env + click) * (b.section === 'drop' ? 0.42 : 0.30);
        left[startIdx + k] += sample;
        right[startIdx + k] += sample;
      }
    }

    if (b.section === 'drop' && (b.beat === 2 || b.beat === 4)) {
      const snareLen = Math.min(Math.floor(0.16 * SAMPLE_RATE), totalSamples - startIdx);
      for (let k = 0; k < snareLen; k++) {
        const st = k / SAMPLE_RATE;
        const noise = (rand() * 2 - 1) * Math.exp(-st * 24) * 0.22;
        const body = Math.sin(2 * Math.PI * 185 * st) * Math.exp(-st * 30) * 0.16;
        left[startIdx + k] += noise * 0.95 + body;
        right[startIdx + k] += noise * 1.05 + body;
      }
    }
  }

  for (let h = 0; h < totalHatSteps; h++) {
    const t = h * hatStepDur;
    const section = getSectionAt(t / duration);
    if (section !== 'build' && section !== 'drop') continue;
    const startIdx = Math.floor(t * SAMPLE_RATE);
    const hatLen = Math.min(Math.floor(0.045 * SAMPLE_RATE), totalSamples - startIdx);
    const accent = h % 2 === 1 ? 0.11 : 0.065;
    let prevNoise = 0;
    for (let k = 0; k < hatLen; k++) {
      const ht = k / SAMPLE_RATE;
      const white = rand() * 2 - 1;
      const hp = white - prevNoise * 0.85;
      prevNoise = white;
      const val = hp * Math.exp(-ht * 80) * accent;
      left[startIdx + k] += val * 0.8;
      right[startIdx + k] += val * 1.15;
    }
  }

  const fadeInSamples = Math.min(Math.floor(0.05 * SAMPLE_RATE), totalSamples);
  const fadeOutSamples = Math.min(Math.floor(0.4 * SAMPLE_RATE), totalSamples);
  for (let i = 0; i < fadeInSamples; i++) {
    const g = i / fadeInSamples;
    left[i] *= g;
    right[i] *= g;
  }
  for (let i = 0; i < fadeOutSamples; i++) {
    const idx = totalSamples - 1 - i;
    const g = i / fadeOutSamples;
    left[idx] *= g;
    right[idx] *= g;
  }

  const wavBuffer = encodeStereoWav(left, right, SAMPLE_RATE);
  const beatGrid = {
    bpm,
    key: keyInfo.name,
    seed: String(seed),
    duration: Number(duration.toFixed(3)),
    sample_rate: SAMPLE_RATE,
    channels: CHANNELS,
    sections,
    beats,
  };
  return { wavBuffer, beatGrid };
}

export function synthesizeSfx({ name, duration = 0.6, seed = 'reels-studio-sfx' }) {
  if (!SFX_NAMES.has(name)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown SFX name: "${name}"`,
      { hint: `Valid SFX names: ${[...SFX_NAMES].join(', ')}` },
    );
  }
  const rand = createPrng(`${seed}:${name}:${duration}`);
  const totalSamples = Math.max(1024, Math.round(duration * SAMPLE_RATE));
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  if (name === 'whoosh') {
    let lpL = 0;
    let lpR = 0;
    for (let i = 0; i < totalSamples; i++) {
      const frac = i / totalSamples;
      const env = Math.sin(Math.PI * frac);
      const cutoff = 200 + 2200 * Math.pow(Math.sin(Math.PI * frac), 1.5);
      const alpha = Math.min(0.95, (2 * Math.PI * cutoff) / SAMPLE_RATE);
      const nL = rand() * 2 - 1;
      const nR = rand() * 2 - 1;
      lpL += alpha * (nL - lpL);
      lpR += alpha * (nR - lpR);
      const panL = Math.cos((frac * Math.PI) / 2);
      const panR = Math.sin((frac * Math.PI) / 2);
      left[i] = lpL * env * (0.45 + 0.55 * panL) * 0.7;
      right[i] = lpR * env * (0.45 + 0.55 * panR) * 0.7;
    }
  } else if (name === 'pop') {
    let phase = 0;
    for (let i = 0; i < totalSamples; i++) {
      const t = i / SAMPLE_RATE;
      const freq = t < 0.03 ? 180 + (t / 0.03) * 440 : 620 * Math.exp(-(t - 0.03) * 18) + 180;
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const attack = Math.min(1, t / 0.004);
      const env = attack * Math.exp(-t * 22);
      const val = Math.sin(phase) * env * 0.8;
      left[i] = val;
      right[i] = val;
    }
  } else if (name === 'riser') {
    let phase = 0;
    let lp = 0;
    for (let i = 0; i < totalSamples; i++) {
      const frac = i / totalSamples;
      const freq = 140 * Math.pow(10, frac);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.pow(frac, 1.8) * (frac > 0.96 ? (1 - frac) / 0.04 : 1);
      const n = rand() * 2 - 1;
      lp += (0.04 + 0.5 * frac) * (n - lp);
      const tone = (Math.sin(phase) * 0.5 + Math.sin(phase * 1.5) * 0.25) * env;
      left[i] = (tone + lp * env * 0.45) * 0.7;
      right[i] = (tone + lp * env * 0.45 * (0.85 + 0.3 * frac)) * 0.7;
    }
  } else if (name === 'boom') {
    let phase = 0;
    let lp = 0;
    for (let i = 0; i < totalSamples; i++) {
      const t = i / SAMPLE_RATE;
      const freq = 28 + 85 * Math.exp(-t * 14);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const sub = Math.sin(phase) * Math.exp(-t * 4.5);
      const n = rand() * 2 - 1;
      lp += 0.08 * (n - lp);
      const impact = lp * Math.exp(-t * 10) * 0.55;
      const val = Math.tanh((sub * 0.85 + impact) * 1.3) * 0.85;
      left[i] = val;
      right[i] = val;
    }
  } else if (name === 'chime') {
    const partials = [
      { f: 880, g: 0.45, d: 4.5 },
      { f: 1318.5, g: 0.32, d: 5.5 },
      { f: 1760, g: 0.22, d: 6.5 },
      { f: 2425, g: 0.14, d: 8.0 },
    ];
    for (let i = 0; i < totalSamples; i++) {
      const t = i / SAMPLE_RATE;
      const attack = Math.min(1, t / 0.006);
      let sL = 0;
      let sR = 0;
      for (const p of partials) {
        const env = attack * Math.exp(-t * p.d);
        sL += Math.sin(2 * Math.PI * p.f * t) * p.g * env;
        sR += Math.sin(2 * Math.PI * (p.f * 1.003) * t) * p.g * env;
      }
      left[i] = sL * 0.7;
      right[i] = sR * 0.7;
    }
  } else if (name === 'click') {
    for (let i = 0; i < totalSamples; i++) {
      const t = i / SAMPLE_RATE;
      const tone = Math.sin(2 * Math.PI * 2200 * t) * Math.exp(-t * 180);
      const transient = (rand() * 2 - 1) * Math.exp(-t * 320);
      const val = (tone * 0.65 + transient * 0.45) * 0.85;
      left[i] = val;
      right[i] = val;
    }
  } else if (name === 'tick') {
    for (let i = 0; i < totalSamples; i++) {
      const t = i / SAMPLE_RATE;
      const body = (Math.sin(2 * Math.PI * 1400 * t) * 0.6 + Math.sin(2 * Math.PI * 2800 * t) * 0.4) * Math.exp(-t * 95);
      left[i] = body * 0.8;
      right[i] = body * 0.8;
    }
  }

  return encodeStereoWav(left, right, SAMPLE_RATE);
}

function parseStemSpec(spec, label, baseDir) {
  if (spec === undefined || spec === null) return null;
  if (typeof spec === 'string') {
    if (!spec.trim()) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} path must be non-empty`);
    return { path: path.resolve(baseDir, spec), gain_db: 0 };
  }
  if (typeof spec === 'object' && !Array.isArray(spec)) {
    if (typeof spec.path !== 'string' || !spec.path.trim()) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label}.path must be a non-empty string`);
    }
    const gainDb = spec.gain_db === undefined ? 0 : Number(spec.gain_db);
    if (!Number.isFinite(gainDb)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label}.gain_db must be a finite number`);
    }
    return { path: path.resolve(baseDir, spec.path), gain_db: gainDb };
  }
  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} must be a path string or { path, gain_db }`);
}

async function probeDuration(filePath) {
  const res = await runCmd(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', filePath],
    { timeoutMs: 15_000, errorCode: ERROR_CODES.SOURCE_INVALID },
  );
  const d = Number.parseFloat(res.stdout);
  if (!Number.isFinite(d) || d <= 0) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Cannot determine audio duration for ${filePath}`);
  }
  return d;
}

export default {
  name: 'audio',
  version: '2.0.0',
  provides: ['audio'],
  needs: ['env'],

  register(api) {
    api.registerService('audio', { synthesizeBed, synthesizeSfx });

    api.registerCommand({
      name: 'synth',
      summary: '100% offline DSP synthesizer: music beds (`synth bed`) and 7 one-shot SFX (`synth sfx`)',
      usage: 'reels-studio synth [bed --out <file.wav> --duration 12 --bpm 112 --seed <slug> --key Am | sfx --name <whoosh|pop|riser|boom|chime|click|tick> --out <file.wav> --duration 0.6]',
      async run({ args, flags }) {
        const sub = args[0];
        const outArg = flags.out ? String(flags.out) : '';
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.wav> is required');
        const absOut = guardNotOverwriteSource(outArg, []);

        if (sub === 'bed') {
          const duration = Number.parseFloat(String(flags.duration ?? '12'));
          const bpm = Number.parseFloat(String(flags.bpm ?? '112'));
          if (!Number.isFinite(duration) || duration <= 0 || duration > 600) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--duration must be > 0 and <= 600 seconds');
          }
          if (!Number.isFinite(bpm) || bpm < 60 || bpm > 200) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--bpm must be between 60 and 200');
          }
          const seed = String(flags.seed || 'reels-studio-bed');
          const key = String(flags.key || 'Am');

          const gridPath = guardNotOverwriteSource(
            flags.grid ? path.resolve(String(flags.grid)) : `${absOut}.grid.json`,
            [],
          );

          const { wavBuffer, beatGrid } = synthesizeBed({ duration, bpm, seed, key });
          atomicWriteFile(absOut, wavBuffer, { rejectHardlink: true });
          safeWriteText(gridPath, `${JSON.stringify(beatGrid, null, 2)}\n`);

          return {
            subcommand: 'bed',
            out: absOut,
            grid: gridPath,
            bytes: wavBuffer.byteLength,
            duration: beatGrid.duration,
            bpm,
            key: beatGrid.key,
            seed,
            beats_count: beatGrid.beats.length,
            sections: beatGrid.sections,
          };
        }

        if (sub === 'sfx') {
          const name = String(flags.name || args[1] || '');
          const duration = Number.parseFloat(String(flags.duration ?? '0.6'));
          if (!Number.isFinite(duration) || duration <= 0 || duration > 15) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--duration must be > 0 and <= 15 seconds');
          }
          const seed = String(flags.seed || `sfx-${name}`);
          const wavBuffer = synthesizeSfx({ name, duration, seed });
          atomicWriteFile(absOut, wavBuffer, { rejectHardlink: true });

          return {
            subcommand: 'sfx',
            name,
            out: absOut,
            bytes: wavBuffer.byteLength,
            duration: Number(duration.toFixed(3)),
            sample_rate: SAMPLE_RATE,
            channels: CHANNELS,
          };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown synth subcommand: "${sub || ''}"`,
          { hint: 'Use `reels-studio synth bed` or `reels-studio synth sfx`.' },
        );
      },
    });

    api.registerCommand({
      name: 'mix',
      summary: 'Mix voice + sidechain-ducked music + timed SFX cues into a master WAV',
      usage: 'reels-studio mix --plan <mix.json> --out <file.wav>',
      async run({ flags }) {
        const planArg = flags.plan ? String(flags.plan) : '';
        const outArg = flags.out ? String(flags.out) : '';
        if (!planArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--plan <mix.json> is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.wav> is required');

        const absPlan = path.resolve(planArg);
        if (!fs.existsSync(absPlan)) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Mix plan not found: ${planArg}`);
        }
        let plan;
        try {
          plan = JSON.parse(fs.readFileSync(absPlan, 'utf8'));
        } catch {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Invalid JSON in mix plan');
        }
        if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Mix plan must be a JSON object');
        }

        const baseDir = path.dirname(absPlan);
        const voice = parseStemSpec(plan.voice, 'voice', baseDir);
        const music = parseStemSpec(plan.music, 'music', baseDir);

        if (plan.cues !== undefined && !Array.isArray(plan.cues)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'mix.cues must be an array');
        }
        const cues = (plan.cues || []).map((c, idx) => {
          if (!c || typeof c !== 'object' || typeof c.path !== 'string' || !c.path.trim()) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `cues[${idx}].path must be a non-empty string`);
          }
          const at = Number(c.at);
          if (!Number.isFinite(at) || at < 0) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `cues[${idx}].at must be a finite number >= 0`);
          }
          const gainDb = c.gain_db === undefined ? 0 : Number(c.gain_db);
          if (!Number.isFinite(gainDb)) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `cues[${idx}].gain_db must be a finite number`);
          }
          return { path: path.resolve(baseDir, c.path), at, gain_db: gainDb };
        });

        if (!voice && !music && cues.length === 0) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Mix plan must provide at least one of voice, music, or cues');
        }

        const fadeOut = plan.fade_out === undefined ? 0.4 : Number(plan.fade_out);
        if (!Number.isFinite(fadeOut) || fadeOut < 0) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'mix.fade_out must be a finite number >= 0');
        }

        const sources = [absPlan];
        if (voice) {
          if (!fs.existsSync(voice.path)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Voice file not found: ${voice.path}`);
          sources.push(voice.path);
        }
        if (music) {
          if (!fs.existsSync(music.path)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Music file not found: ${music.path}`);
          sources.push(music.path);
        }
        for (const c of cues) {
          if (!fs.existsSync(c.path)) throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Cue file not found: ${c.path}`);
          sources.push(c.path);
        }

        const absOut = guardNotOverwriteSource(outArg, sources);

        let duration = plan.duration === undefined ? null : Number(plan.duration);
        if (duration !== null && (!Number.isFinite(duration) || duration <= 0)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'mix.duration must be a positive finite number');
        }
        if (duration === null) {
          if (voice) {
            duration = await probeDuration(voice.path);
          } else if (music) {
            duration = await probeDuration(music.path);
          } else {
            const cueEnds = await Promise.all(cues.map(async (c) => c.at + (await probeDuration(c.path))));
            duration = Math.max(...cueEnds);
          }
        }

        const ffInputs = [];
        const filters = [];
        const mixLabels = [];
        let inputIdx = 0;

        if (voice) {
          const voiceIdx = inputIdx++;
          ffInputs.push('-i', voice.path);
          const vGain = voice.gain_db !== 0 ? `,volume=${voice.gain_db}dB` : '';
          filters.push(
            `[${voiceIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo${vGain},apad=whole_dur=${duration.toFixed(3)},atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS[v_raw]`,
          );
          if (music) {
            filters.push(`[v_raw]asplit=2[v_main][v_sc]`);
            mixLabels.push('[v_main]');
          } else {
            mixLabels.push('[v_raw]');
          }
        }

        if (music) {
          const musicIdx = inputIdx++;
          ffInputs.push('-stream_loop', '-1', '-i', music.path);
          const mGain = music.gain_db !== 0 ? `,volume=${music.gain_db}dB` : ',volume=-10dB';
          filters.push(
            `[${musicIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo${mGain},atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS[m_pre]`,
          );
          if (voice) {
            filters.push(
              `[m_pre][v_sc]sidechaincompress=threshold=0.03:ratio=6:attack=25:release=250:makeup=1[m_duck]`,
            );
            mixLabels.push('[m_duck]');
          } else {
            mixLabels.push('[m_pre]');
          }
        }

        cues.forEach((c, idx) => {
          const cIdx = inputIdx++;
          ffInputs.push('-i', c.path);
          const delayMs = Math.round(c.at * 1000);
          const cGain = c.gain_db !== 0 ? `,volume=${c.gain_db}dB` : '';
          filters.push(
            `[${cIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo${cGain},adelay=${delayMs}|${delayMs},apad=whole_dur=${duration.toFixed(3)},atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS[cue${idx}]`,
          );
          mixLabels.push(`[cue${idx}]`);
        });

        const fadeFilter =
          fadeOut > 0 && duration > fadeOut
            ? `,afade=t=out:st=${Math.max(0, duration - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`
            : '';

        if (mixLabels.length === 1) {
          filters.push(`${mixLabels[0]}highpass=f=45,alimiter=limit=0.84:attack=7:release=80:level=disabled${fadeFilter}[aout]`);
        } else {
          filters.push(
            `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0,highpass=f=45,alimiter=limit=0.84:attack=7:release=80:level=disabled${fadeFilter}[aout]`,
          );
        }

        await withSafeTempDir('reels-studio-mix', async (tmpDir) => {
          const tmpOut = path.join(tmpDir, 'master.wav');
          await runCmd(
            'ffmpeg',
            [
              '-y', '-hide_banner', '-loglevel', 'error',
              ...ffInputs,
              '-filter_complex', filters.join(';'),
              '-map', '[aout]',
              '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
              tmpOut,
            ],
            { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
          );
          publishStagedFile(tmpOut, absOut, { sources });
        });

        return {
          out: absOut,
          duration: Number(duration.toFixed(3)),
          ducking: Boolean(voice && music),
          cues_count: cues.length,
        };
      },
    });

    api.registerCommand({
      name: 'vocal-split',
      summary: 'Separate vocals and backing instrumental (offline DSP Mid-Side + vocal bandpass, or local Demucs if installed)',
      usage: 'reels-studio vocal-split <media> --out-dir <dir> [--mode auto|dsp|demucs]',
      async run({ args, flags }) {
        const inArg = args[0] || flags.in || flags.input;
        const outDirArg = flags['out-dir'] || flags.out;
        if (!inArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input audio/video file is required');
        if (!outDirArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out-dir <dir> is required');

        const absIn = path.resolve(String(inArg));
        if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
          throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Media file not found: ${inArg}`);
        }
        const absOutDir = path.resolve(String(outDirArg));
        ensureDirSafe(absOutDir);
        const vocalsOut = path.join(absOutDir, 'vocals.wav');
        const instOut = path.join(absOutDir, 'instrumental.wav');
        guardNotOverwriteSource(vocalsOut, [absIn]);
        guardNotOverwriteSource(instOut, [absIn]);

        const reqMode = String(flags.mode || 'auto').toLowerCase();
        if (!['auto', 'dsp', 'demucs'].includes(reqMode)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --mode "${reqMode}" (valid: auto, dsp, demucs)`);
        }

        const demucsBin = findVenvBinary(['demucs'], ['REELS_STUDIO_AUDIO_PYTHON']);
        if (reqMode === 'demucs' && !demucsBin) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'demucs is not installed in PATH or local reels-studio venv', {
            exitCode: 2,
            hint: 'Install `demucs` into ~/.reels-studio/venv or use --mode dsp (0-dependency offline Mid-Side separator).',
          });
        }
        const engineUsed = (reqMode === 'demucs' || (reqMode === 'auto' && demucsBin)) ? 'demucs' : 'ffmpeg-dsp-midside';

        await withSafeTempDir('reels-studio-vocalsplit', async (tmpDir) => {
          const tmpVocals = path.join(tmpDir, 'vocals.wav');
          const tmpInst = path.join(tmpDir, 'instrumental.wav');
          if (engineUsed === 'demucs') {
            const demDir = path.join(tmpDir, 'demucs_out');
            await runCmd(demucsBin, ['--two-stems=vocals', '-o', demDir, absIn], { timeoutMs: 300_000 });
            const base = path.basename(absIn, path.extname(absIn));
            const modelDirs = fs.existsSync(demDir) ? fs.readdirSync(demDir) : [];
            let foundV = null;
            let foundI = null;
            for (const md of modelDirs) {
              const candV = path.join(demDir, md, base, 'vocals.wav');
              const candI = path.join(demDir, md, base, 'no_vocals.wav');
              if (fs.existsSync(candV) && fs.existsSync(candI)) {
                foundV = candV;
                foundI = candI;
                break;
              }
            }
            if (!foundV || !foundI) {
              throw new ReelsStudioError(ERROR_CODES.RENDER_FAILED, 'Demucs did not emit vocals.wav & no_vocals.wav');
            }
            await runCmd('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', foundV, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', tmpVocals], { timeoutMs: 60_000 });
            await runCmd('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', foundI, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', tmpInst], { timeoutMs: 60_000 });
          } else {
            // 0-dependency offline DSP vocal/backing split:
            // Vocals: center-weighted mono-to-stereo speech presence band (110Hz..7.8kHz) + gentle denoise + anti-clipping limiter
            // Instrumental: stereo side difference (L-R) + preserved sub-bass (<140Hz) + gentle smoothing
            await runCmd(
              'ffmpeg',
              [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-i', absIn,
                '-filter_complex',
                '[0:a]aformat=sample_rates=48000:channel_layouts=stereo,asplit=3[s_voc][s_side][s_low];'
                + '[s_voc]pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1,highpass=f=110,lowpass=f=7800,afftdn=nf=-22,alimiter=limit=0.84:attack=7:release=80:level=disabled[voc];'
                + '[s_side]pan=stereo|c0=0.85*c0-0.85*c1|c1=0.85*c1-0.85*c0,highpass=f=140[side];'
                + '[s_low]lowpass=f=140,volume=-4dB[low];'
                + '[side][low]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.84:attack=7:release=80:level=disabled[inst]',
                '-map', '[voc]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', tmpVocals,
                '-map', '[inst]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', tmpInst,
              ],
              { timeoutMs: 120_000, errorCode: ERROR_CODES.RENDER_FAILED },
            );
          }

          publishTransaction([
            { stagedPath: tmpVocals, destPath: vocalsOut, sources: [absIn] },
            { stagedPath: tmpInst, destPath: instOut, sources: [absIn] },
          ]);
        });

        const dur = await probeDuration(vocalsOut);
        return {
          in: absIn,
          engine: engineUsed,
          vocals: vocalsOut,
          instrumental: instOut,
          sample_rate: 48000,
          duration: Number(dur.toFixed(3)),
        };
      },
    });

    api.registerMcpTool({
      name: 'reels_vocal_split',
      description: 'Separate vocals and backing instrumental stems offline (DSP Mid-Side or Demucs if installed).',
      inputSchema: {
        type: 'object',
        required: ['input', 'out_dir'],
        properties: {
          input: { type: 'string' },
          out_dir: { type: 'string' },
          mode: { type: 'string', description: 'auto | dsp | demucs' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('vocal-split', [String(args.input)], {
          'out-dir': args.out_dir,
          mode: args.mode || 'auto',
        });
      },
    });
  },
};
