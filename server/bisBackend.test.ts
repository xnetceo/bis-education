import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDeterministicRefusal,
  getConfiguredModels,
  getFastLocalReply,
  getModelChain,
  getTashkentNow,
  OFF_TOPIC_REFUSAL_UZ,
  OTHER_TEACHER_REFUSAL_UZ,
  parseMultipartBuffer,
  resolveModelFromCatalog,
  sanitizeUzbekAiReply,
} from './nvidiaClient.ts';
import {
  buildBookPacingSchedule,
  computeHomeworkEvidenceMetrics,
  detectUnitsAndChunkText,
} from './ragEngine.ts';
import { validateStoragePath } from './ragRoutes.ts';
import {
  getR2Config,
  isR2Configured,
  normalizeR2Prefix,
  validateR2StoragePath,
} from './r2Storage.ts';
import {
  hashPasswordBcrypt,
  isStudentDisplayCode,
  mapUserRowToProfile,
  nextRoleDisplayCode,
  verifyPasswordHash,
} from './supabaseFallback.ts';

test('NVIDIA NIM model config uses exact hardcoded defaults without needing env Secrets', () => {
  const emptyEnv = {} as NodeJS.ProcessEnv;

  const cfg = getConfiguredModels(emptyEnv);
  assert.equal(cfg.chat, 'google/gemma-4-31b-it');
  assert.equal(cfg.chat_fallback, 'mistralai/mistral-large-4');
  assert.equal(cfg.reasoning, 'deepseek-ai/deepseek-v4.1-flash');
  assert.equal(cfg.reasoning_fallback, 'nvidia/nemotron-3-ultra-550b-a55b');
  assert.equal(cfg.fast_router, 'z-ai/glm-5-3-flash');
  assert.equal(cfg.fast_router_fallback, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
  assert.equal(cfg.parse, 'nvidia/nemotron-3.5-parse');
  assert.equal(cfg.embed, 'nvidia/nemotron-3.5-embed-8b');
  assert.equal(cfg.rerank, 'nvidia/nemotron-3.5-rerank-8b');
  assert.equal(cfg.omni_audio, 'nvidia/nemotron-3-nano-omni-30b-a3b');
  assert.equal(cfg.tts, 'nvidia/magpie-tts-zeroshot');

  const chatChain = getModelChain('chat', emptyEnv, []);
  assert.equal(chatChain[0], 'google/gemma-4-31b-it');
  assert.ok(chatChain.includes('mistralai/mistral-large-4'));

  const catalog = [
    'nvidia/nv-embedqa-e5-v5',
    'mistralai/mistral-large-2-instruct',
    'deepseek-ai/deepseek-r1',
  ];
  assert.equal(
    resolveModelFromCatalog('nv-embedqa-e5-v5', catalog, 'embed'),
    'nvidia/nv-embedqa-e5-v5'
  );
  // Invalid ID automatically falls back to live working model from catalog
  assert.equal(
    resolveModelFromCatalog('broken/invalid-model-xyz', catalog, 'chat'),
    'mistralai/mistral-large-2-instruct'
  );
  assert.equal(
    getModelChain('reasoning', emptyEnv, catalog)[0],
    'deepseek-ai/deepseek-r1'
  );
});

test('Deterministic Uzbek privacy and domain guardrails return exact messages', () => {
  assert.equal(
    detectDeterministicRefusal("Boshqa ustozlar nechta va ularning oyligi qancha?", 'teacher'),
    OTHER_TEACHER_REFUSAL_UZ
  );
  assert.equal(
    detectDeterministicRefusal("Bugun Toshkentda ob-havo qanday bo'ladi?", 'teacher'),
    OFF_TOPIC_REFUSAL_UZ
  );
  assert.equal(
    detectDeterministicRefusal("Aziz bugun darsga kelmadi, davomatga belgilab qo'y", 'teacher'),
    null
  );
});

test('Anti-leak sanitizer strips think tags, emojis, model names, and DB table names', () => {
  const dirty =
    '<think>hidden chain</think> Salom! 🔥 teacher_kpi va nvidia/nemotron-3.5-parse hamda DB talabalari tekshirildi.';
  const clean = sanitizeUzbekAiReply(dirty);
  assert.ok(!clean.includes('<think>'));
  assert.ok(!clean.includes('🔥'));
  assert.ok(!clean.includes('teacher_kpi'));
  assert.ok(!clean.includes('nvidia/nemotron-3.5-parse'));
  assert.ok(!clean.includes('DB talabalari'));
});

test('Real Asia/Tashkent time produces valid YYYY-MM-DD and +05:00 ISO string', () => {
  const now = getTashkentNow();
  assert.match(now.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(now.time, /^\d{2}:\d{2}$/);
  assert.ok(now.iso.endsWith('+05:00'));
});

test('Multipart parser extracts form fields and binary file cleanly', () => {
  const boundary = '----BisBoundary12345';
  const payload = [
    `--${boundary}\r\n`,
    `Content-Disposition: form-data; name="title"\r\n\r\n`,
    `IELTS Mindset Level 2\r\n`,
    `--${boundary}\r\n`,
    `Content-Disposition: form-data; name="totalUnits"\r\n\r\n`,
    `8\r\n`,
    `--${boundary}\r\n`,
    `Content-Disposition: form-data; name="file"; filename="unit1.txt"\r\n`,
    `Content-Type: text/plain\r\n\r\n`,
    `Unit 1: Urbanization and Modern Cities\r\n`,
    `--${boundary}--\r\n`,
  ].join('');

  const parsed = parseMultipartBuffer(
    Buffer.from(payload, 'utf8'),
    `multipart/form-data; boundary=${boundary}`
  );
  assert.equal(parsed.fields.title, 'IELTS Mindset Level 2');
  assert.equal(parsed.fields.totalUnits, '8');
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0].fileName, 'unit1.txt');
  assert.equal(parsed.files[0].buffer.toString('utf8'), 'Unit 1: Urbanization and Modern Cities');
});

