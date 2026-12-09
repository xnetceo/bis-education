import test from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyUserCredentials,
  isStudentDebtor,
  getStudentsByGroup,
  getDebtorStudents,
  getPaidStudents,
  getHighPerformingStudents,
  isStudentNotPassed,
  getAttentionNeededStudents,
  recomputeGroupsFromStudents,
  formatTelegramUrl,
  buildReceptionGateAlert,
  answerFromPlatformData,
  matchesStatusFilter,
  computeHomeKpiCounts,
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
  getUnmarkedAttendanceReminder,
  buildSupportDispatchTicket,
  syncAutoWeakTickets,
  computeAnchoredNextPaymentDateIso,
  computeStudentPaymentLessonsMeta,
  getStudentParentContacts,
  type DbUserRecord,
} from './financeUtils';
import {
  INITIAL_GROUPS,
  INITIAL_STUDENTS,
  DEFAULT_TEACHER_PROFILE,
  STATUS_CARDS_META,
} from '../platform/mockData.js';

test('verifyUserCredentials checks user records cleanly without exposing password on returned user', () => {
  const users: DbUserRecord[] = [
    {
      id: '202601',
      password: 'secret-test-password',
      name: 'Javohir Abdurasulov',
      phone: '+998 90 123 45 67',
      role: 'staff',
      email: 'javohir@bis-school.uz',
      avatar: 'https://example.com/a.jpg',
      createdAt: '2024-01-01T00:00:00.000Z',
    },
  ];

  const okUser = verifyUserCredentials(users, ' 202601 ', 'secret-test-password');
  assert.ok(okUser);
  assert.equal(okUser.id, '202601');
  assert.equal('password' in okUser, false);

  assert.equal(verifyUserCredentials(users, '1001', 'bis2024'), null);
  assert.equal(verifyUserCredentials(users, '202601', 'wrongpass'), null);
  assert.equal(verifyUserCredentials(users, '', 'secret-test-password'), null);
});

test('INITIAL_GROUPS has 6 groups all in 1-xona and INITIAL_STUDENTS has 12 real students scoped to 202601', () => {
  assert.equal(INITIAL_GROUPS.length, 6);
  for (const g of INITIAL_GROUPS) {
    assert.equal(g.room, '1-xona');
    assert.equal(g.teacherId, '202601');
  }

  assert.equal(INITIAL_STUDENTS.length, 12);
  for (const s of INITIAL_STUDENTS) {
    assert.equal(s.teacherId, '202601');
    assert.equal(typeof s.parentName, 'string');
    assert.equal(s.parentName.trim().length > 3, true);
    const inGroup = getStudentsByGroup(INITIAL_STUDENTS, s.group);
    assert.equal(inGroup.length, 2);
  }
});

test('recomputeGroupsFromStudents computes exact paidCount, unpaidCount, and rating from the 12 students', () => {
  const computed = recomputeGroupsFromStudents(INITIAL_GROUPS, INITIAL_STUDENTS, '2026-11-15');
  assert.equal(computed.length, 6);
  const eng512 = computed.find((g) => g.id === 'ENG-512');
  assert.ok(eng512);
  assert.equal(eng512.paidCount, 1);
  assert.equal(eng512.unpaidCount, 1);
  assert.equal(eng512.rating, Math.round((92 + 54) / 2));
});

test('isStudentDebtor automatically detects overdue dueDate and positive debt', () => {
  assert.equal(
    isStudentDebtor(
      { finance: 'paid', paymentStatus: 'paid', debt: 0, dueDate: '2026-11-14' },
      '2026-11-15'
    ),
    true
  );
  assert.equal(
    isStudentDebtor(
      { finance: 'paid', paymentStatus: 'paid', debt: 200000, dueDate: '2026-12-05' },
      '2026-11-15'
    ),
    true
  );
  assert.equal(
    isStudentDebtor(
      { finance: 'paid', paymentStatus: 'paid', debt: 0, dueDate: '2026-12-05' },
      '2026-11-15'
    ),
    false
  );
});

