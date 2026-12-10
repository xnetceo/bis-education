import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuestionComparisonRows,
  computeAssignmentStats,
  exerciseTypeUzLabel,
  formatHomeworkDueLabel,
  normalizeAiReview,
  normalizeAssignment,
  normalizeSubmission,
  shuffleQuestionsForStudent,
  splitAssignmentsByCategory,
} from './homeworkUtils.ts';
import {
  ALL_CLASSROOM_EXERCISE_TYPES,
  buildGroundedExercisesFromPassages,
  isStubOrCorruptQuestion,
  sanitizeAndValidateQuestions,
  stripLeadingChoicePrefix,
} from '../../../server/ragEngine.ts';
import { buildEducationalSvgVisual, escapeXml } from '../../../server/imageGenService.ts';

test('normalizeAiReview extracts percentages, weak areas, mistakes, and recommendations', () => {
  const review = normalizeAiReview({
    vocab_pct: 84.4,
    accuracy_pct: 76,
    weak_areas: ['Present Perfect', 'Irregular verbs'],
    mistakes: ['"goed" o‘rniga "went"', '"since 2 years" o‘rniga "for 2 years"'],
    teacher_recommendations: ['Dars boshida 5 daqiqa irregular verbs takrorlang'],
    summary: "O'quvchi lug'atni yaxshi yodlagan, zamonlarda xato bor.",
  });

  assert.ok(review);
  assert.equal(review.vocabPct, 84);
  assert.equal(review.accuracyPct, 76);
  assert.equal(review.weakAreas.length, 2);
  assert.equal(review.mistakes.length, 2);
  assert.equal(review.recommendations.length, 1);
});

test('computeAssignmentStats calculates submitted, pending, reviewed and completionPct', () => {
  const hw = normalizeAssignment({
    id: 'hw-1',
    group_id: 'g-1',
    title: 'Unit 4 Vocabulary & Speaking',
    type: 'voice',
    submissions: [
      { id: 's-1', student_name: 'Ali', status: 'reviewed', ai_review: { vocabPct: 90 } },
      { id: 's-2', student_name: 'Madina', status: 'submitted' },
    ],
  });

  const stats = computeAssignmentStats(hw, 10);
  assert.equal(stats.submittedCount, 2);
  assert.equal(stats.totalStudents, 10);
  assert.equal(stats.pendingCount, 8);
  assert.equal(stats.reviewedCount, 1);
  assert.equal(stats.completionPct, 20);
});

test('formatHomeworkDueLabel formats upcoming and overdue times in clean Uzbek', () => {
  const now = Date.parse('2026-11-26T10:00:00Z');
  assert.equal(formatHomeworkDueLabel('2026-11-26T13:00:00Z', now), 'Darsgacha 3 soat qoldi');
  assert.equal(formatHomeworkDueLabel('2026-11-26T09:00:00Z', now), "Muddati o'tgan");
  assert.equal(formatHomeworkDueLabel('', now), 'Keyingi darsgacha');
});

test('shuffleQuestionsForStudent is deterministic per student, differs across students, and preserves correct answer mapping', () => {
  const bank = [
    {
      id: 'q1',
      prompt: 'Choose the past tense of go',
      options: ['went', 'goed', 'going', 'goes'],
      answer: 'A',
    },
    {
      id: 'q2',
      prompt: 'Choose the synonym of resilient',
      options: ['fragile', 'adaptable', 'weak', 'rigid'],
      answer: 'B',
    },
    {
      id: 'q3',
      prompt: 'Select the correct preposition: interested ___',
      options: ['on', 'at', 'in', 'to'],
      answer: 'C',
    },
    {
      id: 'q4',
      prompt: 'Which word means commute?',
      options: ['sleep', 'eat', 'write', 'travel regularly'],
      answer: 'D',
    },
  ];

  const expectedCorrectText: Record<string, string> = {
    q1: 'went',
    q2: 'adaptable',
    q3: 'in',
    q4: 'travel regularly',
  };

  const s1a = shuffleQuestionsForStudent(bank, 'student-101', 'hw-unit4');
  const s1b = shuffleQuestionsForStudent(bank, 'student-101', 'hw-unit4');
  const s2 = shuffleQuestionsForStudent(bank, 'student-202', 'hw-unit4');

  assert.deepEqual(s1a, s1b);
  assert.equal(s1a.length, bank.length);

  for (const item of [...s1a, ...s2]) {
    const idx = item.answer.charCodeAt(0) - 65;
    assert.equal(idx, (item as any).correctIndex);
    assert.equal(item.options[idx], expectedCorrectText[item.id]);
  }

  assert.notDeepEqual(s1a, s2);
});

