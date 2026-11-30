import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAssignmentStats,
  formatHomeworkDueLabel,
  normalizeAiReview,
  normalizeAssignment,
  shuffleQuestionsForStudent,
} from './homeworkUtils.ts';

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

  // Deterministic for same student + assignment
  assert.deepEqual(s1a, s1b);
  assert.equal(s1a.length, bank.length);

  // Shuffled answer letter and correctIndex still map to the exact original correct option text
  for (const item of [...s1a, ...s2]) {
    const idx = item.answer.charCodeAt(0) - 65;
    assert.equal(idx, item.correctIndex);
    assert.equal(item.options[idx], expectedCorrectText[item.id]);
  }

  // Different students receive distinct orderings (question order or option order)
  assert.notDeepEqual(s1a, s2);
});

