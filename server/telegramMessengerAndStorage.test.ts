import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  PERSISTENT_DB_NAME,
  MAX_PERSISTENT_PDF_CACHE_BYTES,
  resolveCanonicalBookCacheKey,
  collectBookCacheAliases,
  writeRamCachedPdfBytes,
  readRamCachedPdfBytes,
  clearAllSessionCachedPdfs,
} from '../src/services/pdfSessionCache.ts';
import {
  formatChatMessageRow,
  groupReactionRowsForMessage,
  resolvePermanentMessageMediaUrl,
} from './chatMessageMapper.ts';
import {
  computeBufferSha256Hex,
  buildDedupObjectKey,
  buildPermanentMediaStreamUrl,
  resolveOrUploadDedupBlob,
  isValidSha256Hex,
} from './mediaDedupService.ts';
import { mintSupabaseRealtimeJwt } from './supabaseFallback.ts';

test('1. Permanent device book storage: canonical keys, aliases & logout RAM-only clear', async () => {
  assert.equal(PERSISTENT_DB_NAME, 'blue-books-device-storage-v2');
  assert.equal(MAX_PERSISTENT_PDF_CACHE_BYTES, 2 * 1024 * 1024 * 1024);

  // Different URL shapes for the same catalog textbook resolve to the exact same canonical key
  const fromSlug = resolveCanonicalBookCacheKey({ slug: 'English-File-Elementary' });
  const fromStreamUrl = resolveCanonicalBookCacheKey(
    '/api/catalog/books/English-File-Elementary/pdf-stream?token=transient_jwt_123'
  );
  assert.equal(fromSlug, 'catalog:english-file-elementary');
  assert.equal(fromStreamUrl, fromSlug);

  // R2 storage path and signed URL resolve to canonical r2: key
  const fromR2Key = resolveCanonicalBookCacheKey({
    r2Key: 'catalog-books/elementary/unit-1.pdf',
  });
  const fromSignedR2Url = resolveCanonicalBookCacheKey(
    'https://cdn.example.com/api/media/stream?path=catalog-books%2Felementary%2Funit-1.pdf&token=abc'
  );
  assert.equal(fromR2Key, 'r2:catalog-books/elementary/unit-1.pdf');
  assert.equal(fromSignedR2Url, fromR2Key);

  // Aliases collect secondary lookup keys without duplicating the primary key
  const aliases = collectBookCacheAliases({
    slug: 'ef-elem',
    r2Key: 'catalog-books/ef-elem.pdf',
    bookId: 'book-42',
  });
  assert.ok(aliases.includes('r2:catalog-books/ef-elem.pdf'));
  assert.ok(aliases.includes('book:book-42'));
  assert.ok(!aliases.includes('catalog:ef-elem'));

  // RAM cache stores valid PDF bytes and RAM-only logout clear clears RAM safely without error
  const fakePdf = new Uint8Array(128);
  fakePdf[0] = 0x25; // %
  fakePdf[1] = 0x50; // P
  fakePdf[2] = 0x44; // D
  fakePdf[3] = 0x46; // F
  fakePdf[4] = 0x2d; // -
  writeRamCachedPdfBytes('catalog:ef-elem', fakePdf, ['book:book-42']);
  assert.ok(readRamCachedPdfBytes('catalog:ef-elem'));
  assert.ok(readRamCachedPdfBytes('book:book-42'));

  await clearAllSessionCachedPdfs({ includePersistent: false });
  assert.equal(readRamCachedPdfBytes('catalog:ef-elem'), null);
});

test('2. Chat message schema mapper: real PostgreSQL columns, permanent stream URLs, reactions & replyTo', () => {
  const teacherUuid = '11111111-1111-4111-8111-111111111111';
  const studentUuid = '22222222-2222-4222-8222-222222222222';

  const userMap = new Map([
    [teacherUuid, { full_name: 'Ustoz Ali', avatar_gcs_url: '/avatars/ali.png' }],
    [studentUuid, { full_name: 'Oquvchi Vali' }],
  ]);

  const reactions = groupReactionRowsForMessage(
    [
      { direct_message_id: 'msg-1', user_id: teacherUuid, reaction_value: '❤️' },
      { direct_message_id: 'msg-1', user_id: studentUuid, reaction_value: '❤️' },
      // Duplicate row from race should be deduplicated
      { direct_message_id: 'msg-1', user_id: teacherUuid, reaction_value: '❤️' },
      { direct_message_id: 'msg-1', user_id: studentUuid, reaction_value: '🔥' },
    ],
    teacherUuid,
    userMap
  );

  assert.equal(reactions.length, 2);
  const heartBucket = reactions.find((r) => r.emoji === '❤️');
  assert.ok(heartBucket);
  assert.equal(heartBucket.count, 2);
  assert.equal(heartBucket.users.find((u) => u.id === teacherUuid)?.isMine, true);
  assert.equal(heartBucket.users.find((u) => u.id === studentUuid)?.isMine, false);

  // Voice message row with real PG columns & an expired signed URL -> MUST rewrite to permanent /api/media/stream?path=...
  const voiceRow = {
    message_id: 'msg-voice-99',
    sender_user_id: teacherUuid,
    message_type: 'voice',
    message_text: '',
    storage_path: 'chat-media/sha256/' + 'a'.repeat(64) + '.webm',
    media_url: 'https://expired-signed-url.r2.cloudflarestorage.com/old?X-Amz-Expires=60',
    media_meta: {
      voiceDur: '0:14',
      voiceSeconds: 14,
      voicePeaks: [0.2, 0.5, 0.9, 0.4],
    },
    created_at: '2026-12-09T10:15:00.000Z',
    is_read: true,
    is_edited: false,
  };

  const mapped = formatChatMessageRow(voiceRow, {
    senderName: 'Ustoz Ali',
    isMine: true,
    dbTable: 'direct_messages',
    reactions,
    replyTo: { id: 'msg-0', sender: 'Oquvchi Vali', text: 'Salom!' },
  });

  const expectedPermanent = `/api/media/stream?path=${encodeURIComponent(voiceRow.storage_path)}`;
  assert.equal(mapped.id, 'msg-voice-99');
  assert.equal(mapped.isVoice, true);
  assert.equal(mapped.voiceSrc, expectedPermanent);
  assert.equal(mapped.mediaUrl, expectedPermanent);
  assert.equal(mapped.storagePath, voiceRow.storage_path);
  assert.equal(mapped.voiceDur, '0:14');
  assert.deepEqual(mapped.voicePeaks, [0.2, 0.5, 0.9, 0.4]);
  assert.equal(mapped.status, 'read');
  assert.equal(mapped.replyTo?.id, 'msg-0');
  assert.equal(mapped.reactions.length, 2);
  assert.equal(resolvePermanentMessageMediaUrl('https://expired', 'chat-media/a.jpg'), '/api/media/stream?path=chat-media%2Fa.jpg');
});

