/**
 * Pure rubric definitions, sample submissions, and calibrated response formatters
 * for Gemini Decision 1 (`gemini-decision-1`) homework evaluation & student triage.
 */

export const GRAMMAR_RUBRIC_CRITERIA = [
  'Frequent basic grammar errors prevent understanding of simple sentences.',
  'Noticeable grammar mistakes appear in most sentences, though basic meaning is partly clear.',
  'Simple grammar structures are mostly accurate; errors mainly occur in complex forms or tenses.',
  'Good grammatical control with only occasional minor slips that do not hinder clarity.',
  'Consistently accurate and varied grammar fully appropriate for the target level.',
] as const;

export const TASK_RUBRIC_CRITERIA = [
  'Response is off-topic, incomplete, or fails to answer the assigned prompt.',
  'Addresses the prompt only superficially with major missing details or very short output.',
  'Addresses the main requirement adequately, though some supporting points are underdeveloped.',
  'Clearly answers all parts of the prompt with relevant ideas and coherent structure.',
  'Thoroughly and thoughtfully answers the prompt with well-developed, well-organized details.',
] as const;

export const VOCABULARY_RUBRIC_CRITERIA = [
  'Very limited or repetitive words; frequent incorrect word choices obscure meaning.',
  'Basic everyday words used repetitively with occasional awkward collocations.',
  'Adequate vocabulary for the topic with a few unit-relevant expressions.',
  'Good range of accurate vocabulary and natural phrasing suitable for the task.',
  'Rich, precise vocabulary with natural idioms or topic-specific expressions used accurately.',
] as const;

export const PRIMARY_FOCUS_CRITERIA: Record<string, string> = {
  grammar: 'Tenses, subject-verb agreement, articles, prepositions, or sentence structure need work.',
  vocabulary: 'Limited word choice, repetitive phrasing, or inaccurate word usage.',
  task_completion: 'Missing required details, too brief, or only partially answers the prompt.',
  coherence: 'Ideas are poorly connected, disorganized, or lack clear transitions.',
  mastered: 'Strong overall response with no major weakness; ready for enrichment.',
};

export const SUPPORT_ROUTING_CRITERIA: Record<string, string> = {
  approve_and_award: 'High quality submission ready to approve and award full credit/coins.',
  quick_feedback: 'Solid work that only needs 1-2 brief written corrections.',
  assign_remedial_practice: 'Needs targeted extra practice exercises on the current unit before advancing.',
  one_on_one_support: 'Major conceptual gaps or off-topic response requiring direct teacher support.',
};

export const FOCUS_LABELS_UZ: Record<string, string> = {
  grammar: 'Grammatika',
  vocabulary: "So'z boyligi",
  task_completion: 'Vazifa to‘liqligi',
  coherence: 'Mantiqiy bog‘liqlik',
  mastered: "A'lo o'zlashtirilgan",
  teacher_review: "Ustoz ko'rigi kerak",
};

export const ROUTING_LABELS_UZ: Record<string, string> = {
  approve_and_award: 'Tasdiqlash va ball berish',
  quick_feedback: 'Qisqa izoh bilan qabul qilish',
  assign_remedial_practice: "Qo'shimcha mashq biriktirish",
  one_on_one_support: 'Individual tushuntirish (Support)',
  teacher_review: "Ustoz qo'lda tekshirishi tavsiya etiladi",
};

export const RUBRIC_LEVEL_SHORT_UZ = [
  'Boshlang‘ich (0/4)',
  'Asosiy (1/4)',
  'O‘rtacha (2/4)',
  'Yaxshi (3/4)',
  'A’lo (4/4)',
] as const;

export interface DecisionSampleSubmission {
  id: string;
  label: string;
  level: string;
  unitTitle: string;
  taskPrompt: string;
  submissionText: string;
}

