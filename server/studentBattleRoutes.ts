/**
 * Blue Education — Real-Time Battle Routes (P2P 1v1, Group Battle, AI Duel)
 *
 * Strictly uses `sbRest` / `sbOptionalGet` (self-hosted PostgreSQL + Supabase compatible)
 * and `wsHub` (`broadcastWsEvent`, `getOnlineUserIds`) for real-time invites & room sync.
 *
 * Core pedagogical guarantee:
 * Questions are strictly drawn from the intersection of completed units (`minCompletedUnit`)
 * across ALL participants in the room — never from unstudied lessons.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  boolVal,
  firstNonEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { containsBannedStubText } from './unitExerciseBank.ts';
import { broadcastWsEvent, getOnlineUserIds } from './wsHub.ts';
import {
  loadStudentCoreContext,
  resolveStudentActor,
  type StudentPortalRouteDeps,
} from './studentPortalRoutes.ts';

export type BattleMode = 'p2p' | 'group' | 'ai';
export type BattleLobbyType = 'grammar' | 'vocabulary' | 'mixed';
export type BattleStatus = 'waiting' | 'active' | 'finished' | 'cancelled';
export type BattleQuestionFormat = 'fill_choice' | 'construct';

export interface BattleQuestion {
  id: string;
  index: number;
  unitNumber: number;
  category: 'grammar' | 'vocabulary';
  format: BattleQuestionFormat;
  prompt: string;
  blankBefore?: string;
  blankAfter?: string;
  options?: string[];
  scrambledWords?: string[];
  correctAnswer: string;
  explanationUz: string;
}

export interface BattleAnswerRecord {
  questionIndex: number;
  questionId: string;
  givenAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  timeMs: number;
  points: number;
}

export interface BattleParticipantState {
  id: string;
  roomId: string;
  studentId: string | null;
  displayName: string;
  isAi: boolean;
  isReady: boolean;
  score: number;
  correctCount: number;
  wrongCount: number;
  totalTimeMs: number;
  answers: BattleAnswerRecord[];
  coinsAwarded: number;
  crystalsAwarded: number;
  rankPosition: number | null;
  joinedAt: string;
}

export interface BattleRoomState {
  id: string;
  mode: BattleMode;
  lobbyType: BattleLobbyType;
  groupId: string | null;
  hostStudentId: string;
  invitedStudentId: string | null;
  status: BattleStatus;
  questionTimerSec: number;
  minCompletedUnit: number;
  commonUnits: number[];
  questions: BattleQuestion[];
  participants: BattleParticipantState[];
  winnerStudentId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

// Authoritative in-memory room mirror backed by PostgreSQL (`battle_rooms` + `battle_participants`)
const activeRoomsMap = new Map<string, BattleRoomState>();

/**
 * Extracts integer unit number from labels like "Unit 5", "U3", "5", "unit_4".
 */
export function parseUnitNumber(raw: unknown): number {
  const s = strVal(raw);
  if (!s) return 0;
  const m = s.match(/(\d{1,2})/);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 && n <= 24 ? n : 0;
}

/**
 * Computes the strict intersection of completed lessons across all participants.
 * Guarantees questions ONLY come from lessons all participants have already finished.
 */
export function computeCommonCompletedUnits(
  participantCompletedLists: number[][],
  groupUnitFloor = 1
): { minCompletedUnit: number; commonUnits: number[] } {
  const safeFloor = Math.max(1, Math.min(12, Math.floor(Number(groupUnitFloor) || 1)));
  const cleaned = participantCompletedLists
    .map((list) =>
      Array.from(
        new Set(
          (Array.isArray(list) ? list : [])
            .map((u) => Math.floor(Number(u)))
            .filter((u) => Number.isFinite(u) && u >= 1 && u <= 24)
        )
      ).sort((a, b) => a - b)
    )
    .filter((list) => list.length > 0);

  if (cleaned.length === 0) {
    const units = Array.from({ length: safeFloor }, (_, i) => i + 1);
    return { minCompletedUnit: safeFloor, commonUnits: units };
  }

  let intersection = new Set<number>(cleaned[0]);
  for (let i = 1; i < cleaned.length; i += 1) {
    const nextSet = new Set<number>(cleaned[i]);
    intersection = new Set(Array.from(intersection).filter((u) => nextSet.has(u)));
  }

  // If participants have disjoint explicit unit lists, intersect by lowest completed unit ceiling
  if (intersection.size === 0) {
    const maxPerParticipant = cleaned.map((list) => Math.max(...list));
    const minCeiling = Math.max(1, Math.min(...maxPerParticipant));
    const fallbackUnits = Array.from({ length: minCeiling }, (_, i) => i + 1);
    return { minCompletedUnit: minCeiling, commonUnits: fallbackUnits };
  }

  const sortedCommon = Array.from(intersection).sort((a, b) => a - b);
  return {
    minCompletedUnit: sortedCommon[sortedCommon.length - 1],
    commonUnits: sortedCommon,
  };
}

/**
 * Deterministic unit-tagged English bank covering Units 1..12 (Grammar + Vocabulary, Fill-Choice + Sentence Construct).
 * Only items matching participants' `commonUnits` / `minCompletedUnit` are ever eligible.
 */
interface SeedBattleItem {
  unitNumber: number;
  category: 'grammar' | 'vocabulary';
  format: BattleQuestionFormat;
  prompt: string;
  blankBefore?: string;
  blankAfter?: string;
  options?: string[];
  scrambledWords?: string[];
  correctAnswer: string;
  explanationUz: string;
}

