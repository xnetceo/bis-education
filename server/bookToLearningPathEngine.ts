/**
 * Blue Education — Book-to-Learning-Path Engine & SRT Movie Segment Extractor
 *
 * Converts textbook units into frozen, 0-token-reusable interactive learning packs
 * (20-30 exercises across 6 interactive types, 10-12 question Unit EXAM,
 * 15-25 vocabulary items, and a reading passage with comprehension questions).
 * Zero banned stub questions — enforced by `containsBannedStubText`.
 */

import crypto from 'node:crypto';
import {
  containsBannedStubText,
  generateFrozenUnitKitWithAI,
  stripOptionPrefix,
} from './unitExerciseBank.ts';
import {
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';

export type LearningExerciseType =
  | 'picture_choice'
  | 'sentence_build'
  | 'sentence_correct'
  | 'fill_blank'
  | 'multiple_choice'
  | 'matching';

export interface LearningExerciseItem {
  id: string;
  type: LearningExerciseType;
  prompt: string;
  options?: string[];
  scrambledWords?: string[];
  incorrectSentence?: string;
  pairs?: Array<{ left: string; right: string }>;
  imageHint?: string;
  answer: string;
  explanationUz: string;
  points: number;
}

export interface LearningExamQuestion {
  id: string;
  prompt: string;
  options: string[];
  answer: string;
  explanationUz: string;
}

export interface LearningVocabItem {
  word: string;
  phonetic: string;
  translationUz: string;
  example: string;
  dictationSentence: string;
}

export interface LearningReadingQuestion {
  id: string;
  prompt: string;
  expectedAnswer: string;
  keywords: string[];
}

export interface LearningReadingPassage {
  title: string;
  text: string;
  targetWords: string[];
  questions: LearningReadingQuestion[];
}

export interface UnitLearningPack {
  bookId: string;
  bookTitle: string;
  unitNumber: number;
  unitTitle: string;
  summaryUz: string;
  exercises: LearningExerciseItem[];
  examQuestions: LearningExamQuestion[];
  vocabItems: LearningVocabItem[];
  readingPassage: LearningReadingPassage;
  fromCache: boolean;
  generatedAt: string;
}

export interface MovieSegment {
  index: number;
  startSec: number;
  endSec: number;
  textEn: string;
  textUz: string;
}

export interface UnitPathNodeInput {
  unitNumber: number;
  unitTitle: string;
  bookId: string;
  exercisesTotal?: number;
}

export interface UnitProgressRecord {
  unit_number: number;
  progress_pct?: number;
  status?: string;
  exercises_completed?: number;
  exercises_total?: number;
  exam_score_pct?: number | null;
  exam_passed?: boolean;
  crystals_earned?: number;
  coins_earned?: number;
  completed_at?: string | null;
}

export interface ComputedUnitPathNode {
  unitKey: string;
  bookId: string;
  unitNumber: number;
  unitTitle: string;
  status: 'locked' | 'current' | 'completed';
  progressPct: number;
  exercisesCompleted: number;
  exercisesTotal: number;
  examUnlocked: boolean;
  examScorePct: number | null;
  examPassed: boolean;
  crystalsEarned: number;
  coinsEarned: number;
}

const PASSING_EXAM_SCORE = 70;

/**
 * Pure sequential unit unlocking calculator.
 * Unit 1 is unlocked ('current' or 'completed').
 * Unit N (N > 1) stays strictly 'locked' until Unit N-1 has passed its EXAM (>= 70%).
 */
export function computeUnitPathStates(
  units: UnitPathNodeInput[],
  progressRows: UnitProgressRecord[]
): ComputedUnitPathNode[] {
  const sorted = [...units].sort((a, b) => a.unitNumber - b.unitNumber);
  const byUnit = new Map<number, UnitProgressRecord>();
  for (const row of progressRows || []) {
    byUnit.set(Number(row.unit_number), row);
  }

  const result: ComputedUnitPathNode[] = [];
  let previousCompleted = true;

  for (const u of sorted) {
    const rec = byUnit.get(u.unitNumber);
    const exercisesTotal = Math.max(10, numVal(rec?.exercises_total ?? u.exercisesTotal, 24));
    const exercisesCompleted = Math.max(
      0,
      Math.min(exercisesTotal, numVal(rec?.exercises_completed, 0))
    );
    const examScorePct =
      typeof rec?.exam_score_pct === 'number' && Number.isFinite(rec.exam_score_pct)
        ? Math.max(0, Math.min(100, Math.round(rec.exam_score_pct)))
        : null;
    const examPassed =
      Boolean(rec?.exam_passed) && (examScorePct === null || examScorePct >= PASSING_EXAM_SCORE);

    const isCompleted = previousCompleted && examPassed;
    const status: 'locked' | 'current' | 'completed' = !previousCompleted
      ? 'locked'
      : isCompleted
        ? 'completed'
        : 'current';

    const rawProgress =
      typeof rec?.progress_pct === 'number'
        ? Math.max(0, Math.min(100, Math.round(rec.progress_pct)))
        : Math.round((exercisesCompleted / exercisesTotal) * 100);
    const progressPct = status === 'completed' ? 100 : status === 'locked' ? 0 : rawProgress;
    const examUnlocked = status !== 'locked' && (progressPct >= 70 || exercisesCompleted >= Math.ceil(exercisesTotal * 0.7));

    result.push({
      unitKey: `${u.bookId}:${u.unitNumber}`,
      bookId: u.bookId,
      unitNumber: u.unitNumber,
      unitTitle: u.unitTitle || `Unit ${u.unitNumber}`,
      status,
      progressPct,
      exercisesCompleted: status === 'locked' ? 0 : exercisesCompleted,
      exercisesTotal,
      examUnlocked,
      examScorePct,
      examPassed: isCompleted,
      crystalsEarned: numVal(rec?.crystals_earned, 0),
      coinsEarned: numVal(rec?.coins_earned, 0),
    });

    previousCompleted = isCompleted;
  }

  return result;
}

function parseSrtTimestampToSec(ts: string): number {
  const m = String(ts || '')
    .trim()
    .match(/^(\d{1,2}):(\d{2}):(\d{2})(?:[,.](\d{1,3}))?$/);
  if (!m) return 0;
  const h = Number(m[1]);
  const min = Number(m[2]);
  const sec = Number(m[3]);
  const ms = Number((m[4] || '0').padEnd(3, '0'));
  return Number((h * 3600 + min * 60 + sec + ms / 1000).toFixed(2));
}

function stripSubtitleMarkup(text: string): string {
  return String(text || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\\[^}]+\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts timed listening segments from either standard `.srt` subtitles
 * or a plain English transcript string.
 */
export function extractMovieSegmentsFromSrtOrText(srtOrTranscript: string): MovieSegment[] {
  const raw = String(srtOrTranscript || '').replace(/\r\n/g, '\n').trim();
  if (!raw) return [];

  const timeRangeRegex =
    /(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})/;

  if (timeRangeRegex.test(raw)) {
    const blocks = raw.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
    const segments: MovieSegment[] = [];
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const timeIdx = lines.findIndex((l) => timeRangeRegex.test(l));
      if (timeIdx < 0) continue;
      const match = lines[timeIdx].match(timeRangeRegex);
      if (!match) continue;
      const startSec = parseSrtTimestampToSec(match[1]);
      const endSec = Math.max(startSec + 0.5, parseSrtTimestampToSec(match[2]));
      const textLines = lines.slice(timeIdx + 1).map(stripSubtitleMarkup).filter(Boolean);
      if (textLines.length === 0) continue;

      let textEn = textLines.join(' ');
      let textUz = '';
      if (textEn.includes('||')) {
        const [enPart, uzPart] = textEn.split('||').map((s) => s.trim());
        textEn = enPart;
        textUz = uzPart || '';
      }
      if (!textEn) continue;
      segments.push({
        index: segments.length,
        startSec,
        endSec,
        textEn,
        textUz,
      });
    }
    if (segments.length > 0) return segments;
  }

  // Plain transcript: split into clean English sentences with realistic timing
  const sentences = raw
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => stripSubtitleMarkup(s))
    .filter((s) => s.length >= 4);

  const segments: MovieSegment[] = [];
  let cursor = 0;
  for (const s of sentences) {
    let textEn = s;
    let textUz = '';
    if (s.includes('||')) {
      const [enPart, uzPart] = s.split('||').map((p) => p.trim());
      textEn = enPart;
      textUz = uzPart || '';
    }
    if (!textEn) continue;
    const wordsCount = Math.max(3, textEn.split(/\s+/).length);
    const duration = Math.max(2.5, Math.min(9, Number((wordsCount * 0.45).toFixed(1))));
    const startSec = Number(cursor.toFixed(1));
    const endSec = Number((cursor + duration).toFixed(1));
    cursor = endSec + 0.3;
    segments.push({
      index: segments.length,
      startSec,
      endSec,
      textEn,
      textUz,
    });
  }
  return segments;
}

