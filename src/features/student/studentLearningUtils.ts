/**
 * Pure, framework-free learning logic and deterministic educational datasets
 * for the Blue Student Learning App.
 */

export type ExerciseType =
  | 'picture_choice'
  | 'sentence_build'
  | 'sentence_correct'
  | 'fill_blank'
  | 'multiple_choice'
  | 'matching';

export interface ExerciseItem {
  id: string;
  type: ExerciseType;
  prompt: string;
  audioText?: string;
  sentence?: string;
  options?: Array<{ id: string; label: string; sublabel?: string; icon?: string }>;
  tiles?: string[];
  pairs?: Array<{ id: string; left: string; right: string }>;
  correctAnswer: string | string[] | Record<string, string>;
  explanationUz: string;
  topicTag: string;
}

export interface DictationCheckResult {
  passed: boolean;
  accuracyPct: number;
  expectedWords: string[];
  typedWords: string[];
  matchedCount: number;
  hintNextWord: string;
}

export interface SrsBoxState {
  box: number;
  labelUz: string;
  nextReviewDays: number;
  mastered: boolean;
}

export interface WhiteboardStep {
  id: string;
  action:
    | 'write_title'
    | 'write_formula'
    | 'write_example'
    | 'underline_green'
    | 'cross_out_mistake'
    | 'draw_arrow'
    | 'highlight_yellow';
  color: 'blue' | 'green' | 'red' | 'amber';
  text: string;
  secondaryText?: string;
  narrationUz: string;
  narrationEn?: string;
  durationMs: number;
}

export interface WhiteboardLesson {
  topic: string;
  title: string;
  steps: WhiteboardStep[];
  quickCheck: {
    question: string;
    options: string[];
    correctIndex: number;
    explanationUz: string;
  };
}

export function normalizeEnglishText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

/**
 * Evaluates Movie Dictation or Vocab audio typing.
 * Passes when combined word/character similarity >= 85%.
 */
export function calculateDictationSimilarity(
  expected: string,
  typed: string,
  passThreshold = 85
): DictationCheckResult {
  const normExpected = normalizeEnglishText(expected);
  const normTyped = normalizeEnglishText(typed);

  const expectedWords = normExpected ? normExpected.split(' ') : [];
  const typedWords = normTyped ? normTyped.split(' ') : [];

  if (!normExpected) {
    return {
      passed: false,
      accuracyPct: 0,
      expectedWords: [],
      typedWords,
      matchedCount: 0,
      hintNextWord: '',
    };
  }

  let matchedCount = 0;
  let hintNextWord = '';
  for (let i = 0; i < expectedWords.length; i += 1) {
    if (typedWords[i] === expectedWords[i]) {
      matchedCount += 1;
    } else if (!hintNextWord) {
      hintNextWord = expectedWords[i];
    }
  }

  const maxLen = Math.max(normExpected.length, normTyped.length, 1);
  const charSim = Math.max(0, 1 - levenshteinDistance(normExpected, normTyped) / maxLen);
  const wordSim = expectedWords.length > 0 ? matchedCount / expectedWords.length : 0;
  const accuracyPct = normTyped
    ? Math.round((charSim * 0.55 + wordSim * 0.45) * 100)
    : 0;

  return {
    passed: accuracyPct >= passThreshold,
    accuracyPct,
    expectedWords,
    typedWords,
    matchedCount,
    hintNextWord: hintNextWord || expectedWords[0] || '',
  };
}

/**
 * Evaluates any of the 6 Blue Learning App exercise types.
 */
