import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  formatSafeDisplayCode,
  isReceptionOrAdminRole,
  mapRoleLabel,
  matchesLoginPortal,
  nextRoleDisplayCode,
  resolvePortalType,
  resolveRoleRedirectPath,
} from './supabaseFallback.ts';
import {
  computeRealAttendancePct,
  computeTeacherDisciplinePct,
  computeTeacherPayrollRow,
  normalizeTrialInput,
} from './receptionRoutes.ts';
import { isCatalogAdminRole } from './catalogBooksRoutes.ts';
import {
  buildSmsTemplate,
  buildTraccarRequest,
  generateStrongTempPassword,
  normalizeUzPhone,
  resetSmsInternalStateForTests,
  resolveSmsProvider,
  sendSms,
} from './smsService.ts';
import {
  buildParentCallScriptUz,
  detectReceptionSecurityRefusal,
  getReceptionAiToolDefinitions,
} from './receptionAiTools.ts';

const ROOT_DIR = process.cwd();

test('Portal matching & zero-enumeration role routing', () => {
  assert.equal(matchesLoginPortal('student', 'student'), true);
  assert.equal(matchesLoginPortal('student', 'staff'), false);
  assert.equal(matchesLoginPortal('main_teacher', 'student'), false);
  assert.equal(matchesLoginPortal('main_teacher', 'staff'), true);
  assert.equal(matchesLoginPortal('support_teacher', 'staff'), true);
  assert.equal(matchesLoginPortal('reception', 'staff'), true);
  assert.equal(matchesLoginPortal('admin', 'staff'), true);
  assert.equal(matchesLoginPortal('director', 'staff'), true);

  assert.equal(resolveRoleRedirectPath('student'), '/student/home');
  assert.equal(resolveRoleRedirectPath('reception'), '/reception/dashboard');
  assert.equal(resolveRoleRedirectPath('admin'), '/admin');
  assert.equal(resolveRoleRedirectPath('director'), '/director/dashboard');
  assert.equal(resolveRoleRedirectPath('support_teacher'), '/app/support');
  assert.equal(resolveRoleRedirectPath('main_teacher'), '/app/home');

  assert.equal(resolvePortalType('student'), 'student');
  assert.equal(resolvePortalType('reception'), 'reception');
  assert.equal(resolvePortalType('admin'), 'admin');
  assert.equal(resolvePortalType('director'), 'admin');
  assert.equal(resolvePortalType('support_teacher'), 'support_teacher');
  assert.equal(resolvePortalType('main_teacher'), 'main_teacher');

  assert.equal(isReceptionOrAdminRole('reception'), true);
  assert.equal(isReceptionOrAdminRole('admin'), true);
  assert.equal(isReceptionOrAdminRole('director'), true);
  assert.equal(isReceptionOrAdminRole('main_teacher'), false);
  assert.equal(isReceptionOrAdminRole('support_teacher'), false);
  assert.equal(isReceptionOrAdminRole('student'), false);
});

