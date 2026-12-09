import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeOverdueDays,
  evaluateStudentRiskFlags,
} from './studentRiskRules';
import {
  computeActualDurationMinutes,
  findGroupsDueForServerAutoStart,
  type ServerAutoStartGroupRow,
} from './liveLessonRoutes';
import {
  filterGroupsByScheduleTab,
  hasGroupStartedOnDate,
  type HomeGroupLike,
} from '../src/features/home/homeScheduleUtils';
import { normalizeAssignment } from '../src/features/homework/homeworkUtils';

test('evaluateStudentRiskFlags flags Nazorat for 2+ unexcused absences in 14d, hw < 60%, rating 60-74%, or manual', () => {
  const byAbsences = evaluateStudentRiskFlags({
    todayDateIso: '2026-12-09',
    rating: 85,
    hwPct: 90,
    hasHomeworkData: true,
    isPaid: true,
    isTrial: false,
    attendanceHistory: [
      { lessonDate: '2026-12-01', attendance: 'absent' },
      { lessonDate: '2026-12-03', attendance: 'present' },
      { lessonDate: '2026-12-05', attendance: 'absent' },
    ],
  });
  assert.equal(byAbsences.isNazorat, true);
  assert.equal(byAbsences.isXavf, false);
  assert.equal(byAbsences.unexcusedAbsencesLast14Days, 2);
  assert.ok(byAbsences.nazoratReasons.length >= 1);

  const byHw = evaluateStudentRiskFlags({
    todayDateIso: '2026-12-09',
    rating: 82,
    hwPct: 50,
    hasHomeworkData: true,
    isPaid: true,
    isTrial: false,
    attendanceHistory: [],
  });
  assert.equal(byHw.isNazorat, true);
  assert.equal(byHw.isXavf, false);

  const byRating = evaluateStudentRiskFlags({
    todayDateIso: '2026-12-09',
    rating: 68,
    hwPct: 80,
    hasHomeworkData: true,
    isPaid: true,
    isTrial: false,
    attendanceHistory: [],
  });
  assert.equal(byRating.isNazorat, true);
  assert.equal(byRating.isXavf, false);

  const byManual = evaluateStudentRiskFlags({
    todayDateIso: '2026-12-09',
    rating: 92,
    hwPct: 100,
    hasHomeworkData: true,
    isPaid: true,
    isTrial: false,
    manualNazorat: true,
    attendanceHistory: [],
  });
  assert.equal(byManual.isNazorat, true);
  assert.equal(byManual.isXavf, false);
});

test('evaluateStudentRiskFlags flags Xavf for 3+ consecutive absences, 5+ days overdue (non-trial), rating < 60%, or manual', () => {
  const byConsecutive = evaluateStudentRiskFlags({
    todayDateIso: '2026-12-09',
    rating: 80,
    hwPct: 80,
    hasHomeworkData: true,
    isPaid: true,
    isTrial: false,
    attendanceHistory: [
      { lessonDate: '2026-12-03', attendance: 'absent' },
      { lessonDate: '2026-12-05', attendance: 'absent' },
      { lessonDate: '2026-12-07', attendance: 'absent' },
    ],
  });
  assert.equal(byConsecutive.isXavf, true);
  assert.equal(byConsecutive.consecutiveAbsences, 3);
  assert.ok(byConsecutive.xavfReasons.length >= 1);

  assert.equal(computeOverdueDays('2026-12-01', '2026-12-09'), 8);

  const byOverdue = evaluateStudentRiskFlags({
    todayDateIso: '2026-12-09',
    rating: 85,
    hwPct: 85,
    hasHomeworkData: true,
    isPaid: false,
    paidUntilIso: '2026-12-02',
    isTrial: false,
    attendanceHistory: [],
  });
  assert.equal(byOverdue.isXavf, true);
  assert.equal(byOverdue.paymentOverdueDays, 7);

  // Trial student must NOT be flagged as Xavf for overdue tuition
  const trialExcluded = evaluateStudentRiskFlags({
    todayDateIso: '2026-12-09',
    rating: 85,
    hwPct: 85,
    hasHomeworkData: true,
    isPaid: false,
    paidUntilIso: '2026-11-20',
    isTrial: true,
    attendanceHistory: [],
  });
  assert.equal(trialExcluded.isXavf, false);

  const byLowRating = evaluateStudentRiskFlags({
    todayDateIso: '2026-12-09',
    rating: 54,
    hwPct: 75,
    hasHomeworkData: true,
    isPaid: true,
    isTrial: false,
    attendanceHistory: [],
  });
  assert.equal(byLowRating.isXavf, true);

  const clean = evaluateStudentRiskFlags({
    todayDateIso: '2026-12-09',
    rating: 91,
    hwPct: 95,
    hasHomeworkData: true,
    isPaid: true,
    isTrial: false,
    paidUntilIso: '2026-12-25',
    attendanceHistory: [{ lessonDate: '2026-12-08', attendance: 'present' }],
  });
  assert.equal(clean.isXavf, false);
  assert.equal(clean.isNazorat, false);
  assert.equal(clean.riskExplanation, "Ko'rsatkichlar me'yorda");
});

