import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stripOptionPrefix,
  formatCitationLabel,
  containsBannedStubText,
  normalizeExerciseItem,
  validateExerciseItems,
} from './unitExerciseBank';

test('unitExerciseBank — strips duplicate A)/B) option prefixes cleanly', () => {
  assert.equal(stripOptionPrefix('A) Present Simple'), 'Present Simple');
  assert.equal(stripOptionPrefix('A) A) were having'), 'were having');
  assert.equal(stripOptionPrefix('B. goes to school'), 'goes to school');
  assert.equal(stripOptionPrefix('1) have been working'), 'have been working');
  assert.equal(stripOptionPrefix('clean option text'), 'clean option text');
});

test('unitExerciseBank — formats citation objects without ever producing [object Object]', () => {
  assert.equal(
    formatCitationLabel({ book_title: 'Grammarway 1', page_number: 24 }),
    'Grammarway 1 · 24-bet'
  );
  assert.equal(
    formatCitationLabel({ title: 'Laser A2+', page_start: 10, page_end: 15 }),
    'Laser A2+ · 10–15-bet'
  );
  assert.equal(formatCitationLabel('Grammarway 1 (12-bet)'), 'Grammarway 1 (12-bet)');
  assert.equal(formatCitationLabel('[object Object]', 'Grammarway 1'), '');
});

test('unitExerciseBank — rejects all banned stub/template questions and accepts 7 real formats', () => {
  assert.equal(
    containsBannedStubText('Choose the option that best fits the context of Grammarway 1.'),
    true
  );
  assert.equal(containsBannedStubText('Contextually accurate form'), true);
  assert.equal(containsBannedStubText('Incorrect tense form'), true);
  assert.equal(containsBannedStubText('Unrelated lexical choice'), true);
  assert.equal(containsBannedStubText('yesterdayly'), true);

  const rejected = normalizeExerciseItem(
    {
      type: 'mcq',
      prompt: 'Question 1: Choose the option that best fits the context of Laser A2+.',
      options: ['A) Contextually accurate form', 'B) Incorrect tense form', 'C) Unrelated lexical choice'],
      correct_answer: 'A) Contextually accurate form',
    },
    0,
    4
  );
  assert.equal(rejected, null);

  const mixedValid = [
    {
      type: 'mcq',
      prompt: 'While we ___ dinner, the phone rang.',
      options: ['A) were having', 'B) had', 'C) have', 'D) are having'],
      answer: 'A) were having',
      explanation_uz: 'Past Continuous fon harakati uchun ishlatiladi.',
      source_page: 24,
    },
    {
      type: 'fill_blank',
      prompt: 'She ___ (go) to school every morning.',
      answer: 'goes',
      explanation_uz: '3-shaxs birlikda -es qo‘shiladi.',
      source_page: 24,
    },
    {
      type: 'word_bank',
      prompt: 'We ___ our project before Friday.',
      word_bank: ['finished', 'slept', 'jumped', 'rained'],
      answer: 'finished',
      explanation_uz: 'Loyihani yakunlash ma’nosida finish ishlatiladi.',
      source_page: 25,
    },
    {
      type: 'matching',
      prompt: 'Match each word with its Uzbek translation.',
      pairs: [
        { left: 'arrive', right: 'yetib kelmoq' },
        { left: 'habit', right: 'odat' },
      ],
      explanation_uz: 'Unit lug‘ati.',
      source_page: 25,
    },
    {
      type: 'sentence_reorder',
      prompt: 'Arrange the words to make a correct sentence.',
      scrambled_words: ['never', 'late', 'is', 'he'],
      answer: 'He is never late.',
      explanation_uz: 'So‘z tartibi qoidasi.',
      source_page: 26,
    },
    {
      type: 'error_correction',
      prompt: 'Find and fix the grammar error.',
      incorrect_sentence: 'She don\'t likes apples.',
      answer: 'She doesn\'t like apples.',
      explanation_uz: 'Inkor shaklida doesn\'t + V1.',
      source_page: 26,
    },
    {
      type: 'vocab_audio',
      prompt: 'Listen and write the sentence.',
      audio_text: 'They arrived on time despite the rain.',
      answer: 'They arrived on time despite the rain.',
      explanation_uz: 'Eshitib yozish diktanti.',
      source_page: 27,
    },
  ];

  const val = validateExerciseItems(mixedValid, { defaultPage: 24, minItems: 5, requireVariety: true });
  assert.equal(val.ok, true);
  assert.equal(val.items.length, 7);
  // Ensure MCQ option had "A) " stripped and answer resolved cleanly to "A"
  assert.equal(val.items[0].options?.[0], 'were having');
  assert.equal(val.items[0].answer, 'A');
});