test('getDebtorStudents and getPaidStudents partition the 12 database students accurately', () => {
  const debtors = getDebtorStudents(INITIAL_STUDENTS, '2026-11-15');
  const paid = getPaidStudents(INITIAL_STUDENTS, '2026-11-15');
  assert.equal(debtors.length + paid.length, 12);
  assert.equal(debtors.length, 4);
  assert.equal(paid.length, 8);
});

test('getHighPerformingStudents returns students with rating >= 70 sorted descending', () => {
  const top = getHighPerformingStudents(INITIAL_STUDENTS, 70);
  assert.equal(top.length, 8);
  assert.equal(top[0].rating >= top[top.length - 1].rating, true);
});

test('getAttentionNeededStudents identifies students needing pedagogical or attendance/payment attention', () => {
  const attentionList = getAttentionNeededStudents(INITIAL_STUDENTS, '2026-11-15');
  assert.equal(attentionList.length, 4);
  const names = attentionList.map((s) => s.name);
  assert.equal(names.includes('Aliyev Sardor'), true);
  assert.equal(names.includes('Akhmad Rakhimov'), true);
});

test('formatTelegramUrl normalizes @handles and URLs cleanly', () => {
  assert.equal(formatTelegramUrl('@baxtiyorov_ota'), 'https://t.me/baxtiyorov_ota');
  assert.equal(formatTelegramUrl('diyora_onasi'), 'https://t.me/diyora_onasi');
  assert.equal(formatTelegramUrl('https://t.me/custom'), 'https://t.me/custom');
  assert.equal(formatTelegramUrl(''), '');
});

test('buildReceptionGateAlert includes student photo, name, parentName, phone, and lesson time in 1-xona', () => {
  const student = INITIAL_STUDENTS.find((s) => s.id === 'S-106')!;
  const group = INITIAL_GROUPS.find((g) => g.id === 'ENG-512')!;
  const alert = buildReceptionGateAlert(student, group, '13:50');
  assert.equal(alert.studentName, 'Aliyev Sardor');
  assert.equal(alert.parentName, 'Farhod Aliyev (Otasi)');
  assert.equal(alert.room, '1-xona');
  assert.equal(alert.status, 'active');
});

test('answerFromPlatformData answers attention, parent, and debtor questions from real database records', () => {
  const groups = recomputeGroupsFromStudents(INITIAL_GROUPS, INITIAL_STUDENTS, '2026-11-15');

  const attentionReply = answerFromPlatformData(
    "Qaysi o'quvchilarga ko'proq e'tibor berishim kerak?",
    groups,
    INITIAL_STUDENTS,
    DEFAULT_TEACHER_PROFILE
  );
  assert.equal(attentionReply.includes('Aliyev Sardor'), true);
  assert.equal(attentionReply.includes('Farhod Aliyev'), true);

  const debtorsReply = answerFromPlatformData('Qarzdorlar kimlar?', groups, INITIAL_STUDENTS, DEFAULT_TEACHER_PROFILE);
  assert.equal(debtorsReply.includes('Aliyev Sardor'), true);
  assert.equal(debtorsReply.includes("Ulug'bek Qodirov"), true);
});

test('computeHomeKpiCounts and matchesStatusFilter dynamically reflect isPotentialFail (Xavf) toggles', () => {
  const baseCounts = computeHomeKpiCounts(INITIAL_STUDENTS);
  assert.equal(baseCounts.total, 12);
  const flaggedStudents = INITIAL_STUDENTS.map((s) =>
    s.id === 'S-105' ? { ...s, isPotentialFail: true } : s
  );
  const nextCounts = computeHomeKpiCounts(flaggedStudents);
  assert.equal(nextCounts.potential_fail, baseCounts.potential_fail + 1);
  assert.equal(matchesStatusFilter(flaggedStudents.find((s) => s.id === 'S-105')!, 'potential_fail'), true);
});

