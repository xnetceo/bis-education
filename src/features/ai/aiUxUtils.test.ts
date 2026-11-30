import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiveThinkingLines,
  extractReaderArtifact,
  formatThinkingDurationUz,
  shouldCreateReaderArtifact,
} from './aiUxUtils';

test('formatThinkingDurationUz formats seconds and minutes cleanly in Uzbek', () => {
  assert.equal(formatThinkingDurationUz(0), '1 soniya o‘yladi');
  assert.equal(formatThinkingDurationUz(14), '14 soniya o‘yladi');
  assert.equal(formatThinkingDurationUz(60), '1 daqiqa o‘yladi');
  assert.equal(formatThinkingDurationUz(74), '1 daqiqa 14 soniya o‘yladi');
});

test('buildLiveThinkingLines includes active book, unit, and group context', () => {
  const lines = buildLiveThinkingLines({
    bookTitle: 'Laser A2+',
    unitLabel: 'Unit 4',
    groupName: 'BIS 3:30 5:00',
  });
  assert.equal(lines[0], 'O‘ylamoqda...');
  assert.ok(lines.some((l) => l.includes('Laser A2+ 4-unitini ko‘rmoqda')));
  assert.ok(lines.some((l) => l.includes('BIS 3:30 5:00 guruhi holatini tekshirmoqda')));
});

test('extractReaderArtifact keeps short replies inline and turns rich lesson content into an expandable artifact', () => {
  const shortRes = extractReaderArtifact('Past Simple tugallangan ish-harakatni bildiradi.', 'qisqa ayt');
  assert.equal(shortRes.artifact, null);
  assert.equal(shortRes.summaryText, 'Past Simple tugallangan ish-harakatni bildiradi.');

  const longReply = [
    '## Past Continuous: Qiziqarli tushuntirish va sinf o‘yini',
    '',
    'Past Continuous o‘tgan zamonda ma’lum bir lahzada davom etayotgan harakatni ifodalaydi.',
    '',
    '### Misollar',
    '1. Yesterday at 5 pm, Ali was reading a book.',
    '2. While we were playing football, it started to rain.',
    '3. What were you doing when the bell rang?',
    '',
    '### Sinf o‘yini: Alibi Detective',
    '- Sinfni 2 guruhga bo‘ling: detektivlar va guvohlar.',
    '- Har bir juftlik kecha soat 18:00 da nima qilayotganini Past Continuousda aytadi.',
    '- Eng aniq va qiziqarli javob bergan jamoa ball oladi.',
  ].join('\n');

  assert.equal(shouldCreateReaderArtifact(longReply, 'Shu mavzu bo‘yicha qiziqarli tushuntirish va o‘yin tuzib ber'), true);
  const extracted = extractReaderArtifact(
    longReply,
    'Shu mavzu bo‘yicha qiziqarli tushuntirish va o‘yin tuzib ber',
    { bookTitle: 'Laser A2+', unitLabel: 'Unit 4', page: 42 }
  );

  assert.ok(extracted.artifact, 'Artifact must be extracted for structured lesson response');
  assert.equal(extracted.artifact?.kind, 'game');
  assert.ok(extracted.artifact?.title.includes('Unit 4'));
  assert.ok(extracted.artifact?.subtitle.includes('Laser A2+'));
  assert.ok(extracted.artifact?.subtitle.includes('42-bet'));
  assert.equal(extracted.artifact?.content, longReply);
  assert.ok(extracted.summaryText.length <= 165, 'Sidebar summary must stay concise');
});
