import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  computeLeadCallUpdate,
  extractUzPhoneFromText,
  maskSecretToken,
  resolveChannelBranchForMetaPage,
  verifyMetaSignature,
} from './leadsRoutes.ts';
import {
  computeReceptionScheduleSnapshot,
  findScheduleOverlapConflict,
} from './receptionRoutes.ts';
import { getReceptionAiToolDefinitions } from './receptionAiTools.ts';
import { resolveProtectedRouteDecision } from '../src/features/auth/authRoutingUtils.ts';

const ROOT_DIR = process.cwd();

test('Multi-center Meta routing isolates Center A vs Center B by page_id and masks/verifies secrets', () => {
  const channels = [
    {
      id: 'ch-a',
      branch_name: 'Chilonzor filiali',
      channel_type: 'instagram_ads',
      external_page_id: 'PAGE_CENTER_A',
      is_active: true,
    },
    {
      id: 'ch-b',
      branch_name: 'Yunusobod filiali',
      channel_type: 'instagram_dm',
      external_page_id: 'PAGE_CENTER_B',
      is_active: true,
    },
    {
      id: 'ch-inactive',
      branch_name: 'Ochiq emas',
      channel_type: 'instagram_ads',
      external_page_id: 'PAGE_OFF',
      is_active: false,
    },
  ];

  const matchA = resolveChannelBranchForMetaPage(channels, 'PAGE_CENTER_A');
  assert.equal(matchA?.branch_name, 'Chilonzor filiali');

  const matchB = resolveChannelBranchForMetaPage(channels, 'PAGE_CENTER_B');
  assert.equal(matchB?.branch_name, 'Yunusobod filiali');

  assert.equal(resolveChannelBranchForMetaPage(channels, 'PAGE_OFF'), null);
  assert.equal(resolveChannelBranchForMetaPage(channels, 'UNKNOWN_PAGE'), null);

  assert.equal(maskSecretToken('EAAGm0PX4ZCpsBA1234'), '****1234');
  assert.equal(maskSecretToken('123'), '****');
  assert.equal(maskSecretToken(''), '');

  const rawBody = Buffer.from(JSON.stringify({ entry: [{ id: 'PAGE_CENTER_A' }] }), 'utf8');
  const secret = 'test-meta-app-secret';
  const validSig = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  assert.equal(verifyMetaSignature(rawBody, validSig, secret), true);
  assert.equal(verifyMetaSignature(rawBody, 'sha256=deadbeef', secret), false);
  assert.equal(verifyMetaSignature(rawBody, '', secret), false);

  assert.equal(extractUzPhoneFromText('Salom, raqamim 90 123-45-67 IELTS kerak'), '+998901234567');
  assert.equal(extractUzPhoneFromText('Narxi qancha?'), '');
});

test('Lead call answer logging increments call_count, saves last_answer & next_call_at, and transitions stage', () => {
  const lead = {
    id: 'lead-1',
    stage: 'new',
    call_count: 0,
    first_called_at: null,
  };

  const first = computeLeadCallUpdate(lead, {
    outcome: 'thinking',
    answerText: "Ertaga soat 15:00 da qayta qo'ng'iroq qilaman dedi",
    nextCallAt: '2026-12-13T10:00:00.000Z',
    nowIso: '2026-12-12T08:00:00.000Z',
  });
  assert.equal(first.patch.call_count, 1);
  assert.equal(first.patch.stage, 'contacted');
  assert.equal(first.patch.last_outcome, 'thinking');
  assert.equal(first.patch.last_answer, "Ertaga soat 15:00 da qayta qo'ng'iroq qilaman dedi");
  assert.equal(first.patch.next_call_at, '2026-12-13T10:00:00.000Z');
  assert.equal(first.patch.first_called_at, '2026-12-12T08:00:00.000Z');
  assert.equal(first.logEntry.entry_type, 'call');
  assert.equal(first.logEntry.outcome, 'thinking');

  const second = computeLeadCallUpdate(
    { ...lead, ...first.patch },
    {
      outcome: 'trial_agreed',
      answerText: 'Dushanba 16:00 sinovga keladi',
      nowIso: '2026-12-13T10:05:00.000Z',
    }
  );
  assert.equal(second.patch.call_count, 2);
  assert.equal(second.patch.stage, 'trial_booked');
  assert.equal(second.patch.first_called_at, '2026-12-12T08:00:00.000Z');
  assert.equal(second.patch.last_called_at, '2026-12-13T10:05:00.000Z');

  const third = computeLeadCallUpdate(
    { ...lead, ...first.patch },
    {
      outcome: 'declined',
      answerText: 'Hozircha kerak emas',
    }
  );
  assert.equal(third.patch.stage, 'lost');
});

