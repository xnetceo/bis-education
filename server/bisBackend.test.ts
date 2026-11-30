import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAdaptiveSystemPrompt,
  detectAdaptiveReplyMode,
  detectDeterministicRefusal,
  getConfiguredModels,
  getFastLocalReply,
  getModelChain,
  getTashkentNow,
  OFF_TOPIC_REFUSAL_UZ,
  OTHER_TEACHER_REFUSAL_UZ,
  parseMultipartBuffer,
  parseToolCallsFromMessage,
  resolveModelFromCatalog,
  sanitizeUzbekAiReply,
} from './nvidiaClient.ts';
import {
  buildBookPacingSchedule,
  computeHomeworkEvidenceMetrics,
  detectUnitsAndChunkText,
  extractKeyVocabularyFromChunks,
  filterChunksByPageRange,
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
  assert.equal(cfg.reasoning_fallback, 'moonshotai/kimi-k3.1-pro');
  assert.equal(cfg.reasoning_secondary, 'nvidia/nemotron-3-ultra-550b-a55b');
  assert.equal(cfg.fast_router, 'nvidia/nemotron-3.5-bolt-e4b');
  assert.equal(cfg.fast_router_fallback, 'z-ai/glm-5-3-flash');
  assert.equal(cfg.parse, 'nvidia/nemotron-3.5-parse');
  assert.equal(cfg.embed, 'nvidia/nemotron-3.5-embed-8b');
  assert.equal(cfg.embed_fallback, 'nvidia/nemotron-3.5-embed-1b');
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

test('Anti-leak sanitizer strips think tags, raw tool_call XML, robotic openers, emojis, model names, and DB table names', () => {
  const dirty =
    '<think>hidden chain</think> Albatta! Ajoyib savol! <tool_call><function=mark_attendance><parameter=student_name>Aziz</parameter></function></tool_call> 🔥 teacher_kpi va nvidia/nemotron-3.5-parse hamda DB talabalari tekshirildi.';
  const clean = sanitizeUzbekAiReply(dirty);
  assert.ok(!clean.includes('<think>'));
  assert.ok(!clean.includes('<tool_call>'));
  assert.ok(!clean.includes('<function='));
  assert.ok(!clean.toLowerCase().startsWith('albatta'));
  assert.ok(!clean.toLowerCase().includes('ajoyib savol'));
  assert.ok(!clean.includes('🔥'));
  assert.ok(!clean.includes('teacher_kpi'));
  assert.ok(!clean.includes('nvidia/nemotron-3.5-parse'));
  assert.ok(!clean.includes('DB talabalari'));
});

test('Tool call parser handles native, XML <tool_call>, and JSON <tool_call> formats cleanly', () => {
  const xmlMsg = {
    content:
      '<tool_call><function=mark_attendance><parameter=student_name>Azizbek</parameter><parameter=status>absent</parameter></function></tool_call>',
  };
  const xmlCalls = parseToolCallsFromMessage(xmlMsg);
  assert.equal(xmlCalls.length, 1);
  assert.equal(xmlCalls[0].name, 'mark_attendance');
  assert.equal(xmlCalls[0].arguments.student_name, 'Azizbek');
  assert.equal(xmlCalls[0].arguments.status, 'absent');

  const jsonMsg = {
    content:
      '<tool_call>{"name":"search_book_rag","arguments":{"query":"Present Perfect","page_start":12,"page_end":16}}</tool_call>',
  };
  const jsonCalls = parseToolCallsFromMessage(jsonMsg);
  assert.equal(jsonCalls.length, 1);
  assert.equal(jsonCalls[0].name, 'search_book_rag');
  assert.equal(jsonCalls[0].arguments.page_start, 12);
  assert.equal(jsonCalls[0].arguments.page_end, 16);
});

test('Adaptive colleague/professor reply mode and silent teacher memory injection work accurately', () => {
  assert.equal(detectAdaptiveReplyMode('Rahmat!'), 'casual_short');
  assert.equal(detectAdaptiveReplyMode('Unit 4 bo\'yicha IELTS Reading mashqi tuz'), 'professor_deep');
  assert.equal(detectAdaptiveReplyMode('14-18 betlardan tushuntir', true), 'professor_deep');

  const prompt = buildAdaptiveSystemPrompt(
    { teacher: { name: 'Dilnoza' } },
    {
      role: 'teacher',
      adaptiveMode: 'professor_deep',
      memoryFacts: [{ category: 'style', fact_text: 'Ustoz qisqa va aniq javoblarni yoqtiradi.' }],
    }
  );
  assert.ok(prompt.includes('TEACHER_PREFERENCES_SILENT'));
  assert.ok(prompt.includes('Ustoz qisqa va aniq javoblarni yoqtiradi.'));
});

test('Page-range RAG chunk filter and vocabulary extractor ground materials in exact pages', () => {
  const chunks = [
    { page_number: 10, content: 'Unit 1 introductory paragraphs about morning schedules.' },
    { page_number: 14, content: 'Sustainable urbanization requires resilient infrastructure and commuter transit.' },
    { page_number: 16, content: 'Resilient architecture mitigates congestion and improves neighborhood accessibility.' },
    { page_number: 22, content: 'Final appendix and reference tables.' },
  ];
  const ranged = filterChunksByPageRange(chunks, 14, 16);
  assert.equal(ranged.length, 2);
  assert.equal(ranged[0].page_number, 14);
  assert.equal(ranged[1].page_number, 16);

  const vocab = extractKeyVocabularyFromChunks(ranged, 5);
  assert.ok(vocab.length > 0);
  assert.ok(vocab.some((v) => v.word === 'resilient' && v.source_page === 14));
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
  assert.ok(greet && greet.includes('Assalomu alaykum') && !greet.includes('sun\'iy intellekt'));

  const thanks = getFastLocalReply('rahmat');
  assert.ok(thanks && thanks.includes('Arzimaydi'));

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

test('PostgreSQL fallback builder strictly validates identifiers and parameterizes all PostgREST filters', async () => {
  const {
    assertSafeIdent,
    buildFilterClause,
    buildOrderClause,
    buildSelectColumns,
  } = await import('./pgFallback.ts');

  assert.equal(assertSafeIdent('display_code'), '"display_code"');
  assert.throws(() => assertSafeIdent('users; DROP TABLE users--'));
  assert.throws(() => assertSafeIdent('1bad_ident'));

  const params: unknown[] = [];
  assert.equal(buildFilterClause('user_id', 'eq.abc-123', params), '"user_id" = $1');
  assert.equal(buildFilterClause('role', 'in.(main_teacher,director)', params), '"role" IN ($2, $3)');
  assert.equal(buildFilterClause('email', 'ilike.*@bis.uz', params), '"email"::text ILIKE $4');
  assert.equal(buildFilterClause('archived_at', 'is.null', params), '"archived_at" IS NULL');
  assert.deepEqual(params, ['abc-123', 'main_teacher', 'director', '%@bis.uz']);

  assert.equal(buildSelectColumns('user_id,display_code,role'), '"user_id", "display_code", "role"');
  assert.equal(buildOrderClause('created_at.asc,user_id.desc.nullslast'), ' ORDER BY "created_at" ASC, "user_id" DESC NULLS LAST');
});

test('verifyPasswordHash supports bcrypt ($2a/$2b/$2y), SHA-256 hex, and constant-time comparison', async () => {
  const { sha256Hex } = await import('./supabaseFallbackHelpers.ts');
  const bcryptHash = await hashPasswordBcrypt('TeacherPass2026!');
  const phpStyleHash = bcryptHash.replace(/^\$2[ab]\$/, '$2y$');
  assert.equal(await verifyPasswordHash(phpStyleHash, 'TeacherPass2026!'), true);
  assert.equal(await verifyPasswordHash(phpStyleHash, 'WrongPass'), false);

  const shaHash = sha256Hex('MyCode123');
  assert.equal(await verifyPasswordHash(shaHash, 'MyCode123'), true);
  assert.equal(await verifyPasswordHash(shaHash, 'WrongCode'), false);
});

test('Notification classifier and server-side upcoming lesson alert window behave deterministically', async () => {
  const {
    classifyNotificationCategory,
    getNotifTagColor,
    computeUpcomingLessonAlerts,
  } = await import('./notificationScheduler.ts');

  assert.equal(classifyNotificationCategory('Jonli dars', 'BIS 3:30 darsi'), 'lesson');
  assert.equal(classifyNotificationCategory('Davomat eslatmasi', 'Davomatni belgilang'), 'attendance');
  assert.equal(classifyNotificationCategory('Uyga vazifa', 'Yangi vazifa topshirildi'), 'homework');
  assert.equal(classifyNotificationCategory("To'lov", 'Qarzdorlik ogohlantirishi'), 'finance');
  assert.equal(classifyNotificationCategory('Reception', "Yangi sinov o'quvchi"), 'reception');
  assert.equal(getNotifTagColor('lesson'), '#16A34A');
  assert.equal(getNotifTagColor('attendance'), '#D97706');

  const groups = [
    {
      groupId: 'g-1',
      groupCode: 'BIS 3:30 5:00',
      teacherId: 't-1',
      room: '1-xona',
      scheduleType: 'odd_days_1_5h',
      lessonStartTime: '15:30:00',
      lessonDurationMin: 90,
    },
  ];
  const teacherPrefs = new Map([
    ['t-1', { teacherId: 't-1', notificationsEnabled: true, notifyBeforeMinutes: 10 }],
  ]);

  // Monday ('Du' -> odd day), 15:23 -> 7 mins before 15:30 (inside 10-min window)
  const alertsInside = computeUpcomingLessonAlerts({
    nowMinutes: 15 * 60 + 23,
    todayIso: '2026-11-30',
    weekdayShortUz: 'Du',
    groups,
    teacherPrefs,
  });
  assert.equal(alertsInside.length, 1);
  assert.equal(alertsInside[0].groupId, 'g-1');
  assert.ok(alertsInside[0].titleText.includes('7 daqiqa'));

  // 15:00 -> 30 mins before 15:30 (outside 10-min window)
  const alertsEarly = computeUpcomingLessonAlerts({
    nowMinutes: 15 * 60,
    todayIso: '2026-11-30',
    weekdayShortUz: 'Du',
    groups,
    teacherPrefs,
  });
  assert.equal(alertsEarly.length, 0);

  // Tuesday ('Se' -> even day, odd group doesn't run) -> 0 alerts
  const alertsWrongDay = computeUpcomingLessonAlerts({
    nowMinutes: 15 * 60 + 25,
    todayIso: '2026-12-01',
    weekdayShortUz: 'Se',
    groups,
    teacherPrefs,
  });
  assert.equal(alertsWrongDay.length, 0);

  // Disabled notifications -> 0 alerts
  const alertsDisabled = computeUpcomingLessonAlerts({
    nowMinutes: 15 * 60 + 25,
    todayIso: '2026-11-30',
    weekdayShortUz: 'Du',
    groups,
    teacherPrefs: new Map([
      ['t-1', { teacherId: 't-1', notificationsEnabled: false, notifyBeforeMinutes: 10 }],
    ]),
  });
  assert.equal(alertsDisabled.length, 0);
});

test('Strict YouTube validator accepts real 11-char YouTube links and rejects non-YouTube URLs', async () => {
  const { extractYouTubeVideoId, buildDeterministicBookAnalysis } = await import('./ragRoutes.ts');

  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'dQw4w9WgXcQ'
  );
  assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=42'), 'dQw4w9WgXcQ');
  assert.equal(
    extractYouTubeVideoId('https://youtube.com/shorts/dQw4w9WgXcQ'),
    'dQw4w9WgXcQ'
  );
  assert.equal(extractYouTubeVideoId('https://google.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('https://example.com/video'), null);
  assert.equal(extractYouTubeVideoId('https://youtube.com/watch?v=short'), null);

  const analysis = buildDeterministicBookAnalysis({
    title: 'Laser A2+ Student Book',
    level: 'Pre-Intermediate',
    subject: 'Ingliz tili',
    totalUnits: 12,
  });
  assert.equal(analysis.totalUnits, 12);
  assert.ok(Array.isArray(analysis.compatibleTestTypes) && analysis.compatibleTestTypes.length > 0);
  assert.ok(Array.isArray(analysis.incompatibleTestTypes) && analysis.incompatibleTestTypes.length > 0);
  assert.equal(analysis.unitTitles.length, 12);
});

test('Universal book and document upload validator allows all books/docs and blocks executables', async () => {
  const { resolveSafeExt } = await import('./ragRoutes.ts');
  assert.equal(resolveSafeExt('laser-a2.pdf', 'application/pdf'), '.pdf');
  assert.equal(resolveSafeExt('ielts-book.epub', 'application/epub+zip'), '.epub');
  assert.equal(resolveSafeExt('grammar.djvu', ''), '.djvu');
  assert.equal(resolveSafeExt('reader.fb2', ''), '.fb2');
  assert.equal(resolveSafeExt('slides.pptx', ''), '.pptx');
  assert.equal(resolveSafeExt('notes.rtf', ''), '.rtf');
  assert.equal(resolveSafeExt('workbook.docx', 'application/octet-stream'), '.docx');
  assert.equal(resolveSafeExt('malware.exe', 'application/octet-stream'), '');
  assert.equal(resolveSafeExt('script.sh', 'text/plain'), '');
  assert.equal(resolveSafeExt('shell.php', 'text/plain'), '');
});

test('Phase 1: course-books R2 prefix, frozen book_unit_kits builder, enriched lesson reminders, and scheduler cleanup', async () => {
  const { buildFrozenBookUnitKits } = await import('./ragRoutes.ts');
  const { buildLessonReminderCopy, startNotificationScheduler } = await import('./notificationScheduler.ts');

  // 1) course-books R2 prefix & storage path validation
  assert.equal(normalizeR2Prefix('course-books'), 'course-books');
  assert.equal(validateR2StoragePath('course-books/teacher-1/english-file.pdf').valid, true);
  assert.equal(validateStoragePath('course-books/teacher-1/english-file.pdf').valid, true);

  // 2) Frozen book_unit_kits deterministic builder
  const kits = buildFrozenBookUnitKits({
    bookId: '00000000-0000-4000-8000-000000000001',
    bookTitle: 'English File B1',
    units: [
      { unitNumber: 1, title: 'Unit 1: Food and Cooking', pageStart: 4, pageEnd: 13, sampleExcerpt: 'Present Simple and Continuous.' },
      { unitNumber: 2, title: 'Unit 2: Spending Money', pageStart: 14, pageEnd: 23, sampleExcerpt: 'Present Perfect vs Past Simple.' },
    ],
    chunks: [
      { unitNumber: 1, pageApprox: 5, contentText: 'Fresh ingredients and healthy habits', keywords: ['ingredients', 'nutrition'] },
      { unitNumber: 2, pageApprox: 15, contentText: 'Budgeting and savings goals', keywords: ['budget', 'savings'] },
    ],
  });
  assert.equal(kits.length, 2);
  assert.equal(kits[0].unit_number, 1);
  assert.equal(kits[0].page_start, 4);
  assert.equal(kits[0].page_end, 13);
  assert.ok(Array.isArray(kits[0].recommended_test_types) && kits[0].recommended_test_types.length > 0);
  assert.ok(Array.isArray(kits[0].frozen_vocab_json) && kits[0].frozen_vocab_json.some((v: any) => v.word === 'ingredients'));
  assert.ok(kits[1].summary_uz.includes('Spending Money'));
  assert.equal(kits[0].frozen_homework_json?.shuffle_per_student, true);
  assert.ok(Array.isArray(kits[0].frozen_homework_json?.tiers?.standard?.questions) && kits[0].frozen_homework_json.tiers.standard.questions.length > 0);
  assert.ok(Array.isArray(kits[0].frozen_homework_json?.tiers?.intermediate?.questions) && kits[0].frozen_homework_json.tiers.intermediate.questions.length > 0);
  assert.ok(Array.isArray(kits[0].frozen_homework_json?.tiers?.ielts_hard?.questions) && kits[0].frozen_homework_json.tiers.ielts_hard.questions.length > 0);
  assert.ok(Array.isArray(kits[0].frozen_homework_json?.lesson_plan?.lesson_sections) && kits[0].frozen_homework_json.lesson_plan.lesson_sections.length > 0);

  // 3) Lesson reminder includes book title and current Unit title
  const reminder = buildLessonReminderCopy({
    groupCode: 'BIS 3:30 5:00',
    startHHMM: '15:30',
    room: '1-xona',
    leadMin: 10,
    bookTitle: 'English File B1',
    unitTitle: 'Unit 4: Travel',
  });
  assert.ok(reminder.title.includes('BIS 3:30 5:00'));
  assert.ok(reminder.title.includes('10 daqiqadan'));
  assert.ok(reminder.body.includes('English File B1'));
  assert.ok(reminder.body.includes('Unit 4: Travel'));

  // 4) Scheduler returns callable stop cleanup function (fixes server.ts shutdown call)
  const stopFn = startNotificationScheduler();
  assert.equal(typeof stopFn, 'function');
  stopFn();
});



