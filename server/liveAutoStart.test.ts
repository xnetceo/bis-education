import test from 'node:test';
import assert from 'node:assert/strict';
import { findGroupsDueForServerAutoStart } from './liveLessonRoutes.ts';

test('findGroupsDueForServerAutoStart detects due groups in Tashkent time even when teacher is offline', () => {
  // Saturday 2026-04-18 10:35 Tashkent = 05:35 UTC (weekday=6, even day)
  const nowMs = Date.parse('2026-04-18T05:35:00.000Z');
  const groups = [
    {
      group_id: 'g-due',
      group_code: 'ENG-804',
      main_teacher_id: 'teacher-1',
      schedule_type: 'even',
      lesson_start_time: '10:30',
      lesson_duration_min: 90,
      room_number: '1-xona',
      is_live_now: false,
    },
    {
      group_id: 'g-later',
      group_code: 'BIS-1530',
      main_teacher_id: 'teacher-1',
      schedule_type: 'even',
      lesson_start_time: '15:30',
      lesson_duration_min: 90,
      room_number: '2-xona',
      is_live_now: false,
    },
    {
      group_id: 'g-wrong-day',
      group_code: 'MWF-1030',
      main_teacher_id: 'teacher-1',
      schedule_type: 'odd',
      lesson_start_time: '10:30',
      lesson_duration_min: 90,
      is_live_now: false,
    },
    {
      group_id: 'g-already-live',
      group_code: 'LIVE-1',
      main_teacher_id: 'teacher-1',
      schedule_type: 'daily',
      lesson_start_time: '10:00',
      lesson_duration_min: 60,
      is_live_now: true,
    },
  ];

  const due = findGroupsDueForServerAutoStart(groups, nowMs, new Set());
  assert.equal(due.length, 1);
  assert.equal(due[0].groupId, 'g-due');
  assert.equal(due[0].groupCode, 'ENG-804');
  assert.equal(due[0].durationMinutes, 90);
  // Anchored to exact scheduled start 10:30 Tashkent = 05:30 UTC
  assert.equal(due[0].scheduledStartIso, '2026-04-18T05:30:00.000Z');
});

test('findGroupsDueForServerAutoStart skips groups already started or completed earlier today', () => {
  const nowMs = Date.parse('2026-04-18T05:40:00.000Z');
  const groups = [
    {
      group_id: 'g-done-today',
      group_code: 'ENG-804',
      main_teacher_id: 'teacher-1',
      schedule_type: 'even',
      lesson_start_time: '10:30',
      is_live_now: false,
    },
  ];
  const handled = new Set(['g-done-today:2026-04-18']);
  const due = findGroupsDueForServerAutoStart(groups, nowMs, handled);
  assert.equal(due.length, 0);
});

test('findGroupsDueForServerAutoStart assigns 60 min duration for daily groups and skips past window', () => {
  // Saturday 11:25 Tashkent = 06:25 UTC -> 10:30 daily (60 min -> ends 11:30) still has 5 min left -> due
  const nowDue = Date.parse('2026-04-18T06:25:00.000Z');
  // Saturday 11:29 Tashkent = 06:29 UTC -> only 1 min left -> skip
  const nowAlmostDone = Date.parse('2026-04-18T06:29:00.000Z');
  const groups = [
    {
      group_id: 'g-daily',
      group_code: 'INT-1030',
      main_teacher_id: 'teacher-2',
      schedule_type: 'daily',
      lesson_start_time: '10:30',
      is_live_now: false,
    },
  ];

  const res1 = findGroupsDueForServerAutoStart(groups, nowDue, new Set());
  assert.equal(res1.length, 1);
  assert.equal(res1[0].durationMinutes, 60);

  const res2 = findGroupsDueForServerAutoStart(groups, nowAlmostDone, new Set());
  assert.equal(res2.length, 0);
});