test('findGroupsDueForServerAutoStart skips is_active=false and future start_date groups', () => {
  // 2026-12-09 is Wednesday (Chorshanba), 14:05 Tashkent = 09:05 UTC
  const wed1405Ms = Date.parse('2026-12-09T09:05:00.000Z');
  const groups: ServerAutoStartGroupRow[] = [
    {
      group_id: '00000000-0000-0000-0000-000000000001',
      group_code: 'ENG-ACTIVE',
      main_teacher_id: '00000000-0000-0000-0000-0000000000aa',
      schedule_type: 'odd',
      lesson_start_time: '14:00:00',
      lesson_duration_min: 90,
      is_active: true,
      start_date: '2026-12-01',
    },
    {
      group_id: '00000000-0000-0000-0000-000000000002',
      group_code: 'ENG-INACTIVE',
      main_teacher_id: '00000000-0000-0000-0000-0000000000aa',
      schedule_type: 'odd',
      lesson_start_time: '14:00:00',
      lesson_duration_min: 90,
      is_active: false,
      start_date: '2026-12-01',
    },
    {
      group_id: '00000000-0000-0000-0000-000000000003',
      group_code: 'ENG-FUTURE',
      main_teacher_id: '00000000-0000-0000-0000-0000000000aa',
      schedule_type: 'odd',
      lesson_start_time: '14:00:00',
      lesson_duration_min: 90,
      is_active: true,
      start_date: '2026-12-20',
    },
  ];

  const due = findGroupsDueForServerAutoStart(groups, wed1405Ms);
  assert.equal(due.length, 1);
  assert.equal(due[0].groupCode, 'ENG-ACTIVE');
});

test('hasGroupStartedOnDate and filterGroupsByScheduleTab respect group startDate', () => {
  // 2026-12-09 is Wednesday (Chorshanba) in Asia/Tashkent
  const wedNow = new Date('2026-12-09T09:00:00.000Z');
  const startedGroup: HomeGroupLike = {
    id: 'G-STARTED',
    sched: 'odd',
    daysList: ['Dushanba', 'Chorshanba', 'Juma'],
    time: '14:00 – 15:30',
    startDate: '2026-12-01',
  };
  const futureGroup: HomeGroupLike = {
    id: 'G-FUTURE',
    sched: 'odd',
    daysList: ['Dushanba', 'Chorshanba', 'Juma'],
    time: '16:00 – 17:30',
    startDate: '2026-12-15',
  };

  assert.equal(hasGroupStartedOnDate(startedGroup, '2026-12-09'), true);
  assert.equal(hasGroupStartedOnDate(futureGroup, '2026-12-09'), false);

  const todayList = filterGroupsByScheduleTab([startedGroup, futureGroup], 'today', wedNow);
  assert.deepEqual(
    todayList.map((g) => g.id),
    ['G-STARTED']
  );
});

test('computeActualDurationMinutes and normalizeAssignment handle archived duration & assigned_student_ids', () => {
  const dur = computeActualDurationMinutes(
    '2026-12-09T09:00:00.000Z',
    '2026-12-09T10:25:00.000Z'
  );
  assert.equal(dur, 85);

  const hw = normalizeAssignment({
    id: 'hw-auto-1',
    group_id: 'ENG-101',
    title: 'Unit 4 — Avto uyga vazifa',
    unit_label: 'Unit 4',
    assigned_student_ids: ['u1', 'u2', 'u3', 'u4'],
    questions_json: [
      {
        id: 'q1',
        type: 'mcq',
        prompt: 'Choose the right tense',
        options: ['go', 'went', 'gone'],
        correct_answer: 'went',
      },
    ],
  });
  assert.equal(hw.totalStudents, 4);
  assert.equal(hw.questions.length, 1);
  assert.equal(hw.unitLabel, 'Unit 4');
});
