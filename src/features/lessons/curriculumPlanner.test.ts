import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnitPlan,
  generateLessonDates,
  getTodaysUnitForGroup,
  normalizeGroupBook,
} from './curriculumPlanner.ts';

test('generateLessonDates schedules odd days (Mon/Wed/Fri) cleanly', () => {
  const dates = generateLessonDates('2026-11-02', 6, 'odd'); // 2026-11-02 is Monday
  assert.equal(dates.length, 6);
  assert.deepEqual(dates, [
    '2026-11-02',
    '2026-11-04',
    '2026-11-06',
    '2026-11-09',
    '2026-11-11',
    '2026-11-13',
  ]);
});

test('buildUnitPlan maps 12 units across 12 lessons per month and resolves today slot', () => {
  const plan = buildUnitPlan({
    totalUnits: 12,
    lessonsPerMonth: 12,
    startDateIso: '2026-11-02',
    scheduleDays: 'odd',
    todayIso: '2026-11-06', // 3rd lesson
    unitTitles: ['Greeting', 'Present Simple', 'Daily Routines'],
  });

  assert.equal(plan.slots.length, 12);
  assert.equal(plan.todaysSlot?.lessonNumber, 3);
  assert.equal(plan.todaysSlot?.unitNumber, 3);
  assert.equal(plan.todaysSlot?.unitLabel, 'Unit 3');
  assert.equal(plan.todaysSlot?.unitTitle, 'Daily Routines');
  assert.equal(plan.todaysSlot?.isToday, true);
});

test('buildUnitPlan combines multiple units per lesson when totalUnits > lessonsPerMonth', () => {
  const plan = buildUnitPlan({
    totalUnits: 24,
    lessonsPerMonth: 12,
    startDateIso: '2026-11-02',
    scheduleDays: 'odd',
    todayIso: '2026-11-02',
  });

  assert.equal(plan.slots[0].unitLabel, 'Unit 1–2');
  assert.equal(plan.slots[1].unitLabel, 'Unit 3–4');
  assert.equal(plan.slots[11].unitLabel, 'Unit 23–24');
});

test('getTodaysUnitForGroup prefers group-specific primary book', () => {
  const books = [
    normalizeGroupBook({
      id: 'b-center',
      title: 'General Center Book',
      groupId: '',
      totalUnits: 10,
      lessonsPerMonth: 10,
      isPrimary: true,
    }),
    normalizeGroupBook({
      id: 'b-group',
      title: 'IELTS Target B2',
      groupId: 'grp-1',
      sourceType: 'personal',
      totalUnits: 12,
      lessonsPerMonth: 12,
      startDateIso: '2026-11-02',
      isPrimary: true,
    }),
  ];

  const ctx = getTodaysUnitForGroup({
    books,
    groupId: 'grp-1',
    scheduleDays: 'odd',
    todayIso: '2026-11-04',
  });

  assert.equal(ctx.book?.id, 'b-group');
  assert.equal(ctx.book?.sourceType, 'personal');
  assert.equal(ctx.unitNumber, 2);
  assert.equal(ctx.unitLabel, 'Unit 2');
});