export function evaluateExerciseAnswer(
  exercise: ExerciseItem,
  userAnswer: unknown
): { isCorrect: boolean; correctDisplay: string } {
  if (!exercise) return { isCorrect: false, correctDisplay: '' };

  if (exercise.type === 'matching') {
    const expectedMap = (exercise.correctAnswer || {}) as Record<string, string>;
    const userMap = (userAnswer || {}) as Record<string, string>;
    const keys = Object.keys(expectedMap);
    const isCorrect =
      keys.length > 0 && keys.every((key) => String(userMap[key] || '') === String(expectedMap[key]));
    const correctDisplay = keys
      .map((k) => {
        const pair = exercise.pairs?.find((p) => p.id === k);
        return pair ? `${pair.left} → ${pair.right}` : `${k} → ${expectedMap[k]}`;
      })
      .join(' · ');
    return { isCorrect, correctDisplay };
  }

  if (exercise.type === 'sentence_build') {
    const expectedSentence = Array.isArray(exercise.correctAnswer)
      ? exercise.correctAnswer.join(' ')
      : String(exercise.correctAnswer || '');
    const userSentence = Array.isArray(userAnswer)
      ? userAnswer.join(' ')
      : String(userAnswer || '');
    const isCorrect = normalizeEnglishText(userSentence) === normalizeEnglishText(expectedSentence);
    return { isCorrect, correctDisplay: expectedSentence };
  }

  if (exercise.type === 'sentence_correct' || exercise.type === 'fill_blank') {
    const allowed = Array.isArray(exercise.correctAnswer)
      ? exercise.correctAnswer
      : [String(exercise.correctAnswer || '')];
    const normUser = normalizeEnglishText(String(userAnswer || ''));
    const isCorrect = allowed.some((ans) => normalizeEnglishText(ans) === normUser);
    return { isCorrect, correctDisplay: allowed[0] || '' };
  }

  // picture_choice | multiple_choice
  const expected = String(exercise.correctAnswer || '');
  const isCorrect = String(userAnswer || '') === expected;
  const opt = exercise.options?.find((o) => o.id === expected);
  return { isCorrect, correctDisplay: opt ? opt.label : expected };
}

const SRS_LABELS = [
  { box: 0, labelUz: 'Yangi', nextReviewDays: 0, mastered: false },
  { box: 1, labelUz: '1-kun', nextReviewDays: 1, mastered: false },
  { box: 2, labelUz: '3-kun', nextReviewDays: 3, mastered: false },
  { box: 3, labelUz: 'Yodlandi ✓', nextReviewDays: 7, mastered: true },
];

export function computeSrsBoxTransition(currentBox: number, isCorrect: boolean): SrsBoxState {
  const safeBox = Math.max(0, Math.min(3, Number(currentBox) || 0));
  const nextBox = isCorrect ? Math.min(3, safeBox + 1) : Math.max(0, safeBox - 1);
  return SRS_LABELS[nextBox];
}

export function getSrsBoxMeta(box: number): SrsBoxState {
  const safeBox = Math.max(0, Math.min(3, Number(box) || 0));
  return SRS_LABELS[safeBox];
}

export function computeUnitRewards(params: {
  correctCount: number;
  totalCount: number;
  isExam?: boolean;
}) {
  const total = Math.max(1, Number(params.totalCount) || 1);
  const correct = Math.max(0, Math.min(total, Number(params.correctCount) || 0));
  const accuracyPct = Math.round((correct / total) * 100);
  const multiplier = params.isExam ? 2 : 1;
  const crystals = Math.max(10, Math.round((accuracyPct / 2.5) * multiplier));
  const coins = Math.max(5, Math.round((correct * 4 + (accuracyPct >= 80 ? 10 : 0)) * multiplier));
  return { accuracyPct, crystals, coins };
}

export function sortChatsWithPins<T extends { key: string; updatedAt?: string }>(
  chats: T[],
  pinnedKeys: string[]
): T[] {
  const pinnedSet = new Set(pinnedKeys || []);
  return [...(chats || [])].sort((a, b) => {
    const aPin = pinnedSet.has(a.key) ? 1 : 0;
    const bPin = pinnedSet.has(b.key) ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;
    return 0;
  });
}

