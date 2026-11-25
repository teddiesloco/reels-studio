// Reels Studio v2.1 — Concepts & 1-Command Auto-Edit Module (8 Viral Concepts + 0-Key Automated Pipeline)

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { VERSION, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishTransaction,
  withSafeTempDir,
} from '../core/paths.mjs';
import { buildSrtFromSegments } from './speech.mjs';
import { probeMedia } from './video.mjs';

const ASPECT_DIMS = Object.freeze({
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
});

const VIDEO_EXT_RE = /\.(mp4|mov|mkv|webm|avi)$/i;
const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp|bmp)$/i;

export const VIRAL_CONCEPTS = Object.freeze([
  {
    id: 'podcast-2face',
    title: 'Podcast 2-Face Split',
    default_aspect: '9:16',
    target_duration_sec: 30,
    recommended_bpm: 108,
    subtitle_style: 'hormozi',
    primary_kpi: 'watch_time',
    summary: '9:16 dual-speaker top/bottom split, center-seam karaoke subs, top hook banner',
  },
  {
    id: 'text-reel-6s',
    title: '6-Second Kinetic Text Reel',
    default_aspect: '9:16',
    target_duration_sec: 7,
    recommended_bpm: 122,
    subtitle_style: 'clean',
    primary_kpi: 'sends_per_reach',
    summary: '6–8s faceless kinetic text reel (<= 25 words top-half safe area, -14 LUFS beat, mute-readable)',
  },
  {
    id: 'dictionary-series',
    title: 'Dictionary Recurring Series',
    default_aspect: '9:16',
    target_duration_sec: 12,
    recommended_bpm: 114,
    subtitle_style: 'editorial',
    primary_kpi: 'sends_per_reach',
    summary: 'Numbered recurring series ("Từ điển #01" format, bold word card + punchline built for DM sends)',
  },
  {
    id: 'receipt-story',
    title: 'Animated Receipt Comparison',
    default_aspect: '9:16',
    target_duration_sec: 15,
    recommended_bpm: 116,
    subtitle_style: 'editorial',
    primary_kpi: 'sends_per_reach',
    summary: 'Animated itemized receipt / before-vs-after comparison HTML scene',
  },
  {
    id: 'three-levels',
    title: '3-Levels Escalation',
    default_aspect: '9:16',
    target_duration_sec: 20,
    recommended_bpm: 118,
    subtitle_style: 'hormozi',
    primary_kpi: 'watch_time',
    summary: '3-tier side-by-side / escalating comparison (Level 1 -> Level 2 -> Level 3 payoff)',
  },
  {
    id: 'tiny-text-zoom',
    title: 'Tiny Text Curiosity Zoom',
    default_aspect: '9:16',
    target_duration_sec: 8,
    recommended_bpm: 120,
    subtitle_style: 'clean',
    primary_kpi: 'sends_per_reach',
    summary: 'Progressive zoom reveal from tiny curiosity hook text to full punchline',
  },
  {
    id: 'motion-comic',
    title: 'Motion Comic Cuts',
    default_aspect: '9:16',
    target_duration_sec: 18,
    recommended_bpm: 124,
    subtitle_style: 'hormozi',
    primary_kpi: 'watch_time',
    summary: 'High-energy 9:16 comic panel cuts with strong pan/zoom, bold captions & whoosh/boom beat SFX',
  },
  {
    id: 'illustrated-explainer',
    title: 'Illustrated Story Explainer',
    default_aspect: '9:16',
    target_duration_sec: 24,
    recommended_bpm: 112,
    subtitle_style: 'karaoke',
    primary_kpi: 'watch_time',
    summary: 'Multi-scene B-roll/illustrated story with narration, offline DSP music ducking & Hormozi/Karaoke subs',
  },
]);

