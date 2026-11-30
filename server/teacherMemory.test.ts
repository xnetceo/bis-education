import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLearnedRuleFromFeedback,
  shouldExtractMemoryFromTurn,
} from './teacherMemory';

test('buildLearnedRuleFromFeedback extracts structured rule from negative feedback with comment', () => {
  const res = buildLearnedRuleFromFeedback({
    rating: 'down',
    comment: 'Javoblarni qisqaroq va aniqroq jadval shaklida ber',
    issueCategory: 'Uzun javob',
    userPrompt: 'Unit 4 rejasi',
  });
  assert.equal(res.normalizedRating, 'down');
  assert.ok(res.learnedRule.includes('Tuzatish'));
  assert.ok(res.learnedRule.includes('qisqaroq va aniqroq'));
});

test('buildLearnedRuleFromFeedback captures positive preference with comment', () => {
  const res = buildLearnedRuleFromFeedback({
    rating: 'up',
    comment: 'Shu uslubdagi qiziqarli misollar menga juda yoqdi',
  });
  assert.equal(res.normalizedRating, 'up');
  assert.ok(res.learnedRule.includes("ma'qul kelgan uslub"));
  assert.ok(res.learnedRule.includes('qiziqarli misollar'));
});

test('buildLearnedRuleFromFeedback provides clean fallback when comment is empty', () => {
  const downRes = buildLearnedRuleFromFeedback({
    rating: 'down',
    comment: '',
    userPrompt: 'Bugungi dars rejasi',
  });
  assert.equal(downRes.normalizedRating, 'down');
  assert.ok(downRes.learnedRule.length > 15);

  const upRes = buildLearnedRuleFromFeedback({
    rating: 'like',
    comment: '',
  });
  assert.equal(upRes.normalizedRating, 'up');
  assert.ok(upRes.learnedRule.includes('saqlab qol'));
});

test('shouldExtractMemoryFromTurn skips short greetings and triggers on substantive teacher preferences', () => {
  assert.equal(shouldExtractMemoryFromTurn('salom'), false);
  assert.equal(shouldExtractMemoryFromTurn('rahmat'), false);
  assert.equal(
    shouldExtractMemoryFromTurn(
      'Menga har darsda speaking uchun 3 ta hayotiy savol va qisqa baholash mezonini qo‘shib ber'
    ),
    true
  );
});
