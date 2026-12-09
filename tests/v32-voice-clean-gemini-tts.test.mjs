// Reels Studio v3.2 — Gemini AI Studio TTS Adapter, Clean VieNeu Presets & Pure Linear Gain Loudnorm Tests
// 100% offline: uses loopback HTTP mock server and FFmpeg fixtures; zero real API keys.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildAudioTargetFilterChain,
  GEMINI_DEFAULT_VOICE,
  GEMINI_PRESET_VOICES,
  isGeminiExplicitlyConfigured,
  validateGeminiSshHost,
  VOICE_EMOTION_PRESETS,
} from '../engine/modules/speech.mjs';
import {
  applyPass2Loudnorm,
  isVerifiedDigitalSilence,
  measureEbur128,
  measureVolumeDetect,
} from '../engine/modules/jetlag-repurpose.mjs';
import { measureLoudness } from '../engine/modules/video.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');
const GEMINI_PY = path.join(REPO_ROOT, 'scripts', 'gemini-tts.py');

const GOOGLE_KEY_PREFIX = ['AI', 'za'].join('');
const FAKE_PROD_KEY = [GOOGLE_KEY_PREFIX, 'SyMockProdPatternTestKey0000000000001'].join('');
const MOCK_KEY_1 = 'mock_tts_unit_key_one_00000000000000001';
const MOCK_KEY_2 = 'mock_tts_unit_key_two_00000000000000002';

let TMP_ROOT = '';
let HOME_DIR = '';
let WORK_DIR = '';

function whichExe(name) {
  const res = spawnSync('which', [name], { encoding: 'utf8', timeout: 5000 });
  if (res.status !== 0) return null;
  return res.stdout.trim().split('\n')[0] || null;
}

function runCli(args, opts = {}) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.GEMINI_API_KEY;
  delete cleanEnv.GEMINI_API_KEYS;
  delete cleanEnv.REELS_STUDIO_TTS_PROVIDER;
  delete cleanEnv.REELS_STUDIO_GEMINI_VPS;
  delete cleanEnv.REELS_STUDIO_GEMINI_TEST_BASE_URL;
  delete cleanEnv.REELS_STUDIO_GEMINI_ALLOW_MOCK;

  const res = spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd: opts.cwd || WORK_DIR,
    env: {
      ...cleanEnv,
      REELS_STUDIO_HOME: opts.home || HOME_DIR,
      ...(opts.env || {}),
    },
    encoding: 'utf8',
    timeout: opts.timeout || 90_000,
  });
  let json = null;
  const trimmed = String(res.stdout || '').trim();
  if (trimmed) {
    try {
      json = JSON.parse(trimmed);
    } catch {}
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

function runSubprocessAsync(bin, args, opts = {}) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.GEMINI_API_KEY;
  delete cleanEnv.GEMINI_API_KEYS;
  delete cleanEnv.REELS_STUDIO_TTS_PROVIDER;
  delete cleanEnv.REELS_STUDIO_GEMINI_VPS;
  delete cleanEnv.REELS_STUDIO_GEMINI_TEST_BASE_URL;
  delete cleanEnv.REELS_STUDIO_GEMINI_ALLOW_MOCK;

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd || WORK_DIR,
      env: {
        ...cleanEnv,
        REELS_STUDIO_HOME: opts.home || HOME_DIR,
        ...(opts.env || {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      reject(new Error(`Subprocess timed out: ${bin} ${args.join(' ')}`));
    }, opts.timeout || 60_000);
    timer.unref?.();

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c) => {
      stdout += c;
    });
    child.stderr.on('data', (c) => {
      stderr += c;
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      let json = null;
      const trimmed = stdout.trim();
      if (trimmed) {
        try {
          json = JSON.parse(trimmed);
        } catch {}
      }
      resolve({ status, stdout, stderr, json });
    });
  });
}

async function runJetlagCliResilient(args, opts = {}) {
  const { logFile, ...spawnOpts } = opts;
  let res = await runSubprocessAsync(process.execPath, args, spawnOpts);
  const msg = String(res.json?.error?.message || res.stderr || res.stdout || '');
  const logHits = logFile && fs.existsSync(logFile)
    ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).length
    : 0;
  const isPlaywrightInfraFlake =
    res.status !== 0 &&
    logHits === 0 &&
    (msg.includes('Cannot use V8 Proxy resolver in single process mode') || msg.includes('playwright._impl._errors'));
  if (isPlaywrightInfraFlake) {
    res = await runSubprocessAsync(process.execPath, args, spawnOpts);
  }
  return res;
}

function writeFastVideoOnlyMotionShim(dir, realFfmpeg, realPy3) {
  const shimPath = path.join(dir, 'python3');
  const script = `#!/bin/sh
is_motion=0
has_audio=0
out=""
w="1080"
h="1920"
fps="30"
dur="2.0"
prev=""
for a in "$@"; do
  case "$prev" in
    --out) out="$a"; prev=""; continue ;;
    --width) w="$a"; prev=""; continue ;;
    --height) h="$a"; prev=""; continue ;;
    --fps) fps="$a"; prev=""; continue ;;
    --duration) dur="$a"; prev=""; continue ;;
  esac
  case "$a" in
    *render-html-motion.py) is_motion=1 ;;
    --audio) has_audio=1 ;;
    --out|--width|--height|--fps|--duration) prev="$a" ;;
  esac
done
if [ "$is_motion" = "1" ] && [ "$has_audio" = "0" ] && [ -n "$out" ]; then
  exec "${realFfmpeg}" -y -hide_banner -loglevel error -f lavfi -i "color=c=#141210:s=\${w}x\${h}:r=\${fps}:d=\${dur}" -c:v libx264 -preset ultrafast -pix_fmt yuv420p -movflags +faststart "$out"
fi
exec "${realPy3}" "$@"
`;
  fs.writeFileSync(shimPath, script, 'utf8');
  fs.chmodSync(shimPath, 0o755);
}

function makeSinePcm24kBase64(durationSec = 0.5, freqHz = 440) {
  const sr = 24000;
  const count = Math.floor(sr * durationSec);
  const buf = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sr) * 12000);
    buf.writeInt16LE(sample, i * 2);
  }
  return buf.toString('base64');
}

function writeCodexBurstProbeWav(outWav) {
  // Exact 48kHz stereo PCM16 5s probe: 0.018*sin(997 Hz) bed + 8 ms 0.94*sin(1100 Hz) burst every second
  const sr = 48000;
  const durSec = 5.0;
  const nFrames = Math.floor(sr * durSec);
  const dataBytes = nFrames * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 4, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 4, 'ascii');
  buf.write('fmt ', 12, 4, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 4, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < nFrames; i++) {
    const t = i / sr;
    let v = 0.018 * Math.sin(2 * Math.PI * 997 * t);
    if ((t % 1.0) < 0.008) {
      v += 0.94 * Math.sin(2 * Math.PI * 1100 * t);
    }
    v = Math.max(-1.0, Math.min(1.0, v));
    const s = Math.round(v * 32767);
    const off = 44 + i * 4;
    buf.writeInt16LE(s, off);
    buf.writeInt16LE(s, off + 2);
  }
  fs.writeFileSync(outWav, buf);
}

function ffprobeJson(filePath) {
  const res = spawnSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath], {
    encoding: 'utf8',
    timeout: 20_000,
  });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

before(() => {
  TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v32-voice-test-'));
  HOME_DIR = path.join(TMP_ROOT, 'home');
  WORK_DIR = path.join(TMP_ROOT, 'work');
  fs.mkdirSync(HOME_DIR, { recursive: true });
  fs.mkdirSync(WORK_DIR, { recursive: true });
});

after(() => {
  if (TMP_ROOT && fs.existsSync(TMP_ROOT)) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
});