const CONCEPT_MAP = new Map(VIRAL_CONCEPTS.map((c) => [c.id, c]));

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildConceptCopy(concept, topic, episode, lang) {
  const isVi = lang === 'vi';
  const epTag = `#${String(episode).padStart(2, '0')}`;

  if (concept.id === 'text-reel-6s') {
    const line = isVi
      ? `${topic}: Làm gọn trong 1 lệnh thay vì tốn 3 giờ mỗi tối.`
      : `${topic}: Ship in one command instead of wasting three hours every night.`;
    return {
      headline: line,
      segments: [
        { id: 1, start: 0.2, end: 3.4, text: isVi ? `${topic} không cần phức tạp.` : `${topic} does not need complexity.` },
        { id: 2, start: 3.4, end: 6.8, text: isVi ? '1 lệnh gọn, xuất chuẩn -14 LUFS.' : 'One clean command, -14 LUFS ready.' },
      ],
    };
  }

  if (concept.id === 'dictionary-series') {
    return {
      headline: isVi ? `Từ điển ${epTag}: ${topic}` : `Dictionary ${epTag}: ${topic}`,
      segments: [
        { id: 1, start: 0.2, end: 3.5, text: isVi ? `Từ điển ${epTag}: ${topic}.` : `Dictionary ${epTag}: ${topic}.` },
        { id: 2, start: 3.5, end: 8.0, text: isVi ? 'Danh từ: thứ ai cũng hứa làm nhưng hay trì hoãn.' : 'Noun: the thing everyone plans but keeps postponing.' },
        { id: 3, start: 8.0, end: 11.8, text: isVi ? 'Gửi ngay cho người bạn nghĩ tới đầu tiên.' : 'Send this to the first friend who came to mind.' },
      ],
    };
  }

  if (concept.id === 'receipt-story') {
    return {
      headline: isVi ? `Hóa đơn thật của ${topic}` : `The real receipt for ${topic}`,
      segments: [
        { id: 1, start: 0.2, end: 4.5, text: isVi ? `Hóa đơn chi phí cũ cho ${topic}: 4 giờ thủ công.` : `Old cost of ${topic}: 4 manual hours.` },
        { id: 2, start: 4.5, end: 10.0, text: isVi ? 'Chi phí mới: 1 lệnh tự động, 0 đồng API.' : 'New cost: 1 automated command, $0 API.' },
        { id: 3, start: 10.0, end: 14.5, text: isVi ? 'Tổng tiết kiệm: 16 giờ mỗi tuần.' : 'Total saved: 16 hours every week.' },
      ],
    };
  }

  if (concept.id === 'three-levels') {
    return {
      headline: isVi ? `3 Cấp độ của ${topic}` : `3 Levels of ${topic}`,
      segments: [
        { id: 1, start: 0.2, end: 6.0, text: isVi ? `Cấp 1: Làm tay từng bước với ${topic}.` : `Level 1: Doing ${topic} manually step by step.` },
        { id: 2, start: 6.0, end: 13.0, text: isVi ? 'Cấp 2: Ghép mẫu có sẵn, giảm nửa thời gian.' : 'Level 2: Reusable templates cutting time in half.' },
        { id: 3, start: 13.0, end: 19.5, text: isVi ? 'Cấp 3: Tự động hóa hoàn toàn, kiểm QC 1 chạm.' : 'Level 3: Full automation with one-touch QC.' },
      ],
    };
  }

  if (concept.id === 'tiny-text-zoom') {
    return {
      headline: isVi ? `Đọc kỹ dòng nhỏ về ${topic}...` : `Read the tiny line about ${topic}...`,
      segments: [
        { id: 1, start: 0.2, end: 4.0, text: isVi ? `Bí mật nhỏ ít ai để ý về ${topic}...` : `Tiny secret almost everyone misses in ${topic}...` },
        { id: 2, start: 4.0, end: 7.8, text: isVi ? 'Làm đều 15 phút mỗi ngày thắng mọi cơn hứng.' : '15 consistent minutes daily beats random bursts.' },
      ],
    };
  }

  return {
    headline: isVi ? `${topic} (${epTag})` : `${topic} (${epTag})`,
    segments: [
      { id: 1, start: 0.2, end: 4.5, text: isVi ? `Vì sao ${topic} đang đổi hoàn toàn cuộc chơi?` : `Why is ${topic} changing everything right now?` },
      { id: 2, start: 4.5, end: 11.0, text: isVi ? `Bước quan trọng nhất là dựng quy trình gọn cho ${topic}.` : `The key step is building a tight repeatable flow for ${topic}.` },
      { id: 3, start: 11.0, end: 17.5, text: isVi ? 'Lưu lại và gửi cho đồng đội cần xem ngay.' : 'Save this and send it to a teammate who needs it.' },
    ],
  };
}

