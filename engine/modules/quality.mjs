// AgentCut v2.0 — Quality Module: check (deep read-only QC), review (SHA-256 gates), deliver (2-pass + contact sheet)

import fs from 'node:fs';
import path from 'node:path';
import { AgentCutError, ERROR_CODES } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import {
  ensureContainedNonSymlink,
  guardNotOverwriteSource,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { parseSilences } from './media.mjs';
import {
  atomicMoveToOutput,
  buildLinearLoudnormFilter,
  measureLoudness,
  probeMedia,
  writeProvenance,
} from './video.mjs';

const VALID_GATES = ['A', 'B0', 'B', 'C'];
const VALID_GATE_SET = new Set(VALID_GATES);

function parseBlackSegments(stderrText) {
  const segs = [];
  for (const line of String(stderrText || '').split(/\r?\n/)) {
    const m = line.match(/black_start:([0-9.]+)\s+black_end:([0-9.]+)\s+black_duration:([0-9.]+)/);
    if (m) {
      segs.push({
        start: Number(Number.parseFloat(m[1]).toFixed(3)),
        end: Number(Number.parseFloat(m[2]).toFixed(3)),
        duration: Number(Number.parseFloat(m[3]).toFixed(3)),
      });
    }
  }
  return segs;
}

function parseFreezeSegments(stderrText) {
  const segs = [];
  let curStart = null;
  for (const line of String(stderrText || '').split(/\r?\n/)) {
    const ms = line.match(/freeze_start:\s*([0-9.]+)/);
    if (ms) {
      curStart = Number.parseFloat(ms[1]);
      continue;
    }
    const me = line.match(/freeze_duration:\s*([0-9.]+)/);
    if (me) {
      const dur = Number.parseFloat(me[1]);
      const start = curStart ?? 0;
      segs.push({
        start: Number(start.toFixed(3)),
        end: Number((start + dur).toFixed(3)),
        duration: Number(dur.toFixed(3)),
      });
      curStart = null;
    }
  }
  return segs;
}

export function getReviewStatus(projectDir) {
  const absProj = path.resolve(projectDir);
  const gatesPath = path.join(absProj, 'review', 'gates.json');
  let stored = { version: '2.0.0', gates: {} };
  if (fs.existsSync(gatesPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(gatesPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.gates) {
        stored = parsed;
      }
    } catch {}
  }

  const gatesOut = {};
  let hasStale = false;
  let allFresh = true;

  for (const gateName of VALID_GATES) {
    const rec = stored.gates[gateName];
    if (!rec) {
      gatesOut[gateName] = { gate: gateName, status: 'pending', files: [] };
      allFresh = false;
      continue;
    }

    const changedFiles = [];
    const verifiedFiles = [];
    for (const f of rec.files || []) {
      const absFile = path.resolve(f.path);
      if (!fs.existsSync(absFile)) {
        changedFiles.push({ path: absFile, reason: 'missing', expected: f.sha256, actual: null });
      } else {
        const currentHash = sha256File(absFile);
        if (currentHash !== f.sha256) {
          changedFiles.push({ path: absFile, reason: 'sha256_mismatch', expected: f.sha256, actual: currentHash });
        } else {
          verifiedFiles.push({ path: absFile, sha256: currentHash });
        }
      }
    }

    const status = changedFiles.length > 0 ? 'stale' : 'stamped';
    if (status === 'stale') {
      hasStale = true;
      allFresh = false;
    }

    gatesOut[gateName] = {
      gate: gateName,
      status,
      author: rec.author,
      reviewer: rec.reviewer,
      notes: rec.notes || '',
      stamped_at: rec.stamped_at,
      files: rec.files || [],
      verified_count: verifiedFiles.length,
      changed_files: changedFiles,
    };
  }

  return {
    project: absProj,
    gates_file: gatesPath,
    gates: gatesOut,
    all_fresh: allFresh,
    has_stale: hasStale,
  };
}

export async function runCheck(videoArg, flags = {}) {
  if (!videoArg) throw new AgentCutError(ERROR_CODES.INPUT_INVALID, 'Video path is required');
  const absVideo = path.resolve(videoArg);
  if (!fs.existsSync(absVideo) || !fs.statSync(absVideo).isFile()) {
    throw new AgentCutError(ERROR_CODES.SOURCE_INVALID, `Video not found: ${videoArg}`);
  }

  const targetLufs = Number.parseFloat(String(flags.lufs ?? '-14'));
  const silenceMin = Number.parseFloat(String(flags['silence-min'] ?? '2.5'));
  const expectFps = flags.fps !== undefined ? Number.parseFloat(String(flags.fps)) : null;
  let expectSize = null;
  if (flags.size) {
    const m = String(flags.size).match(/^(\d+)x(\d+)$/i);
    if (!m) throw new AgentCutError(ERROR_CODES.INPUT_INVALID, `Invalid --size "${flags.size}" (expected WxH)`);
    expectSize = { width: Number.parseInt(m[1], 10), height: Number.parseInt(m[2], 10) };
  }
  if (!Number.isFinite(targetLufs) || !Number.isFinite(silenceMin) || silenceMin <= 0) {
    throw new AgentCutError(ERROR_CODES.INPUT_INVALID, 'Invalid --lufs or --silence-min value');
  }

  const info = await probeMedia(absVideo);
  if (!info.videoStream) {
    throw new AgentCutError(ERROR_CODES.SOURCE_INVALID, `File has no valid video stream: ${videoArg}`);
  }

  const findings = [];

  if (expectSize && (info.width !== expectSize.width || info.height !== expectSize.height)) {
    findings.push({
      severity: 'error',
      code: 'size_mismatch',
      message: `Expected ${expectSize.width}x${expectSize.height}, got ${info.width}x${info.height}`,
    });
  }

  if (expectFps !== null && Number.isFinite(expectFps) && info.fps !== null && Math.abs(info.fps - expectFps) > 1.0) {
    findings.push({
      severity: 'warn',
      code: 'fps_mismatch',
      message: `Expected ~${expectFps} fps, got ${info.fps} fps`,
    });
  }

  // Run read-only FFmpeg checks in parallel
  const [blackRes, freezeRes, silenceRes, loudness] = await Promise.all([
    runCmd(
      'ffmpeg',
      ['-hide_banner', '-nostats', '-i', absVideo, '-vf', 'blackdetect=d=0.5:pix_th=0.10', '-an', '-f', 'null', '-'],
      { timeoutMs: 90_000, allowFail: true },
    ),
    runCmd(
      'ffmpeg',
      ['-hide_banner', '-nostats', '-i', absVideo, '-vf', 'freezedetect=n=0.003:d=1.5', '-an', '-f', 'null', '-'],
      { timeoutMs: 90_000, allowFail: true },
    ),
    info.audioStream
      ? runCmd(
          'ffmpeg',
          ['-hide_banner', '-nostats', '-i', absVideo, '-af', `silencedetect=noise=-40dB:d=${silenceMin}`, '-vn', '-f', 'null', '-'],
          { timeoutMs: 90_000, allowFail: true },
        )
      : Promise.resolve({ stderr: '' }),
    info.audioStream ? measureLoudness(absVideo, { targetLufs }) : Promise.resolve(null),
  ]);

  const blackSegments = parseBlackSegments(blackRes.stderr);
  const freezeSegments = parseFreezeSegments(freezeRes.stderr);
  const silenceSegments = info.audioStream ? parseSilences(silenceRes.stderr) : [];

  const totalBlack = blackSegments.reduce((acc, s) => acc + s.duration, 0);
  if (blackSegments.length > 0) {
    findings.push({
      severity: totalBlack >= 2.0 ? 'error' : 'warn',
      code: 'black_frames',
      message: `Detected ${blackSegments.length} black segment(s) totaling ${totalBlack.toFixed(2)}s`,
    });
  }

  if (freezeSegments.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'frozen_frames',
      message: `Detected ${freezeSegments.length} frozen segment(s)`,
    });
  }

  let audioDrift = null;
  if (!info.audioStream) {
    findings.push({ severity: 'warn', code: 'no_audio', message: 'Video has no audio stream' });
  } else {
    audioDrift = Number((info.videoDuration - info.audioDuration).toFixed(3));
    if (audioDrift > 1.0) {
      findings.push({
        severity: 'error',
        code: 'audio_shorter_than_video',
        message: `Audio track is ${audioDrift}s shorter than video track`,
      });
    } else if (audioDrift > 0.35) {
      findings.push({
        severity: 'warn',
        code: 'audio_drift',
        message: `Audio track is ${audioDrift}s shorter than video track`,
      });
    }

    if (silenceSegments.length > 0) {
      findings.push({
        severity: 'warn',
        code: 'long_silence',
        message: `Detected ${silenceSegments.length} silence interval(s) >= ${silenceMin}s`,
      });
    }

    if (loudness && !loudness.silent) {
      const lufsDiff = Math.abs(loudness.input_i - targetLufs);
      if (lufsDiff > 6.0) {
        findings.push({
          severity: 'error',
          code: 'lufs_out_of_range',
          message: `Integrated loudness ${loudness.input_i} LUFS deviates > 6 LU from target ${targetLufs} LUFS`,
        });
      } else if (lufsDiff > 2.5) {
        findings.push({
          severity: 'warn',
          code: 'lufs_drift',
          message: `Integrated loudness ${loudness.input_i} LUFS differs from target ${targetLufs} LUFS`,
        });
      }
      if (loudness.input_tp !== null && loudness.input_tp > -0.5) {
        findings.push({
          severity: 'warn',
          code: 'true_peak_high',
          message: `True peak ${loudness.input_tp} dBTP exceeds -0.5 dBTP ceiling`,
        });
      }
    }
  }

  const hasError = findings.some((f) => f.severity === 'error');
  const hasWarn = findings.some((f) => f.severity === 'warn');
  const verdict = hasError ? 'not_ready' : hasWarn ? 'look' : 'ready';

  return {
    file: absVideo,
    verdict,
    metrics: {
      width: info.width,
      height: info.height,
      fps: info.fps,
      video_duration: Number(info.videoDuration.toFixed(3)),
      audio_duration: info.audioStream ? Number(info.audioDuration.toFixed(3)) : null,
      audio_drift_sec: audioDrift,
      loudness,
      black_segments: blackSegments,
      freeze_segments: freezeSegments,
      silence_segments: silenceSegments,
    },
    findings,
  };
}

