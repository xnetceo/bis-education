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
      title: 'Past Simple — O‘tgan oddiy zamon',
      steps: [
        {
          id: 's1',
          action: 'write_title',
          color: 'blue',
          text: 'PAST SIMPLE (O‘tgan oddiy zamon)',
          narrationUz: 'Past Simple — o‘tgan zamonda tugagan aniq harakatlarni ifodalaydi.',
          durationMs: 2400,
        },
        {
          id: 's2',
          action: 'write_formula',
          color: 'blue',
          text: 'Subject + V2 / V-ed  |  Savol: Did + Subject + V1?',
          narrationUz: 'Darak gapda fe’lning ikkinchi shakli (V2) yoki -ed qo‘shimchasi ishlatiladi. Savolda esa Did dan keyin fe’l V1 bo‘ladi.',
          durationMs: 3200,
        },
        {
          id: 's3',
          action: 'write_example',
          color: 'green',
          text: 'She visited Samarkand yesterday.',
          narrationUz: 'To‘g‘ri misol: She visited Samarkand yesterday — U kecha Samarqandga bordi.',
          narrationEn: 'She visited Samarkand yesterday.',
          durationMs: 2800,
        },
        {
          id: 's4',
          action: 'underline_green',
          color: 'green',
          text: 'Did you go to school? → Yes, I went.',
          narrationUz: 'Did ishlatilganda "go" o‘zgarmaydi, javobda esa "went" bo‘ladi.',
          narrationEn: 'Did you go to school? Yes, I went.',
          durationMs: 3000,
        },
        {
          id: 's5',
          action: 'cross_out_mistake',
          color: 'red',
          text: 'Did she went home?',
          secondaryText: 'Did she go home?',
          narrationUz: 'Keng tarqalgan xato: "Did she went" deyish xato. Did bor joyda fe’l asosiy shaklga qaytadi: Did she go home?',
          durationMs: 3200,
        },
        {
          id: 's6',
          action: 'highlight_yellow',
          color: 'amber',
          text: 'Signal so‘zlar: yesterday · last week · two days ago · in 2024',
          narrationUz: 'Bu signal so‘zlarni ko‘rsangiz, darhol Past Simple zamonini tanlang.',
          durationMs: 2600,
        },
      ],
      quickCheck: {
        question: 'Qaysi savol gapi grammatik jihatdan to‘g‘ri?',
        options: ['Did he played football?', 'Did he play football?', 'Does he played football?'],
        correctIndex: 1,
        explanationUz: 'Savolda "Did" qatnashgani uchun fe’l V1 ("play") shaklida keladi.',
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
          narrationUz: 'Birinchi marta aytilayotgan birlik ot oldidan a yoki an, aniq ma’lum narsa oldidan the qo‘yiladi.',
          durationMs: 3000,
        },
        {
          id: 's3',
          action: 'write_example',
          color: 'green',
          text: 'I saw a book. The book was very interesting.',
          narrationUz: 'Birinchi gapda "a book" (biror kitob), ikkinchisida o‘sha aniq kitob — "The book".',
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
          narrationUz: 'Dunyoda yagona narsalar oldidan har doim the artikli qo‘yiladi.',
          durationMs: 2600,
        },
      ],
      quickCheck: {
        question: 'Bo‘sh joyga to‘g‘ri artiklni tanlang: "He waited for ___ hour."',
        options: ['a', 'an', 'the'],
        correctIndex: 1,
        explanationUz: '"hour" so‘zida "h" o‘qilmaydi, unli tovush bilan boshlangani uchun "an hour" bo‘ladi.',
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
        narrationUz: 'He, She, It olmoshlari bilan darak gapda fe’l oxiriga -s yoki -es qo‘shimchasi qo‘shiladi.',
        durationMs: 3200,
      },
      {
        id: 's3',
        action: 'write_example',
        color: 'green',
        text: 'She studies English every morning.',
        narrationUz: 'To‘g‘ri misol: She studies English every morning — U har kuni ertalab ingliz tili o‘qiydi.',
        narrationEn: 'She studies English every morning.',
        durationMs: 2800,
      },
      {
        id: 's4',
        action: 'underline_green',
        color: 'green',
        text: 'Does he work here? → Yes, he does.',
        narrationUz: 'Savolda "Does" ishlatilganda asosiy fe’ldan "-s" tushib qoladi: Does he work?',
        narrationEn: 'Does he work here? Yes, he does.',
        durationMs: 2900,
      },
      {
        id: 's5',
        action: 'cross_out_mistake',
        color: 'red',
        text: 'He go to school every day.',
        secondaryText: 'He goes to school every day.',
        narrationUz: 'Ko‘p uchraydigan xato: "He go" emas, uchinchi shaxs birlik bo‘lgani uchun "He goes" bo‘lishi shart.',
        durationMs: 3200,
      },
      {
        id: 's6',
        action: 'draw_arrow',
        color: 'red',
        text: 'He / She / It  ⟶  do not (✗)  ⟶  does not / doesn‘t (✓)',
        narrationUz: 'Inkor gapda He, She, It bilan don‘t emas, doesn‘t qo‘llaniladi.',
        durationMs: 2600,
      },
      {
        id: 's7',
        action: 'highlight_yellow',
        color: 'amber',
        text: 'Signal so‘zlar: always · usually · often · every day · sometimes',
        narrationUz: 'Bu signal so‘zlar harakatning takrorlanishini ko‘rsatadi va Present Simple talab qiladi.',
        durationMs: 2600,
      },
    ],
    quickCheck: {
      question: 'To‘g‘ri variantni tanlang: "My sister ___ coffee every morning."',
      options: ['drink', 'drinks', 'drinking'],
      correctIndex: 1,
      explanationUz: '"My sister" = She (3-shaxs birlik), shuning uchun fe’lga -s qo‘shiladi: drinks.',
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
      ? "Test javoblaringiz tekshirildi. Keyingi safar matn mazmunini kamida 2 ta to‘liq gap bilan yozib bering."
      : scorePct >= 85
        ? "Ajoyib! Matnning asosiy g‘oyasini aniq tushundingiz va savollarga to‘g‘ri javob berdingiz."
        : "Yaxshi urinish! Xato ketgan savollarni matn ichidan qayta tekshirib chiqing.";

  return {
    correctCount,
    totalQuestions: questions.length,
    scorePct,
    coinsEarned,
    feedbackUz,
  };
}