test('Today schedule snapshot returns seatedNowCount=null when attendance is unmarked and exact count when marked', () => {
  // 2026-12-14 is Monday (ISO weekday 1 -> odd schedule)
  const snap = computeReceptionScheduleSnapshot({
    dateIso: '2026-12-14',
    nowTimeStr: '09:30',
    isToday: true,
    groups: [
      {
        group_id: 'g-unmarked',
        group_code: 'IELTS-101',
        main_teacher_id: 't-1',
        room_number: '1-xona',
        schedule_type: 'odd',
        lesson_start_time: '09:00',
        lesson_end_time: '10:30',
        max_capacity: 12,
        is_active: true,
        is_live_now: true,
      },
      {
        group_id: 'g-marked',
        group_code: 'ENG-202',
        main_teacher_id: 't-2',
        room_number: '2-xona',
        schedule_type: 'odd',
        lesson_start_time: '09:00',
        lesson_end_time: '10:30',
        max_capacity: 14,
        is_active: true,
        is_live_now: true,
      },
    ],
    users: [
      { user_id: 't-1', full_name: 'Aziz Ustoz', role: 'main_teacher' },
      { user_id: 't-2', full_name: 'Madina Ustoz', role: 'main_teacher' },
      { user_id: 's-1', full_name: 'Student 1', role: 'student' },
      { user_id: 's-2', full_name: 'Student 2', role: 'student' },
      { user_id: 's-3', full_name: 'Student 3', role: 'student' },
    ],
    enrollments: [
      { group_id: 'g-unmarked', student_id: 's-1' },
      { group_id: 'g-marked', student_id: 's-1' },
      { group_id: 'g-marked', student_id: 's-2' },
      { group_id: 'g-marked', student_id: 's-3' },
    ],
    schedules: [
      { schedule_id: 'sch-marked', group_id: 'g-marked', lesson_date: '2026-12-14' },
    ],
    attendanceRecords: [
      { schedule_id: 'sch-marked', student_id: 's-1', attendance_status: 'present' },
      { schedule_id: 'sch-marked', student_id: 's-2', attendance_status: 'late' },
      { schedule_id: 'sch-marked', student_id: 's-3', attendance_status: 'absent' },
    ],
    unitProgress: [],
    trials: [],
  });

  const unmarked = snap.lessons.find((l) => l.groupId === 'g-unmarked');
  assert.ok(unmarked);
  assert.equal(unmarked.attendanceMarked, false);
  assert.equal(unmarked.seatedNowCount, null);
  assert.equal(unmarked.enrolledCount, 1);

  const marked = snap.lessons.find((l) => l.groupId === 'g-marked');
  assert.ok(marked);
  assert.equal(marked.attendanceMarked, true);
  assert.equal(marked.seatedNowCount, 2);
  assert.equal(marked.presentCount, 1);
  assert.equal(marked.lateCount, 1);
  assert.equal(marked.absentCount, 1);

  const room1 = snap.rooms.find((r) => r.roomNumber === '1-xona');
  assert.equal(room1?.isOccupiedNow, true);
  assert.equal(room1?.seatedNowCount, null);

  const room2 = snap.rooms.find((r) => r.roomNumber === '2-xona');
  assert.equal(room2?.isOccupiedNow, true);
  assert.equal(room2?.seatedNowCount, 2);
});

test('Schedule conflict guard blocks double-booking the same teacher OR the same room', () => {
  const existing = [
    {
      group_id: 'g-1',
      group_code: 'IELTS-101',
      main_teacher_id: 'teacher-A',
      room_number: '3-xona',
      schedule_type: 'odd',
      lesson_start_time: '09:00',
      lesson_end_time: '10:30',
      is_active: true,
    },
  ];

  // Same teacher overlapping time, EVEN in a different room -> MUST reject!
  const teacherConflict = findScheduleOverlapConflict(
    {
      mainTeacherId: 'teacher-A',
      roomNumber: '5-xona',
      scheduleType: 'odd',
      lessonStartTime: '09:30',
      lessonEndTime: '11:00',
    },
    existing
  );
  assert.equal(teacherConflict?.type, 'teacher');
  assert.equal(teacherConflict?.conflictGroupCode, 'IELTS-101');

  // Different teacher overlapping time in the SAME room -> MUST reject!
  const roomConflict = findScheduleOverlapConflict(
    {
      mainTeacherId: 'teacher-B',
      roomNumber: '3-xona',
      scheduleType: 'daily',
      lessonStartTime: '10:00',
      lessonEndTime: '11:30',
    },
    existing
  );
  assert.equal(roomConflict?.type, 'room');

  // Same teacher & same room on NON-overlapping time -> allowed!
  const sequentialAllowed = findScheduleOverlapConflict(
    {
      mainTeacherId: 'teacher-A',
      roomNumber: '3-xona',
      scheduleType: 'odd',
      lessonStartTime: '10:30',
      lessonEndTime: '12:00',
    },
    existing
  );
  assert.equal(sequentialAllowed, null);

  // Same teacher & same room on EVEN days vs ODD days -> allowed!
  const differentDaysAllowed = findScheduleOverlapConflict(
    {
      mainTeacherId: 'teacher-A',
      roomNumber: '3-xona',
      scheduleType: 'even',
      lessonStartTime: '09:00',
      lessonEndTime: '10:30',
    },
    existing
  );
  assert.equal(differentDaysAllowed, null);
});