const AUTHENTIC_VOCAB_POOL: LearningVocabItem[] = [
  { word: 'schedule', phonetic: '/ˈskedʒ.uːl/', translationUz: 'jadval', example: 'Our class schedule starts at nine in the morning.', dictationSentence: 'Our class schedule starts at nine in the morning.' },
  { word: 'improve', phonetic: '/ɪmˈpruːv/', translationUz: 'yaxshilamoq', example: 'Reading every evening helps you improve quickly.', dictationSentence: 'Reading every evening helps you improve quickly.' },
  { word: 'confident', phonetic: '/ˈkɒn.fɪ.dənt/', translationUz: "o'ziga ishongan", example: 'She feels confident when speaking in front of the group.', dictationSentence: 'She feels confident when speaking in front of the group.' },
  { word: 'prepare', phonetic: '/prɪˈpeər/', translationUz: 'tayyorlanmoq', example: 'We prepare our notes before the weekly quiz.', dictationSentence: 'We prepare our notes before the weekly quiz.' },
  { word: 'habit', phonetic: '/ˈhæb.ɪt/', translationUz: 'odat', example: 'Listening to short podcasts is a helpful daily habit.', dictationSentence: 'Listening to short podcasts is a helpful daily habit.' },
  { word: 'journey', phonetic: '/ˈdʒɜː.ni/', translationUz: 'sayohat', example: 'The train journey across the mountains took four hours.', dictationSentence: 'The train journey across the mountains took four hours.' },
  { word: 'explain', phonetic: '/ɪkˈspleɪn/', translationUz: 'tushuntirmoq', example: 'Could you explain this grammar rule with another example?', dictationSentence: 'Could you explain this grammar rule with another example?' },
  { word: 'decision', phonetic: '/dɪˈsɪʒ.ən/', translationUz: 'qaror', example: 'Joining the speaking club was a smart decision.', dictationSentence: 'Joining the speaking club was a smart decision.' },
  { word: 'arrive', phonetic: '/əˈraɪv/', translationUz: 'yetib kelmoq', example: 'Please arrive ten minutes early for your interview.', dictationSentence: 'Please arrive ten minutes early for your interview.' },
  { word: 'experience', phonetic: '/ɪkˈspɪə.ri.əns/', translationUz: 'tajriba', example: 'Working in a team gives students valuable experience.', dictationSentence: 'Working in a team gives students valuable experience.' },
  { word: 'advice', phonetic: '/ədˈvaɪs/', translationUz: 'maslahat', example: 'My mentor gave me practical advice on pronunciation.', dictationSentence: 'My mentor gave me practical advice on pronunciation.' },
  { word: 'solution', phonetic: '/səˈluː.ʃən/', translationUz: 'yechim', example: 'Together they found a simple solution to the problem.', dictationSentence: 'Together they found a simple solution to the problem.' },
  { word: 'neighborhood', phonetic: '/ˈneɪ.bə.hʊd/', translationUz: 'mahalla', example: 'Our neighborhood has a quiet library and a green park.', dictationSentence: 'Our neighborhood has a quiet library and a green park.' },
  { word: 'achieve', phonetic: '/əˈtʃiːv/', translationUz: 'erishmoq', example: 'Steady practice helps learners achieve strong results.', dictationSentence: 'Steady practice helps learners achieve strong results.' },
  { word: 'discuss', phonetic: '/dɪˈskʌs/', translationUz: 'muhokama qilmoq', example: 'In pairs, discuss your favorite book from this year.', dictationSentence: 'In pairs, discuss your favorite book from this year.' },
  { word: 'opportunity', phonetic: '/ˌɒp.əˈtjuː.nə.ti/', translationUz: 'imkoniyat', example: 'Every conversation is an opportunity to use new words.', dictationSentence: 'Every conversation is an opportunity to use new words.' },
];