/* ============================================================================
 * Deterministic fallback datasets (used seamlessly if backend endpoints are
 * still being deployed in parallel by other agents).
 * ============================================================================ */

export const DEMO_HOME_FEED = {
  student: {
    name: 'Azizbek Karimov',
    groupName: 'Pre-Intermediate B1',
    bookTitle: 'English File Pre-Intermediate',
    crystals: 480,
    coins: 265,
    streakDays: 6,
    stars: 42,
    unreadNotifications: 2,
  },
  notifications: [
    {
      id: 'n1',
      title: 'Yangi qo‘shimcha dars biriktirildi',
      body: 'Ustozingiz "Unit 3: Past Simple Irregular Verbs" qo‘shimcha mashqini qo‘shdi.',
      time: '2 soat oldin',
      unread: true,
    },
    {
      id: 'n2',
      title: 'Speaking Club shanba kuni 16:00 da',
      body: 'Joyingizni oldindan band qilib qo‘ying va +30 kristall oling.',
      time: 'Kecha',
      unread: true,
    },
  ],
  stories: [
    {
      id: 'st-1',
      title: 'Speaking Day',
      badge: 'Bugun',
      accent: 'blue',
      headline: 'Juma kungi Speaking Club — "Travel & Airport"',
      description: 'Native speaker va ustozlar bilan 60 daqiqalik jonli inglizcha suhbat. Barcha darajalar uchun ochiq.',
      ctaLabel: 'Tadbirga yozilish',
      ctaAction: 'event:ev-speaking',
    },
    {
      id: 'st-2',
      title: 'Top Reyting',
      badge: 'Haftalik',
      accent: 'amber',
      headline: 'Hafta yetakchisi +150 tanga yutib oladi',
      description: 'Har bir yakunlangan unit va Movie Listening bosqichi sizga qo‘shimcha kristall va tanga beradi.',
      ctaLabel: 'Reytingni ko‘rish',
      ctaAction: 'route:/student/ranking',
    },
    {
      id: 'st-3',
      title: 'Kino Klubi',
      badge: 'Yangi',
      accent: 'emerald',
      headline: 'Kino Listening: "The Pursuit of Happyness"',
      description: 'Har bir jumlani eshitib yozing, talaffuzni mustahkamlang va 100% tushunishga erishing.',
      ctaLabel: 'Kino mashqiga o‘tish',
      ctaAction: 'route:/student/library',
    },
    {
      id: 'st-4',
      title: 'AI Doska',
      badge: '24/7',
      accent: 'sky',
      headline: 'Tushunmagan grammatikani AI Doskada ko‘ring',
      description: 'Ustoz kabi rangli marker bilan bosqichma-bosqich chizib, o‘zbek tilida ovozli tushuntirib beradi.',
      ctaLabel: 'AI Ustozni ochish',
      ctaAction: 'route:/student/ai-tutor',
    },
  ],
  paymentReminder: {
    daysUntilPayment: 6,
    amountUzs: 650000,
    bonusCoins: 100,
    dueDateLabel: '18-dekabr',
  },
  currentUnit: {
    unitKey: 'unit-2-present-continuous',
    bookTitle: 'English File Pre-Intermediate',
    unitNumber: 2,
    title: 'Unit 2 · Daily Routines & Present Simple',
    progressPct: 68,
    completedSteps: 4,
    totalSteps: 6,
  },
  redListAlert: {
    active: true,
    unitKey: 'extra-past-simple-drill',
    title: 'Majburiy qo‘shimcha dars: Past Simple Drill',
    teacherName: 'Dilshod ustoz',
    deadlineLabel: 'Ertaga, 20:00 gacha',
    message: 'Muddatdan oldin bajarmasangiz, nazorat ro‘yxatiga (Red List) tushasiz.',
  },
  events: [
    {
      id: 'ev-movie',
      title: 'Movie Day Club',
      category: 'Listening',
      dateLabel: 'Shanba · 15:00',
      location: 'Chilonzor filiali · 204-xona',
      seatsLeft: 7,
      rsvped: false,
    },
    {
      id: 'ev-reading',
      title: 'Reading Day Workshop',
      category: 'Reading',
      dateLabel: 'Yakshanba · 11:00',
      location: 'Asosiy kutubxona zali',
      seatsLeft: 12,
      rsvped: true,
    },
    {
      id: 'ev-speaking',
      title: 'Speaking Day · Debate',
      category: 'Speaking',
      dateLabel: 'Juma · 17:30',
      location: 'Blue Lounge · 3-qavat',
      seatsLeft: 5,
      rsvped: false,
    },
  ],
};