function buildConceptHtml(concept, { topic, episode, dims, headline, lang }) {
  const isVi = lang === 'vi';
  const epTag = `#${String(episode).padStart(2, '0')}`;
  const safeTitle = escapeHtml(headline);
  const safeTopic = escapeHtml(topic);

  let bodyInner;
  if (concept.id === 'receipt-story') {
    bodyInner = `
      <div class="receipt">
        <div class="kicker">${isVi ? 'HÓA ĐƠN THỰC TẾ' : 'REALITY RECEIPT'} · ${epTag}</div>
        <h1>${safeTitle}</h1>
        <div class="row"><span>${isVi ? 'Dựng thủ công' : 'Manual editing'}</span><strong>4.0h</strong></div>
        <div class="row"><span>${isVi ? 'Cân âm thanh tay' : 'Manual loudness'}</span><strong>0.8h</strong></div>
        <div class="row accent"><span>Reels Studio auto-edit</span><strong>0.1h · $0</strong></div>
      </div>`;
  } else if (concept.id === 'dictionary-series') {
    bodyInner = `
      <div class="card dict">
        <div class="kicker">${isVi ? 'TỪ ĐIỂN' : 'DICTIONARY'} ${epTag}</div>
        <h1>${safeTopic}</h1>
        <p class="phonetic">/riːlz ˈstjuːdiəʊ/ · ${isVi ? 'danh từ' : 'noun'}</p>
        <p class="def">${safeTitle}</p>
      </div>`;
  } else if (concept.id === 'three-levels') {
    bodyInner = `
      <div class="card levels">
        <div class="kicker">${safeTitle}</div>
        <div class="tier t1"><strong>LV 1</strong><span>${isVi ? 'Thủ công chậm' : 'Slow manual'}</span></div>
        <div class="tier t2"><strong>LV 2</strong><span>${isVi ? 'Template bán tự động' : 'Template workflow'}</span></div>
        <div class="tier t3"><strong>LV 3</strong><span>${isVi ? '1 lệnh tự động + QC' : '1-command auto + QC'}</span></div>
      </div>`;
  } else if (concept.id === 'tiny-text-zoom') {
    bodyInner = `
      <div class="card tiny-zoom">
        <div class="kicker">${epTag}</div>
        <h1 class="zoom-text">${safeTitle}</h1>
      </div>`;
  } else {
    bodyInner = `
      <div class="card">
        <div class="kicker">${escapeHtml(concept.id.toUpperCase())} · ${epTag}</div>
        <h1>${safeTitle}</h1>
        <p class="sub">${safeTopic}</p>
      </div>`;
  }

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${dims.width},height=${dims.height}" />
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: ${dims.width}px; height: ${dims.height}px; background: #0b1220; color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; overflow: hidden; }
    /* Strict 9:16 UI safe-zone margins scaled cleanly */
    .safe { position: absolute; top: ${Math.round(dims.height * 0.11)}px; left: ${Math.round(dims.width * 0.04)}px; right: ${Math.round(dims.width * 0.15)}px; bottom: ${Math.round(dims.height * 0.21)}px; display: flex; align-items: center; justify-content: center; }
    .card, .receipt { width: 100%; background: rgba(17, 24, 39, 0.94); border: 2px solid #38bdf8; border-radius: 28px; padding: 48px; }
    .receipt { background: #f8fafc; color: #0f172a; border-color: #0f172a; font-family: ui-monospace, SFMono-Regular, monospace; }
    .kicker { font-size: 26px; letter-spacing: 0.14em; text-transform: uppercase; color: #38bdf8; margin-bottom: 18px; font-weight: 700; }
    .receipt .kicker { color: #0284c7; }
    h1 { font-size: 62px; line-height: 1.15; font-weight: 800; margin-bottom: 20px; }
    .phonetic { font-size: 28px; color: #94a3b8; margin-bottom: 22px; }
    .def, .sub { font-size: 36px; line-height: 1.35; color: #e2e8f0; }
    .row { display: flex; justify-content: space-between; font-size: 34px; padding: 18px 0; border-bottom: 2px dashed #cbd5e1; }
    .row.accent { color: #0f766e; border-bottom: none; font-weight: 800; }
    .tier { display: flex; gap: 22px; align-items: center; padding: 24px; border-radius: 18px; margin-top: 16px; font-size: 34px; background: #1e293b; }
    .tier.t3 { background: #0f766e; color: #ecfeff; }
    .zoom-text { animation: tinyZoom 3.5s cubic-bezier(0.22, 1, 0.36, 1) forwards; transform-origin: center; }
    @keyframes tinyZoom { from { transform: scale(0.32); opacity: 0.7; } to { transform: scale(1); opacity: 1; } }
  </style>
</head>
<body>
  <div class="safe">${bodyInner}</div>
</body>
</html>
`;
}

function collectInputMedia(inputPath) {
  const absIn = path.resolve(inputPath);
  if (!fs.existsSync(absIn)) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Input path not found: ${inputPath}`);
  }
  const st = fs.statSync(absIn);
  if (st.isFile()) {
    if (!VIDEO_EXT_RE.test(absIn) && !IMAGE_EXT_RE.test(absIn)) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Unsupported media file type: ${path.basename(absIn)}`);
    }
    return [{ path: absIn, kind: VIDEO_EXT_RE.test(absIn) ? 'video' : 'image' }];
  }
  if (st.isDirectory()) {
    const entries = fs
      .readdirSync(absIn, { withFileTypes: true })
      .filter((d) => d.isFile() && (VIDEO_EXT_RE.test(d.name) || IMAGE_EXT_RE.test(d.name)))
      .map((d) => {
        const full = path.join(absIn, d.name);
        return { path: full, kind: VIDEO_EXT_RE.test(d.name) ? 'video' : 'image' };
      })
      .sort((a, b) => a.path.localeCompare(b.path));
    if (entries.length === 0) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `No video or image files found in "${inputPath}"`);
    }
    return entries;
  }
  throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Invalid input path: ${inputPath}`);
}

export default {
  name: 'concepts',
  version: '2.1.0',
  provides: ['concepts'],
  needs: ['video', 'quality', 'scenes'],

  register(api) {
    api.registerService('concepts', { VIRAL_CONCEPTS, CONCEPT_MAP });

    api.registerCommand({
      name: 'concept',
      summary: 'List 8 proven viral video concepts or scaffold a ready-to-render concept workspace',
      usage: 'reels-studio concept [ls | scaffold <name> --topic "<text>" --out <dir> [--episode 1] [--aspect 9:16|16:9|1:1] [--lang vi|en]]',
      async run({ args, flags }) {
        const action = args[0] || 'ls';

        if (action === 'ls') {
          return {
            action: 'ls',
            count: VIRAL_CONCEPTS.length,
            concepts: VIRAL_CONCEPTS,
          };
        }

        if (action === 'scaffold') {
          const name = String(args[1] || flags.concept || '').trim();
          const concept = CONCEPT_MAP.get(name);
          if (!concept) {
            throw new ReelsStudioError(
              ERROR_CODES.INPUT_INVALID,
              `Unknown concept "${name}" (valid: ${VIRAL_CONCEPTS.map((c) => c.id).join(', ')})`,
            );
          }

          const topic = String(flags.topic || '').trim();
          const outArg = flags.out ? String(flags.out) : '';
          if (!topic) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--topic "<text>" is required');
          if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <dir> is required');

          const episode = Number.parseInt(String(flags.episode ?? '1'), 10);
          if (!Number.isFinite(episode) || episode < 1) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--episode must be a positive integer');
          }
          const aspect = String(flags.aspect || concept.default_aspect || '9:16');
          const dims = ASPECT_DIMS[aspect];
          if (!dims) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --aspect "${aspect}"`);
          }
          const lang = String(flags.lang || 'vi').toLowerCase();
          if (lang !== 'vi' && lang !== 'en') {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--lang must be "vi" or "en"');
          }

          const outDir = ensureDirSafe(outArg);
          const copy = buildConceptCopy(concept, topic, episode, lang);
          const scriptText = `${copy.segments.map((s) => s.text).join('\n')}\n`;
          const srtText = buildSrtFromSegments(copy.segments);
          const htmlText = buildConceptHtml(concept, { topic, episode, dims, headline: copy.headline, lang });

          const brief = {
            version: VERSION,
            concept: concept.id,
            title: concept.title,
            topic,
            episode,
            aspect,
            width: dims.width,
            height: dims.height,
            language: lang,
            primary_kpi: concept.primary_kpi,
            recommended_bpm: concept.recommended_bpm,
            subtitle_style: concept.subtitle_style,
            target_duration_sec: concept.target_duration_sec,
            headline: copy.headline,
            zero_watermark: ZERO_WATERMARK,
          };

          const mixTemplate = {
            voice: { path: './voiceover.wav', gain_db: 0 },
            music: { path: './bed.wav', gain_db: -12 },
            cues: [{ path: './whoosh.wav', at: 0.2, gain_db: -4 }],
            duration: concept.target_duration_sec,
            fade_out: 0.4,
          };

          const timelineTemplate = {
            aspect,
            fps: 30,
            watermark: false,
            title: copy.headline,
            clips: [{ src: './scene.png', duration: concept.target_duration_sec, ken_burns: true }],
            music: { src: './bed.wav', gain_db: -12 },
            subtitles: { src: './subtitles.srt', style: concept.subtitle_style, position: 'bottom_safe' },
          };

          const fileSpecs = [
            { name: 'brief.json', content: `${JSON.stringify(brief, null, 2)}\n` },
            { name: 'script.txt', content: scriptText },
            { name: 'subtitles.srt', content: srtText },
            { name: 'scene.html', content: htmlText },
            { name: 'mix-template.json', content: `${JSON.stringify(mixTemplate, null, 2)}\n` },
            { name: 'timeline-template.json', content: `${JSON.stringify(timelineTemplate, null, 2)}\n` },
          ];

          const dests = fileSpecs.map((f) => ensureContainedNonSymlink(f.name, outDir));
          for (const d of dests) {
            guardNotOverwriteSource(d, []);
          }

          await withSafeTempDir('reels-studio-concept', async (tmpDir) => {
            const tx = fileSpecs.map((f, idx) => {
              const staged = path.join(tmpDir, f.name);
              fs.writeFileSync(staged, f.content, 'utf8');
              return { stagedPath: staged, destPath: dests[idx], rootDir: outDir, sources: [] };
            });
            publishTransaction(tx);
          });

          return {
            action: 'scaffold',
            concept: concept.id,
            out: outDir,
            aspect,
            lang,
            episode,
            files: dests,
          };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown concept subcommand: "${action}" (use ls or scaffold)`,
        );
      },
    });

    api.registerCommand({
      name: 'auto-edit',
      summary: '1-command 0-key automated edit: offline DSP bed/SFX, compose/podcast split, -14 LUFS deliver, QC & optional CapCut export',
      usage: 'reels-studio auto-edit <input_dir_or_file> --out <dir> [--concept illustrated-explainer|podcast-2face|...] [--title "<hook>"] [--subs <srt>] [--bpm 116] [--duration 12] [--aspect 9:16|16:9|1:1] [--capcut]',
      async run({ kernel, args, flags }) {
        const inputArg = args[0];
        const outArg = flags.out ? String(flags.out) : '';
        if (!inputArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Input file or folder is required');
        if (!outArg) throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <dir> is required');

        const conceptId = String(flags.concept || 'illustrated-explainer');
        const concept = CONCEPT_MAP.get(conceptId);
        if (!concept) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Unknown --concept "${conceptId}" (valid: ${VIRAL_CONCEPTS.map((c) => c.id).join(', ')})`,
          );
        }

        const aspect = String(flags.aspect || concept.default_aspect || '9:16');
        const dims = ASPECT_DIMS[aspect];
        if (!dims) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unsupported --aspect "${aspect}"`);
        }

        const bpm = Number.parseFloat(String(flags.bpm ?? concept.recommended_bpm ?? 116));
        if (!Number.isFinite(bpm) || bpm < 60 || bpm > 200) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--bpm must be between 60 and 200');
        }

        const targetDuration = Number.parseFloat(String(flags.duration ?? '12'));
        if (!Number.isFinite(targetDuration) || targetDuration < 1 || targetDuration > 300) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--duration must be between 1 and 300 seconds');
        }

        const mediaItems = collectInputMedia(inputArg);
        const sources = mediaItems.map((m) => m.path);

        let subsPath = null;
        if (flags.subs) {
          subsPath = path.resolve(String(flags.subs));
          if (!fs.existsSync(subsPath) || !fs.statSync(subsPath).isFile()) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Subtitle file not found: ${flags.subs}`);
          }
          sources.push(subsPath);
        }

        const title = flags.title ? String(flags.title) : '';
        const outDir = ensureDirSafe(outArg);
        const audioDir = ensureDirSafe(path.join(outDir, 'audio'), outDir);

        const bedWav = guardNotOverwriteSource(ensureContainedNonSymlink(path.join('audio', 'bed.wav'), outDir), sources);
        const whooshWav = guardNotOverwriteSource(ensureContainedNonSymlink(path.join('audio', 'whoosh.wav'), outDir), sources);
        const popWav = guardNotOverwriteSource(ensureContainedNonSymlink(path.join('audio', 'pop.wav'), outDir), sources);
        const timelinePath = guardNotOverwriteSource(ensureContainedNonSymlink('timeline.json', outDir), sources);
        const cutMp4 = guardNotOverwriteSource(ensureContainedNonSymlink('cut.mp4', outDir), sources);
        const finalMp4 = guardNotOverwriteSource(ensureContainedNonSymlink('final.mp4', outDir), sources);
        const sheetJpg = guardNotOverwriteSource(ensureContainedNonSymlink('contact-sheet.jpg', outDir), sources);

        // 1. Offline DSP audio generation (0 API keys)
        const seed = `${concept.id}-${title || 'auto'}-${bpm}`;
        const bedRes = await kernel.runCommand('synth', ['bed'], {
          out: bedWav,
          duration: String(targetDuration),
          bpm: String(bpm),
          seed,
          key: 'Am',
        });
        const whooshRes = await kernel.runCommand('synth', ['sfx'], {
          name: 'whoosh',
          out: whooshWav,
          duration: '0.5',
        });
        const popRes = await kernel.runCommand('synth', ['sfx'], {
          name: 'pop',
          out: popWav,
          duration: '0.35',
        });

        let renderRes;
        let timelineObj;

        // 2. Render via split-podcast (podcast-2face on video) OR auto-paced compose
        if (concept.id === 'podcast-2face' && mediaItems[0].kind === 'video') {
          const primaryVid = mediaItems[0].path;
          const info = await probeMedia(primaryVid);
          const sliceEnd = Math.min(targetDuration, Math.max(1, info.videoDuration || targetDuration));

          const podFlags = {
            out: cutMp4,
            start: '0',
            end: sliceEnd.toFixed(3),
            layout: 'split-2face',
            style: concept.subtitle_style,
          };
          if (subsPath) podFlags.subs = subsPath;
          if (title) podFlags.title = title;

          renderRes = await kernel.runCommand('split-podcast', [primaryVid], podFlags);

          timelineObj = {
            aspect: '9:16',
            fps: 30,
            watermark: false,
            title,
            clips: [{ src: primaryVid, start: 0, duration: Number(sliceEnd.toFixed(3)), ken_burns: false }],
            music: { src: bedWav, gain_db: -16 },
            ...(subsPath ? { subtitles: { src: subsPath, style: concept.subtitle_style, position: 'center_seam' } } : {}),
          };
          await withSafeTempDir('reels-studio-tl', async (tmpDir) => {
            const staged = path.join(tmpDir, 'timeline.json');
            fs.writeFileSync(staged, `${JSON.stringify(timelineObj, null, 2)}\n`, 'utf8');
            publishTransaction([{ stagedPath: staged, destPath: timelinePath, rootDir: outDir, sources }]);
          });
        } else {
          const perClip = Number((targetDuration / mediaItems.length).toFixed(3));
          const clips = [];
          for (const item of mediaItems) {
            if (item.kind === 'image') {
              clips.push({ src: item.path, duration: Math.max(1, perClip), ken_burns: true });
            } else {
              const info = await probeMedia(item.path);
              const segDur = Math.min(Math.max(0.8, perClip), Math.max(0.8, info.videoDuration || perClip));
              clips.push({ src: item.path, start: 0, duration: Number(segDur.toFixed(3)), ken_burns: false });
            }
          }

          timelineObj = {
            aspect,
            fps: 30,
            watermark: false,
            title,
            clips,
            music: { src: bedWav, gain_db: -12 },
            ...(subsPath ? { subtitles: { src: subsPath, style: concept.subtitle_style, position: 'bottom_safe' } } : {}),
          };

          await withSafeTempDir('reels-studio-tl', async (tmpDir) => {
            const staged = path.join(tmpDir, 'timeline.json');
            fs.writeFileSync(staged, `${JSON.stringify(timelineObj, null, 2)}\n`, 'utf8');
            publishTransaction([{ stagedPath: staged, destPath: timelinePath, rootDir: outDir, sources }]);
          });

          renderRes = await kernel.runCommand('compose', [], {
            plan: timelinePath,
            out: cutMp4,
            aspect,
          });
        }

        // 3. Deliver final 2-pass -14 LUFS MP4 + 12-frame contact sheet
        const deliverRes = await kernel.runCommand('deliver', [cutMp4], {
          out: finalMp4,
          'contact-sheet': sheetJpg,
          lufs: '-14',
        });

        // 4. Read-only deep QC check
        const qcRes = await kernel.runCommand('check', [finalMp4], {
          size: `${dims.width}x${dims.height}`,
          fps: '30',
          lufs: '-14',
        });

        // 5. Optional CapCut Desktop draft export
        let capcutDraft = null;
        if (flags.capcut) {
          const capcutDir = ensureContainedNonSymlink('capcut-draft', outDir);
          capcutDraft = await kernel.runCommand('capcut', ['export'], {
            plan: timelinePath,
            out: capcutDir,
            name: title || `ReelsStudio-${concept.id}`,
            aspect,
          });
        }

        return {
          concept: concept.id,
          aspect,
          inputs_count: mediaItems.length,
          out: outDir,
          timeline: timelinePath,
          audio: {
            dir: audioDir,
            bed: bedRes.out,
            bed_grid: bedRes.grid,
            sfx: [whooshRes.out, popRes.out],
          },
          cut: renderRes.out,
          delivered: deliverRes.out,
          contact_sheet: deliverRes.contact_sheet,
          provenance: deliverRes.provenance,
          qc: {
            verdict: qcRes.verdict,
            metrics: qcRes.metrics,
            findings: qcRes.findings,
          },
          capcut_draft: capcutDraft,
          watermark: false,
        };
      },
    });
  },
};