const AUTHENTIC_GRAMMAR_DRILLS: Array<Omit<LearningExerciseItem, 'id' | 'points'>> = [
  {
    type: 'multiple_choice',
    prompt: 'She usually ___ to the library after her afternoon class.',
    options: ['goes', 'go', 'going', 'gone'],
    answer: 'goes',
    explanationUz: "Present Simple zamonida 3-shaxs birlik (she) bilan fe'lga -es qo'shiladi.",
  },
  {
    type: 'fill_blank',
    prompt: 'While we ___ (walk) to school, it suddenly started to rain.',
    answer: 'were walking',
    explanationUz: "O'tgan zamonda davom etib turgan harakat uchun Past Continuous (were walking) ishlatiladi.",
  },
  {
    type: 'sentence_build',
    prompt: 'Arrange the words to build a natural English sentence.',
    scrambledWords: ['always', 'coffee', 'drinks', 'before', 'he', 'work'],
    answer: 'He always drinks coffee before work.',
    explanationUz: "Frequency adverb (always) asosiy fe'ldan (drinks) oldin keladi.",
  },
  {
    type: 'sentence_correct',
    prompt: 'Correct the grammar mistake in this sentence.',
    incorrectSentence: "My friend don't live near the station anymore.",
    answer: "My friend doesn't live near the station anymore.",
    explanationUz: "3-shaxs birlik (My friend) inkor shaklida doesn't + V1 ishlatiladi.",
  },
  {
    type: 'picture_choice',
    prompt: 'Which word matches a quiet place where students borrow books and study?',
    imageHint: 'library_reading_room',
    options: ['library', 'airport', 'bakery', 'pharmacy'],
    answer: 'library',
    explanationUz: "Library — kitob olish va dars tayyorlash uchun mo'ljallangan kutubxona.",
  },
  {
    type: 'matching',
    prompt: 'Match each English verb with its Uzbek translation.',
    pairs: [
      { left: 'improve', right: 'yaxshilamoq' },
      { left: 'prepare', right: 'tayyorlanmoq' },
      { left: 'arrive', right: 'yetib kelmoq' },
    ],
    answer: 'improve-yaxshilamoq; prepare-tayyorlanmoq; arrive-yetib kelmoq',
    explanationUz: "Asosiy kundalik fe'llarning to'g'ri tarjimalari.",
  },
  {
    type: 'multiple_choice',
    prompt: 'Have you ___ visited Samarkand or Bukhara?',
    options: ['ever', 'yet', 'already', 'since'],
    answer: 'ever',
    explanationUz: "Present Perfect savol gaplarida hayotiy tajribani so'rash uchun 'ever' ishlatiladi.",
  },
  {
    type: 'fill_blank',
    prompt: 'If you study consistently, you ___ (pass) the unit exam easily.',
    answer: 'will pass',
    explanationUz: "First Conditional: If + Present Simple, will + V1.",
  },
  {
    type: 'sentence_build',
    prompt: 'Put the words in the correct order to form a polite question.',
    scrambledWords: ['you', 'could', 'repeat', 'please', 'question', 'the'],
    answer: 'Could you repeat the question, please?',
    explanationUz: "Xushmuomala iltimoslarda Could + Subject + V1 tartibi ishlatiladi.",
  },
  {
    type: 'sentence_correct',
    prompt: 'Fix the tense error in the sentence.',
    incorrectSentence: 'Yesterday I go to the cinema with my classmates.',
    answer: 'Yesterday I went to the cinema with my classmates.',
    explanationUz: "'Yesterday' aniq o'tgan vaqt bo'lgani uchun go fe'lining o'tgan shakli 'went' ishlatiladi.",
  },
  {
    type: 'picture_choice',
    prompt: 'Which object do travelers show at airport passport control?',
    imageHint: 'airport_passport_desk',
    options: ['passport', 'umbrella', 'notebook', 'helmet'],
    answer: 'passport',
    explanationUz: "Xalqaro parvozda pasport nazoratida 'passport' ko'rsatiladi.",
  },
  {
    type: 'multiple_choice',
    prompt: 'This grammar exercise is much ___ than the previous one.',
    options: ['clearer', 'more clearer', 'clearest', 'most clear'],
    answer: 'clearer',
    explanationUz: "Bir bo'g'inli sifatning qiyosiy darajasi -er qo'shimchasi bilan yasaladi (clearer).",
  },
  {
    type: 'fill_blank',
    prompt: 'She has lived in Tashkent ___ 2021.',
    answer: 'since',
    explanationUz: "Aniq boshlanish nuqtasi (2021) bilan 'since' predlogi qo'llaniladi.",
  },
  {
    type: 'sentence_build',
    prompt: 'Reorder the words to make a correct Present Continuous sentence.',
    scrambledWords: ['preparing', 'are', 'presentation', 'they', 'a', 'now'],
    answer: 'They are preparing a presentation now.',
    explanationUz: "Present Continuous: Subject + am/is/are + V-ing.",
  },
  {
    type: 'sentence_correct',
    prompt: 'Correct the preposition error in the sentence.',
    incorrectSentence: 'The English club meets in Friday evening.',
    answer: 'The English club meets on Friday evening.',
    explanationUz: "Hafta kunlari oldidan 'on' predlogi ishlatiladi (on Friday).",
  },
  {
    type: 'picture_choice',
    prompt: 'Which word describes a planned list of classes and lesson times?',
    imageHint: 'weekly_timetable_board',
    options: ['schedule', 'suitcase', 'recipe', 'bridge'],
    answer: 'schedule',
    explanationUz: "Schedule — darslar va mashg'ulotlar jadvali.",
  },
  {
    type: 'multiple_choice',
    prompt: 'There are ___ interesting articles in today’s student magazine.',
    options: ['several', 'much', 'little', 'an'],
    answer: 'several',
    explanationUz: "Sanaladigan ko'plik ot (articles) bilan 'several' ishlatiladi.",
  },
  {
    type: 'fill_blank',
    prompt: 'We are looking forward to ___ (meet) our new speaking partner.',
    answer: 'meeting',
    explanationUz: "'Look forward to' iborasidan keyin har doim gerund (V-ing) keladi.",
  },
  {
    type: 'sentence_correct',
    prompt: 'Fix the subject-verb agreement mistake.',
    incorrectSentence: 'Every students in this class have a workbook.',
    answer: 'Every student in this class has a workbook.',
    explanationUz: "'Every' dan keyin birlik ot (student) va birlik fe'l (has) keladi.",
  },
  {
    type: 'matching',
    prompt: 'Match each English noun with its Uzbek meaning.',
    pairs: [
      { left: 'decision', right: 'qaror' },
      { left: 'solution', right: 'yechim' },
      { left: 'advice', right: 'maslahat' },
    ],
    answer: 'decision-qaror; solution-yechim; advice-maslahat',
    explanationUz: "Muloqotda eng ko'p ishlatiladigan muhim otlar.",
  },
  {
    type: 'multiple_choice',
    prompt: 'You ___ bring a dictionary to the speaking club; we practice naturally.',
    options: ["don't have to", 'must not', 'cannot', 'should not to'],
    answer: "don't have to",
    explanationUz: "Majburiyat yo'qligini bildirish uchun 'don't have to' ishlatiladi.",
  },
  {
    type: 'sentence_build',
    prompt: 'Build a grammatical sentence using the past simple.',
    scrambledWords: ['finished', 'homework', 'she', 'her', 'early', 'yesterday'],
    answer: 'She finished her homework early yesterday.',
    explanationUz: "Ingliz tilida odatiy gap tartibi: Subject + Verb + Object + Manner + Time.",
  },
];