export const DEMO_LEARNING_PATH = {
  bookTitle: 'English File Pre-Intermediate',
  level: 'Pre-Intermediate (A2–B1)',
  overallProgressPct: 44,
  redListWarning: DEMO_HOME_FEED.redListAlert,
  units: [
    {
      unitNumber: 1,
      title: 'Unit 1 · Introductions & Be Verb',
      progressPct: 100,
      nodes: [
        {
          unitKey: 'unit-1-vocab',
          title: 'Tanishuv so‘zlari',
          subtitle: '6 ta mashq · 5 daq',
          kind: 'lesson',
          status: 'completed',
          progressPct: 100,
          stars: 3,
        },
        {
          unitKey: 'unit-1-grammar',
          title: 'To Be & Olmoshlar',
          subtitle: '6 ta mashq · 7 daq',
          kind: 'lesson',
          status: 'completed',
          progressPct: 100,
          stars: 3,
        },
        {
          unitKey: 'unit-1-exam',
          title: 'Unit 1 · EXAM',
          subtitle: 'Yakuniy sinov · 2x kristall',
          kind: 'exam',
          status: 'completed',
          progressPct: 100,
          stars: 3,
        },
      ],
    },
    {
      unitNumber: 2,
      title: 'Unit 2 · Daily Routines & Present Simple',
      progressPct: 50,
      nodes: [
        {
          unitKey: 'unit-2-daily-words',
          title: 'Kun tartibi lug‘ati',
          subtitle: '6 ta mashq · 6 daq',
          kind: 'lesson',
          status: 'completed',
          progressPct: 100,
          stars: 3,
        },
        {
          unitKey: 'unit-2-present-continuous',
          title: 'Present Simple & -s qoidasi',
          subtitle: '6 ta mashq · Hozirgi bosqich',
          kind: 'lesson',
          status: 'current',
          progressPct: 68,
          stars: 1,
        },
        {
          unitKey: 'extra-past-simple-drill',
          title: 'Ustoz qo‘shimcha darsi: Past Simple',
          subtitle: 'Majburiy · Muddat: Ertaga 20:00',
          kind: 'extra_mandatory',
          status: 'current',
          progressPct: 0,
          deadlineLabel: 'Ertaga, 20:00',
          stars: 0,
        },
        {
          unitKey: 'unit-2-exam',
          title: 'Unit 2 · EXAM',
          subtitle: 'Oldingi bosqichni tugating',
          kind: 'exam',
          status: 'locked',
          progressPct: 0,
          stars: 0,
        },
      ],
    },
    {
      unitNumber: 3,
      title: 'Unit 3 · Travel & Past Experiences',
      progressPct: 0,
      nodes: [
        {
          unitKey: 'unit-3-travel-vocab',
          title: 'Aeroport va sayohat',
          subtitle: 'Yopiq bosqich',
          kind: 'lesson',
          status: 'locked',
          progressPct: 0,
          stars: 0,
        },
        {
          unitKey: 'unit-3-exam',
          title: 'Unit 3 · EXAM',
          subtitle: 'Yakuniy sinov',
          kind: 'exam',
          status: 'locked',
          progressPct: 0,
          stars: 0,
        },
      ],
    },
  ],
};

