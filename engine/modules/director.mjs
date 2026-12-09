// Reels Studio v3.1 — Cinema Director & Voice Director Module
// MIT License | Agent-as-Director (1-page Creative Brief, 5-part Cinema Prompts,
// Last-Frame Continuity Lock, 12 Cinema Styles, 7 Voice Emotion Presets + Director's Notes)

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import { ensureDirSafe, guardNotOverwriteSource, safeWriteText } from '../core/paths.mjs';
import { VIENEU_DEFAULT_VOICE, VIENEU_PRESET_VOICES, VOICE_EMOTION_PRESETS } from './speech.mjs';

export const CINEMA_STYLES = Object.freeze({
  'talking-head-pro': Object.freeze({
    id: 'talking-head-pro',
    label: 'Talking-Head Pro (Real Footage + Motion Cards)',
    category: 'footage',
    palette: { bg: '#0F172A', surface: '#1E293B', accent: '#F97316', text: '#F8FAFC' },
    typography: 'Be Vietnam Pro ExtraBold + Inter Medium',
    lighting: 'Key light 45-deg softbox, subtle rim separation, natural skin tones',
    camera_grammar: 'Medium Close-Up 50mm with rhythmic 1.0x <-> 1.12x punch-ins + word-anchored B-roll',
    pacing_sec: 3.2,
    tonal_preset: 'vlog',
    recommended_emotion: 'storyteller',
  }),
  'dan-koe-ink': Object.freeze({
    id: 'dan-koe-ink',
    label: 'Dan Koe Ink & Paper (Editorial Minimalist)',
    category: 'animation',
    palette: { bg: '#F7F4EC', surface: '#EFE9DC', accent: '#111827', text: '#141414' },
    typography: 'Newsreader / Georgia Serif + JetBrains Mono accents',
    lighting: 'Flat tactile warm paper texture with crisp ink contrast',
    camera_grammar: 'Slow deliberate vertical pan, crisp stroke draw-on reveals, generous negative space',
    pacing_sec: 4.0,
    tonal_preset: 'podcast',
    recommended_emotion: 'calm',
  }),
  'kurzgesagt-flat': Object.freeze({
    id: 'kurzgesagt-flat',
    label: 'Kurzgesagt Geometric Vector (Science Explainer)',
    category: 'animation',
    palette: { bg: '#0B1026', surface: '#172554', accent: '#38BDF8', text: '#F8FAFC' },
    typography: 'Plus Jakarta Sans ExtraBold + clean geometric labels',
    lighting: 'Luminous flat gradients, soft outer glows, deep cosmic backdrop',
    camera_grammar: 'Smooth orthographic zoom transitions linking macro diagram to micro detail',
    pacing_sec: 3.5,
    tonal_preset: 'tech',
    recommended_emotion: 'storyteller',
  }),
  'apple-keynote': Object.freeze({
    id: 'apple-keynote',
    label: 'Apple Keynote Stage (Product Launch Film)',
    category: 'motion',
    palette: { bg: '#050507', surface: '#141419', accent: '#2997FF', text: '#F5F5F7' },
    typography: 'SF Pro Display / Inter Tight Bold, tight tracking',
    lighting: 'High-contrast specular product rim light on obsidian stage',
    camera_grammar: 'Precision ease-out hero reveal, micro-dolly push, metric pause beats',
    pacing_sec: 3.0,
    tonal_preset: 'tech',
    recommended_emotion: 'dramatic',
  }),
  'paper-blueprint': Object.freeze({
    id: 'paper-blueprint',
    label: 'Paper Blueprint & Agent Architecture',
    category: 'diagram',
    palette: { bg: '#FBF9F5', surface: '#FFFFFF', accent: '#2563EB', text: '#0F172A' },
    typography: 'Plus Jakarta Sans Bold + JetBrains Mono badges',
    lighting: 'Clean drafting-desk daylight, crisp 1.5px hairlines and soft card shadows',
    camera_grammar: 'Step-by-step node graph draw-on, live token pulse along connectors',
    pacing_sec: 3.6,
    tonal_preset: 'tech',
    recommended_emotion: 'news',
  }),
  'comic-hype': Object.freeze({
    id: 'comic-hype',
    label: 'Motion Comic Hype (High-Retention Hook)',
    category: 'motion',
    palette: { bg: '#111827', surface: '#FACC15', accent: '#EF4444', text: '#FFFFFF' },
    typography: 'Impact / Anton / Be Vietnam Pro Black with thick dark stroke',
    lighting: 'Halftone pop panels, hard graphic shadows, kinetic burst highlights',
    camera_grammar: 'Whip-pan panel cuts, 12-frame impact shake, bold kinetic word pops',
    pacing_sec: 2.4,
    tonal_preset: 'promo',
    recommended_emotion: 'energetic',
  }),
  documentary: Object.freeze({
    id: 'documentary',
    label: 'Cinematic Documentary (Real-World Story)',
    category: 'cinema',
    palette: { bg: '#101418', surface: '#1D242B', accent: '#D97706', text: '#F3F4F6' },
    typography: 'Editorial Serif lower thirds + clean sans captions',
    lighting: 'Motivated natural window light, subtle 2.39:1 filmic contrast, warm highlights',
    camera_grammar: 'Handheld micro-drift 35mm, J-cut audio leads, observational B-roll inserts',
    pacing_sec: 4.2,
    tonal_preset: 'wedding',
    recommended_emotion: 'warm',
  }),
  'noir-tech': Object.freeze({
    id: 'noir-tech',
    label: 'Noir Tech / Investigative Breakdown',
    category: 'cinema',
    palette: { bg: '#09090B', surface: '#18181B', accent: '#10B981', text: '#FAFAFA' },
    typography: 'Space Grotesk Bold + JetBrains Mono telemetry',
    lighting: 'Low-key directional rim light, emerald data glow, moody shadow falloff',
    camera_grammar: 'Slow tension push-in 85mm, evidence callout freeze-frames',
    pacing_sec: 3.4,
    tonal_preset: 'tech',
    recommended_emotion: 'dramatic',
  }),
  'cyber-editorial': Object.freeze({
    id: 'cyber-editorial',
    label: 'Cyber Editorial (Modern SaaS & AI)',
    category: 'motion',
    palette: { bg: '#070B14', surface: '#111827', accent: '#22D3EE', text: '#F8FAFC' },
    typography: 'Sora / Inter Bold + crisp tabular numerals',
    lighting: 'Subtle ambient cyan edge glow on deep slate glass surfaces',
    camera_grammar: '3D perspective UI tilt, smooth cursor walkthrough, snappy spring transitions',
    pacing_sec: 3.0,
    tonal_preset: 'tech',
    recommended_emotion: 'energetic',
  }),
  'hand-drawn-sketch': Object.freeze({
    id: 'hand-drawn-sketch',
    label: 'Whiteboard / Excalidraw Hand-Drawn',
    category: 'diagram',
    palette: { bg: '#FFFDF7', surface: '#F3EFE6', accent: '#EA580C', text: '#1C1917' },
    typography: 'Handwritten Marker + legible sans body',
    lighting: 'Bright matte paper, zero glare, marker ink emphasis',
    camera_grammar: 'Progressive SVG stroke draw-on timed to spoken phrases',
    pacing_sec: 3.8,
    tonal_preset: 'podcast',
    recommended_emotion: 'warm',
  }),
  'luxury-commercial': Object.freeze({
    id: 'luxury-commercial',
    label: 'Editorial Luxury Commercial',
    category: 'cinema',
    palette: { bg: '#0C0A09', surface: '#1C1917', accent: '#D4AF37', text: '#FAFAF9' },
    typography: 'Playfair Display / Cormorant Serif + wide-tracked sans',
    lighting: 'Sculpted golden chiaroscuro, velvety shadows, macro specular glint',
    camera_grammar: 'Ultra-smooth 60fps slow-motion slider, macro detail reveal',
    pacing_sec: 4.0,
    tonal_preset: 'wedding',
    recommended_emotion: 'calm',
  }),
  'isometric-3d': Object.freeze({
    id: 'isometric-3d',
    label: 'Isometric 2.5D/3D Exploded System',
    category: 'animation',
    palette: { bg: '#0F172A', surface: '#1E293B', accent: '#818CF8', text: '#F8FAFC' },
    typography: 'Space Grotesk Bold + JetBrains Mono layer tags',
    lighting: 'Soft three-point studio illumination on tactile matte isometric blocks',
    camera_grammar: 'Orthographic isometric stack build, exploded layer lift, gentle camera drift',
    pacing_sec: 3.5,
    tonal_preset: 'tech',
    recommended_emotion: 'news',
  }),
});

