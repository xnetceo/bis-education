import test from 'node:test';
import assert from 'node:assert/strict';
import { selectPlatformGuideForMode, BLUE_PLATFORM_GUIDE_COMPACT_UZ } from './aiPlatformGuide.ts';
import { buildAdaptiveSystemPrompt } from './nvidiaClient.ts';
import { buildLearnedRuleFromFeedback } from './teacherMemory.ts';

test('selectPlatformGuideForMode returns compact summary for casual_short and full manual for standard/agent', () => {
  const shortGuide = selectPlatformGuideForMode('casual_short');
  assert.ok(shortGuide.includes('Blue Education'));
  assert.ok(shortGuide.includes('Qabulxona belgilaydigan ustoz ulushi'));
  assert.equal(shortGuide.includes('50%'), false);
  assert.ok(shortGuide.length < BLUE_PLATFORM_GUIDE_COMPACT_UZ.length);

  const fullGuide = selectPlatformGuideForMode('action_executor');
  assert.equal(fullGuide, BLUE_PLATFORM_GUIDE_COMPACT_UZ);
  assert.ok(fullGuide.includes('MUOMALA VA MULOQOT ODOBI'));
  assert.ok(fullGuide.includes('Darslarim'));
  assert.ok(fullGuide.includes('Moliya'));
});

test('buildAdaptiveSystemPrompt embeds platform guide and silent teacher preferences', () => {
  const prompt = buildAdaptiveSystemPrompt(
    { teacher: { name: 'Ali' }, today: '2026-12-10' },
    {
      role: 'teacher',
      adaptiveMode: 'standard',
      memoryFacts: [{ category: 'preference', fact_text: 'Ustozga maqul uslub: qisqa javob' }],
    }
  );
  assert.ok(prompt.includes('<BLUE_PLATFORM_MANUAL>'));
  assert.ok(prompt.includes('Ustozga maqul uslub: qisqa javob'));
  assert.ok(prompt.includes('Blue Agent'));
});

test('buildLearnedRuleFromFeedback generates learning rules for both positive like and negative dislike/report', () => {
  const positive = buildLearnedRuleFromFeedback({
    rating: 'like',
    comment: 'Juda aniq dars rejasi berdi',
    userPrompt: 'Unit 3 uchun dars rejasi tuz',
  });
  assert.equal(positive.normalizedRating, 'up');
  assert.ok(positive.learnedRule.includes("Ustozga ma'qul kelgan uslub"));

  const negative = buildLearnedRuleFromFeedback({
    rating: 'dislike',
    issueCategory: 'Uzun javob',
    comment: 'Qisqaroq yoz',
  });
  assert.equal(negative.normalizedRating, 'down');
  assert.ok(negative.learnedRule.includes('Tuzatish'));
  assert.ok(negative.learnedRule.includes('Qisqaroq yoz'));
});
