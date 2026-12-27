import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBusinessSlaDueAt } from './migrationAndTelephonyRoutes.ts';
import { computeDebtAgingBucket, computeStaffKpiBreakdown } from './financeOpsRoutes.ts';
import { nextRoleDisplayCode, resolveRoleRedirectPath, matchesLoginPortal } from './supabaseFallback.ts';
import { validateLeadStageTransition } from './leadStateMachine.ts';
import { generateCenterScopedId, gradePlacementSubmission } from './centersAndTestsRoutes.ts';
import { evaluateStudentBadgeCriteria } from './parentChatAndBadgesRoutes.ts';

test('Business-hours SLA defers overnight leads (23:30 Tashkent) to next morning 08:45', () => {
  // 23:30 Tashkent (+05:00) on 2026-12-23
  const nightLead = new Date('2026-12-23T23:30:00+05:00');
  const dueIso = computeBusinessSlaDueAt(nightLead, 15, '08:30', '21:00');
  assert.equal(dueIso, new Date('2026-12-24T08:45:00+05:00').toISOString());

  // Daytime lead at 14:00 Tashkent -> due 14:15 same day
  const dayLead = new Date('2026-12-23T14:00:00+05:00');
  assert.equal(
    computeBusinessSlaDueAt(dayLead, 15, '08:30', '21:00'),
    new Date('2026-12-23T14:15:00+05:00').toISOString()
  );
});

test('Debt aging buckets classify current, overdue, doubtful, and bad accurately', () => {
  assert.equal(computeDebtAgingBucket('2026-12-25', '2026-12-23'), 'current');
  assert.equal(computeDebtAgingBucket('2026-12-10', '2026-12-23'), 'overdue');
  assert.equal(computeDebtAgingBucket('2026-11-10', '2026-12-23'), 'doubtful');
  assert.equal(computeDebtAgingBucket('2026-09-15', '2026-12-23'), 'bad');
});

