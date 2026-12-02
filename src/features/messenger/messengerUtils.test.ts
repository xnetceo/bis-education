import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLessonStartChatMessage,
  canCopyMessage,
  canEditMessage,
  extractLinksFromMessages,
  formatGroupPresenceLabel,
  normalizeWaveformPeaks,
  reconcileEditedMessage,
  rmsToWaveformHeight,
  selectBestVoiceMimeType,
} from './messengerUtils.ts';

describe('Messenger Permissions (Copy & Edit)', () => {
  it('allows copying regular text messages and captions', () => {
    assert.equal(canCopyMessage({ text: 'Salom hammaga', mine: true }), true);
    assert.equal(canCopyMessage({ text: 'Dars 15:00 da', mine: false }), true);
    assert.equal(canCopyMessage({ text: 'Rasm izohi', isPhoto: true }), true);
  });

  it('STRICTLY forbids copying voice messages, system messages, and empty media', () => {
    assert.equal(canCopyMessage({ isVoice: true, text: 'Ovozli xabar' }), false);
    assert.equal(canCopyMessage({ type: 'voice', text: '0:12' }), false);
    assert.equal(canCopyMessage({ isSystem: true, text: 'Dars boshlandi' }), false);
    assert.equal(canCopyMessage({ isPhoto: true, text: '   ' }), false);
    assert.equal(canCopyMessage(null), false);
  });

  it('allows editing ONLY own non-voice, non-system messages', () => {
    assert.equal(canEditMessage({ mine: true, text: 'salom' }), true);
    assert.equal(canEditMessage({ me: true, isPhoto: true, text: 'izoh' }), true);
    assert.equal(canEditMessage({ mine: false, text: 'birovning xabari' }), false);
    assert.equal(canEditMessage({ mine: true, isVoice: true }), false);
    assert.equal(canEditMessage({ mine: true, isSystem: true, text: 'sys' }), false);
  });
});

describe('Presence & Lesson Start Messages', () => {
  it('formats group member & online counts cleanly WITHOUT "tasi"', () => {
    const label1 = formatGroupPresenceLabel(14, 3);
    assert.equal(label1, "14 a'zo, 3 onlayn");
    assert.ok(!label1.includes('tasi'));

    const label2 = formatGroupPresenceLabel(10, 0);
    assert.equal(label2, "10 a'zo");
    assert.ok(!label2.includes('tasi'));

    const label3 = formatGroupPresenceLabel(0, 0);
    assert.equal(label3, "A'zolar hali biriktirilmagan");
    assert.ok(!label3.includes('tasi'));
  });

  it('builds clean lesson start notification without alarm clock/auto-start wording and tags absent students', () => {
    const textNoAbsent = buildLessonStartChatMessage({
      groupName: 'BIS 3:30 5:00',
      room: '1-xona',
      absentStudents: [],
    });
    assert.ok(!textNoAbsent.includes('⏰'));
    assert.ok(!textNoAbsent.includes('avtomatik'));
    assert.ok(textNoAbsent.includes('BIS 3:30 5:00'));
    assert.ok(textNoAbsent.includes('1-xona'));

    const textWithAbsent = buildLessonStartChatMessage({
      groupName: 'BIS 3:30 5:00',
      room: '1-xona',
      absentStudents: [{ name: 'Azizbek Karimov' }, { name: 'Madina Aliyeva' }],
    });
    assert.ok(textWithAbsent.includes('Kelmaganlar:'));
    assert.ok(textWithAbsent.includes('@Azizbek Karimov'));
    assert.ok(textWithAbsent.includes('@Madina Aliyeva'));
  });
});

describe('Message Edit Reconciliation (No Sender Ownership Flip)', () => {
  it('updates text and edited flag while strictly preserving mine/sender/time/date', () => {
    const initial = [
      {
        id: 'msg-101',
        sender: 'Xojimatov Xalilulloh',
        senderId: 'teacher-uuid-1',
        mine: true,
        me: true,
        date: '2026-12-01',
        time: '14:22',
        text: 'ss',
        edited: false,
      },
    ];

    const updated = reconcileEditedMessage(initial, {
      msgId: 'msg-101',
      text: 'ss s',
      editedAt: '2026-12-01T14:23:00Z',
    });

    assert.equal(updated.length, 1);
    assert.equal(updated[0].text, 'ss s');
    assert.equal(updated[0].edited, true);
    assert.equal(updated[0].mine, true);
    assert.equal(updated[0].me, true);
    assert.equal(updated[0].sender, 'Xojimatov Xalilulloh');
    assert.equal(updated[0].senderId, 'teacher-uuid-1');
    assert.equal(updated[0].date, '2026-12-01');
    assert.equal(updated[0].time, '14:22');
  });
});

describe('Link Extraction & Audio-Reactive Waveform', () => {
  it('extracts deduplicated URLs from chat messages for profile Links tab', () => {
    const links = extractLinksFromMessages([
      { text: 'Mana darslik: https://cambridge.org/ielts-unit1.', date: '2026-12-01' },
      { text: 'Yana https://cambridge.org/ielts-unit1 va https://bis-edu.uz/test', date: '2026-12-01' },
    ]);
    assert.equal(links.length, 2);
    assert.equal(links[0].url, 'https://cambridge.org/ielts-unit1');
    assert.equal(links[1].url, 'https://bis-edu.uz/test');
  });

  it('keeps waveform flat (3px dots) on silence and scales dynamically with speech', () => {
    assert.equal(rmsToWaveformHeight(0), 3);
    assert.equal(rmsToWaveformHeight(0.01), 3);
    const softSpeech = rmsToWaveformHeight(0.06);
    const loudSpeech = rmsToWaveformHeight(0.22);
    assert.ok(softSpeech > 3);
    assert.ok(loudSpeech > softSpeech);
    assert.ok(loudSpeech <= 24);
  });

  it('normalizes recorded waveform peaks into fixed bar count and picks mobile-compatible audio MIME', () => {
    const peaks = normalizeWaveformPeaks([3, 3, 18, 22, 5, 3, 14, 3], 16);
    assert.equal(peaks.length, 16);
    assert.ok(peaks.some((h) => h >= 18));

    const iosChoice = selectBestVoiceMimeType((mime) => mime === 'audio/mp4');
    assert.deepEqual(iosChoice, { mimeType: 'audio/mp4', ext: 'm4a' });

    const chromeChoice = selectBestVoiceMimeType((mime) => mime === 'audio/webm;codecs=opus');
    assert.deepEqual(chromeChoice, { mimeType: 'audio/webm;codecs=opus', ext: 'webm' });
  });
});