export const DEMO_UNIT_EXERCISES: Record<string, { title: string; isExam?: boolean; exercises: ExerciseItem[] }> = {
  default: {
    title: 'Unit 2 · Present Simple & Daily Routines',
    isExam: false,
    exercises: [
      {
        id: 'ex-1',
        type: 'picture_choice',
        prompt: 'Eshiting va to‘g‘ri kartochkani tanlang: "I drink coffee every morning."',
        audioText: 'I drink coffee every morning.',
        options: [
          { id: 'coffee', label: 'Morning Coffee', sublabel: 'Ertalab qahva ichish', icon: 'coffee' },
          { id: 'train', label: 'Take a Train', sublabel: 'Poyezdga chiqish', icon: 'train' },
          { id: 'book', label: 'Read a Book', sublabel: 'Kitob o‘qish', icon: 'book' },
          { id: 'sleep', label: 'Go to Sleep', sublabel: 'Uxlashga yotish', icon: 'moon' },
        ],
        correctAnswer: 'coffee',
        explanationUz: '"drink coffee every morning" — har kuni ertalab qahva ichish degani.',
        topicTag: 'Present Simple Vocabulary',
      },
      {
        id: 'ex-2',
        type: 'sentence_build',
        prompt: 'So‘zlardan to‘g‘ri inglizcha gap tuzing: "U har kuni ingliz tili o‘qiydi."',
        tiles: ['studies', 'She', 'day', 'English', 'every'],
        correctAnswer: ['She', 'studies', 'English', 'every', 'day'],
        explanationUz: 'Inglizcha gap tartibi: Ega (She) + Fe’l (studies) + To‘ldiruvchi (English) + Vaqt (every day).',
        topicTag: 'Present Simple',
      },
      {
        id: 'ex-3',
        type: 'sentence_correct',
        prompt: 'Quyidagi gapdagi xatoni toping va to‘g‘ri shaklini yozing:',
        sentence: 'He go to school by bus every morning.',
        correctAnswer: 'He goes to school by bus every morning.',
        explanationUz: 'He (3-shaxs birlik) bilan "go" emas, "-es" qo‘shilib "goes" bo‘ladi.',
        topicTag: 'Present Simple -s/-es',
      },
      {
        id: 'ex-4',
        type: 'fill_blank',
        prompt: 'Bo‘sh joyni to‘g‘ri yordamchi fe’l bilan to‘ldiring: "___ your brother live in Tashkent?"',
        correctAnswer: ['Does'],
        explanationUz: '"your brother" = He (3-shaxs birlik) bo‘lgani uchun savol "Does" bilan boshlanadi.',
        topicTag: 'Present Simple Questions',
      },
      {
        id: 'ex-5',
        type: 'multiple_choice',
        prompt: 'To‘g‘ri inkor gapni tanlang:',
        options: [
          { id: 'a', label: 'She don’t like spicy food.' },
          { id: 'b', label: 'She doesn’t likes spicy food.' },
          { id: 'c', label: 'She doesn’t like spicy food.' },
          { id: 'd', label: 'She not like spicy food.' },
        ],
        correctAnswer: 'c',
        explanationUz: '"doesn’t" dan keyin asosiy fe’l V1 ("like") shaklida keladi, -s qo‘shilmaydi.',
        topicTag: 'Present Simple Negatives',
      },
      {
        id: 'ex-6',
        type: 'matching',
        prompt: 'Inglizcha iboralarni o‘zbekcha tarjimasi bilan juftlang:',
        pairs: [
          { id: 'p1', left: 'wake up early', right: 'erta uyg‘onmoq' },
          { id: 'p2', left: 'take notes', right: 'qayd yozib bormoq' },
          { id: 'p3', left: 'miss the bus', right: 'avtobusdan qolib ketmoq' },
          { id: 'p4', left: 'on time', right: 'o‘z vaqtida' },
        ],
        correctAnswer: {
          p1: 'erta uyg‘onmoq',
          p2: 'qayd yozib bormoq',
          p3: 'avtobusdan qolib ketmoq',
          p4: 'o‘z vaqtida',
        },
        explanationUz: 'Kundalik iboralarni birikma (collocation) sifatida yodlash nutqni tezlashtiradi.',
        topicTag: 'Daily Collocations',
      },
    ],
  },
  'extra-past-simple-drill': {
    title: 'Qo‘shimcha dars · Past Simple Drill',
    isExam: false,
    exercises: [
      {
        id: 'ps-1',
        type: 'fill_blank',
        prompt: 'Bo‘sh joyga "go" fe’lining o‘tgan zamon shaklini yozing: "We ___ to the museum yesterday."',
        correctAnswer: ['went'],
        explanationUz: '"go" noto‘g‘ri fe’l bo‘lib, Past Simple shakli "went" bo‘ladi.',
        topicTag: 'Past Simple',
      },
      {
        id: 'ps-2',
        type: 'sentence_correct',
        prompt: 'Savoldagi xatoni to‘g‘rilab yozing:',
        sentence: 'Did you saw the movie last night?',
        correctAnswer: 'Did you see the movie last night?',
        explanationUz: 'Savolda "Did" borligi uchun asosiy fe’l V1 ("see") holatiga qaytadi.',
        topicTag: 'Past Simple Questions',
      },
      {
        id: 'ps-3',
        type: 'sentence_build',
        prompt: 'Gap tuzing: "U kecha uy vazifasini tugatdi."',
        tiles: ['finished', 'homework', 'He', 'his', 'yesterday'],
        correctAnswer: ['He', 'finished', 'his', 'homework', 'yesterday'],
        explanationUz: 'To‘g‘ri tartib: He finished his homework yesterday.',
        topicTag: 'Past Simple',
      },
    ],
  },
};

