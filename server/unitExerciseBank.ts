/**
 * BIS Education — 7-Format Frozen Unit Exercise Bank & Anti-Stub Validator.
 *
 * Enforces:
 * - Zero fake template/placeholder questions ("Contextually accurate form", "Choose the option that best fits", etc.)
 * - Zero "A) A)" duplicate option prefixes and zero "[object Object]" citations
 * - 7 distinct interactive exercise formats:
 *   mcq, fill_blank, word_bank, matching, sentence_reorder, error_correction, vocab_audio (plus tfng for IELTS)
 * - 3 strictly differentiated difficulty tiers: standard, intermediate, ielts_hard
 * - NVIDIA multi-model failover (reasoning -> reasoning_fallback -> chat -> chat_fallback)
 * - Honest error reporting if all AI models fail (never fabricates stub questions)
 */

import { callNvidiaChat, sanitizeUzbekAiReply } from './nvidiaClient.ts';

export type ExerciseQuestionType =
  | 'mcq'
  | 'fill_blank'
  | 'word_bank'
  | 'matching'
  | 'sentence_reorder'
  | 'error_correction'
  | 'vocab_audio'
  | 'tfng';

export type DifficultyTier = 'standard' | 'intermediate' | 'ielts_hard';

export interface MatchingPair {
  left: string;
  right: string;
}

export interface ExerciseItem {
  id: string;
  type: ExerciseQuestionType;
  prompt: string;
  options?: string[];
  word_bank?: string[];
  pairs?: MatchingPair[];
  scrambled_words?: string[];
  incorrect_sentence?: string;
  audio_text?: string;
  answer: string;
  correct_answer: string;
  explanation_uz: string;
  page_ref?: string;
  source_page?: number;
}

export interface FrozenTierPack {
  label: string;
  title: string;
  description_uz: string;
  questions: ExerciseItem[];
}

export interface FrozenVocabItem {
  id: number;
  word: string;
  phonetic?: string;
  unit: number;
  translation_uz: string;
  example: string;
  dictation_sentence: string;
  source_page?: number;
}

export interface FrozenLessonSection {
  stage: string;
  duration_min: number;
  objective: string;
  teacher_script_uz: string;
  activity: string;
  board_examples?: string[];
  source_page?: number;
}

export const BANNED_STUB_PATTERNS: RegExp[] = [
  /choose\s+the\s+option\s+that\s+best\s+fits\s+the\s+context\s+of/i,
  /contextually\s+accurate\s+form/i,
  /incorrect\s+tense\s+form/i,
  /unrelated\s+lexical\s+choice/i,
  /incomplete\s+phrase/i,
  /\byesterdayly\b/i,
  /\bwalkedly\b/i,
  /\bunbook\b/i,
  /\bunrelated\s+term\b/i,
  /\brandom\s+number\b/i,
  /\bevaluate\s+whether\s+the\s+main\s+concept\s+in\b/i,
  /\[object\s+object\]/i,
];

/**
 * Strips leading option labels like "A) ", "B. ", "C: ", "1) " so UI rendering
 * "{letter}) {opt}" NEVER produces "A) A) ...".
 */
export function stripOptionPrefix(raw: unknown): string {
  let text = String(raw ?? '')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Repeatedly strip in case LLM output already had "A) A) ..."
  for (let i = 0; i < 3; i += 1) {
    const next = text.replace(/^(?:[A-Ha-h]|[1-8])\s*[).:\-]\s+/, '').trim();
    if (next === text) break;
    text = next;
  }
  return text;
}

/**
 * Formats any citation item (string or object) into a clean human-readable label.
 * Guarantees "[object Object]" can never appear in the UI.
 */
export function formatCitationLabel(citation: unknown, fallbackBookTitle = ''): string {
  if (typeof citation === 'string') {
    const clean = citation.replace(/\[object\s+object\]/gi, '').trim();
    return clean;
  }
  if (citation && typeof citation === 'object') {
    const c = citation as Record<string, unknown>;
    const title = String(c.book_title || c.bookTitle || c.title || c.source || fallbackBookTitle || '').trim();
    const pageNum = Number(c.page_number || c.pageNumber || c.page || 0);
    const pageStart = Number(c.page_start || c.pageStart || 0);
    const pageEnd = Number(c.page_end || c.pageEnd || 0);
    const unitLabel = String(c.unit_label || c.unitLabel || '').trim();
    let pageStr = '';
    if (pageStart > 0 && pageEnd >= pageStart) {
      pageStr = pageStart === pageEnd ? `${pageStart}-bet` : `${pageStart}–${pageEnd}-bet`;
    } else if (pageNum > 0) {
      pageStr = `${pageNum}-bet`;
    }
    const parts = [title, unitLabel, pageStr].filter(Boolean);
    if (parts.length > 0) return parts.join(' · ');
  }
  return String(fallbackBookTitle || '').trim();
}