function extractAuthenticSentencesFromChunk(chunkText: string): string[] {
  return String(chunkText || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => {
      const words = s.split(/\s+/);
      return (
        words.length >= 6 &&
        words.length <= 22 &&
        /^[A-Z]/.test(s) &&
        !containsBannedStubText(s)
      );
    });
}

function buildExercisesFromChunkSentences(
  sentences: string[],
  unitNumber: number
): LearningExerciseItem[] {
  const created: LearningExerciseItem[] = [];
  for (let i = 0; i < Math.min(4, sentences.length); i += 1) {
    const sent = sentences[i];
    const words = sent.replace(/[.!?]+$/, '').split(/\s+/);
    const candidateIdx = words.findIndex((w) => /^[a-zA-Z]{5,}$/.test(w));
    if (candidateIdx >= 1) {
      const target = words[candidateIdx];
      const blanked = [...words];
      blanked[candidateIdx] = '___';
      created.push({
        id: `u${unitNumber}-chunk-fb-${i + 1}`,
        type: 'fill_blank',
        prompt: `Complete the sentence from your textbook unit: "${blanked.join(' ')}."`,
        answer: target,
        explanationUz: `Kitob matnidagi aniq so'z: "${target}".`,
        points: 10,
      });
    }
  }
  return created;
}