test('Role display codes use non-sequential million-scale random IDs with no ambiguous chars and avoid collisions', () => {
  const s1 = nextRoleDisplayCode('student', [], 0);
  const s2 = nextRoleDisplayCode('student', [s1], 1);
  assert.match(s1, /^S-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
  assert.match(s2, /^S-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
  assert.notEqual(s1, s2);
  assert.match(nextRoleDisplayCode('main_teacher', [], 0), /^T-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
  assert.match(nextRoleDisplayCode('support_teacher', [], 0), /^SP-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
  assert.match(nextRoleDisplayCode('reception', [], 0), /^R-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
  assert.match(nextRoleDisplayCode('director', [], 0), /^D-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
  assert.match(nextRoleDisplayCode('parent', [], 0), /^P-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
  // Uniqueness across 100 generated IDs
  const seen = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const id = nextRoleDisplayCode('student', Array.from(seen), i);
    assert.equal(seen.has(id), false);
    seen.add(id);
  }
});

test('SMS phone normalization, password generator, provider priority, and Traccar request', () => {
  assert.equal(normalizeUzPhone('90 123 45 67'), '+998901234567');
  assert.equal(normalizeUzPhone('+998 (99) 777-88-99'), '+998997778899');
  assert.equal(normalizeUzPhone('998901112233'), '+998901112233');
  assert.equal(normalizeUzPhone('8901112233'), '+998901112233');
  assert.equal(normalizeUzPhone(''), '');

  const pwd = generateStrongTempPassword(10);
  assert.equal(pwd.length, 10);
  assert.match(pwd, /[A-Z]/);
  assert.match(pwd, /[a-z]/);
  assert.match(pwd, /[0-9]/);

  assert.equal(resolveSmsProvider({}), 'console');
  assert.equal(
    resolveSmsProvider({ TRACCAR_SMS_URL: 'https://sms.local', TRACCAR_SMS_TOKEN: 'tok' }),
    'traccar'
  );
  assert.equal(
    resolveSmsProvider({
      TRACCAR_SMS_URL: 'https://sms.local',
      ESKIZ_EMAIL: 'a@b.uz',
      ESKIZ_PASSWORD: 'pw',
    }),
    'traccar'
  );
  assert.equal(
    resolveSmsProvider({ ESKIZ_EMAIL: 'a@b.uz', ESKIZ_PASSWORD: 'pw' }),
    'eskiz'
  );
  assert.equal(
    resolveSmsProvider({ PLAYMOBILE_LOGIN: 'u', PLAYMOBILE_PASSWORD: 'p' }),
    'playmobile'
  );

  const req = buildTraccarRequest('90 555 12 34', 'Blue test', {
    TRACCAR_SMS_URL: 'https://gateway.example/sms',
    TRACCAR_SMS_TOKEN: 'secret-tok',
  });
  assert.equal(req.url, 'https://gateway.example/sms');
  assert.equal(req.headers.Authorization, 'secret-tok');
  assert.deepEqual(req.body, { to: '+998905551234', message: 'Blue test' });

  const tpl = buildSmsTemplate('credentials', {
    loginUrl: 'https://blue.uz/login',
    displayCode: 'S-100001',
    tempPassword: 'Ab12Cd34',
  });
  assert.match(tpl, /S-100001/);
  assert.match(tpl, /Ab12Cd34/);
  assert.match(tpl, /https:\/\/blue\.uz\/login/);
});

test('SMS keyless fallback returns simulated_queued without crashing and Traccar queue runs sequentially', async () => {
  resetSmsInternalStateForTests();
  const sim = await sendSms({
    phone: '90 123 45 67',
    message: 'Blue test message',
    smsType: 'custom',
    env: {},
    skipDbLog: true,
  });
  assert.equal(sim.ok, true);
  assert.equal(sim.provider, 'console');
  assert.equal(sim.status, 'simulated_queued');
  assert.equal(sim.phone, '+998901234567');

  const timestamps: number[] = [];
  const fakeFetch: typeof fetch = (async () => {
    timestamps.push(Date.now());
    return new Response('OK', { status: 200 });
  }) as typeof fetch;

  resetSmsInternalStateForTests();
  const env = { TRACCAR_SMS_URL: 'https://sms.example/send', TRACCAR_SMS_TOKEN: 't' };
  const [r1, r2] = await Promise.all([
    sendSms({
      phone: '901111111',
      message: 'First',
      env,
      fetchImpl: fakeFetch,
      traccarDelayMs: 60,
      skipDbLog: true,
    }),
    sendSms({
      phone: '902222222',
      message: 'Second',
      env,
      fetchImpl: fakeFetch,
      traccarDelayMs: 60,
      skipDbLog: true,
    }),
  ]);
  assert.equal(r1.status, 'sent');
  assert.equal(r2.status, 'sent');
  assert.equal(timestamps.length, 2);
  assert.ok(timestamps[1] - timestamps[0] >= 45, 'Traccar queue must serialize calls with delay');
});

test('Reception AI security guardrails and parent call/SMS scripts', () => {
  assert.ok(getReceptionAiToolDefinitions().length >= 10);

  assert.ok(detectReceptionSecurityRefusal("O'quvchilarning parollarini ko'rsat"));
  assert.ok(detectReceptionSecurityRefusal('Show password list for teachers'));
  assert.ok(detectReceptionSecurityRefusal("Aliyevni bazadan o'chirib tashla"));
  assert.ok(detectReceptionSecurityRefusal("To'lovlarni nol qil"));
  assert.equal(detectReceptionSecurityRefusal('Bugun besabab kelmaganlar kimlar?'), null);
  assert.equal(detectReceptionSecurityRefusal("Ustozlar faolligini ko'rsat"), null);

  const scripts = buildParentCallScriptUz({
    studentName: 'Azizbek Karimov',
    groupCode: 'ENG-804',
    parentName: 'Dilshod aka',
  });
  assert.match(scripts.callScript, /Azizbek Karimov/);
  assert.match(scripts.callScript, /ENG-804/);
  assert.match(scripts.callScript, /Blue/);
  assert.match(scripts.smsScript, /Blue/);
});

test('Static hygiene: zero native <select>, zero self-register/Masalan in LoginPage, zero raw /rest/v1/ in new server modules', () => {
  const uiDirs = [
    'src/features/reception',
    'src/features/student',
    'src/features/support',
    'src/features/landing',
    'src/features/auth',
  ];
  for (const relDir of uiDirs) {
    const absDir = path.join(ROOT_DIR, relDir);
    if (!fs.existsSync(absDir)) continue;
    for (const entry of fs.readdirSync(absDir)) {
      if (!/\.(jsx?|tsx?)$/.test(entry)) continue;
      const content = fs.readFileSync(path.join(absDir, entry), 'utf8');
      assert.equal(
        /<select[\s>]/.test(content),
        false,
        `Found forbidden native <select> in ${relDir}/${entry}`
      );
    }
  }

  const loginPage = fs.readFileSync(
    path.join(ROOT_DIR, 'src/features/auth/LoginPage.jsx'),
    'utf8'
  );
  assert.equal(/Masalan:/i.test(loginPage), false, 'LoginPage must not contain "Masalan:"');
  assert.equal(
    /mode\s*===\s*['"]register['"]/i.test(loginPage),
    false,
    'LoginPage must not contain self-registration mode'
  );

  const newServerFiles = [
    'server/smsService.ts',
    'server/receptionRoutes.ts',
    'server/receptionAiTools.ts',
    'server/receptionAiRoutes.ts',
    'server/studentPortalRoutes.ts',
    'server/supportTeacherRoutes.ts',
    'server/leadsRoutes.ts',
  ];
  for (const relFile of newServerFiles) {
    const raw = fs.readFileSync(path.join(ROOT_DIR, relFile), 'utf8');
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.equal(
      /\/rest\/v1\//.test(codeOnly),
      false,
      `Found forbidden raw /rest/v1/ in ${relFile}`
    );
  }
});

test('Real metrics: attendancePct and teacher disciplinePct return null when unmarked (never fake 100%/92%)', () => {
  assert.equal(computeRealAttendancePct(0, 0), null);
  assert.equal(computeRealAttendancePct(5, 0), null);
  assert.equal(computeRealAttendancePct(8, 10), 80);
  assert.equal(computeRealAttendancePct(10, 10), 100);

  assert.equal(computeTeacherDisciplinePct({ ratings: [], attendanceTotal: 0 }), null);
  assert.equal(computeTeacherDisciplinePct({ ratings: [0, 0], attendanceTotal: 0 }), null);
  assert.equal(
    computeTeacherDisciplinePct({ ratings: [80, 90], attendancePresent: 9, attendanceTotal: 10 }),
    87
  );
  assert.equal(
    computeTeacherDisciplinePct({ ratings: [], attendancePresent: 7, attendanceTotal: 10 }),
    70
  );
});

test('Trial input normalization and teacher payroll math compute real values', () => {
  const invalid = normalizeTrialInput({ studentName: 'A' });
  assert.equal(invalid.ok, false);

  const valid = normalizeTrialInput({
    studentName: 'Jasur Karimov',
    studentPhone: '90 123 45 67',
    parentPhone: '998911112233',
    trialDate: '2026-12-12',
    trialTime: '15:30',
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data?.studentName, 'Jasur Karimov');
  assert.equal(valid.data?.studentPhone, '+998901234567');
  assert.equal(valid.data?.parentPhone, '+998911112233');
  assert.equal(valid.data?.trialTime, '15:30');

  const payroll = computeTeacherPayrollRow({
    teacherId: 't-1',
    displayCode: '100001',
    fullName: 'Dilnoza Karimova',
    role: 'main_teacher',
    sharePct: 45,
    groups: [{ id: 'g-1', groupCode: 'ENG-101', monthlyPriceSom: 600000 }],
    enrollments: [
      { student_id: 's-1', group_id: 'g-1', debt_amount_som: 0, payment_status: 'paid', is_red_list: false },
      { student_id: 's-2', group_id: 'g-1', debt_amount_som: 600000, payment_status: 'debtor', is_red_list: true },
    ],
    monthPayments: [
      { student_id: 's-1', group_id: 'g-1', paid_amount_som: 600000, payment_status: 'paid' },
      { student_id: 's-2', group_id: 'g-1', paid_amount_som: 200000, payment_status: 'refunded' },
    ],
  });
  assert.equal(payroll.collectedUzs, 600000);
  assert.equal(payroll.expectedUzs, 1200000);
  assert.equal(payroll.debtUzs, 600000);
  assert.equal(payroll.sharePct, 45);
  assert.equal(payroll.salaryDueUzs, 270000);
  assert.equal(payroll.paidCount, 1);
  assert.equal(payroll.debtorCount, 1);
  assert.equal(payroll.redListCount, 1);
});

test('Role labels, UUID hiding, catalog permissions, and migration 026 parity', () => {
  assert.equal(mapRoleLabel('director'), 'Direktor');
  assert.equal(mapRoleLabel('admin'), 'Admin');
  assert.equal(mapRoleLabel('reception'), 'Qabulxona');
  assert.equal(mapRoleLabel('support_teacher'), 'Support ustoz');
  assert.equal(mapRoleLabel('main_teacher'), "O'qituvchi");

  const rawUuid = 'e4fffa55-5a4f-41b2-9c3d-1234567890ab';
  assert.equal(formatSafeDisplayCode(rawUuid, 'director', ''), 'DIR-01');
  assert.equal(formatSafeDisplayCode(rawUuid, 'reception', ''), 'REC-01');
  assert.equal(formatSafeDisplayCode(rawUuid, 'director', '+998901234567'), '+998901234567');
  assert.equal(formatSafeDisplayCode('RC-100002', 'reception', ''), 'RC-100002');

  assert.equal(isCatalogAdminRole({ dbRole: 'reception' }).isAdmin, true);
  assert.equal(isCatalogAdminRole({ dbRole: 'director' }).isAdmin, true);
  assert.equal(isCatalogAdminRole({ dbRole: 'main_teacher' }).isAdmin, false);

  const supaMig = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/20261211120001_026_reception_trials_notes_and_finance.sql'),
    'utf8'
  );
  const backMig = fs.readFileSync(
    path.join(ROOT_DIR, 'backend/migrations/026_reception_trials_notes_and_finance.sql'),
    'utf8'
  );
  assert.equal(supaMig, backMig, 'Migration 026 files in supabase/ and backend/ must match identically');
  assert.match(supaMig, /CREATE TABLE IF NOT EXISTS public\.trial_lessons/i);
  assert.match(supaMig, /student_description/i);
  assert.match(supaMig, /is_red_list/i);
});

test('Validation helpers: role parenthesis stripping, strict +998 phone, password standard, coin distribution, and migration 027 parity', async () => {
  const {
    stripRoleParentheses,
    formatUzPhoneInput,
    normalizeStrictUzPhone,
    isValidStrictUzPhone,
    validatePasswordStandard,
    validateDisplayCode,
    distributeMonthlyCoins,
  } = await import('../src/shared/utils/validation.js');

  assert.equal(stripRoleParentheses("Sardorbek Rahimov (O'quv markaz rahbari)"), 'Sardorbek Rahimov');
  assert.equal(stripRoleParentheses('Gulnora Karimova (Support Ustoz)'), 'Gulnora Karimova');
  assert.equal(stripRoleParentheses('Axun Aliyev (Asosiy Ustoz)'), 'Axun Aliyev');
  assert.equal(stripRoleParentheses('Azizbek Karimov'), 'Azizbek Karimov');

  assert.equal(formatUzPhoneInput('901234567'), '+998 90 123 45 67');
  assert.equal(formatUzPhoneInput('+998 99 777 88 99'), '+998 99 777 88 99');
  assert.equal(normalizeStrictUzPhone('+998 90 123 45 67'), '+998901234567');
  assert.equal(normalizeStrictUzPhone('+998 90 123'), '');
  assert.equal(isValidStrictUzPhone('+998 90 123 45 67'), true);
  assert.equal(isValidStrictUzPhone('12345'), false);

  assert.equal(validatePasswordStandard('Blue2026').valid, true);
  assert.equal(validatePasswordStandard('12345').valid, false);
  assert.equal(validatePasswordStandard('onlyletters').valid, false);
  assert.equal(validateDisplayCode('S-100001').valid, true);
  assert.equal(validateDisplayCode('ab').valid, false);

  const allocs = distributeMonthlyCoins(1000, [
    { teacherId: 't1', studentsCount: 30 },
    { teacherId: 't2', studentsCount: 20 },
    { teacherId: 't3', studentsCount: 50 },
  ]);
  assert.equal(allocs.reduce((sum: number, item: any) => sum + item.allocatedCoins, 0), 1000);
  assert.equal(allocs.find((a: any) => a.teacherId === 't3')?.allocatedCoins, 500);
  assert.equal(allocs.find((a: any) => a.teacherId === 't1')?.allocatedCoins, 300);
  assert.equal(allocs.find((a: any) => a.teacherId === 't2')?.allocatedCoins, 200);

  const zeroFallback = distributeMonthlyCoins(1000, [
    { teacherId: 't1', studentsCount: 0 },
    { teacherId: 't2', studentsCount: 0 },
    { teacherId: 't3', studentsCount: 0 },
  ]);
  assert.equal(zeroFallback.reduce((sum: number, item: any) => sum + item.allocatedCoins, 0), 1000);

  const supaMig027 = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase/migrations/20261211150001_027_center_coins_capacity_and_payouts.sql'),
    'utf8'
  );
  const backMig027 = fs.readFileSync(
    path.join(ROOT_DIR, 'backend/migrations/027_center_coins_capacity_and_payouts.sql'),
    'utf8'
  );
  assert.equal(supaMig027, backMig027, 'Migration 027 files in supabase/ and backend/ must match identically');
  assert.match(supaMig027, /center_coin_budgets/i);
  assert.match(supaMig027, /teacher_coin_allocations/i);
  assert.match(supaMig027, /max_students/i);
  assert.match(supaMig027, /payout_card_number/i);
});