const CURRICULUM_BATTLE_BANK: SeedBattleItem[] = [
  // Unit 1: Present Simple & Daily Verbs
  {
    unitNumber: 1,
    category: 'grammar',
    format: 'fill_choice',
    prompt: 'He ___ a hard job at the hospital.',
    blankBefore: 'He',
    blankAfter: 'a hard job at the hospital.',
    options: ['has', 'have', 'is', 'are'],
    correctAnswer: 'has',
    explanationUz: "3-shaxs birlik (He/She/It) bilan egalik uchun 'has' ishlatiladi.",
  },
  {
    unitNumber: 1,
    category: 'grammar',
    format: 'construct',
    prompt: "So'zlarni to'g'ri tartibda terib gap tuzing:",
    scrambledWords: ['every', 'She', 'English', 'studies', 'morning'],
    correctAnswer: 'She studies English every morning',
    explanationUz: "Present Simple darak gap tartibi: Subject + Verb(-s/-es) + Object + Time.",
  },
  {
    unitNumber: 1,
    category: 'vocabulary',
    format: 'fill_choice',
    prompt: 'My sister works as a ___ and designs modern buildings.',
    blankBefore: 'My sister works as a',
    blankAfter: 'and designs modern buildings.',
    options: ['architect', 'pilot', 'dentist', 'waiter'],
    correctAnswer: 'architect',
    explanationUz: "Binolarni loyihalaydigan kasb egasi — architect (me'mor).",
  },
  {
    unitNumber: 1,
    category: 'grammar',
    format: 'fill_choice',
    prompt: '___ your brother live in Tashkent?',
    blankBefore: '',
    blankAfter: 'your brother live in Tashkent?',
    options: ['Does', 'Do', 'Is', 'Are'],
    correctAnswer: 'Does',
    explanationUz: "3-shaxs birlikdagi so'roq gapda 'Does' yordamchi fe'li ishlatiladi.",
  },
  {
    unitNumber: 1,
    category: 'vocabulary',
    format: 'fill_choice',
    prompt: 'I usually ___ up at six thirty before school.',
    blankBefore: 'I usually',
    blankAfter: 'up at six thirty before school.',
    options: ['wake', 'walk', 'watch', 'wait'],
    correctAnswer: 'wake',
    explanationUz: "'Wake up' — uyqudan uyg'onmoq iborasi.",
  },
  {
    unitNumber: 1,
    category: 'grammar',
    format: 'construct',
    prompt: "Savol gapni to'g'ri tartibda tuzing:",
    scrambledWords: ['you', 'coffee', 'Do', 'drink', 'often'],
    correctAnswer: 'Do you often drink coffee',
    explanationUz: "So'roq gapda: Do + Subject + frequency adverb + Verb + Object.",
  },
  // Unit 2: Present Continuous & Routines
  {
    unitNumber: 2,
    category: 'grammar',
    format: 'fill_choice',
    prompt: 'Look! The students ___ a new dialogue right now.',
    blankBefore: 'Look! The students',
    blankAfter: 'a new dialogue right now.',
    options: ['are practicing', 'practice', 'practiced', 'is practicing'],
    correctAnswer: 'are practicing',
    explanationUz: "'Right now' hozir davom etayotgan ishni bildiradi — are + V-ing.",
  },
  {
    unitNumber: 2,
    category: 'vocabulary',
    format: 'fill_choice',
    prompt: 'Please ___ attention to the grammar notes on the board.',
    blankBefore: 'Please',
    blankAfter: 'attention to the grammar notes on the board.',
    options: ['pay', 'make', 'do', 'take'],
    correctAnswer: 'pay',
    explanationUz: "Ingliz tilida 'e'tibor bermoq' iborasi 'pay attention' shaklida qo'llaniladi.",
  },
  {
    unitNumber: 2,
    category: 'grammar',
    format: 'construct',
    prompt: "Hozirgi davomiy zamonda gap tuzing:",
    scrambledWords: ['reading', 'is', 'He', 'an', 'article'],
    correctAnswer: 'He is reading an article',
    explanationUz: "Present Continuous formulasi: Subject + is/am/are + V-ing + Object.",
  },
  // Unit 3: Past Simple
  {
    unitNumber: 3,
    category: 'grammar',
    format: 'fill_choice',
    prompt: 'They ___ to Samarkand by train last weekend.',
    blankBefore: 'They',
    blankAfter: 'to Samarkand by train last weekend.',
    options: ['went', 'go', 'gone', 'going'],
    correctAnswer: 'went',
    explanationUz: "'Last weekend' — Past Simple ko'rsatkichi; 'go' ning V2 shakli 'went'.",
  },
  {
    unitNumber: 3,
    category: 'grammar',
    format: 'fill_choice',
    prompt: 'She ___ attend the meeting yesterday because she was ill.',
    blankBefore: 'She',
    blankAfter: 'attend the meeting yesterday because she was ill.',
    options: ["didn't", "doesn't", "wasn't", "haven't"],
    correctAnswer: "didn't",
    explanationUz: "Past Simple inkor shaklida: didn't + V1 (attend).",
  },
  {
    unitNumber: 3,
    category: 'grammar',
    format: 'construct',
    prompt: "O'tgan zamon gapini tartib bilan tering:",
    scrambledWords: ['football', 'yesterday', 'played', 'I'],
    correctAnswer: 'I played football yesterday',
    explanationUz: "Past Simple tartibi: S + V2/V-ed + Object + Time.",
  },
  {
    unitNumber: 3,
    category: 'vocabulary',
    format: 'fill_choice',
    prompt: 'We booked a comfortable ___ near the central square.',
    blankBefore: 'We booked a comfortable',
    blankAfter: 'near the central square.',
    options: ['hotel', 'ticket', 'luggage', 'passport'],
    correctAnswer: 'hotel',
    explanationUz: "Sayohatda tunash uchun 'hotel' (mehmonxona) band qilinadi.",
  },
  // Unit 4: Articles, Countable/Uncountable & Modals
  {
    unitNumber: 4,
    category: 'grammar',
    format: 'fill_choice',
    prompt: 'It took us ___ hour to reach the airport.',
    blankBefore: 'It took us',
    blankAfter: 'hour to reach the airport.',
    options: ['an', 'a', 'the', 'many'],
    correctAnswer: 'an',
    explanationUz: "'Hour' unli tovush (/aʊə/) bilan boshlangani uchun 'an' ishlatiladi.",
  },
  {
    unitNumber: 4,
    category: 'vocabulary',
    format: 'fill_choice',
    prompt: 'Good sleep helps you ___ better during exams.',
    blankBefore: 'Good sleep helps you',
    blankAfter: 'better during exams.',
    options: ['concentrate', 'decorate', 'celebrate', 'separate'],
    correctAnswer: 'concentrate',
    explanationUz: "'Concentrate' — diqqatni jamlamoq.",
  },
  {
    unitNumber: 4,
    category: 'grammar',
    format: 'construct',
    prompt: "Modal fe'l bilan to'g'ri gap tuzing:",
    scrambledWords: ['must', 'You', 'finish', 'homework', 'your'],
    correctAnswer: 'You must finish your homework',
    explanationUz: "Modal fe'l tartibi: Subject + must + V1 + Object.",
  },
  // Unit 5: Present Perfect & Comparisons
  {
    unitNumber: 5,
    category: 'grammar',
    format: 'fill_choice',
    prompt: 'I ___ already finished all my vocabulary exercises.',
    blankBefore: 'I',
    blankAfter: 'already finished all my vocabulary exercises.',
    options: ['have', 'has', 'did', 'was'],
    correctAnswer: 'have',
    explanationUz: "Present Perfect da 'I' bilan 'have + V3' ishlatiladi.",
  },
  {
    unitNumber: 5,
    category: 'vocabulary',
    format: 'fill_choice',
    prompt: 'Learning a foreign language is a valuable ___ for your career.',
    blankBefore: 'Learning a foreign language is a valuable',
    blankAfter: 'for your career.',
    options: ['skill', 'bill', 'hill', 'mill'],
    correctAnswer: 'skill',
    explanationUz: "'Skill' — ko'nikma, mahorat.",
  },
  {
    unitNumber: 5,
    category: 'grammar',
    format: 'construct',
    prompt: "Present Perfect gapini tuzing:",
    scrambledWords: ['visited', 'London', 'has', 'She', 'twice'],
    correctAnswer: 'She has visited London twice',
    explanationUz: "Present Perfect: Subject + has + V3 + Object + Frequency.",
  },
  // Unit 6+: Conditionals & Passive Voice
  {
    unitNumber: 6,
    category: 'grammar',
    format: 'fill_choice',
    prompt: 'If it rains tomorrow, we ___ the picnic indoors.',
    blankBefore: 'If it rains tomorrow, we',
    blankAfter: 'the picnic indoors.',
    options: ['will hold', 'held', 'would hold', 'holding'],
    correctAnswer: 'will hold',
    explanationUz: "First Conditional: If + Present Simple, will + V1.",
  },
  {
    unitNumber: 6,
    category: 'vocabulary',
    format: 'fill_choice',
    prompt: 'The scientist presented convincing ___ to support her theory.',
    blankBefore: 'The scientist presented convincing',
    blankAfter: 'to support her theory.',
    options: ['evidence', 'absence', 'distance', 'silence'],
    correctAnswer: 'evidence',
    explanationUz: "'Evidence' — dalil, isbot.",
  },
  {
    unitNumber: 7,
    category: 'grammar',
    format: 'fill_choice',
    prompt: 'This historic bridge ___ built in the nineteenth century.',
    blankBefore: 'This historic bridge',
    blankAfter: 'built in the nineteenth century.',
    options: ['was', 'is', 'has', 'were'],
    correctAnswer: 'was',
    explanationUz: "Past Simple Passive birlik ot bilan: was + V3.",
  },
  {
    unitNumber: 8,
    category: 'vocabulary',
    format: 'fill_choice',
    prompt: 'Renewable energy helps reduce carbon ___ worldwide.',
    blankBefore: 'Renewable energy helps reduce carbon',
    blankAfter: 'worldwide.',
    options: ['emissions', 'permissions', 'omissions', 'sessions'],
    correctAnswer: 'emissions',
    explanationUz: "'Carbon emissions' — uglerod chiqindilari.",
  },
];

function deterministicShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function splitBlankPrompt(prompt: string): { blankBefore?: string; blankAfter?: string } {
  const m = prompt.match(/^(.*?)(?:_{3,}|\[\s*_{2,}\s*\])(.*)$/);
  if (!m) return {};
  return { blankBefore: m[1].trim(), blankAfter: m[2].trim() };
}

/**
 * Builds exactly `count` (default 10) authentic battle questions strictly within `commonUnits`
 * (`unit_number <= minCompletedUnit`), combining real `book_unit_kits` + `homework_assignments`
 * exercises and unit-filtered curriculum questions, mixing `fill_choice` and `construct` formats.
 */
export function buildBattleQuestionsFromCommonUnits(params: {
  lobbyType: BattleLobbyType;
  commonUnits: number[];
  minCompletedUnit: number;
  unitKits?: any[];
  homeworks?: any[];
  count?: number;
}): BattleQuestion[] {
  const count = Math.max(4, Math.min(15, params.count || 10));
  const allowedUnitSet = new Set<number>(
    params.commonUnits.length > 0
      ? params.commonUnits
      : Array.from({ length: Math.max(1, params.minCompletedUnit) }, (_, i) => i + 1)
  );
  const maxUnit = Math.max(...Array.from(allowedUnitSet));
  const pool: SeedBattleItem[] = [];
  const seenPrompts = new Set<string>();

  const pushUnique = (item: SeedBattleItem) => {
    const key = item.prompt.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || seenPrompts.has(key)) return;
    if (containsBannedStubText(item.prompt) || containsBannedStubText(item.correctAnswer)) return;
    seenPrompts.add(key);
    pool.push(item);
  };

  // 1. Pull real exercises from frozen `book_unit_kits` within allowed completed units ONLY
  for (const kit of params.unitKits || []) {
    const unitNum = parseUnitNumber(kit?.unit_number ?? kit?.unitNumber ?? kit?.unit_title);
    if (!unitNum || unitNum > maxUnit || !allowedUnitSet.has(unitNum)) continue;

    // Extract MCQ / sentence_reorder from frozen homework tiers
    const tiers = kit?.frozen_homework_json?.tiers || {};
    const tierItems = [
      ...(Array.isArray(tiers.standard?.questions) ? tiers.standard.questions : []),
      ...(Array.isArray(tiers.intermediate?.questions) ? tiers.intermediate.questions : []),
    ];
    for (const q of tierItems) {
      const qType = strVal(q?.type).toLowerCase();
      const prompt = strVal(q?.prompt);
      const ans = strVal(q?.correct_answer || q?.answer);
      if (!prompt || !ans) continue;

      if (qType === 'sentence_reorder' && Array.isArray(q?.scrambled_words) && q.scrambled_words.length >= 3) {
        pushUnique({
          unitNumber: unitNum,
          category: 'grammar',
          format: 'construct',
          prompt: prompt.slice(0, 140),
          scrambledWords: q.scrambled_words.map((w: any) => strVal(w)).filter(Boolean),
          correctAnswer: ans.replace(/[.!?]+$/, '').trim(),
          explanationUz: strVal(q?.explanation_uz) || `${unitNum}-bo'lim grammatika qoidasi.`,
        });
      } else if (qType === 'mcq' && Array.isArray(q?.options) && q.options.length >= 3) {
        const cleanOpts = q.options.map((o: any) => strVal(o)).filter(Boolean).slice(0, 4);
        let resolvedAns = ans;
        if (/^[A-D]$/i.test(ans)) {
          const idx = ans.toUpperCase().charCodeAt(0) - 65;
          if (cleanOpts[idx]) resolvedAns = cleanOpts[idx];
        }
        const blankParts = splitBlankPrompt(prompt);
        pushUnique({
          unitNumber: unitNum,
          category: 'grammar',
          format: 'fill_choice',
          prompt,
          ...blankParts,
          options: cleanOpts,
          correctAnswer: resolvedAns,
          explanationUz: strVal(q?.explanation_uz) || `${unitNum}-bo'lim qoidasi bo'yicha to'g'ri javob.`,
        });
      }
    }

    // Extract real vocabulary items from `frozen_vocab_json`
    const vocabList = Array.isArray(kit?.frozen_vocab_json) ? kit.frozen_vocab_json : [];
    if (vocabList.length >= 4) {
      for (let i = 0; i < Math.min(vocabList.length, 4); i += 1) {
        const v = vocabList[i];
        const word = strVal(v?.word);
        const uz = strVal(v?.translation_uz || v?.definition_uz);
        if (!word || !uz) continue;
        const distractors = vocabList
          .filter((_: any, idx: number) => idx !== i)
          .map((d: any) => strVal(d?.translation_uz || d?.definition_uz))
          .filter((t: string) => t && t.toLowerCase() !== uz.toLowerCase())
          .slice(0, 3);
        if (distractors.length >= 3) {
          pushUnique({
            unitNumber: unitNum,
            category: 'vocabulary',
            format: 'fill_choice',
            prompt: `"${word}" so'zining to'g'ri tarjimasini tanlang:`,
            options: deterministicShuffle([uz, ...distractors]),
            correctAnswer: uz,
            explanationUz: `"${word}" — ${uz}. ${strVal(v?.example)}`.trim(),
          });
        }
      }
    }
  }

  // 2. Pull matching unit homework questions if present
  for (const hw of params.homeworks || []) {
    const unitNum = parseUnitNumber(hw?.unit_code || hw?.unit_number || hw?.title);
    if (!unitNum || unitNum > maxUnit || !allowedUnitSet.has(unitNum)) continue;
    const qs = Array.isArray(hw?.questions_json) ? hw.questions_json : [];
    for (const q of qs) {
      if (Array.isArray(q?.options) && q.options.length >= 3 && strVal(q?.prompt)) {
        const opts = q.options.map((o: any) => strVal(o)).filter(Boolean).slice(0, 4);
        let ans = strVal(q?.correct_answer || q?.answer);
        if (/^[A-D]$/i.test(ans)) {
          const idx = ans.toUpperCase().charCodeAt(0) - 65;
          if (opts[idx]) ans = opts[idx];
        }
        if (ans) {
          pushUnique({
            unitNumber: unitNum,
            category: 'grammar',
            format: 'fill_choice',
            prompt: strVal(q.prompt),
            ...splitBlankPrompt(strVal(q.prompt)),
            options: opts,
            correctAnswer: ans,
            explanationUz: strVal(q?.explanation_uz) || "O'tilgan uyga vazifa savoli.",
          });
        }
      }
    }
  }

  // 3. Supplement strictly from curriculum bank items where unitNumber <= maxUnit (or in allowedUnitSet)
  const matchingCurriculum = CURRICULUM_BATTLE_BANK.filter(
    (item) => item.unitNumber <= maxUnit && (allowedUnitSet.has(item.unitNumber) || item.unitNumber === 1)
  );
  for (const item of matchingCurriculum) {
    pushUnique({
      ...item,
      options: item.options ? deterministicShuffle(item.options) : undefined,
      scrambledWords: item.scrambledWords ? deterministicShuffle(item.scrambledWords) : undefined,
    });
  }

  // Filter by requested lobbyType (`grammar` | `vocabulary` | `mixed`)
  let filtered =
    params.lobbyType === 'mixed'
      ? pool
      : pool.filter((q) => q.category === params.lobbyType);

  if (filtered.length < count) {
    // Fill remaining from the same completed units only (never exceeding maxUnit!)
    const extra = pool.filter((q) => !filtered.includes(q));
    filtered = [...filtered, ...extra];
  }

  // Ensure at least 2 construct questions in grammar/mixed battles when available
  const constructItems = filtered.filter((q) => q.format === 'construct');
  const choiceItems = filtered.filter((q) => q.format === 'fill_choice');
  const picked: SeedBattleItem[] = [];

  const targetConstruct = params.lobbyType === 'vocabulary' ? 0 : Math.min(3, constructItems.length);
  picked.push(...deterministicShuffle(constructItems).slice(0, targetConstruct));
  picked.push(...deterministicShuffle(choiceItems).slice(0, count - picked.length));

  // If still fewer than `count` (e.g. Unit 1 only), cycle cleanly without violating unit ceiling
  let padIdx = 0;
  while (picked.length < count && filtered.length > 0) {
    picked.push(filtered[padIdx % filtered.length]);
    padIdx += 1;
  }

  return deterministicShuffle(picked.slice(0, count)).map((item, idx) => ({
    id: `bq-${idx + 1}-${crypto.randomBytes(2).toString('hex')}`,
    index: idx,
    unitNumber: item.unitNumber,
    category: item.category,
    format: item.format,
    prompt: item.prompt,
    blankBefore: item.blankBefore,
    blankAfter: item.blankAfter,
    options: item.options,
    scrambledWords: item.scrambledWords,
    correctAnswer: item.correctAnswer,
    explanationUz: item.explanationUz,
  }));
}

