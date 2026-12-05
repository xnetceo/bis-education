import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pickNearestLessonGroup,
  resolveInitialScheduleTab,
  sortGroupsByStartTime,
  filterGroupsByScheduleTab,
} from './homeScheduleUtils.ts';

test('pickNearestLessonGroup prioritizes currently live group first', () => {
  // Saturday 2026-04-18 11:00 Tashkent = 06:00 UTC
  const now = new Date('2026-04-18T06:00:00.000Z');
  const groups = [
    { id: 'g1', name: 'ENG-101', sched: 'even', time: '11:30 - 13:00', isLive: false },
    { id: 'g2', name: 'ENG-804', sched: 'even', time: '15:30 - 17:00', isLive: true },
  ];
  const picked = pickNearestLessonGroup(groups, now);
  assert.equal(picked?.id, 'g2');
});

test('pickNearestLessonGroup picks nearest upcoming lesson today when none is live', () => {
  // Saturday 2026-04-18 10:00 Tashkent = 05:00 UTC
  const now = new Date('2026-04-18T05:00:00.000Z');
  const groups = [
    { id: 'g-late', name: 'BIS 3:30 5:00', sched: 'even', time: '15:30 - 17:00' },
    { id: 'g-soon', name: 'ENG-804', sched: 'even', time: '10:30 - 12:00' },
    { id: 'g-past', name: 'EARLY-08', sched: 'even', time: '08:00 - 09:30' },
  ];
  const picked = pickNearestLessonGroup(groups, now);
  assert.equal(picked?.id, 'g-soon');
});

test('pickNearestLessonGroup picks currently ongoing lesson window over later classes', () => {
  // Saturday 2026-04-18 11:15 Tashkent = 06:15 UTC (ENG-804 10:30-12:00 is in progress)
  const now = new Date('2026-04-18T06:15:00.000Z');
  const groups = [
    { id: 'g-late', name: 'BIS 3:30', sched: 'even', time: '15:30 - 17:00' },
    { id: 'g-now', name: 'ENG-804', sched: 'even', time: '10:30 - 12:00' },
  ];
  const picked = pickNearestLessonGroup(groups, now);
  assert.equal(picked?.id, 'g-now');
});

test('resolveInitialScheduleTab defaults to today when any group runs today, else falls back to nearest schedule tab (never all)', () => {
  // Saturday (even day) 10:00 Tashkent = 05:00 UTC
  const saturday = new Date('2026-04-18T05:00:00.000Z');
  assert.equal(
    resolveInitialScheduleTab(
      [{ id: 'g1', name: 'ENG-804', sched: 'even', time: '10:30 - 12:00' }],
      saturday
    ),
    'today'
  );

  // Only odd-day groups on Saturday -> switches to 'odd' so list isn't empty
  assert.equal(
    resolveInitialScheduleTab(
      [{ id: 'g2', name: 'MWF-1', sched: 'odd', time: '14:00 - 15:30' }],
      saturday
    ),
    'odd'
  );
});

test('sortGroupsByStartTime keeps strict chronological order even when a middle lesson is live', () => {
  const unsorted = [
    { id: 'g3', name: 'GEN-104', time: '18:30 – 20:00', isLive: false },
    { id: 'g2', name: 'ENG-512', time: '14:00 – 15:30', isLive: true },
    { id: 'g1', name: 'GEN-210', time: '10:30 – 12:00', isLive: false },
    { id: 'g0', name: 'ENG-253', time: '09:00 – 10:30', isLive: false },
  ];
  const sorted = sortGroupsByStartTime(unsorted);
  assert.deepEqual(
    sorted.map((g) => g.id),
    ['g0', 'g1', 'g2', 'g3']
  );
});

test('filterGroupsByScheduleTab includes newly added groups in chronological order', () => {
  const saturday = new Date('2026-04-18T05:00:00.000Z');
  const groups = [
    { id: 'g-late', name: 'GEN-104', sched: 'even', time: '18:30 – 20:00' },
    { id: 'g-new', name: 'NEW-1200', daysList: ['Seshanba', 'Payshanba', 'Shanba'], time: '12:00 – 13:30' },
    { id: 'g-early', name: 'GEN-210', sched: 'even', time: '10:30 – 12:00' },
    { id: 'g-odd', name: 'MWF-09', sched: 'odd', time: '09:00 – 10:30' },
  ];
  const todayList = filterGroupsByScheduleTab(groups, 'today', saturday);
  assert.deepEqual(
    todayList.map((g) => g.id),
    ['g-early', 'g-new', 'g-late']
  );
  const evenList = filterGroupsByScheduleTab(groups, 'even', saturday);
  assert.deepEqual(
    evenList.map((g) => g.id),
    ['g-early', 'g-new', 'g-late']
  );
});
