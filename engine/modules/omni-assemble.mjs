// Reels Studio — omni-assemble: ghép nhiều clip AI (Gemini Omni/Veo... đã tạo sẵn bằng tài khoản của chủ)
// thành 1 video 9:16 hoàn chỉnh: thẻ hook chữ vàng, giữ tiếng gốc của clip, phụ đề, voice, nhạc nền, thẻ kết.
// Tất định (FFmpeg), KHÔNG gọi API Omni, KHÔNG cần khoá. Chỉ nhận file clip đã có.

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import { guardNotOverwriteSource, publishStagedFile, withSafeTempDir } from '../core/paths.mjs';
import { appendSubtitleBurnFilter } from '../core/subtitle-burner.mjs';
import { parseSrtOrVtt } from './speech.mjs';
import { probeMedia } from './video.mjs';

const W = 1080;
const H = 1920;
const FPS = 30;
const GOLD = '&H0000C8FF'; // vàng (BGR) giống thẻ chữ của video mẫu
const HOOK_DEFAULT_SEC = 2.5;
const END_DEFAULT_SEC = 3;

function fail(msg, hint) {
  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, msg, hint ? { hint } : undefined);
}

function num(v, fallback) {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Chuẩn hoá plan (từ --plan JSON hoặc cờ CLI) thành cấu trúc kiểm tra được. */
export function normalizePlan(raw = {}) {
  const clipsIn = Array.isArray(raw.clips) ? raw.clips : [];
  if (!clipsIn.length) fail('Cần ít nhất 1 clip (plan.clips hoặc --clips a.mp4,b.mp4)');
  const clips = clipsIn.map((c, i) => {
    const o = typeof c === 'string' ? { file: c } : { ...c };
    if (!o.file || typeof o.file !== 'string') fail(`clips[${i}].file thiếu`);
    const start = Math.max(0, num(o.start, 0));
    const end = o.end === undefined || o.end === null ? null : num(o.end, null);
    if (end !== null && end <= start) fail(`clips[${i}]: end phải lớn hơn start`);
    return {
      file: o.file,
      start,
      end,
      keep_audio: o.keep_audio !== false,
      caption: o.caption ? String(o.caption).trim() : '',
    };
  });
  const hook = raw.hook ? { text: String(raw.hook).trim(), sec: Math.max(1, num(raw.hook_sec, HOOK_DEFAULT_SEC)) } : null;
  let end_card = null;
  if (raw.end_card && (raw.end_card.title || (raw.end_card.lines || []).length)) {
    end_card = {
      title: String(raw.end_card.title || '').trim(),
      lines: (raw.end_card.lines || []).map((l) => String(l).trim()).filter(Boolean),
      sec: Math.max(1.5, num(raw.end_card.sec, END_DEFAULT_SEC)),
    };
  }
  return {
    clips,
    hook,
    end_card,
    subs: raw.subs ? String(raw.subs) : null,
    voiceover: raw.voiceover ? String(raw.voiceover) : null,
    music: raw.music ? String(raw.music) : null,
    native_volume: Math.min(1, Math.max(0, num(raw.native_volume, 1))),
    music_volume_db: num(raw.music_volume_db, -16),
  };
}

/** Dựng dòng thời gian: [{kind:'card'|'clip', start, dur, ...}]. `durations[i]` = độ dài file clip i (giây). */
export function buildTimeline(plan, durations) {
  const segs = [];
  let t = 0;
  if (plan.hook) {
    segs.push({ kind: 'card', role: 'hook', at: t, dur: plan.hook.sec, text: plan.hook.text });
    t += plan.hook.sec;
  }
  plan.clips.forEach((c, i) => {
    const total = durations[i];
    if (!(total > 0)) fail(`clips[${i}] (${c.file}) không đọc được độ dài`);
    const end = Math.min(c.end ?? total, total);
    const dur = end - c.start;
    if (!(dur > 0.05)) fail(`clips[${i}]: đoạn cắt rỗng (start ${c.start} >= độ dài ${total})`);
    segs.push({ kind: 'clip', index: i, at: t, dur, trimStart: c.start, trimEnd: end, keep_audio: c.keep_audio, caption: c.caption });
    t += dur;
  });
  if (plan.end_card) {
    segs.push({ kind: 'card', role: 'end', at: t, dur: plan.end_card.sec, title: plan.end_card.title, lines: plan.end_card.lines });
    t += plan.end_card.sec;
  }
  return { segments: segs, duration: Number(t.toFixed(3)) };
}

function assT(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

const oneLine = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/[{}]/g, '');

/** ASS cho toàn dòng thời gian: thẻ hook/kết (chữ vàng, hiện mờ dần) + phụ đề dưới + chú thích từng clip. */
export function buildAss(timeline, cues = []) {
  const L = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Hook,Arial,84,${GOLD},&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,5,2,5,70,70,0,1`,
    `Style: EndTitle,Arial,76,${GOLD},&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,4,2,8,60,60,520,1`,
    'Style: EndLine,Arial,58,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,8,60,60,900,1',
    'Style: Default,Arial,54,&H00FFFFFF,&H0000FFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,4,1,2,50,50,330,1',
    '', '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  for (const s of timeline.segments) {
    const a = assT(s.at);
    const b = assT(s.at + s.dur);
    if (s.kind === 'card' && s.role === 'hook') {
      L.push(`Dialogue: 1,${a},${b},Hook,,0,0,0,,{\\fad(300,200)}${oneLine(s.text)}`);
    } else if (s.kind === 'card' && s.role === 'end') {
      if (s.title) L.push(`Dialogue: 1,${a},${b},EndTitle,,0,0,0,,{\\fad(300,200)}${oneLine(s.title)}`);
      if (s.lines.length) L.push(`Dialogue: 1,${a},${b},EndLine,,0,0,0,,{\\fad(400,200)}${s.lines.map(oneLine).join('\\N')}`);
    } else if (s.kind === 'clip' && s.caption) {
      L.push(`Dialogue: 0,${a},${b},Default,,0,0,0,,${oneLine(s.caption)}`);
    }
  }
  for (const c of cues) {
    L.push(`Dialogue: 0,${assT(c.start)},${assT(Math.min(c.end, timeline.duration))},Default,,0,0,0,,${oneLine(c.text)}`);
  }
  return `${L.join('\n')}\n`;
}

/** Dựng filter_complex hình + tiếng (chưa gồm phụ đề). Trả { filters, vOut, aOut, inputs } — chỉ chuỗi, không chạy ffmpeg. */
export function buildFilterGraph(plan, timeline, { hasAudio = [], hasVoice = false, hasMusic = false, firstExtraInput = 0 } = {}) {
  const f = [];
  const vs = [];
  const segLabels = [];
  timeline.segments.forEach((s, k) => {
    const d = s.dur.toFixed(3);
    if (s.kind === 'card') {
      f.push(`color=c=black:s=${W}x${H}:r=${FPS}:d=${d},format=yuv420p[v${k}]`);
      f.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${d},asetpts=PTS-STARTPTS[a${k}]`);
    } else {
      const i = s.index;
      f.push(
        `[${i}:v]trim=start=${s.trimStart.toFixed(3)}:end=${s.trimEnd.toFixed(3)},setpts=PTS-STARTPTS,` +
        `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS},format=yuv420p[v${k}]`,
      );
      if (s.keep_audio && hasAudio[i]) {
        f.push(
          `[${i}:a]atrim=start=${s.trimStart.toFixed(3)}:end=${s.trimEnd.toFixed(3)},asetpts=PTS-STARTPTS,` +
          `aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${k}]`,
        );
      } else {
        f.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${d},asetpts=PTS-STARTPTS[a${k}]`);
      }
    }
    vs.push(`[v${k}][a${k}]`);
    segLabels.push(k);
  });
  f.push(`${vs.join('')}concat=n=${segLabels.length}:v=1:a=1[vcat][acat]`);

  // Âm thanh: tiếng gốc clip + voice (nếu có) + nhạc (nếu có), nhạc/tiếng gốc tự hạ khi có người nói.
  const total = timeline.duration.toFixed(3);
  let idx = firstExtraInput;
  const parts = [];
  const nv = plan.native_volume;
  if (hasVoice) {
    const vo = idx++;
    f.push(`[acat]volume=${Math.min(nv, 0.35)}[nat]`);
    f.push(`[${vo}:a]aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${total},atrim=duration=${total},asplit=${hasMusic ? 3 : 2}[vo_mix][vo_sc]${hasMusic ? '[vo_sc2]' : ''}`);
    f.push('[nat][vo_sc]sidechaincompress=threshold=0.04:ratio=4:attack=15:release=250[nat_duck]');
    parts.push('[vo_mix]', '[nat_duck]');
  } else {
    f.push(`[acat]volume=${nv}[nat]`);
    parts.push('[nat]');
  }
  if (hasMusic) {
    const mu = idx++;
    f.push(`[${mu}:a]aformat=sample_rates=48000:channel_layouts=stereo,aloop=loop=-1:size=2147483647,atrim=duration=${total},volume=${plan.music_volume_db}dB,afade=t=out:st=${Math.max(0, timeline.duration - 1.5).toFixed(3)}:d=1.5[mu]`);
    if (hasVoice) {
      f.push('[mu][vo_sc2]sidechaincompress=threshold=0.04:ratio=5:attack=15:release=180[mu_duck]');
      parts.push('[mu_duck]');
    } else {
      parts.push('[mu]');
    }
  }
  f.push(`${parts.join('')}amix=inputs=${parts.length}:duration=longest:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]`);
  return { filters: f, vOut: 'vcat', aOut: 'aout' };
}

function loadPlan(flags) {
  let raw = {};
  if (flags.plan) {
    const p = path.resolve(String(flags.plan));
    if (!fs.existsSync(p)) fail(`Không thấy plan: ${flags.plan}`);
    try {
      raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (e) {
      fail(`plan.json không phải JSON hợp lệ: ${e.message}`);
    }
    // đường dẫn trong plan tính từ thư mục chứa plan
    const base = path.dirname(p);
    const abs = (x) => (x && !path.isAbsolute(x) ? path.join(base, x) : x);
    raw.clips = (raw.clips || []).map((c) => (typeof c === 'string' ? abs(c) : { ...c, file: abs(c.file) }));
    for (const k of ['subs', 'voiceover', 'music']) if (raw[k]) raw[k] = abs(raw[k]);
  }
  if (flags.clips) raw.clips = String(flags.clips).split(',').map((s) => s.trim()).filter(Boolean);
  if (flags.hook) raw.hook = String(flags.hook);
  if (flags['hook-sec']) raw.hook_sec = flags['hook-sec'];
  if (flags['end-title'] || flags['end-lines']) {
    raw.end_card = {
      title: flags['end-title'] ? String(flags['end-title']) : '',
      lines: flags['end-lines'] ? String(flags['end-lines']).split('|') : [],
      sec: flags['end-sec'],
    };
  }
  for (const k of ['subs', 'voiceover', 'music']) if (flags[k]) raw[k] = String(flags[k]);
  if (flags['native-volume'] !== undefined) raw.native_volume = flags['native-volume'];
  if (flags['music-db'] !== undefined) raw.music_volume_db = flags['music-db'];
  return normalizePlan(raw);
}

const mustExist = (p, label) => {
  const abs = path.resolve(p);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) fail(`${label} không tồn tại: ${p}`);
  return abs;
};

export default {
  name: 'omni-assemble',
  version: '3.1.0',
  provides: ['omni-assemble'],
  needs: ['env'],

  register(api) {
    api.registerService('omni-assemble', { normalizePlan, buildTimeline, buildAss, buildFilterGraph });
    api.registerCommand({
      name: 'omni-assemble',
      summary: 'Ghép clip Omni/AI đã có thành video 9:16: thẻ hook, tiếng gốc, phụ đề, voice, nhạc nền, thẻ kết (không gọi API)',
      usage: 'reels-studio omni-assemble (--plan plan.json | --clips a.mp4,b.mp4) --out <out.mp4> [--hook "<chữ>"] [--end-title "<chữ>"] [--end-lines "dòng 1|dòng 2"] [--subs x.srt] [--voiceover vo.wav] [--music bed.mp3] [--native-volume 1] [--music-db -16] [--dry-run]',
      async run({ flags }) {
        if (!flags.out) fail('--out <out.mp4> là bắt buộc');
        const plan = loadPlan(flags);
        const clipFiles = plan.clips.map((c, i) => mustExist(c.file, `clips[${i}]`));
        const subsAbs = plan.subs ? mustExist(plan.subs, 'Phụ đề') : null;
        const voAbs = plan.voiceover ? mustExist(plan.voiceover, 'Voice') : null;
        const muAbs = plan.music ? mustExist(plan.music, 'Nhạc') : null;
        const sources = [...clipFiles, subsAbs, voAbs, muAbs].filter(Boolean);
        const absOut = guardNotOverwriteSource(String(flags.out), sources);

        const probes = [];
        for (const f of clipFiles) probes.push(await probeMedia(f));
        probes.forEach((p, i) => {
          if (!p.videoStream) fail(`clips[${i}] (${plan.clips[i].file}) không có hình, chỉ là file âm thanh`);
        });
        const timeline = buildTimeline(plan, probes.map((p) => p.videoDuration || p.duration));
        const hasAudio = probes.map((p) => Boolean(p.audioStream));

        const summary = {
          ok: true,
          command: 'omni-assemble',
          out: absOut,
          duration_sec: timeline.duration,
          segments: timeline.segments.map((s) => ({ kind: s.kind, role: s.role, at: Number(s.at.toFixed(3)), dur: Number(s.dur.toFixed(3)) })),
          clips: clipFiles.length,
          keep_native_audio: hasAudio.some(Boolean),
          voiceover: Boolean(voAbs),
          music: Boolean(muAbs),
          subs: Boolean(subsAbs),
          warnings: voAbs && (await probeMedia(voAbs)).duration > timeline.duration + 0.1 ? ['Voice dài hơn video, phần thừa bị cắt'] : [],
          calls_ai_api: false,
          zero_watermark: ZERO_WATERMARK,
          zero_paywall: ZERO_PAYWALL,
        };
        if (flags['dry-run']) return { ...summary, dry_run: true };

        await withSafeTempDir('reels-omni-assemble', async (tmpDir) => {
          const cues = subsAbs ? parseSrtOrVtt(fs.readFileSync(subsAbs, 'utf8')) : [];
          const assPath = path.join(tmpDir, 'omni.ass');
          fs.writeFileSync(assPath, buildAss(timeline, cues), 'utf8');

          const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error'];
          for (const f of clipFiles) ffArgs.push('-i', f);
          if (voAbs) ffArgs.push('-i', voAbs);
          if (muAbs) ffArgs.push('-i', muAbs);
          const g = buildFilterGraph(plan, timeline, {
            hasAudio, hasVoice: Boolean(voAbs), hasMusic: Boolean(muAbs), firstExtraInput: clipFiles.length,
          });
          const vFilters = [...g.filters];
          const burned = appendSubtitleBurnFilter({
            assPath,
            escapeFilterPath: (p) => p.replace(/\\/g, '/').replace(/([:'\\,[\]])/g, '\\$1'),
            ffArgs,
            vFilters,
            curV: g.vOut,
            outTag: 'v_final',
            width: W,
            height: H,
            duration: timeline.duration,
            tmpDir,
          });
          const staged = path.join(tmpDir, 'omni-final.mp4');
          ffArgs.push(
            '-filter_complex', vFilters.join(';'),
            '-map', `[${burned.outTag}]`, '-map', `[${g.aOut}]`,
            '-t', timeline.duration.toFixed(3),
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
            '-movflags', '+faststart', staged,
          );
          await runCmd('ffmpeg', ffArgs, { timeoutMs: 600_000 });
          publishStagedFile(staged, absOut, { sources });
        });
        return summary;
      },
    });
  },
};
