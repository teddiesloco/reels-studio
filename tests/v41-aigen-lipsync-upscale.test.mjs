// Reels Studio v4.1 — AI-Gen 2026 Model Presets, AI Presenter Lip-Sync & Light-RAM Upscale Tests
// Kỷ luật RAM 8GB: Tạo mẫu thử ngắn (1.0s - 1.5s) bằng FFmpeg lavfi trong tmpDir và dọn sạch sau khi chạy.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ERROR_CODES } from '../engine/core/errors.mjs';
import { runCmd } from '../engine/core/exec.mjs';
import { createKernel } from '../engine/core/kernel.mjs';
import { handleJsonRpcMessage } from '../engine/core/mcp-server.mjs';
import { VIDEO_MODEL_PRESETS_2026 } from '../engine/modules/ai-gen.mjs';
import { probeMedia } from '../engine/modules/video.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const BIN_PATH = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');

let TMP_DIR = null;
let KERNEL = null;
let SAMPLE_FACE_PNG = null;
let SAMPLE_VOICE_WAV = null;
let SAMPLE_CLIP_360P = null;

function runCli(args, opts = {}) {
  const res = spawnSync(process.execPath, [BIN_PATH, ...args], {
    cwd: opts.cwd || REPO_ROOT,
    env: { ...process.env, ...(opts.env || {}) },
    encoding: 'utf8',
    timeout: opts.timeout || 120_000,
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
  TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v41-aigen-'));
  KERNEL = await createKernel();

  // 1. Tạo ảnh PNG gương mặt mẫu 480x600 bằng FFmpeg lavfi
  SAMPLE_FACE_PNG = path.join(TMP_DIR, 'presenter-face.png');
  await runCmd('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=480x600:rate=1',
    '-frames:v', '1',
    SAMPLE_FACE_PNG,
  ]);

  // 2. Tạo tệp giọng đọc mẫu WAV 1.5 giây bằng FFmpeg lavfi
  SAMPLE_VOICE_WAV = path.join(TMP_DIR, 'voice-1p5s.wav');
  await runCmd('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=1.5',
    '-c:a', 'pcm_s16le',
    SAMPLE_VOICE_WAV,
  ]);

  // 3. Tạo clip nguồn 360x640 dài 1.0 giây có kèm âm thanh để kiểm thử upscale
  SAMPLE_CLIP_360P = path.join(TMP_DIR, 'source-360x640-1s.mp4');
  await runCmd('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=24:duration=1.0',
    '-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=48000:duration=1.0',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2',
    '-shortest',
    SAMPLE_CLIP_360P,
  ]);
});

after(() => {
  if (TMP_DIR && fs.existsSync(TMP_DIR)) {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  }
});

