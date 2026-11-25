// Reels Studio v2.2 — Script QA Module: Vietnamese & English Short-Form Script Validator

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';

const LONG_SENTENCE_WORD_LIMIT = 18;

const FILLER_PHRASES = Object.freeze([
  // Vietnamese verbal fillers
  'thực ra thì',
  'thật ra thì',
  'nói chung là',
  'cơ bản là',
  'kiểu như',
  'kiểu là',
  'ấy mà',
  'thì là',
  'ừm',
  'ờm',
  'ờ',
  'à',
  // English verbal fillers
  'you know',
  'kind of',
  'sort of',
  'basically',
  'literally',
  'actually',
  'uhm',
  'um',
  'uh',
]);

const RISKY_CLAIM_PHRASES = Object.freeze([
  // Vietnamese absolute financial / medical claims
  'cam kết 100%',
  'cam kết lợi nhuận',
  'cam kết khỏi',
  'chắc chắn giàu',
  'chắc chắn lãi',
  'chắc chắn thành công',
  'chắc chắn khỏi',
  'trị dứt điểm',
  'chữa dứt điểm',
  'đặc trị dứt điểm',
  'chữa khỏi 100%',
  'không bao giờ lỗ',
  'lãi 100%',
  '100% hiệu quả',
  'đảm bảo 100%',
  'bảo đảm 100%',
  'kiếm tiền không cần làm',
  'giàu sau một đêm',
  'làm giàu cấp tốc',
  // English absolute financial / medical claims
  'guaranteed profit',
  'guaranteed income',
  'guaranteed returns',
  'guaranteed results',
  '100% guaranteed',
  'risk-free profit',
  'zero risk profit',
  'cure permanently',
  'miracle cure',
  'get rich quick',
]);

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPhraseRegex(phrase) {
  const escaped = escapeRegex(phrase).replace(/\s+/g, '\\s+');
  const endsWithPercent = phrase.endsWith('%');
  const tailGuard = endsWithPercent ? '(?![\\p{L}\\p{N}_%])' : '(?![\\p{L}\\p{N}_])';
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}${tailGuard}`, 'giu');
}

const COMPILED_FILLERS = FILLER_PHRASES.map((phrase) => ({ phrase, re: buildPhraseRegex(phrase) }));
const COMPILED_RISKY_CLAIMS = RISKY_CLAIM_PHRASES.map((phrase) => ({ phrase, re: buildPhraseRegex(phrase) }));

function countWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter((tok) => /[\p{L}\p{N}]/u.test(tok)).length;
}

function splitSentences(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .split(/(?:[.!?…]+|\n+)+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => countWords(s) > 0);
}

function findPhraseHits(text, compiledList) {
  const hits = [];
  for (const item of compiledList) {
    item.re.lastIndex = 0;
    const matches = [...text.matchAll(item.re)];
    if (matches.length > 0) {
      hits.push({ phrase: item.phrase, count: matches.length });
    }
  }
  return hits;
}

export function resolveScriptText(rawInput) {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      '--text <text|@file> is required and cannot be empty',
    );
  }
  const trimmed = rawInput.trim();
  if (trimmed.startsWith('@')) {
    const fileRef = trimmed.slice(1).trim();
    if (!fileRef) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'File path after "@" in --text is empty');
    }
    const absFile = path.resolve(fileRef);
    if (!fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) {
      throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Script file not found: ${fileRef}`);
    }
    const content = fs.readFileSync(absFile, 'utf8').replace(/^\uFEFF/, '').trim();
    if (!content) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Script file is empty: ${fileRef}`);
    }
    return { text: content, source_file: absFile };
  }
  return { text: trimmed, source_file: null };
}

export function validateScript({
  rawText,
  targetSec = 30,
  wpm = 155,
  maxHookWords = 8,
  lang = 'vi',
}) {
  const parsedTarget = Number(targetSec);
  if (!Number.isFinite(parsedTarget) || parsedTarget <= 0 || parsedTarget > 600) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--target-sec must be within (0, 600] (got "${targetSec}")`);
  }
  const parsedWpm = Number(wpm);
  if (!Number.isFinite(parsedWpm) || parsedWpm < 60 || parsedWpm > 350) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--wpm must be within [60, 350] (got "${wpm}")`);
  }
  const parsedMaxHook = Number.parseInt(String(maxHookWords), 10);
  if (!Number.isFinite(parsedMaxHook) || String(maxHookWords).trim() !== String(parsedMaxHook) || parsedMaxHook < 1 || parsedMaxHook > 30) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--max-hook-words must be an integer within [1, 30] (got "${maxHookWords}")`);
  }
  const normLang = String(lang || 'vi').toLowerCase();
  if (normLang !== 'vi' && normLang !== 'en') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `--lang must be "vi" or "en" (got "${lang}")`);
  }

  const { text, source_file: sourceFile } = resolveScriptText(rawText);
  const wordCount = countWords(text);
  if (wordCount === 0) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Script contains no readable words');
  }

  const sentences = splitSentences(text);
  const sentenceCount = sentences.length;
  const estimatedSec = Number((wordCount / (parsedWpm / 60)).toFixed(2));
  const durationDeltaSec = Number((estimatedSec - parsedTarget).toFixed(2));

  const hookSentence = sentences[0] || '';
  const hookWordCount = countWords(hookSentence);

  const longSentences = sentences
    .map((sentence, idx) => ({ index: idx + 1, word_count: countWords(sentence), text: sentence }))
    .filter((entry) => entry.word_count > LONG_SENTENCE_WORD_LIMIT);

  const fillerHits = findPhraseHits(text, COMPILED_FILLERS);
  const riskyClaimHits = findPhraseHits(text, COMPILED_RISKY_CLAIMS);

  // Deterministic scoring (0..100)
  let score = 100;

  if (hookWordCount > parsedMaxHook) {
    score -= Math.min(25, (hookWordCount - parsedMaxHook) * 3 + 5);
  }

  const durRatioDiff = Math.abs(estimatedSec - parsedTarget) / parsedTarget;
  if (durRatioDiff > 0.35) {
    score -= 20;
  } else if (durRatioDiff > 0.2) {
    score -= 10;
  } else if (durRatioDiff > 0.12) {
    score -= 5;
  }

  if (longSentences.length > 0) {
    score -= Math.min(20, longSentences.length * 6);
  }

  const totalFillerCount = fillerHits.reduce((acc, h) => acc + h.count, 0);
  if (totalFillerCount > 0) {
    score -= Math.min(20, totalFillerCount * 4);
  }

  const totalRiskyCount = riskyClaimHits.reduce((acc, h) => acc + h.count, 0);
  if (totalRiskyCount > 0) {
    score -= Math.min(45, totalRiskyCount * 20);
  }

  if (wordCount < 5) {
    score -= 15;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const verdict = score >= 75 ? 'ready' : 'revise';

  const suggestions = [];
  if (hookWordCount > parsedMaxHook) {
    suggestions.push(
      `Rút ngắn câu hook mở đầu còn tối đa ${parsedMaxHook} từ (hiện có ${hookWordCount} từ) để giữ chân người xem trong 2 giây đầu.`,
    );
  }
  if (estimatedSec > parsedTarget * 1.15) {
    const cutWords = Math.max(1, Math.round((estimatedSec - parsedTarget) * (parsedWpm / 60)));
    suggestions.push(
      `Kịch bản ước tính dài ${estimatedSec}s, vượt mục tiêu ${parsedTarget}s (+${durationDeltaSec}s) — nên cắt gọn khoảng ${cutWords} từ.`,
    );
  } else if (estimatedSec < parsedTarget * 0.85) {
    suggestions.push(
      `Kịch bản ước tính dài ${estimatedSec}s, ngắn hơn mục tiêu ${parsedTarget}s (${durationDeltaSec}s) — có thể bổ sung thêm ví dụ thực tế hoặc lời kêu gọi hành động.`,
    );
  }
  if (longSentences.length > 0) {
    suggestions.push(
      `Tách ${longSentences.length} câu dài trên ${LONG_SENTENCE_WORD_LIMIT} từ thành các câu ngắn gọn hơn để phụ đề 9:16 hiển thị rõ ràng, không xuống dòng rối mắt.`,
    );
  }
  if (fillerHits.length > 0) {
    const list = fillerHits.map((h) => `"${h.phrase}" (x${h.count})`).join(', ');
    suggestions.push(`Xóa bỏ các từ đệm thừa (${list}) để nhịp nói dứt khoát và tự nhiên hơn.`);
  }
  if (riskyClaimHits.length > 0) {
    const list = riskyClaimHits.map((h) => `"${h.phrase}"`).join(', ');
    suggestions.push(
      `Thay cụm từ cam kết tuyệt đối (${list}) bằng số liệu hoặc trải nghiệm thực tế để tránh rủi ro bóp tương tác và vi phạm chính sách kiếm tiền.`,
    );
  }
  if (suggestions.length === 0) {
    suggestions.push('Kịch bản đạt chuẩn nhịp đọc, hook gọn và an toàn chính sách — sẵn sàng thu âm hoặc dựng video.');
  }

  return {
    ok: true,
    command: 'vi-script',
    lang: normLang,
    source_file: sourceFile,
    target_sec: parsedTarget,
    wpm: parsedWpm,
    max_hook_words: parsedMaxHook,
    word_count: wordCount,
    sentence_count: sentenceCount,
    estimated_sec: estimatedSec,
    duration_delta_sec: durationDeltaSec,
    hook_sentence: hookSentence,
    hook_word_count: hookWordCount,
    long_sentences: longSentences,
    filler_hits: fillerHits,
    risky_claim_hits: riskyClaimHits,
    score,
    verdict,
    suggestions,
  };
}

export default {
  name: 'script-qa',
  version: '2.2.0',
  provides: ['script-qa'],
  needs: ['env'],

  register(api) {
    api.registerService('script-qa', {
      resolveScriptText,
      validateScript,
      FILLER_PHRASES,
      RISKY_CLAIM_PHRASES,
    });

    api.registerCommand({
      name: 'vi-script',
      summary: 'Validate Vietnamese/English short-form scripts (pacing, hook, caption wrap, fillers, risky claims)',
      usage: 'reels-studio vi-script [validate] --text <text|@file> [--target-sec 30] [--wpm 155] [--max-hook-words 8] [--lang vi|en]',
      async run({ args, flags }) {
        const sub = args[0];
        if (sub !== undefined && sub !== 'validate') {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Unknown vi-script subcommand: "${sub}" (expected "validate" or omit subcommand)`,
          );
        }
        return validateScript({
          rawText: typeof flags.text === 'string' ? flags.text : '',
          targetSec: flags['target-sec'] ?? 30,
          wpm: flags.wpm ?? 155,
          maxHookWords: flags['max-hook-words'] ?? 8,
          lang: flags.lang ? String(flags.lang) : 'vi',
        });
      },
    });
  },
};