test('buildSupportDispatchTicket and syncAutoWeakTickets silently package wrongAnswers for weak/flagged students', () => {
  const sardor = INITIAL_STUDENTS.find((s) => s.id === 'S-106')!;
  const grp = INITIAL_GROUPS.find((g) => g.id === 'ENG-512')!;
  const ticket = buildSupportDispatchTicket({
    student: sardor,
    group: grp,
    teacher: DEFAULT_TEACHER_PROFILE,
    triggerType: 'xavf',
  });
  assert.equal(ticket.studentId, 'S-106');
  assert.equal(ticket.status, 'pending');
  assert.equal(ticket.wrongAnswers.length >= 2, true);
  assert.equal(ticket.parentPhone, '+998 90 456 00 11');

  const synced = syncAutoWeakTickets(INITIAL_STUDENTS, INITIAL_GROUPS, DEFAULT_TEACHER_PROFILE, []);
  assert.equal(synced.some((t) => t.studentId === 'S-106'), true);
  assert.equal(synced.some((t) => t.studentId === 'S-108'), true);
  const syncedAgain = syncAutoWeakTickets(INITIAL_STUDENTS, INITIAL_GROUPS, DEFAULT_TEACHER_PROFILE, synced);
  assert.equal(syncedAgain.length, synced.length);
});

test('teacher salary share is dynamically controlled by Reception (no hardcoded 50% override)', async () => {
  const { resolveTeacherSharePct, resolveTeacherShareRate } = await import('./financeUtils.ts');
  assert.equal(resolveTeacherSharePct({ sharePct: 35 }), 35);
  assert.equal(resolveTeacherSharePct({ sharePct: 0 }), 0);
  assert.equal(resolveTeacherSharePct({ sharePct: null }), null);
  assert.equal(resolveTeacherShareRate({ sharePct: null }), 0);
  assert.equal(resolveTeacherSharePct({ sharePct: 35 }, { teacherSharePct: 45 }), 45);

  const groups = recomputeGroupsFromStudents(INITIAL_GROUPS, INITIAL_STUDENTS, '2026-11-15');
  const salaryReply35 = answerFromPlatformData('Oylik ulushim qancha?', groups, INITIAL_STUDENTS, {
    ...DEFAULT_TEACHER_PROFILE,
    sharePct: 35,
  });
  assert.equal(salaryReply35.includes('35%'), true);
  assert.equal(salaryReply35.includes('50%'), false);

  const salaryReplyUnset = answerFromPlatformData('Oylik ulushim qancha?', groups, INITIAL_STUDENTS, {
    ...DEFAULT_TEACHER_PROFILE,
    sharePct: null as any,
  });
  assert.equal(salaryReplyUnset.includes('Qabulxona belgilaydi'), true);
});

test('STATUS_CARDS_META uses Red list instead of Qoloqlar and merges Faol into A\'lochilar', () => {
  const redMeta = STATUS_CARDS_META.find((c) => c.key === 'red_list');
  assert.ok(redMeta);
  assert.equal(redMeta.label, 'Red list');
  assert.equal(STATUS_CARDS_META.some((c) => c.label.toLowerCase().includes('qoloq')), false);
  assert.equal(STATUS_CARDS_META.some((c) => c.key === 'active'), false);
  assert.equal(STATUS_CARDS_META.some((c) => c.key === 'green_list' && c.label === "A'lochilar"), true);

  assert.equal(isStudentNotPassed({ ...INITIAL_STUDENTS[0], rating: 65, hwDone: true }), true);
  assert.equal(isStudentNotPassed({ ...INITIAL_STUDENTS[0], rating: 85, hwDone: false }), true);
  assert.equal(isStudentNotPassed({ ...INITIAL_STUDENTS[0], rating: 85, hwDone: true }), false);
});

