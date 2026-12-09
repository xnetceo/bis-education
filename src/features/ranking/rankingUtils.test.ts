import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPercent, dedupeLeaderboardTeachers } from './rankingUtils.ts';

test('clampPercent caps values above 100 and floors values below 0', () => {
  assert.equal(clampPercent(106), 100);
  assert.equal(clampPercent('106.4'), 100);
  assert.equal(clampPercent(99.6), 100);
  assert.equal(clampPercent(84.4), 84);
  assert.equal(clampPercent(0), 0);
  assert.equal(clampPercent(-12), 0);
  assert.equal(clampPercent(null), 0);
  assert.equal(clampPercent(undefined), 0);
  assert.equal(clampPercent('not-a-number'), 0);
});

test('dedupeLeaderboardTeachers removes duplicate rows by user_id and normalized name while clamping scores', () => {
  const raw = [
    { user_id: 'T-01', name: 'Madina Karimova', score: 106, retention: 104, avgScore: 98, isMe: false },
    { user_id: 'T-01', name: 'Madina Karimova', score: 92, retention: 95, avgScore: 90, isMe: true },
    { id: 'T-02', name: 'Jasur Alimov', score: 94, retention: 91, avgScore: 88, isMe: false },
    { name: '  jasur   alimov ', score: 89, retention: 90, avgScore: 85, isMe: false },
    { id: 'T-03', name: 'Sardorbek', score: -5, retention: 80, avgScore: 76, isMe: false },
  ];

  const result = dedupeLeaderboardTeachers(raw);

  assert.equal(result.length, 3);
  assert.equal(result[0].name, 'Madina Karimova');
  assert.equal(result[0].score, 100);
  assert.equal(result[0].retention, 100);
  assert.equal(result[0].isMe, true);
  assert.equal(result[0].rank, 1);

  assert.equal(result[1].name, 'Jasur Alimov');
  assert.equal(result[1].score, 94);
  assert.equal(result[1].rank, 2);

  assert.equal(result[2].name, 'Sardorbek');
  assert.equal(result[2].score, 0);
  assert.equal(result[2].rank, 3);
});

test('dedupeLeaderboardTeachers handles empty or invalid input cleanly', () => {
  assert.deepEqual(dedupeLeaderboardTeachers([]), []);
  assert.deepEqual(dedupeLeaderboardTeachers(null), []);
  assert.deepEqual(dedupeLeaderboardTeachers(undefined), []);
});
