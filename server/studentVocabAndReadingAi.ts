/**
 * Blue Education — Student Reading Comprehension, Movie Dictation & Anti-Cheat Vocab AI
 *
 * Pure deterministic evaluators with optional NVIDIA NIM semantic enrichment
 * and graceful offline fallback. Zero external side-effects in pure functions.
 */

import { callNvidiaChat } from './nvidiaClient.ts';

export type DictationTokenStatus = 'correct' | 'missing' | 'wrong' | 'extra';

export interface DictationDiffToken {
  expected?: string;
  actual?: string;
  status: DictationTokenStatus;
}

export interface DictationComparisonResult {
  expected: string;
  actual: string;
  normalizedExpected: string[];
  normalizedActual: string[];
  matchedWords: number;
  totalExpectedWords: number;
  accuracyPct: number;
  passed: boolean;
  diffTokens: DictationDiffToken[];
  missingWords: string[];
  wrongWords: string[];
  feedbackUz: string;
}

export interface ReadingQuestionInput {
  id?: string;
  prompt: string;
  expectedAnswer: string;
  keywords?: string[];
}

export interface ReadingAnswerInput {
  questionId?: string;
  answer: string;
}

export interface ReadingQuestionEvaluation {
  questionId: string;
  prompt: string;
  studentAnswer: string;
  expectedAnswer: string;
  isCorrect: boolean;
  scorePct: number;
  feedbackUz: string;
}

export interface ReadingSubmissionResult {
  scorePct: number;
  summaryScorePct: number;
  questionsScorePct: number;
  isCopyPasted: boolean;
  copyPasteRatio: number;
  understoodWordsCount: number;
  weakWords: string[];
  feedbackUz: string;
  questionResults: ReadingQuestionEvaluation[];
  passed: boolean;
}

export type VocabRecallMode = 'audio_type' | 'speak_recall' | 'context';

export interface VocabRecallInput {
  mode: VocabRecallMode;
  expectedWord: string;
  translationUz?: string;
  studentInput: string;
  responseMs?: number;
  maxHonestMs?: number;
  useAi?: boolean;
}

export interface VocabRecallResult {
  mode: VocabRecallMode;
  expectedWord: string;
  studentInput: string;
  passed: boolean;
  scorePct: number;
  spellingAccuracyPct: number;
  isHonestRecall: boolean;
  timedOut: boolean;
  responseMs: number;
  feedbackUz: string;
  grammarOk?: boolean;
  meaningOk?: boolean;
}

const CONTRACTION_MAP: Record<string, string> = {
  "ain't": 'is not',
  "aren't": 'are not',
  "can't": 'cannot',
  "cannot": 'can not',
  "couldn't": 'could not',
  "didn't": 'did not',
  "doesn't": 'does not',
  "don't": 'do not',
  "hadn't": 'had not',
  "hasn't": 'has not',
  "haven't": 'have not',
  "he'd": 'he would',
  "he'll": 'he will',
  "he's": 'he is',
  "here's": 'here is',
  "how's": 'how is',
  "i'd": 'i would',
  "i'll": 'i will',
  "i'm": 'i am',
  "i've": 'i have',
  "isn't": 'is not',
  "it'd": 'it would',
  "it'll": 'it will',
  "it's": 'it is',
  "let's": 'let us',
  "ma'am": 'madam',
  "mightn't": 'might not',
  "mustn't": 'must not',
  "needn't": 'need not',
  "shan't": 'shall not',
  "she'd": 'she would',
  "she'll": 'she will',
  "she's": 'she is',
  "shouldn't": 'should not',
  "that's": 'that is',
  "there's": 'there is',
  "they'd": 'they would',
  "they'll": 'they will',
  "they're": 'they are',
  "they've": 'they have',
  "wasn't": 'was not',
  "we'd": 'we would',
  "we'll": 'we will',
  "we're": 'we are',
  "we've": 'we have',
  "weren't": 'were not',
  "what's": 'what is',
  "where's": 'where is',
  "who's": 'who is',
  "won't": 'will not',
  "wouldn't": 'would not',
  "you'd": 'you would',
  "you'll": 'you will',
  "you're": 'you are',
  "you've": 'you have',
  "gonna": 'going to',
  "wanna": 'want to',
  "gotta": 'got to',
};

