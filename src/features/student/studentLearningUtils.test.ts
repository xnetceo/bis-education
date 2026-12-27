import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDictationSimilarity,
  evaluateExerciseAnswer,
  computeSrsBoxTransition,
  computeUnitRewards,
  buildLocalWhiteboardLesson,
  evaluateReadingSubmission,
  sortChatsWithPins,
  type ExerciseItem,
} from './studentLearningUtils';

const UNIT_EXERCISE_FIXTURES: ExerciseItem[] = [
  {
    id: 'ex-1',
    type: 'picture_choice',
    prompt: 'Eshiting va tanlang',
    audioText: 'I drink coffee every morning.',
    options: [
      { id: 'coffee', label: 'Morning Coffee' },
      { id: 'train', label: 'Take a Train' },
    ],
    correctAnswer: 'coffee',
    explanationUz: 'Coffee',
    topicTag: 'Present Simple Vocabulary',
  },
  {
    id: 'ex-2',
    type: 'sentence_build',
    prompt: 'Gap tuzing',
    tiles: ['studies', 'She', 'day', 'English', 'every'],
    correctAnswer: ['She', 'studies', 'English', 'every', 'day'],
    explanationUz: 'Gap tartibi',
    topicTag: 'Present Simple',
  },
  {
    id: 'ex-3',
    type: 'sentence_correct',
    prompt: 'Xatoni tuzating',
    sentence: 'He go to school by bus every morning.',
    correctAnswer: 'He goes to school by bus every morning.',
    explanationUz: 'goes',
    topicTag: 'Present Simple -s/-es',
  },
  {
    id: 'ex-4',
    type: 'fill_blank',
    prompt: "Bo'sh joyni to'ldiring",
    correctAnswer: ['Does'],
    explanationUz: 'Does',
    topicTag: 'Present Simple Questions',
  },
  {
    id: 'ex-5',
    type: 'multiple_choice',
    prompt: 'Inkor gapni tanlang',
    options: [
      { id: 'a', label: "She don't like spicy food." },
      { id: 'c', label: "She doesn't like spicy food." },
    ],
    correctAnswer: 'c',
    explanationUz: "doesn't",
    topicTag: 'Present Simple Negatives',
  },
  {
    id: 'ex-6',
    type: 'matching',
    prompt: 'Juftlang',
    pairs: [
      { id: 'p1', left: 'wake up early', right: "erta uyg'onmoq" },
      { id: 'p2', left: 'take notes', right: 'qayd yozib bormoq' },
      { id: 'p3', left: 'miss the bus', right: 'avtobusdan qolib ketmoq' },
      { id: 'p4', left: 'on time', right: "o'z vaqtida" },
    ],
    correctAnswer: {
      p1: "erta uyg'onmoq",
      p2: 'qayd yozib bormoq',
      p3: 'avtobusdan qolib ketmoq',
      p4: "o'z vaqtida",
    },
    explanationUz: 'Collocations',
    topicTag: 'Daily Collocations',
  },
];

describe('Student Learning App Pure Logic', () => {
  it('evaluates all 6 exercise types accurately', () => {
    const list = UNIT_EXERCISE_FIXTURES;

    // 1. picture_choice
    assert.equal(evaluateExerciseAnswer(list[0], 'coffee').isCorrect, true);
    assert.equal(evaluateExerciseAnswer(list[0], 'train').isCorrect, false);

    // 2. sentence_build
    assert.equal(
      evaluateExerciseAnswer(list[1], ['She', 'studies', 'English', 'every', 'day']).isCorrect,
      true
    );
    assert.equal(
      evaluateExerciseAnswer(list[1], ['English', 'She', 'studies']).isCorrect,
      false
    );

    // 3. sentence_correct (case/punctuation tolerant)
    assert.equal(
      evaluateExerciseAnswer(list[2], 'he goes to school by bus every morning').isCorrect,
      true
    );

    // 4. fill_blank
    assert.equal(evaluateExerciseAnswer(list[3], 'does').isCorrect, true);
    assert.equal(evaluateExerciseAnswer(list[3], 'do').isCorrect, false);

    // 5. multiple_choice
    assert.equal(evaluateExerciseAnswer(list[4], 'c').isCorrect, true);

    // 6. matching
    assert.equal(
      evaluateExerciseAnswer(list[5], {
        p1: "erta uyg'onmoq",
        p2: 'qayd yozib bormoq',
        p3: 'avtobusdan qolib ketmoq',
        p4: "o'z vaqtida",
      }).isCorrect,
      true
    );
  });

  it('scores movie dictation with >= 85% threshold and provides next hint word', () => {
    const exact = calculateDictationSimilarity(
      'I am the type of person who finds the answer.',
      'I am the type of person who finds the answer'
    );
    assert.equal(exact.passed, true);
    assert.equal(exact.accuracyPct, 100);

    const partial = calculateDictationSimilarity(
      'I am the type of person who finds the answer.',
      'I am the'
    );
    assert.equal(partial.passed, false);
    assert.equal(partial.hintNextWord, 'type');
  });

  it('transitions SRS boxes deterministically between Yangi -> 1-kun -> 3-kun -> Yodlandi', () => {
    const b1 = computeSrsBoxTransition(0, true);
    assert.equal(b1.box, 1);
    assert.equal(b1.labelUz, '1-kun');

    const b3 = computeSrsBoxTransition(2, true);
    assert.equal(b3.box, 3);
    assert.equal(b3.mastered, true);

    const regressed = computeSrsBoxTransition(2, false);
    assert.equal(regressed.box, 1);
  });

  it('doubles unit rewards for EXAM nodes', () => {
    const regular = computeUnitRewards({ correctCount: 6, totalCount: 6, isExam: false });
    const exam = computeUnitRewards({ correctCount: 6, totalCount: 6, isExam: true });
    assert.equal(regular.accuracyPct, 100);
    assert.equal(exam.crystals, regular.crystals * 2);
    assert.equal(exam.coins, regular.coins * 2);
  });

  it('generates colored marker steps and quick check for AI Whiteboard Tutor', () => {
    const pastLesson = buildLocalWhiteboardLesson('Past Simple savol qoidasi');
    assert.equal(pastLesson.topic, 'Past Simple');
    assert.ok(pastLesson.steps.some((s) => s.action === 'write_formula' && s.color === 'blue'));
    assert.ok(pastLesson.steps.some((s) => s.action === 'cross_out_mistake' && s.color === 'red'));
    assert.ok(pastLesson.steps.some((s) => s.action === 'highlight_yellow' && s.color === 'amber'));
    assert.equal(pastLesson.quickCheck.options.length, 3);
  });

  it('evaluates reading summary + quiz submission and sorts pinned chats first', () => {
    const res = evaluateReadingSubmission({
      summaryText: 'Daily twenty minute practice builds much stronger English memory than cramming.',
      answers: { rq1: 1, rq2: 0 },
      questions: [
        { id: 'rq1', correctIndex: 1 },
        { id: 'rq2', correctIndex: 0 },
      ],
    });
    assert.equal(res.correctCount, 2);
    assert.ok(res.scorePct >= 90);
    assert.ok(res.coinsEarned >= 20);

    const sorted = sortChatsWithPins(
      [{ key: 'a' }, { key: 'b' }, { key: 'c' }],
      ['c']
    );
    assert.equal(sorted[0].key, 'c');
  });
});
