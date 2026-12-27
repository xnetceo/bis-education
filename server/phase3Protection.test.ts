import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ROLE_DISCOUNT_LIMITS,
  checkDiscountWithinLimitValue,
  checkMonthLockRow,
  evaluateWorkspaceBinding,
  shouldAccrueTuitionDebt,
  validateDeletionConfirmation,
  validateWorkspaceJoinInput,
} from './phase3ProtectionRoutes.ts';

test('shouldAccrueTuitionDebt skips accrual only inside frozen date range', () => {
  const active = { status_tag: 'active', paused_from: null, paused_until: null, left_at: null };
  assert.equal(shouldAccrueTuitionDebt(active, '2026-12-15'), true);

  const frozenWindow = {
    status_tag: 'frozen',
    paused_from: '2026-12-10',
    paused_until: '2026-12-20',
    left_at: null,
  };
  assert.equal(shouldAccrueTuitionDebt(frozenWindow, '2026-12-09'), true);
  assert.equal(shouldAccrueTuitionDebt(frozenWindow, '2026-12-10'), false);
  assert.equal(shouldAccrueTuitionDebt(frozenWindow, '2026-12-15'), false);
  assert.equal(shouldAccrueTuitionDebt(frozenWindow, '2026-12-20'), false);
  assert.equal(shouldAccrueTuitionDebt(frozenWindow, '2026-12-21'), true);

  const frozenOpenEnded = {
    status_tag: 'frozen',
    paused_from: '2026-12-10',
    paused_until: null,
    left_at: null,
  };
  assert.equal(shouldAccrueTuitionDebt(frozenOpenEnded, '2026-12-09'), true);
  assert.equal(shouldAccrueTuitionDebt(frozenOpenEnded, '2026-12-10'), false);
  assert.equal(shouldAccrueTuitionDebt(frozenOpenEnded, '2027-01-15'), false);

  const frozenNoDates = { status_tag: 'frozen', paused_from: null, paused_until: null };
  assert.equal(shouldAccrueTuitionDebt(frozenNoDates, '2026-12-15'), false);

  const graduated = { status_tag: 'graduated', paused_from: null, paused_until: null };
  assert.equal(shouldAccrueTuitionDebt(graduated, '2026-12-15'), false);

  const left = { status_tag: 'active', left_at: '2026-12-12T08:00:00Z' };
  assert.equal(shouldAccrueTuitionDebt(left, '2026-12-11'), true);
  assert.equal(shouldAccrueTuitionDebt(left, '2026-12-12'), false);
});

test('checkMonthLockRow blocks mutations in locked months and validates date format', () => {
  assert.equal(checkMonthLockRow(null, '2026-12-15').ok, true);
  assert.equal(
    checkMonthLockRow({ billing_month: '2026-11', is_locked: false }, '2026-11-01').ok,
    true
  );

  const locked = checkMonthLockRow(
    { billing_month: '2026-11', is_locked: true, locked_reason: 'Yillik audit yopildi' },
    '2026-11-28'
  );
  assert.equal(locked.ok, false);
  assert.match(locked.error || '', /2026-11/);
  assert.match(locked.error || '', /Yillik audit yopildi/);

  const badDate = checkMonthLockRow(null, 'not-a-date');
  assert.equal(badDate.ok, false);
  assert.equal(badDate.billingMonth, '');
});

test('checkDiscountWithinLimitValue enforces per-role caps and fails closed for unknown roles', () => {
  assert.equal(
    checkDiscountWithinLimitValue('reception', 10, DEFAULT_ROLE_DISCOUNT_LIMITS).ok,
    true
  );
  assert.equal(
    checkDiscountWithinLimitValue('reception', 11, DEFAULT_ROLE_DISCOUNT_LIMITS).ok,
    false
  );
  assert.equal(
    checkDiscountWithinLimitValue('director', 50, DEFAULT_ROLE_DISCOUNT_LIMITS).ok,
    true
  );
  assert.equal(
    checkDiscountWithinLimitValue('director', 51, DEFAULT_ROLE_DISCOUNT_LIMITS).ok,
    false
  );
  assert.equal(
    checkDiscountWithinLimitValue('admin', 100, DEFAULT_ROLE_DISCOUNT_LIMITS).ok,
    true
  );
  assert.equal(
    checkDiscountWithinLimitValue('student', 1, DEFAULT_ROLE_DISCOUNT_LIMITS).ok,
    false
  );
  assert.equal(
    checkDiscountWithinLimitValue('reception', -5, DEFAULT_ROLE_DISCOUNT_LIMITS).ok,
    false
  );
  assert.equal(
    checkDiscountWithinLimitValue('admin', 101, DEFAULT_ROLE_DISCOUNT_LIMITS).ok,
    false
  );
});

