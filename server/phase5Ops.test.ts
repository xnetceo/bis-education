import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canRedeemMakeupToken,
  computeBreakEvenStudents,
  evaluateAdaptivePlacement,
  evaluatePaymentGatewaysStatus,
  formatDailyBriefingTelegramText,
  isHolidayDate,
} from './phase5OpsRoutes.ts';

const SAMPLE_GROUPS = [
  { groupId: 'g-a1-open', groupCode: 'A1-01', level: 'A1_beginner', enrolledCount: 6, maxCapacity: 12 },
  { groupId: 'g-a2-open', groupCode: 'A2-01', level: 'A2_elementary', enrolledCount: 8, maxCapacity: 12 },
  { groupId: 'g-b1-open', groupCode: 'B1-01', level: 'B1_pre_intermediate', enrolledCount: 5, maxCapacity: 12 },
  { groupId: 'g-b2-full', groupCode: 'B2-01', level: 'B2_upper_intermediate', enrolledCount: 12, maxCapacity: 12 },
];

test('Adaptive placement 5-path routing covers direct, audio borderline, foundation, seat hold, and waitlist without "Yiqildi"', () => {
  // 1) direct_group — strictly matching recommended level ONLY (never mismatched level!)
  const direct = evaluateAdaptivePlacement({
    grammarPct: 68,
    vocabPct: 66,
    readingPct: 65,
    listeningPct: 64,
    speakingStatus: 'completed_strong',
    openGroups: SAMPLE_GROUPS,
  });
  assert.equal(direct.routePath, 'direct_group');
  assert.equal(direct.recommendedLevel, 'B1_pre_intermediate');
  assert.deepEqual(
    direct.matchingOpenGroups.map((g) => g.groupId),
    ['g-b1-open']
  );

  // 2) audio_borderline — borderline score near cutoff OR spiky skill profile OR pending speaking
  const borderlineCutoff = evaluateAdaptivePlacement({
    grammarPct: 60,
    vocabPct: 61,
    readingPct: 60,
    listeningPct: 60,
    speakingStatus: 'not_started',
    openGroups: SAMPLE_GROUPS,
  });
  assert.equal(borderlineCutoff.routePath, 'audio_borderline');
  assert.equal(borderlineCutoff.needsAudioReview, true);

  const borderlineSpiky = evaluateAdaptivePlacement({
    grammarPct: 90,
    vocabPct: 80,
    readingPct: 75,
    listeningPct: 40,
    speakingStatus: 'not_started',
    openGroups: SAMPLE_GROUPS,
  });
  assert.equal(borderlineSpiky.routePath, 'audio_borderline');

  // 3) foundation_track — positive framing, NEVER "Yiqildi"
  const foundation = evaluateAdaptivePlacement({
    grammarPct: 20,
    vocabPct: 22,
    readingPct: 18,
    listeningPct: 15,
    speakingStatus: 'completed_weak',
    openGroups: SAMPLE_GROUPS,
  });
  assert.equal(foundation.routePath, 'foundation_track');
  assert.equal(foundation.recommendedLevel, 'A1_beginner');
  assert.match(foundation.headlineUz, /Boshlang'ich mustahkam poydevor guruhi/);
  assert.equal(/yiqildi/i.test(JSON.stringify(foundation)), false);
  assert.deepEqual(
    foundation.matchingOpenGroups.map((g) => g.groupId),
    ['g-a1-open']
  );

  // 4) seat_hold_24h — when open matching groups exist and candidate asks for 24h hold
  const seatHold = evaluateAdaptivePlacement({
    grammarPct: 52,
    vocabPct: 50,
    readingPct: 54,
    listeningPct: 50,
    speakingStatus: 'completed_strong',
    requestSeatHold: true,
    openGroups: SAMPLE_GROUPS,
  });
  assert.equal(seatHold.routePath, 'seat_hold_24h');
  assert.equal(seatHold.holdDurationHours, 24);
  assert.deepEqual(
    seatHold.matchingOpenGroups.map((g) => g.groupId),
    ['g-a2-open']
  );

  // 5) auto_waitlist — when recommended level groups are full (never falls back to wrong level!)
  const waitlist = evaluateAdaptivePlacement({
    grammarPct: 88,
    vocabPct: 88,
    readingPct: 88,
    listeningPct: 88,
    speakingStatus: 'completed_strong',
    openGroups: SAMPLE_GROUPS,
  });
  assert.equal(waitlist.routePath, 'auto_waitlist');
  assert.equal(waitlist.recommendedLevel, 'B2_upper_intermediate');
  assert.equal(waitlist.matchingOpenGroups.length, 0);
  assert.equal(waitlist.matchingFullGroupsCount, 1);

  for (const res of [direct, borderlineCutoff, borderlineSpiky, foundation, seatHold, waitlist]) {
    assert.equal(/yiqildi/i.test(JSON.stringify(res)), false);
  }
});

test('Break-even student calculation uses ceil and returns null honestly when net contribution <= 0', () => {
  const normal = computeBreakEvenStudents({
    fixedExpensesSom: 10_000_000,
    avgPricePerStudentSom: 500_000,
    avgTeacherSharePct: 40,
  });
  // contribution = 500k - 200k = 300k; ceil(10M / 300k) = 34
  assert.equal(normal.avgTeacherShareSom, 200_000);
  assert.equal(normal.avgNetContributionPerStudentSom, 300_000);
  assert.equal(normal.breakEvenStudents, 34);

  const zeroContrib = computeBreakEvenStudents({
    fixedExpensesSom: 5_000_000,
    avgPricePerStudentSom: 500_000,
    avgTeacherSharePct: 100,
  });
  assert.equal(zeroContrib.breakEvenStudents, null);

  const negativeContrib = computeBreakEvenStudents({
    fixedExpensesSom: 5_000_000,
    avgPricePerStudentSom: 400_000,
    avgTeacherSharePct: 50,
    avgVariableCostPerStudentSom: 250_000,
  });
  assert.equal(negativeContrib.breakEvenStudents, null);

  const zeroFixed = computeBreakEvenStudents({
    fixedExpensesSom: 0,
    avgPricePerStudentSom: 500_000,
    avgTeacherSharePct: 40,
  });
  assert.equal(zeroFixed.breakEvenStudents, 0);
});

test('isHolidayDate matches exact dates and yearly recurring holidays cleanly', () => {
  const holidays = [
    { holiday_date: '2026-09-01', is_recurring_yearly: true },
    { holiday_date: '2026-11-18', is_recurring_yearly: false },
    '2026-12-31',
  ];
  assert.equal(isHolidayDate('2026-09-01', holidays), true);
  assert.equal(isHolidayDate('2027-09-01', holidays), true); // recurring yearly
  assert.equal(isHolidayDate('2026-11-18', holidays), true);
  assert.equal(isHolidayDate('2027-11-18', holidays), false); // one-off
  assert.equal(isHolidayDate('2026-12-31', holidays), true);
  assert.equal(isHolidayDate('2026-12-30', holidays), false);
});

test('Make-up token redemption rules block redeemed, cancelled, and expired tokens', () => {
  assert.equal(canRedeemMakeupToken({ status: 'available', expires_at: '2026-12-30' }, '2026-12-27').ok, true);
  assert.equal(canRedeemMakeupToken({ status: 'available', expires_at: null }, '2026-12-27').ok, true);
  assert.equal(canRedeemMakeupToken({ status: 'available', expires_at: '2026-12-20' }, '2026-12-27').ok, false);
  assert.equal(canRedeemMakeupToken({ status: 'redeemed', expires_at: '2027-01-10' }, '2026-12-27').ok, false);
  assert.equal(canRedeemMakeupToken({ status: 'cancelled', expires_at: '2027-01-10' }, '2026-12-27').ok, false);
});

test('Daily briefing Telegram formatter shows honest unmarked attendance and real attention items', () => {
  const unmarked = formatDailyBriefingTelegramText({
    dateIso: '2026-12-27',
    yesterdayIso: '2026-12-26',
    yesterdayRevenueSom: 1_500_000,
    yesterdayPaymentsCount: 3,
    activeStudentsCount: 42,
    activeEnrollmentsCount: 45,
    todayAttendancePct: null,
    todayAttendanceBreakdown: { totalMarked: 0, present: 0, late: 0, absent: 0, excusedSupport: 0 },
    debtorsCount: 4,
    totalDebtSom: 2_000_000,
    overdueDebtorsCount: 2,
    attentionItems: [
      {
        key: 'overdue_debtors',
        type: 'overdue_debtors',
        title: "Muddati o'tgan qarzdorlar",
        count: 2,
        severity: 'high',
        actionUrl: '/reception/finance',
        detail: "2 000 000 so'm",
      },
    ],
    allClear: false,
  });
  assert.match(unmarked, /1 500 000 so'm/);
  assert.match(unmarked, /Hali belgilanmagan/);
  assert.match(unmarked, /Diqqat talab qiladi:/);
  assert.match(unmarked, /Muddati o'tgan qarzdorlar: 2 ta/);
  assert.equal(/100%/.test(unmarked), false);
});

test('OFD/MXIK and payment gateway status stays honestly unconnected when env credentials are absent or partial', () => {
  const empty = evaluatePaymentGatewaysStatus({});
  assert.equal(empty.length, 4);
  for (const gw of empty) {
    assert.equal(gw.configured, false);
    assert.equal(gw.modeLabel, 'Ulanmagan');
    assert.ok(gw.missingFields.length > 0);
  }

  const partial = evaluatePaymentGatewaysStatus({
    PAYME_MERCHANT_ID: 'm123',
    CLICK_MERCHANT_ID: 'c1',
    CLICK_SERVICE_ID: 's1',
    CLICK_SECRET_KEY: 'placeholder',
    OFD_API_URL: 'https://ofd.example',
    OFD_API_TOKEN: 'tok',
    OFD_TIN: '123456789',
    MXIK_CODE: '12345001001000000',
  });
  assert.equal(partial.find((g) => g.key === 'payme')?.configured, false);
  assert.deepEqual(partial.find((g) => g.key === 'payme')?.missingFields, ['PAYME_SECRET_KEY']);
  assert.equal(partial.find((g) => g.key === 'click')?.configured, false);
  assert.equal(partial.find((g) => g.key === 'ofd_mxik')?.configured, true);
  assert.equal(partial.find((g) => g.key === 'ofd_mxik')?.modeLabel, 'Ulangan (ishchi rejim)');
});
