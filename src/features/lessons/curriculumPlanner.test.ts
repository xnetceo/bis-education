import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnitPlan,
  buildUnitWeeklySchedule,
  generateLessonDates,
  getTodaysUnitForGroup,
  normalizeGroupBook,
  resolveFirstEffectiveLessonDate,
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

test('buildUnitWeeklySchedule starts on first scheduled lesson day after non-lesson attach day (never attach day)', () => {
  // 2026-12-08 is Tuesday; odd group meets Mon/Wed/Fri (Du-Chor-Jum)
  const schedule = buildUnitWeeklySchedule({
    totalUnits: 10,
    currentUnit: 4, // teacher chose Unit 4 as starting unit
    scheduleDays: 'odd',
    todayIso: '2026-12-08',
    nowTashkentMinutes: 10 * 60,
  });

  // Units 1..3 completed, Unit 4 starts Wednesday 2026-12-09 (NOT Tuesday 2026-12-08)
  assert.equal(schedule.unitScheduleMap[3].status, 'completed');
  assert.equal(schedule.unitScheduleMap[4].dateIso, '2026-12-09');
  assert.equal(schedule.unitScheduleMap[4].isTodayLesson, false);
  assert.equal(schedule.unitScheduleMap[5].dateIso, '2026-12-11'); // Friday
  assert.equal(schedule.unitScheduleMap[6].dateIso, '2026-12-14'); // Monday
  assert.equal(schedule.isTodayActiveLesson, false);
});

test('buildUnitWeeklySchedule respects future groupStartDateIso and lands on first valid lesson day >= groupStartDateIso', () => {
  // Teacher attaches book on 2026-12-10, but group starts on Tuesday 2026-12-22 (odd group: Mon/Wed/Fri)
  const schedule = buildUnitWeeklySchedule({
    totalUnits: 8,
    currentUnit: 1,
    scheduleDays: 'odd',
    groupStartDateIso: '2026-12-22',
    todayIso: '2026-12-10',
    nowTashkentMinutes: 11 * 60,
  });

  // First odd lesson day on or after 2026-12-22 is Wednesday 2026-12-23
  assert.equal(schedule.startsFromFutureGroupDate, true);
  assert.equal(schedule.activeLessonDateIso, '2026-12-23');
  assert.equal(schedule.unitScheduleMap[1].dateIso, '2026-12-23');
  assert.equal(schedule.unitScheduleMap[2].dateIso, '2026-12-25');
  assert.equal(schedule.unitScheduleMap[3].dateIso, '2026-12-28');
});

test('resolveFirstEffectiveLessonDate rolls over to next lesson day when today lesson already ended, but stays today before/during lesson', () => {
  // 2026-12-10 is Thursday; even group meets Tue/Thu/Sat (Se-Pa-Sha) at 14:00-15:30
  const afterClass = resolveFirstEffectiveLessonDate({
    scheduleDays: 'even',
    lessonTime: '14:00–15:30',
    todayIso: '2026-12-10',
    nowTashkentMinutes: 17 * 60, // 17:00 — today's lesson already finished
    isLive: false,
  });
  assert.equal(afterClass.skippedTodayEnded, true);
  assert.equal(afterClass.isTodayLesson, false);
  assert.equal(afterClass.dateIso, '2026-12-12'); // Saturday

  const beforeClass = resolveFirstEffectiveLessonDate({
    scheduleDays: 'even',
    lessonTime: '14:00–15:30',
    todayIso: '2026-12-10',
    nowTashkentMinutes: 11 * 60, // 11:00 — before today's lesson
    isLive: false,
  });
  assert.equal(beforeClass.skippedTodayEnded, false);
  assert.equal(beforeClass.isTodayLesson, true);
  assert.equal(beforeClass.dateIso, '2026-12-10'); // Thursday (today)

  const liveClass = resolveFirstEffectiveLessonDate({
    scheduleDays: 'even',
    lessonTime: '14:00–15:30',
    todayIso: '2026-12-10',
    nowTashkentMinutes: 16 * 60,
    isLive: true, // live right now -> still counts as today's lesson
  });
  assert.equal(liveClass.isTodayLesson, true);
  assert.equal(liveClass.dateIso, '2026-12-10');
});