const ENGLISH_STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'about', 'against', 'between',
  'into', 'through', 'during', 'before', 'after', 'above', 'below', 'from',
  'up', 'down', 'out', 'off', 'over', 'under', 'again', 'further', 'then',
  'once', 'here', 'there', 'when', 'where', 'why', 'how', 'all', 'any', 'both',
  'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not',
  'only', 'own', 'same', 'so', 'than', 'too', 'very', 'can', 'will', 'just',
  'should', 'now', 'and', 'but', 'or', 'if', 'because', 'as', 'until', 'while',
  'i', 'me', 'my', 'we', 'our', 'you', 'your', 'he', 'him', 'his', 'she', 'her',
  'it', 'its', 'they', 'them', 'their', 'this', 'that', 'these', 'those', 'do',
  'does', 'did', 'have', 'has', 'had', 'would', 'could', 'also',
]);

export function normalizeEnglishTokens(text: string): string[] {
  const cleaned = String(text || '')
    .replace(/[\u2018\u2019\u201B\u0060]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[-—–]/g, ' ')
    .toLowerCase();

  const rawWords = cleaned
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter(Boolean);

  const expanded: string[] = [];
  for (const word of rawWords) {
    const mapped = CONTRACTION_MAP[word];
    if (mapped) {
      expanded.push(...mapped.split(' '));
      continue;
    }
    if (word.endsWith("'s") && word.length > 2) {
      expanded.push(word.slice(0, -2), 'is');
      continue;
    }
    expanded.push(word.replace(/'/g, ''));
  }
  return expanded.filter(Boolean);
}

export function levenshteinDistance(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const prev = new Array<number>(t.length + 1);
  const curr = new Array<number>(t.length + 1);
  for (let j = 0; j <= t.length; j += 1) prev[j] = j;

  for (let i = 1; i <= s.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j += 1) prev[j] = curr[j];
  }
  return prev[t.length];
}

export function wordSimilarity(a: string, b: string): number {
  const left = a.toLowerCase().trim();
  const right = b.toLowerCase().trim();
  if (!left && !right) return 1;
  if (!left || !right) return 0;
  if (left === right) return 1;
  const dist = levenshteinDistance(left, right);
  const maxLen = Math.max(left.length, right.length);
  return Math.max(0, 1 - dist / maxLen);
}

function simplifiedPhoneticKey(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  return w
    .replace(/^kn/, 'n')
    .replace(/^wr/, 'r')
    .replace(/^ps/, 's')
    .replace(/ph/g, 'f')
    .replace(/gh/g, '')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kw')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/z/g, 's')
    .replace(/v/g, 'f')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/[aeiouy]+/g, 'a');
}

/**
 * Smart word-by-word comparison for Movie Listening dictation.
 * Handles punctuation, case, and English contractions ("don't" === "do not").
 * Passes when accuracyPct >= 85%.
 */