export function buildLocalWhiteboardLesson(rawQuestion: string, topicHint = ''): WhiteboardLesson {
  const q = String(rawQuestion || '').trim();
  const lower = `${q} ${topicHint}`.toLowerCase();

  if (lower.includes('past') || lower.includes('yesterday') || lower.includes('did')) {
    return {
      topic: 'Past Simple',
      title: "Past Simple — O'tgan oddiy zamon",
      steps: [
        {
          id: 's1',
          action: 'write_title',
          color: 'blue',
          text: "PAST SIMPLE (O'tgan oddiy zamon)",
          narrationUz: "Past Simple — o'tgan zamonda tugagan aniq harakatlarni ifodalaydi.",
          durationMs: 2400,
        },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: 'Subject + V2 / V-ed  |  Savol: Did + Subject + V1?',
          narrationUz: "Darak gapda fe'lning ikkinchi shakli (V2) yoki -ed qo'shimchasi ishlatiladi. Savolda esa Did dan keyin fe'l V1 bo'ladi.",
          durationMs: 3200,
        },
        {
          id: 's3',
          action: 'write_example',
          color: 'green',
          text: 'She visited Samarkand yesterday.',
          narrationUz: "To'g'ri misol: She visited Samarkand yesterday — U kecha Samarqandga bordi.",
          narrationEn: 'She visited Samarkand yesterday.',
          durationMs: 2800,
        },
        {
          id: 's4',
          action: 'underline_green',
          color: 'green',
          text: 'Did you go to school? → Yes, I went.',
          narrationUz: 'Did ishlatilganda "go" o\'zgarmaydi, javobda esa "went" bo\'ladi.',
          narrationEn: 'Did you go to school? Yes, I went.',
          durationMs: 3000,
        },
        {
          id: 's5',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'Did she went home?',
          secondaryText: 'Did she go home?',
          narrationUz: 'Keng tarqalgan xato: "Did she went" deyish xato. Did bor joyda fe\'l asosiy shaklga qaytadi: Did she go home?',
          durationMs: 3200,
        },
        {
          id: 's6',
          action: 'highlight_yellow',
          color: 'amber',
          text: "Signal so'zlar: yesterday · last week · two days ago · in 2024",
          narrationUz: "Bu signal so'zlarni ko'rsangiz, darhol Past Simple zamonini tanlang.",
          durationMs: 2600,
        },
      ],
      quickCheck: {
        question: "Qaysi savol gapi grammatik jihatdan to'g'ri?",
        options: ['Did he played football?', 'Did he play football?', 'Does he played football?'],
        correctIndex: 1,
        explanationUz: 'Savolda "Did" qatnashgani uchun fe\'l V1 ("play") shaklida keladi.',
      },
    };
  }

  if (lower.includes('article') || lower.includes('a / an') || lower.includes('the')) {
    return {
      topic: 'Articles (a / an / the)',
      title: 'Artikllar: a / an / the qoidasi',
      steps: [
        {
          id: 's1',
          action: 'write_title',
          color: 'blue',
          text: 'ARTICLES: A / AN / THE',
          narrationUz: 'Ingliz tilida artikllar otning aniq yoki noaniq ekanini bildiradi.',
          durationMs: 2400,
        },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: 'a + undosh tovush  |  an + unli tovush  |  the + aniq narsa',
          narrationUz: "Birinchi marta aytilayotgan birlik ot oldidan a yoki an, aniq ma'lum narsa oldidan the qo'yiladi.",
          durationMs: 3000,
        },
        {
          id: 's3',
          action: 'write_example',
          color: 'green',
          text: 'I saw a book. The book was very interesting.',
          narrationUz: 'Birinchi gapda "a book" (biror kitob), ikkinchisida o\'sha aniq kitob — "The book".',
          narrationEn: 'I saw a book. The book was very interesting.',
          durationMs: 3000,
        },
        {
          id: 's4',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'an university / a hour',
          secondaryText: 'a university / an hour',
          narrationUz: 'Harfga emas, talaffuz tovushiga qarang: "university" [yu] bilan boshlanadi — "a", "hour" [auə] — "an".',
          durationMs: 3200,
        },
        {
          id: 's5',
          action: 'highlight_yellow',
          color: 'amber',
          text: 'Eslab qoling: yagona narsalar bilan doim THE (the sun, the moon, the sky)',
          narrationUz: "Dunyoda yagona narsalar oldidan har doim the artikli qo'yiladi.",
          durationMs: 2600,
        },
      ],
      quickCheck: {
        question: 'Bo\'sh joyga to\'g\'ri artiklni tanlang: "He waited for ___ hour."',
        options: ['a', 'an', 'the'],
        correctIndex: 1,
        explanationUz: '"hour" so\'zida "h" o\'qilmaydi, unli tovush bilan boshlangani uchun "an hour" bo\'ladi.',
      },
    };
  }

  return {
    topic: topicHint || 'Present Simple',
    title: q ? `Doska tushuntiruvi: ${q.slice(0, 48)}` : 'Present Simple — Hozirgi oddiy zamon',
    steps: [
      {
        id: 's1',
        action: 'write_title',
        color: 'blue',
        text: 'PRESENT SIMPLE (Hozirgi oddiy zamon)',
        narrationUz: 'Present Simple — doimiy odatlar, kun tartibi va umumiy haqiqatlar uchun ishlatiladi.',
        durationMs: 2400,
      },
      {
        id: 's2',
        action: 'write_formula',
        color: 'blue',
        text: 'I / You / We / They + V1   |   He / She / It + V1-s (-es)',
        narrationUz: "He, She, It olmoshlari bilan darak gapda fe'l oxiriga -s yoki -es qo'shimchasi qo'shiladi.",
        durationMs: 3200,
      },
      {
        id: 's3',
        action: 'write_example',
        color: 'green',
        text: 'She studies English every morning.',
        narrationUz: "To'g'ri misol: She studies English every morning — U har kuni ertalab ingliz tili o'qiydi.",
        narrationEn: 'She studies English every morning.',
        durationMs: 2800,
      },
      {
        id: 's4',
        action: 'underline_green',
        color: 'green',
        text: 'Does he work here? → Yes, he does.',
        narrationUz: 'Savolda "Does" ishlatilganda asosiy fe\'ldan "-s" tushib qoladi: Does he work?',
        narrationEn: 'Does he work here? Yes, he does.',
        durationMs: 2900,
      },
      {
        id: 's5',
        action: 'cross_out_mistake',
        color: 'red',
        text: 'He go to school every day.',
        secondaryText: 'He goes to school every day.',
        narrationUz: 'Ko\'p uchraydigan xato: "He go" emas, uchinchi shaxs birlik bo\'lgani uchun "He goes" bo\'lishi shart.',
        durationMs: 3200,
      },
      {
        id: 's6',
        action: 'draw_arrow',
        color: 'red',
        text: "He / She / It  ⟶  do not (✗)  ⟶  does not / doesn't (✓)",
        narrationUz: "Inkor gapda He, She, It bilan don't emas, doesn't qo'llaniladi.",
        durationMs: 2600,
      },
      {
        id: 's7',
        action: 'highlight_yellow',
        color: 'amber',
        text: "Signal so'zlar: always · usually · often · every day · sometimes",
        narrationUz: "Bu signal so'zlar harakatning takrorlanishini ko'rsatadi va Present Simple talab qiladi.",
        durationMs: 2600,
      },
    ],
    quickCheck: {
      question: 'To\'g\'ri variantni tanlang: "My sister ___ coffee every morning."',
      options: ['drink', 'drinks', 'drinking'],
      correctIndex: 1,
      explanationUz: '"My sister" = She (3-shaxs birlik), shuning uchun fe\'lga -s qo\'shiladi: drinks.',
    },
  };
}