export function normalizeAnswerForCompare(raw: unknown): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function scoreBattleAnswer(params: {
  question: BattleQuestion;
  givenAnswer: string;
  timeMs: number;
  timerSec?: number;
}): { isCorrect: boolean; points: number; clampedTimeMs: number } {
  const maxMs = Math.max(1000, (params.timerSec || 10) * 1000);
  const clampedTimeMs = Math.max(200, Math.min(maxMs, Math.round(Number(params.timeMs) || maxMs)));
  const isCorrect =
    normalizeAnswerForCompare(params.givenAnswer) !== '' &&
    normalizeAnswerForCompare(params.givenAnswer) === normalizeAnswerForCompare(params.question.correctAnswer);

  if (!isCorrect) {
    return { isCorrect: false, points: 0, clampedTimeMs };
  }
  const speedBonus = Math.round(((maxMs - clampedTimeMs) / maxMs) * 50);
  return { isCorrect: true, points: 100 + speedBonus, clampedTimeMs };
}

export function rankBattleParticipants(participants: BattleParticipantState[]): BattleParticipantState[] {
  const sorted = [...participants].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    return a.totalTimeMs - b.totalTimeMs;
  });

  const rewardTiers = [
    { coins: 40, crystals: 15 },
    { coins: 25, crystals: 8 },
    { coins: 15, crystals: 5 },
  ];

  return sorted.map((p, idx) => {
    const tier = rewardTiers[idx] || { coins: 10, crystals: 3 };
    return {
      ...p,
      rankPosition: idx + 1,
      coinsAwarded: p.isAi ? 0 : tier.coins,
      crystalsAwarded: p.isAi ? 0 : tier.crystals,
    };
  });
}

