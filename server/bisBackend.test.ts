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