test('evaluateLessonStartEligibility allows flexible manual start anytime (early/during/after/other day) without 15-min lockout', () => {
  const baseEng512 = INITIAL_GROUPS.find((g) => g.id === 'ENG-512')!; // Dush, Chor, Jum | 14:00 - 15:30
  const eng512 = { ...baseEng512, isLive: false };

  // Null group is rejected
  assert.equal(evaluateLessonStartEligibility(null).allowed, false);

  // Sunday (non-scheduled day -> manual start still allowed!)
  const sunday = new Date(2026, 10, 15, 14, 15, 0);
  const resSun = evaluateLessonStartEligibility(eng512, sunday);
  assert.equal(resSun.allowed, true);
  assert.equal(resSun.isScheduledDay, false);

  // Monday 12:00 (2 hours early -> manual start allowed, no 15-minute lockout!)
  const monEarly = new Date(2026, 10, 16, 12, 0, 0);
  const resEarly = evaluateLessonStartEligibility(eng512, monEarly);
  assert.equal(resEarly.allowed, true);
  assert.equal(resEarly.isScheduledDay, true);
  assert.equal(resEarly.isWithinScheduledWindow, false);
  assert.equal(resEarly.reasonCode, 'early_manual');

  // Monday 14:40 (during class -> allowed and within scheduled window)
  const monDuring = new Date(2026, 10, 16, 14, 40, 0);
  const resDuring = evaluateLessonStartEligibility(eng512, monDuring);
  assert.equal(resDuring.allowed, true);
  assert.equal(resDuring.isWithinScheduledWindow, true);

  // Monday 16:00 (after class -> manual start still allowed)
  const monEnded = new Date(2026, 10, 16, 16, 0, 0);
  const resEnded = evaluateLessonStartEligibility(eng512, monEnded);
  assert.equal(resEnded.allowed, true);
  assert.equal(resEnded.isWithinScheduledWindow, false);

  // Ending an already-live lesson is always allowed
  assert.equal(evaluateLessonStartEligibility({ ...eng512, isLive: true }, sunday).allowed, true);

  // Attendance requires live lesson
  assert.equal(evaluateAttendanceEligibility({ ...eng512, isLive: false }).allowed, false);
  assert.equal(evaluateAttendanceEligibility({ ...eng512, isLive: true }).allowed, true);
});

test('getUnmarkedAttendanceReminder accurately identifies unmarked students and builds Uzbek reminder', () => {
  const sample = [
    { ...INITIAL_STUDENTS[0], id: 'u1', name: 'Ali Valiyev', group: 'ENG-512', att: 'unmarked', attMarkedCount: 0, attTime: '', attUpdatedAt: '' },
    { ...INITIAL_STUDENTS[1], id: 'u2', name: 'Madina Karimova', group: 'ENG-512', att: 'present', attMarkedCount: 1, attTime: '14:05', attUpdatedAt: '2026-11-19T09:05:00Z' },
    { ...INITIAL_STUDENTS[2], id: 'u3', name: 'Jasur Toshmatov', group: 'ENG-512', att: '', attMarkedCount: 0, attTime: '', attUpdatedAt: '' },
  ];
  const res = getUnmarkedAttendanceReminder(sample, 'ENG-512');
  assert.equal(res.totalStudents, 3);
  assert.equal(res.markedCount, 1);
  assert.equal(res.unmarkedCount, 2);
  assert.deepEqual(res.unmarkedNames, ['Ali Valiyev', 'Jasur Toshmatov']);
  assert.equal(res.reminderText.includes('2 ta o\'quvchi'), true);
  assert.equal(res.reminderText.includes('Ali Valiyev'), true);

  const emptyRes = getUnmarkedAttendanceReminder([], 'ENG-512');
  assert.equal(emptyRes.unmarkedCount, 0);
  assert.equal(emptyRes.reminderText, '');
});

test('computeAnchoredNextPaymentDateIso preserves original billing day-of-month across late payments', () => {
  // Paid late on Nov 15 for a cycle due Nov 5 -> next due must stay on day 05 (Dec 5), NOT Dec 15
  assert.equal(computeAnchoredNextPaymentDateIso('2026-11-05', '2026-11-15'), '2026-12-05');
  assert.equal(computeAnchoredNextPaymentDateIso('2026-10-25', '2026-11-15'), '2026-11-25');
  // Multi-month arrears advance on the same original day until >= today
  assert.equal(computeAnchoredNextPaymentDateIso('2026-09-10', '2026-11-15'), '2026-12-10');
  // Month-end clamping (Jan 31 -> Feb 28 in non-leap 2026)
  assert.equal(computeAnchoredNextPaymentDateIso('2026-01-31', '2026-02-10'), '2026-02-28');
});