export function normalizeExerciseType(raw: unknown): ExerciseQuestionType {
  const v = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (v === 'mcq' || v === 'multiple_choice' || v === 'abcd') return 'mcq';
  if (v === 'fill_blank' || v === 'gap_fill' || v === 'fill_in_the_blank' || v === 'cloze') return 'fill_blank';
  if (v === 'word_bank' || v === 'wordbank' || v === 'box_fill') return 'word_bank';
  if (v === 'matching' || v === 'matching_headings' || v === 'match' || v === 'vocabulary_match') return 'matching';
  if (v === 'sentence_reorder' || v === 'reorder' || v === 'unscramble' || v === 'word_order' || v === 'sentence_transformation') {
    return 'sentence_reorder';
  }
  if (v === 'error_correction' || v === 'find_error' || v === 'spot_error') return 'error_correction';
  if (v === 'vocab_audio' || v === 'dictation' || v === 'speaking' || v === 'audio_dictation') return 'vocab_audio';
  if (v === 'tfng' || v === 'true_false_not_given') return 'tfng';
  return 'mcq';
}

export function containsBannedStubText(value: unknown): boolean {
  const haystack = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return BANNED_STUB_PATTERNS.some((re) => re.test(haystack));
}

export function normalizeExerciseItem(
  raw: any,
  idx: number,
  defaultPage = 1,
  idPrefix = 'q'
): ExerciseItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const type = normalizeExerciseType(raw.type || raw.format);
  const prompt = sanitizeUzbekAiReply(String(raw.prompt || raw.question || '')).trim();
  if (prompt.length < 6) return null;

  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  const options = rawOptions
    .map((o: unknown) => stripOptionPrefix(o))
    .filter((o: string) => o.length > 0);

  const wordBank = Array.isArray(raw.word_bank || raw.wordBank)
    ? (raw.word_bank || raw.wordBank).map((w: unknown) => String(w || '').trim()).filter(Boolean)
    : [];

  const pairs: MatchingPair[] = Array.isArray(raw.pairs)
    ? raw.pairs
        .map((p: any) => ({
          left: String(p?.left || p?.term || p?.word || '').trim(),
          right: String(p?.right || p?.definition || p?.match || '').trim(),
        }))
        .filter((p: MatchingPair) => p.left && p.right)
    : [];

  const scrambledWords = Array.isArray(raw.scrambled_words || raw.scrambledWords)
    ? (raw.scrambled_words || raw.scrambledWords).map((w: unknown) => String(w || '').trim()).filter(Boolean)
    : [];

  const incorrectSentence = sanitizeUzbekAiReply(
    String(raw.incorrect_sentence || raw.incorrectSentence || '')
  ).trim();

  const audioText = sanitizeUzbekAiReply(String(raw.audio_text || raw.audioText || '')).trim();

  let answer = stripOptionPrefix(raw.correct_answer ?? raw.answer ?? '');
  if (type === 'mcq' && options.length >= 2) {
    const rawAnsTrim = String(raw.correct_answer ?? raw.answer ?? '').trim();
    const letterMatch = rawAnsTrim.match(/^([A-Ha-h])(?:[).:\s]|$)/);
    if (letterMatch) {
      const letterIdx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
      if (letterIdx >= 0 && letterIdx < options.length) {
        answer = String.fromCharCode(65 + letterIdx);
      }
    } else {
      const matchedOptIdx = options.findIndex(
        (opt: string) => opt.toLowerCase() === answer.toLowerCase()
      );
      if (matchedOptIdx >= 0) {
        answer = String.fromCharCode(65 + matchedOptIdx);
      }
    }
  } else if (type === 'tfng') {
    const up = answer.toUpperCase();
    if (up.includes('NOT GIVEN')) answer = 'NOT GIVEN';
    else if (up.includes('FALSE')) answer = 'FALSE';
    else if (up.includes('TRUE')) answer = 'TRUE';
  }

  if (!answer && pairs.length > 0) {
    answer = pairs.map((p, i) => `${i + 1}-${p.right}`).join('; ');
  }
  if (!answer) return null;

  // Reject any banned stub/template content
  if (
    containsBannedStubText(prompt) ||
    containsBannedStubText(options) ||
    containsBannedStubText(answer) ||
    containsBannedStubText(raw.explanation_uz || raw.explanation || '')
  ) {
    return null;
  }

  // Reject duplicate options on MCQ
  if (type === 'mcq') {
    if (options.length < 3) return null;
    const uniqueLower = new Set(options.map((o: string) => o.toLowerCase()));
    if (uniqueLower.size < 3) return null;
  }

  const sourcePage = Math.max(1, Number(raw.source_page || raw.sourcePage) || defaultPage);
  const pageRef = String(raw.page_ref || raw.pageRef || `${sourcePage}-bet`).trim();

  const item: ExerciseItem = {
    id: String(raw.id || `${idPrefix}-${idx + 1}`),
    type,
    prompt,
    answer,
    correct_answer: answer,
    explanation_uz:
      sanitizeUzbekAiReply(String(raw.explanation_uz || raw.explanation || '')).trim() ||
      `Darslikning ${pageRef} qoidasi asosida to'g'ri javob.`,
    page_ref: pageRef,
    source_page: sourcePage,
  };

  if (options.length > 0) item.options = options;
  if (type === 'tfng' && (!item.options || item.options.length === 0)) {
    item.options = ['TRUE', 'FALSE', 'NOT GIVEN'];
  }
  if (wordBank.length > 0) item.word_bank = wordBank;
  if (pairs.length > 0) item.pairs = pairs;
  if (scrambledWords.length > 0) item.scrambled_words = scrambledWords;
  if (incorrectSentence) item.incorrect_sentence = incorrectSentence;
  if (audioText) item.audio_text = audioText;

  return item;
}

