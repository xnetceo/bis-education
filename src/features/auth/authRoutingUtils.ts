/**
 * Pure auth routing & session persistence decision helpers.
 * Keeps root `/` auto-redirect and session restoration deterministic and unit-testable.
 */

export interface PublicRouteDecisionInput {
  isAuthenticated: boolean;
  isLoading: boolean;
  hasUser: boolean;
  defaultHomeRoute: string;
}

export type PublicRouteDecision =
  | { action: 'redirect'; to: string }
  | { action: 'loading' }
  | { action: 'render' };

/**
 * Decides what `/`, `/login`, `/login/student`, and `/login/staff` should do:
 * - If the user already has a valid hydrated session (`isAuthenticated && hasUser`),
 *   redirect IMMEDIATELY to their home route with zero landing-page flash.
 * - If still checking a stored refresh token (`isLoading`), show spinner.
 * - Only render the public landing/login screen when genuinely logged out.
 */
export function resolvePublicRouteDecision(
  input: PublicRouteDecisionInput
): PublicRouteDecision {
  if (input.isAuthenticated && input.hasUser) {
    const target =
      input.defaultHomeRoute && input.defaultHomeRoute.startsWith('/')
        ? input.defaultHomeRoute
        : '/app/home';
    return { action: 'redirect', to: target };
  }
  if (input.isLoading) {
    return { action: 'loading' };
  }
  return { action: 'render' };
}

export interface ProtectedRouteDecisionInput {
  isAuthenticated: boolean;
  isLoading: boolean;
  hasUser: boolean;
  userDbRole?: string | null;
  allowedDbRoles?: string[];
  defaultHomeRoute: string;
}

export type ProtectedRouteDecision =
  | { action: 'render' }
  | { action: 'loading' }
  | { action: 'redirect'; to: string };

export function resolveProtectedRouteDecision(
  input: ProtectedRouteDecisionInput
): ProtectedRouteDecision {
  if (input.isAuthenticated && input.hasUser) {
    const dbRole = String(input.userDbRole || '').trim().toLowerCase();
    if (
      Array.isArray(input.allowedDbRoles) &&
      input.allowedDbRoles.length > 0 &&
      !input.allowedDbRoles.includes(dbRole)
    ) {
      return { action: 'redirect', to: input.defaultHomeRoute || '/app/home' };
    }
    return { action: 'render' };
  }
  if (input.isLoading) {
    return { action: 'loading' };
  }
  return { action: 'redirect', to: '/login' };
}

export interface SessionInitFailureInput {
  /** HTTP status of /api/auth/me (null if skipped, 0 if network error) */
  meStatus: number | null;
  /** HTTP status of /api/auth/refresh (null if no refresh token, 0 if network error) */
  refreshStatus: number | null;
  /** Whether a cached user object exists in localStorage */
  hasCachedUser: boolean;
}

/**
 * Distinguishes genuine server-side session revocation/expiration (401/403)
 * from transient offline / deploy-restart / 5xx network hiccups.
 * Never logs the user out just because the server restarted or mobile data dropped!
 */
export function shouldClearSessionOnInitFailure(
  input: SessionInitFailureInput
): boolean {
  if (!input.hasCachedUser) return true;
  const meRejected = input.meStatus === 401 || input.meStatus === 403;
  const refreshRejected = input.refreshStatus === 401 || input.refreshStatus === 403;
  const noRefreshToken = input.refreshStatus === null;

  if (meRejected && (refreshRejected || noRefreshToken)) {
    return true;
  }
  if (input.meStatus === null && refreshRejected) {
    return true;
  }
  return false;
}
