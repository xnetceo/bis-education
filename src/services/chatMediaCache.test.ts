import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProgressRingMetrics,
  extractStoragePath,
  formatMediaBytes,
  isTemporaryLocalUrl,
  normalizeCacheKey,
} from './chatMediaCache.ts';

test('computeProgressRingMetrics fills arc smoothly from 0% to 100% monotonically', () => {
  const r = 20;
  const m0 = computeProgressRingMetrics(0, r);
  const m25 = computeProgressRingMetrics(25, r);
  const m50 = computeProgressRingMetrics(50, r);
  const m100 = computeProgressRingMetrics(100, r);

  assert.ok(m0.dashOffset > m25.dashOffset);
  assert.ok(m25.dashOffset > m50.dashOffset);
  assert.ok(m50.dashOffset > m100.dashOffset);
  assert.equal(Math.round(m100.dashOffset), 0);
  assert.equal(m100.clampedPct, 100);
});

test('computeProgressRingMetrics clamps out-of-range percentages safely', () => {
  const below = computeProgressRingMetrics(-15, 18);
  const above = computeProgressRingMetrics(145, 18);
  assert.equal(below.clampedPct, 0);
  assert.equal(above.clampedPct, 100);
  assert.equal(Math.round(above.dashOffset), 0);
});

test('formatMediaBytes formats B, KB, and MB cleanly', () => {
  assert.equal(formatMediaBytes(0), '0 B');
  assert.equal(formatMediaBytes(512), '512 B');
  assert.equal(formatMediaBytes(15360), '15 KB');
  assert.equal(formatMediaBytes(1.7 * 1024 * 1024), '1.7 MB');
});

test('normalizeCacheKey preserves valid absolute URLs and handles empty input', () => {
  assert.equal(normalizeCacheKey(''), '');
  assert.equal(
    normalizeCacheKey('https://example.com/storage/doc.pdf'),
    'https://example.com/storage/doc.pdf'
  );
});

test('isTemporaryLocalUrl flags blob: and data: URLs while allowing https URLs', () => {
  assert.equal(isTemporaryLocalUrl('blob:http://localhost:3000/abc'), true);
  assert.equal(isTemporaryLocalUrl('data:image/png;base64,iVBOR'), true);
  assert.equal(isTemporaryLocalUrl('https://cdn.example.com/pic.jpg'), false);
  assert.equal(isTemporaryLocalUrl(''), false);
});

test('extractStoragePath extracts path from message metadata and Supabase signed URLs', () => {
  assert.equal(
    extractStoragePath({
      storagePath: 'bis-chat-media/2026/photo.jpg',
      photoUrl: 'https://proj.supabase.co/storage/v1/object/sign/bis-chat-media/old.jpg?token=123',
    }),
    'bis-chat-media/2026/photo.jpg'
  );

  assert.equal(
    extractStoragePath(
      'https://proj.supabase.co/storage/v1/object/sign/bis-chat-media/u1/img_01.png?token=expired'
    ),
    'bis-chat-media/u1/img_01.png'
  );

  assert.equal(extractStoragePath('blob:http://localhost:3000/temp'), '');
});