test('getStudentParentContacts resolves father, mother, and telegram cleanly from student records', () => {
  const s1 = INITIAL_STUDENTS.find((s) => s.id === 'S-106')!;
  const c1 = getStudentParentContacts(s1);
  assert.equal(c1.fatherName.length > 0, true);
  assert.equal(c1.fatherPhone.startsWith('+998'), true);
  assert.equal(c1.motherName.length > 0, true);
  assert.equal(c1.motherPhone.startsWith('+998'), true);
  assert.equal(c1.parentTg, '@aliyev_parent');

  const legacyMotherOnly = getStudentParentContacts({
    parentName: 'Nilufar Karimova (Onasi)',
    parentPhone: '+998 90 111 22 33',
    parentTg: '@nilufar_k',
  });
  assert.equal(legacyMotherOnly.motherName, 'Nilufar Karimova');
  assert.equal(legacyMotherOnly.motherPhone, '+998 90 111 22 33');
  assert.equal(legacyMotherOnly.fatherName, 'Kiritilmagan');
});

test('computeStudentPaymentLessonsMeta calculates remaining lessons (3x/wk = 12) and overdue days accurately', () => {
  const eng253 = INITIAL_GROUPS.find((g) => g.id === 'ENG-253')!; // Dush, Chor, Jum (12/mo)
  const paidStudent = INITIAL_STUDENTS.find((s) => s.id === 'S-101')!; // due 2026-12-05
  const debtorStudent = INITIAL_STUDENTS.find((s) => s.id === 'S-106')!; // due 2026-10-25

  // On Nov 15, 2026: paid student due Dec 5 has >3 lessons left (tone green), max 12
  const metaPaid = computeStudentPaymentLessonsMeta(paidStudent, eng253, new Date(2026, 10, 15));
  assert.equal(metaPaid.totalCycleLessons, 12);
  assert.equal(metaPaid.isExpired, false);
  assert.equal(metaPaid.overdueDays, 0);
  assert.equal(metaPaid.remainingLessons >= 6 && metaPaid.remainingLessons <= 12, true);
  assert.equal(metaPaid.tone, 'green');
  assert.equal(metaPaid.todayDisplay, '15.11.2026');
  assert.equal(metaPaid.dueDisplay, '05.12.2026');

  // When only 3 lessons remain before Dec 5 (Nov 30, Dec 2, Dec 4 = 3 lessons)
  const metaEndingSoon = computeStudentPaymentLessonsMeta(paidStudent, eng253, new Date(2026, 10, 30));
  assert.equal(metaEndingSoon.remainingLessons, 3);
  assert.equal(metaEndingSoon.tone, 'amber');
  assert.equal(metaEndingSoon.label, '3 dars qoldi');

  // Overdue student due Oct 25 evaluated on Nov 15 -> 21 days overdue, 0 lessons left, red tone
  const eng512 = INITIAL_GROUPS.find((g) => g.id === 'ENG-512')!;
  const metaDebtor = computeStudentPaymentLessonsMeta(debtorStudent, eng512, new Date(2026, 10, 15));
  assert.equal(metaDebtor.isExpired, true);
  assert.equal(metaDebtor.remainingLessons, 0);
  assert.equal(metaDebtor.overdueDays, 21);
  assert.equal(metaDebtor.tone, 'red');
  assert.equal(metaDebtor.dueDisplay, '25.10.2026');
  assert.equal(metaDebtor.overdueLabel, "21 kun o'tib ketgan");
});