export function compareDictationSentence(
  expected: string,
  actual: string
): DictationComparisonResult {
  const expTokens = normalizeEnglishTokens(expected);
  const actTokens = normalizeEnglishTokens(actual);

  if (expTokens.length === 0) {
    return {
      expected: String(expected || ''),
      actual: String(actual || ''),
      normalizedExpected: [],
      normalizedActual: actTokens,
      matchedWords: 0,
      totalExpectedWords: 0,
      accuracyPct: actTokens.length === 0 ? 100 : 0,
      passed: actTokens.length === 0,
      diffTokens: [],
      missingWords: [],
      wrongWords: [],
      feedbackUz: "Tekshirish uchun kutilgan gap topilmadi.",
    };
  }

  // Optimal alignment via DP (Needleman-Wunsch / Levenshtein at token level)
  const m = expTokens.length;
  const n = actTokens.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const subCost = expTokens[i - 1] === actTokens[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j - 1] + subCost,
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1
      );
    }
  }

  const diffTokens: DictationDiffToken[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (
      i > 0 &&
      j > 0 &&
      dp[i][j] === dp[i - 1][j - 1] + (expTokens[i - 1] === actTokens[j - 1] ? 0 : 1)
    ) {
      if (expTokens[i - 1] === actTokens[j - 1]) {
        diffTokens.push({
          expected: expTokens[i - 1],
          actual: actTokens[j - 1],
          status: 'correct',
        });
      } else {
        diffTokens.push({
          expected: expTokens[i - 1],
          actual: actTokens[j - 1],
          status: 'wrong',
        });
      }
      i -= 1;
      j -= 1;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      diffTokens.push({ expected: expTokens[i - 1], status: 'missing' });
      i -= 1;
    } else {
      diffTokens.push({ actual: actTokens[j - 1], status: 'extra' });
      j -= 1;
    }
  }
  diffTokens.reverse();

  let matchedWords = 0;
  let extraPenalty = 0;
  const missingWords: string[] = [];
  const wrongWords: string[] = [];

  for (const tok of diffTokens) {
    if (tok.status === 'correct') {
      matchedWords += 1;
    } else if (tok.status === 'missing' && tok.expected) {
      missingWords.push(tok.expected);
    } else if (tok.status === 'wrong' && tok.expected) {
      wrongWords.push(tok.expected);
    } else if (tok.status === 'extra') {
      extraPenalty += 0.35;
    }
  }

  const effectiveScore = Math.max(0, matchedWords - extraPenalty);
  const accuracyPct = Math.max(0, Math.min(100, Math.round((effectiveScore / m) * 100)));
  const passed = accuracyPct >= 85;

  const feedbackUz = passed
    ? accuracyPct === 100
      ? "Ajoyib! Gapni 100% aniq eshitib yozdingiz. Keyingi sahna ochildi!"
      : `Yaxshi natija (${accuracyPct}%). Keyingi gap ochildi!`
    : `Aniqlik ${accuracyPct}% (o'tish uchun kamida 85% kerak). ${
        missingWords.length > 0 ? `Qolib ketgan so'zlar: ${missingWords.slice(0, 4).join(', ')}. ` : ''
      }${wrongWords.length > 0 ? `Xato yozilgan so'zlar: ${wrongWords.slice(0, 4).join(', ')}.` : ''}`.trim();

  return {
    expected: String(expected || ''),
    actual: String(actual || ''),
    normalizedExpected: expTokens,
    normalizedActual: actTokens,
    matchedWords,
    totalExpectedWords: m,
    accuracyPct,
    passed,
    diffTokens,
    missingWords,
    wrongWords,
    feedbackUz,
  };
}

function extractContentWords(text: string): string[] {
  return normalizeEnglishTokens(text).filter(
    (w) => w.length >= 3 && !ENGLISH_STOPWORDS.has(w) && !/^\d+$/.test(w)
  );
}

function computeCopyPasteRatio(passage: string, summary: string): number {
  const pTokens = normalizeEnglishTokens(passage);
  const sTokens = normalizeEnglishTokens(summary);
  if (sTokens.length < 6 || pTokens.length < 6) return 0;

  const shingleSize = Math.min(5, sTokens.length);
  const passageShingles = new Set<string>();
  for (let i = 0; i <= pTokens.length - shingleSize; i += 1) {
    passageShingles.add(pTokens.slice(i, i + shingleSize).join(' '));
  }

  let matchedShingles = 0;
  const totalShingles = Math.max(1, sTokens.length - shingleSize + 1);
  for (let i = 0; i <= sTokens.length - shingleSize; i += 1) {
    const sh = sTokens.slice(i, i + shingleSize).join(' ');
    if (passageShingles.has(sh)) matchedShingles += 1;
  }
  return Number((matchedShingles / totalShingles).toFixed(2));
}

function scoreSingleReadingAnswer(
  q: ReadingQuestionInput,
  studentAnswer: string
): ReadingQuestionEvaluation {
  const qId = String(q.id || q.prompt.slice(0, 24));
  const rawAns = String(studentAnswer || '').trim();
  const expected = String(q.expectedAnswer || '').trim();

  if (!rawAns) {
    return {
      questionId: qId,
      prompt: q.prompt,
      studentAnswer: '',
      expectedAnswer: expected,
      isCorrect: false,
      scorePct: 0,
      feedbackUz: "Javob kiritilmagan.",
    };
  }

  const normStudent = normalizeEnglishTokens(rawAns);
  const normExpected = normalizeEnglishTokens(expected);
  const expectedKeywords =
    Array.isArray(q.keywords) && q.keywords.length > 0
      ? q.keywords.flatMap((k) => normalizeEnglishTokens(k))
      : extractContentWords(expected);

  if (normStudent.join(' ') === normExpected.join(' ') && normExpected.length > 0) {
    return {
      questionId: qId,
      prompt: q.prompt,
      studentAnswer: rawAns,
      expectedAnswer: expected,
      isCorrect: true,
      scorePct: 100,
      feedbackUz: "To'g'ri va aniq javob!",
    };
  }

  // Short-answer exact/fuzzy check (e.g., A/B/C/D, TRUE/FALSE, 1-2 words)
  if (normExpected.length <= 2 && normExpected.length > 0) {
    const sim = wordSimilarity(normStudent.join(' '), normExpected.join(' '));
    const ok = sim >= 0.85 || normStudent.includes(normExpected[0]);
    return {
      questionId: qId,
      prompt: q.prompt,
      studentAnswer: rawAns,
      expectedAnswer: expected,
      isCorrect: ok,
      scorePct: ok ? 100 : Math.round(sim * 60),
      feedbackUz: ok
        ? "To'g'ri javob!"
        : `Javob kutilgan ma'noga to'liq mos kelmadi. Asosiy javob: ${expected}.`,
    };
  }

  const targetKeys = expectedKeywords.length > 0 ? expectedKeywords : normExpected;
  const studentSet = new Set(normStudent);
  let hits = 0;
  for (const kw of targetKeys) {
    if (
      studentSet.has(kw) ||
      normStudent.some((sw) => sw.length >= 4 && kw.length >= 4 && wordSimilarity(sw, kw) >= 0.82)
    ) {
      hits += 1;
    }
  }
  const keywordRatio = targetKeys.length > 0 ? hits / targetKeys.length : 0;
  const scorePct = Math.max(0, Math.min(100, Math.round(keywordRatio * 100)));
  const isCorrect = scorePct >= 65;

  return {
    questionId: qId,
    prompt: q.prompt,
    studentAnswer: rawAns,
    expectedAnswer: expected,
    isCorrect,
    scorePct,
    feedbackUz: isCorrect
      ? "Matn mazmunini to'g'ri tushungansiz."
      : `Asosiy tushunchalar yetishmadi. Kutilgan mazmun: ${expected}.`,
  };
}

/**
 * Evaluates a student's book reading submission:
 * - Anti-copy-paste detection on summaryText vs passageText
 * - Keyword & comprehension scoring across summary + questions
 * - Identifies understoodWordsCount & weakWords[]
 * - Optionally enriches feedback via NVIDIA NIM with safe offline fallback
 */
export async function evaluateReadingSubmission(params: {
  passageText: string;
  summaryText: string;
  questions: ReadingQuestionInput[];
  answers: ReadingAnswerInput[] | Record<string, string>;
  targetWords?: string[];
  useAi?: boolean;
}): Promise<ReadingSubmissionResult> {
  const passage = String(params.passageText || '').trim();
  const summary = String(params.summaryText || '').trim();
  const questions = Array.isArray(params.questions) ? params.questions : [];

  const answerMap = new Map<string, string>();
  if (Array.isArray(params.answers)) {
    params.answers.forEach((entry, idx) => {
      const key = String(entry?.questionId || questions[idx]?.id || idx);
      answerMap.set(key, String(entry?.answer || ''));
    });
  } else if (params.answers && typeof params.answers === 'object') {
    for (const [k, v] of Object.entries(params.answers)) {
      answerMap.set(k, String(v || ''));
    }
  }

  const questionResults = questions.map((q, idx) => {
    const key = String(q.id || idx);
    const ans = answerMap.get(key) ?? answerMap.get(String(idx)) ?? '';
    return scoreSingleReadingAnswer({ ...q, id: key }, ans);
  });

  const questionsScorePct =
    questionResults.length > 0
      ? Math.round(
          questionResults.reduce((acc, item) => acc + item.scorePct, 0) / questionResults.length
        )
      : 100;

  const copyPasteRatio = computeCopyPasteRatio(passage, summary);
  const summaryTokens = normalizeEnglishTokens(summary);
  const isCopyPasted = summaryTokens.length >= 10 && copyPasteRatio >= 0.65;

  const passageContentWords = Array.from(new Set(extractContentWords(passage)));
  const targetKeywords =
    Array.isArray(params.targetWords) && params.targetWords.length > 0
      ? Array.from(
          new Set(params.targetWords.flatMap((w) => normalizeEnglishTokens(w)).filter(Boolean))
        )
      : passageContentWords.slice(0, 18);

  const combinedStudentText = [
    summary,
    ...questionResults.map((r) => r.studentAnswer),
  ].join(' ');
  const studentContentWords = new Set(extractContentWords(combinedStudentText));

  const matchedTargets: string[] = [];
  const missedTargets: string[] = [];
  for (const word of targetKeywords) {
    const found =
      studentContentWords.has(word) ||
      Array.from(studentContentWords).some(
        (sw) => sw.length >= 4 && word.length >= 4 && wordSimilarity(sw, word) >= 0.84
      );
    if (found) matchedTargets.push(word);
    else missedTargets.push(word);
  }

  // Summary quality score
  let summaryScorePct = 0;
  if (summaryTokens.length === 0) {
    summaryScorePct = 0;
  } else if (isCopyPasted) {
    summaryScorePct = Math.max(10, Math.round((1 - copyPasteRatio) * 50));
  } else {
    const lengthScore = Math.min(1, summaryTokens.length / 18) * 55;
    const coverageRatio =
      targetKeywords.length > 0 ? matchedTargets.length / Math.min(8, targetKeywords.length) : 0.7;
    const coverageScore = Math.min(1, coverageRatio) * 45;
    summaryScorePct = Math.max(0, Math.min(100, Math.round(lengthScore + coverageScore)));
  }

  const understoodWordsCount = isCopyPasted
    ? Math.max(0, Math.floor(matchedTargets.length * 0.25))
    : matchedTargets.length;

  const scorePct =
    questions.length > 0
      ? Math.round(summaryScorePct * 0.45 + questionsScorePct * 0.55)
      : summaryScorePct;

  const weakWords = missedTargets.slice(0, 8);
  let feedbackUz = '';
  if (isCopyPasted) {
    feedbackUz =
      "Xulosa matndan deyarli ko'chirib olingan (copy-paste). Iltimos, matnni o'z so'zlaringiz bilan qayta bayon qiling.";
  } else if (scorePct >= 80) {
    feedbackUz = `Ajoyib! Matnni chuqur tushungansiz (${scorePct}%). ${understoodWordsCount} ta asosiy kalit so'zni to'g'ri ishlatdingiz.`;
  } else if (scorePct >= 60) {
    feedbackUz = `Yaxshi harakat (${scorePct}%). ${
      weakWords.length > 0
        ? `Quyidagi kalit so'zlarga e'tibor bering: ${weakWords.slice(0, 4).join(', ')}.`
        : "Xulosangizni biroz kengroq yozing."
    }`;
  } else {
    feedbackUz = `Matnni yana bir bor diqqat bilan o'qib chiqing (${scorePct}%). Asosiy g'oyani o'z so'zlaringiz bilan yozing.`;
  }

  // Optional AI enrichment (never blocks or fails if API key is missing)
  if (params.useAi !== false && process.env.NVIDIA_API_KEY && summary.length >= 15 && !isCopyPasted) {
    try {
      const aiRes = await callNvidiaChat({
        task: 'fast_router',
        maxTokens: 220,
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content:
              'You are an English teacher for Uzbek students. Give a 2-sentence constructive Uzbek (Latin) feedback on the student reading summary. Return plain text only.',
          },
          {
            role: 'user',
            content: `Passage excerpt: ${passage.slice(0, 700)}\nStudent summary: ${summary.slice(0, 500)}\nScore: ${scorePct}%`,
          },
        ],
      });
      if (aiRes?.text && aiRes.text.trim().length > 15) {
        feedbackUz = aiRes.text.trim().slice(0, 420);
      }
    } catch {
      // Deterministic feedback already prepared
    }
  }

  return {
    scorePct,
    summaryScorePct,
    questionsScorePct,
    isCopyPasted,
    copyPasteRatio,
    understoodWordsCount,
    weakWords,
    feedbackUz,
    questionResults,
    passed: !isCopyPasted && scorePct >= 70,
  };
}

