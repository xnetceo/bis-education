import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decideSmartAiRoute,
  sanitizeAiReply,
  MODEL_PRIMARY_TEXT,
  MODEL_MISTRAL_LARGE,
  MODEL_KIMI_PRO,
  MODEL_PRIMARY_VISION,
} from './aiRouterUtils';

test('routes image attachments to large vision model (120B VL) with Kimi/Mistral backup', () => {
  const res = decideSmartAiRoute({
    prompt: 'Bu daftardagi mashqni tekshir',
    mode: 'chat',
    imageDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
  });
  assert.equal(res.primaryModel, MODEL_PRIMARY_VISION);
  assert.equal(res.tier, 'vision');
  assert.equal(res.hasImage, true);
  assert.equal(res.temperature, 0.2);
  assert.ok(res.modelChain.includes(MODEL_KIMI_PRO));
});

test('routes explicit Tahlil / Yaxshilash / Oylik modes to verified 550B primary model', () => {
  for (const mode of ['tahlil', 'yaxshilash', 'oylik', 'payout', 'monthly_report', 'analysis']) {
    const res = decideSmartAiRoute({ prompt: 'Hisobot ber', mode });
    assert.equal(res.primaryModel, MODEL_PRIMARY_TEXT);
    assert.equal(res.tier, 'deep_analysis');
    assert.equal(res.temperature, 0.2);
    assert.ok(res.modelChain.includes(MODEL_MISTRAL_LARGE));
  }
});

test('never routes any prompt to lightning or small 3B/4B/8B/30B models', () => {
  for (const prompt of [
    'Salom',
    'Bugungi dars jadvalim qanday?',
    'entilini organishga maslahat ber',
    "Bu oygi foydam qancha?",
  ]) {
    const res = decideSmartAiRoute({ prompt, mode: 'chat' });
    assert.equal(res.primaryModel, MODEL_PRIMARY_TEXT);
    assert.equal(res.temperature, 0.2);
    for (const m of res.modelChain) {
      assert.ok(!/lightning|bolt|30b|8b|4b/i.test(m), `Unexpected small model: ${m}`);
    }
  }
});

test('sanitizeAiReply strips <think>, <o\'ylash>, emojis, and smart quotes', () => {
  assert.equal(
    sanitizeAiReply("<think>secret</think> Salom! 😊 «Yaxshi»"),
    'Salom! "Yaxshi"'
  );
  assert.equal(
    sanitizeAiReply("<o'ylash>ichki fikr</o'ylash> Bazada 3 nafar o'quvchi bor."),
    "Bazada 3 nafar o'quvchi bor."
  );
});
