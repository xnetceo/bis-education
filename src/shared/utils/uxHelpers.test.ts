import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectCardNetwork,
  humanizeApiError,
  applySingleUserReaction,
} from './uxHelpers';

test('detectCardNetwork identifies UZCARD, HUMO, VISA, MASTERCARD, and fallback', () => {
  assert.equal(detectCardNetwork('8600 4924 7712 3821'), 'UZCARD');
  assert.equal(detectCardNetwork('5614 0000 1111 2222'), 'UZCARD');
  assert.equal(detectCardNetwork('9860 1201 3456 7890'), 'HUMO');
  assert.equal(detectCardNetwork('4111 1111 1111 1111'), 'VISA');
  assert.equal(detectCardNetwork('5200 1234 5678 9012'), 'MASTERCARD');
  assert.equal(detectCardNetwork(''), 'PAYROLL');
});

test('humanizeApiError hides raw Supabase/SQL errors while preserving clear user validation messages', () => {
  assert.equal(
    humanizeApiError('Bazaga yozilmadi: Supabase xatosi (400 22P02): invalid input syntax for type uuid'),
    "Saqlanmadi, qayta urinib ko'ring"
  );
  assert.equal(
    humanizeApiError("Bazaga yozilmadi: Ism-familiyani o'zgartirib bo'lmaydi"),
    "Ism-familiyani o'zgartirib bo'lmaydi"
  );
  assert.equal(
    humanizeApiError("noto'g'ri ma'lumot kiritildi: Karta raqami 16 ta raqamdan iborat bo'lishi kerak"),
    "Karta raqami 16 ta raqamdan iborat bo'lishi kerak"
  );
});

test('applySingleUserReaction replaces previous reaction and toggles off when clicking same emoji', () => {
  const me = { id: 'u1', name: 'Axunov Diyorbek' };
  const other = { id: 'u2', name: 'Ali Valiyev' };

  // Add first reaction 🔥
  const step1 = applySingleUserReaction([], '🔥', me);
  assert.equal(step1.length, 1);
  assert.equal(step1[0].emoji, '🔥');
  assert.equal(step1[0].users.length, 1);

  // Another user also reacts 🔥
  const step2 = applySingleUserReaction(step1, '🔥', other);
  assert.equal(step2[0].users.length, 2);

  // Current user switches to ❤️ -> removes me from 🔥 (keeping other) and adds me to ❤️
  const step3 = applySingleUserReaction(step2, '❤️', me);
  assert.equal(step3.length, 2);
  const fireBucket = step3.find((r) => r.emoji === '🔥');
  const heartBucket = step3.find((r) => r.emoji === '❤️');
  assert.equal(fireBucket?.users.length, 1);
  assert.equal(fireBucket?.users[0].id, 'u2');
  assert.equal(heartBucket?.users.length, 1);
  assert.equal(heartBucket?.users[0].id, 'u1');

  // Current user clicks ❤️ again -> toggles off cleanly
  const step4 = applySingleUserReaction(step3, '❤️', me);
  assert.equal(step4.length, 1);
  assert.equal(step4[0].emoji, '🔥');
});
