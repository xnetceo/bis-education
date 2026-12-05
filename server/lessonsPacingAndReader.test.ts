import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { isGarbledBinaryText, sanitizeExtractedText } from './ragEngine.ts';
import {
  buildSubUnitsForUnit,
  extractBookStructureAndPages,
  parseTocTextToUnits,
} from './bookStructureExtractor.ts';
import { extractR2KeyFromReference } from './r2Storage.ts';
import { enqueuePdfRenderTask, getPdfRenderQueueStats } from './pdfRenderService.ts';
import {
  computeActualDurationMinutes,
  finishLiveLessonForTeacher,
  startLiveLessonForTeacher,
  sweepExpiredLiveLessonSessions,
} from './liveLessonRoutes.ts';
import {
  buildAdaptivePacingSchedule,
  buildJournalCalendarFromSchedule,
} from '../src/features/lessons/curriculumPlanner.ts';

test('isGarbledBinaryText & sanitizeExtractedText reject raw Latin-1 binary stream garbage and preserve clean text', () => {
  const garbledSample =
    'B Qèp Ny5b(È Iüéö6 ]Î Ä Ø ÿÙ ß ¤ µ ¶ × ÷ æ ç ê ë ì í î ï ð ñ ò ó ô õ ö ø ù ú û ü ý þ ÿ';
  assert.equal(isGarbledBinaryText(garbledSample), true);
  assert.equal(sanitizeExtractedText(garbledSample), '');

  const cleanSample =
    'Unit 5 Present Simple and Present Continuous. Complete exercises 1 to 4 on page 34.';
  assert.equal(isGarbledBinaryText(cleanSample), false);
  assert.equal(sanitizeExtractedText(cleanSample), cleanSample);

  const uzbekSample =
    "5-bo'lim: Hozirgi zamon fe'llari va uy vazifasi mashqlari (24–29-betlar).";
  assert.equal(isGarbledBinaryText(uzbekSample), false);
  assert.equal(sanitizeExtractedText(uzbekSample), uzbekSample);
});

test('buildSubUnitsForUnit detects explicit 5.1/5.2 sub-units AND splits dense multi-page units', () => {
  const pageTexts = new Map<number, string>([
    [24, '5.1 Past Simple affirmative\nPractice exercises'],
    [27, '5.2 Past Simple questions and negatives\nGrammar drills'],
  ]);
  const explicit = buildSubUnitsForUnit({
    unitNumber: 5,
    unitTitle: 'Unit 5: Past Tenses',
    pageStart: 24,
    pageEnd: 29,
    pageTexts,
  });
  assert.equal(explicit.length, 2);
  assert.equal(explicit[0].code, '5.1');
  assert.equal(explicit[1].code, '5.2');
  assert.ok(explicit[0].pageStart >= 24);
  assert.ok(explicit[1].pageEnd <= 29);

  const denseAutoSplit = buildSubUnitsForUnit({
    unitNumber: 3,
    unitTitle: 'Unit 3: Family & Friends',
    pageStart: 18,
    pageEnd: 23,
  });
  assert.equal(denseAutoSplit.length, 2);
  assert.equal(denseAutoSplit[0].code, '3.1');
  assert.equal(denseAutoSplit[0].pageStart, 18);
  assert.equal(denseAutoSplit[1].code, '3.2');
  assert.equal(denseAutoSplit[1].pageEnd, 23);
});