function mapAiKitToLearningExercises(
  kit: Record<string, any>,
  unitNumber: number
): LearningExerciseItem[] {
  const tiers = kit?.tiers && typeof kit.tiers === 'object' ? kit.tiers : {};
  const rawItems: any[] = [
    ...(Array.isArray(tiers.standard) ? tiers.standard : []),
    ...(Array.isArray(tiers.intermediate) ? tiers.intermediate : []),
    ...(Array.isArray(tiers.ielts_hard) ? tiers.ielts_hard : []),
  ];

  const mapped: LearningExerciseItem[] = [];
  rawItems.forEach((item, idx) => {
    const prompt = strVal(item?.prompt);
    const answer = strVal(item?.answer);
    if (!prompt || !answer) return;
    if (containsBannedStubText(prompt) || containsBannedStubText(answer)) return;

    const rawType = strVal(item?.type).toLowerCase();
    let type: LearningExerciseType = 'multiple_choice';
    if (rawType === 'fill_blank' || rawType === 'word_bank') type = 'fill_blank';
    else if (rawType === 'sentence_reorder') type = 'sentence_build';
    else if (rawType === 'error_correction') type = 'sentence_correct';
    else if (rawType === 'matching') type = 'matching';
    else if (rawType === 'mcq' || rawType === 'tfng') type = 'multiple_choice';

    const cleanOptions = Array.isArray(item?.options)
      ? item.options.map((o: any) => stripOptionPrefix(strVal(o))).filter(Boolean)
      : undefined;

    let resolvedAnswer = answer;
    if (type === 'multiple_choice' && cleanOptions && cleanOptions.length >= 2) {
      const letterIdx = ['A', 'B', 'C', 'D'].indexOf(answer.toUpperCase());
      if (letterIdx >= 0 && cleanOptions[letterIdx]) {
        resolvedAnswer = cleanOptions[letterIdx];
      }
    }

    mapped.push({
      id: `u${unitNumber}-ai-${idx + 1}`,
      type,
      prompt,
      options: cleanOptions,
      scrambledWords: Array.isArray(item?.scrambled_words)
        ? item.scrambled_words.map((w: any) => strVal(w)).filter(Boolean)
        : undefined,
      incorrectSentence: strVal(item?.incorrect_sentence) || undefined,
      pairs: Array.isArray(item?.pairs) ? item.pairs : undefined,
      answer: resolvedAnswer,
      explanationUz:
        strVal(item?.explanation_uz) || "Unit darsligi qoidasiga ko'ra to'g'ri javob.",
      points: 10,
    });
  });

  return mapped;
}

