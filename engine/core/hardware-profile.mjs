// Reels Studio v4.0 — Hardware Profile & Safe Concurrency / Codec Selector (MIT · Zero-Deps)

import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { whichBin } from './exec.mjs';

const INTERESTING_ENCODERS = [
  'h264_videotoolbox',
  'hevc_videotoolbox',
  'h264_nvenc',
  'hevc_nvenc',
  'h264_qsv',
  'h264_vaapi',
  'libx264',
  'libx265',
  'libvpx-vp9',
];

let cachedEncoderProbe = null;

export function probeFfmpegEncoders({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedEncoderProbe) {
    return cachedEncoderProbe;
  }
  const ffmpegPath = whichBin(['ffmpeg']);
  if (!ffmpegPath) {
    const missing = { ffmpegAvailable: false, ffmpegPath: null, encoders: [] };
    cachedEncoderProbe = missing;
    return missing;
  }
  try {
    const res = spawnSync(ffmpegPath, ['-hide_banner', '-encoders'], {
      shell: false,
      encoding: 'utf8',
      timeout: 4000,
    });
    const text = `${res.stdout || ''}\n${res.stderr || ''}`;
    const detected = [];
    for (const enc of INTERESTING_ENCODERS) {
      const re = new RegExp(`\\b${enc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
      if (re.test(text)) {
        detected.push(enc);
      }
    }
    cachedEncoderProbe = {
      ffmpegAvailable: res.status === 0,
      ffmpegPath,
      encoders: detected,
    };
    return cachedEncoderProbe;
  } catch {
    return { ffmpegAvailable: false, ffmpegPath, encoders: [] };
  }
}

export function recommendProfileForSpecs(specs = {}) {
  const platform = String(specs.platform || os.platform());
  const arch = String(specs.arch || os.arch());
  const cpuCount = Math.max(1, Number(specs.cpuCount || 1) || 1);
  const totalRamGb = Math.max(0.5, Number(specs.totalRamGb || 4) || 4);
  const freeRamGb = Math.max(0, Number(specs.freeRamGb ?? totalRamGb * 0.4) || 0);
  const encoders = Array.isArray(specs.encoders) ? specs.encoders : [];
  const ffmpegAvailable = specs.ffmpegAvailable !== undefined ? Boolean(specs.ffmpegAvailable) : encoders.length > 0;

  const appleSilicon = platform === 'darwin' && arch === 'arm64';
  const metalSupported = appleSilicon;

  let videoCodec = 'libx264';
  let fallbackVideoCodec = 'libx264';
  let hwAccel = 'cpu';

  if (appleSilicon && encoders.includes('h264_videotoolbox')) {
    videoCodec = 'h264_videotoolbox';
    fallbackVideoCodec = encoders.includes('libx264') ? 'libx264' : 'h264_videotoolbox';
    hwAccel = 'videotoolbox';
  } else if (encoders.includes('h264_nvenc')) {
    videoCodec = 'h264_nvenc';
    fallbackVideoCodec = encoders.includes('libx264') ? 'libx264' : 'h264_nvenc';
    hwAccel = 'cuda';
  } else if (encoders.includes('h264_qsv')) {
    videoCodec = 'h264_qsv';
    fallbackVideoCodec = encoders.includes('libx264') ? 'libx264' : 'h264_qsv';
    hwAccel = 'qsv';
  } else if (encoders.includes('h264_vaapi')) {
    videoCodec = 'h264_vaapi';
    fallbackVideoCodec = encoders.includes('libx264') ? 'libx264' : 'h264_vaapi';
    hwAccel = 'vaapi';
  } else if (!encoders.includes('libx264') && encoders.includes('libx265')) {
    videoCodec = 'libx265';
    fallbackVideoCodec = 'libx265';
  }

  // Keep desktop responsive: 1 worker by default, 2 workers only with ample CPU + RAM headroom
  let recommendedConcurrency = 1;
  if (cpuCount >= 8 && totalRamGb >= 16 && freeRamGb >= 3.5) {
    recommendedConcurrency = 2;
  }

  let tier = 'standard';
  if (totalRamGb < 8 || cpuCount <= 2) {
    tier = 'constrained';
    recommendedConcurrency = 1;
  } else if (appleSilicon || hwAccel === 'cuda' || (cpuCount >= 10 && totalRamGb >= 24)) {
    tier = 'high';
  }

  const recommendedGlBackend = appleSilicon
    ? 'metal'
    : (platform === 'linux' ? 'llvmpipe' : 'auto');

  return {
    platform,
    arch,
    cpuCount,
    cpuModel: String(specs.cpuModel || ''),
    totalRamGb: Number(totalRamGb.toFixed(2)),
    freeRamGb: Number(freeRamGb.toFixed(2)),
    appleSilicon,
    metalSupported,
    ffmpegAvailable,
    encoders,
    hwAccel,
    videoCodec,
    fallbackVideoCodec,
    recommendedConcurrency,
    recommendedGlBackend,
    tier,
  };
}

export function detectHardwareProfile({ probeFfmpeg = true, forceRefresh = false } = {}) {
  const cpus = os.cpus() || [];
  const totalRamGb = os.totalmem() / (1024 ** 3);
  const freeRamGb = os.freemem() / (1024 ** 3);
  const ff = probeFfmpeg
    ? probeFfmpegEncoders({ forceRefresh })
    : { ffmpegAvailable: false, ffmpegPath: null, encoders: [] };

  return {
    ...recommendProfileForSpecs({
      platform: os.platform(),
      arch: os.arch(),
      cpuCount: cpus.length || 1,
      cpuModel: cpus[0]?.model || '',
      totalRamGb,
      freeRamGb,
      ffmpegAvailable: ff.ffmpegAvailable,
      encoders: ff.encoders,
    }),
    osRelease: os.release(),
    ffmpegPath: ff.ffmpegPath,
  };
}