test('CloudoEDU-grade staff payroll computes fixed + lead KPI + payment KPI + bonus - fine - payouts', () => {
  const staffUid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const stuUid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const breakdown = computeStaffKpiBreakdown({
    profile: { id: 'p1', user_id: staffUid, full_name: 'Madina Karimova', position_title: 'Admin', branch_name: 'Chilonzor', fixed_salary_som: 4_000_000, is_active: true },
    billingMonth: '2026-12',
    settings: { leadKpiPct: 10, paymentKpiPct: 1, cutoffDay: 7 },
    leads: [{ id: 'l1', created_by_user_id: staffUid, converted_student_id: stuUid }],
    payments: [
      { payment_id: 'pay1', student_id: stuUid, recorded_by_user_id: staffUid, paid_amount_som: 500_000, paid_at: '2026-12-05T10:00:00Z', payment_status: 'paid' },
      { payment_id: 'pay2', student_id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', recorded_by_user_id: staffUid, paid_amount_som: 1_000_000, paid_at: '2026-12-12T10:00:00Z', payment_status: 'paid' },
    ],
    adjustments: [
      { id: 'a1', staff_profile_id: 'p1', billing_month: '2026-12', adj_type: 'bonus', amount_som: 300_000, reason: 'Reja bajarildi' },
      { id: 'a2', staff_profile_id: 'p1', billing_month: '2026-12', adj_type: 'fine', amount_som: 100_000, reason: 'Kechikish' },
    ],
    payouts: [
      { id: 'po1', staff_profile_id: 'p1', billing_month: '2026-12', amount_som: 1_500_000, status: 'active', payout_date: '2026-12-15' },
      { id: 'po2', staff_profile_id: 'p1', billing_month: '2026-12', amount_som: 500_000, status: 'cancelled', cancel_reason: 'Xato summa', payout_date: '2026-12-16' },
    ],
  });
  // Lead KPI = 10% of 500k = 50k; Payment KPI = 1% of 500k (<=7th; 12th excluded!) = 5k
  assert.equal(breakdown.leadKpiSom, 50_000);
  assert.equal(breakdown.paymentKpiSom, 5_000);
  assert.equal(breakdown.totalEarnedSom, 4_255_000);
  assert.equal(breakdown.paidSom, 1_500_000);
  assert.equal(breakdown.remainingSom, 2_755_000);

  // Loginless staff receives fixed salary only
  const guard = computeStaffKpiBreakdown({
    profile: { id: 'p2', user_id: null, full_name: 'Oybek Qosimov', position_title: 'Qorovul', branch_name: 'Asosiy', fixed_salary_som: 2_500_000, is_active: true },
    billingMonth: '2026-12',
    settings: { leadKpiPct: 10, paymentKpiPct: 1, cutoffDay: 7 },
    leads: [{ id: 'l1', created_by_user_id: null, converted_student_id: stuUid }],
    payments: [],
    adjustments: [],
    payouts: [],
  });
  assert.equal(guard.hasLogin, false);
  assert.equal(guard.leadKpiSom, 0);
  assert.equal(guard.paymentKpiSom, 0);
  assert.equal(guard.totalEarnedSom, 2_500_000);
});

test('Parent role generates non-sequential P-XXXXXX ID, routes to /parent/home, and isolates login portal', () => {
  assert.match(nextRoleDisplayCode('parent', [], 0), /^P-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
  assert.equal(resolveRoleRedirectPath('parent'), '/parent/home');
  assert.equal(matchesLoginPortal('parent', 'parent'), true);
  assert.equal(matchesLoginPortal('student', 'parent'), false);
  assert.equal(matchesLoginPortal('parent', 'staff'), false);
});

test('Lead state machine blocks arbitrary stage jumps and requires lost_reason', () => {
  assert.equal(validateLeadStageTransition({ from: 'new', to: 'enrolled' }).ok, false);
  assert.equal(validateLeadStageTransition({ from: 'new', to: 'trial_attended' }).ok, false);
  assert.equal(validateLeadStageTransition({ from: 'new', to: 'contacted' }).ok, true);
  assert.equal(validateLeadStageTransition({ from: 'new', to: 'lost', lostReason: '' }).ok, false);
  assert.equal(validateLeadStageTransition({ from: 'new', to: 'lost', lostReason: 'Narxi qimmat' }).ok, true);
  assert.equal(validateLeadStageTransition({ from: 'contacted', to: 'trial_booked' }).ok, true);
  assert.equal(validateLeadStageTransition({ from: 'trial_booked', to: 'trial_attended' }).ok, true);
  assert.equal(validateLeadStageTransition({ from: 'enrolled', to: 'new' }).ok, false);
  assert.equal(validateLeadStageTransition({ from: 'lost', to: 'contacted' }).ok, true);
});

test('Center-scoped IDs and placement test grading work deterministically', () => {
  const id = generateCenterScopedId('BIS', []);
  assert.match(id, /^BIS-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
  assert.notEqual(id, generateCenterScopedId('BIS', [id]));

  const res = gradePlacementSubmission(
    [
      { prompt: 'Q1', options: ['a', 'b'], correctIndex: 1 },
      { prompt: 'Q2', options: ['x', 'y'], correctIndex: 0 },
    ],
    [1, 1],
    60
  );
  assert.equal(res.scorePct, 50);
  assert.equal(res.passed, false);
  assert.equal(
    gradePlacementSubmission(
      [{ prompt: 'Q1', options: ['a', 'b'], correctIndex: 1 }],
      [1],
      60
    ).passed,
    true
  );
});

test('Merit-based Galochka badge evaluator enforces strict real DB criteria', () => {
  // Never passes with 0 marked lessons or null attendance/score
  const empty = evaluateStudentBadgeCriteria({
    markedLessons: 0,
    attendancePct: null,
    avgScorePct: null,
    debtSom: 0,
  });
  assert.equal(empty.meetsCriteria, false);
  assert.equal(empty.checks.find((c) => c.key === 'attendance')?.actual, "Ma'lumot yo'q");

  // Fails if fewer than 3 lessons even with perfect metrics
  assert.equal(
    evaluateStudentBadgeCriteria({
      markedLessons: 2,
      attendancePct: 100,
      avgScorePct: 95,
      debtSom: 0,
    }).meetsCriteria,
    false
  );

  // Fails if student has any unpaid debt
  assert.equal(
    evaluateStudentBadgeCriteria({
      markedLessons: 6,
      attendancePct: 95,
      avgScorePct: 92,
      debtSom: 250000,
    }).meetsCriteria,
    false
  );

  // Fails if attendance < 90% or score < 85%
  assert.equal(
    evaluateStudentBadgeCriteria({
      markedLessons: 6,
      attendancePct: 88,
      avgScorePct: 90,
      debtSom: 0,
    }).meetsCriteria,
    false
  );
  assert.equal(
    evaluateStudentBadgeCriteria({
      markedLessons: 6,
      attendancePct: 92,
      avgScorePct: 84,
      debtSom: 0,
    }).meetsCriteria,
    false
  );

  // Passes ONLY when all 4 criteria are genuinely met
  const pass = evaluateStudentBadgeCriteria({
    markedLessons: 5,
    attendancePct: 90,
    avgScorePct: 85,
    debtSom: 0,
  });
  assert.equal(pass.meetsCriteria, true);
  assert.equal(pass.checks.every((c) => c.passed), true);
});