export const DECISION_SAMPLE_SUBMISSIONS: DecisionSampleSubmission[] = [
  {
    id: 'strong-a2',
    label: "Kuchli javob (A2)",
    level: 'Elementary (A2)',
    unitTitle: 'Unit 5 · Past Simple vs Present Perfect',
    taskPrompt: 'Write 4-5 sentences about a trip you took last year and what you have learned from traveling.',
    submissionText:
      'Last summer I traveled to Samarkand with my family by train. We visited Registan Square and tried traditional plov near the old market. The architecture was unforgettable, and I took dozens of photographs. Since that trip, I have become much more interested in Uzbek history and have practiced speaking English with tourists.',
  },
  {
    id: 'grammar-gap-a1',
    label: 'Grammatika xatolari (A1)',
    level: 'Beginner (A1)',
    unitTitle: 'Unit 11 · Present Simple',
    taskPrompt: 'Describe your daily routine on weekdays in 4-5 sentences using Present Simple.',
    submissionText:
      'I am wake up at 7 oclock every morning. My sister go to school with bus, and I am eating breakfast quick. Afternoon I plays football with my friend and do my homeworks. In evening I watching TV and sleep at 10.',
  },
  {
    id: 'off-topic-short',
    label: 'Chala / Mavzudan chetda',
    level: 'Pre-Intermediate (B1)',
    unitTitle: 'Unit 3 · Environmental Protection',
    taskPrompt: 'Explain two practical ways students can reduce plastic waste at school.',
    submissionText: 'Yesterday I played video games with my cousin. It was very fun and we ate pizza.',
  },
];

export interface FormattedRubricItem {
  key: 'grammar_accuracy' | 'task_achievement' | 'vocabulary_range';
  labelUz: string;
  rawScore: number;
  maxScore: number;
  percent: number;
  confidence: number;
  topLevelIndex: number;
  topLevelShortUz: string;
  topLevelDescription: string;
}

export interface FormattedGateItem {
  key: 'on_topic' | 'ready_for_next_unit';
  labelUz: string;
  probability: number;
  confidence: number;
  passed: boolean;
}

export interface FormattedChoiceItem {
  key: 'primary_focus' | 'support_routing';
  labelUz: string;
  choice: string;
  effectiveChoice: string;
  choiceLabelUz: string;
  confidence: number;
  needsManualReview: boolean;
  probabilities: Array<{ id: string; labelUz: string; probability: number }>;
}

export interface FormattedDecisionResult {
  overallPercent: number;
  averageConfidence: number;
  gates: FormattedGateItem[];
  categories: FormattedChoiceItem[];
  rubric: FormattedRubricItem[];
  outputTokens: number;
}