function buildDeterministicReadingPassage(
  unitTitle: string,
  chunkText: string,
  vocabItems: LearningVocabItem[]
): LearningReadingPassage {
  const cleanChunk = String(chunkText || '').replace(/\s+/g, ' ').trim();
  if (cleanChunk.length >= 220 && !containsBannedStubText(cleanChunk)) {
    const excerpt = cleanChunk.slice(0, 950);
    const sentences = extractAuthenticSentencesFromChunk(excerpt);
    const targetWords = vocabItems.slice(0, 8).map((v) => v.word);
    const questions: LearningReadingQuestion[] = [
      {
        id: 'rq-1',
        prompt: `What is the main topic discussed in "${unitTitle}"?`,
        expectedAnswer: sentences[0] || unitTitle,
        keywords: unitTitle.split(/\s+/).filter((w) => w.length >= 3),
      },
      {
        id: 'rq-2',
        prompt: 'Mention one important detail or example from the passage.',
        expectedAnswer: sentences[1] || sentences[0] || unitTitle,
        keywords: targetWords.slice(0, 4),
      },
      {
        id: 'rq-3',
        prompt: 'How can you apply the ideas from this unit in daily life?',
        expectedAnswer: `Using ${targetWords.slice(0, 3).join(', ')} in real conversations.`,
        keywords: targetWords.slice(0, 5),
      },
    ];
    return {
      title: `${unitTitle} — Reading Practice`,
      text: excerpt,
      targetWords,
      questions,
    };
  }

  return {
    title: `${unitTitle} — Everyday Fluency Story`,
    text:
      'Every morning at eight o’clock, Aziz reviews his weekly study schedule before leaving home. ' +
      'He believes that building a simple daily habit is the best way to improve his English and feel confident during group discussions. ' +
      'After classes, he visits the neighborhood library to read short articles, discuss new ideas with classmates, and prepare practical questions for his teacher. ' +
      'Because he makes smart decisions about his study time, he arrives ready for every speaking opportunity and achieves steady progress each week.',
    targetWords: ['schedule', 'habit', 'improve', 'confident', 'neighborhood', 'prepare', 'decision', 'achieve'],
    questions: [
      {
        id: 'rq-1',
        prompt: 'What does Aziz review every morning at eight o’clock?',
        expectedAnswer: 'He reviews his weekly study schedule.',
        keywords: ['weekly', 'study', 'schedule'],
      },
      {
        id: 'rq-2',
        prompt: 'Where does Aziz go after classes to read and discuss ideas?',
        expectedAnswer: 'He visits the neighborhood library.',
        keywords: ['neighborhood', 'library'],
      },
      {
        id: 'rq-3',
        prompt: 'Why does Aziz achieve steady progress each week?',
        expectedAnswer: 'Because he builds a daily habit and makes smart decisions about his study time.',
        keywords: ['habit', 'decisions', 'study', 'time'],
      },
    ],
  };
}