export function validateExerciseItems(
  rawList: unknown[],
  opts: { defaultPage?: number; idPrefix?: string; minItems?: number; requireVariety?: boolean } = {}
): { ok: boolean; items: ExerciseItem[]; reason?: string } {
  const defaultPage = opts.defaultPage || 1;
  const idPrefix = opts.idPrefix || 'q';
  const minItems = opts.minItems ?? 3;
  const normalized: ExerciseItem[] = [];
  const seenPrompts = new Set<string>();

  for (let i = 0; i < rawList.length; i += 1) {
    const item = normalizeExerciseItem(rawList[i], i, defaultPage, idPrefix);
    if (!item) continue;
    const key = item.prompt.toLowerCase().replace(/\s+/g, ' ');
    if (seenPrompts.has(key)) continue;
    seenPrompts.add(key);
    normalized.push(item);
  }

  if (normalized.length < minItems) {
    return {
      ok: false,
      items: normalized,
      reason: `Yetarli haqiqiy savollar yaratilmadi (${normalized.length}/${minItems}).`,
    };
  }

  if (opts.requireVariety) {
    const distinctTypes = new Set(normalized.map((q) => q.type));
    if (distinctTypes.size < 2) {
      return {
        ok: false,
        items: normalized,
        reason: 'Savollar faqat bitta formatda keldi; har xil mashq turlari talab qilinadi.',
      };
    }
  }

  return { ok: true, items: normalized };
}

