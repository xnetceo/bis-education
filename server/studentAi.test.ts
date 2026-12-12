import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  SPEAKER_PERSONAS,
  parseWhiteboardExplainResponse,
  registerStudentAiRoutes,
} from './studentAiRoutes.ts';
import {
  compareDictationSentence,
  evaluateReadingSubmission,
  evaluateVocabRecall,
} from './studentVocabAndReadingAi.ts';

test('parseWhiteboardExplainResponse recovers steps even from broken/truncated AI JSON', () => {
  const brokenJson = `\`\`\`json
  {"title": "Present Perfect", "steps": [
    {"stepNumber": 1, "heading": "Formula", "boardText": "have/has + V3", "explanationUz": "Hozirgi tugallangan zamon formulasi"},
    {"stepNumber": 2, "heading": "Signal words", "boardText": "already, yet, ever, since", "explanationUz": "Kalit so'zlar"
  `;
  const parsed = parseWhiteboardExplainResponse(brokenJson, 'Present Perfect');
  assert.ok(parsed.steps.length >= 1, 'should recover at least 1 valid step from truncated JSON');
  assert.equal(parsed.steps[0].boardText, 'have/has + V3');

  const completelyInvalid = '%%%{{{not json at all';
  const fallback = parseWhiteboardExplainResponse(completelyInvalid, 'Conditionals');
  assert.ok(fallback.steps.length >= 1, 'should return fallback steps on garbage output');
  assert.equal(fallback.title, 'Conditionals');
});

test('SPEAKER_PERSONAS exposes 8 real-life personas including Doctor and Police', () => {
  assert.equal(SPEAKER_PERSONAS.length, 8);
  const ids = new Set(SPEAKER_PERSONAS.map((p) => p.id));
  assert.ok(ids.has('doctor'), 'Doctor persona must exist');
  assert.ok(ids.has('police'), 'Police persona must exist');
  assert.ok(ids.has('airport'), 'Airport persona must exist');
  assert.ok(ids.has('waiter'), 'Waiter persona must exist');
  assert.ok(ids.has('interviewer'), 'Interviewer persona must exist');

  for (const p of SPEAKER_PERSONAS) {
    assert.ok(p.nameEn.length > 3);
    assert.ok(p.roleTitleUz.length > 3);
    assert.ok(p.openingLineEn.length > 5);
    assert.ok(p.targetPhrases.length >= 2);
  }
});

test('compareDictationSentence normalizes contractions, punctuation, and case accurately', () => {
  const exactContraction = compareDictationSentence("I don't know", 'i do not know');
  assert.equal(exactContraction.accuracyPct, 100);
  assert.equal(exactContraction.passed, true);
  assert.equal(exactContraction.missingWords.length, 0);
  assert.equal(exactContraction.wrongWords.length, 0);

  const punctuated = compareDictationSentence(
    "She's going to the library, isn't she?",
    'she is going to the library is not she'
  );
  assert.equal(punctuated.accuracyPct, 100);
  assert.equal(punctuated.passed, true);

  const failed = compareDictationSentence(
    'We must prepare our presentation before tomorrow morning.',
    'we prepare before morning'
  );
  assert.equal(failed.passed, false);
  assert.ok(failed.accuracyPct < 85);
  assert.ok(failed.missingWords.includes('presentation'));
  assert.ok(failed.diffTokens.some((t) => t.status === 'missing'));
});

