/**
 * Automated unit tests for:
 * 1) Live Lesson duration logic: 90 min (3 days/week) vs 60 min (daily / 5-6 days/week) + remaining seconds.
 * 2) Batch `mark_students_attendance` fuzzy group/student matching -> automatic `reception_alerts` creation
 *    for `excused` and `absent` students (and NO Reception alert for `present` students).
 * 3) Multi-book / Library RAG citation formatting & page range parsing.
 * 4) XML `<tool_call>` and native JSON tool call parsing + zero `<tool_call>` leak sanitization.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildLessonFinishedNotificationCopy,
  computeLessonDurationMinutes,
  computeRemainingSeconds,
} from './liveLessonRoutes';
import {
  buildReceptionAlertCopy,
  formatBookCitation,
  fuzzyMatchGroup,
  fuzzyMatchStudent,
  markStudentsAttendance,
  parsePageRangeFilter,
  type ChatToolGroupRow,
  type ChatToolStudentRow,
  type ReceptionAlertRecord,
} from './chatActionTools';
import {
  getBisToolDefinitions,
  parseToolCallsFromMessage,
  sanitizeUzbekAiReply,
} from './nvidiaClient';

test('computeLessonDurationMinutes returns 90 min for 3-days-weekly schedules (Toq/Juft/MWF/TTS)', () => {
  const cases = [
    { scheduleType: 'Toq (Du-Cho-Ju)' },
    { scheduleType: 'Juft (Se-Pa-Sha)' },
    { scheduleType: 'odd' },
    { scheduleType: 'even' },
    { scheduleType: '3_days_weekly' },
    { scheduleType: 'Dush-Chor-Jum' },
    { scheduleType: 'MWF' },
    { scheduleType: 'custom', daysList: ['Du', 'Cho', 'Ju'] },
  ];

  for (const input of cases) {
    const res = computeLessonDurationMinutes(input);
    assert.equal(res.scheduleType, '3_days_weekly', `Expected 3_days_weekly for ${JSON.stringify(input)}`);
    assert.equal(res.durationMinutes, 90, `Expected 90 min for ${JSON.stringify(input)}`);
  }
});

test('computeLessonDurationMinutes returns 60 min for daily / 5-6 days weekly schedules', () => {
  const cases = [
    { scheduleType: 'Har kuni' },
    { scheduleType: 'Daily' },
    { scheduleType: 'everyday' },
    { scheduleType: '5 kunlik (Du-Ju)' },
    { scheduleType: '6 kunlik (Dush-Shan)' },
    { scheduleType: 'Mon-Fri' },
    { scheduleType: 'custom', daysList: ['Du', 'Se', 'Cho', 'Pa', 'Ju'] },
    { scheduleType: 'custom', daysList: ['Du', 'Se', 'Cho', 'Pa', 'Ju', 'Sha'] },
    { scheduleType: '', daysList: [], lessonDurationMin: 60 },
  ];

  for (const input of cases) {
    const res = computeLessonDurationMinutes(input);
    assert.equal(res.scheduleType, 'daily', `Expected daily for ${JSON.stringify(input)}`);
    assert.equal(res.durationMinutes, 60, `Expected 60 min for ${JSON.stringify(input)}`);
  }
});

test('computeRemainingSeconds and teacher-only completion notification copy are accurate', () => {
  const nowMs = Date.parse('2026-12-01T10:00:00.000Z');
  const ends90 = new Date(nowMs + 90 * 60 * 1000).toISOString();
  const ends60 = new Date(nowMs + 60 * 60 * 1000).toISOString();
  const expired = new Date(nowMs - 5000).toISOString();

  assert.equal(computeRemainingSeconds(ends90, nowMs), 5400);
  assert.equal(computeRemainingSeconds(ends60, nowMs), 3600);
  assert.equal(computeRemainingSeconds(expired, nowMs), 0);

  const notif90 = buildLessonFinishedNotificationCopy('BIS 3:30 5:00', 90);
  assert.equal(notif90.title, 'Dars yakunlandi: BIS 3:30 5:00 (90 daqiqa)');

  const notif60 = buildLessonFinishedNotificationCopy('IELTS Intensive', 60);
  assert.equal(notif60.title, 'Dars yakunlandi: IELTS Intensive (60 daqiqa)');
});

test('markStudentsAttendance marks batch present + excused/absent and automatically emits reception_alerts', async () => {
  const groups: ChatToolGroupRow[] = [
    {
      group_id: '11111111-1111-4111-8111-111111111111',
      group_code: 'BIS 3:30 5:00',
      level: 'Elementary',
      schedule_type: 'Toq',
      lesson_start_time: '15:30',
      room_number: '1-xona',
    },
    {
      group_id: '22222222-2222-4222-8222-222222222222',
      group_code: 'IELTS-7',
      level: 'B2',
      schedule_type: 'Har kuni',
      lesson_start_time: '18:00',
      room_number: '3-xona',
    },
  ];

  const students: ChatToolStudentRow[] = [
    {
      student_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      full_name: 'Ali Valiyev',
      group_id: groups[0].group_id,
      group_code: groups[0].group_code,
    },
    {
      student_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      full_name: 'Vali Karimov',
      group_id: groups[0].group_id,
      group_code: groups[0].group_code,
    },
    {
      student_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
      full_name: 'Madina Sobirova',
      group_id: groups[0].group_id,
      group_code: groups[0].group_code,
    },
    {
      student_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      full_name: 'Sarvar Toshmatov',
      group_id: groups[0].group_id,
      group_code: groups[0].group_code,
    },
  ];

  const savedAttendance: Array<{ studentId: string; status: string; reason: string }> = [];
  const savedReceptionAlerts: Array<{ alert: ReceptionAlertRecord; teacherName: string }> = [];

  const result = await markStudentsAttendance(
    {
      teacherId: '99999999-9999-4999-8999-999999999999',
      teacherName: 'Xalilulloh Xojimatov',
      groupQuery: 'BIS 3:30',
      date: '2026-12-01',
      records: [
        { student_name: 'Ali', status: 'present' },
        { student_name: 'Vali', status: 'present' },
        { student_name: 'Madina', status: 'present' },
        { student_name: 'Sarvar', status: 'excused', reason: 'Kasal' },
      ],
    },
    {
      loadTeacherGroups: async () => groups,
      loadGroupStudents: async () => students,
      upsertAttendanceRow: async (p) => {
        savedAttendance.push({ studentId: p.studentId, status: p.status, reason: p.reason });
        return true;
      },
      persistReceptionAlert: async (alert, teacherName) => {
        savedReceptionAlerts.push({ alert, teacherName });
        return true;
      },
    }
  );

  assert.equal(result.ok, true);
  assert.equal(result.groupName, 'BIS 3:30 5:00');
  assert.equal(result.marked.length, 4);
  assert.equal(savedAttendance.length, 4);

  // Only excused/absent triggers reception_alerts (3 present students MUST NOT spam Reception)
  assert.equal(result.receptionAlertsCreated.length, 1);
  assert.equal(savedReceptionAlerts.length, 1);
  assert.equal(savedReceptionAlerts[0].alert.student_name, 'Sarvar Toshmatov');
  assert.equal(savedReceptionAlerts[0].alert.attendance_status, 'excused');
  assert.equal(savedReceptionAlerts[0].alert.reason, 'Kasal');
  assert.equal(savedReceptionAlerts[0].teacherName, 'Xalilulloh Xojimatov');

  // Action card summary carries exact counts + Reception notification count
  assert.equal(result.actionCard.presentCount, 3);
  assert.equal(result.actionCard.excusedCount, 1);
  assert.equal(result.actionCard.absentCount, 0);
  assert.equal(result.actionCard.receptionNotifiedCount, 1);
  assert.match(result.actionCard.detail, /3 ta o‘quvchi Keldi/);
  assert.match(result.actionCard.detail, /1 ta Sababli/);
  assert.match(result.actionCard.detail, /Reception xabardor qilindi/);

  const copy = buildReceptionAlertCopy({
    studentName: 'Sarvar Toshmatov',
    groupName: 'BIS 3:30 5:00',
    status: 'excused',
    reason: 'Kasal',
    teacherName: 'Xalilulloh Xojimatov',
    lessonDate: '2026-12-01',
  });
  assert.equal(copy.title, 'Sababli kelmadi: Sarvar Toshmatov (BIS 3:30 5:00)');
  assert.match(copy.body, /Kasal/);
});

test('fuzzyMatchGroup, fuzzyMatchStudent, pageRange parsing, and [Kitob nomi, X-bet] formatting work accurately', () => {
  const groups: ChatToolGroupRow[] = [
    { group_id: 'g1', group_code: 'BIS 3:30 5:00', lesson_start_time: '15:30' },
    { group_id: 'g2', group_code: 'Pre-Inter Morning', lesson_start_time: '09:00' },
  ];
  assert.equal(fuzzyMatchGroup('3:30', groups)?.group_id, 'g1');
  assert.equal(fuzzyMatchGroup('morning', groups)?.group_id, 'g2');

  const students: ChatToolStudentRow[] = [
    { student_id: 's1', full_name: 'Dilshod Rahimov', group_id: 'g1', group_code: 'BIS 3:30 5:00' },
    { student_id: 's2', full_name: 'Nigora Alimova', group_id: 'g2', group_code: 'Pre-Inter Morning' },
  ];
  assert.equal(fuzzyMatchStudent('Dilshod', students, 'g1')?.student_id, 's1');
  assert.equal(fuzzyMatchStudent('Nonexistent Person', students, 'g1'), null);

  assert.deepEqual(parsePageRangeFilter('20-26'), { start: 20, end: 26 });
  assert.deepEqual(parsePageRangeFilter('14-bet'), { start: 14, end: 14 });
  assert.equal(formatBookCitation('Solutions Pre-Intermediate', 24, 3), '[Solutions Pre-Intermediate, 24-bet]');
});

test('Global tool schemas, XML JSON-array tool_call parser, and zero-leak sanitizer work cleanly', () => {
  const toolNames = new Set(getBisToolDefinitions().map((t) => t.function.name));
  assert.ok(toolNames.has('search_all_books_rag'));
  assert.ok(toolNames.has('mark_students_attendance'));

  const xmlMsg = {
    content:
      '<tool_call><function=mark_students_attendance><parameter=group_query>BIS 3:30</parameter><parameter=records>[{"student_name":"Sarvar","status":"excused","reason":"Kasal"}]</parameter></function></tool_call>',
  };
  const parsed = parseToolCallsFromMessage(xmlMsg);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'mark_students_attendance');
  assert.equal(parsed[0].arguments.group_query, 'BIS 3:30');
  assert.ok(Array.isArray(parsed[0].arguments.records));
  assert.equal(parsed[0].arguments.records[0].student_name, 'Sarvar');
  assert.equal(parsed[0].arguments.records[0].status, 'excused');

  const leaked =
    '<tool_call><function=search_all_books_rag><parameter=query>Present Perfect</parameter></function></tool_call> ' +
    'Present Perfect mavzusi [English File B1, 18-bet] sahifasida berilgan.';
  const clean = sanitizeUzbekAiReply(leaked);
  assert.ok(!clean.includes('<tool_call>'));
  assert.ok(!clean.includes('search_all_books_rag'));
  assert.ok(clean.includes('[English File B1, 18-bet]'));
});