describe('Reels Studio v4.1 — AI-Gen 2026 Models, Lip-Sync Presenter & Light-RAM Upscale', () => {
  test('1. reels models trả đủ VIDEO_MODEL_PRESETS_2026 và giữ tương thích ngược 100% cho lệnh cũ', async () => {
    const aiGenPlugin = KERNEL.plugins.find((p) => p.name === 'ai-gen');
    assert.ok(aiGenPlugin, 'Plugin ai-gen phải được nạp vào kernel');
    assert.equal(aiGenPlugin.status, 'active');

    for (const cmd of ['models', 'image', 'video-ai', 'lip-sync', 'upscale', 'storyboard']) {
      assert.ok(KERNEL.commands.has(cmd), `Thiếu CLI command: ${cmd}`);
    }

    const mcpNames = new Set(KERNEL.mcpTools.map((t) => t.name));
    for (const toolName of ['reels_models', 'reels_lip_sync', 'reels_upscale']) {
      assert.ok(mcpNames.has(toolName), `Thiếu MCP tool: ${toolName}`);
    }

    // Kiểm tra qua CLI thực tế: reels models
    const cliModels = runCli(['models', '--json']);
    assert.equal(cliModels.status, 0, cliModels.stderr || cliModels.stdout);
    assert.equal(cliModels.json.ok, true);
    assert.equal(cliModels.json.zero_paywall, true);
    assert.equal(cliModels.json.zero_watermark, true);

    const presets = cliModels.json.VIDEO_MODEL_PRESETS_2026;
    assert.ok(Array.isArray(presets));
    const presetIds = presets.map((m) => m.id);
    for (const expectedId of ['veo-3.1', 'kling-o3', 'vidu-q3', 'seedance-2.0', 'omnihuman']) {
      assert.ok(presetIds.includes(expectedId), `Thiếu model preset 2026: ${expectedId}`);
    }
    assert.equal(VIDEO_MODEL_PRESETS_2026.length, 5);

    const veo31 = presets.find((m) => m.id === 'veo-3.1');
    assert.equal(veo31.provider, 'veo');
    assert.equal(veo31.model, 'veo-3.1-generate-preview');
    assert.equal(veo31.supports_ref_image, true);

    const klingO3 = presets.find((m) => m.id === 'kling-o3');
    assert.equal(klingO3.provider, 'fal');
    assert.equal(klingO3.model, 'fal-ai/kling-video/o1/reference-to-video');

    // Tương thích ngược 100%: video-ai create không truyền --preset vẫn giữ model mặc định cũ
    const legacyDry = await KERNEL.runCommand('video-ai', ['create'], {
      prompt: 'Legacy camera pan check',
      out: path.join(TMP_DIR, 'legacy-veo.mp4'),
      provider: 'veo',
      duration: '5',
      aspect: '9:16',
      'dry-run': true,
    });
    assert.equal(legacyDry.provider, 'veo');
    assert.equal(legacyDry.model, 'veo-2.0-generate-001');
    assert.equal(legacyDry.ref_image_mode, 'none');
  });

  test('2. reels video-ai --preset veo-3.1 --ref-image <img.png> --dry-run hoạt động chuẩn, redact URL và chống symlink', async () => {
    const outVeo = path.join(TMP_DIR, 'veo31-dry.mp4');
    const cliVeo = runCli([
      'video-ai',
      '--preset', 'veo-3.1',
      '--ref-image', SAMPLE_FACE_PNG,
      '--prompt', 'Diễn giả bước vào trường quay ánh sáng điện ảnh',
      '--out', outVeo,
      '--dry-run',
    ]);
    assert.equal(cliVeo.status, 0, cliVeo.stderr || cliVeo.stdout);
    assert.equal(cliVeo.json.ok, true);
    assert.equal(cliVeo.json.dry_run, true);
    assert.equal(cliVeo.json.preset, 'veo-3.1');
    assert.equal(cliVeo.json.provider, 'veo');
    assert.equal(cliVeo.json.model, 'veo-3.1-generate-preview');
    assert.equal(cliVeo.json.ref_image_mode, 'local_data_uri');
    assert.equal(cliVeo.json.reference_image, fs.realpathSync(SAMPLE_FACE_PNG) === SAMPLE_FACE_PNG ? SAMPLE_FACE_PNG : path.resolve(SAMPLE_FACE_PNG));
    assert.equal(cliVeo.json.ref_image_mime, 'image/png');
    assert.ok(cliVeo.json.endpoint.includes('veo-3.1-generate-preview:predictLongRunning'));

    // Kiểm tra các preset 2026 khác (kling-o3, vidu-q3, seedance-2.0) + redact secret trong URL ảnh tham chiếu
    const klingDry = await KERNEL.runCommand('video-ai', [], {
      preset: 'kling-o3',
      'ref-image': 'https://user:secretpass@cdn.example.com/ref.jpg?api_key=leak123&v=1#token=frag99',
      prompt: 'Chuyển động nhân vật nhất quán',
      out: path.join(TMP_DIR, 'kling-o3-dry.mp4'),
      'dry-run': true,
    });
    assert.equal(klingDry.preset, 'kling-o3');
    assert.equal(klingDry.provider, 'fal');
    assert.equal(klingDry.model, 'fal-ai/kling-video/o1/reference-to-video');
    assert.equal(klingDry.ref_image_mode, 'remote_url');
    assert.ok(!klingDry.reference_image.includes('leak123'));
    assert.ok(!klingDry.reference_image.includes('secretpass'));
    assert.ok(!klingDry.reference_image.includes('frag99'));

    // Kiểm tra chống symlink trên --ref-image
    const symlinkImg = path.join(TMP_DIR, 'evil-link.png');
    fs.symlinkSync(SAMPLE_FACE_PNG, symlinkImg);
    await assert.rejects(
      () =>
        KERNEL.runCommand('video-ai', [], {
          preset: 'veo-3.1',
          'ref-image': symlinkImg,
          prompt: 'Symlink attack test',
          out: path.join(TMP_DIR, 'symlink-blocked.mp4'),
          'dry-run': true,
        }),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );
  });

  test('3. reels lip-sync: Cloud (--provider fal --model omnihuman --dry-run) & Offline (--provider local-card) render thật MP4 1.5s', async () => {
    // 3a. Cloud dry-run kiểm tra đóng gói request fal chính thức (chặn custom --base-url trên fal) & redact trên openai-compat
    const cloudOut = path.join(TMP_DIR, 'cloud-omnihuman-dry.mp4');
    const cloudFalBlocked = runCli([
      'lip-sync',
      '--face', SAMPLE_FACE_PNG,
      '--audio', SAMPLE_VOICE_WAV,
      '--out', cloudOut,
      '--provider', 'fal',
      '--model', 'omnihuman',
      '--base-url', 'https://op:supersecret@queue.fal.example?token=my_secret_99#frag',
      '--dry-run',
    ]);
    assert.equal(cloudFalBlocked.status, 2);

    const cloudDry = runCli([
      'lip-sync',
      '--face', SAMPLE_FACE_PNG,
      '--audio', SAMPLE_VOICE_WAV,
      '--out', cloudOut,
      '--provider', 'fal',
      '--model', 'omnihuman',
      '--dry-run',
    ]);
    assert.equal(cloudDry.status, 0, cloudDry.stderr || cloudDry.stdout);
    assert.equal(cloudDry.json.dry_run, true);
    assert.equal(cloudDry.json.provider, 'fal');
    assert.equal(cloudDry.json.model, 'omnihuman');
    assert.equal(cloudDry.json.resolved_model, 'fal-ai/bytedance/omnihuman');
    assert.equal(cloudDry.json.face_mode, 'local_data_uri');
    assert.equal(cloudDry.json.audio_mode, 'local_data_uri');
    assert.equal(cloudDry.json.endpoint, 'https://queue.fal.run/fal-ai/bytedance/omnihuman');
    assert.equal(cloudDry.json.request.headers.Authorization, 'Key [REDACTED]');

    const compatDry = runCli([
      'lip-sync',
      '--face', SAMPLE_FACE_PNG,
      '--audio', SAMPLE_VOICE_WAV,
      '--out', cloudOut,
      '--provider', 'openai-compat',
      '--model', 'omnihuman',
      '--base-url', 'https://op:supersecret@gateway.fal.example?token=my_secret_99#frag',
      '--dry-run',
    ]);
    assert.equal(compatDry.status, 0, compatDry.stderr || compatDry.stdout);
    assert.ok(!compatDry.json.endpoint.includes('supersecret'));
    assert.ok(!compatDry.json.endpoint.includes('my_secret_99'));

    // 3b. Offline local-card render thật 1.5 giây với sóng âm FFmpeg showwaves, AAC 48kHz stereo & yuv420p
    const localOut = path.join(TMP_DIR, 'presenter-local-card.mp4');
    const localRes = await KERNEL.runCommand('lip-sync', [], {
      face: SAMPLE_FACE_PNG,
      audio: SAMPLE_VOICE_WAV,
      out: localOut,
      provider: 'local-card',
      aspect: '9:16',
      title: 'Bản tin AI Studio 2026',
      accent: '#6366f1',
    });

    assert.equal(localRes.provider, 'local-card');
    assert.equal(localRes.width, 1080);
    assert.equal(localRes.height, 1920);
    assert.equal(localRes.audio_sample_rate, 48000);
    assert.equal(localRes.pix_fmt, 'yuv420p');
    assert.ok(fs.existsSync(localOut) && fs.statSync(localOut).size > 2048);

    const probed = await probeMedia(localOut);
    assert.equal(probed.width, 1080);
    assert.equal(probed.height, 1920);
    assert.equal(probed.videoStream?.pix_fmt, 'yuv420p');
    assert.equal(probed.audioStream?.codec_name, 'aac');
    assert.equal(Number(probed.audioStream?.sample_rate), 48000);
    assert.equal(Number(probed.audioStream?.channels), 2);
    assert.ok(
      Math.abs(probed.duration - 1.5) < 0.35,
      `Thời lượng video lip-sync phải xấp xỉ 1.5s, nhận được ${probed.duration}s`,
    );
  });

  test('4. reels upscale nâng thật clip 360x640 1s lên 1080x1920 (--mode anime4k-fast), chống ghi đè nguồn và hoạt động qua MCP', async () => {
    // Chống ghi đè file gốc
    await assert.rejects(
      () =>
        KERNEL.runCommand('upscale', [SAMPLE_CLIP_360P], {
          out: SAMPLE_CLIP_360P,
          mode: 'anime4k-fast',
          target: '1080x1920',
        }),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );

    // Kiểm tra dry-run cho crisp-cas và cinema-denoise
    const crispDry = await KERNEL.runCommand('upscale', [SAMPLE_CLIP_360P], {
      out: path.join(TMP_DIR, 'crisp-dry.mp4'),
      mode: 'crisp-cas',
      scale: '2',
      'dry-run': true,
    });
    assert.equal(crispDry.dry_run, true);
    assert.equal(crispDry.width, 720);
    assert.equal(crispDry.height, 1280);

    // Nâng cấp thực tế 360x640 -> 1080x1920 qua MCP tool reels_upscale
    const upscaledOut = path.join(TMP_DIR, 'upscaled-1080x1920.mp4');
    const rpcReply = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 41,
        method: 'tools/call',
        params: {
          name: 'reels_upscale',
          arguments: {
            input: SAMPLE_CLIP_360P,
            out: upscaledOut,
            mode: 'anime4k-fast',
            target: '1080x1920',
            crf: 18,
          },
        },
      },
      { tools: KERNEL.mcpTools, resources: KERNEL.mcpResources },
    );

    assert.equal(rpcReply.result.isError, false, rpcReply.result.content?.[0]?.text);
    const parsedOut = JSON.parse(rpcReply.result.content[0].text);
    assert.equal(parsedOut.mode, 'anime4k-fast');
    assert.equal(parsedOut.src_width, 360);
    assert.equal(parsedOut.src_height, 640);
    assert.equal(parsedOut.width, 1080);
    assert.equal(parsedOut.height, 1920);
    assert.ok(fs.existsSync(upscaledOut) && fs.statSync(upscaledOut).size > 2048);

    const probedUp = await probeMedia(upscaledOut);
    assert.equal(probedUp.width, 1080);
    assert.equal(probedUp.height, 1920);
    assert.equal(probedUp.videoStream?.pix_fmt, 'yuv420p');
    assert.ok(probedUp.audioStream, 'Phải bảo toàn rãnh âm thanh sau khi upscale');
    assert.equal(probedUp.audioStream.codec_name, 'aac');
    assert.equal(Number(probedUp.audioStream.sample_rate), 48000);
  });

  test('5. MCP reels_models & reels_lip_sync + upscale ảnh PNG 2x hoạt động chuẩn xác', async () => {
    const modelsRpc = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 51,
        method: 'tools/call',
        params: { name: 'reels_models', arguments: { category: 'video-2026' } },
      },
      { tools: KERNEL.mcpTools, resources: KERNEL.mcpResources },
    );
    assert.equal(modelsRpc.result.isError, false);
    const modelsPayload = JSON.parse(modelsRpc.result.content[0].text);
    assert.equal(modelsPayload.VIDEO_MODEL_PRESETS_2026.length, 5);

    const lipRpc = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 52,
        method: 'tools/call',
        params: {
          name: 'reels_lip_sync',
          arguments: {
            face: SAMPLE_CLIP_360P,
            audio: SAMPLE_VOICE_WAV,
            out: path.join(TMP_DIR, 'mcp-lipsync-16x9-dry.mp4'),
            provider: 'local-card',
            aspect: '16:9',
            accent: '#10b981',
            dry_run: true,
          },
        },
      },
      { tools: KERNEL.mcpTools, resources: KERNEL.mcpResources },
    );
    assert.equal(lipRpc.result.isError, false);
    const lipPayload = JSON.parse(lipRpc.result.content[0].text);
    assert.equal(lipPayload.width, 1920);
    assert.equal(lipPayload.height, 1080);
    assert.equal(lipPayload.face_type, 'video');
    assert.equal(lipPayload.accent, '#10B981');

    // Upscale ảnh PNG 480x600 lên 2x (960x1200) với cinema-denoise
    const outPng = path.join(TMP_DIR, 'upscaled-2x.png');
    const upImg = await KERNEL.runCommand('upscale', [SAMPLE_FACE_PNG], {
      out: outPng,
      mode: 'cinema-denoise',
      scale: '2',
    });
    assert.equal(upImg.width, 960);
    assert.equal(upImg.height, 1200);
    const probedPng = await probeMedia(outPng);
    assert.equal(probedPng.width, 960);
    assert.equal(probedPng.height, 1200);
  });
});