const PHASE_BLUEPRINTS = Object.freeze([
  { phase: 'hook', shot_type: 'CU', lens_mm: 50, camera_motion: 'Snappy push-in 1.0x -> 1.12x in first 0.6s', sfx_cue: 'tonal-riser', voice_hint: 'Nhấn mạnh ngay 3 giây đầu, giọng dứt khoát, không chào hỏi rườm rà.' },
  { phase: 'agitation', shot_type: 'MS', lens_mm: 35, camera_motion: 'Subtle lateral drift exposing the real bottleneck', sfx_cue: 'sub-drop', voice_hint: 'Hạ nhẹ tông giọng ở chữ chỉ nỗi đau, ngắt 180ms trước sự thật.' },
  { phase: 'mechanism', shot_type: 'UI_DEMO', lens_mm: 35, camera_motion: 'Step-by-step zoom into core workflow & diagram nodes', sfx_cue: 'whoosh-melodic', voice_hint: 'Đọc rõ ràng từng bước 1-2-3, giữ nhịp đều 3.2 từ/giây.' },
  { phase: 'proof', shot_type: 'MACRO', lens_mm: 85, camera_motion: 'Locked hero framing with live metric counter reveal', sfx_cue: 'chime-ping', voice_hint: 'Nhấn rõ con số thật và bằng chứng, tránh nói phóng đại.' },
  { phase: 'payoff', shot_type: 'WS', lens_mm: 24, camera_motion: 'Pull-back reveal showing complete automated outcome', sfx_cue: 'pad-swell', voice_hint: 'Mở giọng hào hứng, cho thấy bức tranh kết quả rõ ràng.' },
  { phase: 'cta', shot_type: 'CU', lens_mm: 50, camera_motion: 'Clean lock-on end card inside 9:16 safe zone', sfx_cue: 'braam-low', voice_hint: 'Rõ ràng, dứt khoát 1 hành động duy nhất ở câu cuối.' },
]);

