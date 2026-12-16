import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pickNearestLessonGroup,
  resolveInitialScheduleTab,
  resolveNearestLessonFocus,
  sortGroupsByStartTime,
  filterGroupsByScheduleTab,
  matchesLiveSessionGroup,
} from './homeScheduleUtils.ts';

test('pickNearestLessonGroup prioritizes currently live group first (via isLive or activeLiveSession UUID)', () => {
  // Saturday 2026-04-18 11:00 Tashkent = 06:00 UTC
  const now = new Date('2026-04-18T06:00:00.000Z');
  const groups = [
    { id: 'ENG-101', uuid: 'uuid-101', name: 'ENG-101', sched: 'even', time: '11:30 - 13:00', isLive: false },
    { id: 'ENG-804', uuid: 'uuid-804', name: 'ENG-804', sched: 'even', time: '15:30 - 17:00', isLive: true },
  ];
  assert.equal(pickNearestLessonGroup(groups, now)?.id, 'ENG-804');

  // Also matches activeLiveSession by UUID even before g.isLive flips
  const groupsNotFlagged = [
    { id: 'ENG-101', uuid: 'uuid-101', name: 'ENG-101', sched: 'even', time: '11:30 - 13:00', isLive: false },
    { id: 'ENG-804', uuid: 'uuid-804', name: 'ENG-804', sched: 'odd', time: '15:30 - 17:00', isLive: false },
  ];
  const liveSession = { status: 'live', groupId: 'uuid-804', groupName: 'ENG-804' };
  const focus = resolveNearestLessonFocus(groupsNotFlagged, now, liveSession);
  assert.equal(focus.group?.id, 'ENG-804');
  assert.equal(focus.reason, 'live');
  assert.equal(focus.recommendedTab, 'today');
  assert.equal(matchesLiveSessionGroup(groupsNotFlagged[1], liveSession), true);

  // And filterGroupsByScheduleTab('today') includes that live session group
  const todayList = filterGroupsByScheduleTab(groupsNotFlagged, 'today', now, liveSession);
  assert.equal(todayList.some((g) => g.id === 'ENG-804'), true);
});

test('pickNearestLessonGroup picks nearest upcoming lesson today when none is live', () => {
  // Saturday 2026-04-18 10:00 Tashkent = 05:00 UTC
  const now = new Date('2026-04-18T05:00:00.000Z');
  const groups = [
    { id: 'g-late', name: 'BIS 3:30 5:00', sched: 'even', time: '15:30 - 17:00' },
    { id: 'g-soon', name: 'ENG-804', sched: 'even', time: '10:30 - 12:00' },
    { id: 'g-past', name: 'EARLY-08', sched: 'even', time: '08:00 - 09:30' },
  ];
  const focus = resolveNearestLessonFocus(groups, now);
  assert.equal(focus.group?.id, 'g-soon');
  assert.equal(focus.reason, 'upcoming_today');
  assert.equal(focus.minutesUntilStart, 30);
  assert.equal(focus.recommendedTab, 'today');
});

test('pickNearestLessonGroup picks currently ongoing lesson window over later classes', () => {
  // Saturday 2026-04-18 11:15 Tashkent = 06:15 UTC (ENG-804 10:30-12:00 is in progress)
  const now = new Date('2026-04-18T06:15:00.000Z');
  const groups = [
    { id: 'g-late', name: 'BIS 3:30', sched: 'even', time: '15:30 - 17:00' },
    { id: 'g-now', name: 'ENG-804', sched: 'even', time: '10:30 - 12:00' },
  ];
  const focus = resolveNearestLessonFocus(groups, now);
  assert.equal(focus.group?.id, 'g-now');
  assert.equal(focus.reason, 'in_progress');
  assert.equal(focus.recommendedTab, 'today');
});

test('when today classes have ended, picks tomorrow nearest class and switches tab so it is visible', () => {
  // Monday 2026-04-20 19:00 Tashkent = 14:00 UTC (Monday classes already ended)
  const monEvening = new Date('2026-04-20T14:00:00.000Z');
  const groups = [
    { id: 'mon-1030', name: 'MWF-10', sched: 'odd', time: '10:30 - 12:00' },
    { id: 'mon-1530', name: 'MWF-15', sched: 'odd', time: '15:30 - 17:00' },
    { id: 'tue-0900', name: 'TTS-09', sched: 'even', time: '09:00 - 10:30' },
  ];
  const focus = resolveNearestLessonFocus(groups, monEvening);
  assert.equal(focus.group?.id, 'tue-0900');
  assert.equal(focus.reason, 'upcoming_next');
  assert.equal(focus.recommendedTab, 'even');
  // Guaranteed visible inside recommendedTab
  const visible = filterGroupsByScheduleTab(groups, focus.recommendedTab, monEvening);
  assert.equal(visible.some((g) => g.id === focus.group?.id), true);
});

test('when today has no lessons, picks the closest upcoming weekday (Friday 16:00 beats Saturday 09:00 on Thursday)', () => {
  // Thursday 2026-04-16 12:00 Tashkent = 07:00 UTC
  const thursday = new Date('2026-04-16T07:00:00.000Z');
  const groups = [
    { id: 'sat-09', name: 'SAT-09', daysList: ['Shanba'], time: '09:00 - 10:30' },
    { id: 'fri-16', name: 'FRI-16', daysList: ['Juma'], time: '16:00 - 17:30' },
  ];
  const focus = resolveNearestLessonFocus(groups, thursday);
  assert.equal(focus.group?.id, 'fri-16');
  assert.equal(focus.reason, 'upcoming_next');
  assert.equal(focus.recommendedTab, 'odd');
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
