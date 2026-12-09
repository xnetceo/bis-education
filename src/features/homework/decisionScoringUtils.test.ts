import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDecisionEvaluation,
  GRAMMAR_RUBRIC_CRITERIA,
  TASK_RUBRIC_CRITERIA,
  VOCABULARY_RUBRIC_CRITERIA,
  DECISION_SAMPLE_SUBMISSIONS,
} from './decisionScoringUtils';

test('formatDecisionEvaluation computes normalized rubric score, gates, and high-confidence choices', () => {
  const result = formatDecisionEvaluation(
    {
      on_topic: { type: 'noul', noul: 0.96, confidence: 0.96 },
      ready_for_next_unit: { type: 'noul', noul: 0.88, confidence: 0.88 },
      primary_focus: {
        type: 'choice',
        choice: 'mastered',
        confidence: 0.84,
        probabilities: {
          mastered: 0.84,
          grammar: 0.08,
          vocabulary: 0.04,
          coherence: 0.02,
          task_completion: 0.02,
        },
      },
      support_routing: {
        type: 'choice',
        choice: 'approve_and_award',
        confidence: 0.91,
        probabilities: {
          approve_and_award: 0.91,
          quick_feedback: 0.07,
          assign_remedial_practice: 0.01,
          one_on_one_support: 0.01,
        },
      },
      grammar_accuracy: {
        type: 'score',
        score: 3.6,
        confidence: 0.78,
        probabilities: { '0': 0.01, '1': 0.02, '2': 0.07, '3': 0.16, '4': 0.74 },
        legend: Object.fromEntries(GRAMMAR_RUBRIC_CRITERIA.map((d, i) => [String(i), d])),
      },
      task_achievement: {
        type: 'score',
        score: 3.8,
        confidence: 0.82,
        probabilities: { '0': 0.01, '1': 0.01, '2': 0.03, '3': 0.13, '4': 0.82 },
        legend: Object.fromEntries(TASK_RUBRIC_CRITERIA.map((d, i) => [String(i), d])),
      },
      vocabulary_range: {
        type: 'score',
        score: 3.2,
        confidence: 0.71,
        probabilities: { '0': 0.01, '1': 0.03, '2': 0.12, '3': 0.56, '4': 0.28 },
        legend: Object.fromEntries(VOCABULARY_RUBRIC_CRITERIA.map((d, i) => [String(i), d])),
      },
    },
    { total_output_tokens: 0 }
  );

  assert.equal(result.outputTokens, 0);
  assert.equal(result.overallPercent, 88); // avg of 90, 95, 80
  assert.equal(result.gates.length, 2);
  assert.equal(result.gates[0].passed, true);
  assert.equal(result.gates[1].passed, true);

  assert.equal(result.categories[0].effectiveChoice, 'mastered');
  assert.equal(result.categories[0].needsManualReview, false);
  assert.equal(result.categories[1].effectiveChoice, 'approve_and_award');

  assert.equal(result.rubric[0].topLevelIndex, 4);
  assert.equal(result.rubric[2].topLevelIndex, 3);
});

test('formatDecisionEvaluation flags low-confidence choice for manual teacher review', () => {
  const result = formatDecisionEvaluation({
    on_topic: { type: 'noul', noul: 0.18, confidence: 0.82 },
    ready_for_next_unit: { type: 'noul', noul: 0.12, confidence: 0.88 },
    primary_focus: {
      type: 'choice',
      choice: 'grammar',
      confidence: 0.41,
      probabilities: { grammar: 0.41, vocabulary: 0.39, task_completion: 0.2 },
    },
    support_routing: {
      type: 'choice',
      choice: 'one_on_one_support',
      confidence: 0.77,
      probabilities: { one_on_one_support: 0.77, assign_remedial_practice: 0.23 },
    },
  });

  assert.equal(result.gates[0].passed, false);
  assert.equal(result.gates[1].passed, false);
  assert.equal(result.categories[0].needsManualReview, true);
  assert.equal(result.categories[0].effectiveChoice, 'teacher_review');
  assert.equal(result.categories[1].needsManualReview, false);
  assert.equal(result.categories[1].effectiveChoice, 'one_on_one_support');
});

test('formatDecisionEvaluation throws when answers object is missing', () => {
  assert.throws(() => formatDecisionEvaluation(null));
  assert.equal(DECISION_SAMPLE_SUBMISSIONS.length >= 3, true);
});
