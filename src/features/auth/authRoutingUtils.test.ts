import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolvePublicRouteDecision,
  resolveProtectedRouteDecision,
  shouldClearSessionOnInitFailure,
} from './authRoutingUtils.ts';

test('logged-in user visiting root / immediately redirects to their home route without flashing landing page', () => {
  const teacherRes = resolvePublicRouteDecision({
    isAuthenticated: true,
    isLoading: true, // even while background /api/auth/me verifies
    hasUser: true,
    defaultHomeRoute: '/app/home',
  });
  assert.deepEqual(teacherRes, { action: 'redirect', to: '/app/home' });

  const receptionRes = resolvePublicRouteDecision({
    isAuthenticated: true,
    isLoading: false,
    hasUser: true,
    defaultHomeRoute: '/reception/dashboard',
  });
  assert.deepEqual(receptionRes, { action: 'redirect', to: '/reception/dashboard' });

  const studentRes = resolvePublicRouteDecision({
    isAuthenticated: true,
    isLoading: false,
    hasUser: true,
    defaultHomeRoute: '/student/home',
  });
  assert.deepEqual(studentRes, { action: 'redirect', to: '/student/home' });
});

test('logged-out user visiting root / sees the public landing page', () => {
  const res = resolvePublicRouteDecision({
    isAuthenticated: false,
    isLoading: false,
    hasUser: false,
    defaultHomeRoute: '/login',
  });
  assert.deepEqual(res, { action: 'render' });
});

test('protected route renders immediately for hydrated user and blocks unauthenticated users', () => {
  assert.deepEqual(
    resolveProtectedRouteDecision({
      isAuthenticated: true,
      isLoading: true,
      hasUser: true,
      userDbRole: 'main_teacher',
      allowedDbRoles: ['main_teacher', 'support_teacher'],
      defaultHomeRoute: '/app/home',
    }),
    { action: 'render' }
  );

  assert.deepEqual(
    resolveProtectedRouteDecision({
      isAuthenticated: false,
      isLoading: false,
      hasUser: false,
      allowedDbRoles: ['main_teacher'],
      defaultHomeRoute: '/login',
    }),
    { action: 'redirect', to: '/login' }
  );
});

test('shouldClearSessionOnInitFailure keeps session on network/5xx errors and clears only on genuine 401/403', () => {
  // Server restarting (502/503) or offline (0) -> keep cached session!
  assert.equal(
    shouldClearSessionOnInitFailure({ meStatus: 503, refreshStatus: 503, hasCachedUser: true }),
    false
  );
  assert.equal(
    shouldClearSessionOnInitFailure({ meStatus: 0, refreshStatus: 0, hasCachedUser: true }),
    false
  );
  // Access token 401, refresh failed with network error -> keep cached session!
  assert.equal(
    shouldClearSessionOnInitFailure({ meStatus: 401, refreshStatus: 0, hasCachedUser: true }),
    false
  );
  // Both access and refresh explicitly revoked/rejected by server -> clear session!
  assert.equal(
    shouldClearSessionOnInitFailure({ meStatus: 401, refreshStatus: 401, hasCachedUser: true }),
    true
  );
  assert.equal(
    shouldClearSessionOnInitFailure({ meStatus: 401, refreshStatus: null, hasCachedUser: true }),
    true
  );
});