test('Storage path validator enforces private bucket allowlist and blocks traversal', () => {
  const ok = validateStoragePath('chat-media/user-123/photo.png');
  assert.equal(ok.valid, true);
  assert.equal(ok.bucket, 'chat-media');
  assert.equal(ok.ownerPrefix, 'user-123');

  assert.equal(validateStoragePath('chat-media/../etc/passwd').valid, false);
  assert.equal(validateStoragePath('unknown-bucket/user-123/file.pdf').valid, false);
  assert.equal(validateStoragePath('/library-books/user-1/a.pdf').valid, true); // leading slash trimmed safely
  assert.equal(validateStoragePath('library-books/').valid, false);
});

test('Cloudflare R2 storage helper resolves defaults, prefixes, path safety, and empty-env fallback', () => {
  const emptyEnv = {} as NodeJS.ProcessEnv;
  assert.equal(isR2Configured(emptyEnv), false);

  const partialEnv = {
    R2_ACCOUNT_ID: 'acct123',
    R2_ACCESS_KEY_ID: 'key123',
    R2_SECRET_ACCESS_KEY: 'sec123',
    R2_BUCKET_NAME: 'bis-media',
  } as NodeJS.ProcessEnv;
  const cfg = getR2Config(partialEnv);
  assert.equal(cfg.configured, true);
  assert.equal(cfg.endpoint, 'https://acct123.r2.cloudflarestorage.com');
  assert.equal(cfg.bucketName, 'bis-media');

  assert.equal(normalizeR2Prefix('bis-chat-media'), 'chat-media');
  assert.equal(normalizeR2Prefix('bis-library'), 'library-books');
  assert.equal(normalizeR2Prefix('homework'), 'homework-files');

  assert.equal(validateR2StoragePath('chat-media/u1/img.webp').valid, true);
  assert.equal(validateR2StoragePath('library-books/u1/book.pdf').valid, true);
  assert.equal(validateR2StoragePath('homework-files/u1/audio.webm').valid, true);
  assert.equal(validateR2StoragePath('chat-media/../secret.txt').valid, false);
  assert.equal(validateR2StoragePath('random-prefix/u1/a.png').valid, false);
});