export const DEMO_VOCAB_WORDS = [
  {
    id: 'v1',
    word: 'confident',
    phonetic: '/ˈkɒn.fɪ.dənt/',
    translationUz: 'o‘ziga ishongan',
    exampleEn: 'She feels ___ when speaking English.',
    fullExampleEn: 'She feels confident when speaking English.',
    optionsUz: ['o‘ziga ishongan', 'shoshqaloq', 'kamtar', 'charchagan'],
    srsBox: 1,
  },
  {
    id: 'v2',
    word: 'schedule',
    phonetic: '/ˈʃed.juːl/',
    translationUz: 'jadval, kun tartibi',
    exampleEn: 'Let me check my ___ for tomorrow.',
    fullExampleEn: 'Let me check my schedule for tomorrow.',
    optionsUz: ['jadval, kun tartibi', 'manzil', 'hisob-kitob', 'taklifnoma'],
    srsBox: 0,
  },
  {
    id: 'v3',
    word: 'improve',
    phonetic: '/ɪmˈpruːv/',
    translationUz: 'yaxshilamoq, rivojlantirmoq',
    exampleEn: 'Daily practice will ___ your listening skills.',
    fullExampleEn: 'Daily practice will improve your listening skills.',
    optionsUz: ['yaxshilamoq, rivojlantirmoq', 'unutmoq', 'kechiktirmoq', 'tekshirmoq'],
    srsBox: 2,
  },
  {
    id: 'v4',
    word: 'luggage',
    phonetic: '/ˈlʌɡ.ɪdʒ/',
    translationUz: 'yuk, chamadonlar',
    exampleEn: 'Please do not leave your ___ unattended.',
    fullExampleEn: 'Please do not leave your luggage unattended.',
    optionsUz: ['yuk, chamadonlar', 'chipta', 'pasport', 'navbat'],
    srsBox: 1,
  },
  {
    id: 'v5',
    word: 'recommend',
    phonetic: '/ˌrek.əˈmend/',
    translationUz: 'tavsiya qilmoq',
    exampleEn: 'Can you ___ a good book to read?',
    fullExampleEn: 'Can you recommend a good book to read?',
    optionsUz: ['tavsiya qilmoq', 'so‘ramoq', 'tushuntirmoq', 'tashakkur aytmoq'],
    srsBox: 0,
  },
];