test('buildAdaptivePacingSchedule + buildJournalCalendarFromSchedule schedule sub-units, fast merge, and Weekly Tests/Revisions', () => {
  const sampleUnits = [
    {
      unit_number: 1,
      unit_title: 'Unit 1: Hello',
      page_start: 4,
      page_end: 9,
      sub_units: [
        { code: '1.1', title: 'Greetings', pageStart: 4, pageEnd: 6 },
        { code: '1.2', title: 'Numbers', pageStart: 7, pageEnd: 9 },
      ],
    },
    {
      unit_number: 2,
      unit_title: 'Unit 2: School',
      page_start: 10,
      page_end: 15,
      sub_units: [
        { code: '2.1', title: 'Classroom', pageStart: 10, pageEnd: 12 },
        { code: '2.2', title: 'Objects', pageStart: 13, pageEnd: 15 },
      ],
    },
    {
      unit_number: 3,
      unit_title: 'Unit 3: Daily Routine',
      page_start: 16,
      page_end: 21,
      sub_units: [
        { code: '3.1', title: 'Morning', pageStart: 16, pageEnd: 18 },
        { code: '3.2', title: 'Evening', pageStart: 19, pageEnd: 21 },
      ],
    },
  ];

  const detailedSchedule = buildAdaptivePacingSchedule({
    units: sampleUnits,
    scheduleDays: 'odd',
    startingUnit: 1,
    pacingMode: 'detailed_split',
    includeWeeklyTests: true,
  });

  assert.ok(detailedSchedule.length >= 6);
  assert.equal(detailedSchedule[0].label, '1.1');
  assert.equal(detailedSchedule[0].pageStart, 4);
  assert.ok(
    detailedSchedule.some((s) => s.slotKind === 'weekly_test' || s.slotKind === 'revision'),
    'Expected automatic Weekly Test or Revision checkpoint'
  );

  const fastMerged = buildAdaptivePacingSchedule({
    units: sampleUnits,
    scheduleDays: 'odd',
    startingUnit: 1,
    pacingMode: 'fast_merge',
    includeWeeklyTests: false,
  });
  assert.equal(fastMerged[0].merged, true);
  assert.ok(fastMerged[0].codes.length >= 2);

  const calendarCols = buildJournalCalendarFromSchedule(detailedSchedule, 1);
  assert.ok(calendarCols.length >= 4 && calendarCols.length <= 7);
  assert.equal(calendarCols[0].pageStart, 4);
});

test('extractBookStructureAndPages handles real 95-page scanned PDF (Laser A1+ WB.pdf) with zero binary garbage', async () => {
  const samplePdfPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/Laser_A1__WB_79484982.pdf'
  );
  if (!fs.existsSync(samplePdfPath)) {
    return; // skip cleanly if fixture not present
  }
  const pdfBuffer = fs.readFileSync(samplePdfPath);
  const extracted = await extractBookStructureAndPages(pdfBuffer, {
    bookTitle: 'Laser A1+ Workbook',
    fileName: 'Laser A1+ WB.pdf',
    mimeType: 'application/pdf',
    useAiToc: false,
  });

  assert.equal(extracted.totalPages, 95);
  assert.ok(extracted.units.length >= 1, 'Expected at least 1 structured unit');
  assert.equal(
    isGarbledBinaryText(extracted.fullText || ''),
    false,
    'fullText must NEVER contain garbled binary stream bytes'
  );
  for (const u of extracted.units) {
    assert.equal(
      isGarbledBinaryText(u.sampleExcerpt || ''),
      false,
      `Unit ${u.unitNumber} sampleExcerpt must NEVER contain garbled bytes`
    );
    assert.ok(u.pageStart >= 1 && u.pageEnd <= 95 && u.pageEnd >= u.pageStart);
  }
});

test('enqueuePdfRenderTask enforces bounded concurrency and prioritizes foreground pages ahead of prefetch', async () => {
  const order: string[] = [];
  let maxConcurrentSeen = 0;
  let current = 0;

  const makeJob = (label: string, ms: number) => async () => {
    current += 1;
    maxConcurrentSeen = Math.max(maxConcurrentSeen, current);
    order.push(`start:${label}`);
    await new Promise((r) => setTimeout(r, ms));
    current -= 1;
    order.push(`end:${label}`);
    return label;
  };

  const p1 = enqueuePdfRenderTask('foreground', makeJob('fg-1', 40));
  const p2 = enqueuePdfRenderTask('foreground', makeJob('fg-2', 40));
  const p3 = enqueuePdfRenderTask('prefetch', makeJob('pf-1', 20), 'evicted');
  const p4 = enqueuePdfRenderTask('foreground', makeJob('fg-latest', 15));

  const results = await Promise.all([p1, p2, p3, p4]);
  assert.equal(results[0], 'fg-1');
  assert.equal(results[1], 'fg-2');
  assert.equal(results[3], 'fg-latest');
  assert.ok(maxConcurrentSeen <= getPdfRenderQueueStats().maxConcurrent);
  assert.ok(
    order.indexOf('start:fg-latest') < order.indexOf('start:pf-1'),
    'Foreground page click must jump ahead of queued background prefetch'
  );
});

