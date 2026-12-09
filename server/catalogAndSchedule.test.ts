import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  buildUnitWeeklySchedule,
  formatUzLessonDate,
  getTashkentTodayIso,
  resolveScheduleWeekdays,
} from '../src/features/lessons/curriculumPlanner';
import {
  buildLessonFinishedNotificationCopy,
  computeNextUnitAfterLesson,
} from './liveLessonRoutes';
import {
  isCatalogAdminRole,
  registerCatalogBooksRoutes,
} from './catalogBooksRoutes';
import { matchesCatalogLevelFilter } from '../src/features/lessons/CatalogBookPickerModal.jsx';
import { CATALOG_BOOKS } from '../shared/catalogBooksData';

test('resolveScheduleWeekdays parses odd, even, daily, and Dush-Shan correctly without collision', () => {
  assert.deepEqual(resolveScheduleWeekdays('odd'), [1, 3, 5]);
  assert.deepEqual(resolveScheduleWeekdays('even'), [2, 4, 6]);
  assert.deepEqual(resolveScheduleWeekdays('daily'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(resolveScheduleWeekdays('Dush–Shan (Har kuni)'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(resolveScheduleWeekdays(['Du', 'Cho', 'Ju']), [1, 3, 5]);
  assert.deepEqual(resolveScheduleWeekdays(['Se', 'Pa', 'Sha']), [2, 4, 6]);
});

test('getTashkentTodayIso uses UTC+5 Asia/Tashkent calendar date', () => {
  // 2026-12-06T21:30:00Z is already 2026-12-07 02:30 in Asia/Tashkent (UTC+5)
  const utcMs = Date.UTC(2026, 11, 6, 21, 30, 0);
  assert.equal(getTashkentTodayIso(utcMs), '2026-12-07');
  assert.equal(formatUzLessonDate('2026-12-07'), '7 Dek · Dush');
  assert.equal(formatUzLessonDate('2026-12-09'), '9 Dek · Chor');
  assert.equal(formatUzLessonDate('2026-12-11'), '11 Dek · Jum');
});

test('buildUnitWeeklySchedule distributes startingUnit=5 across 3-day odd group & recalculates on merge', () => {
  // 2026-12-07 is Monday (Dush), 2026-12-09 is Wednesday (Chor), 2026-12-11 is Friday (Jum)
  const sched = buildUnitWeeklySchedule({
    totalUnits: 19,
    currentUnit: 5,
    mergedUnits: [],
    scheduleDays: 'odd',
    revisions: [{ id: 'rev-3', afterUnitNumber: 6 }],
    todayIso: '2026-12-07',
  });

  // Units 1..4 are completed
  for (let u = 1; u <= 4; u += 1) {
    assert.equal(sched.unitScheduleMap[u].status, 'completed');
    assert.equal(sched.unitScheduleMap[u].dateIso, null);
  }
  assert.equal(sched.unitScheduleMap[5].status, 'active');
  assert.equal(sched.unitScheduleMap[5].displayDate, '7 Dek · Dush');
  assert.equal(sched.unitScheduleMap[6].displayDate, '9 Dek · Chor');
  assert.equal(sched.unitScheduleMap[7].displayDate, '11 Dek · Jum');
  assert.equal(sched.revisionScheduleMap['rev-3'].displayDate, '9 Dek · Chor');

  // Merging Unit 5 & Unit 6 puts both on Monday and shifts Unit 7 up to Wednesday!
  const mergedSched = buildUnitWeeklySchedule({
    totalUnits: 19,
    currentUnit: 5,
    mergedUnits: [5, 6],
    scheduleDays: 'odd',
    revisions: [{ id: 'rev-3', afterUnitNumber: 6 }],
    todayIso: '2026-12-07',
  });
  assert.equal(mergedSched.unitScheduleMap[5].displayDate, '7 Dek · Dush');
  assert.equal(mergedSched.unitScheduleMap[6].status, 'merged');
  assert.equal(mergedSched.unitScheduleMap[6].displayDate, '7 Dek · Dush');
  assert.equal(mergedSched.unitScheduleMap[7].displayDate, '9 Dek · Chor');
  assert.equal(mergedSched.unitScheduleMap[8].displayDate, '11 Dek · Jum');
  assert.equal(mergedSched.revisionScheduleMap['rev-3'].displayDate, '7 Dek · Dush');
});

test('computeNextUnitAfterLesson & buildLessonFinishedNotificationCopy never contradict', () => {
  const step1 = computeNextUnitAfterLesson({ currentUnit: 5, totalUnits: 19, mergedUnits: [] });
  assert.deepEqual(step1.completedUnits, [5]);
  assert.equal(step1.nextUnit, 6);

  const copy1 = buildLessonFinishedNotificationCopy('G-101', 90, {
    completedUnits: step1.completedUnits,
    nextUnit: step1.nextUnit,
  });
  assert.match(copy1.body, /O'tilgan: Unit 5 · Keyingi dars: Unit 6/);

  const stepMerged = computeNextUnitAfterLesson({
    currentUnit: 5,
    totalUnits: 19,
    mergedUnits: [5, 6],
  });
  assert.deepEqual(stepMerged.completedUnits, [5, 6]);
  assert.equal(stepMerged.nextUnit, 7);

  const copyMerged = buildLessonFinishedNotificationCopy('G-101', 90, {
    completedUnits: stepMerged.completedUnits,
    nextUnit: stepMerged.nextUnit,
  });
  assert.match(copyMerged.body, /O'tilgan: Unit 5–6 · Keyingi dars: Unit 7/);

  // Guard against contradictory inputs even if caller passes stale lower nextUnit
  const safeCopy = buildLessonFinishedNotificationCopy('G-101', 90, {
    completedUnits: [14],
    nextUnit: 5,
  });
  assert.doesNotMatch(safeCopy.body, /Keyingi dars: Unit 5/);
});

test('isCatalogAdminRole strictly allows admin/director/owner and rejects teachers', () => {
  assert.equal(isCatalogAdminRole({ role: 'admin' }).isAdmin, true);
  assert.equal(isCatalogAdminRole({ dbRole: 'director' }).isAdmin, true);
  assert.equal(isCatalogAdminRole({ role: 'owner' }).isAdmin, true);
  assert.equal(isCatalogAdminRole({ role: 'teacher' }).isAdmin, false);
  assert.equal(isCatalogAdminRole({ role: 'main_teacher' }).isAdmin, false);
  assert.equal(isCatalogAdminRole({ role: 'support_teacher' }).isAdmin, false);
  assert.equal(isCatalogAdminRole({ role: 'head_teacher' }).isAdmin, false);
});

test('matchesCatalogLevelFilter maps all 10 catalog books cleanly to CEFR level filters', () => {
  const starter = CATALOG_BOOKS.filter((b) => matchesCatalogLevelFilter(b, 'starter'));
  const beginner = CATALOG_BOOKS.filter((b) => matchesCatalogLevelFilter(b, 'beginner'));
  const elementary = CATALOG_BOOKS.filter((b) => matchesCatalogLevelFilter(b, 'elementary'));
  const preInt = CATALOG_BOOKS.filter((b) => matchesCatalogLevelFilter(b, 'pre_intermediate'));
  const grammar = CATALOG_BOOKS.filter((b) => matchesCatalogLevelFilter(b, 'grammar'));

  assert.equal(starter.some((b) => b.slug === 'new-round-up-starter-sb'), true);
  assert.equal(beginner.some((b) => b.slug === 'new-round-up-1-sb'), true);
  assert.equal(elementary.some((b) => b.slug === 'new-round-up-2-sb'), true);
  assert.equal(elementary.some((b) => b.slug === 'laser-a1-plus-sb'), true);
  assert.equal(preInt.some((b) => b.slug === 'laser-a2-sb'), true);
  assert.equal(grammar.some((b) => b.slug === 'golitsinskiy-7th'), true);
});

test('catalog routes enforce 403 for teachers on R2/offset endpoints and persist startingUnit on /attach', async () => {
  const app = express();
  registerCatalogBooksRoutes(app, {
    verifyBearerWithGo: async (authHeader) => {
      if (authHeader.includes('admin-tok')) {
        return { id: 'admin-1', uuid: 'admin-1', role: 'admin' };
      }
      if (authHeader.includes('teacher-tok')) {
        return { id: 'teacher-1', uuid: 'teacher-1', role: 'teacher' };
      }
      return null;
    },
    resolveSupabaseConfig: () => ({ url: '', serviceKey: '' }),
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Teacher GET /api/catalog/books => canManageR2: false and no readyCount/r2Configured leak
    const catRes = await fetch(`${baseUrl}/api/catalog/books`, {
      headers: { Authorization: 'Bearer teacher-tok' },
    });
    assert.equal(catRes.status, 200);
    const catJson = (await catRes.json()) as any;
    assert.equal(catJson.canManageR2, false);
    assert.equal(catJson.readyCount, undefined);
    assert.equal(catJson.books[0].r2SizeBytes, undefined);

    // 2. Teacher blocked (403) on /presign-upload, /upload-pdf, PATCH /offset
    const presignRes = await fetch(`${baseUrl}/api/catalog/books/new-round-up-1-sb/presign-upload`, {
      method: 'POST',
      headers: { Authorization: 'Bearer teacher-tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(presignRes.status, 403);

    const uploadRes = await fetch(`${baseUrl}/api/catalog/books/new-round-up-1-sb/upload-pdf`, {
      method: 'POST',
      headers: { Authorization: 'Bearer teacher-tok', 'Content-Type': 'application/pdf' },
      body: Buffer.from('%PDF-1.4 test'),
    });
    assert.equal(uploadRes.status, 403);

    const offsetRes = await fetch(`${baseUrl}/api/catalog/books/new-round-up-1-sb/offset`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer teacher-tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageOffset: 2 }),
    });
    assert.equal(offsetRes.status, 403);

    // 3. Teacher POST /attach with startingUnit=5 persists & returns progress.current_unit === 5
    const attachRes = await fetch(`${baseUrl}/api/catalog/books/new-round-up-1-sb/attach`, {
      method: 'POST',
      headers: { Authorization: 'Bearer teacher-tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId: 'TEST-GRP-3DAY', startingUnit: 5 }),
    });
    assert.equal(attachRes.status, 200);
    const attachJson = (await attachRes.json()) as any;
    assert.equal(attachJson.ok, true);
    assert.equal(attachJson.startingUnit, 5);
    assert.equal(attachJson.progress?.current_unit, 5);
    assert.deepEqual(attachJson.progress?.completed_units, [1, 2, 3, 4]);
    assert.equal(attachJson.book?.startingUnit, 5);

    // 4. GET /api/books/:slug/units returns ready catalog units immediately
    const catalogUnitsRes = await fetch(`${baseUrl}/api/books/new-round-up-starter-sb/units`, {
      headers: { Authorization: 'Bearer teacher-tok' },
    });
    assert.equal(catalogUnitsRes.status, 200);
    const catalogUnitsJson = (await catalogUnitsRes.json()) as any;
    assert.equal(catalogUnitsJson.ok, true);
    assert.equal(catalogUnitsJson.source, 'catalog');
    assert.equal(catalogUnitsJson.units.length, 17);
    assert.equal(catalogUnitsJson.units[0].pageStart, 3);

    // 5. PUT & GET /api/books/:customId/units saves & reloads teacher manual units for scanned PDFs
    const customId = `custom-scanned-${Date.now()}`;
    const saveUnitsRes = await fetch(`${baseUrl}/api/books/${customId}/units`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer teacher-tok',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        totalPages: 64,
        units: [
          { title: 'Unit 1: Alphabet', pageStart: 4, pageEnd: 12 },
          { title: 'Unit 2: Numbers', pageStart: 13, pageEnd: 22 },
        ],
      }),
    });
    assert.equal(saveUnitsRes.status, 200);
    const saveUnitsJson = (await saveUnitsRes.json()) as any;
    assert.equal(saveUnitsJson.ok, true);
    assert.equal(saveUnitsJson.totalUnits, 2);

    const loadUnitsRes = await fetch(`${baseUrl}/api/books/${customId}/units`, {
      headers: { Authorization: 'Bearer teacher-tok' },
    });
    assert.equal(loadUnitsRes.status, 200);
    const loadUnitsJson = (await loadUnitsRes.json()) as any;
    assert.equal(loadUnitsJson.ok, true);
    assert.equal(loadUnitsJson.units.length, 2);
    assert.equal(loadUnitsJson.units[0].title, 'Unit 1: Alphabet');
    assert.equal(loadUnitsJson.units[0].pageStart, 4);
    assert.equal(loadUnitsJson.units[1].pageEnd, 22);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
