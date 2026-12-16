import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  buildBattleQuestionsFromCommonUnits,
  computeCommonCompletedUnits,
  parseUnitNumber,
  rankBattleParticipants,
  registerStudentBattleRoutes,
  scoreBattleAnswer,
  type BattleParticipantState,
} from './studentBattleRoutes.ts';
import {
  computeLevelCertificateRoadmap,
  generateCertificateCode,
  normalizeLevelName,
  OFFICIAL_BLUE_LEVELS,
  registerStudentCertificateRoutes,
} from './studentCertificateRoutes.ts';
import {
  buildEncyclopedicFallback,
  parseWhiteboardExplainPayload,
  registerStudentWhiteboardAiRoutes,
  shouldDrawWhiteboardForQuestion,
} from './studentWhiteboardAiRoutes.ts';
import { containsBannedStubText } from './unitExerciseBank.ts';

async function withTestServer(
  setup: (app: express.Express) => void,
  fn: (baseUrl: string) => Promise<void>
) {
  const app = express();
  setup(app);
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('parseUnitNumber extracts integer unit numbers cleanly', () => {
  assert.equal(parseUnitNumber('Unit 5'), 5);
  assert.equal(parseUnitNumber('U3'), 3);
  assert.equal(parseUnitNumber('unit_12'), 12);
  assert.equal(parseUnitNumber(''), 0);
});

test('computeCommonCompletedUnits enforces strict intersection across all battle participants', () => {
  // Student A finished Units 1..7, Student B finished Units 1..3 => ONLY Units 1..3 allowed
  const res = computeCommonCompletedUnits(
    [
      [1, 2, 3, 4, 5, 6, 7],
      [1, 2, 3],
    ],
    2
  );
  assert.equal(res.minCompletedUnit, 3);
  assert.deepEqual(res.commonUnits, [1, 2, 3]);

  // Group battle with 3 students: intersection stops at minimum finished unit (Unit 2)
  const groupRes = computeCommonCompletedUnits(
    [
      [1, 2, 3, 4, 5],
      [1, 2, 3],
      [1, 2],
    ],
    1
  );
  assert.equal(groupRes.minCompletedUnit, 2);
  assert.deepEqual(groupRes.commonUnits, [1, 2]);
});

test('buildBattleQuestionsFromCommonUnits generates 10 authentic questions strictly <= minCompletedUnit with zero stub text', () => {
  const commonUnits = [1, 2, 3];
  const questions = buildBattleQuestionsFromCommonUnits({
    commonUnits,
    lobbyType: 'mixed',
    count: 10,
  });

  assert.equal(questions.length, 10);
  for (const q of questions) {
    assert.ok(
      commonUnits.includes(q.unitNumber),
      `Question unit ${q.unitNumber} must be in common completed units [${commonUnits.join(', ')}]`
    );
    assert.equal(containsBannedStubText(q.prompt), false);
    assert.equal(containsBannedStubText(q.correctAnswer), false);
    assert.equal(containsBannedStubText(q.explanationUz), false);
    if (q.format === 'fill_choice') {
      assert.ok(Array.isArray(q.options) && q.options.length >= 3);
      assert.ok(q.options.includes(q.correctAnswer));
    } else if (q.format === 'construct') {
      assert.ok(Array.isArray(q.scrambledWords) && q.scrambledWords.length >= 3);
    }
  }

  // Grammar-only filter
  const grammarOnly = buildBattleQuestionsFromCommonUnits({
    commonUnits: [1, 2],
    lobbyType: 'grammar',
    count: 8,
  });
  assert.equal(grammarOnly.length, 8);
  assert.ok(grammarOnly.every((q) => q.unitNumber <= 2));
});

test('scoreBattleAnswer applies 10-second speed bonus and zero points on wrong answers', () => {
  const [q] = buildBattleQuestionsFromCommonUnits({
    commonUnits: [1, 2],
    lobbyType: 'grammar',
    count: 1,
  });

  const fastRight = scoreBattleAnswer({
    question: q,
    givenAnswer: q.correctAnswer,
    timeMs: 1200,
    timerSec: 10,
  });
  const slowRight = scoreBattleAnswer({
    question: q,
    givenAnswer: q.correctAnswer,
    timeMs: 8800,
    timerSec: 10,
  });
  const wrong = scoreBattleAnswer({
    question: q,
    givenAnswer: '__definitely_wrong__',
    timeMs: 500,
    timerSec: 10,
  });

  assert.equal(fastRight.isCorrect, true);
  assert.equal(slowRight.isCorrect, true);
  assert.ok(fastRight.points > slowRight.points, 'Faster correct answer must earn more points');
  assert.equal(wrong.isCorrect, false);
  assert.equal(wrong.points, 0);
});

test('rankBattleParticipants computes 1st/2nd/3rd podium order and awards coins properly', () => {
  const mk = (id: string, name: string, score: number, totalTimeMs: number): BattleParticipantState => ({
    id,
    roomId: 'room-1',
    studentId: id,
    displayName: name,
    isAi: false,
    isReady: true,
    score,
    correctCount: Math.round(score / 100),
    wrongCount: 0,
    totalTimeMs,
    answers: [],
    coinsAwarded: 0,
    crystalsAwarded: 0,
    rankPosition: null,
    joinedAt: new Date().toISOString(),
  });

  const ranked = rankBattleParticipants([
    mk('s1', 'Ali', 720, 26000),
    mk('s2', 'Madina', 950, 21000),
    mk('s3', 'Jasur', 720, 19000),
  ]);

  assert.equal(ranked[0].studentId, 's2');
  assert.equal(ranked[0].rankPosition, 1);
  assert.ok(ranked[0].coinsAwarded > ranked[1].coinsAwarded);

  // Tie-break by faster totalTimeMs
  assert.equal(ranked[1].studentId, 's3');
  assert.equal(ranked[1].rankPosition, 2);
  assert.equal(ranked[2].studentId, 's1');
  assert.equal(ranked[2].rankPosition, 3);
});

test('generateCertificateCode returns verifiable BLUE-2026-XXXXX code and roadmap covers all 6 official levels', () => {
  assert.equal(OFFICIAL_BLUE_LEVELS.length, 6);
  const code = generateCertificateCode(2026);
  assert.match(code, /^BLUE-2026-[A-Z0-9]{5}$/);

  assert.equal(normalizeLevelName('Pre-Intermediate B1-'), 'Pre-Intermediate');
  assert.equal(normalizeLevelName('IELTS Intensive'), 'IELTS');

  const roadmap = computeLevelCertificateRoadmap({
    studentId: 'stu-1',
    studentName: 'Sarvar Karimov',
    currentLevelRaw: 'Pre-Intermediate',
    currentUnitProgressPct: 62,
    teacherName: 'Aziza Rasulova',
    existingCerts: [
      {
        id: 'cert-1',
        student_id: 'stu-1',
        level_name: 'Beginner',
        score_pct: 98,
        certificate_code: 'BLUE-2026-AB12C',
        teacher_name: 'Aziza Rasulova',
        center_name: 'Blue',
        issued_at: '2026-05-10T10:00:00.000Z',
      },
    ],
  });

  assert.equal(roadmap.length, 6);
  assert.equal(roadmap[0].levelName, 'Beginner');
  assert.equal(roadmap[0].status, 'issued');
  assert.equal(roadmap[0].certificate?.certificateCode, 'BLUE-2026-AB12C');
  assert.equal(roadmap[1].levelName, 'Elementary');
  assert.equal(roadmap[1].status, 'eligible');
  assert.equal(roadmap[2].levelName, 'Pre-Intermediate');
  assert.equal(roadmap[2].status, 'in_progress');
  assert.equal(roadmap[2].progressPct, 62);
  assert.equal(roadmap[5].levelName, 'IELTS');
  assert.equal(roadmap[5].status, 'locked');
});

test('Smart Whiteboard AI strictly gates casual chat (no drawing) vs grammar formulas (concise board)', () => {
  // Casual messages MUST NOT draw on board
  assert.equal(shouldDrawWhiteboardForQuestion('Salom'), false);
  assert.equal(shouldDrawWhiteboardForQuestion('Qandaysiz?'), false);
  assert.equal(shouldDrawWhiteboardForQuestion('Rahmat!'), false);

  const salomPayload = buildEncyclopedicFallback('Salom');
  assert.equal(salomPayload.shouldDrawOnBoard, false);
  assert.deepEqual(salomPayload.boardSteps, []);
  assert.ok(salomPayload.chatReply.length > 10);

  // Grammar question MUST draw concise Past Simple formula on board
  assert.equal(shouldDrawWhiteboardForQuestion('Past Simple tushuntir'), true);
  const pastSimplePayload = buildEncyclopedicFallback('Past Simple tushuntir');
  assert.equal(pastSimplePayload.shouldDrawOnBoard, true);
  assert.ok(pastSimplePayload.boardSteps.length >= 4);
  const allBoardText = pastSimplePayload.boardSteps.map((s) => `${s.text} ${s.subtext || ''}`).join(' ');
  assert.ok(allBoardText.includes('V2') || allBoardText.includes('V-ed'), 'Past Simple board must include V2/V-ed formula');

  // Parser preserves explicit shouldDrawOnBoard: false from LLM JSON
  const parsedCasual = parseWhiteboardExplainPayload(
    JSON.stringify({
      shouldDrawOnBoard: false,
      title: 'Suhbat',
      topic: 'Suhbat',
      chatReply: 'Vaalaykum assalom! Qaysi mavzuni tushuntirib beray?',
      speechText: '',
      boardSteps: [],
    }),
    'Salom'
  );
  assert.equal(parsedCasual.shouldDrawOnBoard, false);
  assert.deepEqual(parsedCasual.boardSteps, []);
});

test('Auth guards reject unauthenticated requests on Battle, Certificates, and Whiteboard routes with 401', async () => {
  const verifyBearerWithGo = async () => null;
  await withTestServer(
    (app) => {
      registerStudentBattleRoutes(app, { verifyBearerWithGo });
      registerStudentCertificateRoutes(app, { verifyBearerWithGo });
      registerStudentWhiteboardAiRoutes(app, { verifyBearerWithGo });
    },
    async (baseUrl) => {
      const r1 = await fetch(`${baseUrl}/api/student/battle/lobby`);
      assert.equal(r1.status, 401);

      const r2 = await fetch(`${baseUrl}/api/student/certificates`);
      assert.equal(r2.status, 401);

      const r3 = await fetch(`${baseUrl}/api/student/whiteboard/explain`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'Past Simple tushuntir' }),
      });
      assert.equal(r3.status, 401);
    }
  );
});