test('live lesson early finish logs actualDurationMinutes and offline sweep auto-advances unit progress', async () => {
  const startIso = '2026-10-05T10:00:00.000Z';
  const earlyEndIso = '2026-10-05T10:42:00.000Z';
  assert.equal(computeActualDurationMinutes(startIso, earlyEndIso, 90), 42);
  assert.equal(computeActualDurationMinutes(startIso, '2026-10-05T13:00:00.000Z', 90), 90);

  const testTeacherId = `test-teacher-${Date.now()}`;
  const testGroupId = `test-group-${Date.now()}`;
  const started = await startLiveLessonForTeacher({
    teacherId: testTeacherId,
    groupId: testGroupId,
    groupName: 'Test IELTS Group',
    scheduleType: 'odd',
  });
  assert.equal(started.ok, true);
  assert.ok(started.session?.id);

  const finishedEarly = await finishLiveLessonForTeacher({
    teacherId: testTeacherId,
    sessionId: started.session!.id,
    endedEarly: true,
    confirmedUnits: [1],
    advanceToNextUnit: true,
  });
  assert.equal(finishedEarly.ok, true);
  assert.equal(finishedEarly.session?.endedEarly, true);
  assert.ok((finishedEarly.actualDurationMinutes || 0) >= 1);
  assert.equal(finishedEarly.nextUnit, 2);

  // Simulate expired session while teacher's phone is off -> sweep auto-finishes with isAutoSweep: true
  const expiredStarted = await startLiveLessonForTeacher({
    teacherId: testTeacherId,
    groupId: `${testGroupId}-offline`,
    groupName: 'Offline Auto-Advance Group',
    scheduleType: 'daily',
  });
  assert.equal(expiredStarted.ok, true);
  const futureMs = Date.parse(expiredStarted.session!.endsAt) + 60_000;
  let capturedAutoSweep = false;
  const sweepRes = await sweepExpiredLiveLessonSessions({
    nowMs: futureMs,
    sessionsOverride: [expiredStarted.session!],
    finishSession: async (args: any) => {
      capturedAutoSweep = Boolean(args.isAutoSweep && args.advanceToNextUnit);
      return finishLiveLessonForTeacher(args);
    },
  });
  assert.equal(sweepRes.checkedCount, 1);
  assert.equal(sweepRes.finishedIds.length, 1);
  assert.equal(capturedAutoSweep, true);
});

