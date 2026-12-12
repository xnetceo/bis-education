import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  buildUnitLearningPack,
  computeUnitPathStates,
  extractMovieSegmentsFromSrtOrText,
} from './bookToLearningPathEngine.ts';
import {
  advanceMovieSegmentState,
  computeNextSrsState,
  evaluateOverdueMandatoryTasks,
} from './studentLearningRoutes.ts';
import {
  computePaymentReminder,
  computeRankingBoard,
  evaluateShopRedemption,
  registerStudentEconomyRoutes,
} from './studentEconomyRoutes.ts';
import { compareDictationSentence } from './studentVocabAndReadingAi.ts';
import { containsBannedStubText } from './unitExerciseBank.ts';

test('Sequential unit unlocking keeps Unit 2 locked until Unit 1 EXAM passes >= 70%', () => {
  const units = [
    { bookId: 'book-1', unitNumber: 1, unitTitle: 'Unit 1: Basics' },
    { bookId: 'book-1', unitNumber: 2, unitTitle: 'Unit 2: Past Tense' },
    { bookId: 'book-1', unitNumber: 3, unitTitle: 'Unit 3: Future' },
  ];

  // Initial state: Unit 1 current, Unit 2 & 3 locked
  const initial = computeUnitPathStates(units, []);
  assert.equal(initial[0].status, 'current');
  assert.equal(initial[1].status, 'locked');
  assert.equal(initial[2].status, 'locked');

  // Unit 1 exam failed (60% < 70%) -> Unit 2 remains strictly locked
  const failedExam = computeUnitPathStates(units, [
    {
      unit_number: 1,
      progress_pct: 100,
      exercises_completed: 24,
      exercises_total: 24,
      exam_score_pct: 60,
      exam_passed: false,
    },
  ]);
  assert.equal(failedExam[0].status, 'current');
  assert.equal(failedExam[1].status, 'locked');

  // Unit 1 exam passed (82% >= 70%) -> Unit 1 completed, Unit 2 unlocks as current, Unit 3 still locked
  const passedExam = computeUnitPathStates(units, [
    {
      unit_number: 1,
      progress_pct: 100,
      exercises_completed: 24,
      exercises_total: 24,
      exam_score_pct: 82,
      exam_passed: true,
    },
  ]);
  assert.equal(passedExam[0].status, 'completed');
  assert.equal(passedExam[1].status, 'current');
  assert.equal(passedExam[2].status, 'locked');
});

test('Overdue mandatory extra lesson automatically triggers Red List with reason and clears when done', () => {
  const nowMs = Date.parse('2026-12-15T12:00:00Z');

  const overdue = evaluateOverdueMandatoryTasks(
    [
      {
        id: 'extra-1',
        title: 'Unit 2 Listening Extra Lesson',
        kind: 'extra_lesson',
        dueAt: '2026-12-14T18:00:00Z',
        isCompleted: false,
      },
    ],
    nowMs
  );
  assert.equal(overdue.shouldRedList, true);
  assert.equal(overdue.overdueItems.length, 1);
  assert.match(overdue.reason, /Qo'shimcha dars \/ vazifa bajarilmadi: Unit 2 Listening Extra Lesson/);

  const cleared = evaluateOverdueMandatoryTasks(
    [
      {
        id: 'extra-1',
        title: 'Unit 2 Listening Extra Lesson',
        kind: 'extra_lesson',
        dueAt: '2026-12-14T18:00:00Z',
        isCompleted: true,
      },
    ],
    nowMs
  );
  assert.equal(cleared.shouldRedList, false);
  assert.equal(cleared.clearedAllOverdue, true);
});

test('Movie Listening SRT parser + sequential segment unlock blocks skipping and advances on >= 85%', () => {
  const srt = [
    '1',
    '00:00:01,000 --> 00:00:04,500',
    "I don't know where the station is.",
    '',
    '2',
    '00:00:05,000 --> 00:00:08,200',
    'Turn left at the next corner.',
  ].join('\n');

  const segments = extractMovieSegmentsFromSrtOrText(srt);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].startSec, 1);
  assert.equal(segments[0].endSec, 4.5);
  assert.equal(segments[0].textEn, "I don't know where the station is.");

  // Cannot skip ahead to segment 1 while unlockedSegmentIndex === 0
  const skipAttempt = advanceMovieSegmentState({
    currentUnlockedIndex: 0,
    currentCompletedCount: 0,
    totalSegments: 2,
    segmentIndex: 1,
    comparison: compareDictationSentence(segments[1].textEn, segments[1].textEn),
  });
  assert.equal(skipAttempt.locked, true);
  assert.equal(skipAttempt.unlockedSegmentIndex, 0);

  // Passing segment 0 (>= 85%) unlocks segment 1
  const passSeg0 = advanceMovieSegmentState({
    currentUnlockedIndex: 0,
    currentCompletedCount: 0,
    totalSegments: 2,
    segmentIndex: 0,
    comparison: compareDictationSentence(segments[0].textEn, 'i do not know where the station is'),
  });
  assert.equal(passSeg0.locked, false);
  assert.equal(passSeg0.advanced, true);
  assert.equal(passSeg0.unlockedSegmentIndex, 1);
  assert.equal(passSeg0.completedSegments, 1);
  assert.equal(passSeg0.isCompleted, false);

  // Passing segment 1 marks movie completed
  const passSeg1 = advanceMovieSegmentState({
    currentUnlockedIndex: 1,
    currentCompletedCount: 1,
    totalSegments: 2,
    segmentIndex: 1,
    comparison: compareDictationSentence(segments[1].textEn, 'Turn left at the next corner'),
  });
  assert.equal(passSeg1.isCompleted, true);
  assert.equal(passSeg1.completedSegments, 2);
});

