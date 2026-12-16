import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyWhiteboardIntent,
  buildFiveStageWhiteboardLesson,
  SPEAKING_MOODS,
  SPEAKING_ROLES,
  buildSpeakingTurnFallback,
  PRONUNCIATION_DECK,
  evaluatePronunciationWord,
  DEFAULT_DIALOGUE_PACKS,
  evaluateDialogueAnswers,
} from './studentAiSuiteRoutes';

// ---------------------------------------------------------------------------
// 1. Whiteboard AI Intent Gate & 5-Stage Lesson Structure
// ---------------------------------------------------------------------------
test('Whiteboard AI does NOT draw on greetings or thank-you chat messages', () => {
  for (const msg of ['Salom', 'Assalomu alaykum', 'Rahmat ustoz!', 'ok', 'Hi there']) {
    const intent = classifyWhiteboardIntent(msg);
    assert.equal(intent.shouldDrawOnBoard, false, `Expected chat-only for "${msg}"`);

    const lesson = buildFiveStageWhiteboardLesson(msg);
    assert.equal(lesson.shouldDrawOnBoard, false);
    assert.equal(lesson.stages.length, 0);
    assert.ok(lesson.chatReply.length > 5);
  }
});

test('Whiteboard AI builds 5-stage classroom lesson for grammar, error correction, and history', () => {
  for (const prompt of [
    'Past Simple formulasi',
    'I spokes English yesterday',
    'Ingliz tili tarixi haqida aytib ber',
    'Passive Voice qoidasi',
  ]) {
    const lesson = buildFiveStageWhiteboardLesson(prompt);
    assert.equal(lesson.shouldDrawOnBoard, true, `Expected whiteboard draw for "${prompt}"`);
    assert.equal(lesson.stages.length, 5, `Expected 5 stages for "${prompt}"`);
    assert.ok(lesson.boardSteps.length >= 5);
    assert.ok(lesson.notes.length > 0);
    assert.ok(lesson.transcript.length > 20);
  }
});

// ---------------------------------------------------------------------------
// 2. Speaking Studio Moods, 8 Photorealistic Roles & Unlimited Sessions
// ---------------------------------------------------------------------------
test('Speaking Studio provides 3 moods (strict coach has zero profanity) and 8 real-life roles', () => {
  assert.equal(SPEAKING_MOODS.length, 3);
  assert.equal(SPEAKING_ROLES.length, 8);

  const strictMood = SPEAKING_MOODS.find((m) => m.id === 'strict');
  assert.ok(strictMood, 'Strict coach mood must exist');
  const combinedStrictText = `${strictMood.systemPrompt} ${strictMood.openingEn} ${strictMood.openingUz}`.toLowerCase();
  for (const banned of ['eshshak', 'ahmoq', 'stupid', 'idiot', 'fuck', 'shit']) {
    assert.equal(combinedStrictText.includes(banned), false, `Profanity "${banned}" must never appear`);
  }

  const turn = buildSpeakingTurnFallback({
    mode: 'friendly',
    text: "He don't know where the station is.",
  });
  assert.ok(turn.replyEn.length > 5);
  assert.ok(turn.correction, 'Must detect "He don\'t" grammar mistake');
  assert.ok(turn.correction?.right.toLowerCase().includes("doesn't"));
  assert.equal(turn.correction?.headlineUz, 'Bunday aytilmaydi!');
});

// ---------------------------------------------------------------------------
// 3. Pronunciation Drill Evaluation
// ---------------------------------------------------------------------------
test('Pronunciation drill flags Xiaomi trap and rewards correct pronunciation', () => {
  assert.ok(PRONUNCIATION_DECK.length >= 6);
  const wrongRes = evaluatePronunciationWord({ wordId: 'xiaomi', spokenText: 'ksiomi' });
  assert.equal(wrongRes.isCorrect, false);
  assert.ok(wrongRes.headlineUz.includes("Bunday o'qilmaydi!"));
  assert.ok(wrongRes.headlineUz.includes('SHAO-mee'));

  const okRes = evaluatePronunciationWord({ wordId: 'xiaomi', spokenText: 'shao mee' });
  assert.equal(okRes.isCorrect, true);
  assert.ok(okRes.score >= 85);
});

// ---------------------------------------------------------------------------
// 4. Video & Audio Gap-Fill Dialogue Grading
// ---------------------------------------------------------------------------
test('Dialogue gap-fill catches spelling traps and awards crystals + rankDelta on 100%', () => {
  const pack = DEFAULT_DIALOGUE_PACKS[0];
  assert.equal(pack.id, 'dlg-business-trip');

  const trapEval = evaluateDialogueAnswers(pack, {
    l1: 'bussiness',
    l2: 'you',
    l3: 'here',
    l4: 'No',
    l5: 'holiday',
  });
  assert.equal(trapEval.correctCount, 4);
  assert.equal(trapEval.results[0].isCorrect, false);

  const perfectEval = evaluateDialogueAnswers(pack, {
    l1: 'business',
    l2: 'you',
    l3: 'here',
    l4: 'No',
    l5: 'holiday',
  });
  assert.equal(perfectEval.scorePct, 100);
  assert.equal(perfectEval.passed, true);
  assert.ok(perfectEval.crystalsEarned > 0);
  assert.ok(perfectEval.rankDelta > 0);
});

// ---------------------------------------------------------------------------
// 5. Static Hygiene: Zero Native <select>, Zero Raw /rest/v1/, Theme Exclusivity, Migration Parity
// ---------------------------------------------------------------------------
test('Student portal enforces zero native <select>, zero raw /rest/v1/, exclusive theme switch, and migration 030 parity', () => {
  const root = process.cwd();

  // Check zero native <select in src/features/student
  const studentDir = path.join(root, 'src', 'features', 'student');
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return /\.(jsx?|tsx?)$/.test(entry.name) ? [full] : [];
    });

  for (const file of walk(studentDir)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      /<select[\s>]/.test(content),
      false,
      `Native <select> found in ${path.relative(root, file)}`
    );
  }

  // Check zero raw /rest/v1/ in server/studentAiSuiteRoutes.ts
  const suiteSrc = fs.readFileSync(path.join(root, 'server', 'studentAiSuiteRoutes.ts'), 'utf8');
  assert.equal(suiteSrc.includes('/rest/v1/'), false, 'Raw /rest/v1/ must not appear in studentAiSuiteRoutes.ts');

  // Check zero theme toggles in StudentLayout.jsx (ONLY allowed inside StudentProfileScreen.jsx)
  const layoutSrc = fs.readFileSync(path.join(studentDir, 'StudentLayout.jsx'), 'utf8');
  assert.equal(/\b(setTheme|toggleTheme)\b/.test(layoutSrc), false, 'StudentLayout must not contain theme toggles');

  const profileSrc = fs.readFileSync(path.join(studentDir, 'StudentProfileScreen.jsx'), 'utf8');
  assert.ok(profileSrc.includes('theme-segmented-control'), 'StudentProfileScreen must host the exclusive theme switch');
  assert.ok(profileSrc.includes('lang-segmented-control'), 'StudentProfileScreen must host the UZ|RU|EN language switch');

  // Check migration 030 parity
  const migSupabase = fs.readFileSync(
    path.join(root, 'supabase', 'migrations', '20261213200001_030_student_universe_complete.sql'),
    'utf8'
  );
  const migBackend = fs.readFileSync(
    path.join(root, 'backend', 'migrations', '030_student_universe_complete.sql'),
    'utf8'
  );
  assert.equal(migSupabase.trim(), migBackend.trim(), 'Migration 030 must have exact parity');
});