test('evaluateVocabRecall enforces audio_type spelling + 12s honest recall gate, speak_recall, and context', async () => {
  const honestPass = await evaluateVocabRecall({
    mode: 'audio_type',
    expectedWord: 'schedule',
    studentInput: 'schedule',
    responseMs: 5400,
    useAi: false,
  });
  assert.equal(honestPass.passed, true);
  assert.equal(honestPass.isHonestRecall, true);
  assert.equal(honestPass.timedOut, false);
  assert.equal(honestPass.spellingAccuracyPct, 100);

  const slowFail = await evaluateVocabRecall({
    mode: 'audio_type',
    expectedWord: 'schedule',
    studentInput: 'schedule',
    responseMs: 14500,
    useAi: false,
  });
  assert.equal(slowFail.passed, false);
  assert.equal(slowFail.timedOut, true);
  assert.equal(slowFail.isHonestRecall, false);

  const speakPass = await evaluateVocabRecall({
    mode: 'speak_recall',
    expectedWord: 'confident',
    studentInput: 'confident',
    responseMs: 3200,
    useAi: false,
  });
  assert.equal(speakPass.passed, true);

  const contextPass = await evaluateVocabRecall({
    mode: 'context',
    expectedWord: 'achieve',
    translationUz: 'erishmoq',
    studentInput: 'She worked very hard to achieve her dream score.',
    responseMs: 9000,
    useAi: false,
  });
  assert.equal(contextPass.passed, true);
  assert.equal(contextPass.meaningOk, true);

  const contextMissingWord = await evaluateVocabRecall({
    mode: 'context',
    expectedWord: 'achieve',
    studentInput: 'I like playing football with my friends.',
    responseMs: 5000,
    useAi: false,
  });
  assert.equal(contextMissingWord.passed, false);
});

test('evaluateReadingSubmission rewards genuine comprehension and flags copy-paste summaries', async () => {
  const passage =
    'Every morning at eight oclock Aziz reviews his weekly study schedule before leaving home. ' +
    'He believes that building a daily habit helps him improve his English and feel confident during discussions. ' +
    'After school he visits the neighborhood library to read articles and prepare questions for his mentor.';

  const questions = [
    {
      id: 'q1',
      prompt: 'What does Aziz review every morning?',
      expectedAnswer: 'his weekly study schedule',
      keywords: ['weekly', 'study', 'schedule'],
    },
    {
      id: 'q2',
      prompt: 'Where does Aziz go after school?',
      expectedAnswer: 'the neighborhood library',
      keywords: ['neighborhood', 'library'],
    },
  ];

  const genuine = await evaluateReadingSubmission({
    passageText: passage,
    summaryText:
      'Aziz checks his plan each morning and studies at the local library so his English habit makes him more confident.',
    questions,
    answers: [
      { questionId: 'q1', answer: 'He checks his weekly study schedule.' },
      { questionId: 'q2', answer: 'He goes to the neighborhood library.' },
    ],
    targetWords: ['schedule', 'habit', 'confident', 'library', 'prepare'],
    useAi: false,
  });

  assert.equal(genuine.isCopyPasted, false);
  assert.equal(genuine.passed, true);
  assert.ok(genuine.scorePct >= 70);
  assert.ok(genuine.understoodWordsCount >= 3);
  assert.equal(genuine.questionResults.length, 2);
  assert.equal(genuine.questionResults[0].isCorrect, true);

  const copyPasted = await evaluateReadingSubmission({
    passageText: passage,
    summaryText: passage,
    questions,
    answers: [
      { questionId: 'q1', answer: 'schedule' },
      { questionId: 'q2', answer: 'library' },
    ],
    useAi: false,
  });

  assert.equal(copyPasted.isCopyPasted, true);
  assert.equal(copyPasted.passed, false);
});

test('GET /api/student/ai/speaker/personas enforces auth and returns 8 personas for authenticated student', async () => {
  const app = express();
  registerStudentAiRoutes(app, {
    verifyBearerWithGo: async (authHeader) => {
      if (authHeader === 'Bearer student-token') {
        return { uuid: '00000000-0000-0000-0000-000000000010', role: 'student', dbRole: 'student' };
      }
      if (authHeader === 'Bearer teacher-token') {
        return { uuid: '00000000-0000-0000-0000-000000000020', role: 'teacher', dbRole: 'teacher' };
      }
      return null;
    },
  });

  const server = app.listen(0);
  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    const unauth = await fetch(`http://127.0.0.1:${port}/api/student/ai/speaker/personas`);
    assert.equal(unauth.status, 401);

    const teacherForbidden = await fetch(`http://127.0.0.1:${port}/api/student/ai/speaker/personas`, {
      headers: { Authorization: 'Bearer teacher-token' },
    });
    assert.equal(teacherForbidden.status, 403);

    const okRes = await fetch(`http://127.0.0.1:${port}/api/student/ai/speaker/personas`, {
      headers: { Authorization: 'Bearer student-token' },
    });
    assert.equal(okRes.status, 200);
    const json = await okRes.json();
    assert.equal(json.ok, true);
    assert.equal(json.personas.length, 8);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