export const DEMO_MEDIA_LAB = {
  movies: [
    {
      id: 'movie-pursuit',
      title: 'The Pursuit of Happyness · Job Interview',
      level: 'Intermediate (B1)',
      durationLabel: '01:24',
      rewardCrystals: 45,
      rewardCoins: 30,
      videoUrl: '',
      description: 'Intervyudagi ishonchli dialoglarni jumla-jumla eshitib yozing.',
      segments: [
        {
          id: 'seg-1',
          index: 1,
          startSec: 0,
          endSec: 6,
          speaker: 'Chris Gardner',
          textEn: 'I am the type of person who finds the answer.',
          translationUz: 'Men javobni albatta topadigan inson toifasidanman.',
        },
        {
          id: 'seg-2',
          index: 2,
          startSec: 6,
          endSec: 12,
          speaker: 'Interviewer',
          textEn: 'What would you say if a guy walked in without a shirt?',
          translationUz: 'Agar bir kishi ko‘ylaksiz kirib kelsa, nima degan bo‘lardingiz?',
        },
        {
          id: 'seg-3',
          index: 3,
          startSec: 12,
          endSec: 18,
          speaker: 'Chris Gardner',
          textEn: 'He must have had on some really nice pants.',
          translationUz: 'Uning juda chiroyli shimi bo‘lsa kerak, degan bo‘lardim.',
        },
      ],
    },
    {
      id: 'movie-airport',
      title: 'London Heathrow · Check-in Scene',
      level: 'Elementary (A2)',
      durationLabel: '00:58',
      rewardCrystals: 35,
      rewardCoins: 25,
      videoUrl: '',
      description: 'Aeroport ro‘yxatdan o‘tish suhbatida real talaffuzni mashq qiling.',
      segments: [
        {
          id: 'a-1',
          index: 1,
          startSec: 0,
          endSec: 5,
          speaker: 'Agent',
          textEn: 'Good morning, may I see your passport and ticket?',
          translationUz: 'Xayrli tong, pasport va chiptangizni ko‘rsam maylimi?',
        },
        {
          id: 'a-2',
          index: 2,
          startSec: 5,
          endSec: 11,
          speaker: 'Passenger',
          textEn: 'Here you go. Could I have a window seat please?',
          translationUz: 'Marhamat. Menga deraza yonidan joy bera olasizmi?',
        },
      ],
    },
  ],
  readings: [
    {
      id: 'read-habits',
      title: 'The Power of Small Daily Habits',
      author: 'Blue Graded Reader · B1',
      readTimeMin: 4,
      rewardCoins: 25,
      paragraphs: [
        'Many learners believe that mastering English requires studying for five hours every weekend. In reality, short and consistent daily sessions create much stronger memory connections.',
        'When you spend just twenty minutes each morning listening to real dialogue and reviewing ten useful words, your brain treats English as a natural daily tool rather than a difficult school exam.',
      ],
      glossary: {
        mastering: 'mukammal o‘zlashtirish',
        requires: 'talab qiladi',
        consistent: 'muntazam, uzluksiz',
        connections: 'bog‘lanishlar',
        dialogue: 'suhbat, dialog',
        reviewing: 'takrorlash',
        useful: 'foydali',
        natural: 'tabiiy',
        rather: 'ko‘ra, aksincha',
        difficult: 'qiyin',
        memory: 'xotira',
        sessions: 'mashg‘ulotlar',
      } as Record<string, string>,
      questions: [
        {
          id: 'rq-1',
          question: 'Muallifga ko‘ra ingliz tilini o‘rganishda nima samaraliroq?',
          options: [
            'Faqat dam olish kunlari 5 soat o‘qish',
            'Har kuni qisqa va muntazam mashq qilish',
            'Faqat grammatika qoidalarini yodlash',
          ],
          correctIndex: 1,
        },
        {
          id: 'rq-2',
          question: 'Har kuni ertalab 20 daqiqa mashq qilish miyaga qanday ta’sir qiladi?',
          options: [
            'Ingliz tilini tabiiy kundalik vosita sifatida qabul qiladi',
            'Imtihon qo‘rquvini oshiradi',
            'So‘zlarni tezroq unutishga olib keladi',
          ],
          correctIndex: 0,
        },
      ],
    },
  ],
  podcasts: [
    {
      id: 'pod-1',
      title: 'Ordering Coffee Like a Local',
      level: 'A2–B1',
      duration: '02:15',
      host: 'Emma & Liam',
      transcriptEn:
        'Hi there! Welcome to Blue Roasters. Today we practice natural phrases for ordering coffee. Instead of saying "Give me coffee", try "Could I get an iced latte with oat milk, please?" It sounds polite and completely natural.',
      translationUz:
        'Salom! Blue Roasters qahvaxonasiga xush kelibsiz. Bugun qahva buyurtma qilishdagi tabiiy iboralarni mashq qilamiz. "Give me coffee" o‘rniga "Could I get an iced latte with oat milk, please?" deb ayting.',
    },
    {
      id: 'pod-2',
      title: '5 Phrases for Job Interviews',
      level: 'B1–B2',
      duration: '03:05',
      host: 'Daniel Brooks',
      transcriptEn:
        'When an interviewer asks about your strengths, avoid one-word answers. Say: "One of my key strengths is staying calm under pressure and communicating clearly with my team."',
      translationUz:
        'Suhbatdosh kuchli tomonlaringiz haqida so‘raganda bir so‘z bilan javob bermang. "Mening asosiy kuchli tomonim — bosim ostida xotirjam qolish va jamoa bilan aniq muloqot qilish" deb ayting.',
    },
  ],
};