test('splitAssignmentsByCategory cleanly separates course_lesson and extra_library assignments', () => {
  const courseHw = normalizeAssignment({
    id: 'hw-course',
    title: 'Unit 3 Past Simple',
    category: 'course_lesson',
    unit_number: 3,
    questions_json: [
      {
        id: 'q1',
        type: 'mcq',
        prompt: 'She ___ to Samarkand yesterday.',
        options: ['went', 'goes', 'going', 'gone'],
        correct_answer: 'went',
        explanation_uz: "O'tgan zamon fe'li 'went' ishlatiladi.",
      },
    ],
  });

  const extraHw = normalizeAssignment({
    id: 'hw-extra',
    title: 'Canton Whitepaper — 1-5-betlar testi',
    category: 'extra_library',
    source_book_id: 'book-canton',
    page_start: 1,
    page_end: 5,
    questions_json: [
      {
        id: 'q1',
        type: 'fill_blank',
        prompt: 'Complete: Privacy-enabled interoperability requires ___ settlement.',
        correct_answer: 'atomic',
        explanation_uz: 'Matnga ko‘ra atomic settlement ishlatiladi.',
      },
    ],
  });

  const inferredExtra = normalizeAssignment({
    id: 'hw-inferred',
    title: 'Grammar Extra Practice',
    source_book_id: 'book-2',
    page_start: 10,
    page_end: 12,
  });

  assert.equal(courseHw.category, 'course_lesson');
  assert.equal(extraHw.category, 'extra_library');
  assert.equal(extraHw.sourceBookId, 'book-canton');
  assert.equal(extraHw.pageStart, 1);
  assert.equal(extraHw.pageEnd, 5);
  assert.equal(inferredExtra.category, 'extra_library');

  const split = splitAssignmentsByCategory([courseHw, extraHw, inferredExtra]);
  assert.equal(split.courseLessons.length, 1);
  assert.equal(split.extraLibrary.length, 2);
  assert.equal(exerciseTypeUzLabel('error_correction'), 'Xato tuzatish');
  assert.equal(exerciseTypeUzLabel('vocab_audio'), "Lug'at / Audio");
});

test('buildQuestionComparisonRows compares student answer_json against assignment answer key', () => {
  const assignment = normalizeAssignment({
    id: 'hw-cmp',
    title: 'Grammar Check',
    category: 'extra_library',
    questions_json: [
      {
        id: 'q1',
        type: 'mcq',
        prompt: 'Choose the right verb: He ___ English every day.',
        options: ['studies', 'study', 'studied', 'studying'],
        correct_answer: 'studies',
        explanation_uz: '3-shaxs birlikda -ies qo‘shiladi.',
      },
      {
        id: 'q2',
        type: 'fill_blank',
        prompt: 'They have lived here ___ 2021.',
        correct_answer: 'since',
        explanation_uz: 'Aniq boshlanish nuqtasi uchun since ishlatiladi.',
      },
      {
        id: 'q3',
        type: 'error_correction',
        prompt: 'Fix the sentence: She did not went home.',
        correct_answer: 'She did not go home.',
        explanation_uz: 'did not dan keyin fe’lning asosiy shakli keladi.',
      },
    ],
  });

  const submission = normalizeSubmission({
    id: 'sub-1',
    student_name: 'Sardor',
    answer_json: {
      q1: 'studies',
      q2: 'for',
    },
  });

  const rows = buildQuestionComparisonRows(assignment, submission);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].status, 'correct');
  assert.equal(rows[1].status, 'incorrect');
  assert.equal(rows[1].studentAnswer, 'for');
  assert.equal(rows[1].correctAnswer, 'since');
  assert.equal(rows[2].status, 'unanswered');
});