test('Shop redemption rejects insufficient coins with 400 and deducts accurately when sufficient', () => {
  const insufficient = evaluateShopRedemption({
    studentCoins: 45,
    itemPriceCoins: 150,
    itemStockQty: 5,
    itemIsActive: true,
  });
  assert.equal(insufficient.ok, false);
  if (!insufficient.ok) {
    assert.equal(insufficient.status, 400);
    assert.match(insufficient.error, /Coin yetarli emas/i);
  }

  const outOfStock = evaluateShopRedemption({
    studentCoins: 500,
    itemPriceCoins: 100,
    itemStockQty: 0,
    itemIsActive: true,
  });
  assert.equal(outOfStock.ok, false);

  const valid = evaluateShopRedemption({
    studentCoins: 350,
    itemPriceCoins: 150,
    itemStockQty: 4,
    itemIsActive: true,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.remainingCoins, 200);
    assert.equal(valid.remainingStock, 3);
  }
});

test('buildUnitLearningPack generates 20+ clean exercises, exam, vocab, and reading with zero banned stubs', async () => {
  const pack = await buildUnitLearningPack({
    bookId: '00000000-0000-0000-0000-000000000777',
    bookTitle: 'English File Pre-Intermediate',
    unitNumber: 1,
    unitTitle: 'Daily Habits & Present Simple',
    chunkText:
      'Maria wakes up early every weekday and prepares breakfast for her family. ' +
      'She catches the morning train and arrives at the design studio before nine.',
    skipDbCache: true,
  });

  assert.ok(pack.exercises.length >= 20, `expected >= 20 exercises, got ${pack.exercises.length}`);
  assert.ok(pack.examQuestions.length >= 10, `expected >= 10 exam questions, got ${pack.examQuestions.length}`);
  assert.ok(pack.vocabItems.length >= 15, `expected >= 15 vocab items, got ${pack.vocabItems.length}`);
  assert.ok(pack.readingPassage.text.length > 80);

  for (const ex of pack.exercises) {
    assert.equal(containsBannedStubText(ex.prompt), false, `banned stub in prompt: ${ex.prompt}`);
    assert.equal(containsBannedStubText(ex.answer), false, `banned stub in answer: ${ex.answer}`);
  }
});

test('SRS box progression advances 0->1->2->3->4 on pass and resets to 0 on wrong answer', () => {
  const now = Date.parse('2026-12-15T10:00:00Z');
  const step1 = computeNextSrsState(0, true, now);
  assert.equal(step1.nextBox, 1);
  assert.equal(step1.intervalDays, 1);

  const step2 = computeNextSrsState(1, true, now);
  assert.equal(step2.nextBox, 2);
  assert.equal(step2.intervalDays, 3);

  const step3 = computeNextSrsState(2, true, now);
  assert.equal(step3.nextBox, 3);
  assert.equal(step3.intervalDays, 7);

  const wrongReset = computeNextSrsState(3, false, now);
  assert.equal(wrongReset.nextBox, 0);
  assert.equal(wrongReset.intervalDays, 0);
});

test('Ranking board & early payment bonus reminder compute accurately', () => {
  const board = computeRankingBoard(
    [
      { studentId: 's1', fullName: 'Ali', displayCode: 'ST-01', totalCoins: 100, totalCrystals: 80, totalStars: 4 },
      { studentId: 's2', fullName: 'Malika', displayCode: 'ST-02', totalCoins: 200, totalCrystals: 150, totalStars: 6 },
      { studentId: 's3', fullName: 'Javohir', displayCode: 'ST-03', totalCoins: 120, totalCrystals: 110, totalStars: 9 },
    ],
    { metric: 'crystals', currentStudentId: 's3' }
  );
  assert.equal(board.topThree[0].studentId, 's2');
  assert.equal(board.myRank, 2);

  const byStars = computeRankingBoard(
    [
      { studentId: 's1', fullName: 'Ali', displayCode: 'ST-01', totalCoins: 100, totalCrystals: 80, totalStars: 4 },
      { studentId: 's3', fullName: 'Javohir', displayCode: 'ST-03', totalCoins: 120, totalCrystals: 110, totalStars: 9 },
    ],
    { metric: 'stars', currentStudentId: 's3' }
  );
  assert.equal(byStars.topThree[0].studentId, 's3');
  assert.equal(byStars.myRank, 1);

  const reminder = computePaymentReminder({
    monthlyPriceSom: 850000,
    dueDayOfMonth: 20,
    now: new Date('2026-12-14T10:00:00Z'),
  });
  assert.equal(reminder.daysUntilDue, 6);
  assert.equal(reminder.earlyBonusEligible, true);
  assert.equal(reminder.earlyBonusCoins, 100);
});

test('Reception shop management routes reject student role with 403', async () => {
  const app = express();
  registerStudentEconomyRoutes(app, {
    verifyBearerWithGo: async (authHeader) => {
      if (authHeader === 'Bearer student-token') {
        return { uuid: '00000000-0000-0000-0000-000000000010', role: 'student', dbRole: 'student' };
      }
      return null;
    },
  });

  const server = app.listen(0);
  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    const res = await fetch(`http://127.0.0.1:${port}/api/reception/shop/items`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer student-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Blue Hoodie', priceCoins: 200 }),
    });
    assert.equal(res.status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