function splitSentences(text) {
  const cleaned = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  const raw = cleaned
    .split(/(?<=[.!?。\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return raw.length ? raw : [cleaned];
}

function countWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function buildVoiceDirection({ text, emotion = 'storyteller', voice = null }) {
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--text <text|@file> is required');
  }
  const emotionKey = String(emotion || 'storyteller').trim().toLowerCase();
  const preset = VOICE_EMOTION_PRESETS[emotionKey];
  if (!preset) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown --emotion "${emotion}" (valid: ${Object.keys(VOICE_EMOTION_PRESETS).join(', ')})`,
    );
  }

  const chosenVoice = voice || preset.recommended_voice || VIENEU_DEFAULT_VOICE;
  const sentences = splitSentences(cleanText);
  const baseWps = 3.2 * (preset.tempo || 1.0);

  let cursor = 0;
  const cues = sentences.map((sent, idx) => {
    const words = countWords(sent);
    const estDur = Number(Math.max(1.2, words / baseWps + preset.silence_p).toFixed(2));
    const start = Number(cursor.toFixed(2));
    const end = Number((cursor + estDur).toFixed(2));
    cursor = end;

    const notes = [];
    if (idx === 0) notes.push('HOOK 3s: vào thẳng ý chính, nhấn rõ động từ/con số mở đầu.');
    if (/\d+/.test(sent)) notes.push('CHỨA SỐ LIỆU: giảm nhẹ tốc độ ở con số để người xem nghe rõ.');
    if (/\?/.test(sent)) notes.push('CÂU HỎI MỞ: nâng nhẹ cao độ cuối câu rồi nghỉ 200ms.');
    if (idx === sentences.length - 1 && sentences.length > 1) {
      notes.push('CÂU KẾT / CTA: giữ vững hơi, tròn chữ, ngắt gọn.');
    }
    if (!notes.length) {
      notes.push(preset.director_notes);
    }

    return {
      index: idx + 1,
      start_sec: start,
      end_sec: end,
      est_duration_sec: estDur,
      words,
      text: sent,
      pause_after_ms: Math.round(preset.silence_p * 1000),
      director_note: notes.join(' '),
    };
  });

  const hookDuration = cues[0]?.est_duration_sec || 0;
  return {
    version: VERSION,
    emotion: preset,
    recommended_voice: chosenVoice,
    available_voices_count: VIENEU_PRESET_VOICES.length,
    total_sentences: cues.length,
    total_words: cues.reduce((acc, c) => acc + c.words, 0),
    est_total_duration_sec: Number(cursor.toFixed(2)),
    hook_3s_check: {
      hook_duration_sec: hookDuration,
      within_3s_window: hookDuration <= 3.8,
      advice: hookDuration <= 3.8
        ? 'Đạt chuẩn giữ chân 3 giây đầu.'
        : 'Câu mở đầu hơi dài (>3.8s), nên rút ngắn còn 10-14 từ để khóa người xem.',
    },
    directors_notes_summary: preset.director_notes,
    cues,
  };
}

export function buildCinemaBrief({
  topic,
  script = '',
  style = 'talking-head-pro',
  aspect = '9:16',
  durationSec = 30,
  audience = 'Người kinh doanh & nhà sáng tạo nội dung thực chiến',
  cta = 'Lưu video và áp dụng ngay hôm nay',
  emotion = null,
}) {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--topic "<subject>" is required');
  }

  const styleKey = String(style || 'talking-head-pro').trim().toLowerCase();
  const styleDef = CINEMA_STYLES[styleKey];
  if (!styleDef) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unknown --style "${style}" (valid: ${Object.keys(CINEMA_STYLES).join(', ')})`,
    );
  }

  const targetDur = Number.parseFloat(String(durationSec ?? 30));
  if (!Number.isFinite(targetDur) || targetDur < 6 || targetDur > 600) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--duration must be between 6 and 600 seconds');
  }

  const emotionKey = String(emotion || styleDef.recommended_emotion || 'storyteller').toLowerCase();
  const voicePreset = VOICE_EMOTION_PRESETS[emotionKey] || VOICE_EMOTION_PRESETS.storyteller;

  const providedSentences = splitSentences(script);
  const rawLines = providedSentences.length >= 2
    ? providedSentences
    : [
        `Đừng tốn cả buổi để làm ${cleanTopic} theo cách thủ công nữa!`,
        `90% video bị lướt qua ở giây thứ 3 vì thiếu nhịp cắt và âm thanh đồng bộ.`,
        `Đây là quy trình 3 bước giúp ${cleanTopic} chạy tự động ngay trên máy.`,
        `Giọng đọc 48kHz tự nhiên, cắt khoảng lặng sạch, B-roll khớp từng câu nói.`,
        `Toàn bộ xuất thẳng 30fps sắc nét, không watermark, âm lượng chuẩn -14 LUFS.`,
        `${cta}.`,
      ];

  const shotCount = Math.min(12, Math.max(3, rawLines.length));
  const perShotDur = Number((targetDur / shotCount).toFixed(2));
  let cursor = 0;

  const shots = [];
  for (let i = 0; i < shotCount; i++) {
    const bp = PHASE_BLUEPRINTS[Math.min(i, PHASE_BLUEPRINTS.length - 1)];
    const narration = rawLines[i] || rawLines[rawLines.length - 1];
    const start = Number(cursor.toFixed(2));
    const dur = i === shotCount - 1 ? Number(Math.max(1.5, targetDur - cursor).toFixed(2)) : perShotDur;
    const end = Number((start + dur).toFixed(2));
    cursor = end;

    const subject = bp.phase === 'hook'
      ? `Primary focal subject illustrating "${cleanTopic}" with immediate visual tension`
      : bp.phase === 'mechanism'
        ? `Clear visual breakdown / real workflow demonstration of "${cleanTopic}"`
        : bp.phase === 'proof'
          ? `Concrete evidence card, real benchmark output, and measurable result for "${cleanTopic}"`
          : `Cohesive narrative frame advancing "${narration.slice(0, 80)}"`;

    const environment = `Clean ${aspect} stage anchored in palette ${styleDef.palette.bg} / ${styleDef.palette.surface} with accent ${styleDef.palette.accent}; 0 clutter inside platform UI danger zones`;
    const cameraMotion = `${bp.shot_type} (${bp.lens_mm}mm) — ${bp.camera_motion}; ${styleDef.camera_grammar}`;
    const lightingMood = styleDef.lighting;
    const styleConsistency = `${styleDef.label}; typography ${styleDef.typography}; match color grade & subject proportions from Shot ${i === 0 ? 'S01 baseline' : `S${String(i).padStart(2, '0')} last_frame`}`;

    const assembledPrompt = [
      `[SUBJECT] ${subject}`,
      `[ENVIRONMENT] ${environment}`,
      `[CAMERA] ${cameraMotion}`,
      `[LIGHTING] ${lightingMood}`,
      `[STYLE & CONTINUITY] ${styleConsistency}`,
    ].join('\n');

    shots.push({
      shot_id: `S${String(i + 1).padStart(2, '0')}`,
      phase: bp.phase,
      start_sec: start,
      end_sec: end,
      duration_sec: dur,
      narration,
      shot_type: bp.shot_type,
      lens_mm: bp.lens_mm,
      prompt_5part: {
        subject,
        environment,
        camera_motion: cameraMotion,
        lighting_mood: lightingMood,
        style_consistency: styleConsistency,
        assembled_prompt: assembledPrompt,
      },
      continuity_lock: {
        lock_still_before_animate: true,
        anchor_from_prev_last_frame: i > 0,
        prev_shot_ref: i > 0 ? `S${String(i).padStart(2, '0')}_last_frame.png` : null,
        palette_lock: styleDef.palette,
      },
      voice_cue: {
        emotion: voicePreset.id,
        voice: voicePreset.recommended_voice,
        director_note: bp.voice_hint,
      },
      sfx_cue: bp.sfx_cue,
    });
  }

  return {
    version: VERSION,
    zero_watermark: ZERO_WATERMARK,
    zero_paywall: ZERO_PAYWALL,
    one_page_brief: {
      topic: cleanTopic,
      aspect,
      target_duration_sec: targetDur,
      audience,
      hook_3s: shots[0].narration,
      cta,
      cinema_style: styleDef,
      voice_direction: {
        provider: 'vieneu',
        voice: voicePreset.recommended_voice,
        emotion: voicePreset.id,
        sample_rate: 48000,
        director_notes: voicePreset.director_notes,
      },
      audio_spec: {
        target_lufs: -14,
        true_peak_db: -1.0,
        tonal_sfx_preset: styleDef.tonal_preset,
        tonal_weights: { waveform: 0.8, visual: 0.2 },
      },
      production_rules: [
        'Khóa khung hình tĩnh (keyframe still) đạt duyệt mắt trước khi animate/render video.',
        'Nối last_frame từ shot trước làm neo ánh sáng & bố cục cho shot sau (continuity lock).',
        'Giữ toàn bộ chữ/hook/CTA trong safe-zone (tránh top/bottom/right UI overlay).',
        'Thuyết minh tiếng Việt dùng VieNeu-TTS v3 Turbo 48kHz cục bộ, tuyệt đối không gắn watermark.',
        'Kiểm tra Caption Guard + QC -14 LUFS + soi mắt contact-sheet trước khi bàn giao.',
      ],
    },
    shots_count: shots.length,
    shots,
  };
}