export default {
  name: 'quality',
  version: '2.0.0',
  provides: ['quality'],
  needs: ['video'],

  register(api) {
    api.registerService('quality', { runCheck, getReviewStatus });

    api.registerCommand({
      name: 'check',
      summary: 'Read-only deep QC check (black/freeze/silence/LUFS/drift/dimensions) returning ready|look|not_ready',
      usage: 'agentcut check <video> [--lufs -14] [--size 1080x1920] [--fps 30] [--silence-min 2.5]',
      run: ({ args, flags }) => runCheck(args[0], flags),
    });

    api.registerCommand({
      name: 'review',
      summary: 'Manage SHA-256 content-addressed review gates (A, B0, B, C) with author != reviewer enforcement',
      usage: 'agentcut review [stamp --project <dir> --gate A|B0|B|C --author <a> --reviewer <r> --files f1,f2 | status --project <dir>]',
      async run({ args, flags }) {
        const action = args[0] || 'status';
        const project = flags.project ? String(flags.project) : '';
        if (!project) throw new AgentCutError(ERROR_CODES.INPUT_INVALID, '--project <dir> is required');
        const absProj = path.resolve(project);

        if (action === 'status') {
          return { action: 'status', ...getReviewStatus(absProj) };
        }

        if (action === 'stamp') {
          const gate = String(flags.gate || '');
          const author = String(flags.author || '').trim();
          const reviewer = String(flags.reviewer || '').trim();
          const rawFiles = String(flags.files || '');
          const notes = flags.notes ? String(flags.notes) : '';

          if (!VALID_GATE_SET.has(gate)) {
            throw new AgentCutError(ERROR_CODES.INPUT_INVALID, `Invalid --gate "${gate}" (must be A, B0, B, or C)`);
          }
          if (!author || !reviewer) {
            throw new AgentCutError(ERROR_CODES.INPUT_INVALID, '--author and --reviewer are required');
          }
          // Enforce BR-agentcut-v2-004: reviewer != author
          if (author.toLowerCase() === reviewer.toLowerCase()) {
            throw new AgentCutError(
              ERROR_CODES.INPUT_INVALID,
              'Self-approval forbidden: --reviewer must be different from --author.',
              { exitCode: 2, hint: 'Have an independent reviewer approve this gate.' },
            );
          }

          const fileList = rawFiles.split(',').map((s) => s.trim()).filter(Boolean);
          if (!fileList.length) {
            throw new AgentCutError(ERROR_CODES.INPUT_INVALID, '--files <f1,f2> must list at least one file');
          }

          const hashedFiles = fileList.map((f) => {
            const absFile = path.isAbsolute(f) ? f : path.resolve(absProj, f);
            if (!fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) {
              throw new AgentCutError(ERROR_CODES.SOURCE_INVALID, `Review target file not found: ${f}`);
            }
            return { path: absFile, sha256: sha256File(absFile) };
          });

          fs.mkdirSync(path.join(absProj, 'review'), { recursive: true });
          const gatesRel = path.join('review', 'gates.json');
          const gatesPath = ensureContainedNonSymlink(gatesRel, absProj);

          let stored = { version: '2.0.0', gates: {} };
          if (fs.existsSync(gatesPath)) {
            try {
              const parsed = JSON.parse(fs.readFileSync(gatesPath, 'utf8'));
              if (parsed && typeof parsed === 'object' && parsed.gates) stored = parsed;
            } catch {}
          }

          const record = {
            gate,
            status: 'stamped',
            author,
            reviewer,
            notes,
            stamped_at: new Date().toISOString(),
            files: hashedFiles,
          };
          stored.gates[gate] = record;
          safeWriteText(gatesPath, `${JSON.stringify(stored, null, 2)}\n`, { rootDir: absProj });

          return {
            action: 'stamp',
            project: absProj,
            gates_file: gatesPath,
            record,
          };
        }

        throw new AgentCutError(ERROR_CODES.INPUT_INVALID, `Unknown review subcommand: "${action}"`);
      },
    });

    api.registerCommand({
      name: 'deliver',
      summary: 'Final delivery pack: 2-pass linear loudnorm, optional --max-mb cap, +faststart, provenance & 12-frame contact sheet',
      usage: 'agentcut deliver <video> --out <file.mp4> [--audio <wav>] [--contact-sheet <jpg>] [--max-mb <N>] [--lufs -14]',
      async run({ args, flags }) {
        const videoArg = args[0];
        const outArg = flags.out ? String(flags.out) : '';
        if (!videoArg) throw new AgentCutError(ERROR_CODES.INPUT_INVALID, 'Input video is required');
        if (!outArg) throw new AgentCutError(ERROR_CODES.INPUT_INVALID, '--out <file.mp4> is required');

        const absVideo = path.resolve(videoArg);
        if (!fs.existsSync(absVideo) || !fs.statSync(absVideo).isFile()) {
          throw new AgentCutError(ERROR_CODES.SOURCE_INVALID, `Input video not found: ${videoArg}`);
        }

        const sources = [absVideo];
        let absAudio = null;
        if (flags.audio) {
          absAudio = path.resolve(String(flags.audio));
          if (!fs.existsSync(absAudio) || !fs.statSync(absAudio).isFile()) {
            throw new AgentCutError(ERROR_CODES.SOURCE_INVALID, `Audio file not found: ${flags.audio}`);
          }
          sources.push(absAudio);
        }

        const targetLufs = Number.parseFloat(String(flags.lufs ?? '-14'));
        if (!Number.isFinite(targetLufs)) {
          throw new AgentCutError(ERROR_CODES.INPUT_INVALID, '--lufs must be a finite number');
        }
        const maxMb = flags['max-mb'] !== undefined ? Number.parseFloat(String(flags['max-mb'])) : null;
        if (maxMb !== null && (!Number.isFinite(maxMb) || maxMb <= 0)) {
          throw new AgentCutError(ERROR_CODES.INPUT_INVALID, '--max-mb must be a positive number');
        }

        const absOut = guardNotOverwriteSource(outArg, sources);
        const sheetPath = guardNotOverwriteSource(
          flags['contact-sheet']
            ? String(flags['contact-sheet'])
            : path.join(path.dirname(absOut), 'contact-sheet.jpg'),
          sources,
        );
        guardNotOverwriteSource(`${absOut}.provenance.json`, sources);

        const vInfo = await probeMedia(absVideo);
        if (!vInfo.videoStream) {
          throw new AgentCutError(ERROR_CODES.SOURCE_INVALID, 'Input file has no video stream');
        }
        const dur = Math.max(0.5, vInfo.videoDuration || vInfo.duration || 1);
        const audioSource = absAudio || (vInfo.audioStream ? absVideo : null);

        let loudnormInfo = { applied: false, reason: 'no_audio' };

        await withSafeTempDir('agentcut-deliver', async (tmpDir) => {
          let normWav = null;
          if (audioSource) {
            const rawWav = path.join(tmpDir, 'deliver-raw.wav');
            await runCmd(
              'ffmpeg',
              [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-i', audioSource,
                '-af', `aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${dur.toFixed(3)},atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS`,
                '-vn', '-c:a', 'pcm_s16le', rawWav,
              ],
              { timeoutMs: 90_000 },
            );
            const measured = await measureLoudness(rawWav, { targetLufs, truePeak: -1.5, lra: 11 });
            const lnFilter = buildLinearLoudnormFilter(measured, { targetLufs, truePeak: -1.5, lra: 11 });
            if (lnFilter) {
              normWav = path.join(tmpDir, 'deliver-norm.wav');
              await runCmd(
                'ffmpeg',
                [
                  '-y', '-hide_banner', '-loglevel', 'error',
                  '-i', rawWav,
                  '-af', `${lnFilter},atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS`,
                  '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
                  normWav,
                ],
                { timeoutMs: 90_000 },
              );
              loudnormInfo = { applied: true, linear: true, target_lufs: targetLufs, measured_i: measured.input_i };
            } else {
              normWav = rawWav;
              loudnormInfo = { applied: false, reason: 'silent_audio' };
            }
          }

          const tmpOut = path.join(tmpDir, 'delivered.mp4');
          const audioKbps = maxMb !== null ? 128 : 192;
          const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', absVideo];
          if (normWav) {
            ffArgs.push('-i', normWav, '-map', '0:v:0', '-map', '1:a:0');
          } else {
            ffArgs.push('-map', '0:v:0');
          }

          ffArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
          if (maxMb !== null) {
            const totalBps = Math.floor((maxMb * 8 * 1024 * 1024 * 0.90) / dur);
            const videoBps = Math.max(200_000, totalBps - audioKbps * 1000);
            ffArgs.push('-b:v', String(videoBps), '-maxrate', String(videoBps), '-bufsize', String(videoBps * 2));
          }
          if (normWav) {
            ffArgs.push('-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', `${audioKbps}k`);
          }
          ffArgs.push('-movflags', '+faststart', '-t', dur.toFixed(3), tmpOut);

          await runCmd('ffmpeg', ffArgs, { timeoutMs: 180_000 });
          atomicMoveToOutput(tmpOut, absOut);

          // 12-frame contact sheet (4x3 grid)
          const tmpSheet = path.join(tmpDir, 'contact-sheet.jpg');
          const sampleFps = (12 / Math.max(dur, 0.25)).toFixed(4);
          await runCmd(
            'ffmpeg',
            [
              '-y', '-hide_banner', '-loglevel', 'error',
              '-i', absOut,
              '-vf', `fps=${sampleFps},scale=360:-1,tile=4x3`,
              '-frames:v', '1',
              tmpSheet,
            ],
            { timeoutMs: 60_000 },
          );
          atomicMoveToOutput(tmpSheet, sheetPath);
        });

        const provenance = writeProvenance(absOut, {
          command: 'deliver',
          sources,
          settings: { target_lufs: targetLufs, max_mb: maxMb, loudnorm: loudnormInfo, contact_sheet: sheetPath },
        });
        const sizeBytes = fs.statSync(absOut).size;

        return {
          out: absOut,
          provenance,
          contact_sheet: sheetPath,
          size_bytes: sizeBytes,
          size_mb: Number((sizeBytes / (1024 * 1024)).toFixed(3)),
          watermark: false,
          loudnorm: loudnormInfo,
        };
      },
    });
  },
};