test('validateWorkspaceJoinInput accepts non-sequential center invite codes and rejects invalid inputs', () => {
  const valid = validateWorkspaceJoinInput('  bis-6r547b ');
  assert.equal(valid.ok, true);
  assert.equal(valid.normalizedCode, 'BIS-6R547B');

  assert.equal(validateWorkspaceJoinInput('').ok, false);
  assert.equal(validateWorkspaceJoinInput('BIS-000000').ok, false); // 0 is excluded from unambiguous alphabet
  assert.equal(validateWorkspaceJoinInput('1').ok, false);
  assert.equal(validateWorkspaceJoinInput('SQL; DROP TABLE').ok, false);
});

test('evaluateWorkspaceBinding hides Explore when bound to active or frozen center group', () => {
  const gMap = new Map([
    ['g1', 'center-bis'],
    ['g2', 'center-other'],
  ]);

  const freeLearner = evaluateWorkspaceBinding([], gMap);
  assert.equal(freeLearner.isBoundToCenter, false);
  assert.equal(freeLearner.showExplore, true);

  const churnedOnly = evaluateWorkspaceBinding(
    [{ group_id: 'g1', status_tag: 'graduated', left_at: '2026-10-01' }],
    gMap
  );
  assert.equal(churnedOnly.isBoundToCenter, false);
  assert.equal(churnedOnly.showExplore, true);

  const boundActive = evaluateWorkspaceBinding(
    [{ group_id: 'g1', status_tag: 'active', left_at: null }],
    gMap
  );
  assert.equal(boundActive.isBoundToCenter, true);
  assert.equal(boundActive.showExplore, false);
  assert.deepEqual(boundActive.boundCenterIds, ['center-bis']);

  // Frozen students remain bound so competing centers cannot poach them
  const boundFrozen = evaluateWorkspaceBinding(
    [{ group_id: 'g2', status_tag: 'frozen', left_at: null }],
    gMap
  );
  assert.equal(boundFrozen.isBoundToCenter, true);
  assert.equal(boundFrozen.showExplore, false);
  assert.deepEqual(boundFrozen.boundCenterIds, ['center-other']);
});

test('validateDeletionConfirmation enforces exact OCHIRISH text plus password or fresh session', () => {
  assert.equal(
    validateDeletionConfirmation({
      confirmationText: 'ochirish',
      hasPasswordHash: true,
      password: 'secret',
      passwordVerified: true,
    }).ok,
    false
  );

  assert.equal(
    validateDeletionConfirmation({
      confirmationText: 'OCHIRISH',
      hasPasswordHash: true,
      password: '',
      passwordVerified: false,
    }).ok,
    false
  );

  assert.equal(
    validateDeletionConfirmation({
      confirmationText: 'OCHIRISH',
      hasPasswordHash: true,
      password: 'wrong',
      passwordVerified: false,
    }).statusCode,
    403
  );

  const pwdOk = validateDeletionConfirmation({
    confirmationText: 'OCHIRISH',
    hasPasswordHash: true,
    password: 'correct',
    passwordVerified: true,
  });
  assert.equal(pwdOk.ok, true);
  assert.equal(pwdOk.authMethod, 'password');

  // Passwordless SSO account requires explicit recent session (< 30 min)
  assert.equal(
    validateDeletionConfirmation({
      confirmationText: 'OCHIRISH',
      hasPasswordHash: false,
      recentSessionConfirmed: false,
      sessionAgeMinutes: 5,
    }).ok,
    false
  );

  assert.equal(
    validateDeletionConfirmation({
      confirmationText: 'OCHIRISH',
      hasPasswordHash: false,
      recentSessionConfirmed: true,
      sessionAgeMinutes: 45,
    }).statusCode,
    403
  );

  const ssoOk = validateDeletionConfirmation({
    confirmationText: 'OCHIRISH',
    hasPasswordHash: false,
    recentSessionConfirmed: true,
    sessionAgeMinutes: 12,
  });
  assert.equal(ssoOk.ok, true);
  assert.equal(ssoOk.authMethod, 'recent_session');
});