test('Strict 1-profile = 1-portal isolation prevents cross-portal access', () => {
  const RECEPTION_ROLES = ['reception', 'admin', 'director', 'super_admin', 'owner'];
  const STAFF_APP_ROLES = ['main_teacher', 'support_teacher'];
  const STUDENT_ROLES = ['student'];

  // Director/Reception cannot enter Teacher portal (/app/*)
  const dirInTeacher = resolveProtectedRouteDecision({
    isAuthenticated: true,
    isLoading: false,
    hasUser: true,
    userDbRole: 'director',
    allowedDbRoles: STAFF_APP_ROLES,
    defaultHomeRoute: '/reception/dashboard',
  });
  assert.deepEqual(dirInTeacher, { action: 'redirect', to: '/reception/dashboard' });

  // Teacher cannot enter Reception portal (/reception/*)
  const teacherInReception = resolveProtectedRouteDecision({
    isAuthenticated: true,
    isLoading: false,
    hasUser: true,
    userDbRole: 'main_teacher',
    allowedDbRoles: RECEPTION_ROLES,
    defaultHomeRoute: '/app/home',
  });
  assert.deepEqual(teacherInReception, { action: 'redirect', to: '/app/home' });

  // Student cannot enter Teacher or Reception portal
  const studentInTeacher = resolveProtectedRouteDecision({
    isAuthenticated: true,
    isLoading: false,
    hasUser: true,
    userDbRole: 'student',
    allowedDbRoles: STAFF_APP_ROLES,
    defaultHomeRoute: '/student/home',
  });
  assert.deepEqual(studentInTeacher, { action: 'redirect', to: '/student/home' });

  // Each role CAN enter its own dedicated portal
  assert.deepEqual(
    resolveProtectedRouteDecision({
      isAuthenticated: true,
      isLoading: false,
      hasUser: true,
      userDbRole: 'reception',
      allowedDbRoles: RECEPTION_ROLES,
      defaultHomeRoute: '/reception/dashboard',
    }),
    { action: 'render' }
  );
  assert.deepEqual(
    resolveProtectedRouteDecision({
      isAuthenticated: true,
      isLoading: false,
      hasUser: true,
      userDbRole: 'student',
      allowedDbRoles: STUDENT_ROLES,
      defaultHomeRoute: '/student/home',
    }),
    { action: 'render' }
  );
});

test('Migration 027 parity, AI tools registration, and calm sidebar naming ("Lidlar" not "Instagram")', () => {
  const supaMig = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/20261212120001_027_multi_center_leads_channels_schedule.sql'),
    'utf8'
  );
  const backMig = fs.readFileSync(
    path.join(ROOT_DIR, 'backend/migrations/027_multi_center_leads_channels_schedule.sql'),
    'utf8'
  );
  assert.equal(supaMig, backMig);
  assert.match(supaMig, /CREATE TABLE IF NOT EXISTS public\.lead_channels/i);
  assert.match(supaMig, /CREATE TABLE IF NOT EXISTS public\.leads/i);
  assert.match(supaMig, /CREATE TABLE IF NOT EXISTS public\.lead_call_logs/i);

  const toolNames = getReceptionAiToolDefinitions().map((t) => t.function?.name);
  assert.ok(toolNames.includes('list_unanswered_leads'));
  assert.ok(toolNames.includes('match_lead_to_group_and_room'));
  assert.ok(toolNames.includes('get_today_schedule_and_rooms'));
  assert.ok(toolNames.includes('log_lead_call_or_propose_trial'));

  const layoutSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/features/reception/ReceptionLayout.jsx'),
    'utf8'
  );
  assert.match(layoutSrc, /label:\s*'Lidlar'/);
  assert.match(layoutSrc, /label:\s*'Bugungi darslar'/);
  assert.match(layoutSrc, /label:\s*'Kanallar'/);
  assert.equal(/label:\s*['"]Instagram/i.test(layoutSrc), false, 'Sidebar must NEVER label leads menu as Instagram');
});