test('ragEngine blocks banned stub patterns, double prefixes, and [object Object] while validating all 7 types', () => {
  assert.equal(stripLeadingChoicePrefix('A) A) resilient'), 'resilient');
  assert.equal(stripLeadingChoicePrefix('B. adaptable'), 'adaptable');

  const fakeStub = {
    id: 'bad-1',
    type: 'mcq' as const,
    prompt: 'Choose the correct form',
    options: [
      'A) Contextually accurate form',
      'B) Incorrect tense form',
      'C) Unrelated lexical choice',
      'D) Incomplete phrase',
    ],
    correct_answer: 'A) Contextually accurate form',
  };
  assert.equal(isStubOrCorruptQuestion(fakeStub), true);

  const corruptObject = {
    id: 'bad-2',
    type: 'fill_blank' as const,
    prompt: 'Fill in [object Object]',
    correct_answer: 'something',
  };
  assert.equal(isStubOrCorruptQuestion(corruptObject), true);

  const validQuestions = [
    {
      id: 'v1',
      type: 'mcq',
      prompt: 'Which word best describes a network connecting independent systems?',
      options: ['A) Interoperable', 'B) Isolated', 'C) Fragile', 'D) Obsolete'],
      correct_answer: 'A) Interoperable',
      explanation_uz: 'Interoperable — tizimlar o‘zaro uyg‘un ishlashini anglatadi.',
    },
    {
      id: 'v2',
      type: 'fill_blank',
      prompt: 'The committee reached a ___ after three hours of debate.',
      correct_answer: 'consensus',
      explanation_uz: 'Consensus — umumiy kelishuv.',
    },
    {
      id: 'v3',
      type: 'word_bank',
      prompt: 'Select the best academic word: Strict privacy controls ___ institutional adoption.',
      word_bank: ['enable', 'hinder', 'cancel', 'shrink'],
      correct_answer: 'enable',
      explanation_uz: 'Enable — imkoniyat yaratadi.',
    },
    {
      id: 'v4',
      type: 'matching',
      prompt: 'Match each term to its meaning.',
      pairs: [
        { left: 'settlement', right: 'final completion of a transaction' },
        { left: 'governance', right: 'rules and decision-making structure' },
        { left: 'auditability', right: 'ability to verify historical records' },
      ],
      correct_answer: 'settlement -> final completion of a transaction',
      explanation_uz: 'Atamalarni ma’nosi bilan moslang.',
    },
    {
      id: 'v5',
      type: 'sentence_reorder',
      prompt: 'Arrange the tokens into a grammatical sentence.',
      tokens: ['institutions', 'Financial', 'privacy', 'require', 'strict'],
      correct_answer: 'Financial institutions require strict privacy',
      explanation_uz: 'Ega + kesim + to‘ldiruvchi tartibi.',
    },
    {
      id: 'v6',
      type: 'error_correction',
      prompt: 'Find and correct the grammatical mistake.',
      erroneous_sentence: 'Each banks maintain its own ledger.',
      correct_answer: 'Each bank maintains its own ledger.',
      explanation_uz: 'Each dan keyin birlik ot va birlik fe’l ishlatiladi.',
    },
    {
      id: 'v7',
      type: 'vocab_audio',
      prompt: 'Listen and spell the key term from page 3.',
      target_word: 'synchronization',
      audio_text: 'synchronization',
      correct_answer: 'synchronization',
      explanation_uz: 'Sinxronizatsiya — tizimlarni bir vaqtda muvofiqlashtirish.',
    },
  ];

  const cleaned = sanitizeAndValidateQuestions(
    [fakeStub, corruptObject, ...validQuestions],
    { allowedTypes: ALL_CLASSROOM_EXERCISE_TYPES, defaultPage: 2, pageStart: 1, pageEnd: 5 }
  );
  assert.equal(cleaned.length, 7);
  assert.deepEqual(cleaned[0].options, ['Interoperable', 'Isolated', 'Fragile', 'Obsolete']);
  assert.equal(cleaned[0].correct_answer, 'Interoperable');
});

test('buildGroundedExercisesFromPassages generates real non-stub exercises directly from book passages', () => {
  const chunks = [
    {
      page_number: 2,
      content:
        'Modern financial institutions require strict privacy controls and synchronized settlement across independent networks. Interoperability allows regulated organizations to exchange assets securely without exposing confidential client records. Compliance officers verify every ledger update transparently.',
    },
    {
      page_number: 3,
      content:
        'Participants validate transactions independently while maintaining full auditability for compliance teams. Governance frameworks ensure predictable upgrades and resilient operations during peak market volume. Automated clearing reduces operational overhead dramatically.',
    },
  ];

  const generated = buildGroundedExercisesFromPassages({
    chunks,
    bookTitle: 'Canton Whitepaper',
    allowedTypes: ['mcq', 'fill_blank', 'word_bank', 'sentence_reorder', 'vocab_audio'],
    count: 5,
    pageStart: 2,
    pageEnd: 3,
  });

  assert.equal(generated.length, 5);
  for (const q of generated) {
    assert.equal(isStubOrCorruptQuestion(q), false);
    assert.ok(q.prompt.length > 10);
    assert.ok(q.correct_answer.length > 0);
  }
});

test('imageGenService produces XML-safe educational SVG data URI without injecting raw HTML/scripts', () => {
  const malicious = '<script>alert("xss")</script> & Present Perfect "Timeline"';
  const escaped = escapeXml(malicious);
  assert.equal(escaped.includes('<script>'), false);
  assert.equal(escaped.includes('&lt;script&gt;'), true);

  const svg = buildEducationalSvgVisual({
    topic: malicious,
    bookTitle: 'English File B1',
    page: 14,
    pageText:
      'We use Present Perfect for experiences and unfinished time periods. Example: I have visited Bukhara twice.',
  });

  assert.ok(svg.dataUrl.startsWith('data:image/svg+xml;charset=utf-8,'));
  assert.ok(svg.svgMarkup.startsWith('<svg'));
  assert.equal(svg.svgMarkup.includes('<script>'), false);
  assert.equal(svg.svgMarkup.includes('English File B1'), true);
  assert.equal(svg.svgMarkup.includes('14-bet'), true);
});