function parseJsonStrict(raw: string): any {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try {
        return JSON.parse(cleaned.slice(first, last + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callNvidiaWithFailover(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ ok: boolean; text: string; modelUsed?: string; error?: string }> {
  const tasks: Array<'reasoning' | 'chat'> = ['reasoning', 'chat'];
  let lastError = '';

  for (const task of tasks) {
    try {
      const res = await callNvidiaChat({
        task,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
        maxTokens: params.maxTokens ?? 3200,
        temperature: params.temperature ?? 0.2,
      });
      const text = String(res?.text || '').trim();
      if (text) {
        return { ok: true, text, modelUsed: res?.providerUsed || 'ai' };
      }
      lastError = 'Bo‘sh javob qaytdi';
    } catch (err: any) {
      lastError = String(err?.message || err || 'AI ulanish xatosi');
    }
  }

  return {
    ok: false,
    text: '',
    error: lastError || "AI javob bermadi, qayta urinib ko'ring",
  };
}

/**
 * Generates a full 3-tier, 7-format frozen exercise bank for ONE book unit using ONLY
 * real extracted pages from that unit. Retries once if validation fails.
 * Never fabricates fake stub questions if AI fails.
 */
export async function generateFrozenUnitKitWithAI(params: {
  bookId: string;
  bookTitle: string;
  unitNumber: number;
  unitTitle: string;
  pageStart: number;
  pageEnd: number;
  unitText: string;
  level?: string;
}): Promise<{
  ok: boolean;
  kit?: Record<string, any>;
  error?: string;
}> {
  const excerpt = String(params.unitText || '').trim().slice(0, 7500);
  const pageRange = `${params.pageStart}-${params.pageEnd}`;

  const systemPrompt = [
    'You are a Principal English Pedagogy & IELTS Assessment Author for BIS English School.',
    'Return ONLY valid JSON with ZERO markdown fences and ZERO extra commentary.',
    'STRICT ANTI-STUB RULE: Every single question MUST be grounded in authentic English grammar, vocabulary, or reading content from the provided textbook unit pages. NEVER write generic placeholders like "Choose the option that best fits", "Contextually accurate form", or fake words.',
    'OPTION FORMAT RULE: For "mcq", NEVER prefix options with "A) ", "B) ", etc. Put ONLY the clean option text in options[], and set "answer" to the letter ("A", "B", "C", or "D").',
    'MANDATORY 7 EXERCISE FORMATS across the 3 tiers:',
    '- "standard" tier (4-5 items): MUST mix "fill_blank", "word_bank" (with word_bank[] array), "matching" (with pairs:[{left,right}]), and "vocab_audio" (with audio_text).',
    '- "intermediate" tier (4-5 items): MUST mix "mcq" (4 clean options), "sentence_reorder" (with scrambled_words[]), "error_correction" (with incorrect_sentence), and "vocab_audio".',
    '- "ielts_hard" tier (4-5 items): MUST mix "tfng" (TRUE/FALSE/NOT GIVEN), "fill_blank" (NO MORE THAN TWO WORDS), "mcq" (academic paraphrase), "error_correction" (complex grammar), and "matching".',
    'All explanations ("explanation_uz"), teacher scripts, and translations ("translation_uz") MUST be written in natural literary Uzbek (Latin script). Keep English stems/sentences in natural English.',
  ].join('\n');

  const userPrompt = [
    `Book: ${params.bookTitle}`,
    `Level: ${params.level || 'Pre-Intermediate / Intermediate'}`,
    `Unit ${params.unitNumber}: ${params.unitTitle}`,
    `Pages: ${pageRange}`,
    '',
    'REQUIRED JSON SCHEMA:',
    '{',
    '  "summary_uz": "2-sentence Uzbek overview of what students learn in this unit",',
    '  "vocab_items": [',
    '    {"word": "achieve", "phonetic": "/əˈtʃiːv/", "translation_uz": "erishmoq", "example": "She worked hard to achieve her goal.", "dictation_sentence": "Listen and write: She worked hard to achieve her goal.", "source_page": 10}',
    '  ],',
    '  "lesson_sections": [',
    '    {"stage": "Warm-up", "duration_min": 10, "objective": "Uzbek objective", "teacher_script_uz": "Concrete teacher guidance", "activity": "Classroom task", "source_page": 10}',
    '  ],',
    '  "tiers": {',
    '    "standard": [',
    '      {"type": "fill_blank", "prompt": "She ___ (go) to school every morning.", "answer": "goes", "explanation_uz": "3-shaxs birlikda fe\'lga -es qo\'shiladi.", "source_page": 10},',
    '      {"type": "word_bank", "prompt": "Choose the right word from the box: We ___ our homework after dinner.", "word_bank": ["finish", "fly", "sleep", "shout"], "answer": "finish", "explanation_uz": "Uyga vazifani tugatish uchun finish fe\'li ishlatiladi.", "source_page": 10},',
    '      {"type": "matching", "prompt": "Match each English word with its Uzbek meaning.", "pairs": [{"left": "daily", "right": "har kuni"}, {"left": "habit", "right": "odat"}, {"left": "arrive", "right": "yetib kelmoq"}], "answer": "1-har kuni; 2-odat; 3-yetib kelmoq", "explanation_uz": "Unit lug\'ati bo\'yicha mos juftliklar.", "source_page": 10},',
    '      {"type": "vocab_audio", "prompt": "Listen carefully and type the exact sentence.", "audio_text": "My brother usually wakes up at seven o\'clock.", "answer": "My brother usually wakes up at seven o\'clock.", "explanation_uz": "Talaffuz va imlo diktanti.", "source_page": 10}',
    '    ],',
    '    "intermediate": [',
    '      {"type": "mcq", "prompt": "While we ___ dinner, the phone rang.", "options": ["were having", "had", "have", "are having"], "answer": "A", "explanation_uz": "O\'tgan zamonda davom etayotgan harakat uchun Past Continuous ishlatiladi.", "source_page": 11},',
    '      {"type": "sentence_reorder", "prompt": "Put the words in the correct order to make a grammatical sentence.", "scrambled_words": ["never", "late", "is", "for", "she", "class"], "answer": "She is never late for class.", "explanation_uz": "Frequency adverb to be fe\'lidan keyin keladi.", "source_page": 11},',
    '      {"type": "error_correction", "prompt": "Find the single grammar mistake and write the corrected sentence.", "incorrect_sentence": "He don\'t likes drinking coffee in the morning.", "answer": "He doesn\'t like drinking coffee in the morning.", "explanation_uz": "3-shaxs birlik inkorda doesn\'t + V1 ishlatiladi.", "source_page": 11},',
    '      {"type": "vocab_audio", "prompt": "Say or dictate this sentence with clear stress and pronunciation.", "audio_text": "Although it rained heavily, they arrived on time.", "answer": "Although it rained heavily, they arrived on time.", "explanation_uz": "Bog\'lovchili qo\'shma gap talaffuzi.", "source_page": 11}',
    '    ],',
    '    "ielts_hard": [',
    '      {"type": "tfng", "prompt": "Decide whether the statement agrees with the unit rule: Academic passive voice always requires naming the agent with by.", "options": ["TRUE", "FALSE", "NOT GIVEN"], "answer": "FALSE", "explanation_uz": "Agent noma\'lum yoki muhim bo\'lmaganda by qismi tushirib qoldiriladi.", "source_page": 12},',
    '      {"type": "fill_blank", "prompt": "Complete using NO MORE THAN TWO WORDS: Had she known earlier, she ___ differently.", "answer": "would have acted", "explanation_uz": "3-tur shart gapning inversiya shakli.", "source_page": 12},',
    '      {"type": "mcq", "prompt": "Which sentence best paraphrases the formal meaning without losing precision?", "options": ["Opt 1", "Opt 2", "Opt 3", "Opt 4"], "answer": "A", "explanation_uz": "Akademik parafraz tahlili.", "source_page": 12},',
    '      {"type": "error_correction", "prompt": "Correct the academic register or clause error in the sentence.", "incorrect_sentence": "Despite of the strict deadline, the research team completed the report.", "answer": "Despite the strict deadline, the research team completed the report.", "explanation_uz": "Despite dan keyin of qo\'yilmaydi.", "source_page": 12}',
    '    ]',
    '  }',
    '}',
    '',
    'UNIT TEXTBOOK PAGES CONTENT:',
    excerpt ||
      `Title: ${params.bookTitle}, Unit ${params.unitNumber}: ${params.unitTitle} (pages ${pageRange}). Create authentic English exercises directly targeting the grammar and vocabulary implied by "${params.unitTitle}".`,
  ].join('\n');

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const retryNote =
      attempt === 1
        ? '\nPREVIOUS OUTPUT FAILED VALIDATION. Return STRICT JSON only, zero placeholders, clean options without "A) " prefixes, and at least 3 varied exercise formats per tier.'
        : '';

    const aiRes = await callNvidiaWithFailover({
      systemPrompt: systemPrompt + retryNote,
      userPrompt,
      maxTokens: 3400,
      temperature: attempt === 0 ? 0.2 : 0.12,
    });

    if (!aiRes.ok) {
      return { ok: false, error: aiRes.error || "AI javob bermadi, qayta urinib ko'ring" };
    }

    const parsed = parseJsonStrict(aiRes.text);
    if (!parsed || typeof parsed !== 'object') continue;

    const rawTiers = parsed.tiers || {};
    const stdVal = validateExerciseItems(
      Array.isArray(rawTiers.standard) ? rawTiers.standard : rawTiers.standard?.questions || [],
      { defaultPage: params.pageStart, idPrefix: `u${params.unitNumber}-std`, minItems: 3, requireVariety: true }
    );
    const intVal = validateExerciseItems(
      Array.isArray(rawTiers.intermediate) ? rawTiers.intermediate : rawTiers.intermediate?.questions || [],
      { defaultPage: params.pageStart, idPrefix: `u${params.unitNumber}-int`, minItems: 3, requireVariety: true }
    );
    const ieltsVal = validateExerciseItems(
      Array.isArray(rawTiers.ielts_hard) ? rawTiers.ielts_hard : rawTiers.ielts_hard?.questions || [],
      { defaultPage: params.pageStart, idPrefix: `u${params.unitNumber}-ielts`, minItems: 3, requireVariety: true }
    );

    if (!stdVal.ok || !intVal.ok || !ieltsVal.ok) {
      continue;
    }

    const vocabItems: FrozenVocabItem[] = Array.isArray(parsed.vocab_items)
      ? parsed.vocab_items
          .map((v: any, idx: number) => ({
            id: idx + 1,
            word: String(v?.word || '').trim(),
            phonetic: String(v?.phonetic || '').trim(),
            unit: params.unitNumber,
            translation_uz: sanitizeUzbekAiReply(String(v?.translation_uz || v?.definition_uz || '')).trim(),
            example: sanitizeUzbekAiReply(String(v?.example || '')).trim(),
            dictation_sentence: sanitizeUzbekAiReply(String(v?.dictation_sentence || v?.example || '')).trim(),
            source_page: Number(v?.source_page) || params.pageStart,
          }))
          .filter((v: FrozenVocabItem) => v.word.length >= 2 && !containsBannedStubText(v))
          .slice(0, 14)
      : [];

    const lessonSections: FrozenLessonSection[] = Array.isArray(parsed.lesson_sections)
      ? parsed.lesson_sections
          .map((s: any) => ({
            stage: sanitizeUzbekAiReply(String(s?.stage || '')).trim(),
            duration_min: Math.max(5, Math.min(45, Number(s?.duration_min) || 15)),
            objective: sanitizeUzbekAiReply(String(s?.objective || '')).trim(),
            teacher_script_uz: sanitizeUzbekAiReply(String(s?.teacher_script_uz || s?.activity_uz || '')).trim(),
            activity: sanitizeUzbekAiReply(String(s?.activity || s?.activity_uz || '')).trim(),
            source_page: Number(s?.source_page) || params.pageStart,
          }))
          .filter((s: FrozenLessonSection) => s.stage.length > 0)
      : [];

    const kit = {
      book_id: params.bookId,
      unit_number: params.unitNumber,
      unit_title: params.unitTitle,
      page_start: params.pageStart,
      page_end: params.pageEnd,
      summary_uz:
        sanitizeUzbekAiReply(String(parsed.summary_uz || '')).trim() ||
        `${params.bookTitle} — ${params.unitTitle} (${pageRange}-betlar).`,
      recommended_test_types: [
        'mcq',
        'fill_blank',
        'word_bank',
        'matching',
        'sentence_reorder',
        'error_correction',
        'vocab_audio',
      ],
      frozen_homework_json: {
        unitNumber: params.unitNumber,
        unitTitle: params.unitTitle,
        pageRange,
        shuffle_per_student: true,
        ai_generated: true,
        lesson_plan: {
          title: `${params.bookTitle} · ${params.unitTitle}`,
          summary_uz: sanitizeUzbekAiReply(String(parsed.summary_uz || '')).trim(),
          lesson_sections: lessonSections,
        },
        tiers: {
          standard: {
            label: 'Standart',
            title: `${params.unitTitle}: Standart mashqlar`,
            description_uz: `Ochiq qoida va asosiy amaliyot (${pageRange}-betlar).`,
            questions: stdVal.items,
          },
          intermediate: {
            label: "O'rtacha",
            title: `${params.unitTitle}: O'rtacha daraja`,
            description_uz: `Kontekstli gaplar, gap tuzish va xato tuzatish (${pageRange}-betlar).`,
            questions: intVal.items,
          },
          ielts_hard: {
            label: 'Yuqori / IELTS',
            title: `${params.unitTitle}: Yuqori / IELTS`,
            description_uz: `Parafraz, TFNG va akademik grammatika (${pageRange}-betlar).`,
            questions: ieltsVal.items,
          },
        },
      },
      frozen_vocab_json: vocabItems,
    };

    return { ok: true, kit };
  }

  return {
    ok: false,
    error: "AI haqiqiy mashqlar bankini tuza olmadi, qayta urinib ko'ring.",
  };
}

/**
 * Real AI generator for Studio Material ("Material tuzish" in AiStudioModal).
 * Zero fake template fallback: runs multi-model failover + strict JSON & anti-stub validation,
 * retries once if needed, and returns an honest error if all models fail.
 */
export async function generateStudioMaterialWithAI(params: {
  bookTitle: string;
  groupName: string;
  scopeLabel: string;
  genType: 'lesson_plan' | 'homework' | 'ielts_test' | 'voice_dictation';
  genDiff: DifficultyTier;
  safeCount: number;
  topic?: string;
  contextPassages: string;
  defaultPage: number;
}): Promise<{
  ok: boolean;
  data?: {
    title: string;
    summary_uz: string;
    lesson_sections: any[];
    questions: ExerciseItem[];
    vocab_items: any[];
    speaking_parts: any[];
    audio_script: string;
  };
  error?: string;
}> {
  const difficultySpec: Record<DifficultyTier, string> = {
    standard:
      'TIER 1 — STANDART (A2-B1): Clear grammar rules, straightforward sentences. Mix fill_blank, word_bank, matching, and vocab_audio.',
    intermediate:
      "TIER 2 — O'RTACHA (B1+-B2): Contextual sentences, contrasting tenses. Mix mcq, sentence_reorder, error_correction, and vocab_audio.",
    ielts_hard:
      'TIER 3 — YUQORI / IELTS (B2+-C1 / Band 7.5+): Academic paraphrase, tfng (True/False/Not Given), word-limit fill_blank (NO MORE THAN TWO WORDS), error_correction, and matching.',
  };

  const modeContract: Record<typeof params.genType, string> = {
    lesson_plan:
      'MODE: SINF DARS REJASI (80-90 min). Populate "lesson_sections" with 4-5 timed stages AND "questions" with 5 varied in-class check exercises (mix mcq, fill_blank, error_correction, sentence_reorder).',
    homework: `MODE: INDIVIDUAL UYGA VAZIFA (strictly solo study, ZERO pair/group work). Generate ${params.safeCount} varied exercises mixing at least 4 distinct types from: mcq, fill_blank, word_bank, matching, sentence_reorder, error_correction, vocab_audio.`,
    ielts_test: `MODE: YUQORI / IELTS IMTIHON TESTI. Generate ${params.safeCount} authentic exam items mixing tfng, fill_blank (NO MORE THAN TWO WORDS), mcq (paraphrase), matching, and error_correction.`,
    voice_dictation:
      'MODE: SPEAKING & DICTATION STUDIO. Extract 8-10 real unit vocabulary words in "vocab_items", 3 IELTS Speaking parts in "speaking_parts", 5-6 "vocab_audio" dictation/speaking check items in "questions", and a short natural English "audio_script".',
  };

  const systemPrompt = [
    'You are an expert IELTS & English methodologist inside BIS English School.',
    'Return ONLY valid JSON. Zero markdown fences. Zero commentary.',
    'STRICT ANTI-STUB RULE: NEVER output generic templates like "Choose the option that best fits", "Contextually accurate form", "Incorrect tense form", or invented nonsense words.',
    'OPTION RULE: For "mcq", NEVER put "A) ", "B) " inside options[] strings — put clean option text only, and set "correct_answer" to "A"|"B"|"C"|"D".',
    'All titles, summaries, and explanations ("explanation_uz") MUST be in clean literary Uzbek (Latin script). Keep English stems and answers in natural English.',
    difficultySpec[params.genDiff],
    modeContract[params.genType],
  ].join('\n');

  const userPrompt = [
    `Kitob: ${params.bookTitle}`,
    `Guruh: ${params.groupName}`,
    `Qamrov: ${params.scopeLabel}`,
    params.topic ? `Qo'shimcha mavzu/talab: ${params.topic}` : '',
    '',
    'REQUIRED JSON SCHEMA:',
    '{',
    '  "title": "Uzbek title",',
    '  "summary_uz": "2-sentence literary Uzbek overview",',
    '  "lesson_sections": [{"stage": "Warm-up", "duration_min": 10, "objective": "...", "teacher_script_uz": "...", "activity": "...", "board_examples": ["..."], "source_page": 1}],',
    '  "questions": [',
    '    {"id": "q1", "type": "mcq|fill_blank|word_bank|matching|sentence_reorder|error_correction|vocab_audio|tfng", "prompt": "English stem", "options": ["clean opt 1", "clean opt 2", "clean opt 3", "clean opt 4"], "word_bank": [], "pairs": [{"left": "...", "right": "..."}], "scrambled_words": [], "incorrect_sentence": "", "audio_text": "", "correct_answer": "exact answer or A/B/C/D for mcq", "explanation_uz": "Uzbek explanation", "source_page": 1}',
    '  ],',
    '  "vocab_items": [{"word": "...", "phonetic": "/.../", "definition_uz": "...", "example": "...", "source_page": 1}],',
    '  "speaking_parts": [{"part": "Part 1", "prompt": "...", "target_vocab": ["..."], "follow_ups": ["..."]}],',
    '  "audio_script": ""',
    '}',
    '',
    'TEXTBOOK EXCERPTS:',
    params.contextPassages ||
      `Kitob: ${params.bookTitle} (${params.scopeLabel}). Shu mavzu bo'yicha real ingliz tili mashqlarini tuzing.`,
  ]
    .filter(Boolean)
    .join('\n');

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const retryHint =
      attempt === 1
        ? '\nSTRICT RETRY: Output ONLY valid JSON. Every question must be real, varied in type, with zero stub text and zero "A) " option prefixes.'
        : '';

    const aiRes = await callNvidiaWithFailover({
      systemPrompt: systemPrompt + retryHint,
      userPrompt,
      maxTokens: 3200,
      temperature: attempt === 0 ? 0.22 : 0.12,
    });

    if (!aiRes.ok) {
      return { ok: false, error: aiRes.error || "AI javob bermadi, qayta urinib ko'ring" };
    }

    const parsed = parseJsonStrict(aiRes.text);
    if (!parsed || typeof parsed !== 'object') continue;

    const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
    const minQ = params.genType === 'lesson_plan' ? 2 : Math.min(3, params.safeCount);
    const qVal = validateExerciseItems(rawQuestions, {
      defaultPage: params.defaultPage,
      idPrefix: 'q',
      minItems: minQ,
      requireVariety: params.genType === 'homework' || params.genType === 'ielts_test',
    });

    if (!qVal.ok) continue;

    const lessonSections = Array.isArray(parsed.lesson_sections)
      ? parsed.lesson_sections
          .map((sec: any) => ({
            stage: sanitizeUzbekAiReply(String(sec?.stage || '')).trim(),
            duration_min: Number(sec?.duration_min) || 15,
            objective: sanitizeUzbekAiReply(String(sec?.objective || '')).trim(),
            teacher_script_uz: sanitizeUzbekAiReply(
              String(sec?.teacher_script_uz || sec?.activity_uz || '')
            ).trim(),
            activity: sanitizeUzbekAiReply(String(sec?.activity || sec?.activity_uz || '')).trim(),
            board_examples: Array.isArray(sec?.board_examples)
              ? sec.board_examples.map((b: unknown) => sanitizeUzbekAiReply(String(b))).filter(Boolean)
              : [],
            source_page: Number(sec?.source_page) || params.defaultPage,
          }))
          .filter((s: any) => s.stage.length > 0)
      : [];

    const vocabItems = Array.isArray(parsed.vocab_items)
      ? parsed.vocab_items
          .map((v: any) => ({
            word: String(v?.word || '').trim(),
            phonetic: String(v?.phonetic || '').trim(),
            definition_uz: sanitizeUzbekAiReply(String(v?.definition_uz || v?.translation_uz || '')).trim(),
            example: sanitizeUzbekAiReply(String(v?.example || '')).trim(),
            source_page: Number(v?.source_page) || params.defaultPage,
          }))
          .filter((v: any) => v.word.length >= 2)
      : [];

    const speakingParts = Array.isArray(parsed.speaking_parts)
      ? parsed.speaking_parts
          .map((sp: any) => ({
            part: sanitizeUzbekAiReply(String(sp?.part || 'Part 1')),
            prompt: sanitizeUzbekAiReply(String(sp?.prompt || '')),
            target_vocab: Array.isArray(sp?.target_vocab)
              ? sp.target_vocab.map((w: unknown) => String(w || '').trim()).filter(Boolean)
              : [],
            follow_ups: Array.isArray(sp?.follow_ups)
              ? sp.follow_ups.map((f: unknown) => sanitizeUzbekAiReply(String(f))).filter(Boolean)
              : [],
          }))
          .filter((sp: any) => sp.prompt.length > 3)
      : [];

    return {
      ok: true,
      data: {
        title:
          sanitizeUzbekAiReply(String(parsed.title || '')).trim() ||
          `${params.bookTitle} — ${params.scopeLabel}`,
        summary_uz: sanitizeUzbekAiReply(String(parsed.summary_uz || '')).trim(),
        lesson_sections: lessonSections,
        questions: qVal.items,
        vocab_items: vocabItems,
        speaking_parts: speakingParts,
        audio_script: sanitizeUzbekAiReply(String(parsed.audio_script || '')).trim(),
      },
    };
  }

  return {
    ok: false,
    error: "AI javob bermadi yoki shablon natija qaytardi. Iltimos, qayta urinib ko'ring.",
  };
}