function sentenceUsesTargetWord(sentence: string, expectedWord: string): boolean {
  const sTokens = normalizeEnglishTokens(sentence);
  const targetTokens = normalizeEnglishTokens(expectedWord);
  if (targetTokens.length === 0) return false;
  if (targetTokens.length > 1) {
    return sTokens.join(' ').includes(targetTokens.join(' '));
  }
  const target = targetTokens[0];
  const stem = target.length > 4 ? target.replace(/(ing|ed|es|s|y)$/, '') : target;
  return sTokens.some(
    (tok) =>
      tok === target ||
      tok === `${target}s` ||
      tok === `${target}es` ||
      tok === `${target}ed` ||
      tok === `${target}d` ||
      tok === `${target}ing` ||
      (stem.length >= 4 && tok.startsWith(stem) && Math.abs(tok.length - target.length) <= 3) ||
      (target.length >= 5 && wordSimilarity(tok, target) >= 0.85)
  );
}

/**
 * Anti-cheat vocabulary recall evaluator:
 * - audio_type: spelling accuracy + responseMs <= 12000 honest recall check
 * - speak_recall: STT transcript phonetic + Levenshtein comparison
 * - context: verifies target word used meaningfully & grammatically in a sentence
 */
export async function evaluateVocabRecall(input: VocabRecallInput): Promise<VocabRecallResult> {
  const mode = input.mode;
  const expectedWord = String(input.expectedWord || '').trim();
  const studentInput = String(input.studentInput || '').trim();
  const responseMs = Math.max(0, Math.round(Number(input.responseMs ?? 0)));
  const maxHonestMs = Math.max(3000, Math.round(Number(input.maxHonestMs ?? 12000)));
  const timedOut = responseMs > maxHonestMs;
  const isHonestRecall = !timedOut;

  const normExpected = normalizeEnglishTokens(expectedWord).join(' ');
  const normInput = normalizeEnglishTokens(studentInput).join(' ');

  if (mode === 'audio_type') {
    const sim = wordSimilarity(normExpected, normInput);
    const spellingAccuracyPct = Math.round(sim * 100);
    const strictThreshold = normExpected.length <= 4 ? 100 : 85;
    const spellingPassed = normExpected.length > 0 && spellingAccuracyPct >= strictThreshold;
    const passed = spellingPassed && isHonestRecall;

    let feedbackUz = '';
    if (passed) {
      feedbackUz = "Zo'r! So'zni tezkor va to'g'ri imlo bilan yozdingiz.";
    } else if (spellingPassed && timedOut) {
      feedbackUz = `Imlo to'g'ri, lekin javob berish vaqti ${Math.round(responseMs / 1000)} soniya bo'ldi (halol eslab qolish chegarasi ${Math.round(maxHonestMs / 1000)} soniya). Qayta mashq qiling!`;
    } else {
      feedbackUz = `Imlo aniqligi ${spellingAccuracyPct}%. To'g'ri yozilishi: "${expectedWord}".`;
    }

    return {
      mode,
      expectedWord,
      studentInput,
      passed,
      scorePct: passed ? spellingAccuracyPct : Math.min(60, spellingAccuracyPct),
      spellingAccuracyPct,
      isHonestRecall,
      timedOut,
      responseMs,
      feedbackUz,
    };
  }

  if (mode === 'speak_recall') {
    const inputTokens = normalizeEnglishTokens(studentInput);
    const expTokens = normalizeEnglishTokens(expectedWord);

    let bestSim = wordSimilarity(normExpected, normInput);
    if (expTokens.length === 1 && inputTokens.length > 1) {
      for (const tok of inputTokens) {
        bestSim = Math.max(bestSim, wordSimilarity(expTokens[0], tok));
      }
    }

    const expPhonetic = simplifiedPhoneticKey(normExpected);
    const actPhonetic =
      expTokens.length === 1 && inputTokens.length > 1
        ? inputTokens.some((t) => simplifiedPhoneticKey(t) === expPhonetic)
          ? expPhonetic
          : simplifiedPhoneticKey(normInput)
        : simplifiedPhoneticKey(normInput);

    const phoneticMatch = Boolean(expPhonetic && expPhonetic === actPhonetic);
    const spellingAccuracyPct = Math.round(bestSim * 100);
    const passed = normExpected.length > 0 && (bestSim >= 0.8 || (phoneticMatch && bestSim >= 0.65));

    return {
      mode,
      expectedWord,
      studentInput,
      passed,
      scorePct: passed ? Math.max(85, spellingAccuracyPct) : spellingAccuracyPct,
      spellingAccuracyPct,
      isHonestRecall,
      timedOut,
      responseMs,
      feedbackUz: passed
        ? "Talaffuzingiz aniq va tushunarli!"
        : `Talaffuz biroz noaniq (${spellingAccuracyPct}%). "${expectedWord}" so'zini qayta aytib ko'ring.`,
    };
  }

  // mode === 'context'
  const tokens = normalizeEnglishTokens(studentInput);
  const uniqueTokens = new Set(tokens);
  const containsWord = sentenceUsesTargetWord(studentInput, expectedWord);
  const hasMinLength = tokens.length >= 4 && uniqueTokens.size >= 4;
  const hasBasicStructure =
    hasMinLength &&
    /\b(i|you|he|she|it|we|they|my|our|the|a|an|this|that|there|people|students|teacher|friends|parents|children|everyone)\b/i.test(
      studentInput
    );

  let grammarOk = containsWord && hasBasicStructure;
  let meaningOk = containsWord && hasMinLength;
  let scorePct = containsWord ? (hasBasicStructure ? 88 : hasMinLength ? 72 : 40) : 15;
  let feedbackUz = !containsWord
    ? `Gapda "${expectedWord}" so'zi ishlatilmagan. Iltimos, ushbu so'z qatnashgan to'liq inglizcha gap tuzing.`
    : !hasMinLength
      ? `Gap juda qisqa. "${expectedWord}" so'zini kamida 4-5 so'zli to'liq kontekstda ishlating.`
      : `Yaxshi! "${expectedWord}" so'zini gap tarkibida to'g'ri ishlatdingiz.`;

  // Optional NVIDIA AI semantic & grammar verification
  if (input.useAi !== false && process.env.NVIDIA_API_KEY && containsWord && hasMinLength) {
    try {
      const aiRes = await callNvidiaChat({
        task: 'fast_router',
        maxTokens: 180,
        temperature: 0.1,
        messages: [
          {
            role: 'system',
            content:
              'Evaluate if the student sentence uses the target English word accurately in meaning and grammar. Return ONLY strict JSON: {"grammarOk":true,"meaningOk":true,"scorePct":90,"feedbackUz":"short Uzbek feedback"}',
          },
          {
            role: 'user',
            content: `Target word: ${expectedWord} (${input.translationUz || ''})\nStudent sentence: ${studentInput}`,
          },
        ],
      });
      const raw = String(aiRes?.text || '').trim();
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (typeof parsed.grammarOk === 'boolean') grammarOk = parsed.grammarOk;
        if (typeof parsed.meaningOk === 'boolean') meaningOk = parsed.meaningOk;
        if (typeof parsed.scorePct === 'number' && Number.isFinite(parsed.scorePct)) {
          scorePct = Math.max(0, Math.min(100, Math.round(parsed.scorePct)));
        }
        if (typeof parsed.feedbackUz === 'string' && parsed.feedbackUz.trim()) {
          feedbackUz = parsed.feedbackUz.trim().slice(0, 320);
        }
      }
    } catch {
      // Deterministic evaluation preserved
    }
  }

  const passed = containsWord && grammarOk && meaningOk && scorePct >= 70;
  return {
    mode,
    expectedWord,
    studentInput,
    passed,
    scorePct,
    spellingAccuracyPct: containsWord ? 100 : 0,
    isHonestRecall,
    timedOut,
    responseMs,
    grammarOk,
    meaningOk,
    feedbackUz,
  };
}