export function evaluateReadingSubmission(params: {
  summaryText: string;
  answers: Record<string, number>;
  questions: Array<{ id: string; correctIndex: number }>;
}) {
  const questions = params.questions || [];
  let correctCount = 0;
  questions.forEach((q) => {
    if (Number(params.answers?.[q.id]) === q.correctIndex) correctCount += 1;
  });
  const quizPct = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 100;
  const wordCount = String(params.summaryText || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const summaryBonus = wordCount >= 12 ? 20 : wordCount >= 6 ? 12 : 5;
  const scorePct = Math.min(100, Math.round(quizPct * 0.8 + summaryBonus));
  const coinsEarned = Math.max(10, Math.round(scorePct / 4));
  const feedbackUz =
    wordCount < 6
      ? "Test javoblaringiz tekshirildi. Keyingi safar matn mazmunini kamida 2 ta to'liq gap bilan yozib bering."
      : scorePct >= 85
        ? "Ajoyib! Matnning asosiy g'oyasini aniq tushundingiz va savollarga to'g'ri javob berdingiz."
        : "Yaxshi urinish! Xato ketgan savollarni matn ichidan qayta tekshirib chiqing.";

  return {
    correctCount,
    totalQuestions: questions.length,
    scorePct,
    coinsEarned,
    feedbackUz,
  };
}