function clamp01(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function parseScoreAnswer(
  key: FormattedRubricItem['key'],
  labelUz: string,
  answer: any,
  criteriaLength: number
): FormattedRubricItem {
  const maxScore = Math.max(1, criteriaLength - 1);
  const rawScore = Number.isFinite(Number(answer?.score))
    ? Math.max(0, Math.min(maxScore, Number(answer.score)))
    : 0;
  const percent = Math.round((rawScore / maxScore) * 100);
  const confidence = clamp01(answer?.confidence);

  const probs: Record<string, number> =
    answer?.probabilities && typeof answer.probabilities === 'object' ? answer.probabilities : {};
  const sortedEntries = Object.entries(probs).sort(([, a], [, b]) => Number(b) - Number(a));
  const topKey = sortedEntries[0]?.[0];
  const topLevelIndex =
    topKey !== undefined && Number.isFinite(Number(topKey))
      ? Math.max(0, Math.min(maxScore, Math.round(Number(topKey))))
      : Math.round(rawScore);

  const legend = answer?.legend && typeof answer.legend === 'object' ? answer.legend : {};
  const topLevelDescription = String(legend[String(topLevelIndex)] || '');

  return {
    key,
    labelUz,
    rawScore: Number(rawScore.toFixed(2)),
    maxScore,
    percent,
    confidence,
    topLevelIndex,
    topLevelShortUz: RUBRIC_LEVEL_SHORT_UZ[topLevelIndex] || `${topLevelIndex}/${maxScore}`,
    topLevelDescription,
  };
}

function parseChoiceAnswer(
  key: FormattedChoiceItem['key'],
  labelUz: string,
  answer: any,
  labelMap: Record<string, string>,
  confidenceThreshold = 0.6
): FormattedChoiceItem {
  const choice = String(answer?.choice || '');
  const confidence = clamp01(answer?.confidence);
  const needsManualReview = confidence < confidenceThreshold;
  const effectiveChoice = needsManualReview ? 'teacher_review' : choice;

  const probsObj: Record<string, number> =
    answer?.probabilities && typeof answer.probabilities === 'object' ? answer.probabilities : {};
  const probabilities = Object.entries(probsObj)
    .map(([id, p]) => ({
      id,
      labelUz: labelMap[id] || id,
      probability: clamp01(p),
    }))
    .sort((a, b) => b.probability - a.probability);

  return {
    key,
    labelUz,
    choice,
    effectiveChoice,
    choiceLabelUz: labelMap[effectiveChoice] || labelMap[choice] || choice,
    confidence,
    needsManualReview,
    probabilities,
  };
}

export function formatDecisionEvaluation(
  answers: Record<string, any> | undefined | null,
  usage?: { total_output_tokens?: number } | null
): FormattedDecisionResult {
  if (!answers || typeof answers !== 'object') {
    throw new Error('Decisions API javobi bo‘sh qaytdi');
  }

  const onTopicAns = answers.on_topic;
  const readyAns = answers.ready_for_next_unit;
  const focusAns = answers.primary_focus;
  const routingAns = answers.support_routing;
  const grammarAns = answers.grammar_accuracy;
  const taskAns = answers.task_achievement;
  const vocabAns = answers.vocabulary_range;

  const gates: FormattedGateItem[] = [];
  if (onTopicAns?.type === 'noul') {
    const p = clamp01(onTopicAns.noul);
    gates.push({
      key: 'on_topic',
      labelUz: 'Mavzuga mos',
      probability: p,
      confidence: clamp01(onTopicAns.confidence),
      passed: p >= 0.6,
    });
  }
  if (readyAns?.type === 'noul') {
    const p = clamp01(readyAns.noul);
    gates.push({
      key: 'ready_for_next_unit',
      labelUz: 'Keyingi Unitga tayyor',
      probability: p,
      confidence: clamp01(readyAns.confidence),
      passed: p >= 0.65,
    });
  }

  const categories: FormattedChoiceItem[] = [];
  if (focusAns?.type === 'choice') {
    categories.push(
      parseChoiceAnswer('primary_focus', "Asosiy e'tibor yo'nalishi", focusAns, FOCUS_LABELS_UZ)
    );
  }
  if (routingAns?.type === 'choice') {
    categories.push(
      parseChoiceAnswer('support_routing', 'Tavsiya etilgan amal', routingAns, ROUTING_LABELS_UZ)
    );
  }

  const rubric: FormattedRubricItem[] = [];
  if (grammarAns?.type === 'score') {
    rubric.push(
      parseScoreAnswer('grammar_accuracy', 'Grammatika aniqligi', grammarAns, GRAMMAR_RUBRIC_CRITERIA.length)
    );
  }
  if (taskAns?.type === 'score') {
    rubric.push(
      parseScoreAnswer('task_achievement', 'Vazifa bajarilishi', taskAns, TASK_RUBRIC_CRITERIA.length)
    );
  }
  if (vocabAns?.type === 'score') {
    rubric.push(
      parseScoreAnswer('vocabulary_range', "So'z boyligi", vocabAns, VOCABULARY_RUBRIC_CRITERIA.length)
    );
  }

  const overallPercent =
    rubric.length > 0
      ? Math.round(rubric.reduce((sum, item) => sum + item.percent, 0) / rubric.length)
      : 0;

  const allConfidences = [
    ...gates.map((g) => g.confidence),
    ...categories.map((c) => c.confidence),
    ...rubric.map((r) => r.confidence),
  ];
  const averageConfidence =
    allConfidences.length > 0
      ? Number(
          (allConfidences.reduce((sum, c) => sum + c, 0) / allConfidences.length).toFixed(3)
        )
      : 0;

  return {
    overallPercent,
    averageConfidence,
    gates,
    categories,
    rubric,
    outputTokens: Number(usage?.total_output_tokens ?? 0),
  };
}
