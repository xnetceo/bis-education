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

test('buildLiveThinkingLines adapts strictly to prompt intent and never fabricates unit lookups on casual/chat queries', () => {
  const bookLines = buildLiveThinkingLines({
    detectedMode: 'agent',
    detectedIntent: 'book',
    bookTitle: 'Laser A2+',
    unitLabel: 'Unit 4',
    groupName: 'BIS 3:30 5:00',
  });
  assert.ok(bookLines.some((l) => l.includes('Laser A2+') && l.includes('4-unit')));

  const attLines = buildLiveThinkingLines({
    detectedMode: 'agent',
    detectedIntent: 'attendance',
    bookTitle: 'Laser A2+',
    unitLabel: 'Unit 4',
    groupName: 'BIS 3:30 5:00',
  });
  assert.ok(attLines.some((l) => l.includes('BIS 3:30 5:00 guruhi davomati')));
  assert.ok(!attLines.some((l) => l.includes('Laser A2+')));

  const casualLines = buildLiveThinkingLines({
    prompt: 'Salom',
    detectedMode: 'chat',
    detectedIntent: 'casual',
    bookTitle: 'Laser A2+',
    unitLabel: 'Unit 4',
    groupName: 'BIS 3:30 5:00',
  });
  assert.deepEqual(casualLines, ['Javob yozilmoqda...']);

  const pedagogyLines = buildLiveThinkingLines({
    prompt: 'Present Perfect qanday tushuntiriladi?',
    detectedMode: 'chat',
    detectedIntent: 'pedagogy',
    bookTitle: 'Laser A2+',
    unitLabel: 'Unit 4',
  });
  assert.ok(!pedagogyLines.some((l) => l.includes('Laser A2+') || l.includes('unit')));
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