export const DEMO_SPEAKER_PERSONAS = [
  {
    id: 'doctor',
    title: 'Shifokor',
    roleEn: 'Clinic Doctor',
    scenarioUz: 'Shikoyatlarni tushuntirish va retsept so‘rash',
    openingEn: 'Hello! Please have a seat. What brings you to the clinic today?',
    sampleHintEn: 'I have had a sore throat and a mild fever since yesterday.',
  },
  {
    id: 'police',
    title: 'Politsiyachi',
    roleEn: 'City Police Officer',
    scenarioUz: 'Yo‘qolgan buyum haqida xabar berish va yo‘l so‘rash',
    openingEn: 'Good afternoon. Officer Miller speaking. How can I help you today?',
    sampleHintEn: 'Excuse me, I lost my backpack near the central metro station.',
  },
  {
    id: 'airport',
    title: 'Aeroport nazorati',
    roleEn: 'Passport Control Officer',
    scenarioUz: 'Sayohat maqsadi va yuk haqida savol-javob',
    openingEn: 'Good evening. Passport, please. What is the purpose of your visit?',
    sampleHintEn: 'I am here for a two-week language course and sightseeing.',
  },
  {
    id: 'waiter',
    title: 'Kafe ofitsianti',
    roleEn: 'Cafe Waiter',
    scenarioUz: 'Taom buyurtma qilish va hisob so‘rash',
    openingEn: 'Welcome to Blue Bistro! Are you ready to order, or would you like a few more minutes?',
    sampleHintEn: 'Could I have a grilled chicken salad and a sparkling water, please?',
  },
  {
    id: 'hr',
    title: 'Ishga suhbat (HR)',
    roleEn: 'HR Recruiter',
    scenarioUz: 'O‘zini tanishtirish va tajriba haqida gapirish',
    openingEn: 'Thanks for coming in today. Could you briefly tell me about yourself and your goals?',
    sampleHintEn: 'I am a fast learner who enjoys solving problems and working in a team.',
  },
  {
    id: 'hotel',
    title: 'Mehmonxona qabulxonasi',
    roleEn: 'Hotel Receptionist',
    scenarioUz: 'Xona band qilish va nonushta vaqtini so‘rash',
    openingEn: 'Good evening and welcome to Grand Hotel. Do you have a reservation with us?',
    sampleHintEn: 'Yes, I booked a single room for three nights under Azizbek Karimov.',
  },
  {
    id: 'shop',
    title: 'Do‘kon sotuvchisi',
    roleEn: 'Store Assistant',
    scenarioUz: 'O‘lcham so‘rash, narx va chegirma haqida suhbat',
    openingEn: 'Hi there! Let me know if you are looking for a specific size or color.',
    sampleHintEn: 'Do you have this jacket in medium, and can I try it on?',
  },
  {
    id: 'ielts',
    title: 'IELTS Examiner',
    roleEn: 'IELTS Speaking Examiner',
    scenarioUz: 'Part 1 & Part 2 akademik savol-javob mashqi',
    openingEn: 'Let us talk about your hometown. What do you like most about living there?',
    sampleHintEn: 'What I appreciate most is the friendly community and modern parks.',
  },
];

export const DEMO_RANKING = {
  myRank: 4,
  myCrystals: 480,
  myStars: 42,
  scopes: {
    group: [
      { id: 'r1', name: 'Madina Rustamova', group: 'Pre-Intermediate B1', crystals: 720, stars: 58, streak: 14, isMe: false },
      { id: 'r2', name: 'Javohir Toshmatov', group: 'Pre-Intermediate B1', crystals: 645, stars: 51, streak: 9, isMe: false },
      { id: 'r3', name: 'Sevara Alimova', group: 'Pre-Intermediate B1', crystals: 560, stars: 47, streak: 8, isMe: false },
      { id: 'r4', name: 'Azizbek Karimov', group: 'Pre-Intermediate B1', crystals: 480, stars: 42, streak: 6, isMe: true },
      { id: 'r5', name: 'Sardorbek Qodirov', group: 'Pre-Intermediate B1', crystals: 410, stars: 36, streak: 4, isMe: false },
      { id: 'r6', name: 'Nilufar Xasanova', group: 'Pre-Intermediate B1', crystals: 355, stars: 30, streak: 5, isMe: false },
    ],
    center: [
      { id: 'c1', name: 'Kamola Nazarova', group: 'IELTS-204', crystals: 1140, stars: 92, streak: 22, isMe: false },
      { id: 'c2', name: 'Bekzod Rahimov', group: 'Upper-Int B2', crystals: 980, stars: 84, streak: 18, isMe: false },
      { id: 'c3', name: 'Madina Rustamova', group: 'Pre-Intermediate B1', crystals: 720, stars: 58, streak: 14, isMe: false },
      { id: 'c4', name: 'Azizbek Karimov', group: 'Pre-Intermediate B1', crystals: 480, stars: 42, streak: 6, isMe: true },
      { id: 'c5', name: 'Dilnoza Ergasheva', group: 'Elementary A2', crystals: 440, stars: 38, streak: 7, isMe: false },
    ],
    global: [
      { id: 'g1', name: 'Shahzod Mirzayev', group: 'Yunusobod · IELTS', crystals: 1580, stars: 121, streak: 31, isMe: false },
      { id: 'g2', name: 'Kamola Nazarova', group: 'Chilonzor · IELTS', crystals: 1140, stars: 92, streak: 22, isMe: false },
      { id: 'g3', name: 'Zarina Tursunova', group: 'Samarqand · B2', crystals: 1090, stars: 88, streak: 19, isMe: false },
      { id: 'g4', name: 'Azizbek Karimov', group: 'Chilonzor · B1', crystals: 480, stars: 42, streak: 6, isMe: true },
    ],
  },
};