test('Direct Supabase fallback auth verifies bcrypt passwords and maps teacher profiles cleanly', async () => {
  const hash = await hashPasswordBcrypt('SecretBis2026!');
  assert.ok(hash.startsWith('$2'));
  assert.equal(await verifyPasswordHash(hash, 'SecretBis2026!'), true);
  assert.equal(await verifyPasswordHash(hash, 'WrongPass'), false);

  const profile = mapUserRowToProfile({
    user_id: '11111111-1111-1111-1111-111111111111',
    display_code: '202601',
    full_name: 'Dilnoza Karimova',
    role: 'main_teacher',
    phone: '+998901234567',
    branch_name: 'Chilonzor',
    base_salary_share_pct: 55,
  });
  assert.equal(profile.id, '202601');
  assert.equal(profile.name, 'Dilnoza Karimova');
  assert.equal(profile.sharePct, 55);

  const nextCode = nextRoleDisplayCode('main_teacher', ['202601', '202602'], 2);
  assert.equal(isStudentDisplayCode(nextCode), false);
  assert.equal(isStudentDisplayCode('S-1001'), true);
});

test('RAG unit chunker, pacing scheduler, and deterministic homework metrics work without hallucination', () => {
  const bookText = [
    'Unit 1: Daily Routines\nPresent Simple is used for habits and daily schedules. Vocabulary: commute, schedule, punctual.',
    'Unit 2: Past Experiences\nPast Simple describes completed events in the past. Vocabulary: achievement, journey, memorable.',
  ].join('\n\n');

  const { units, chunks } = detectUnitsAndChunkText(bookText, 'English File B1');
  assert.ok(units.length >= 2);
  assert.ok(chunks.length >= 2);

  const schedule = buildBookPacingSchedule({
    bookTitle: 'English File B1',
    units,
    totalLessons: 6,
    unitsCount: 2,
    scheduleDays: 'Du-Cho-Ju',
    startDateIso: getTashkentNow().date,
  });
  assert.equal(schedule.length, 6);

  const metrics = computeHomeworkEvidenceMetrics({
    targetVocab: ['commute', 'punctual', 'achievement', 'memorable'],
    submissionText: 'I commute to school every morning and try to be punctual.',
    vocabAnswersText: 'commute, punctual',
  });
  assert.equal(metrics.vocabMasteryPct, 50);
  assert.deepEqual(metrics.matchedWords.sort(), ['commute', 'punctual']);
  assert.deepEqual(metrics.missedWords.sort(), ['achievement', 'memorable']);
});

test('Fast local replies answer Uzbek greetings and capability questions instantaneously', () => {
  const greet = getFastLocalReply('sallom');
  assert.ok(greet && greet.includes('BIS English School'));

  const cap = getFastLocalReply('sen nima qila olasan');
  assert.ok(cap && cap.includes('Davomat'));
  assert.equal(getFastLocalReply('Present Perfect qoidasini tushuntir'), null);
});