test('parseTocTextToUnits extracts exact 14 units of Laser A1+ WB with pageOffset -1 and ignores Check your progress rows', () => {
  const laserContentsText = `
Contents
1 This is Me! page 4
2 On the Farm! 10
Check your progress! | Units 1-2 16
3 All About Sport! 17
4 Let's Celebrate! 23
Check your progress! | Units 3-4 29
5 In the City 30
6 Shopping Time! 36
Check your progress! | Units 5-6 42
7 Out and About 43
8 Lucky Escapes! 49
Check your progress! | Units 7-8 55
9 It's a Mystery! 56
10 All in a Day's Work 62
Check your progress! | Units 9-10 68
11 Out of this World 69
12 Lights! Camera! Action! 75
Check your progress! | Units 11-12 81
13 Raising Money! 82
14 Looking Ahead! 88
Check your progress! | Units 13-14 94
`;

  const units = parseTocTextToUnits(laserContentsText, 95, -1);
  assert.equal(units.length, 14, `Expected 14 units, got ${units.length}`);
  assert.equal(units[0].unitNumber, 1);
  assert.match(units[0].title, /This is Me!/i);
  assert.equal(units[0].pageStart, 3); // printed 4 + (-1) = PDF page 3
  assert.equal(units[0].pageEnd, 8);

  const unit8 = units.find((u) => u.unitNumber === 8);
  assert.ok(unit8);
  assert.match(unit8.title, /Lucky Escapes!/i);
  assert.equal(unit8.pageStart, 48); // printed 49 + (-1) = PDF page 48

  const unit12 = units.find((u) => u.unitNumber === 12);
  assert.ok(unit12);
  assert.match(unit12.title, /Lights! Camera! Action!/i);
  assert.equal(unit12.pageStart, 74); // printed 75 + (-1) = PDF page 74

  const unit14 = units.find((u) => u.unitNumber === 14);
  assert.ok(unit14);
  assert.match(unit14.title, /Looking Ahead!/i);
  assert.equal(unit14.pageStart, 87);
  assert.equal(unit14.pageEnd, 95);

  assert.equal(
    units.some((u) => /check your progress/i.test(u.title)),
    false,
    'Review rows must never be parsed as units'
  );
});

test('extractR2KeyFromReference resolves raw keys, R2 URLs, and rejects non-storage URLs', () => {
  assert.equal(
    extractR2KeyFromReference('course-books/2026/laser-a1-wb.pdf'),
    'course-books/2026/laser-a1-wb.pdf'
  );
  assert.equal(
    extractR2KeyFromReference('/course-books/2026/book_1.pdf'),
    'course-books/2026/book_1.pdf'
  );
  assert.equal(
    extractR2KeyFromReference(
      'https://abc123.r2.cloudflarestorage.com/bis-library/course-books/1234_book%201.pdf?X-Amz-Signature=deadbeef'
    ),
    'course-books/1234_book 1.pdf'
  );
  assert.equal(
    extractR2KeyFromReference('https://pub-xyz.r2.dev/library-books/teacher-1/vocab.pdf'),
    'library-books/teacher-1/vocab.pdf'
  );
  assert.equal(extractR2KeyFromReference('data:application/pdf;base64,AAAA'), '');
  assert.equal(extractR2KeyFromReference('https://www.youtube.com/watch?v=123'), '');
});

test('buildAdaptivePacingSchedule generates real month dates when switching to January 2027 or November 2026', () => {
  const units = Array.from({ length: 12 }, (_, idx) => ({
    unit_number: idx + 1,
    unit_title: `Unit ${idx + 1}`,
    page_start: idx * 6 + 1,
    page_end: idx * 6 + 6,
  }));

  const janSchedule = buildAdaptivePacingSchedule({
    units,
    scheduleDays: 'odd',
    startDateIso: '2027-01-01',
    startingUnit: 5,
    pacingMode: 'balanced',
    includeWeeklyTests: true,
  });
  const janCols = buildJournalCalendarFromSchedule(janSchedule, 5);
  assert.ok(janCols.length >= 5);
  assert.ok(
    janCols.every((c) => /Yan$/i.test(c.date)),
    `Expected all January 2027 columns to show Yan dates, got: ${janCols.map((c) => c.date).join(', ')}`
  );

  const novSchedule = buildAdaptivePacingSchedule({
    units,
    scheduleDays: 'even',
    startDateIso: '2026-11-01',
    startingUnit: 1,
    pacingMode: 'balanced',
    includeWeeklyTests: true,
  });
  const novCols = buildJournalCalendarFromSchedule(novSchedule, 1);
  assert.ok(novCols.length >= 5);
  assert.ok(
    novCols.every((c) => /Noy$/i.test(c.date)),
    `Expected all November 2026 columns to show Noy dates, got: ${novCols.map((c) => c.date).join(', ')}`
  );
});