export const DEMO_SHOP = {
  coinBalance: 265,
  items: [
    {
      id: 'item-book-1',
      title: 'Atomic Habits (English Original)',
      category: 'Kitoblar',
      priceCoins: 180,
      stock: 6,
      description: 'Ingliz tilini rivojlantirish va odat shakllantirish bo‘yicha bestseller kitob.',
    },
    {
      id: 'item-acc-1',
      title: 'Blue Thermos Bottle 500ml',
      category: 'Aksessuarlar',
      priceCoins: 220,
      stock: 11,
      description: 'Issiq va sovuqni 12 soat saqlaydigan mat qora Blue termos.',
    },
    {
      id: 'item-acc-2',
      title: 'Wireless Study Earbuds',
      category: 'Aksessuarlar',
      priceCoins: 650,
      stock: 4,
      description: 'Kino Listening va Podkastlar uchun qulay shovqinni kamaytiruvchi quloqchin.',
    },
    {
      id: 'item-phone-1',
      title: 'Redmi Note 14 Pro',
      category: 'Smartfonlar',
      priceCoins: 4200,
      stock: 2,
      description: 'Yilning eng faol o‘quvchilari uchun katta sovg‘a smartfon.',
    },
    {
      id: 'item-laptop-1',
      title: 'MacBook Air M3 (13-inch)',
      category: 'Noutbuklar',
      priceCoins: 12500,
      stock: 1,
      description: 'Blue Learning App eng yuqori bosqich sovrini — MacBook Air.',
    },
    {
      id: 'item-book-2',
      title: 'IELTS Vocabulary Band 8.0 Set',
      category: 'Kitoblar',
      priceCoins: 140,
      stock: 9,
      description: 'Flashcardlar va audio mashqlar bilan to‘liq IELTS lug‘at to‘plami.',
    },
  ],
  history: [
    {
      id: 'ord-1',
      title: 'Blue Premium Notebook & Pen',
      priceCoins: 90,
      status: 'Topshirilgan',
      dateLabel: '02-dekabr',
    },
  ],
};

export const DEMO_REFERRALS = {
  inviteCode: 'BLUE-AZIZ26',
  inviteUrl: 'https://blue.uz/join/BLUE-AZIZ26',
  bonusPerActiveFriend: 150,
  totalEarnedCoins: 300,
  friends: [
    { id: 'f1', name: 'Jasur Abdullayev', status: 'active', joinedLabel: '14-noyabr', earnedCoins: 150 },
    { id: 'f2', name: 'Malika Oripova', status: 'active', joinedLabel: '28-noyabr', earnedCoins: 150 },
    { id: 'f3', name: 'Otabek Sultonov', status: 'trial', joinedLabel: 'Kecha', earnedCoins: 0 },
  ],
};

export const DEMO_STUDENT_AUDIT = {
  studentName: 'Azizbek Karimov',
  groupName: 'Pre-Intermediate B1',
  currentUnit: 'Unit 2 · Present Simple & Daily Routines',
  unitProgressPct: 68,
  completedExercisesCount: 24,
  totalExercisesCount: 36,
  crystals: 480,
  coins: 265,
  streakDays: 6,
  missedWords: [
    { word: 'schedule', misses: 4, translationUz: 'jadval' },
    { word: 'luggage', misses: 3, translationUz: 'yuk, chamadon' },
    { word: 'recommend', misses: 3, translationUz: 'tavsiya qilmoq' },
    { word: 'confident', misses: 2, translationUz: 'o‘ziga ishongan' },
  ],
  skillScores: {
    movieListeningPct: 88,
    movieSegmentsDone: 5,
    readingAvgPct: 82,
    readingCount: 3,
    aiSpeakerTurns: 14,
    aiSpeakerAvgPct: 84,
  },
  extraLessons: [
    {
      id: 'ex-l1',
      title: 'Past Simple Irregular Verbs Drill',
      deadlineLabel: 'Ertaga, 20:00',
      completed: false,
      overdue: true,
    },
    {
      id: 'ex-l2',
      title: 'Unit 1 Vocab Review',
      deadlineLabel: '05-dekabr',
      completed: true,
      overdue: false,
    },
  ],
  redListStatus: {
    inRedList: true,
    reason: 'Qo‘shimcha "Past Simple Irregular Verbs Drill" darsi muddati yaqinlashdi (bajarilmagan).',
  },
};