test('Direct Supabase fallback helpers match live PostgreSQL ENUMs, unmarked summaries, and meta decoding', async () => {
  const {
    buildUnmarkedSummary,
    computeTeacherPayoutAmount,
    decodeLibraryMeta,
    mapLevelInputToDB,
    mapScheduleInputToDB,
    normalizeAttendanceForDB,
    normalizeAttendanceForUI,
    parseLessonTimeRange,
  } = await import('./supabaseFallbackHelpers.ts');

  assert.equal(normalizeAttendanceForDB('kelmadi'), 'absent');
  assert.equal(normalizeAttendanceForDB('sababli'), 'excused_support');
  assert.equal(normalizeAttendanceForDB('kechikdi'), 'late');
  assert.equal(normalizeAttendanceForUI('excused_support'), 'excused');
  assert.equal(normalizeAttendanceForUI(''), 'unmarked');

  assert.equal(mapLevelInputToDB('Pre-Intermediate').dbEnum, 'B1_pre_intermediate');
  assert.equal(mapLevelInputToDB('IELTS').dbEnum, 'IELTS_band_7_plus');
  assert.equal(mapScheduleInputToDB('Juft').dbEnum, 'even_days_1_5h');
  assert.equal(mapScheduleInputToDB('Har kuni').dbEnum, 'daily_1h');
  assert.equal(mapScheduleInputToDB('Toq').dbEnum, 'odd_days_1_5h');

  const tr = parseLessonTimeRange('15:30 – 17:00', 90);
  assert.equal(tr.startDB, '15:30:00');
  assert.equal(tr.endDB, '17:00:00');
  assert.equal(tr.durationMin, 90);

  const summary = buildUnmarkedSummary(5, ['Ali', 'Vali', 'Guli', 'Sardor']);
  assert.equal(summary.unmarkedCount, 4);
  assert.equal(summary.markedCount, 1);
  assert.ok(summary.reminderText.includes('va yana 1 nafar'));

  const decoded = decodeLibraryMeta('Tavsif\n<!--BIS_LIB_META:{"fileName":"unit1.pdf","pages":12}-->');
  assert.equal(decoded.desc, 'Tavsif');
  assert.equal(decoded.meta.fileName, 'unit1.pdf');

  assert.equal(computeTeacherPayoutAmount(2000000, 200000, 50), 900000);
});

test('Supabase error formatter maps PG/PostgREST errors to honest HTTP statuses and sbWriteOrFail never fakes ok', async () => {
  const { formatSupabaseError, sbWriteOrFail } = await import('./supabaseFallbackHelpers.ts');

  const dup = formatSupabaseError(
    { ok: false, status: 409, data: { code: '23505', message: 'duplicate key value' }, errText: '' },
    'Saqlanmadi'
  );
  assert.equal(dup.httpStatus, 409);
  assert.ok(dup.message.length > 0);

  const perm = formatSupabaseError(
    { ok: false, status: 403, data: { code: '42501', message: 'permission denied' }, errText: '' },
    'Saqlanmadi'
  );
  assert.equal(perm.httpStatus, 403);

  const notNull = formatSupabaseError(
    { ok: false, status: 400, data: { code: '23502', message: 'null value in column' }, errText: '' },
    'Saqlanmadi'
  );
  assert.equal(notNull.httpStatus, 400);

  const down = formatSupabaseError(
    { ok: false, status: 0, data: null, errText: 'fetch failed' },
    'Saqlanmadi'
  );
  assert.equal(down.httpStatus, 503);

  // Verify sbWriteOrFail returns false and writes exact HTTP error JSON
  let capturedStatus = 200;
  let capturedBody: any = null;
  const mockRes: any = {
    status(code: number) {
      capturedStatus = code;
      return this;
    },
    json(body: any) {
      capturedBody = body;
      return this;
    },
  };
  const ok = sbWriteOrFail(
    mockRes,
    { ok: false, status: 409, data: { code: '23505' }, errText: 'duplicate key' },
    'test.duplicate',
    'Yozilmadi'
  );
  assert.equal(ok, false);
  assert.equal(capturedStatus, 409);
  assert.equal(capturedBody?.ok, false);
  assert.ok(typeof capturedBody?.error === 'string' && capturedBody.error.length > 0);
});

test('Node WebSocket Hub rejects unauthorized upgrade attempts with HTTP 401', async () => {
  const { getWsClientCount, handleNodeWsUpgrade } = await import('./wsHub.ts');
  assert.equal(typeof getWsClientCount(), 'number');

  let written = '';
  let destroyed = false;
  const fakeSocket: any = {
    write(chunk: string) {
      written += chunk;
    },
    destroy() {
      destroyed = true;
    },
  };
  const fakeReq: any = {
    url: '/api/ws',
    headers: { host: 'localhost:3000' },
  };
  await handleNodeWsUpgrade(fakeReq, fakeSocket, Buffer.alloc(0), async () => null);
  assert.ok(written.includes('HTTP/1.1 401 Unauthorized'));
  assert.equal(destroyed, true);
});