describe('v3.2 Voice Clean: Gemini AI Studio TTS Adapter, Zero-Atempo & Anti-Dynamic-AGC', () => {
  test('tts --list-voices --provider gemini and python bridge return 8 Gemini voices while keeping 25 VieNeu presets', () => {
    assert.equal(GEMINI_DEFAULT_VOICE, 'Charon');
    assert.equal(GEMINI_PRESET_VOICES.length, 8);

    const cliGem = runCli(['tts', '--list-voices', '--provider', 'gemini']);
    assert.equal(cliGem.status, 0, cliGem.stderr || cliGem.stdout);
    assert.equal(cliGem.json?.provider, 'gemini');
    assert.equal(cliGem.json?.default_voice, 'Charon');
    assert.equal(cliGem.json?.voices_count, 8);
    assert.equal(cliGem.json?.sample_rate, 48000);

    const pyGem = spawnSync('python3', [GEMINI_PY, '--list-voices'], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(pyGem.status, 0, pyGem.stderr);
    const pyJson = JSON.parse(pyGem.stdout.trim());
    assert.equal(pyJson.ok, true);
    assert.equal(pyJson.provider, 'gemini');
    assert.equal(pyJson.default_voice, 'Charon');
    assert.equal(pyJson.voices_count, 8);

    const cliDefault = runCli(['tts', '--list-voices']);
    assert.equal(cliDefault.status, 0, cliDefault.stderr || cliDefault.stdout);
    assert.equal(cliDefault.json?.provider, 'vieneu');
    assert.equal(cliDefault.json?.voices_count, 25);
  });

  test('P2-1 & presets: all 7 VOICE_EMOTION_PRESETS lock tempo=1.0, filter uses >1e-6 (1.000/1.005/1.060), auto offline gate holds', () => {
    const presetList = Object.values(VOICE_EMOTION_PRESETS);
    assert.equal(presetList.length, 7);
    for (const preset of presetList) {
      assert.equal(preset.tempo, 1.0, `Preset ${preset.id} must have tempo === 1.0 (no WSOLA buzz)`);
    }

    assert.equal(buildAudioTargetFilterChain({ tempo: 1.06 }), '');
    assert.equal(buildAudioTargetFilterChain({ tempo: 1.005, explicitTempo: false }), '');
    assert.equal(buildAudioTargetFilterChain({ tempo: 1.0, explicitTempo: true, softenVieneu: false }), '');
    assert.equal(buildAudioTargetFilterChain({ tempo: 1.005, explicitTempo: true, softenVieneu: false }), 'atempo=1.005');
    assert.equal(buildAudioTargetFilterChain({ tempo: 1.06, explicitTempo: true, softenVieneu: false }), 'atempo=1.060');
    assert.equal(
      buildAudioTargetFilterChain({ tempo: 1.0, explicitTempo: false, softenVieneu: true }),
      'highpass=f=75,highshelf=f=6500:g=-2.5',
    );
    assert.equal(
      buildAudioTargetFilterChain({ tempo: 1.06, explicitTempo: true, softenVieneu: true }),
      'atempo=1.060,highpass=f=75,highshelf=f=6500:g=-2.5',
    );

    const prevVars = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GEMINI_API_KEYS: process.env.GEMINI_API_KEYS,
      REELS_STUDIO_TTS_PROVIDER: process.env.REELS_STUDIO_TTS_PROVIDER,
      REELS_STUDIO_GEMINI_VPS: process.env.REELS_STUDIO_GEMINI_VPS,
    };
    try {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEYS;
      delete process.env.REELS_STUDIO_TTS_PROVIDER;
      delete process.env.REELS_STUDIO_GEMINI_VPS;
      assert.equal(isGeminiExplicitlyConfigured(), false);
      process.env.REELS_STUDIO_GEMINI_VPS = '1';
      assert.equal(isGeminiExplicitlyConfigured(), true);
    } finally {
      for (const [k, v] of Object.entries(prevVars)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  test('P1-2: CLI --provider auto without Gemini env never calls edge-tts stub (only explicit --provider edge does)', () => {
    const realFfmpeg = whichExe('ffmpeg');
    const realFfprobe = whichExe('ffprobe');
    assert.ok(realFfmpeg && realFfprobe, 'ffmpeg and ffprobe required');

    const isoBinNoSay = path.join(WORK_DIR, 'iso-bin-nosay');
    fs.mkdirSync(isoBinNoSay, { recursive: true });
    const edgeMarker = path.join(WORK_DIR, 'edge-invoked.log');
    if (fs.existsSync(edgeMarker)) fs.unlinkSync(edgeMarker);

    const writeWrap = (dir, name, content) => {
      const p = path.join(dir, name);
      fs.writeFileSync(p, content, 'utf8');
      fs.chmodSync(p, 0o755);
    };

    writeWrap(isoBinNoSay, 'ffmpeg', `#!/bin/sh\nexec "${realFfmpeg}" "$@"\n`);
    writeWrap(isoBinNoSay, 'ffprobe', `#!/bin/sh\nexec "${realFfprobe}" "$@"\n`);
    writeWrap(
      isoBinNoSay,
      'edge-tts',
      `#!/bin/sh
echo "called" >> "${edgeMarker}"
OUT=""
while [ "$#" -gt 0 ]; do
  if [ "$1" = "--write-media" ]; then
    OUT="$2"
    shift 2
  else
    shift
  fi
done
exec "${realFfmpeg}" -y -hide_banner -loglevel error -f lavfi -i sine=frequency=320:sample_rate=48000:duration=0.4 "$OUT"
`,
    );

    const autoNoSay = runCli(
      ['tts', '--provider', 'auto', '--text', 'Kiểm tra ngoại tuyến không dùng edge', '--out', path.join(WORK_DIR, 'auto-nosay.wav')],
      {
        env: {
          PATH: isoBinNoSay,
          REELS_STUDIO_VIENEU_PYTHON: 'none',
        },
      },
    );
    assert.equal(autoNoSay.status, 2, 'Without local TTS or Gemini, --provider auto must exit 2 instead of picking edge');
    assert.equal(autoNoSay.json?.error?.code, 'E-reels-studio-001');
    assert.equal(fs.existsSync(edgeMarker), false, 'edge-tts stub MUST NOT be called under --provider auto');

    // With local `say` stub present alongside `edge-tts`, `--provider auto` picks local `say` and ignores `edge-tts`
    const isoBinWithSay = path.join(WORK_DIR, 'iso-bin-withsay');
    fs.mkdirSync(isoBinWithSay, { recursive: true });
    writeWrap(isoBinWithSay, 'ffmpeg', `#!/bin/sh\nexec "${realFfmpeg}" "$@"\n`);
    writeWrap(isoBinWithSay, 'ffprobe', `#!/bin/sh\nexec "${realFfprobe}" "$@"\n`);
    writeWrap(isoBinWithSay, 'edge-tts', fs.readFileSync(path.join(isoBinNoSay, 'edge-tts'), 'utf8'));
    writeWrap(
      isoBinWithSay,
      'say',
      `#!/bin/sh
OUT=""
while [ "$#" -gt 0 ]; do
  if [ "$1" = "-o" ]; then
    OUT="$2"
    shift 2
  else
    shift
  fi
done
exec "${realFfmpeg}" -y -hide_banner -loglevel error -f lavfi -i sine=frequency=440:sample_rate=48000:duration=0.4 "$OUT"
`,
    );

    const autoWithSay = runCli(
      ['tts', '--provider', 'auto', '--text', 'Ưu tiên say cục bộ', '--out', path.join(WORK_DIR, 'auto-say.wav')],
      {
        env: {
          PATH: isoBinWithSay,
          REELS_STUDIO_VIENEU_PYTHON: 'none',
        },
      },
    );
    assert.equal(autoWithSay.status, 0, autoWithSay.stderr || autoWithSay.stdout);
    assert.equal(autoWithSay.json?.provider, 'say');
    assert.equal(fs.existsSync(edgeMarker), false, 'edge-tts stub MUST still never be called under --provider auto');

    // Explicit --provider edge still works
    const explicitEdge = runCli(
      ['tts', '--provider', 'edge', '--text', 'Gọi tường minh edge', '--out', path.join(WORK_DIR, 'explicit-edge.wav')],
      {
        env: {
          PATH: isoBinNoSay,
          REELS_STUDIO_VIENEU_PYTHON: 'none',
        },
      },
    );
    assert.equal(explicitEdge.status, 0, explicitEdge.stderr || explicitEdge.stdout);
    assert.equal(explicitEdge.json?.provider, 'edge');
    assert.equal(fs.existsSync(edgeMarker), true, 'Explicit --provider edge must run edge-tts');
  });

  test('Gemini adapter handles 404 model fallback, 429 key rotation, 48kHz stereo output, and zero key leaks', async () => {
    const pcmB64 = makeSinePcm24kBase64(0.45, 330);
    const seenRequests = [];

    const server = http.createServer((req, res) => {
      req.on('data', () => {});
      req.on('end', () => {
        const keyHeader = req.headers['x-goog-api-key'];
        seenRequests.push({ url: req.url, key: keyHeader });

        if (req.url === '/v1beta/interactions') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: `Model not found for key ${keyHeader}` } }));
          return;
        }
        if (req.url === '/v1beta/models/gemini-2.5-flash-preview-tts:generateContent') {
          if (keyHeader === MOCK_KEY_1) {
            res.writeHead(429, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: `Quota exceeded for ${MOCK_KEY_1}` } }));
            return;
          }
          if (keyHeader === MOCK_KEY_2) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              candidates: [{
                content: {
                  parts: [{
                    inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcmB64 },
                  }],
                },
              }],
            }));
            return;
          }
        }
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unexpected test route' } }));
      });
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      const outWav = path.join(WORK_DIR, 'mock-gemini-charon.wav');
      const r = await runSubprocessAsync(
        process.execPath,
        [
          BIN_PATH,
          'tts',
          '--provider', 'gemini',
          '--voice', 'Charon',
          '--emotion', 'storyteller',
          '--key-source', 'env',
          '--text', 'Kiểm tra giọng Gemini sạch không rè và xoay vòng key an toàn.',
          '--out', outWav,
        ],
        {
          env: {
            GEMINI_API_KEYS: `${MOCK_KEY_1},${MOCK_KEY_2}`,
            REELS_STUDIO_GEMINI_ALLOW_MOCK: '1',
            REELS_STUDIO_GEMINI_TEST_BASE_URL: `http://127.0.0.1:${port}`,
          },
        },
      );

      assert.equal(r.status, 0, r.stderr || r.stdout);
      assert.equal(r.json?.provider, 'gemini');
      assert.equal(r.json?.voice, 'Charon');
      assert.equal(r.json?.model_used, 'gemini-2.5-flash-preview-tts');
      assert.equal(r.json?.key_slot_used, '2/2');
      assert.equal(r.json?.key_source, 'env');
      assert.equal(r.json?.sample_rate, 48000);
      assert.equal(r.json?.tempo, 1);
      assert.equal(r.json?.atempo_applied, false);
      assert.equal(r.json?.soften_filter_applied, false);

      assert.ok(fs.existsSync(outWav));
      assert.ok(fs.existsSync(r.json.srt));
      assert.ok(fs.existsSync(r.json.meta));

      const probe = ffprobeJson(outWav);
      const aStream = probe.streams.find((s) => s.codec_type === 'audio');
      assert.equal(Number(aStream.sample_rate), 48000);
      assert.equal(Number(aStream.channels), 2);
      assert.equal(aStream.codec_name, 'pcm_s16le');

      assert.ok(seenRequests.length >= 3, 'Must attempt 3.8 model then rotate keys on 2.5-flash');
      assert.equal(seenRequests[0].key, MOCK_KEY_1);
      assert.equal(seenRequests[seenRequests.length - 1].key, MOCK_KEY_2);

      const metaContent = fs.readFileSync(r.json.meta, 'utf8');
      const srtContent = fs.readFileSync(r.json.srt, 'utf8');
      for (const blob of [r.stdout, r.stderr, metaContent, srtContent]) {
        assert.ok(!blob.includes(MOCK_KEY_1), 'Must never leak mock key 1');
        assert.ok(!blob.includes(MOCK_KEY_2), 'Must never leak mock key 2');
        assert.ok(!blob.includes(GOOGLE_KEY_PREFIX), 'Must not leak Google prefix');
      }
    } finally {
      server.close();
    }
  });

  test('P1-3 & P1-4: strict urlsplit host/userinfo validation, prod-key-to-mock refusal, and pre-truncation redaction across byte 180', async () => {
    let mockHits = 0;
    const straddleSecret = 'straddle_secret_token_across_180_boundary_998877';
    const querySecret = 'query_secret_token_776655';
    const headerSecret = 'header_secret_token_443322';
    const padding170 = 'x'.repeat(170);

    const server = http.createServer((_req, res) => {
      mockHits++;
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: {
            message: `${padding170}${straddleSecret} key=${querySecret} x-goog-api-key:${headerSecret} ${MOCK_KEY_1}`,
          },
        }),
      );
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      // 1. Mock URL rejected without REELS_STUDIO_GEMINI_ALLOW_MOCK=1
      const noFlag = await runSubprocessAsync(
        'python3',
        [GEMINI_PY, '--key-source', 'env', '--model', 'gemini-2.5-flash-preview-tts', '--text', 'hi', '--out', path.join(WORK_DIR, 'noflag.wav')],
        {
          env: {
            GEMINI_API_KEY: MOCK_KEY_1,
            REELS_STUDIO_GEMINI_TEST_BASE_URL: `http://127.0.0.1:${port}`,
          },
        },
      );
      assert.notEqual(noFlag.status, 0);
      assert.equal(mockHits, 0);

      // 2. Spoofed / userinfo / invalid port URLs rejected before any request
      for (const badBase of [
        'http://127.0.0.1.evil.com:8080',
        'http://127.0.0.1@evil.com:8080',
        'http://127.0.0.1:80@evil.com:8080',
        'https://generativelanguage.googleapis.com.evil.com',
        'http://localhost:99999',
        'http://127.0.0.1:8080/v1/extra',
      ]) {
        const badRes = await runSubprocessAsync(
          'python3',
          [GEMINI_PY, '--key-source', 'env', '--model', 'gemini-2.5-flash-preview-tts', '--text', 'hi', '--out', path.join(WORK_DIR, 'badurl.wav')],
          {
            env: {
              GEMINI_API_KEY: MOCK_KEY_1,
              REELS_STUDIO_GEMINI_ALLOW_MOCK: '1',
              REELS_STUDIO_GEMINI_TEST_BASE_URL: badBase,
            },
          },
        );
        assert.notEqual(badRes.status, 0, `Must reject disallowed URL ${badBase}`);
        assert.equal(badRes.json?.ok, false);
      }

      // 3. Refusing to send AIza production-prefixed key to mock loopback endpoint
      const prodOnMock = await runSubprocessAsync(
        'python3',
        [GEMINI_PY, '--key-source', 'env', '--model', 'gemini-2.5-flash-preview-tts', '--text', 'hi', '--out', path.join(WORK_DIR, 'prodmock.wav')],
        {
          env: {
            GEMINI_API_KEY: FAKE_PROD_KEY,
            REELS_STUDIO_GEMINI_ALLOW_MOCK: '1',
            REELS_STUDIO_GEMINI_TEST_BASE_URL: `http://127.0.0.1:${port}`,
          },
        },
      );
      assert.notEqual(prodOnMock.status, 0);
      assert.match(prodOnMock.json?.error || '', /production/i);
      assert.equal(mockHits, 0, 'Production key prefix MUST NEVER hit mock loopback server');

      // 4. Key straddling byte 170..210 in upstream HTTP error is redacted BEFORE [:180] truncation
      const redRes = await runSubprocessAsync(
        'python3',
        [GEMINI_PY, '--key-source', 'env', '--model', 'gemini-2.5-flash-preview-tts', '--text', 'hi', '--out', path.join(WORK_DIR, 'redact180.wav')],
        {
          env: {
            GEMINI_API_KEYS: `${straddleSecret},${MOCK_KEY_1}`,
            REELS_STUDIO_GEMINI_ALLOW_MOCK: '1',
            REELS_STUDIO_GEMINI_TEST_BASE_URL: `http://127.0.0.1:${port}`,
          },
        },
      );
      assert.notEqual(redRes.status, 0);
      assert.ok(mockHits >= 1);
      const combined = `${redRes.stdout}\n${redRes.stderr}`;
      for (const secret of [straddleSecret, querySecret, headerSecret, MOCK_KEY_1]) {
        for (let i = 0; i <= secret.length - 8; i += 4) {
          const slice = secret.slice(i, i + 8);
          assert.equal(combined.includes(slice), false, `Leaked 8-char fragment "${slice}" from ${secret}`);
        }
      }
      assert.ok(combined.includes('[REDACTED]'));

      // 5. Verify regex-only redaction of Google AIza prefix straddling byte 175 + P2-3 VPS worker hardening
      const pyCheck = spawnSync(
        'python3',
        [
          '-c',
          `import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("gtts", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
full = ("a" * 175) + sys.argv[2] + " tail"
red_full = mod.redact_secrets(full)
out = red_full[:180]
assert sys.argv[2][:6] not in red_full, red_full
assert "[REDACTED]" in red_full
assert "[REDA" in out
assert ".env.bak-20261118" not in mod.REMOTE_WORKER
assert "SIGTERM" in mod.REMOTE_WORKER and "finally:" in mod.REMOTE_WORKER
assert mod.BRIDGE_TOTAL_BUDGET_SEC < 240
print("OK")`,
          GEMINI_PY,
          FAKE_PROD_KEY,
        ],
        { encoding: 'utf8', timeout: 10_000 },
      );
      assert.equal(pyCheck.status, 0, pyCheck.stderr || pyCheck.stdout);
      assert.equal(pyCheck.stdout.trim(), 'OK');
    } finally {
      server.close();
    }
  });

  test('NoRedirectHandler blocks HTTP 302 redirect so x-goog-api-key never leaks to another host', async () => {
    let targetHit = false;
    const targetServer = http.createServer((_req, res) => {
      targetHit = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
    await new Promise((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
    const targetPort = targetServer.address().port;

    const redirectServer = http.createServer((_req, res) => {
      res.writeHead(302, { Location: `http://127.0.0.1:${targetPort}/stolen` });
      res.end('redirect');
    });
    await new Promise((resolve) => redirectServer.listen(0, '127.0.0.1', resolve));
    const redirPort = redirectServer.address().port;

    try {
      const outWav = path.join(WORK_DIR, 'redir-fail.wav');
      const res = await runSubprocessAsync(
        'python3',
        [
          GEMINI_PY,
          '--key-source', 'env',
          '--model', 'gemini-2.5-flash-preview-tts',
          '--text', 'Redirect security test.',
          '--out', outWav,
        ],
        {
          env: {
            GEMINI_API_KEY: MOCK_KEY_1,
            REELS_STUDIO_GEMINI_ALLOW_MOCK: '1',
            REELS_STUDIO_GEMINI_TEST_BASE_URL: `http://127.0.0.1:${redirPort}`,
          },
          timeout: 20_000,
        },
      );

      assert.notEqual(res.status, 0);
      assert.equal(targetHit, false, 'Redirect target must NEVER be contacted');
      assert.ok(!fs.existsSync(outWav));
      const parsed = JSON.parse(res.stdout.trim());
      assert.equal(parsed.ok, false);
      assert.ok(/redirect/i.test(parsed.error));
      assert.ok(!res.stdout.includes(MOCK_KEY_1) && !res.stderr.includes(MOCK_KEY_1));
    } finally {
      redirectServer.close();
      targetServer.close();
    }
  });

  test('P1-5: ancestor directory symlinks, .. traversal, and source identity guards enforced across tts, gemini-tts.py & jetlag-repurpose', () => {
    for (const badHost of ['render-box;id', 'render box', '$(whoami)', 'user@host', '-oProxyCommand=id', '../bad']) {
      assert.throws(() => validateGeminiSshHost(badHost), (e) => e?.code === 'E-reels-studio-003');
      const cliBad = runCli([
        'tts',
        '--provider', 'gemini',
        '--ssh-host', badHost,
        '--text', 'test',
        '--out', path.join(WORK_DIR, 'badhost.wav'),
      ]);
      assert.equal(cliBad.status, 2, `CLI must reject unsafe ssh-host ${badHost}`);
      assert.equal(cliBad.json?.error?.code, 'E-reels-studio-003');

      const pyBad = spawnSync(
        'python3',
        [GEMINI_PY, '--key-source', 'vps', '--ssh-host', badHost, '--text', 'test', '--out', path.join(WORK_DIR, 'pybad.wav')],
        { encoding: 'utf8', timeout: 10_000 },
      );
      assert.notEqual(pyBad.status, 0);
      assert.equal(JSON.parse(pyBad.stdout.trim()).ok, false);
    }

    const realDir = path.join(WORK_DIR, 'real-parent');
    fs.mkdirSync(realDir, { recursive: true });
    const linkParent = path.join(WORK_DIR, 'link-parent');
    if (!fs.existsSync(linkParent)) {
      fs.symlinkSync(realDir, linkParent);
    }

    const realTxtInParent = path.join(realDir, 'inside.txt');
    fs.writeFileSync(realTxtInParent, 'Nội dung hợp lệ.', 'utf8');
    const realWavInParent = path.join(realDir, 'voice.wav');
    execFileSync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=0.3',
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      realWavInParent,
    ]);
    const realPlanInParent = path.join(realDir, 'plan.json');
    fs.writeFileSync(realPlanInParent, JSON.stringify({ stages: [{ component: 'terminal-typing' }] }), 'utf8');

    // TTS CLI rejects symlink parent dirs on both input and output + direct overwrite/symlink/traversal
    const symParentInTts = runCli(['tts', '--provider', 'gemini', '--text', `@${path.join(linkParent, 'inside.txt')}`, '--out', path.join(WORK_DIR, 'p_ok.wav')]);
    assert.equal(symParentInTts.status, 2);
    assert.equal(symParentInTts.json?.error?.code, 'E-reels-studio-005');

    const symParentOutTts = runCli(['tts', '--provider', 'gemini', '--text', 'ok', '--out', path.join(linkParent, 'new_out.wav')]);
    assert.equal(symParentOutTts.status, 2);
    assert.equal(symParentOutTts.json?.error?.code, 'E-reels-studio-005');

    const overwriteWav = path.join(WORK_DIR, 'src_script.wav');
    fs.writeFileSync(overwriteWav, 'dummy', 'utf8');
    const owRes = runCli(['tts', '--provider', 'vieneu', '--ref-audio', overwriteWav, '--text', 'ok', '--out', overwriteWav]);
    assert.equal(owRes.status, 2);
    assert.equal(owRes.json?.error?.code, 'E-reels-studio-005');

    const owScriptRes = runCli(['tts', '--provider', 'gemini', '--text', `@${overwriteWav}`, '--out', overwriteWav]);
    assert.equal(owScriptRes.status, 2);
    assert.equal(owScriptRes.json?.error?.code, 'E-reels-studio-005');

    const travRes = runCli(['tts', '--provider', 'gemini', '--text', 'ok', '--out', `${WORK_DIR}${path.sep}..${path.sep}escape.wav`]);
    assert.equal(travRes.status, 2);
    assert.equal(travRes.json?.error?.code, 'E-reels-studio-005');

    // gemini-tts.py direct path guards
    const pySymParentOut = spawnSync(
      'python3',
      [GEMINI_PY, '--key-source', 'env', '--text', 'ok', '--out', path.join(linkParent, 'py_out.wav')],
      { encoding: 'utf8', timeout: 10_000 },
    );
    assert.notEqual(pySymParentOut.status, 0);
    assert.match(JSON.parse(pySymParentOut.stdout.trim()).error, /symlink/i);

    const pySymParentIn = spawnSync(
      'python3',
      [GEMINI_PY, '--key-source', 'env', '--text-file', path.join(linkParent, 'inside.txt'), '--out', path.join(WORK_DIR, 'py_ok.wav')],
      { encoding: 'utf8', timeout: 10_000 },
    );
    assert.notEqual(pySymParentIn.status, 0);
    assert.match(JSON.parse(pySymParentIn.stdout.trim()).error, /symlink/i);

    const pyTrav = spawnSync(
      'python3',
      [GEMINI_PY, '--key-source', 'env', '--text', 'ok', '--out', `${WORK_DIR}${path.sep}..${path.sep}escape.wav`],
      { encoding: 'utf8', timeout: 10_000 },
    );
    assert.notEqual(pyTrav.status, 0);
    assert.match(JSON.parse(pyTrav.stdout.trim()).error, /traversal/i);

    const pyOw = spawnSync(
      'python3',
      [GEMINI_PY, '--key-source', 'env', '--text-file', realTxtInParent, '--out', realTxtInParent],
      { encoding: 'utf8', timeout: 10_000 },
    );
    assert.notEqual(pyOw.status, 0);
    assert.match(JSON.parse(pyOw.stdout.trim()).error, /overwrite source/i);

    // jetlag-repurpose path traversal & symlink parent directory guards
    const jlTravOut = runCli([
      'jetlag-repurpose', '--mode', 'ui-stage',
      '--stages', JSON.stringify([{ component: 'terminal-typing' }]),
      '--out', `${WORK_DIR}${path.sep}..${path.sep}escape.mp4`,
    ]);
    assert.equal(jlTravOut.status, 2);
    assert.equal(jlTravOut.json?.error?.code, 'E-reels-studio-005');

    const jlTravPlan = runCli([
      'jetlag-repurpose', '--mode', 'ui-stage',
      '--plan', `${WORK_DIR}${path.sep}..${path.sep}plan.json`,
      '--dry-run',
    ]);
    assert.equal(jlTravPlan.status, 2);
    assert.equal(jlTravPlan.json?.error?.code, 'E-reels-studio-005');

    const jlSymParentPlan = runCli([
      'jetlag-repurpose', '--mode', 'ui-stage',
      '--plan', path.join(linkParent, 'plan.json'),
      '--dry-run',
    ]);
    assert.equal(jlSymParentPlan.status, 2);
    assert.equal(jlSymParentPlan.json?.error?.code, 'E-reels-studio-005');

    const jlSymParentVo = runCli([
      'jetlag-repurpose', '--mode', 'ui-stage',
      '--plan', realPlanInParent,
      '--voiceover', path.join(linkParent, 'voice.wav'),
      '--dry-run',
    ]);
    assert.equal(jlSymParentVo.status, 2);
    assert.equal(jlSymParentVo.json?.error?.code, 'E-reels-studio-005');

    const jlSymParentOut = runCli([
      'jetlag-repurpose', '--mode', 'ui-stage',
      '--plan', realPlanInParent,
      '--out', path.join(linkParent, 'out.mp4'),
    ]);
    assert.equal(jlSymParentOut.status, 2);
    assert.equal(jlSymParentOut.json?.error?.code, 'E-reels-studio-005');
  });

  test('P1-1: applyPass2Loudnorm enforces oversampled TP <= -1.5 dBTP on Codex burst probe and converts dynamic AGC to pure_linear_gain', async () => {
    // 1. Exact Codex burst probe (0.018*sin(997Hz) bed + 8ms 0.94*sin(1100Hz) every 1s)
    const codexProbeWav = path.join(WORK_DIR, 'codex_burst_probe.wav');
    const codexMasterWav = path.join(WORK_DIR, 'codex_burst_master.wav');
    writeCodexBurstProbeWav(codexProbeWav);

    const probeMeasured = await measureLoudness(codexProbeWav, { targetLufs: -14, truePeak: -1.5, lra: 7 });
    assert.equal(probeMeasured.silent, false);

    const probeRes = await applyPass2Loudnorm(codexProbeWav, codexMasterWav, 5.0, probeMeasured, {
      targetLufs: -14,
      truePeak: -1.5,
      lra: 7,
    });
    const probeEb = await measureEbur128(codexMasterWav);
    assert.equal(probeRes.applied, true);
    assert.equal(probeRes.linear, true);
    assert.equal(probeRes.normalization_type, 'pure_linear_gain');
    assert.ok(probeRes.output_tp <= -1.5, `Expected output_tp <= -1.5 dBTP, got ${probeRes.output_tp}`);
    assert.ok(probeEb.input_tp <= -1.5, `Expected real ebur128 true peak <= -1.5 dBTP, got ${probeEb.input_tp}`);
    assert.equal(probeRes.targets_met, false, 'Extreme crest factor burst probe cannot hit both -14 LUFS and -1.5 dBTP');
    assert.equal(probeRes.true_peak_capped, true);
    assert.ok(probeRes.loudness_shortfall_lu > 0);
    assert.ok(typeof probeRes.note === 'string' && probeRes.note.length > 10);

    // 2. Normal high-crest speech-like fixture hits both -14 +/- 0.5 LUFS and TP <= -1.5 dBTP
    const crestWav = path.join(WORK_DIR, 'crest_input.wav');
    execFileSync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', "aevalsrc='0.14*sin(2*PI*240*t)+0.72*sin(2*PI*900*t)*between(t,0.35,0.365)':s=48000:c=stereo:d=1.5",
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      crestWav,
    ]);

    const measured = await measureLoudness(crestWav, { targetLufs: -14, truePeak: -1.5, lra: 7 });
    assert.equal(measured.silent, false);

    const outLinearWav = path.join(WORK_DIR, 'crest_pure_linear.wav');
    const linearRes = await applyPass2Loudnorm(crestWav, outLinearWav, 1.5, measured, {
      targetLufs: -14,
      truePeak: -1.5,
      lra: 7,
    });

    assert.equal(linearRes.applied, true);
    assert.equal(linearRes.linear, true);
    assert.equal(linearRes.normalization_type, 'pure_linear_gain');
    assert.notEqual(linearRes.normalization_type, 'dynamic');
    assert.equal(linearRes.fallback_reason, 'predicted_true_peak_headroom');
    assert.ok(linearRes.output_i >= -14.5 && linearRes.output_i <= -13.5, `Expected -14.0 +/- 0.5 LUFS, got ${linearRes.output_i}`);
    assert.ok(linearRes.output_tp <= -1.5, `Expected TP <= -1.5 dBTP, got ${linearRes.output_tp}`);
    assert.ok(linearRes.ebur128_tp <= -1.5, `Expected ebur128 TP <= -1.5 dBTP, got ${linearRes.ebur128_tp}`);
    assert.equal(linearRes.targets_met, true);
    assert.ok(fs.existsSync(outLinearWav));

    // 3. Even if FFmpeg loudnorm returns normalization_type === 'dynamic', applyPass2Loudnorm MUST reject it
    const calmWav = path.join(WORK_DIR, 'calm_input.wav');
    execFileSync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=1.2',
      '-af', 'volume=-12dB',
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      calmWav,
    ]);
    const calmMeasured = await measureLoudness(calmWav, { targetLufs: -14, truePeak: -1.5, lra: 7 });
    const outBlockedDyn = path.join(WORK_DIR, 'blocked_dynamic.wav');
    const blockedRes = await applyPass2Loudnorm(calmWav, outBlockedDyn, 1.2, calmMeasured, {
      targetLufs: -14,
      truePeak: -1.5,
      lra: 7,
      pass2Runner: async () => ({
        applied: true,
        linear: false,
        normalization_type: 'dynamic',
        target_lufs: -14,
        measured_i: calmMeasured.input_i,
        output_i: -14.0,
        output_tp: -1.5,
      }),
    });
    assert.equal(blockedRes.applied, true);
    assert.equal(blockedRes.linear, true);
    assert.equal(blockedRes.normalization_type, 'pure_linear_gain');
    assert.equal(blockedRes.fallback_reason, 'blocked_dynamic_agc');
    assert.ok(blockedRes.output_i >= -14.5 && blockedRes.output_i <= -13.5);
    assert.ok(blockedRes.output_tp <= -1.5);

    // 4. Rejects pass2 linear when output_tp exceeds target True Peak
    const rejectedTpPass2 = await applyPass2Loudnorm(calmWav, outBlockedDyn, 1.2, calmMeasured, {
      targetLufs: -14,
      truePeak: -1.5,
      lra: 7,
      pass2Runner: async () => ({
        applied: true,
        linear: true,
        normalization_type: 'linear',
        target_lufs: -14,
        measured_i: calmMeasured.input_i,
        output_i: -14.0,
        output_tp: -0.9,
      }),
    });
    assert.equal(rejectedTpPass2.normalization_type, 'pure_linear_gain');
    assert.equal(rejectedTpPass2.fallback_reason, 'pass2_true_peak_exceeded');
    assert.ok(rejectedTpPass2.output_tp <= -1.5);

    // 5. Genuine linear within truePeak is preserved directly
    const keptLinear = await applyPass2Loudnorm(calmWav, outBlockedDyn, 1.2, calmMeasured, {
      targetLufs: -14,
      truePeak: -1.5,
      lra: 7,
      pass2Runner: async () => ({
        applied: true,
        linear: true,
        normalization_type: 'linear',
        target_lufs: -14,
        measured_i: calmMeasured.input_i,
        output_i: -14.02,
        output_tp: -1.8,
      }),
    });
    assert.equal(keptLinear.linear, true);
    assert.equal(keptLinear.normalization_type, 'linear');
  });

  test('P1-1 fail-closed: jetlag-repurpose blocks publish (E-reels-studio-004) when post-AAC exceeds -1.5 dBTP or returns -inf, and applyPass2Loudnorm fails closed', { timeout: 360_000 }, async () => {
    const realFfmpeg = whichExe('ffmpeg');
    const realFfprobe = whichExe('ffprobe');
    const realPy3 = whichExe('python3');
    assert.ok(realFfmpeg && realFfprobe && realPy3, 'ffmpeg, ffprobe, and python3 required');

    // Direct applyPass2Loudnorm fail-closed when post-render measurements violate ceiling or are non-finite
    const calmIn = path.join(WORK_DIR, 'p1_calm_in.wav');
    execFileSync(realFfmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=300:sample_rate=48000:duration=1.2',
      '-af', 'volume=-8dB',
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      calmIn,
    ]);
    const calmMeas = await measureLoudness(calmIn, { targetLufs: -14, truePeak: -1.5, lra: 7 });

    const failTpOut = path.join(WORK_DIR, 'p1_fail_tp.wav');
    await assert.rejects(
      () => applyPass2Loudnorm(calmIn, failTpOut, 1.2, calmMeas, {
        targetLufs: -14,
        truePeak: -1.5,
        pass2Runner: async () => ({ applied: true, linear: false, normalization_type: 'dynamic' }),
        measureLoudnessImpl: async () => ({ silent: false, input_i: -14.0, input_tp: -1.1 }),
        measureEbur128Impl: async () => ({ ok: true, input_i: -14.0, input_tp: -1.1 }),
      }),
      (e) => e?.code === 'E-reels-studio-004' && !/preserved/i.test(e.message),
    );
    assert.equal(fs.existsSync(failTpOut), false, 'Violating WAV master must not remain at normWav');

    const failInfOut = path.join(WORK_DIR, 'p1_fail_inf.wav');
    await assert.rejects(
      () => applyPass2Loudnorm(calmIn, failInfOut, 1.2, calmMeas, {
        targetLufs: -14,
        truePeak: -1.5,
        pass2Runner: async () => ({ applied: true, linear: false, normalization_type: 'dynamic' }),
        measureLoudnessImpl: async () => ({ silent: true, input_i: null, input_tp: null }),
        measureEbur128Impl: async () => ({ ok: true, input_i: null, input_tp: null }),
      }),
      (e) => e?.code === 'E-reels-studio-004',
    );
    assert.equal(fs.existsSync(failInfOut), false);

    // Round 4 P1-1A (1): pass2 linear returning null output_tp/output_i MUST NOT be accepted unverified
    const failPass2NullTp = path.join(WORK_DIR, 'p1_fail_pass2_null_tp.wav');
    await assert.rejects(
      () => applyPass2Loudnorm(calmIn, failPass2NullTp, 1.2, calmMeas, {
        targetLufs: -14,
        truePeak: -1.5,
        pass2Runner: async (_src, dst) => {
          fs.copyFileSync(calmIn, dst);
          return {
            applied: true,
            linear: true,
            normalization_type: 'linear',
            target_lufs: -14,
            measured_i: calmMeas.input_i,
            output_i: null,
            output_tp: null,
          };
        },
        measureLoudnessImpl: async () => ({ silent: false, input_i: -14.0, input_tp: null }),
        measureEbur128Impl: async () => ({ ok: false, input_i: null, input_tp: null }),
      }),
      (e) => e?.code === 'E-reels-studio-004' && /non-finite/i.test(e.message),
    );
    assert.equal(fs.existsSync(failPass2NullTp), false, 'Null-TP pass2 WAV must not remain on disk');

    // Round 4 P1-1A (2): short high-peak burst (<400ms EBU R128 gating window) where loudnorm returns silent:true (-inf I) MUST NOT skip peak enforcement
    const burstInWav = path.join(WORK_DIR, 'p1_ungated_burst_in.wav');
    execFileSync(realFfmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', "aevalsrc='0.95*sin(2*PI*1000*t)':s=48000:c=stereo:d=0.25",
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      burstInWav,
    ]);
    const burstLnMeas = await measureLoudness(burstInWav, { targetLufs: -14, truePeak: -1.5, lra: 7 });
    assert.equal(burstLnMeas.silent, true, 'Short 0.25s high-peak clip reproduces video.mjs silent:true when integrated I is -inf');
    const burstEbIn = await measureEbur128(burstInWav);
    assert.ok(Number.isFinite(burstEbIn.input_tp) && burstEbIn.input_tp > -1.5, `Expected burst input TP > -1.5 dBTP, got ${burstEbIn.input_tp}`);

    const burstMasterWav = path.join(WORK_DIR, 'p1_ungated_burst_master.wav');
    const burstRes = await applyPass2Loudnorm(burstInWav, burstMasterWav, 0.25, burstLnMeas, {
      targetLufs: -14,
      truePeak: -1.5,
      lra: 7,
    });
    assert.equal(burstRes.applied, true);
    assert.equal(burstRes.peak_only_ungated, true);
    assert.equal(burstRes.fallback_reason, 'ungated_finite_peak');
    assert.ok(Number.isFinite(burstRes.output_tp) && burstRes.output_tp <= -1.5, `Expected burst master <= -1.5 dBTP, got ${burstRes.output_tp}`);
    const burstEbOut = await measureEbur128(burstMasterWav);
    const burstVolOut = await measureVolumeDetect(burstMasterWav);
    assert.ok(burstEbOut.input_tp <= -1.5, `Real ebur128 TP exceeded ceiling: ${burstEbOut.input_tp}`);
    assert.ok(burstVolOut.max_volume_db <= -1.5, `Real volumedetect max exceeded ceiling: ${burstVolOut.max_volume_db}`);

    // End-to-end jetlag-repurpose probes matching Codex Round 2/3 reproductions
    const grayClip = path.join(WORK_DIR, 'p1_gray_clip.mp4');
    execFileSync(realFfmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=#222228:s=360x640:r=30:d=3.6',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      grayClip,
    ]);
    const voSine = path.join(WORK_DIR, 'p1_vo_sine.wav');
    execFileSync(realFfmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3.2',
      '-af', 'volume=-12dB',
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      voSine,
    ]);

    const buildFfmpegMockDir = (name, mode) => {
      const dir = path.join(WORK_DIR, name);
      fs.mkdirSync(dir, { recursive: true });
      const logFile = path.join(dir, 'meter_hits.log');
      if (fs.existsSync(logFile)) fs.unlinkSync(logFile);
      fs.writeFileSync(path.join(dir, 'ffprobe'), `#!/bin/sh\nexec "${realFfprobe}" "$@"\n`, 'utf8');
      fs.chmodSync(path.join(dir, 'ffprobe'), 0o755);

      const eburMock = mode === 'exceed' || mode === 'exceed-ungated'
        ? `cat >&2 <<'EOF'\nSummary:\n\n  Integrated loudness:\n    I:         ${mode === 'exceed-ungated' ? '-inf' : '-14.0'} LUFS\n    Threshold: -24.0 LUFS\n\n  True peak:\n    Peak:       -1.20 dBFS\nEOF\nexit 0`
        : `cat >&2 <<'EOF'\nSummary:\n\n  Integrated loudness:\n    I:         -inf LUFS\n    Threshold: -inf LUFS\n\n  True peak:\n    Peak:       -inf dBFS\nEOF\nexit 0`;
      const lnMock = mode === 'exceed'
        ? `cat >&2 <<'EOF'\n{\n\t"input_i" : "-14.00",\n\t"input_tp" : "-1.20",\n\t"input_lra" : "0.00",\n\t"input_thresh" : "-24.00",\n\t"target_offset" : "0.00"\n}\nEOF\nexit 0`
        : `cat >&2 <<'EOF'\n{\n\t"input_i" : "-inf",\n\t"input_tp" : "-inf",\n\t"input_lra" : "0.00",\n\t"input_thresh" : "-inf",\n\t"target_offset" : "0.00"\n}\nEOF\nexit 0`;
      const volMock = mode === 'exceed' || mode === 'exceed-ungated'
        ? `cat >&2 <<'EOF'\n[Parsed_volumedetect_0] max_volume: -1.2 dB\nEOF\nexit 0`
        : `exit 0`;

      const preMasterMockRule = mode === 'exceed-ungated'
        ? `  *master_pre_hp.wav*"-af loudnorm"*)\n    printf 'pre_loudnorm %s\\n' "$*" >> "${logFile}"\n    ${lnMock}\n    ;;\n`
        : '';

      const wrapper = `#!/bin/sh
case "$*" in
${preMasterMockRule}  *final_3tier.mp4*"-af ebur128"*|*staged_tptrim_*"-af ebur128"*)
    printf 'ebur128 %s\\n' "$*" >> "${logFile}"
    ${eburMock}
    ;;
  *final_3tier.mp4*"-af loudnorm"*|*staged_tptrim_*"-af loudnorm"*)
    printf 'loudnorm %s\\n' "$*" >> "${logFile}"
    ${lnMock}
    ;;
  *final_3tier.mp4*"-af volumedetect"*|*staged_tptrim_*"-af volumedetect"*)
    printf 'volumedetect %s\\n' "$*" >> "${logFile}"
    ${volMock}
    ;;
  *)
    exec "${realFfmpeg}" "$@"
    ;;
esac
`;
      const ffPath = path.join(dir, 'ffmpeg');
      fs.writeFileSync(ffPath, wrapper, 'utf8');
      fs.chmodSync(ffPath, 0o755);
      writeFastVideoOnlyMotionShim(dir, realFfmpeg, realPy3);
      return { dir, logFile };
    };
    const countLogHits = (logFile) => (fs.existsSync(logFile)
      ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).length
      : 0);

    const planInline = JSON.stringify({ chapters: [{ start: 0, end: 3.6, title: 'TEST FAIL CLOSED' }] });
    const mockExceed = buildFfmpegMockDir('ffwrap-exceed', 'exceed');
    const outExceed = path.join(WORK_DIR, 'probe-exceed.mp4');
    const resExceed = await runJetlagCliResilient(
      [BIN_PATH, 'jetlag-repurpose', '--mode', 'jetlag', '--clip', grayClip, '--voiceover', voSine, '--plan', planInline, '--no-bgm', '--out', outExceed],
      { env: { PATH: `${mockExceed.dir}:${process.env.PATH}` }, logFile: mockExceed.logFile, timeout: 180_000 },
    );
    assert.notEqual(resExceed.status, 0, 'Probe 1 (-1.20 dBTP post-AAC) MUST fail closed');
    assert.equal(resExceed.json?.error?.code, 'E-reels-studio-004');
    assert.match(resExceed.json?.error?.message || '', /exceeded hard true-peak ceiling/i);
    assert.ok(countLogHits(mockExceed.logFile) >= 2, 'Post-AAC ebur128/loudnorm mock meter must actually run');
    assert.equal(/preserved/i.test(resExceed.json?.error?.message || ''), false);
    assert.equal(fs.existsSync(outExceed), false, 'Must NOT publish MP4 when post-AAC exceeds ceiling');
    assert.equal(fs.existsSync(`${outExceed}.provenance.json`), false, 'Must NOT write provenance on failure');
    assert.equal(fs.existsSync(path.join(WORK_DIR, 'probe-exceed.VIDEO.md')), false);

    const mockInf = buildFfmpegMockDir('ffwrap-inf', 'nonfinite');
    const outInf = path.join(WORK_DIR, 'probe-inf.mp4');
    const resInf = await runJetlagCliResilient(
      [BIN_PATH, 'jetlag-repurpose', '--mode', 'jetlag', '--clip', grayClip, '--voiceover', voSine, '--plan', planInline, '--no-bgm', '--out', outInf],
      { env: { PATH: `${mockInf.dir}:${process.env.PATH}` }, logFile: mockInf.logFile, timeout: 180_000 },
    );
    assert.notEqual(resInf.status, 0, 'Probe 2 (-inf post-AAC) MUST fail closed instead of inheriting WAV metadata');
    assert.equal(resInf.json?.error?.code, 'E-reels-studio-004');
    assert.match(resInf.json?.error?.message || '', /non-finite/i);
    assert.ok(countLogHits(mockInf.logFile) >= 2, 'Post-AAC -inf mock meter must actually run');
    assert.equal(fs.existsSync(outInf), false, 'Must NOT publish MP4 when post-AAC returns -inf');
    assert.equal(fs.existsSync(`${outInf}.provenance.json`), false);

    // Probe 3 (ungated finite peak in jetlag-repurpose): burst WAV MUST NOT skip post-AAC ceiling gate
    const mockUngated = buildFfmpegMockDir('ffwrap-ungated-exceed', 'exceed-ungated');
    const outUngatedExceed = path.join(WORK_DIR, 'probe-ungated-exceed.mp4');
    const resUngatedExceed = await runJetlagCliResilient(
      [BIN_PATH, 'jetlag-repurpose', '--mode', 'jetlag', '--clip', grayClip, '--voiceover', burstInWav, '--plan', planInline, '--no-bgm', '--out', outUngatedExceed],
      { env: { PATH: `${mockUngated.dir}:${process.env.PATH}` }, logFile: mockUngated.logFile, timeout: 180_000 },
    );
    assert.notEqual(resUngatedExceed.status, 0, 'Probe 3 (ungated burst post-AAC -1.20 dBTP) MUST fail closed');
    assert.equal(resUngatedExceed.json?.error?.code, 'E-reels-studio-004');
    assert.match(resUngatedExceed.json?.error?.message || '', /exceeded hard true-peak ceiling/i);
    assert.ok(countLogHits(mockUngated.logFile) >= 2, 'Post-AAC meter must run on ungated finite-peak tracks');
    assert.equal(fs.existsSync(outUngatedExceed), false);

    // P1-1B: Mode B (ui-stage) --contact-sheet MUST NOT be written before post-AAC passes, and MUST publish after post-AAC passes
    const uiPlanInline = JSON.stringify({
      duration: 2.0,
      chapters: [{ start: 0, end: 2.0, title: 'UI STAGE SHEET TEST', component: 'terminal-typing', props: { lines: ['$ check'] } }],
    });
    const mockUiExceed = buildFfmpegMockDir('ffwrap-ui-exceed', 'exceed');
    const uiExceedOut = path.join(WORK_DIR, 'probe-ui-exceed.mp4');
    const uiExceedSheet = path.join(WORK_DIR, 'probe-ui-exceed-sheet.jpg');
    const resUiExceed = await runJetlagCliResilient(
      [BIN_PATH, 'jetlag-repurpose', '--mode', 'ui-stage', '--voiceover', voSine, '--plan', uiPlanInline, '--no-bgm', '--fps', '10', '--out', uiExceedOut, '--contact-sheet', uiExceedSheet],
      { env: { PATH: `${mockUiExceed.dir}:${process.env.PATH}` }, logFile: mockUiExceed.logFile, timeout: 180_000 },
    );
    assert.notEqual(resUiExceed.status, 0, 'Mode ui-stage exceeding post-AAC ceiling MUST fail closed');
    assert.equal(resUiExceed.json?.error?.code, 'E-reels-studio-004');
    assert.match(resUiExceed.json?.error?.message || '', /exceeded hard true-peak ceiling/i);
    assert.ok(countLogHits(mockUiExceed.logFile) >= 2);
    assert.equal(fs.existsSync(uiExceedSheet), false, 'P1-1B: Must NOT write --contact-sheet JPEG when post-AAC fails');
    assert.equal(fs.existsSync(uiExceedOut), false);
    assert.equal(fs.existsSync(`${uiExceedOut}.provenance.json`), false);
    assert.equal(fs.existsSync(path.join(WORK_DIR, 'probe-ui-exceed.VIDEO.md')), false);

    const uiPassOut = path.join(WORK_DIR, 'probe-ui-pass.mp4');
    const uiPassSheet = path.join(WORK_DIR, 'probe-ui-pass-sheet.jpg');
    const resUiPass = await runJetlagCliResilient(
      [BIN_PATH, 'jetlag-repurpose', '--mode', 'ui-stage', '--voiceover', voSine, '--plan', uiPlanInline, '--no-bgm', '--fps', '10', '--out', uiPassOut, '--contact-sheet', uiPassSheet],
      { timeout: 180_000 },
    );
    assert.equal(resUiPass.status, 0, `Passing ui-stage with --contact-sheet failed: ${resUiPass.stderr || resUiPass.stdout}`);
    assert.equal(resUiPass.json?.ok, true);
    assert.equal(fs.existsSync(uiPassOut), true);
    assert.equal(fs.existsSync(uiPassSheet), true, 'Passing ui-stage must publish verified post-AAC contact sheet');
    assert.ok(fs.statSync(uiPassSheet).size > 1000);
  });

  test('P1-1A Round 5: contradictory post-AAC fails closed, -96.1 dBTP float preserves finite peak, true digital silence passes cleanly', { timeout: 360_000 }, async () => {
    const realFfmpeg = whichExe('ffmpeg');
    const realFfprobe = whichExe('ffprobe');
    const realPy3 = whichExe('python3');
    assert.ok(realFfmpeg && realFfprobe && realPy3, 'ffmpeg, ffprobe, and python3 required');
    const fastPyDir = path.join(WORK_DIR, 'pyfast-r5');
    fs.mkdirSync(fastPyDir, { recursive: true });
    writeFastVideoOnlyMotionShim(fastPyDir, realFfmpeg, realPy3);

    const countLogHits = (logFile) => (fs.existsSync(logFile)
      ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).length
      : 0);
    const planInline = JSON.stringify({
      chapters: [
        { start: 0, end: 2.95, title: 'ROUND 5 BODY' },
        { start: 2.97, end: 3.0, title: 'ROUND 5 END' },
      ],
    });
    const grayClip = path.join(WORK_DIR, 'p1r5_gray_clip.mp4');
    execFileSync(realFfmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=#222228:s=360x640:r=30:d=3.6',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      grayClip,
    ]);

    // Round 5 P1-1A (A): Contradictory post-AAC probe (ebur128 missing True peak + volumedetect -91 dB + loudnorm -1.20 dBTP) MUST fail closed
    const silAnullWav = path.join(WORK_DIR, 'p1_anull_silence.wav');
    execFileSync(realFfmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
      '-t', '2.0',
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      silAnullWav,
    ]);

    const buildContradictoryMockDir = (name, lnInputI) => {
      const lnThresh = lnInputI === '-inf' ? '-inf' : '-24.00';
      const dir = path.join(WORK_DIR, name);
      fs.mkdirSync(dir, { recursive: true });
      const logFile = path.join(dir, 'meter_hits.log');
      if (fs.existsSync(logFile)) fs.unlinkSync(logFile);
      fs.writeFileSync(path.join(dir, 'ffprobe'), `#!/bin/sh\nexec "${realFfprobe}" "$@"\n`, 'utf8');
      fs.chmodSync(path.join(dir, 'ffprobe'), 0o755);
      const wrapper = `#!/bin/sh
case "$*" in
  *final_3tier.mp4*"-af ebur128"*|*staged_tptrim_*"-af ebur128"*)
    printf 'ebur128 %s\\n' "$*" >> "${logFile}"
    cat >&2 <<'EOF'
Summary:

  Integrated loudness:
    I:         -70.0 LUFS
    Threshold: -inf LUFS
EOF
    exit 0
    ;;
  *final_3tier.mp4*"-af volumedetect"*|*staged_tptrim_*"-af volumedetect"*)
    printf 'volumedetect %s\\n' "$*" >> "${logFile}"
    cat >&2 <<'EOF'
[Parsed_volumedetect_0] mean_volume: -91.0 dB
[Parsed_volumedetect_0] max_volume: -91.0 dB
EOF
    exit 0
    ;;
  *final_3tier.mp4*"-af loudnorm"*|*staged_tptrim_*"-af loudnorm"*)
    printf 'loudnorm %s\\n' "$*" >> "${logFile}"
    cat >&2 <<EOF
{
\t"input_i" : "${lnInputI}",
\t"input_tp" : "-1.20",
\t"input_lra" : "0.00",
\t"input_thresh" : "${lnThresh}",
\t"target_offset" : "0.00"
}
EOF
    exit 0
    ;;
  *)
    exec "${realFfmpeg}" "$@"
    ;;
esac
`;
      const ffPath = path.join(dir, 'ffmpeg');
      fs.writeFileSync(ffPath, wrapper, 'utf8');
      fs.chmodSync(ffPath, 0o755);
      writeFastVideoOnlyMotionShim(dir, realFfmpeg, realPy3);
      return { dir, logFile };
    };

    for (const [tag, lnI] of [['gated-contradict', '-inf'], ['finite-contradict', '-14.00']]) {
      const mockContra = buildContradictoryMockDir(`ffwrap-${tag}`, lnI);
      const outContra = path.join(WORK_DIR, `probe-${tag}.mp4`);
      const sheetContra = path.join(WORK_DIR, `probe-${tag}-sheet.jpg`);
      const resContra = await runJetlagCliResilient(
        [BIN_PATH, 'jetlag-repurpose', '--mode', 'jetlag', '--clip', grayClip, '--voiceover', silAnullWav, '--plan', planInline, '--no-bgm', '--fps', '10', '--out', outContra, '--contact-sheet', sheetContra],
        { env: { PATH: `${mockContra.dir}:${process.env.PATH}` }, logFile: mockContra.logFile, timeout: 180_000 },
      );
      assert.notEqual(resContra.status, 0, `Contradictory post-AAC (${tag}) MUST fail closed with exit != 0`);
      assert.equal(resContra.json?.error?.code, 'E-reels-studio-004');
      assert.match(resContra.json?.error?.message || '', /Post-AAC verification failed: non-finite or inconsistent/i);
      assert.equal(resContra.json?.loudness?.verified_silence === true, false);
      const logContent = fs.existsSync(mockContra.logFile) ? fs.readFileSync(mockContra.logFile, 'utf8') : '';
      assert.ok(
        countLogHits(mockContra.logFile) >= 3,
        `Post-AAC contradictory probe meters (ebur128+loudnorm+volumedetect) must execute (${tag}): stderr=${resContra.stderr} log=${logContent}`,
      );
      assert.equal(fs.existsSync(outContra), false, 'Must publish 0 files (no MP4) on contradictory meter probe');
      assert.equal(fs.existsSync(sheetContra), false, 'Must publish 0 files (no JPEG) on contradictory meter probe');
      assert.equal(fs.existsSync(`${outContra}.provenance.json`), false, 'Must publish 0 files (no provenance) on contradictory meter probe');
      assert.equal(fs.existsSync(path.join(WORK_DIR, `probe-${tag}.VIDEO.md`)), false, 'Must publish 0 files (no VIDEO.md) on contradictory meter probe');
    }

    // Round 5 P1-1A (B): Synthetic -96.1 dBTP / volumedetect -90.3 dB float WAV preserves finite peak and is NOT marked verified_silence
    const quietFloatWav = path.join(WORK_DIR, 'p1_quiet_float.wav');
    execFileSync(realFfmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', "aevalsrc='0.0000156*sin(2*PI*1000*t)':s=48000:c=stereo:d=1.5",
      '-c:a', 'pcm_f32le',
      quietFloatWav,
    ]);
    const qLn = await measureLoudness(quietFloatWav, { targetLufs: -14, truePeak: -1.5, lra: 7 });
    assert.equal(qLn.silent, true, 'Quiet -96.1 dBTP float WAV has gated -inf integrated loudness');
    assert.ok(Number.isFinite(qLn.input_tp) && qLn.input_tp < -90, `video.mjs measureLoudness must preserve finite input_tp, got ${qLn.input_tp}`);
    assert.equal(qLn.tp_inf, false);
    assert.equal(qLn.tp_missing, false);

    const qEb = await measureEbur128(quietFloatWav);
    assert.equal(qEb.ok, true);
    assert.equal(qEb.tp_missing, false);
    assert.equal(qEb.tp_inf, false);
    assert.ok(Number.isFinite(qEb.input_tp) && qEb.input_tp < -90, `Expected finite ebur128 peak ~-96.1, got ${qEb.input_tp}`);

    const qVol = await measureVolumeDetect(quietFloatWav);
    assert.equal(qVol.ok, true);
    assert.ok(Number.isFinite(qVol.max_volume_db) && qVol.max_volume_db > -91.0, `Expected ~-90.3 dB > -91.0, got ${qVol.max_volume_db}`);
    assert.equal(qVol.digital_silence, false);
    assert.equal(isVerifiedDigitalSilence(qEb, qVol, qLn), false);

    const quietMasterWav = path.join(WORK_DIR, 'p1_quiet_float_master.wav');
    const quietPass = await applyPass2Loudnorm(quietFloatWav, quietMasterWav, 1.5, qLn, { targetLufs: -14, truePeak: -1.5, lra: 7 });
    assert.equal(quietPass.applied, true);
    assert.equal(quietPass.peak_only_ungated, true);
    assert.equal(quietPass.verified_silence, false);
    assert.ok(Number.isFinite(quietPass.output_tp) && quietPass.output_tp <= -1.5);

    const outQuietFloat = path.join(WORK_DIR, 'probe-quiet-float.mp4');
    const resQuietFloat = await runJetlagCliResilient(
      [BIN_PATH, 'jetlag-repurpose', '--mode', 'jetlag', '--clip', grayClip, '--voiceover', quietFloatWav, '--plan', planInline, '--no-bgm', '--fps', '10', '--out', outQuietFloat],
      { env: { PATH: `${fastPyDir}:${process.env.PATH}` }, timeout: 180_000 },
    );
    assert.equal(resQuietFloat.status, 0, resQuietFloat.stderr || resQuietFloat.stdout);
    const quietProv = JSON.parse(fs.readFileSync(`${outQuietFloat}.provenance.json`, 'utf8'));
    assert.equal(quietProv.settings.loudness.verified_silence, false);
    assert.ok(Number.isFinite(quietProv.settings.loudness.output_tp) && quietProv.settings.loudness.output_tp <= -1.5);

    // Round 5 P1-1A (C): True digital silence (anullsrc & pure -inf mock) still passes cleanly as verified_silence: true
    const silEb = await measureEbur128(silAnullWav);
    assert.equal(silEb.ok, true);
    assert.equal(silEb.tp_missing, false);
    assert.equal(silEb.tp_inf, true);
    assert.equal(silEb.input_tp, Number.NEGATIVE_INFINITY);
    const silLn = await measureLoudness(silAnullWav, { targetLufs: -14, truePeak: -1.5, lra: 7 });
    assert.equal(silLn.silent, true);
    assert.equal(silLn.input_tp, null);
    assert.equal(silLn.tp_inf, true);
    assert.equal(silLn.tp_missing, false);
    const silVol = await measureVolumeDetect(silAnullWav);
    assert.equal(silVol.ok, true);
    assert.equal(silVol.digital_silence, true);
    assert.equal(isVerifiedDigitalSilence(silEb, silVol, silLn), true);
    assert.equal(
      isVerifiedDigitalSilence(
        { ok: true, input_tp: Number.NEGATIVE_INFINITY, tp_inf: true, tp_missing: false },
        { ok: true, max_volume_db: Number.NEGATIVE_INFINITY, digital_silence: true },
        { silent: true, input_i: null, input_tp: null, tp_inf: true, tp_missing: false },
      ),
      true,
    );
    assert.equal(isVerifiedDigitalSilence({ ok: true, input_tp: null, tp_inf: false, tp_missing: true }, silVol, silLn), false);
    assert.equal(isVerifiedDigitalSilence(silEb, silVol, { silent: true, input_i: null, input_tp: -1.2, tp_inf: false, tp_missing: false }), false);

    const silMasterWav = path.join(WORK_DIR, 'p1_anull_master.wav');
    const silNormRes = await applyPass2Loudnorm(silAnullWav, silMasterWav, 2.0, silLn, { targetLufs: -14, truePeak: -1.5, lra: 7 });
    assert.equal(silNormRes.applied, false);
    assert.equal(silNormRes.verified_silence, true);
    assert.equal(silNormRes.reason, 'silent_audio');

    const outTrueSil = path.join(WORK_DIR, 'probe-true-silence.mp4');
    const resTrueSil = await runJetlagCliResilient(
      [BIN_PATH, 'jetlag-repurpose', '--mode', 'jetlag', '--clip', grayClip, '--voiceover', silAnullWav, '--plan', planInline, '--no-bgm', '--fps', '10', '--out', outTrueSil],
      { env: { PATH: `${fastPyDir}:${process.env.PATH}` }, timeout: 180_000 },
    );
    assert.equal(resTrueSil.status, 0, resTrueSil.stderr || resTrueSil.stdout);
    const trueSilProv = JSON.parse(fs.readFileSync(`${outTrueSil}.provenance.json`, 'utf8'));
    assert.equal(trueSilProv.settings.loudness.verified_silence, true);
    assert.equal(trueSilProv.settings.loudness.reason, 'silent_audio');

    // Item #124 P1-1A (D): Invalid non-finite loudnorm (input_i: "NaN" / "+inf" or input_tp: "NaN") MUST fail closed (never silent: true)
    for (const badPayload of [
      '{"input_i":"NaN","input_tp":"-inf","input_lra":"0.00","input_thresh":"-inf","target_offset":"0.00"}',
      '{"input_i":"+inf","input_tp":"-inf","input_lra":"0.00","input_thresh":"-inf","target_offset":"0.00"}',
      '{"input_i":"-inf","input_tp":"NaN","input_lra":"0.00","input_thresh":"-inf","target_offset":"0.00"}',
    ]) {
      await assert.rejects(
        () =>
          measureLoudness(silAnullWav, {
            runCmdImpl: async () => ({ ok: true, code: 0, stdout: '', stderr: badPayload }),
          }),
        (err) => err.code === 'E-reels-studio-004',
      );
    }
    assert.equal(
      isVerifiedDigitalSilence(silEb, silVol, { silent: true, input_i: Number.NaN, input_tp: null, tp_inf: true, tp_missing: false }),
      false,
    );
    assert.equal(
      isVerifiedDigitalSilence(silEb, silVol, { silent: true, invalid: true, input_i: null, input_tp: null, tp_inf: true, tp_missing: false }),
      false,
    );
    assert.equal(
      isVerifiedDigitalSilence(silEb, silVol, { silent: true, i_inf: false, input_i: null, input_tp: null, tp_inf: true, tp_missing: false }),
      false,
    );

    const nanMockDir = path.join(WORK_DIR, 'ffwrap-nan-post-aac');
    fs.mkdirSync(nanMockDir, { recursive: true });
    const nanLogFile = path.join(nanMockDir, 'meter_hits.log');
    fs.writeFileSync(path.join(nanMockDir, 'ffprobe'), `#!/bin/sh\nexec "${realFfprobe}" "$@"\n`, 'utf8');
    fs.chmodSync(path.join(nanMockDir, 'ffprobe'), 0o755);
    fs.writeFileSync(
      path.join(nanMockDir, 'ffmpeg'),
      `#!/bin/sh
case "$*" in
  *final_3tier.mp4*"-af ebur128"*|*staged_tptrim_*"-af ebur128"*)
    printf 'ebur128 %s\\n' "$*" >> "${nanLogFile}"
    cat >&2 <<'EOF'
Summary:

  Integrated loudness:
    I:         -70.0 LUFS
    Threshold: -70.0 LUFS
  True peak:
    Peak:      -inf dBFS
EOF
    exit 0
    ;;
  *final_3tier.mp4*"-af volumedetect"*|*staged_tptrim_*"-af volumedetect"*)
    printf 'volumedetect %s\\n' "$*" >> "${nanLogFile}"
    cat >&2 <<'EOF'
[Parsed_volumedetect_0] mean_volume: -91.0 dB
[Parsed_volumedetect_0] max_volume: -91.0 dB
EOF
    exit 0
    ;;
  *final_3tier.mp4*"-af loudnorm"*|*staged_tptrim_*"-af loudnorm"*)
    printf 'loudnorm %s\\n' "$*" >> "${nanLogFile}"
    cat >&2 <<'EOF'
{
\t"input_i" : "NaN",
\t"input_tp" : "-inf",
\t"input_lra" : "0.00",
\t"input_thresh" : "-inf",
\t"target_offset" : "0.00"
}
EOF
    exit 0
    ;;
  *)
    exec "${realFfmpeg}" "$@"
    ;;
esac
`,
      'utf8',
    );
    fs.chmodSync(path.join(nanMockDir, 'ffmpeg'), 0o755);
    writeFastVideoOnlyMotionShim(nanMockDir, realFfmpeg, realPy3);

    const uiNanPlan = JSON.stringify({
      duration: 2.0,
      chapters: [{ start: 0, end: 2.0, title: 'NAN SILENCE GUARD', component: 'terminal-typing', props: { lines: ['$ ok'] } }],
    });
    const outNan = path.join(WORK_DIR, 'probe-nan-silence.mp4');
    const sheetNan = path.join(WORK_DIR, 'probe-nan-silence-sheet.jpg');
    const resNan = await runJetlagCliResilient(
      [BIN_PATH, 'jetlag-repurpose', '--mode', 'ui-stage', '--voiceover', silAnullWav, '--plan', uiNanPlan, '--no-bgm', '--fps', '10', '--out', outNan, '--contact-sheet', sheetNan],
      { env: { PATH: `${nanMockDir}:${process.env.PATH}` }, logFile: nanLogFile, timeout: 180_000 },
    );
    assert.notEqual(resNan.status, 0, 'Post-AAC loudnorm input_i: NaN MUST fail closed');
    assert.equal(resNan.json?.error?.code, 'E-reels-studio-004');
    assert.notEqual(resNan.json?.loudness?.verified_silence, true);
    assert.equal(fs.existsSync(outNan), false, 'Must publish 0 files (no MP4) when post-AAC input_i is NaN');
    assert.equal(fs.existsSync(sheetNan), false, 'Must publish 0 files (no contact sheet) when post-AAC input_i is NaN');
    assert.equal(fs.existsSync(`${outNan}.provenance.json`), false, 'Must publish 0 files (no provenance) when post-AAC input_i is NaN');
    assert.equal(fs.existsSync(path.join(WORK_DIR, 'probe-nan-silence.VIDEO.md')), false, 'Must publish 0 files (no VIDEO.md) when post-AAC input_i is NaN');
  });

  test('P2-3: single cumulative <=225s bridge deadline across vps/env + remote_cleanup_ok surfaces on stdout and sidecar .json', async () => {
    // 1. Virtual clock verification for BOTH vps and env branches (< 225s < 240s Node timeout)
    const deadlinePy = spawnSync(
      'python3',
      [
        '-c',
        `import importlib.util, json, pathlib, subprocess, sys, tempfile, urllib.error
from pathlib import Path
from unittest import mock

spec = importlib.util.spec_from_file_location("gtts", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

# Case A: VPS branch simulated delays -> cumulative work <= 210s and cleanup within 15s (total <= 225s < 240s)
t_now = [1000.0]
recorded = []
def fake_mono():
    return t_now[0]

with tempfile.TemporaryDirectory() as td:
    td_p = Path(td)
    raw_wav = td_p / "raw.wav"
    out_wav = td_p / "out.wav"
    def fake_run(cmd, **kw):
        to = float(kw.get("timeout", 60.0))
        recorded.append((cmd[0], to, round(t_now[0] - 1000.0, 2)))
        if cmd[0] == "scp" and any("voice_full.wav" in str(x) for x in cmd):
            t_now[0] += min(to, 18.0)
            (td_p / "voice_full.wav").write_bytes(b"RIFF" + b"\\x00" * 40)
            (td_p / "voice_meta.json").write_text('{"model_used":"m","voice":"Charon","key_slot_used":"1/1","key_source":"vps"}')
            return mock.Mock(returncode=0, stdout="", stderr="")
        if cmd[0] == "scp":
            t_now[0] += min(to, 12.0)
            return mock.Mock(returncode=0, stdout="", stderr="")
        if cmd[0] == "ssh" and "rm" in cmd:
            t_now[0] += min(to, 10.0)
            assert to <= mod.CLEANUP_RESERVE_SEC + 0.01
            return mock.Mock(returncode=0, stdout="", stderr="")
        if cmd[0] == "ssh":
            t_now[0] += min(to, 178.0)  # now elapsed ~190s (only 20s left of 210s work budget!)
            return mock.Mock(returncode=0, stdout="", stderr="")
        if cmd[0] == "ffmpeg":
            # Verify resample gets clamped to remaining ~20s (< 60s default!), never blowing overall_deadline
            assert to <= 20.5, f"Unclamped ffmpeg timeout {to}"
            t_now[0] += min(to, 10.0)
            out_path = Path(cmd[-1])
            if str(out_path) != "-":
                out_path.write_bytes(b"RIFF" + b"\\x00" * 40)
            return mock.Mock(returncode=0, stdout="", stderr="")
        return mock.Mock(returncode=0, stdout="", stderr="")

    with mock.patch.object(mod.time, "monotonic", side_effect=fake_mono), \\
         mock.patch.object(mod.shutil, "which", return_value="/usr/bin/fake"), \\
         mock.patch.object(mod.subprocess, "run", side_effect=fake_run):
        dl = mod.time.monotonic() + mod.BRIDGE_WORK_BUDGET_SEC
        meta = mod.synth_remote_vps(
            ssh_host="render-box", requested_model="gemini-3.8-flash-tts",
            voice="Charon", style="calm", text="hi", timeout_sec=140,
            deadline=dl, tmp_dir=td_p, raw_wav_path=raw_wav,
        )
        assert (t_now[0] - 1000.0) <= mod.BRIDGE_TOTAL_BUDGET_SEC, t_now[0] - 1000.0
        assert meta["remote_cleanup_ok"] is True

# Case A2: VPS branch where slow SSH pushes past 210s -> stops BEFORE scp_down, still runs cleanup <= 225s
t_now2 = [2000.0]
cleanup_ran = [False]
with tempfile.TemporaryDirectory() as td:
    td_p = Path(td)
    raw_wav = td_p / "raw.wav"
    def fake_run2(cmd, **kw):
        to = float(kw.get("timeout", 60.0))
        if cmd[0] == "scp" and not any("voice_full.wav" in str(x) for x in cmd):
            t_now2[0] += 15.0
            return mock.Mock(returncode=0, stdout="", stderr="")
        if cmd[0] == "ssh" and "rm" in cmd:
            cleanup_ran[0] = True
            t_now2[0] += min(to, 12.0)
            return mock.Mock(returncode=0, stdout="", stderr="")
        if cmd[0] == "ssh":
            t_now2[0] += 196.0  # total 211s > 210s
            return mock.Mock(returncode=0, stdout="", stderr="")
        raise AssertionError(f"Should not run step after deadline: {cmd}")

    with mock.patch.object(mod.time, "monotonic", side_effect=lambda: t_now2[0]), \\
         mock.patch.object(mod.shutil, "which", return_value="/usr/bin/fake"), \\
         mock.patch.object(mod.subprocess, "run", side_effect=fake_run2):
        dl2 = mod.time.monotonic() + mod.BRIDGE_WORK_BUDGET_SEC
        try:
            mod.synth_remote_vps(
                ssh_host="render-box", requested_model="gemini-3.8-flash-tts",
                voice="Charon", style="calm", text="hi", timeout_sec=140,
                deadline=dl2, tmp_dir=td_p, raw_wav_path=raw_wav,
            )
            raise AssertionError("Expected TimeoutError")
        except TimeoutError:
            pass
        assert cleanup_ran[0] is True
        assert (t_now2[0] - 2000.0) <= mod.BRIDGE_TOTAL_BUDGET_SEC + 1.5 < 240.0

# Case B: Env branch retries across 3 models x 2 keys bounded by single 210s deadline (never 6*180s)
t_now3 = [3000.0]
http_timeouts = []
def fake_post(url, body, api_key, timeout_sec, allow_mock=False, deadline=None):
    assert deadline == dl3
    http_timeouts.append(float(timeout_sec))
    t_now3[0] += min(float(timeout_sec), 75.0)
    raise urllib.error.HTTPError(url, 429, "rate limit", {}, None)

with tempfile.TemporaryDirectory() as td:
    dl3 = t_now3[0] + mod.BRIDGE_WORK_BUDGET_SEC
    with mock.patch.object(mod.time, "monotonic", side_effect=lambda: t_now3[0]), \\
         mock.patch.object(mod, "_post_json_no_redirect", side_effect=fake_post):
        try:
            mod.synth_local_env(
                keys=["mock_key_alpha_000000000000000000001", "mock_key_beta_0000000000000000000002"],
                api_base="http://127.0.0.1:8080", allow_mock=True,
                requested_model="gemini-3.8-flash-tts", voice="Charon", style="calm",
                text="hi", timeout_sec=120, deadline=dl3, raw_wav_path=Path(td) / "r.wav",
            )
            raise AssertionError("Expected TimeoutError")
        except TimeoutError:
            pass
    assert len(http_timeouts) == 3, http_timeouts
    assert http_timeouts == [120.0, 120.0, 60.0], http_timeouts
    assert (t_now3[0] - 3000.0) <= mod.BRIDGE_WORK_BUDGET_SEC + 0.1 < 240.0
print("DEADLINE_OK")`,
        GEMINI_PY,
      ],
      { encoding: 'utf8', timeout: 15_000 },
    );
    assert.equal(deadlinePy.status, 0, deadlinePy.stderr || deadlinePy.stdout);
    assert.equal(deadlinePy.stdout.trim(), 'DEADLINE_OK');

    // 2. Real CLI end-to-end check propagating remote_cleanup_ok (false & true) to BOTH stdout JSON and sidecar .json
    const realFfmpeg = whichExe('ffmpeg');
    const realFfprobe = whichExe('ffprobe');
    const realPy3 = whichExe('python3');
    assert.ok(realFfmpeg && realFfprobe && realPy3);

    const sample24k = path.join(WORK_DIR, 'vps_sample_24k.wav');
    execFileSync(realFfmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=24000:duration=0.4',
      '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le',
      sample24k,
    ]);

    const vpsBinDir = path.join(WORK_DIR, 'vps-stub-bin');
    fs.mkdirSync(vpsBinDir, { recursive: true });
    for (const [n, p] of [['ffmpeg', realFfmpeg], ['ffprobe', realFfprobe], ['python3', realPy3]]) {
      const wp = path.join(vpsBinDir, n);
      fs.writeFileSync(wp, `#!/bin/sh\nexec "${p}" "$@"\n`, 'utf8');
      fs.chmodSync(wp, 0o755);
    }
    fs.writeFileSync(
      path.join(vpsBinDir, 'ssh'),
      `#!/bin/sh
case "$*" in
  *" rm "*)
    exit "\${MOCK_RM_EXIT:-0}"
    ;;
  *)
    /bin/cat >/dev/null
    exit 0
    ;;
esac
`,
      'utf8',
    );
    fs.chmodSync(path.join(vpsBinDir, 'ssh'), 0o755);
    fs.writeFileSync(
      path.join(vpsBinDir, 'scp'),
      `#!/bin/sh
case "$*" in
  *voice_full.wav*)
    for last in "$@"; do :; done
    /bin/cp "${sample24k}" "\${last}voice_full.wav"
    /bin/cat > "\${last}voice_meta.json" <<'EOF'
{"model_used":"gemini-3.8-flash-tts","voice":"Charon","key_slot_used":"1/9","key_source":"vps","raw_duration_sec":0.4,"raw_sample_rate_hz":24000,"raw_channels":1,"single_shot":true}
EOF
    exit 0
    ;;
  *)
    exit 0
    ;;
esac
`,
      'utf8',
    );
    fs.chmodSync(path.join(vpsBinDir, 'scp'), 0o755);

    const outCleanupFalse = path.join(WORK_DIR, 'vps-cleanup-false.wav');
    const resFalse = await runSubprocessAsync(
      process.execPath,
      [BIN_PATH, 'tts', '--provider', 'gemini', '--key-source', 'vps', '--ssh-host', 'fakevps', '--text', 'Kiểm tra cleanup false.', '--out', outCleanupFalse],
      { env: { PATH: vpsBinDir, MOCK_RM_EXIT: '1' } },
    );
    assert.equal(resFalse.status, 0, resFalse.stderr || resFalse.stdout);
    assert.equal(resFalse.json?.remote_cleanup_ok, false);
    const sidecarFalse = JSON.parse(fs.readFileSync(resFalse.json.meta, 'utf8'));
    assert.equal(sidecarFalse.remote_cleanup_ok, false);

    const outCleanupTrue = path.join(WORK_DIR, 'vps-cleanup-true.wav');
    const resTrue = await runSubprocessAsync(
      process.execPath,
      [BIN_PATH, 'tts', '--provider', 'gemini', '--key-source', 'vps', '--ssh-host', 'fakevps', '--text', 'Kiểm tra cleanup true.', '--out', outCleanupTrue],
      { env: { PATH: vpsBinDir, MOCK_RM_EXIT: '0' } },
    );
    assert.equal(resTrue.status, 0, resTrue.stderr || resTrue.stdout);
    assert.equal(resTrue.json?.remote_cleanup_ok, true);
    const sidecarTrue = JSON.parse(fs.readFileSync(resTrue.json.meta, 'utf8'));
    assert.equal(sidecarTrue.remote_cleanup_ok, true);

    // 3. P2-3 Round 4: real loopback slow-trickle server proves cumulative HTTP body deadline enforces timeout_sec=10s -> ~1.1s abort
    const activeIntervals = new Set();
    const trickleServer = http.createServer((req, res) => {
      const is200 = req.url?.startsWith('/trickle-200');
      res.writeHead(is200 ? 200 : 500, { 'Content-Type': 'application/json' });
      res.write(is200 ? '{"candidates":[' : '{"error":{"message":"slow ');
      const iv = setInterval(() => {
        if (!res.writableEnded) {
          try {
            res.write('                ');
          } catch {}
        }
      }, 150);
      activeIntervals.add(iv);
      req.on('close', () => {
        clearInterval(iv);
        activeIntervals.delete(iv);
      });
      res.on('close', () => {
        clearInterval(iv);
        activeIntervals.delete(iv);
      });
    });
    await new Promise((resolve) => trickleServer.listen(0, '127.0.0.1', resolve));
    const tricklePort = trickleServer.address().port;

    try {
      const trickleCheck = await runSubprocessAsync(
        'python3',
        [
          '-c',
          `import importlib.util, socket, sys, tempfile, textwrap, time, urllib.error, urllib.request
from pathlib import Path

spec = importlib.util.spec_from_file_location("gtts", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
base = sys.argv[2]
key = sys.argv[3]

# A. _post_json_no_redirect on continuous 200 trickle (16 bytes every 150ms, timeout_sec=10s, deadline=1.1s)
t0 = time.monotonic()
dl = t0 + 1.1
try:
    mod._post_json_no_redirect(f"{base}/trickle-200", {"ping": 1}, key, 10.0, allow_mock=True, deadline=dl)
    raise AssertionError("Expected TimeoutError on 200 trickle")
except TimeoutError:
    pass
el_a = time.monotonic() - t0
assert el_a < 2.8, f"200 trickle ran too long: {el_a:.2f}s"

# B. synth_local_env on continuous 500 HTTPError body trickle
t1 = time.monotonic()
dl2 = t1 + 1.1
with tempfile.TemporaryDirectory() as td:
    try:
        mod.synth_local_env(
            keys=[key], api_base=base, allow_mock=True,
            requested_model="gemini-2.5-flash-preview-tts", voice="Charon",
            style="calm", text="hi", timeout_sec=10.0, deadline=dl2,
            raw_wav_path=Path(td) / "r.wav",
        )
        raise AssertionError("Expected TimeoutError on 500 trickle")
    except TimeoutError:
        pass
el_b = time.monotonic() - t1
assert el_b < 2.8, f"500 HTTPError trickle ran too long: {el_b:.2f}s"

# C. REMOTE_WORKER exact embedded read_bounded helper against 200 & 500 trickles
lines = mod.REMOTE_WORKER.splitlines()
start_idx = next(i for i, l in enumerate(lines) if "def find_response_socket(" in l)
end_idx = next(i for i, l in enumerate(lines[start_idx:], start_idx) if "def post_json(" in l)
helper_src = textwrap.dedent("\\n".join(lines[start_idx:end_idx]))
ns = {"socket": socket, "time": time, "urllib": urllib, "MAX_RESPONSE_BYTES": mod.MAX_RESPONSE_BYTES}
exec(helper_src, ns)
rb = ns["read_bounded"]

t2 = time.monotonic()
with urllib.request.urlopen(urllib.request.Request(f"{base}/trickle-200", data=b"{}", method="POST"), timeout=5.0) as resp:
    try:
        rb(resp, 1024 * 1024, t2 + 1.1, "worker 200 trickle", raise_on_overflow=True)
        raise AssertionError("Expected TimeoutError in REMOTE_WORKER read_bounded 200 trickle")
    except TimeoutError:
        pass
el_c = time.monotonic() - t2
assert el_c < 2.8, f"REMOTE_WORKER 200 trickle ran too long: {el_c:.2f}s"

t3 = time.monotonic()
try:
    urllib.request.urlopen(urllib.request.Request(f"{base}/trickle-500", data=b"{}", method="POST"), timeout=5.0)
    raise AssertionError("Expected HTTPError")
except urllib.error.HTTPError as e:
    try:
        try:
            rb(e, 65536, t3 + 1.1, "worker 500 trickle", raise_on_overflow=False)
            raise AssertionError("Expected TimeoutError in REMOTE_WORKER read_bounded 500 trickle")
        except TimeoutError:
            pass
    finally:
        e.close()
el_d = time.monotonic() - t3
assert el_d < 2.8, f"REMOTE_WORKER 500 trickle ran too long: {el_d:.2f}s"
print(f"TRICKLE_OK {el_a:.2f} {el_b:.2f} {el_c:.2f} {el_d:.2f}")`,
          GEMINI_PY,
          `http://127.0.0.1:${tricklePort}`,
          MOCK_KEY_1,
        ],
        { timeout: 25_000 },
      );
      assert.equal(trickleCheck.status, 0, trickleCheck.stderr || trickleCheck.stdout);
      assert.match(trickleCheck.stdout.trim(), /^TRICKLE_OK /);
    } finally {
      for (const iv of activeIntervals) clearInterval(iv);
      activeIntervals.clear();
      trickleServer.closeAllConnections?.();
      trickleServer.close();
    }

    // 4. P2-3 Round 5: loopback TCP slow-header trickle proves cumulative deadline aborts opener.open() status/headers phase too
    const slowHdrSockets = new Set();
    const slowHdrIntervals = new Set();
    const slowHdrServer = net.createServer((sock) => {
      slowHdrSockets.add(sock);
      let reqBuf = '';
      let started = false;
      sock.on('data', (chunk) => {
        if (started) return;
        reqBuf += chunk.toString('latin1');
        if (!reqBuf.includes('\r\n\r\n')) return;
        started = true;
        const firstLine = reqBuf.split('\r\n')[0] || '';
        const isSingleHdr = firstLine.includes('/slow-single-header');
        try {
          sock.write(isSingleHdr ? 'HTTP/1.1 200 OK\r\nX-Slow: ' : 'HTTP/1.1 200 OK\r\n');
        } catch {}
        let n = 0;
        const iv = setInterval(() => {
          if (sock.destroyed || !sock.writable) {
            clearInterval(iv);
            slowHdrIntervals.delete(iv);
            return;
          }
          try {
            sock.write(isSingleHdr ? 'a' : `X-Slow-${n++}: 1\r\n`);
          } catch {
            clearInterval(iv);
            slowHdrIntervals.delete(iv);
          }
        }, 150);
        slowHdrIntervals.add(iv);
        sock.on('close', () => {
          clearInterval(iv);
          slowHdrIntervals.delete(iv);
        });
      });
      sock.on('error', () => {});
      sock.on('close', () => {
        slowHdrSockets.delete(sock);
      });
    });
    await new Promise((resolve) => slowHdrServer.listen(0, '127.0.0.1', resolve));
    const slowHdrPort = slowHdrServer.address().port;

    try {
      const slowHdrCheck = await runSubprocessAsync(
        'python3',
        [
          '-c',
          `import importlib.util, json, os, re, subprocess, sys, tempfile, time
from pathlib import Path

spec = importlib.util.spec_from_file_location("gtts", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
base = sys.argv[2]
key = sys.argv[3]

# A. _post_json_no_redirect (env) aborts during slow multi-line headers (timeout_sec=10.0, deadline=1.1s)
t0 = time.monotonic()
try:
    mod._post_json_no_redirect(f"{base}/slow-headers", {"ping": 1}, key, 10.0, allow_mock=True, deadline=t0 + 1.1)
    raise AssertionError("Expected TimeoutError on /slow-headers")
except TimeoutError:
    pass
el_a = time.monotonic() - t0
assert 0.85 <= el_a < 2.8, f"env /slow-headers took unexpected time: {el_a:.2f}s"

# B. _post_json_no_redirect (env) aborts during slow single unbroken header line
t1 = time.monotonic()
try:
    mod._post_json_no_redirect(f"{base}/slow-single-header", {"ping": 1}, key, 10.0, allow_mock=True, deadline=t1 + 1.1)
    raise AssertionError("Expected TimeoutError on /slow-single-header")
except TimeoutError:
    pass
el_b = time.monotonic() - t1
assert 0.85 <= el_b < 2.8, f"env /slow-single-header took unexpected time: {el_b:.2f}s"

# C. REMOTE_WORKER full isolated subprocess against slow headers -> exits 124 < 2.8s AND self-cleans script + remote_dir
for idx, (model_id, path_suffix) in enumerate([
    ("gemini-3.8-flash-tts", "/slow-headers"),
    ("gemini-2.5-flash-preview-tts", "/slow-single-header"),
]):
    with tempfile.TemporaryDirectory() as td:
        td_p = Path(td)
        worker_script = td_p / f"worker_slow_{idx}.py"
        remote_dir = td_p / f"remote_out_{idx}"
        patched_worker = (
            mod.REMOTE_WORKER
            .replace("    validate_prod_url(url)", "    pass")
            .replace("https://generativelanguage.googleapis.com/v1beta/interactions", f"{base}{path_suffix}")
            .replace('f"https://generativelanguage.googleapis.com/v1beta/models/{mname}:generateContent"', f'"{base}{path_suffix}"')
            .replace("    worker_deadline = time.monotonic() + timeout_sec", "    _w_t0 = time.monotonic()\\n    worker_deadline = time.monotonic() + timeout_sec")
            .replace("    if not succeeded:", '    print(f"WORKER_ELAPSED={time.monotonic() - _w_t0:.3f}", file=sys.stderr, flush=True)\\n    if not succeeded:')
        )
        worker_script.write_text(patched_worker, encoding="utf8")
        cfg = {
            "remote_dir": str(remote_dir),
            "model": model_id,
            "fallback_models": [],
            "voice_name": "Charon",
            "style": "calm",
            "text": "hi",
            "timeout_sec": 1.1,
        }
        t_start = time.monotonic()
        proc = subprocess.run(
            [sys.executable, str(worker_script)],
            input=json.dumps(cfg),
            env={"PATH": os.environ.get("PATH", ""), "GEMINI_API_KEY": key},
            text=True,
            capture_output=True,
            timeout=10.0,
        )
        el_w = time.monotonic() - t_start
        assert proc.returncode == 124, f"Expected exit 124, got {proc.returncode}: {proc.stderr}"
        assert "deadline exceeded" in proc.stderr.lower(), proc.stderr
        m_el = re.search(r"WORKER_ELAPSED=([0-9.]+)", proc.stderr)
        assert m_el is not None, proc.stderr
        worker_elapsed = float(m_el.group(1))
        assert 0.85 <= worker_elapsed < 2.8, f"REMOTE_WORKER internal elapsed {worker_elapsed:.2f}s"
        assert el_w < 6.0, f"REMOTE_WORKER {path_suffix} took {el_w:.2f}s"
        assert not worker_script.exists(), "REMOTE_WORKER script must be deleted in finally"
        assert not remote_dir.exists(), "REMOTE_WORKER out_dir must be deleted on timeout"

# D. REMOTE_WORKER post_json extracted directly with req_timeout=10.0 > deadline=1.1s on slow headers
worker_ns = {}
exec(
    mod.REMOTE_WORKER.split("def _on_signal(")[0]
    + "\\n"
    + "import textwrap\\n",
    worker_ns,
)
lines = mod.REMOTE_WORKER.splitlines()
s_idx = next(i for i, l in enumerate(lines) if "def find_response_socket(" in l)
e_idx = next(i for i, l in enumerate(lines[s_idx:], s_idx) if "models_to_try =" in l)
worker_ns["validate_prod_url"] = lambda _u: None
exec("\\n".join(l[4:] if l.startswith("    ") else l for l in lines[s_idx:e_idx]), worker_ns)
pj = worker_ns["post_json"]

t4 = time.monotonic()
try:
    pj(f"{base}/slow-headers", {"ping": 1}, key, 10.0, deadline=t4 + 1.1)
    raise AssertionError("Expected TimeoutError in REMOTE_WORKER post_json /slow-headers")
except TimeoutError:
    pass
el_d = time.monotonic() - t4
assert 0.85 <= el_d < 2.8, f"worker post_json /slow-headers took {el_d:.2f}s"

print(f"SLOW_HDR_OK {el_a:.2f} {el_b:.2f} {el_d:.2f}")`,
          GEMINI_PY,
          `http://127.0.0.1:${slowHdrPort}`,
          MOCK_KEY_1,
        ],
        { timeout: 25_000 },
      );
      assert.equal(slowHdrCheck.status, 0, slowHdrCheck.stderr || slowHdrCheck.stdout);
      assert.match(slowHdrCheck.stdout.trim(), /^SLOW_HDR_OK /);
    } finally {
      for (const iv of slowHdrIntervals) clearInterval(iv);
      slowHdrIntervals.clear();
      for (const s of slowHdrSockets) {
        try {
          s.destroy();
        } catch {}
      }
      slowHdrSockets.clear();
      slowHdrServer.close();
    }

    // 5. Item #124 P2-3: hung DNS resolution (socket.getaddrinfo) MUST be bounded by overall_deadline in both local and REMOTE_WORKER
    const dnsHangCheck = await runSubprocessAsync(
      'python3',
      [
        '-c',
        `import importlib.util, json, os, socket, subprocess, sys, tempfile, time
from pathlib import Path
from unittest import mock

spec = importlib.util.spec_from_file_location("gtts", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
key = sys.argv[2]

def hung_getaddrinfo(*args, **kwargs):
    time.sleep(10.0)
    return []

# A. Local _post_json_no_redirect with timeout_sec=10.0 and deadline=0.9s aborts hung DNS ~0.9s
t0 = time.monotonic()
with mock.patch.object(mod.socket, "getaddrinfo", side_effect=hung_getaddrinfo):
    try:
        mod._post_json_no_redirect("http://127.0.0.1:65432/dns-hang", {"ping": 1}, key, 10.0, allow_mock=True, deadline=t0 + 0.9)
        raise AssertionError("Expected TimeoutError on hung DNS")
    except TimeoutError:
        pass
el_a = time.monotonic() - t0
assert 0.7 <= el_a < 3.5, f"local hung DNS took unexpected time: {el_a:.2f}s"

# B. Local synth_local_env across 2 keys x 3 models aborts at single 0.95s overall deadline
t1 = time.monotonic()
with tempfile.TemporaryDirectory() as td:
    with mock.patch.object(mod.socket, "getaddrinfo", side_effect=hung_getaddrinfo):
        try:
            mod.synth_local_env(
                keys=[key, key.replace("alpha", "beta")],
                api_base="http://127.0.0.1:65432", allow_mock=True,
                requested_model="gemini-3.8-flash-tts", voice="Charon",
                style="calm", text="hi", timeout_sec=10.0, deadline=t1 + 0.95,
                raw_wav_path=Path(td) / "r.wav",
            )
            raise AssertionError("Expected TimeoutError on synth_local_env hung DNS")
        except TimeoutError:
            pass
el_b = time.monotonic() - t1
assert 0.7 <= el_b < 3.5, f"synth_local_env hung DNS took unexpected time: {el_b:.2f}s"

# C. REMOTE_WORKER post_json aborts hung DNS within deadline
worker_ns = {}
exec(mod.REMOTE_WORKER.split("def _on_signal(")[0] + "\\n", worker_ns)
lines = mod.REMOTE_WORKER.splitlines()
s_idx = next(i for i, l in enumerate(lines) if "def find_response_socket(" in l)
e_idx = next(i for i, l in enumerate(lines[s_idx:], s_idx) if "models_to_try =" in l)
worker_ns["validate_prod_url"] = lambda _u: None
exec("\\n".join(l[4:] if l.startswith("    ") else l for l in lines[s_idx:e_idx]), worker_ns)
pj = worker_ns["post_json"]

t2 = time.monotonic()
with mock.patch.object(worker_ns["socket"], "getaddrinfo", side_effect=hung_getaddrinfo):
    try:
        pj("http://127.0.0.1:65432/dns-hang", {"ping": 1}, key, 10.0, deadline=t2 + 0.9)
        raise AssertionError("Expected TimeoutError in REMOTE_WORKER post_json hung DNS")
    except TimeoutError:
        pass
el_c = time.monotonic() - t2
assert 0.7 <= el_c < 3.5, f"REMOTE_WORKER post_json hung DNS took unexpected time: {el_c:.2f}s"

# D. REMOTE_WORKER full isolated subprocess with hung DNS exits 124 quickly (daemon thread never blocks shutdown) and cleans up
with tempfile.TemporaryDirectory() as td:
    td_p = Path(td)
    worker_script = td_p / "worker_dns_hang.py"
    remote_dir = td_p / "remote_dns_out"
    dns_patch = "def _hung_dns(*a, **kw):\\n    time.sleep(10.0)\\n    return []\\nsocket.getaddrinfo = _hung_dns\\n"
    patched_worker = (
        mod.REMOTE_WORKER
        .replace("    validate_prod_url(url)", "    pass")
        .replace("https://generativelanguage.googleapis.com/v1beta/interactions", "http://127.0.0.1:65432/dns-hang")
        .replace("def deadline_getaddrinfo(", dns_patch + "def deadline_getaddrinfo(")
    )
    worker_script.write_text(patched_worker, encoding="utf8")
    cfg = {
        "remote_dir": str(remote_dir),
        "model": "gemini-3.8-flash-tts",
        "fallback_models": [],
        "voice_name": "Charon",
        "style": "calm",
        "text": "hi",
        "timeout_sec": 1.0,
    }
    t3 = time.monotonic()
    proc = subprocess.run(
        [sys.executable, str(worker_script)],
        input=json.dumps(cfg),
        env={"PATH": os.environ.get("PATH", ""), "GEMINI_API_KEY": key},
        text=True,
        capture_output=True,
        timeout=12.0,
    )
    el_d = time.monotonic() - t3
    assert proc.returncode == 124, f"Expected exit 124, got {proc.returncode}: {proc.stderr}"
    assert "deadline exceeded" in proc.stderr.lower(), proc.stderr
    assert el_d < 6.5, f"REMOTE_WORKER subprocess hung on DNS thread cleanup: {el_d:.2f}s"
    assert not worker_script.exists(), "worker_script must be deleted in finally"
    assert not remote_dir.exists(), "remote_dir must be cleaned up on timeout"

print(f"DNS_DEADLINE_OK {el_a:.2f} {el_b:.2f} {el_c:.2f} {el_d:.2f}")`,
        GEMINI_PY,
        MOCK_KEY_1,
      ],
      { timeout: 25_000 },
    );
    assert.equal(dnsHangCheck.status, 0, dnsHangCheck.stderr || dnsHangCheck.stdout);
    assert.match(dnsHangCheck.stdout.trim(), /^DNS_DEADLINE_OK /);
  });
});