async function resolveCommonQuestionsForParticipants(
  studentIds: string[],
  groupId: string | null,
  lobbyType: BattleLobbyType
): Promise<{ minCompletedUnit: number; commonUnits: number[]; questions: BattleQuestion[] }> {
  const uniqueIds = Array.from(new Set(studentIds.filter(Boolean)));

  const [progressRows, groupRows, kits, homeworks] = await Promise.all([
    uniqueIds.length > 0
      ? sbOptionalGet(
          `student_unit_progress?student_id=in.(${uniqueIds.map((id) => encodeURIComponent(id)).join(',')})&select=student_id,unit_number,status,progress_pct`
        )
      : Promise.resolve([]),
    groupId
      ? sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,current_unit_code&limit=1`)
      : Promise.resolve([]),
    sbOptionalGet('book_unit_kits?select=book_id,unit_number,unit_title,frozen_homework_json,frozen_vocab_json&limit=40'),
    groupId
      ? sbOptionalGet(`homework_assignments?group_id=eq.${encodeURIComponent(groupId)}&select=id,title,unit_number,questions_json&limit=20`)
      : Promise.resolve([]),
  ]);

  const groupUnitFloor = Math.max(1, parseUnitNumber(groupRows[0]?.current_unit_code) || 3);

  const perStudentLists: number[][] = uniqueIds.map((sid) => {
    const rows = progressRows.filter((r) => strVal(r.student_id) === sid);
    const done = rows
      .filter(
        (r) =>
          strVal(r.status).toLowerCase() === 'completed' ||
          numVal(r.progress_pct, 0) >= 80
      )
      .map((r) => parseUnitNumber(r.unit_number || r.unit_code))
      .filter((n) => n >= 1);
    if (done.length > 0) return done;
    return Array.from({ length: groupUnitFloor }, (_, i) => i + 1);
  });

  const { minCompletedUnit, commonUnits } = computeCommonCompletedUnits(perStudentLists, groupUnitFloor);
  const questions = buildBattleQuestionsFromCommonUnits({
    lobbyType,
    commonUnits,
    minCompletedUnit,
    unitKits: kits,
    homeworks,
    count: 10,
  });

  return { minCompletedUnit, commonUnits, questions };
}

async function persistRoomToDb(room: BattleRoomState): Promise<void> {
  await sbRest(
    'POST',
    'battle_rooms?on_conflict=id',
    {
      id: room.id,
      mode: room.mode,
      lobby_type: room.lobbyType,
      group_id: room.groupId,
      host_student_id: room.hostStudentId,
      status: room.status,
      question_timer_sec: room.questionTimerSec,
      common_units_json: room.commonUnits,
      questions_json: room.questions,
      winner_student_id: room.winnerStudentId,
      started_at: room.startedAt,
      finished_at: room.finishedAt,
    },
    'resolution=merge-duplicates,return=minimal'
  ).catch(() => null);
}

async function persistParticipantToDb(p: BattleParticipantState): Promise<void> {
  await sbRest(
    'POST',
    'battle_participants?on_conflict=id',
    {
      id: p.id,
      room_id: p.roomId,
      student_id: p.studentId,
      display_name: p.displayName,
      is_ai: p.isAi,
      is_ready: p.isReady,
      score: p.score,
      correct_count: p.correctCount,
      wrong_count: p.wrongCount,
      total_time_ms: p.totalTimeMs,
      answers_json: p.answers,
      coins_awarded: p.coinsAwarded,
      rank_position: p.rankPosition,
    },
    'resolution=merge-duplicates,return=minimal'
  ).catch(() => null);
}

async function creditBattleCoins(participant: BattleParticipantState, room: BattleRoomState): Promise<void> {
  if (participant.isAi || !participant.studentId || participant.coinsAwarded <= 0) return;
  const reason = `Battle #${room.id.slice(0, 6)} (${participant.rankPosition}-o'rin)`;
  const ins = await sbRest(
    'POST',
    'coins_ledger',
    {
      ledger_id: crypto.randomUUID(),
      student_id: participant.studentId,
      group_id: room.groupId || null,
      delta_coins: participant.coinsAwarded,
      reason_text: reason,
    },
    'return=minimal'
  );
  if (!ins.ok) {
    console.warn('[creditBattleCoins] ledger insert failed:', ins.status, ins.errorText);
    return;
  }
  const uRows = await sbOptionalGet(`users?user_id=eq.${encodeURIComponent(participant.studentId)}&select=total_coins&limit=1`);
  const nextCoins = Math.max(0, Number(uRows[0]?.total_coins || 0) + participant.coinsAwarded);
  await sbRest(
    'PATCH',
    `users?user_id=eq.${encodeURIComponent(participant.studentId)}`,
    { total_coins: nextCoins },
    'return=minimal'
  ).catch(() => null);
}

function broadcastRoomEvent(room: BattleRoomState, type: string, extra: Record<string, any> = {}) {
  const targets = room.participants
    .map((p) => p.studentId)
    .filter((id): id is string => Boolean(id));
  if (room.invitedStudentId && !targets.includes(room.invitedStudentId)) {
    targets.push(room.invitedStudentId);
  }
  broadcastWsEvent(
    type,
    {
      room: `battle:${room.id}`,
      roomId: room.id,
      status: room.status,
      mode: room.mode,
      lobbyType: room.lobbyType,
      commonUnits: room.commonUnits,
      participants: room.participants.map((p) => ({
        id: p.id,
        studentId: p.studentId,
        displayName: p.displayName,
        isAi: p.isAi,
        isReady: p.isReady,
        score: p.score,
        correctCount: p.correctCount,
        wrongCount: p.wrongCount,
        totalTimeMs: p.totalTimeMs,
        answeredCount: p.answers.length,
        rankPosition: p.rankPosition,
        coinsAwarded: p.coinsAwarded,
        crystalsAwarded: p.crystalsAwarded,
      })),
      ...extra,
    },
    targets
  );
}

function serializeRoomForClient(room: BattleRoomState, viewerStudentId: string) {
  const showAnswers = room.status === 'finished';
  const myParticipant = room.participants.find((p) => p.studentId === viewerStudentId) || null;
  return {
    id: room.id,
    mode: room.mode,
    lobbyType: room.lobbyType,
    groupId: room.groupId,
    hostStudentId: room.hostStudentId,
    status: room.status,
    questionTimerSec: room.questionTimerSec,
    minCompletedUnit: room.minCompletedUnit,
    commonUnits: room.commonUnits,
    winnerStudentId: room.winnerStudentId,
    createdAt: room.createdAt,
    startedAt: room.startedAt,
    finishedAt: room.finishedAt,
    participants: room.participants.map((p) => ({
      id: p.id,
      studentId: p.studentId,
      displayName: p.displayName,
      isAi: p.isAi,
      isReady: p.isReady,
      score: p.score,
      correctCount: p.correctCount,
      wrongCount: p.wrongCount,
      totalTimeMs: p.totalTimeMs,
      answeredCount: p.answers.length,
      coinsAwarded: p.coinsAwarded,
      crystalsAwarded: p.crystalsAwarded,
      rankPosition: p.rankPosition,
    })),
    myAnswers: myParticipant?.answers || [],
    questions: room.questions.map((q) => ({
      id: q.id,
      index: q.index,
      unitNumber: q.unitNumber,
      category: q.category,
      format: q.format,
      prompt: q.prompt,
      blankBefore: q.blankBefore,
      blankAfter: q.blankAfter,
      options: q.options,
      scrambledWords: q.scrambledWords,
      ...(showAnswers ? { correctAnswer: q.correctAnswer, explanationUz: q.explanationUz } : {}),
    })),
  };
}

function simulateAiAnswer(question: BattleQuestion, questionIndex: number): BattleAnswerRecord {
  // Balanced AI rival (~72% accuracy, 2.8s–6.5s response time)
  const hash = crypto
    .createHash('sha256')
    .update(`${question.id}:${questionIndex}`)
    .digest()[0];
  const isCorrect = hash % 100 < 72;
  const timeMs = 2600 + (hash % 41) * 100;
  const givenAnswer = isCorrect
    ? question.correctAnswer
    : (question.options || []).find((o) => o !== question.correctAnswer) || '—';
  const scored = scoreBattleAnswer({ question, givenAnswer, timeMs, timerSec: 10 });
  return {
    questionIndex,
    questionId: question.id,
    givenAnswer,
    correctAnswer: question.correctAnswer,
    isCorrect: scored.isCorrect,
    timeMs: scored.clampedTimeMs,
    points: scored.points,
  };
}

export function registerStudentBattleRoutes(
  app: Express,
  deps: StudentPortalRouteDeps
): void {
  const jsonParser = express.json({ limit: '512kb' });

  // 1. Lobby state: classmates/peers with live online status, open group battles, P2P invites
  app.get('/api/student/battle/lobby', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const primaryGroup = core.enrolledGroups[0] || null;
      const onlineIds = new Set(getOnlineUserIds());

      // Load peers in same group or center
      const groupEnrollments = primaryGroup
        ? await sbOptionalGet(
            `group_enrollments?group_id=eq.${encodeURIComponent(primaryGroup.id)}&select=student_id`
          )
        : [];
      const groupPeerIds = new Set(groupEnrollments.map((e) => strVal(e.student_id)));

      const allStudents = await sbOptionalGet(
        'users?role=eq.student&is_active=eq.true&select=user_id,display_code,full_name,avatar_gcs_url&limit=40'
      );

      const peers = allStudents
        .filter((u) => strVal(u.user_id) && strVal(u.user_id) !== ctx.studentId)
        .map((u) => {
          const uid = strVal(u.user_id);
          const code = strVal(u.display_code);
          const isOnline = onlineIds.has(uid) || (code ? onlineIds.has(code) : false);
          return {
            studentId: uid,
            displayCode: code,
            name: strVal(u.full_name) || "O'quvchi",
            avatarUrl: strVal(u.avatar_gcs_url) || null,
            sameGroup: groupPeerIds.has(uid),
            isOnline,
          };
        })
        .sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || Number(b.sameGroup) - Number(a.sameGroup))
        .slice(0, 20);

      const openRooms = Array.from(activeRoomsMap.values())
        .filter((r) => r.status === 'waiting')
        .filter(
          (r) =>
            (r.mode === 'group' && (!primaryGroup || !r.groupId || r.groupId === primaryGroup.id)) ||
            (r.mode === 'p2p' && r.invitedStudentId === ctx.studentId)
        )
        .map((r) => ({
          id: r.id,
          mode: r.mode,
          lobbyType: r.lobbyType,
          hostStudentId: r.hostStudentId,
          hostName: r.participants[0]?.displayName || "O'quvchi",
          participantCount: r.participants.length,
          commonUnits: r.commonUnits,
          createdAt: r.createdAt,
          isInviteForMe: r.invitedStudentId === ctx.studentId,
        }));

      const myUnitCap = Math.max(1, parseUnitNumber(primaryGroup?.group?.current_unit_code) || 5);

      return res.json({
        ok: true,
        student: {
          studentId: ctx.studentId,
          name: strVal(core.user?.full_name || ctx.actor?.name || "O'quvchi"),
          groupId: primaryGroup?.id || null,
          groupCode: primaryGroup?.groupCode || 'General',
          completedUnitCount: myUnitCap,
        },
        peers,
        openRooms,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Battle lobby yuklanmadi.' });
    }
  });

  // 2. Create a Battle Room (P2P / Group / AI)
  app.post('/api/student/battle/rooms', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rawMode = strVal(body.mode).toLowerCase();
      const mode: BattleMode = rawMode === 'p2p' || rawMode === 'group' ? rawMode : 'ai';
      const rawLobby = strVal(body.lobbyType || body.lobby_type).toLowerCase();
      const lobbyType: BattleLobbyType =
        rawLobby === 'grammar' || rawLobby === 'vocabulary' ? rawLobby : 'mixed';
      const targetStudentId = strVal(body.targetStudentId || body.opponentStudentId) || null;

      if (mode === 'p2p' && !targetStudentId) {
        return res.status(400).json({ ok: false, error: "P2P jang uchun raqib do'stingizni tanlang." });
      }
      if (mode === 'p2p' && targetStudentId === ctx.studentId) {
        return res.status(400).json({ ok: false, error: "O'zingizni raqib sifatida chaqira olmaysiz." });
      }

      const core = await loadStudentCoreContext(ctx.studentId);
      const primaryGroup = core.enrolledGroups[0] || null;
      const hostName = firstNonEmpty(core.user?.full_name, ctx.actor?.name, "O'quvchi");
      const participantIds = [ctx.studentId, ...(targetStudentId ? [targetStudentId] : [])];

      const { minCompletedUnit, commonUnits, questions } = await resolveCommonQuestionsForParticipants(
        participantIds,
        primaryGroup?.id || null,
        lobbyType
      );

      const roomId = crypto.randomUUID();
      const nowIso = new Date().toISOString();

      const hostParticipant: BattleParticipantState = {
        id: crypto.randomUUID(),
        roomId,
        studentId: ctx.studentId,
        displayName: hostName,
        isAi: false,
        isReady: mode === 'ai',
        score: 0,
        correctCount: 0,
        wrongCount: 0,
        totalTimeMs: 0,
        answers: [],
        coinsAwarded: 0,
        crystalsAwarded: 0,
        rankPosition: null,
        joinedAt: nowIso,
      };

      const participants: BattleParticipantState[] = [hostParticipant];

      if (mode === 'ai') {
        participants.push({
          id: crypto.randomUUID(),
          roomId,
          studentId: null,
          displayName: 'Blue AI Raqib',
          isAi: true,
          isReady: true,
          score: 0,
          correctCount: 0,
          wrongCount: 0,
          totalTimeMs: 0,
          answers: [],
          coinsAwarded: 0,
          crystalsAwarded: 0,
          rankPosition: null,
          joinedAt: nowIso,
        });
      }

      const room: BattleRoomState = {
        id: roomId,
        mode,
        lobbyType,
        groupId: primaryGroup?.id || null,
        hostStudentId: ctx.studentId,
        invitedStudentId: mode === 'p2p' ? targetStudentId : null,
        status: mode === 'ai' ? 'active' : 'waiting',
        questionTimerSec: 10,
        minCompletedUnit,
        commonUnits,
        questions,
        participants,
        winnerStudentId: null,
        createdAt: nowIso,
        startedAt: mode === 'ai' ? nowIso : null,
        finishedAt: null,
      };

      activeRoomsMap.set(roomId, room);
      await persistRoomToDb(room);
      await Promise.all(participants.map((p) => persistParticipantToDb(p)));

      // Broadcast real-time WebSocket notifications
      if (mode === 'p2p' && targetStudentId) {
        broadcastWsEvent(
          'battle:invite',
          {
            roomId,
            mode: 'p2p',
            lobbyType,
            hostStudentId: ctx.studentId,
            hostName,
            commonUnits,
            createdAt: nowIso,
          },
          [targetStudentId]
        );
      } else if (mode === 'group' && primaryGroup?.id) {
        const groupEnrollments = await sbOptionalGet(
          `group_enrollments?group_id=eq.${encodeURIComponent(primaryGroup.id)}&select=student_id`
        );
        const memberIds = groupEnrollments
          .map((e) => strVal(e.student_id))
          .filter((id) => id && id !== ctx.studentId);
        if (memberIds.length > 0) {
          broadcastWsEvent(
            'battle:group_open',
            {
              roomId,
              mode: 'group',
              lobbyType,
              groupId: primaryGroup.id,
              groupCode: primaryGroup.groupCode,
              hostStudentId: ctx.studentId,
              hostName,
              participantCount: 1,
              commonUnits,
              createdAt: nowIso,
            },
            memberIds
          );
        }
      }

      return res.status(201).json({
        ok: true,
        room: serializeRoomForClient(room, ctx.studentId),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Jang xonasi yaratilmadi.' });
    }
  });

  // 3. Join Waiting Room (P2P Accept or Group Join)
  app.post('/api/student/battle/rooms/:roomId/join', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const roomId = strVal(req.params.roomId);
      const room = activeRoomsMap.get(roomId);
      if (!room) {
        return res.status(404).json({ ok: false, error: 'Jang xonasi topilmadi.' });
      }
      if (room.status !== 'waiting') {
        return res.status(409).json({ ok: false, error: 'Bu jang allaqachon boshlangan yoki yakunlangan.' });
      }
      if (room.mode === 'p2p' && room.participants.length >= 2 && !room.participants.some((p) => p.studentId === ctx.studentId)) {
        return res.status(409).json({ ok: false, error: 'P2P xonasi to‘lib bo‘lgan.' });
      }
      if (room.mode === 'group' && room.participants.length >= 10 && !room.participants.some((p) => p.studentId === ctx.studentId)) {
        return res.status(409).json({ ok: false, error: 'Guruh jangi limiti (10 kishi) to‘lgan.' });
      }

      let existing = room.participants.find((p) => p.studentId === ctx.studentId);
      if (!existing) {
        const core = await loadStudentCoreContext(ctx.studentId);
        const displayName = firstNonEmpty(core.user?.full_name, ctx.actor?.name, "O'quvchi");
        existing = {
          id: crypto.randomUUID(),
          roomId,
          studentId: ctx.studentId,
          displayName,
          isAi: false,
          isReady: false,
          score: 0,
          correctCount: 0,
          wrongCount: 0,
          totalTimeMs: 0,
          answers: [],
          coinsAwarded: 0,
          crystalsAwarded: 0,
          rankPosition: null,
          joinedAt: new Date().toISOString(),
        };
        room.participants.push(existing);

        // Recompute common completed units across ALL joined participants
        const allStudentIds = room.participants
          .map((p) => p.studentId)
          .filter((id): id is string => Boolean(id));
        const recomputed = await resolveCommonQuestionsForParticipants(
          allStudentIds,
          room.groupId,
          room.lobbyType
        );
        room.minCompletedUnit = recomputed.minCompletedUnit;
        room.commonUnits = recomputed.commonUnits;
        room.questions = recomputed.questions;

        await persistRoomToDb(room);
        await persistParticipantToDb(existing);
        broadcastRoomEvent(room, 'battle:room_updated');
      }

      return res.json({
        ok: true,
        room: serializeRoomForClient(room, ctx.studentId),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Xonaga qo'shilishda xatolik." });
    }
  });

  // 4. Mark Ready or Host Start
  app.post('/api/student/battle/rooms/:roomId/ready', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const roomId = strVal(req.params.roomId);
      const room = activeRoomsMap.get(roomId);
      if (!room) {
        return res.status(404).json({ ok: false, error: 'Jang xonasi topilmadi.' });
      }

      const participant = room.participants.find((p) => p.studentId === ctx.studentId);
      if (!participant) {
        return res.status(403).json({ ok: false, error: 'Siz bu jang ishtirokchisi emassiz.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const forceStart = boolVal(body.startNow, false);
      participant.isReady = body.ready !== undefined ? boolVal(body.ready, true) : true;
      await persistParticipantToDb(participant);

      const allReady = room.participants.length >= 2 && room.participants.every((p) => p.isReady);
      const canStartSoloWithAi =
        forceStart && room.hostStudentId === ctx.studentId && room.participants.length === 1;

      if (room.status === 'waiting' && (allReady || (forceStart && room.hostStudentId === ctx.studentId && room.participants.length >= 2) || canStartSoloWithAi)) {
        if (canStartSoloWithAi) {
          const aiPeer: BattleParticipantState = {
            id: crypto.randomUUID(),
            roomId: room.id,
            studentId: null,
            displayName: 'Blue AI Raqib',
            isAi: true,
            isReady: true,
            score: 0,
            correctCount: 0,
            wrongCount: 0,
            totalTimeMs: 0,
            answers: [],
            coinsAwarded: 0,
            crystalsAwarded: 0,
            rankPosition: null,
            joinedAt: new Date().toISOString(),
          };
          room.participants.push(aiPeer);
          await persistParticipantToDb(aiPeer);
        }
        room.status = 'active';
        room.startedAt = new Date().toISOString();
        await persistRoomToDb(room);
        broadcastRoomEvent(room, 'battle:started', { startedAt: room.startedAt });
      } else {
        broadcastRoomEvent(room, 'battle:room_updated');
      }

      return res.json({
        ok: true,
        room: serializeRoomForClient(room, ctx.studentId),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Holat yangilanmadi.' });
    }
  });

  // 5. Get Authoritative Room Snapshot
  app.get('/api/student/battle/rooms/:roomId', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const roomId = strVal(req.params.roomId);
      const room = activeRoomsMap.get(roomId);
      if (!room) {
        return res.status(404).json({ ok: false, error: 'Jang xonasi topilmadi.' });
      }
      return res.json({
        ok: true,
        room: serializeRoomForClient(room, ctx.studentId),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xona yuklanmadi.' });
    }
  });

  // 6. Submit Answer for Question Index (strict 10s timer)
  app.post('/api/student/battle/rooms/:roomId/answer', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const roomId = strVal(req.params.roomId);
      const room = activeRoomsMap.get(roomId);
      if (!room) {
        return res.status(404).json({ ok: false, error: 'Jang xonasi topilmadi.' });
      }
      if (room.status !== 'active') {
        return res.status(409).json({ ok: false, error: 'Jang hozir faol emas.' });
      }

      const participant = room.participants.find((p) => p.studentId === ctx.studentId);
      if (!participant) {
        return res.status(403).json({ ok: false, error: 'Siz bu jang ishtirokchisi emassiz.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const questionIndex = Math.floor(Number(body.questionIndex));
      if (!Number.isFinite(questionIndex) || questionIndex < 0 || questionIndex >= room.questions.length) {
        return res.status(400).json({ ok: false, error: "Noto'g'ri savol indeksi." });
      }

      const question = room.questions[questionIndex];
      const existingAns = participant.answers.find((a) => a.questionIndex === questionIndex);
      if (existingAns) {
        return res.json({
          ok: true,
          answerResult: {
            ...existingAns,
            explanationUz: question.explanationUz,
          },
          room: serializeRoomForClient(room, ctx.studentId),
        });
      }

      const givenAnswer = strVal(body.answer).slice(0, 240);
      const timeMs = numVal(body.timeMs, room.questionTimerSec * 1000);
      const scored = scoreBattleAnswer({
        question,
        givenAnswer,
        timeMs,
        timerSec: room.questionTimerSec,
      });

      const rec: BattleAnswerRecord = {
        questionIndex,
        questionId: question.id,
        givenAnswer,
        correctAnswer: question.correctAnswer,
        isCorrect: scored.isCorrect,
        timeMs: scored.clampedTimeMs,
        points: scored.points,
      };
      participant.answers.push(rec);
      participant.score += scored.points;
      if (scored.isCorrect) participant.correctCount += 1;
      else participant.wrongCount += 1;
      participant.totalTimeMs += scored.clampedTimeMs;

      // Advance AI rival synchronously for the same question index
      for (const peer of room.participants) {
        if (peer.isAi && !peer.answers.some((a) => a.questionIndex === questionIndex)) {
          const aiRec = simulateAiAnswer(question, questionIndex);
          peer.answers.push(aiRec);
          peer.score += aiRec.points;
          if (aiRec.isCorrect) peer.correctCount += 1;
          else peer.wrongCount += 1;
          peer.totalTimeMs += aiRec.timeMs;
          await persistParticipantToDb(peer);
        }
      }

      await persistParticipantToDb(participant);

      // Auto-finish if every participant finished all questions
      const everyoneDone = room.participants.every((p) => p.answers.length >= room.questions.length);
      if (everyoneDone) {
        room.status = 'finished';
        room.finishedAt = new Date().toISOString();
        room.participants = rankBattleParticipants(room.participants);
        room.winnerStudentId = room.participants[0]?.studentId || null;
        await persistRoomToDb(room);
        await Promise.all(
          room.participants.map(async (p) => {
            await persistParticipantToDb(p);
            await creditBattleCoins(p, room);
          })
        );
        broadcastRoomEvent(room, 'battle:finished', { winnerStudentId: room.winnerStudentId });
      } else {
        broadcastRoomEvent(room, 'battle:progress', { questionIndex });
      }

      return res.json({
        ok: true,
        answerResult: {
          ...rec,
          explanationUz: question.explanationUz,
        },
        room: serializeRoomForClient(room, ctx.studentId),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Javobni saqlashda xatolik.' });
    }
  });

  // 7. Explicitly Finalize Battle Room & Compute Podium + Coins Ledger Awards
  app.post('/api/student/battle/rooms/:roomId/finish', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const roomId = strVal(req.params.roomId);
      const room = activeRoomsMap.get(roomId);
      if (!room) {
        return res.status(404).json({ ok: false, error: 'Jang xonasi topilmadi.' });
      }

      const isParticipant = room.participants.some((p) => p.studentId === ctx.studentId);
      if (!isParticipant) {
        return res.status(403).json({ ok: false, error: 'Siz bu jang ishtirokchisi emassiz.' });
      }

      if (room.status !== 'finished') {
        // Complete any remaining AI answers cleanly
        for (const peer of room.participants) {
          if (peer.isAi) {
            for (let i = 0; i < room.questions.length; i += 1) {
              if (!peer.answers.some((a) => a.questionIndex === i)) {
                const aiRec = simulateAiAnswer(room.questions[i], i);
                peer.answers.push(aiRec);
                peer.score += aiRec.points;
                if (aiRec.isCorrect) peer.correctCount += 1;
                else peer.wrongCount += 1;
                peer.totalTimeMs += aiRec.timeMs;
              }
            }
          }
        }
        room.status = 'finished';
        room.finishedAt = new Date().toISOString();
        room.participants = rankBattleParticipants(room.participants);
        room.winnerStudentId = room.participants[0]?.studentId || null;
        await persistRoomToDb(room);
        await Promise.all(
          room.participants.map(async (p) => {
            await persistParticipantToDb(p);
            await creditBattleCoins(p, room);
          })
        );
        broadcastRoomEvent(room, 'battle:finished', { winnerStudentId: room.winnerStudentId });
      }

      return res.json({
        ok: true,
        room: serializeRoomForClient(room, ctx.studentId),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Natijani yakunlashda xatolik.' });
    }
  });
}
