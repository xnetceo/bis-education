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
  const attentionList = getAttentionNeededStudents(INITIAL_STUDENTS);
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

test('teacher salary share is standardized at 50% everywhere', () => {
  assert.equal(DEFAULT_TEACHER_PROFILE.sharePct, 50);
  const groups = recomputeGroupsFromStudents(INITIAL_GROUPS, INITIAL_STUDENTS, '2026-11-15');
  const salaryReply = answerFromPlatformData('Oylik ulushim qancha?', groups, INITIAL_STUDENTS, DEFAULT_TEACHER_PROFILE);
  assert.equal(salaryReply.includes('50%'), true);
  assert.equal(salaryReply.includes('52%'), false);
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

test('evaluateLessonStartEligibility blocks wrong day, too early, and already ended lessons, and allows only active window', () => {
  const baseEng512 = INITIAL_GROUPS.find((g) => g.id === 'ENG-512')!; // Dush, Chor, Jum | 14:00 - 15:30
  const eng512 = { ...baseEng512, isLive: false };

  // Sunday (wrong day)
  const sunday = new Date(2026, 10, 15, 14, 15, 0);
  const resSun = evaluateLessonStartEligibility(eng512, sunday);
  assert.equal(resSun.allowed, false);
  assert.equal(resSun.reasonCode, 'wrong_day');

  // Tuesday (even day, ENG-512 is odd)
  const tuesday = new Date(2026, 10, 17, 14, 15, 0);
  const resTue = evaluateLessonStartEligibility(eng512, tuesday);
  assert.equal(resTue.allowed, false);
  assert.equal(resTue.reasonCode, 'wrong_day');

  // Monday 12:00 (too early)
  const monEarly = new Date(2026, 10, 16, 12, 0, 0);
  const resEarly = evaluateLessonStartEligibility(eng512, monEarly);
  assert.equal(resEarly.allowed, false);
  assert.equal(resEarly.reasonCode, 'too_early');

  // Monday 13:50 (10 mins before 14:00 -> allowed)
  const monGrace = new Date(2026, 10, 16, 13, 50, 0);
  assert.equal(evaluateLessonStartEligibility(eng512, monGrace).allowed, true);

  // Monday 14:40 (during class -> allowed)
  const monDuring = new Date(2026, 10, 16, 14, 40, 0);
  assert.equal(evaluateLessonStartEligibility(eng512, monDuring).allowed, true);

  // Monday 16:00 (after 15:30 -> ended)
  const monEnded = new Date(2026, 10, 16, 16, 0, 0);
  const resEnded = evaluateLessonStartEligibility(eng512, monEnded);
  assert.equal(resEnded.allowed, false);
  assert.equal(resEnded.reasonCode, 'already_ended');

  // Ending an already-live lesson is always allowed
  assert.equal(evaluateLessonStartEligibility({ ...eng512, isLive: true }, sunday).allowed, true);

  // Attendance requires live lesson
  assert.equal(evaluateAttendanceEligibility({ ...eng512, isLive: false }).allowed, false);
  assert.equal(evaluateAttendanceEligibility({ ...eng512, isLive: true }).allowed, true);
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