function renderBriefMarkdown(brief) {
  const b = brief.one_page_brief;
  const lines = [
    `# Cinema Director Brief — ${b.topic}`,
    '',
    `- **Phong cách:** ${b.cinema_style.label} (\`${b.cinema_style.id}\`)`,
    `- **Khung hình & Thời lượng:** \`${b.aspect}\` · \`${b.target_duration_sec}s\` · \`${brief.shots_count} shots\``,
    `- **Đối tượng xem:** ${b.audience}`,
    `- **Hook 3 giây đầu:** "${b.hook_3s}"`,
    `- **CTA cuối clip:** "${b.cta}"`,
    `- **Voice Director:** VieNeu-TTS v3 Turbo 48kHz · Giọng \`${b.voice_direction.voice}\` · Cảm xúc \`${b.voice_direction.emotion}\``,
    `- **Ghi chú giọng đọc:** ${b.voice_direction.director_notes}`,
    `- **Âm thanh:** Tonal Auto-SFX 80/20 (\`${b.audio_spec.tonal_sfx_preset}\`) · Loudness \`${b.audio_spec.target_lufs} LUFS\``,
    `- **Bảng màu khóa:** BG \`${b.cinema_style.palette.bg}\` · Surface \`${b.cinema_style.palette.surface}\` · Accent \`${b.cinema_style.palette.accent}\` · Text \`${b.cinema_style.palette.text}\``,
    '',
    '## Quy tắc khóa điện ảnh (Director Gate)',
    ...b.production_rules.map((r, i) => `${i + 1}. ${r}`),
    '',
    '## Shotlist & Prompt 5 Phần',
    '',
  ];

  for (const s of brief.shots) {
    lines.push(`### ${s.shot_id} · ${s.phase.toUpperCase()} (${s.start_sec}s – ${s.end_sec}s · ${s.shot_type} ${s.lens_mm}mm)`);
    lines.push(`- **Lời thoại:** ${s.narration}`);
    lines.push(`- **Voice Cue:** ${s.voice_cue.director_note}`);
    lines.push(`- **SFX Cue:** \`${s.sfx_cue}\` · **Continuity:** ${s.continuity_lock.anchor_from_prev_last_frame ? `Neo từ \`${s.continuity_lock.prev_shot_ref}\`` : 'Shot gốc mở màn (khóa still trước khi animate)'}`);
    lines.push('```text');
    lines.push(s.prompt_5part.assembled_prompt);
    lines.push('```');
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

export default {
  name: 'director',
  version: '3.1.0',
  provides: ['director'],
  needs: ['speech'],

  register(api) {
    api.registerService('director', {
      CINEMA_STYLES,
      buildCinemaBrief,
      buildVoiceDirection,
      renderBriefMarkdown,
    });

    api.registerCommand({
      name: 'director',
      summary: 'Cinema Director: 1-page Creative Brief, 5-part Cinema Prompts, continuity lock & 12 styles',
      usage: 'reels-studio director <styles | brief --topic "..." [--script text|@file] [--style talking-head-pro] [--aspect 9:16] [--duration 30] [--out <dir>]>',
      async run({ args, flags }) {
        const sub = String(args[0] || 'styles').toLowerCase();
        if (sub === 'styles' || sub === 'ls') {
          const list = Object.values(CINEMA_STYLES);
          return {
            action: 'styles',
            styles_count: list.length,
            styles: list,
          };
        }

        if (sub === 'brief') {
          const sources = [];
          let scriptText = flags.script ? String(flags.script) : '';
          if (scriptText.startsWith('@')) {
            const sp = path.resolve(scriptText.slice(1));
            if (!fs.existsSync(sp) || !fs.statSync(sp).isFile()) {
              throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Script file not found: ${scriptText.slice(1)}`);
            }
            sources.push(sp);
            scriptText = fs.readFileSync(sp, 'utf8');
          }

          const brief = buildCinemaBrief({
            topic: flags.topic || args[1] || '',
            script: scriptText,
            style: flags.style || 'talking-head-pro',
            aspect: flags.aspect || '9:16',
            durationSec: flags.duration ?? 30,
            audience: flags.audience || 'Người kinh doanh & nhà sáng tạo nội dung thực chiến',
            cta: flags.cta || 'Lưu video và áp dụng ngay hôm nay',
            emotion: flags.emotion || null,
          });

          let outJson = null;
          let outMd = null;
          if (flags.out) {
            const outDir = path.resolve(String(flags.out));
            ensureDirSafe(outDir);
            outJson = guardNotOverwriteSource(path.join(outDir, 'director-brief.json'), sources);
            outMd = guardNotOverwriteSource(path.join(outDir, 'DIRECTOR-BRIEF.md'), sources);
            safeWriteText(outJson, `${JSON.stringify(brief, null, 2)}\n`, { rootDir: outDir, sources });
            safeWriteText(outMd, renderBriefMarkdown(brief), { rootDir: outDir, sources });
          }

          return {
            action: 'brief',
            out_json: outJson,
            out_markdown: outMd,
            ...brief,
          };
        }

        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Unknown director subcommand: "${sub}" (valid: styles, brief)`,
        );
      },
    });

    api.registerCommand({
      name: 'voice-direct',
      summary: 'Voice Director: 7 emotion presets + per-sentence DIRECTOR NOTES + optional 48kHz VieNeu-TTS synth',
      usage: 'reels-studio voice-direct --text <text|@file> [--emotion storyteller|energetic|news|calm|dramatic|warm|urgent] [--voice <name>] [--ref-audio <wav>] [--synth --out <file.wav>]',
      async run({ flags, run }) {
        const sources = [];
        let rawText = flags.text ? String(flags.text) : '';
        if (flags.ls || flags['list-presets']) {
          return {
            presets_count: Object.keys(VOICE_EMOTION_PRESETS).length,
            presets: Object.values(VOICE_EMOTION_PRESETS),
            default_voice: VIENEU_DEFAULT_VOICE,
          };
        }
        if (rawText.startsWith('@')) {
          const sp = path.resolve(rawText.slice(1));
          if (!fs.existsSync(sp) || !fs.statSync(sp).isFile()) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Script file not found: ${rawText.slice(1)}`);
          }
          sources.push(sp);
          rawText = fs.readFileSync(sp, 'utf8');
        }

        const direction = buildVoiceDirection({
          text: rawText,
          emotion: flags.emotion || 'storyteller',
          voice: flags.voice ? String(flags.voice) : null,
        });

        let synthesis = null;
        let notesPath = null;
        if (flags.synth || flags.out) {
          const outArg = flags.out ? String(flags.out) : '';
          if (!outArg) {
            throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out <file.wav|mp3> is required when using --synth');
          }
          const absOut = path.resolve(outArg);
          const ttsFlags = {
            text: rawText,
            out: absOut,
            provider: flags.provider || 'auto',
            emotion: direction.emotion.id,
            voice: direction.recommended_voice,
          };
          if (flags['ref-audio']) ttsFlags['ref-audio'] = String(flags['ref-audio']);
          if (flags.mode) ttsFlags.mode = String(flags.mode);
          synthesis = await run('tts', [], ttsFlags);

          const baseNoExt = absOut.replace(/\.(mp3|wav)$/i, '');
          notesPath = guardNotOverwriteSource(`${baseNoExt}.director-notes.json`, [...sources, absOut]);
          safeWriteText(notesPath, `${JSON.stringify(direction, null, 2)}\n`, { sources: [...sources, absOut] });
        }

        return {
          ...direction,
          notes_file: notesPath,
          synthesis,
        };
      },
    });

    api.registerMcpTool({
      name: 'reels_director_styles',
      description: 'List all 12 Cinema Director styles with palettes, lighting, camera grammar and voice presets.',
      inputSchema: { type: 'object', properties: {} },
      async handler() {
        return api.kernel.runCommand('director', ['styles'], {});
      },
    });

    api.registerMcpTool({
      name: 'reels_director_brief',
      description: 'Generate a 1-page Cinema Director Creative Brief + 5-part shot prompts + last-frame continuity lock.',
      inputSchema: {
        type: 'object',
        required: ['topic'],
        properties: {
          topic: { type: 'string' },
          script: { type: 'string' },
          style: { type: 'string' },
          aspect: { type: 'string' },
          duration: { type: 'number' },
          audience: { type: 'string' },
          cta: { type: 'string' },
          out: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('director', ['brief'], args || {});
      },
    });

    api.registerMcpTool({
      name: 'reels_voice_direct',
      description: 'Generate Voice Director emotion cues, per-sentence DIRECTOR NOTES, and optionally synthesize 48kHz VieNeu-TTS audio.',
      inputSchema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          emotion: { type: 'string' },
          voice: { type: 'string' },
          'ref-audio': { type: 'string' },
          synth: { type: 'boolean' },
          out: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('voice-direct', [], args || {});
      },
    });
  },
};