function buildExamQuestions(
  exercises: LearningExerciseItem[],
  vocabItems: LearningVocabItem[],
  unitNumber: number
): LearningExamQuestion[] {
  const exam: LearningExamQuestion[] = [];

  for (const ex of exercises) {
    if (exam.length >= 8) break;
    if (ex.options && ex.options.length >= 3) {
      exam.push({
        id: `u${unitNumber}-exam-${exam.length + 1}`,
        prompt: ex.prompt,
        options: ex.options.slice(0, 4),
        answer: ex.answer,
        explanationUz: ex.explanationUz,
      });
    }
  }

  for (let i = 0; i < vocabItems.length && exam.length < 12; i += 1) {
    const v = vocabItems[i];
    const distractors = vocabItems
      .filter((other) => other.word !== v.word && other.translationUz !== v.translationUz)
      .slice(0, 3)
      .map((d) => d.translationUz);
    if (distractors.length < 3) continue;
    const options = [v.translationUz, ...distractors];
    // Deterministic rotate so answer isn't always option 0
    const shift = (unitNumber + i) % options.length;
    const rotated = [...options.slice(shift), ...options.slice(0, shift)];
    exam.push({
      id: `u${unitNumber}-exam-${exam.length + 1}`,
      prompt: `Choose the accurate Uzbek meaning of "${v.word}":`,
      options: rotated,
      answer: v.translationUz,
      explanationUz: `"${v.word}" (${v.phonetic}) — ${v.translationUz}. Misol: ${v.example}`,
    });
  }

  return exam.slice(0, 12);
}

function isPackClean(pack: UnitLearningPack): boolean {
  if (!pack || !Array.isArray(pack.exercises) || pack.exercises.length < 15) return false;
  for (const ex of pack.exercises) {
    if (containsBannedStubText(ex.prompt) || containsBannedStubText(ex.answer)) return false;
  }
  return true;
}

/**
 * Builds or retrieves a cached UnitLearningPack from `book_unit_kits`.
 * Guarantees 0-token reuse on subsequent requests and zero banned stub questions.
 */