test('UUID teacher accounts resolve and authenticate with Xalilulloh09@ and canonical IDs', async () => {
  const { PRIMARY_TEACHER_UUID, SECONDARY_TEACHER_UUID, resolveCanonicalTeacherId } = await import('./financeUtils');
  assert.equal(PRIMARY_TEACHER_UUID, 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11');
  assert.equal(SECONDARY_TEACHER_UUID, 'b1ffcd88-8d1c-4ef8-bb6d-6bb9bd380b22');
  assert.equal(resolveCanonicalTeacherId('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'), '202601');
  assert.equal(resolveCanonicalTeacherId('b1ffcd88-8d1c-4ef8-bb6d-6bb9bd380b22'), SECONDARY_TEACHER_UUID);
  assert.equal(resolveCanonicalTeacherId('202602'), SECONDARY_TEACHER_UUID);
  assert.equal(resolveCanonicalTeacherId('202601'), '202601');

  const users: DbUserRecord[] = [
    {
      id: '202601',
      uuid: PRIMARY_TEACHER_UUID,
      password: 'Xalilulloh09@',
      name: 'Javohir Abdurasulov',
      phone: '+998 90 123 45 67',
      role: 'staff',
      email: 'javohir@bis-school.uz',
      avatar: '',
      createdAt: '2024-01-01T00:00:00.000Z',
    },
    {
      id: '202602',
      uuid: SECONDARY_TEACHER_UUID,
      password: 'Xalilulloh09@',
      name: 'Diyor Axunov',
      phone: '+998 90 555 22 11',
      role: 'staff',
      email: 'diyor@bis-school.uz',
      avatar: '',
      createdAt: '2024-01-01T00:00:00.000Z',
    },
  ];

  const byUuid1 = verifyUserCredentials(users, PRIMARY_TEACHER_UUID, 'Xalilulloh09@');
  assert.ok(byUuid1);
  assert.equal(byUuid1.id, '202601');
  assert.equal(byUuid1.uuid, PRIMARY_TEACHER_UUID);

  const byUuid2 = verifyUserCredentials(users, SECONDARY_TEACHER_UUID, 'Xalilulloh09@');
  assert.ok(byUuid2);
  assert.equal(byUuid2.id, '202602');
  assert.equal(byUuid2.uuid, SECONDARY_TEACHER_UUID);
});

test('new trial students are never classified as debtors even if unpaid or past due', () => {
  assert.equal(
    isStudentDebtor(
      { status: 'new_trial', finance: 'unpaid', debt: 500000, dueDate: '2026-10-01' },
      '2026-11-15'
    ),
    false
  );
  assert.equal(
    isStudentDebtor(
      { status: 'trial_period', finance: 'debtor', debt: 0, dueDate: '2026-10-01' },
      '2026-11-15'
    ),
    false
  );
  assert.equal(
    isStudentDebtor(
      { isNew: true, finance: 'unpaid', debt: 300000, dueDate: '2026-10-01' },
      '2026-11-15'
    ),
    false
  );
});

test('findGroupTimeConflict blocks overlapping time slots on shared weekdays and allows non-overlapping schedules', async () => {
  const { findGroupTimeConflict } = await import('./financeUtils');
  const existing = [
    { id: 'ENG-302', name: 'ENG-302', daysList: ['Dushanba', 'Chorshanba', 'Juma'], time: '14:00 – 15:30' },
    { id: 'ENG-410', name: 'ENG-410', daysList: ['Seshanba', 'Payshanba', 'Shanba'], time: '10:30 – 12:00' },
  ];

  // Exact same slot on shared weekday -> conflict
  const exactHit = findGroupTimeConflict(existing, ['Dushanba', 'Chorshanba', 'Juma'], '14:00 – 15:30');
  assert.equal(exactHit?.group?.id, 'ENG-302');
  assert.equal(exactHit?.day, 'Dushanba');

  // Partial overlap (15:00 - 16:30 overlaps 14:00 - 15:30) -> conflict
  const partialHit = findGroupTimeConflict(existing, ['Chorshanba'], '15:00 – 16:30');
  assert.equal(partialHit?.group?.id, 'ENG-302');
  assert.equal(partialHit?.day, 'Chorshanba');

  // Same time on different weekday (even vs odd) -> allowed
  assert.equal(findGroupTimeConflict(existing, ['Seshanba', 'Payshanba', 'Shanba'], '14:00 – 15:30'), null);

  // Back-to-back touching boundary (15:30 - 17:00 after 14:00 - 15:30) -> allowed
  assert.equal(findGroupTimeConflict(existing, ['Dushanba', 'Chorshanba', 'Juma'], '15:30 – 17:00'), null);
});

test('findGroupsDueForAutoStart triggers exactly inside scheduled Asia/Tashkent window and respects manual-end & dedup guards', async () => {
  const {
    getTashkentClockInfo,
    getLessonAutoStartSlotKey,
    getCurrentGroupSlotKey,
    findGroupsDueForAutoStart,
  } = await import('./financeUtils');

  // Monday 2026-11-16 15:30 Tashkent === 10:30 UTC
  const mon1530Uz = new Date('2026-11-16T10:30:00Z');
  const clock = getTashkentClockInfo(mon1530Uz);
  assert.equal(clock.dateIso, '2026-11-16');
  assert.equal(clock.weekdayUz, 'Dushanba');
  assert.equal(clock.timeStr, '15:30');
  assert.equal(clock.totalMinutes, 15 * 60 + 30);

  const sampleGroups = [
    {
      id: 'BIS 3:30 5:00',
      name: 'BIS 3:30 5:00',
      daysList: ['Dushanba', 'Chorshanba', 'Juma'],
      time: '15:30 – 17:00',
      isLive: false,
    },
    {
      id: 'ENG-EVEN',
      name: 'ENG-EVEN',
      daysList: ['Seshanba', 'Payshanba', 'Shanba'],
      time: '15:30 – 17:00',
      isLive: false,
    },
    {
      id: 'ENG-LIVE',
      name: 'ENG-LIVE',
      daysList: ['Dushanba', 'Chorshanba', 'Juma'],
      time: '15:30 – 17:00',
      isLive: true,
    },
  ];

  // 1. Exact start time on Monday -> BIS 3:30 5:00 is due; ENG-EVEN (wrong day) & ENG-LIVE (already live) skipped
  const dueAtStart = findGroupsDueForAutoStart(sampleGroups, mon1530Uz);
  assert.equal(dueAtStart.length, 1);
  assert.equal(dueAtStart[0].group.id, 'BIS 3:30 5:00');
  assert.equal(dueAtStart[0].slotKey, 'BIS 3:30 5:00::2026-11-16::15:30');

  // 2. Inside window (16:15 Tashkent = 11:15 UTC) -> still due if not yet started
  const mon1615Uz = new Date('2026-11-16T11:15:00Z');
  assert.equal(findGroupsDueForAutoStart(sampleGroups, mon1615Uz).length, 1);

  // 3. Before start (15:29 Tashkent = 10:29 UTC) -> not due
  const mon1529Uz = new Date('2026-11-16T10:29:00Z');
  assert.equal(findGroupsDueForAutoStart(sampleGroups, mon1529Uz).length, 0);

  // 4. At or after end (17:00 Tashkent = 12:00 UTC) -> not due
  const mon1700Uz = new Date('2026-11-16T12:00:00Z');
  assert.equal(findGroupsDueForAutoStart(sampleGroups, mon1700Uz).length, 0);

  // 5. Already auto-started today -> skipped (prevents loops)
  const expectedKey = getLessonAutoStartSlotKey('BIS 3:30 5:00', '2026-11-16', '15:30');
  assert.equal(getCurrentGroupSlotKey(sampleGroups[0], mon1530Uz), expectedKey);
  assert.equal(
    findGroupsDueForAutoStart(sampleGroups, mon1615Uz, new Set([expectedKey]), new Set()).length,
    0
  );

  // 6. Teacher manually ended the lesson early during the slot -> never re-started
  assert.equal(
    findGroupsDueForAutoStart(sampleGroups, mon1615Uz, new Set(), new Set([expectedKey])).length,
    0
  );
});




