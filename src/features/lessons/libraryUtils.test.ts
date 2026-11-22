import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getYouTubeEmbedUrl,
  buildTestTemplateCsv,
  parseTestTemplateCsv,
  computeLikeToggle,
  buildDefaultAnswerKey,
} from './libraryUtils';

test('getYouTubeEmbedUrl parses watch, youtu.be, shorts, live, and embed URLs', () => {
  assert.equal(
    getYouTubeEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'https://www.youtube.com/embed/dQw4w9WgXcQ'
  );
  assert.equal(
    getYouTubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ?t=12'),
    'https://www.youtube.com/embed/dQw4w9WgXcQ'
  );
  assert.equal(
    getYouTubeEmbedUrl('https://www.youtube.com/shorts/abcDEF12345'),
    'https://www.youtube.com/embed/abcDEF12345'
  );
  assert.equal(
    getYouTubeEmbedUrl('https://www.youtube.com/live/xyz98765432?feature=share'),
    'https://www.youtube.com/embed/xyz98765432'
  );
  assert.equal(getYouTubeEmbedUrl('https://example.com/video.mp4'), '');
});

test('parseTestTemplateCsv round-trips built template accurately', () => {
  const csv = buildTestTemplateCsv();
  const parsed = parseTestTemplateCsv(csv);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].question, 'I ___ to school every day.');
  assert.equal(parsed[0].correctIndex, 0);
  assert.equal(parsed[1].correctIndex, 1);
  assert.equal(parsed[2].correctIndex, 2);
  assert.equal(parsed[2].formula, 'x = 12 - 5');
});

test('computeLikeToggle enforces Instagram-style 1-like toggle without going negative', () => {
  assert.deepEqual(computeLikeToggle(0, false), { likes: 1, likedByMe: true });
  assert.deepEqual(computeLikeToggle(1, true), { likes: 0, likedByMe: false });
  assert.deepEqual(computeLikeToggle(0, true), { likes: 0, likedByMe: false });
});

test('buildDefaultAnswerKey builds bounded answer key map', () => {
  const key = buildDefaultAnswerKey(5);
  assert.equal(Object.keys(key).length, 5);
  assert.equal(key[0], 'A');
  assert.equal(key[4], 'A');
});