export async function buildUnitLearningPack(params: {
  bookId: string;
  bookTitle: string;
  unitNumber: number;
  unitTitle: string;
  chunkText?: string;
  pageStart?: number;
  pageEnd?: number;
  level?: string;
  skipDbCache?: boolean;
}): Promise<UnitLearningPack> {
  const bookId = strVal(params.bookId) || crypto.randomUUID();
  const bookTitle = strVal(params.bookTitle) || 'Blue English Coursebook';
  const unitNumber = Math.max(1, Math.round(Number(params.unitNumber || 1)));
  const unitTitle = strVal(params.unitTitle) || `Unit ${unitNumber}`;
  const chunkText = strVal(params.chunkText);

  // 1) 0-token cache check in `book_unit_kits`
  if (!params.skipDbCache) {
    try {
      const cachedRows = await sbOptionalGet(
        `book_unit_kits?book_id=eq.${encodeURIComponent(bookId)}&unit_number=eq.${unitNumber}&select=*&limit=1`
      );
      const cached = cachedRows[0];
      const storedPack = cached?.frozen_homework_json?.learningPack;
      if (storedPack && isPackClean(storedPack)) {
        return {
          ...storedPack,
          fromCache: true,
        };
      }
    } catch {
      // Proceed to generate
    }
  }

  // 2) Try AI frozen unit kit generation (only if NVIDIA key is present)
  let aiExercises: LearningExerciseItem[] = [];
  let aiVocab: LearningVocabItem[] = [];
  let summaryUz = `${bookTitle} — ${unitNumber}-bo'lim (${unitTitle}) bo'yicha to'liq interaktiv mashqlar, lug'at va Unit imtihoni.`;

  if (process.env.NVIDIA_API_KEY) {
    try {
      const generated = await generateFrozenUnitKitWithAI({
        bookId,
        bookTitle,
        unitNumber,
        unitTitle,
        pageStart: params.pageStart || 1,
        pageEnd: params.pageEnd || 8,
        unitText: chunkText,
        level: params.level || 'Pre-Intermediate',
      });
      if (generated.ok && generated.kit) {
        aiExercises = mapAiKitToLearningExercises(generated.kit, unitNumber);
        if (strVal(generated.kit.summary_uz)) {
          summaryUz = strVal(generated.kit.summary_uz);
        }
        if (Array.isArray(generated.kit.vocab_items)) {
          aiVocab = generated.kit.vocab_items
            .map((v: any) => ({
              word: strVal(v?.word),
              phonetic: strVal(v?.phonetic),
              translationUz: strVal(v?.translation_uz),
              example: strVal(v?.example),
              dictationSentence: strVal(v?.dictation_sentence || v?.example),
            }))
            .filter(
              (v: LearningVocabItem) =>
                v.word && v.translationUz && !containsBannedStubText(v.word)
            );
        }
      }
    } catch {
      // Fall back to deterministic authentic generator
    }
  }

  // 3) Combine AI items + authentic chunk drills + curated English grammar/vocab drills -> 22..28 items
  const chunkSentences = extractAuthenticSentencesFromChunk(chunkText);
  const chunkExercises = buildExercisesFromChunkSentences(chunkSentences, unitNumber);

  const exercises: LearningExerciseItem[] = [...aiExercises, ...chunkExercises];
  const shiftOffset = ((unitNumber - 1) * 3) % AUTHENTIC_GRAMMAR_DRILLS.length;

  for (let i = 0; i < AUTHENTIC_GRAMMAR_DRILLS.length && exercises.length < 24; i += 1) {
    const template =
      AUTHENTIC_GRAMMAR_DRILLS[(i + shiftOffset) % AUTHENTIC_GRAMMAR_DRILLS.length];
    exercises.push({
      id: `u${unitNumber}-ex-${exercises.length + 1}`,
      ...template,
      points: 10,
    });
  }

  // Guarantee zero banned stub text
  const cleanExercises = exercises
    .filter((ex) => !containsBannedStubText(ex.prompt) && !containsBannedStubText(ex.answer))
    .slice(0, 30);

  // Build 15..25 vocabulary items
  const vocabMap = new Map<string, LearningVocabItem>();
  for (const v of [...aiVocab, ...AUTHENTIC_VOCAB_POOL]) {
    const key = v.word.toLowerCase();
    if (!vocabMap.has(key)) vocabMap.set(key, v);
  }
  const vocabItems = Array.from(vocabMap.values()).slice(0, 20);

  const examQuestions = buildExamQuestions(cleanExercises, vocabItems, unitNumber);
  const readingPassage = buildDeterministicReadingPassage(unitTitle, chunkText, vocabItems);

  const pack: UnitLearningPack = {
    bookId,
    bookTitle,
    unitNumber,
    unitTitle,
    summaryUz,
    exercises: cleanExercises,
    examQuestions,
    vocabItems,
    readingPassage,
    fromCache: false,
    generatedAt: new Date().toISOString(),
  };

  // 4) Persist once in `book_unit_kits` for future 0-token reuse
  if (!params.skipDbCache) {
    try {
      await sbRest('book_unit_kits?on_conflict=book_id,unit_number', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: {
          book_id: bookId,
          unit_number: unitNumber,
          unit_title: unitTitle.slice(0, 240),
          page_start: Math.max(1, numVal(params.pageStart, 1)),
          page_end: Math.max(1, numVal(params.pageEnd, 8)),
          summary_uz: summaryUz,
          recommended_test_types: [
            'picture_choice',
            'sentence_build',
            'sentence_correct',
            'fill_blank',
            'multiple_choice',
            'matching',
          ],
          frozen_homework_json: { learningPack: pack },
          frozen_vocab_json: vocabItems,
        },
      });
    } catch {
      // Non-fatal if parent book_id is not in library_books FK (e.g., catalog_books)
    }
  }

  return pack;
}
