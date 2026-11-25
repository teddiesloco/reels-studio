// Reels Studio v2.0 — Speech Module: tts (pluggable registry), transcribe, viral-score

import fs from 'node:fs';
import path from 'node:path';
import { ReelsStudioError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd, whichBin } from '../core/exec.mjs';
import {
  ensureDirSafe,
  guardNotOverwriteSource,
  publishTransaction,
  safeWriteText,
  withSafeTempDir,
} from '../core/paths.mjs';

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

registerTtsAdapter('vieneu', {
  isAvailable: () => Boolean(whichBin(['vieneu-tts', 'vieneu'])),
  async synth({ text, voice, outPath, tmpDir }) {
    const bin = whichBin(['vieneu-tts', 'vieneu']);
    const wav = path.join(tmpDir, 'vieneu.wav');
    const args = ['--text', text, '--out', wav];
    if (voice) args.push('--voice', voice);
    await runCmd(bin, args, { timeoutMs: 90_000 });
    await convertAudioToTarget(wav, outPath);
  },
});

async function convertAudioToTarget(srcAudio, outPath) {
  const isWav = /\.wav$/i.test(outPath);
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', srcAudio, '-ar', '48000', '-ac', '2'];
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
  version: '2.0.0',
  provides: ['speech'],
  needs: ['media'],

  register(api) {
    api.registerService('speech', { parseSrtOrVtt, buildSrtFromSegments, registerTtsAdapter });

    api.registerCommand({
      name: 'tts',
      summary: 'Generate voiceover audio + synced SRT via pluggable local/CLI TTS adapters',
      usage: 'reels-studio tts --text <text|@file> --out <file.mp3|wav> [--provider auto|edge|say|espeak|vieneu] [--voice <name>] [--dict <dict.json>]',
      async run({ flags }) {
        const rawTextArg = flags.text ? String(flags.text) : '';
        const outArg = flags.out ? String(flags.out) : '';
        if (!rawTextArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--text <text|@file> is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.mp3|wav> is required');
        if (!/\.(mp3|wav)$/i.test(outArg)) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out must end in .mp3 or .wav');
        }

        const sources = [];
        let spokenText = rawTextArg;
        if (rawTextArg.startsWith('@')) {
          const scriptPath = path.resolve(rawTextArg.slice(1));
          if (!fs.existsSync(scriptPath) || !fs.statSync(scriptPath).isFile()) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Script file not found: ${rawTextArg.slice(1)}`);
          }
          sources.push(scriptPath);
          spokenText = fs.readFileSync(scriptPath, 'utf8');
        }

        let replacementsApplied = 0;
        if (flags.dict) {
          const dictPath = path.resolve(String(flags.dict));
          if (!fs.existsSync(dictPath)) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Dictionary file not found: ${flags.dict}`);
          }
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

        const absOut = path.resolve(outArg);
        const baseNoExt = absOut.replace(/\.(mp3|wav)$/i, '');
        const srtPath = `${baseNoExt}.srt`;
        const jsonPath = `${baseNoExt}.json`;

        // Protect @script, --dict, and linked destinations for audio + srt + json sidecars
        guardNotOverwriteSource(absOut, sources);
        guardNotOverwriteSource(srtPath, sources);
        guardNotOverwriteSource(jsonPath, sources);

        const reqProvider = String(flags.provider || 'auto');
        let chosenName = null;
        if (reqProvider === 'auto') {
          for (const name of ['edge', 'say', 'espeak', 'vieneu']) {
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
              hint: 'Install edge-tts / espeak-ng / vieneu or use --provider auto.',
            });
          }
          chosenName = reqProvider;
        }

        if (!chosenName) {
          throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'No TTS engine found on PATH (edge-tts, say, espeak-ng, vieneu)', {
            exitCode: 2,
            hint: 'Install edge-tts (pip install edge-tts) or espeak-ng.',
          });
        }

        const voice = flags.voice ? String(flags.voice) : 'vi-VN-HoaiMyNeural';
        const outExt = path.extname(absOut).toLowerCase() || '.mp3';

        let duration = 1.0;
        let segments = [];
        await withSafeTempDir('reels-studio-tts', async (tmpDir) => {
          // Collision-free staged name (never collides with adapter intermediates like edge.mp3 / espeak.wav / say.aiff)
          const tmpOut = path.join(tmpDir, `staged_tts_output${outExt}`);
          await ttsAdapters.get(chosenName).synth({ text: spokenText, voice, outPath: tmpOut, tmpDir });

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
            `${JSON.stringify({ provider: chosenName, voice, duration: Number(duration.toFixed(3)), segments }, null, 2)}\n`,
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
          voice,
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
      summary: 'Transcribe media via whisper-cli or import SRT/VTT with optional script coverage check',
      usage: 'reels-studio transcribe <media> --out <dir> [--lang auto] [--srt-in <file>] [--script <file>]',
      async run({ args, flags }) {
        const mediaArg = args[0];
        const outDir = flags.out ? path.resolve(String(flags.out)) : null;
        if (!outDir) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <dir> is required');

        const sources = [];
        let segments = [];
        let sourceKind = 'whisper';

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
          const whisperBin = whichBin(['whisper-cli', 'whisper']);
          if (!whisperBin) {
            throw new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'whisper-cli not found on PATH', {
              exitCode: 2,
              hint: 'Install whisper.cpp (`brew install whisper-cpp`) or supply an existing subtitle via --srt-in.',
            });
          }

          await withSafeTempDir('reels-studio-stt', async (tmpDir) => {
            const wav16 = path.join(tmpDir, 'audio16k.wav');
            await runCmd(
              'ffmpeg',
              ['-y', '-hide_banner', '-loglevel', 'error', '-i', absMedia, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav16],
              { timeoutMs: 90_000 },
            );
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

        const payload = {
          version: '2.0.0',
          source_kind: sourceKind,
          language: String(flags.lang || 'auto'),
          duration: segments.length ? segments[segments.length - 1].end : 0,
          segments,
          script_coverage: scriptCoverage,
        };
        safeWriteText(jsonOut, `${JSON.stringify(payload, null, 2)}\n`, { rootDir: outDir, sources });
        safeWriteText(srtOut, buildSrtFromSegments(segments), { rootDir: outDir, sources });

        return {
          out: outDir,
          transcript: jsonOut,
          srt: srtOut,
          segments_count: segments.length,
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
  },
};