test('3. Realtime HS256 JWT minting: valid claims, signature verification & placeholder rejection', () => {
  const testSecret = 'super-secret-supabase-jwt-key-at-least-32-chars-long';
  const sub = '33333333-3333-4333-8333-333333333333';

  // Rejects placeholder / empty / short secrets
  assert.equal(mintSupabaseRealtimeJwt({ sub, secret: '' }), undefined);
  assert.equal(mintSupabaseRealtimeJwt({ sub, secret: 'your_jwt_secret_here' }), undefined);
  assert.equal(mintSupabaseRealtimeJwt({ sub, secret: 'short' }), undefined);

  const token = mintSupabaseRealtimeJwt({ sub, ttlSeconds: 3600, secret: testSecret });
  assert.ok(token, 'Expected valid HS256 realtime JWT');

  const parts = token.split('.');
  assert.equal(parts.length, 3);

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  assert.equal(header.alg, 'HS256');
  assert.equal(header.typ, 'JWT');
  assert.equal(payload.sub, sub);
  assert.equal(payload.role, 'authenticated');
  assert.equal(payload.aud, 'authenticated');
  assert.equal(payload.exp - payload.iat, 3600);

  // Verify cryptographic HMAC-SHA256 signature matches
  const expectedSig = crypto
    .createHmac('sha256', testSecret)
    .update(`${parts[0]}.${parts[1]}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  assert.equal(parts[2], expectedSig);
});

test('4. SHA-256 content-addressable media deduplication: miss uploads once, hit skips upload completely', async () => {
  const sampleBytes = Buffer.from('BIS-BLUE-SAMPLE-VOICE-NOTE-BINARY-PAYLOAD-001');
  const expectedHash = computeBufferSha256Hex(sampleBytes);
  assert.equal(isValidSha256Hex(expectedHash), true);
  assert.equal(expectedHash.length, 64);

  const dedupKey = buildDedupObjectKey('chat-media', expectedHash, '.webm');
  assert.equal(dedupKey, `chat-media/sha256/${expectedHash}.webm`);
  assert.equal(
    buildPermanentMediaStreamUrl(dedupKey),
    `/api/media/stream?path=${encodeURIComponent(dedupKey)}`
  );

  // In-memory store simulating public.media_blobs
  const blobStore = new Map<string, any>();
  let uploadCalls = 0;
  let recordCalls = 0;

  // First upload -> MISS -> uploads once & records metadata
  const first = await resolveOrUploadDedupBlob({
    buffer: sampleBytes,
    bucketOrPrefix: 'chat-media',
    ext: '.webm',
    mimeType: 'audio/webm',
    originalName: 'voice-1.webm',
    uploadedBy: '11111111-1111-4111-8111-111111111111',
    lookup: async (sha) => blobStore.get(sha) || null,
    uploadNew: async (objectKey) => {
      uploadCalls += 1;
      return { storagePath: objectKey, bucket: 'chat-media' };
    },
    record: async (entry) => {
      recordCalls += 1;
      blobStore.set(entry.sha256, entry);
      return true;
    },
  });

  assert.ok(first);
  assert.equal(first.deduplicated, false);
  assert.equal(first.sha256, expectedHash);
  assert.equal(first.storagePath, dedupKey);
  assert.equal(first.url, `/api/media/stream?path=${encodeURIComponent(dedupKey)}`);
  assert.equal(uploadCalls, 1);
  assert.equal(recordCalls, 1);

  // Second upload of identical bytes -> HIT -> 0 object storage writes, returns identical permanent URL
  const second = await resolveOrUploadDedupBlob({
    buffer: Buffer.from(sampleBytes),
    bucketOrPrefix: 'chat-media',
    ext: '.webm',
    mimeType: 'audio/webm',
    originalName: 'forwarded-copy.webm',
    uploadedBy: '22222222-2222-4222-8222-222222222222',
    lookup: async (sha) => blobStore.get(sha) || null,
    uploadNew: async () => {
      uploadCalls += 1;
      throw new Error('uploadNew must NOT be called on SHA-256 deduplication hit');
    },
    record: async () => {
      recordCalls += 1;
      return true;
    },
  });

  assert.ok(second);
  assert.equal(second.deduplicated, true);
  assert.equal(second.storagePath, dedupKey);
  assert.equal(second.url, first.url);
  assert.equal(uploadCalls, 1);
  assert.equal(recordCalls, 1);
});
