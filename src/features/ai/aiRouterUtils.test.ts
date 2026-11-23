import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decideSmartAiRoute,
  MODEL_KIMI_PRO,
  MODEL_NEMOTRON_LIGHTNING,
} from './aiRouterUtils';

test('routes image attachments to moonshotai/kimi-k3.1-pro', () => {
  const res = decideSmartAiRoute({
    prompt: 'Bu daftardagi mashqni tekshir',
    mode: 'chat',
    imageDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
  });
  assert.equal(res.primaryModel, MODEL_KIMI_PRO);
  assert.equal(res.tier, 'deep_analysis');
  assert.equal(res.hasImage, true);
});

test('routes explicit Tahlil / Yaxshilash / Oylik hisoboti modes to moonshotai/kimi-k3.1-pro', () => {
  for (const mode of ['tahlil', 'yaxshilash', 'oylik', 'monthly_report', 'analysis']) {
    const res = decideSmartAiRoute({ prompt: 'Hisobot ber', mode });
    assert.equal(res.primaryModel, MODEL_KIMI_PRO);
    assert.equal(res.tier, 'deep_analysis');
  }
});

test('routes analysis keyword prompts to moonshotai/kimi-k3.1-pro', () => {
  const res = decideSmartAiRoute({
    prompt: "O'quvchilarning natijasini yaxshilash bo'yicha reja ber",
    mode: 'chat',
  });
  assert.equal(res.primaryModel, MODEL_KIMI_PRO);
  assert.equal(res.tier, 'deep_analysis');
});

test('routes fast chat and timetable queries to nvidia/nemotron-3.5-lightning-30b-a3b', () => {
  for (const prompt of ['Salom', 'Bugungi dars jadvalim qanday?', 'ENG-253 guruhi soat nechada?']) {
    const res = decideSmartAiRoute({ prompt, mode: 'chat' });
    assert.equal(res.primaryModel, MODEL_NEMOTRON_LIGHTNING);
    assert.equal(res.tier, 'fast_chat');
    assert.equal(res.hasImage, false);
  }
});
