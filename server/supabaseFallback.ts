/**
 * BIS Education Platform — Direct Node/Express -> Supabase Fallback Engine.
 * Eliminates 502 Bad Gateway & missing-route 404s completely when the optional Go sidecar (:4080)
 * is not running. Implements 100% of Go backend auth, platform state hydration, chat, library,
 * groups, curriculum, lesson plans, students, attendance, grades, scores, coins, payments,
 * notifications, cards, reception alerts, and support dispatch directly against Supabase.
 */
import crypto from 'node:crypto';
import { notifyUserPasswordEventTelegram } from './telegramSecurityBot.ts';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { getPgPool } from './pgFallback.ts';
import {
  getR2PresignedUrl,
  isR2Configured,
  uploadBufferToR2,
  uploadBufferToR2Detailed,
} from './r2Storage.ts';
import { validateUploadedBuffer } from './uploadValidation.ts';
import { evaluateStudentRiskFlags } from './studentRiskRules.ts';
import { stripRoleParentheses } from '../src/shared/utils/validation.js';
import {
  PLAN_META_PREFIX,
  UUID_RE,
  boolVal,
  buildUnmarkedSummary,
  decodeLessonPlanContext,
  decodeLibraryMeta,
  digitsOnly,
  extractHHMM,
  firstNonEmpty,
  formatFullDisplayDateUz,
  formatParentDisplayName,
  formatSupabaseError,
  formatTimeRangeDisplay,
  getSupabaseTransportMode,
  getTashkentTimeMeta,
  hasServerDatabaseWriteAccess,
  isMissingColumnErr,
  isUUID,
  mapLevelInputToDB,
  mapScheduleInputToDB,
  normalizeAttendanceForUI,
  numVal,
  parseLessonTimeRange,
  randomHexToken,
  resolveDirectSupabaseConfig,
  sbOptionalGet,
  sbRest,
  sbWriteOrFail,
  sha256Hex,
  strVal,
  stringSliceVal,
  type SupabaseConfig,
  type TashkentTimeMeta,
} from './supabaseFallbackHelpers.ts';
import { handleFallbackDomainRoutes, resolveGroupScoped } from './supabaseFallbackMutations.ts';
import {
  classifyNotificationCategory,
  getNotifTagColor,
} from './notificationScheduler.ts';
import { broadcastDataChanged, broadcastWsEvent, getOnlineUserIds, getWsClientCount } from './wsHub.ts';
import {
  computeNextUserReaction,
  isMessageHiddenForUser,
  resolveMessageDeletePermission,
} from './chatPermissions.ts';
import {
  groupReactionRowsForMessage,
  resolvePermanentMessageMediaUrl,
} from './chatMessageMapper.ts';

const reactionMutexMap = new Map<string, Promise<void>>();

function runSerializedReaction<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const prev = reactionMutexMap.get(lockKey) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => next);
  reactionMutexMap.set(lockKey, chained);

  return prev.then(async () => {
    try {
      return await task();
    } finally {
      release();
      if (reactionMutexMap.get(lockKey) === chained) {
        reactionMutexMap.delete(lockKey);
      }
    }
  });
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

/**
 * Mints a short-lived HS256 Supabase Realtime JWT signed with `SUPABASE_JWT_SECRET`
 * so browsers can authenticate `supabase.realtime.setAuth(jwt)` across devices & internet.
 */
export function mintSupabaseRealtimeJwt(opts: {
  sub: string;
  ttlSeconds?: number;
  secret?: string;
}): string | undefined {
  const rawSecret = String(
    opts.secret ?? process.env.SUPABASE_JWT_SECRET ?? ''
  ).trim();
  if (
    !rawSecret ||
    rawSecret.length < 16 ||
    /your_|placeholder|example|changeme/i.test(rawSecret)
  ) {
    return undefined;
  }
  const sub = String(opts.sub || '').trim();
  if (!sub) return undefined;

  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = Math.max(300, Math.min(7 * 24 * 3600, Number(opts.ttlSeconds) || 24 * 3600));
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub,
      role: 'authenticated',
      aud: 'authenticated',
      iat: nowSec,
      exp: nowSec + ttl,
    })
  );
  const signature = crypto
    .createHmac('sha256', rawSecret)
    .update(`${header}.${payload}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${header}.${payload}.${signature}`;
}

export {
  buildUnmarkedSummary,
  decodeLibraryMeta,
  digitsOnly,
  getTashkentTimeMeta,
  mapLevelInputToDB,
  mapScheduleInputToDB,
  normalizeAttendanceForUI,
  resolveDirectSupabaseConfig,
  sha256Hex,
  type SupabaseConfig,
  type TashkentTimeMeta,
};

const sessionCache = new Map<string, { profile: Record<string, any>; expiresAt: number }>();

const RAW_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function formatSafeDisplayCode(
  displayCode: unknown,
  dbRole: unknown,
  phone?: unknown
): string {
  const candidate = strVal(displayCode);
  if (candidate && !RAW_UUID_RE.test(candidate)) {
    return candidate;
  }
  const cleanPhone = strVal(phone);
  if (cleanPhone && !RAW_UUID_RE.test(cleanPhone)) {
    return cleanPhone;
  }
  const r = strVal(dbRole).toLowerCase();
  if (r === 'director') return 'DIR-01';
  if (r === 'admin' || r === 'super_admin' || r === 'owner') return 'ADM-01';
  if (r === 'reception') return 'REC-01';
  if (r === 'support_teacher') return 'SP-01';
  if (r === 'student') return 'S-01';
  return 'T-01';
}

export function mapRoleLabel(role: string): string {
  switch (role.toLowerCase()) {
    case 'main_teacher':
    case 'teacher':
      return "O'qituvchi";
    case 'support_teacher':
      return 'Support ustoz';
    case 'reception':
      return 'Qabulxona';
    case 'admin':
    case 'super_admin':
    case 'owner':
      return 'Admin';
    case 'director':
      return 'Direktor';
    case 'student':
      return "O'quvchi";
    case 'parent':
      return 'Ota-ona';
    default:
      return "O'qituvchi";
  }
}

export type PortalType = 'student' | 'main_teacher' | 'support_teacher' | 'reception' | 'admin';

export function isReceptionOrAdminRole(role: unknown): boolean {
  const r = strVal(role).toLowerCase();
  return ['reception', 'admin', 'director', 'super_admin', 'owner'].includes(r);
}

export function resolvePortalType(role: unknown): PortalType {
  const r = strVal(role).toLowerCase();
  if (r === 'student') return 'student';
  if (r === 'parent') return 'student';
  if (r === 'reception') return 'reception';
  if (['admin', 'director', 'super_admin', 'owner'].includes(r)) return 'admin';
  if (r === 'support_teacher') return 'support_teacher';
  return 'main_teacher';
}

export function resolveRoleRedirectPath(role: unknown): string {
  const r = strVal(role).toLowerCase();
  if (r === 'student') return '/student/home';
  if (r === 'parent') return '/parent/home';
  if (['admin', 'super_admin', 'owner'].includes(r)) return '/admin';
  if (r === 'director') return '/director/dashboard';
  if (r === 'reception') return '/reception/dashboard';
  if (r === 'support_teacher') return '/app/support';
  return '/app/home';
}

export function matchesLoginPortal(dbRole: unknown, portal: 'student' | 'staff' | 'parent'): boolean {
  const r = strVal(dbRole).toLowerCase();
  if (portal === 'parent') {
    return r === 'parent';
  }
  if (portal === 'student') {
    return r === 'student';
  }
  return [
    'main_teacher',
    'support_teacher',
    'teacher',
    'reception',
    'admin',
    'director',
    'super_admin',
    'owner',
  ].includes(r);
}

export function isStudentDisplayCode(code: string): boolean {
  const up = strVal(code).toUpperCase();
  return up.startsWith('S-') || up.startsWith('STU-');
}

const UNPREDICTABLE_ID_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // 30 unambiguous chars (no 0/O/1/I/L)

/**
 * Generates a non-sequential, globally unique, collision-checked ID safe for
 * millions of users per role (30^6 = 729,000,000 unique IDs per role!).
 * Example outputs: S-4K9M2X, P-7R3N8W, T-6H2Q5V, SP-8D4W9K, R-5M7P3Y, D-9C6J4B.
 */
export function nextRoleDisplayCode(role: string, existingCodes: string[], _roleCount: number): string {
  const used = new Set(existingCodes.map((c) => c.trim().toUpperCase()).filter(Boolean));
  const r = role.toLowerCase();
  const prefix =
    r === 'support_teacher'
      ? 'SP-'
      : r === 'student'
        ? 'S-'
        : r === 'parent'
          ? 'P-'
          : r === 'reception'
            ? 'R-'
            : r === 'director' || r === 'owner'
              ? 'D-'
              : r === 'admin' || r === 'super_admin'
                ? 'A-'
                : 'T-';

  const makeToken = (len: number) => {
    const buf = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += UNPREDICTABLE_ID_ALPHABET[buf[i] % UNPREDICTABLE_ID_ALPHABET.length];
    }
    return out;
  };

  for (let attempt = 0; attempt < 200; attempt++) {
    const len = attempt < 100 ? 6 : 8;
    const candidate = `${prefix}${makeToken(len)}`;
    if (!used.has(candidate.toUpperCase())) return candidate;
  }
  return `${prefix}${makeToken(10)}`;
}

export function normalizeStoredAvatarUrl(raw: unknown): string {
  const url = strVal(raw).trim();
  if (!url) return '';
  if (/images\.unsplash\.com/i.test(url)) return '';
  if (/\.r2\.cloudflarestorage\.com\//i.test(url)) {
    try {
      const parsed = new URL(url);
      const segs = parsed.pathname.split('/').filter(Boolean);
      const knownBuckets = new Set([
        'chat-media',
        'bis-chat-media',
        'bis-avatars',
        'avatars',
        'library-books',
        'course-books',
        'catalog-books',
        'bis-library',
        'homework-uploads',
      ]);
      if (segs.length >= 2) {
        const rel = knownBuckets.has(segs[0]) ? segs.join('/') : segs.slice(1).join('/');
        return `/api/media/stream?path=${encodeURIComponent(decodeURIComponent(rel))}`;
      }
    } catch {
      return '';
    }
  }
  return url;
}

export function mapUserRowToProfile(
  row: Record<string, any>,
  fallbackCode = ''
): Record<string, any> {
  const uid = strVal(row.user_id);
  const dbRole = firstNonEmpty(row.role, 'main_teacher');
  const rawCode = firstNonEmpty(row.display_code, fallbackCode);
  const code = formatSafeDisplayCode(rawCode, dbRole, row.phone);
  const portalType = resolvePortalType(dbRole);
  const redirectPath = resolveRoleRedirectPath(dbRole);
  const avt = normalizeStoredAvatarUrl(row.avatar_gcs_url);
  const cardNum = strVal(row.payout_card_number);
  const tg = strVal(row.telegram_handle);
  return {
    id: code,
    uuid: uid,
    authUid: strVal(row.auth_uid),
    name: stripRoleParentheses(firstNonEmpty(row.full_name, "O'qituvchi")) || "O'qituvchi",
    role: mapRoleLabel(dbRole),
    dbRole,
    portalType,
    redirectPath,
    phone: strVal(row.phone),
    email: strVal(row.email),
    branch: firstNonEmpty(row.branch_name, 'Asosiy filial'),
    title: strVal(row.title_badge),
    bio: strVal(row.bio_text),
    avatar: avt,
    avatarUrl: avt,
    telegram: tg,
    telegramHandle: tg,
    cardNumber: cardNum,
    payoutCardNumber: cardNum,
    sharePct:
      row.base_salary_share_pct !== null &&
      row.base_salary_share_pct !== undefined &&
      row.base_salary_share_pct !== '' &&
      Number.isFinite(Number(row.base_salary_share_pct))
        ? Number(row.base_salary_share_pct)
        : null,
    notificationsEnabled: boolVal(row.notifications_enabled, false),
    notifyBeforeMinutes: numVal(row.notify_before_minutes, 10) || 10,
    uiThemeMode: firstNonEmpty(row.ui_theme_mode, 'light'),
    uiLanguage: firstNonEmpty(row.ui_language, 'uz'),
  };
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function verifyPasswordHash(storedHash: string, candidate: string): Promise<boolean> {
  const hash = strVal(storedHash);
  const pwd = strVal(candidate);
  if (!hash || !pwd) return false;
  if (hash.startsWith('$2a$') || hash.startsWith('$2b$') || hash.startsWith('$2y$')) {
    const normalized = hash.startsWith('$2y$') ? `$2a$${hash.slice(4)}` : hash;
    try {
      return await bcrypt.compare(pwd, normalized);
    } catch {
      return false;
    }
  }
  if (/^[a-f0-9]{64}$/i.test(hash)) {
    return timingSafeStringEqual(sha256Hex(pwd), hash.toLowerCase());
  }
  return timingSafeStringEqual(hash, pwd);
}

export async function hashPasswordBcrypt(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export function invalidateDirectSessionCache(tokenHash = ''): void {
  if (!tokenHash) {
    sessionCache.clear();
    return;
  }
  sessionCache.delete(tokenHash);
}

async function verifyViaSupabaseAuth(email: string, password: string): Promise<boolean> {
  const cfg = resolveDirectSupabaseConfig();
  if (!cfg.url || !cfg.anonKey || !email || !password) return false;
  try {
    const resp = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: cfg.anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(5000),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function signInSupabaseAuthToken(
  cfg: SupabaseConfig,
  email: string,
  password: string
): Promise<{ accessToken: string; refreshToken: string; authUid: string } | null> {
  const apiKey = cfg.anonKey || cfg.serviceKey;
  if (!cfg.url || !apiKey || !email || !password) return null;
  try {
    const resp = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) return null;
    const data: any = await resp.json().catch(() => null);
    if (!data?.access_token) return null;
    return {
      accessToken: String(data.access_token),
      refreshToken: String(data.refresh_token || ''),
      authUid: String(data.user?.id || ''),
    };
  } catch {
    return null;
  }
}

/**
 * Bridges BIS login IDs (e.g. `202604`, `202601`) <-> Supabase `auth.users.id` (`auth_uid`).
 * Automatically creates or links the Supabase Auth user via Auth Admin API and mints a real
 * Supabase Auth JWT so RLS policies (`auth.uid()`) work seamlessly.
 */
async function ensureSupabaseAuthBridge(params: {
  userUUID: string;
  displayCode: string;
  email: string;
  fullName: string;
  role: string;
  existingAuthUid: string;
  password: string;
}): Promise<{
  authUid: string;
  supabaseAccessToken: string;
  supabaseRefreshToken: string;
  authEmail: string;
} | null> {
  const cfg = resolveDirectSupabaseConfig();
  if (!cfg.url || !cfg.serviceKey) return null;

  const cleanCode =
    strVal(params.displayCode)
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '') || params.userUUID.slice(0, 8);
  const rawEmail = strVal(params.email).toLowerCase();
  const authEmail =
    rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail) && !rawEmail.endsWith('.internal')
      ? rawEmail
      : `${cleanCode}@bis-edu.uz`;

  const adminHeaders = {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
    'Content-Type': 'application/json',
  };

  let authUid = isUUID(params.existingAuthUid) ? params.existingAuthUid : '';

  // Fast path: if auth_uid already exists, try signing in directly first
  if (authUid) {
    const directTok = await signInSupabaseAuthToken(cfg, authEmail, params.password);
    if (directTok?.accessToken) {
      return {
        authUid: directTok.authUid || authUid,
        supabaseAccessToken: directTok.accessToken,
        supabaseRefreshToken: directTok.refreshToken,
        authEmail,
      };
    }
    // Sync password on existing auth.users record via Admin API
    const putResp = await fetch(`${cfg.url}/auth/v1/admin/users/${encodeURIComponent(authUid)}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        email: authEmail,
        password: params.password,
        email_confirm: true,
        user_metadata: {
          bis_user_id: params.userUUID,
          display_code: params.displayCode,
          full_name: params.fullName,
          role: params.role,
        },
      }),
      signal: AbortSignal.timeout(6000),
    }).catch(() => null);
    if (!putResp?.ok) {
      // auth_uid was pre-filled in public.users without a matching auth.users row -> create/link below!
      authUid = '';
    }
  }

  if (!authUid) {
    // Provision new Supabase Auth user via Admin API
    const createResp = await fetch(`${cfg.url}/auth/v1/admin/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        email: authEmail,
        password: params.password,
        email_confirm: true,
        user_metadata: {
          bis_user_id: params.userUUID,
          display_code: params.displayCode,
          full_name: params.fullName,
          role: params.role,
        },
      }),
      signal: AbortSignal.timeout(6000),
    }).catch(() => null);

    if (createResp?.ok) {
      const created: any = await createResp.json().catch(() => null);
      if (isUUID(created?.id)) {
        authUid = String(created.id);
      }
    } else if (createResp && (createResp.status === 422 || createResp.status === 400)) {
      // User with this email already exists in auth.users -> find & link
      const listResp = await fetch(
        `${cfg.url}/auth/v1/admin/users?page=1&per_page=200`,
        {
          method: 'GET',
          headers: adminHeaders,
          signal: AbortSignal.timeout(6000),
        }
      ).catch(() => null);
      if (listResp?.ok) {
        const listJson: any = await listResp.json().catch(() => null);
        const authUsers: any[] = Array.isArray(listJson?.users) ? listJson.users : [];
        const existingAuth = authUsers.find(
          (au) => strVal(au?.email).toLowerCase() === authEmail
        );
        if (isUUID(existingAuth?.id)) {
          authUid = String(existingAuth.id);
          await fetch(`${cfg.url}/auth/v1/admin/users/${encodeURIComponent(authUid)}`, {
            method: 'PUT',
            headers: adminHeaders,
            body: JSON.stringify({
              password: params.password,
              email_confirm: true,
              user_metadata: {
                bis_user_id: params.userUUID,
                display_code: params.displayCode,
                full_name: params.fullName,
                role: params.role,
              },
            }),
            signal: AbortSignal.timeout(6000),
          }).catch(() => null);
        }
      }
    }
  }

  if (!authUid) return null;

  const signedIn = await signInSupabaseAuthToken(cfg, authEmail, params.password);
  return {
    authUid,
    supabaseAccessToken: signedIn?.accessToken || '',
    supabaseRefreshToken: signedIn?.refreshToken || '',
    authEmail,
  };
}

async function syncSupabaseAuthPassword(authUid: string, newPassword: string): Promise<void> {
  const cfg = resolveDirectSupabaseConfig();
  if (!cfg.url || !cfg.serviceKey || !isUUID(authUid) || !newPassword) return;
  await fetch(`${cfg.url}/auth/v1/admin/users/${encodeURIComponent(authUid)}`, {
    method: 'PUT',
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ password: newPassword }),
    signal: AbortSignal.timeout(6000),
  }).catch(() => null);
}

function extractClientMeta(req: Request) {
  const xff = strVal(req.headers['x-forwarded-for']);
  const ip = xff ? xff.split(',')[0].trim() : req.socket?.remoteAddress || '127.0.0.1';
  const ua = strVal(req.headers['user-agent']) || 'BIS-Browser';
  let appMode = strVal(req.headers['x-app-mode']);
  if (!appMode) {
    appMode = /mobile|android|iphone/i.test(ua) ? 'web_mobile' : 'web_desktop';
  }
  return { ipAddress: ip, userAgent: ua, appMode };
}

function extractBearer(req: Request): string {
  const h = strVal(req.headers.authorization);
  if (h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim();
  return '';
}

function parseJsonBody(req: Request): Record<string, any> {
  if (req.body && !Buffer.isBuffer(req.body) && typeof req.body === 'object') {
    return req.body as Record<string, any>;
  }
  const raw = (req as any).rawBody || (Buffer.isBuffer(req.body) ? req.body : null);
  if (Buffer.isBuffer(raw) && raw.length > 0) {
    try {
      const parsed = JSON.parse(raw.toString('utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      return {};
    }
  }
  return {};
}

export async function verifyBearerDirectSupabase(
  authHeader: string
): Promise<Record<string, any> | null> {
  const rawHeader = strVal(authHeader);
  const token = rawHeader.toLowerCase().startsWith('bearer ')
    ? rawHeader.slice(7).trim()
    : rawHeader;
  if (!token) return null;

  const tokenHash = sha256Hex(token);
  const cached = sessionCache.get(tokenHash);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.profile };
  }

  const sessRes = await sbRest<any[]>(
    'GET',
    `auth_sessions_and_ip_logs?access_token_hash=eq.${encodeURIComponent(tokenHash)}&is_revoked=eq.false&select=*&limit=1`
  );
  if (sessRes.ok && Array.isArray(sessRes.data) && sessRes.data.length > 0) {
    const sess = sessRes.data[0];
    const expStr = strVal(sess.expires_at);
    if (expStr) {
      const expMs = Date.parse(expStr);
      if (!Number.isNaN(expMs) && Date.now() > expMs) {
        return null;
      }
    }
    const userId = strVal(sess.user_id);
    if (!userId) return null;

    const nowMs = Date.now();
    const slidingTtlMs = 90 * 24 * 60 * 60 * 1000;
    const currentExpMs = expStr ? Date.parse(expStr) : NaN;
    const sessionTouchPatch: Record<string, any> = {
      last_active_at: new Date(nowMs).toISOString(),
    };
    if (Number.isNaN(currentExpMs) || currentExpMs - nowMs < 60 * 24 * 60 * 60 * 1000) {
      sessionTouchPatch.expires_at = new Date(nowMs + slidingTtlMs).toISOString();
    }

    sbRest(
      'PATCH',
      `auth_sessions_and_ip_logs?session_id=eq.${encodeURIComponent(strVal(sess.session_id))}`,
      sessionTouchPatch,
      'return=minimal'
    ).catch(() => {});

    const userRes = await sbRest<any[]>(
      'GET',
      `users?user_id=eq.${encodeURIComponent(userId)}&select=*&limit=1`
    );
    if (!userRes.ok || !Array.isArray(userRes.data) || userRes.data.length === 0) {
      return null;
    }
    const profile = mapUserRowToProfile(userRes.data[0]);
    sessionCache.set(tokenHash, { profile, expiresAt: Date.now() + 25_000 });
    return { ...profile };
  }

  return null;
}

function enrichChatMediaFields(
  msgObj: Record<string, any>,
  msgType: string,
  mediaUrl: string,
  mediaMeta: any,
  rowStoragePath = ''
) {
  const meta = mediaMeta && typeof mediaMeta === 'object' ? mediaMeta : {};
  const storagePath = firstNonEmpty(rowStoragePath, meta.storage_path, meta.storagePath);
  const effectiveMediaUrl = resolvePermanentMessageMediaUrl(mediaUrl, storagePath);
  if (storagePath) {
    msgObj.storagePath = storagePath;
    msgObj.storage_path = storagePath;
    msgObj.mediaStoragePath = storagePath;
  }
  if (effectiveMediaUrl) {
    msgObj.mediaUrl = effectiveMediaUrl;
  }
  if (msgType === 'photo' || msgType === 'image') {
    msgObj.isPhoto = true;
    msgObj.photoUrl = effectiveMediaUrl || firstNonEmpty(meta.photoUrl, meta.url);
    msgObj.photoRevealed = true;
    msgObj.fileName = firstNonEmpty(meta.fileName, meta.photoTitle, 'rasm.jpg');
  } else if (msgType === 'video') {
    msgObj.isVideo = true;
    msgObj.videoUrl = effectiveMediaUrl || firstNonEmpty(meta.videoUrl, meta.url);
    msgObj.fileName = firstNonEmpty(meta.fileName, meta.videoTitle, 'video.mp4');
  } else if (msgType === 'voice' || msgType === 'audio') {
    const resolvedVoiceUrl = effectiveMediaUrl || firstNonEmpty(meta.voiceSrc, meta.audioUrl, meta.url);
    const resolvedDur = firstNonEmpty(meta.voiceDur, meta.voiceDuration, meta.duration, '0:05');
    msgObj.isVoice = true;
    msgObj.voiceSrc = resolvedVoiceUrl;
    msgObj.audioUrl = resolvedVoiceUrl;
    msgObj.voiceDur = resolvedDur;
    msgObj.voiceDuration = resolvedDur;
    if (Number(meta.voiceSeconds) > 0) {
      msgObj.voiceSeconds = Number(meta.voiceSeconds);
    }
    if (Array.isArray(meta.voicePeaks) && meta.voicePeaks.length > 0) {
      msgObj.voicePeaks = meta.voicePeaks;
    }
  } else if (msgType === 'document' || msgType === 'file') {
    msgObj.isDoc = true;
    msgObj.docUrl = effectiveMediaUrl || firstNonEmpty(meta.docUrl, meta.url);
    msgObj.docName = firstNonEmpty(meta.docName, meta.fileName, 'Hujjat');
    msgObj.docSize = firstNonEmpty(meta.docSize, meta.sizeLabel, '');
  } else if (msgType === 'system') {
    msgObj.isSystem = true;
  }
}

/**
 * Fetches full platform state directly from Supabase REST in parallel.
 * Uses exact live PostgreSQL column names matching backend/internal/platform/store.go.
 */
export async function fetchPlatformStateDirect(teacherUUID: string): Promise<Record<string, any>> {
  const timeMeta = getTashkentTimeMeta();
  const [
    allUsersRes,
    allGroupsRes,
    allEnrollRes,
    allContacts,
    allUnits,
    allSchedule,
    allRecords,
    allExams,
    allWeeklyRatings,
    allPayments,
    allTickets,
    allKPI,
    allNotifs,
    allGroupMsgs,
    allDirectConvs,
    allDirectMsgs,
    allReactions,
    allReadReceipts,
    allOnlineStatus,
    allChatSettings,
    allMonthlyPayouts,
    allLibrary,
    allLibraryLikes,
    allCoinsLedger,
    allSupportSlots,
    allExtraCards,
  ] = await Promise.all([
    sbRest<any[]>('GET', 'users?select=*&order=created_at.asc'),
    sbRest<any[]>('GET', 'groups?select=*&order=lesson_start_time.asc'),
    sbRest<any[]>('GET', 'group_enrollments?select=*'),
    sbOptionalGet('student_parent_contacts?select=*'),
    sbOptionalGet('curriculum_units?select=*&order=unit_code.asc'),
    sbOptionalGet('group_lesson_schedule?select=*&order=lesson_date.asc'),
    sbOptionalGet('lesson_student_records?select=*&order=marked_at.asc'),
    sbOptionalGet('exams_and_quizzes?select=*&order=taken_at.desc'),
    sbOptionalGet('student_weekly_ratings?select=*&order=week_start_date.asc'),
    sbOptionalGet('student_tuition_payments?select=*&order=paid_at.desc'),
    sbOptionalGet('support_and_reception_tickets?select=*&order=created_at.desc'),
    sbOptionalGet('teacher_kpi_and_leaderboard?select=*&order=total_kpi_pct.desc'),
    sbOptionalGet('teacher_notifications?select=*&order=created_at.desc&limit=100'),
    sbOptionalGet('group_contextual_messages?select=*&order=created_at.asc'),
    sbOptionalGet('direct_conversations?select=*&order=last_message_at.desc'),
    sbOptionalGet('direct_messages?select=*&order=created_at.asc'),
    sbOptionalGet('message_reactions?select=*&order=created_at.asc'),
    sbOptionalGet('message_read_receipts?select=group_message_id,direct_message_id,user_id,read_at'),
    sbOptionalGet('user_online_status?select=user_id,is_online,last_seen_at'),
    teacherUUID
      ? sbOptionalGet(`chat_user_settings?user_id=eq.${encodeURIComponent(teacherUUID)}&select=*`)
      : sbOptionalGet('chat_user_settings?select=*'),
    sbOptionalGet('teacher_monthly_payouts?select=*&order=billing_month.desc'),
    sbOptionalGet('library_materials?select=*&order=created_at.desc'),
    sbOptionalGet('library_material_likes?select=material_id,user_id'),
    sbOptionalGet('coins_ledger?select=*&order=created_at.desc&limit=100'),
    sbOptionalGet('support_slots?select=*&order=slot_date.asc,slot_time.asc'),
    sbOptionalGet('teacher_payout_cards?select=*&order=created_at.desc'),
  ]);

  if (!allUsersRes.ok || !allGroupsRes.ok || !allEnrollRes.ok) {
    const failedParts = [
      !allUsersRes.ok ? `users(${allUsersRes.status})` : '',
      !allGroupsRes.ok ? `groups(${allGroupsRes.status})` : '',
      !allEnrollRes.ok ? `group_enrollments(${allEnrollRes.status})` : '',
    ].filter(Boolean);
    const firstErr =
      (!allUsersRes.ok && allUsersRes.errorText) ||
      (!allGroupsRes.ok && allGroupsRes.errorText) ||
      (!allEnrollRes.ok && allEnrollRes.errorText) ||
      'Supabase read failed';
    console.error(`[Supabase Core State Error] Failed tables: ${failedParts.join(', ')} — ${firstErr.slice(0, 300)}`);
    const err: any = new Error(
      "Ma'lumotlar bazasidan guruhlar va o'quvchilarni yuklab bo'lmadi. Aloqa yoki baza sozlamalarini tekshiring."
    );
    err.status = 503;
    throw err;
  }

  const allUsers = Array.isArray(allUsersRes.data) ? allUsersRes.data : [];
  const allGroups = Array.isArray(allGroupsRes.data) ? allGroupsRes.data : [];
  const allEnrollments = Array.isArray(allEnrollRes.data) ? allEnrollRes.data : [];

  const liveOnlineSet = new Set(getOnlineUserIds());
  const onlineStatusMap = new Map<string, { isOnline: boolean; lastSeenAt: string }>();
  for (const os of allOnlineStatus) {
    const ouid = strVal(os.user_id);
    if (ouid) {
      onlineStatusMap.set(ouid, {
        isOnline: boolVal(os.is_online, false),
        lastSeenAt: strVal(os.last_seen_at),
      });
    }
  }
  const formatLastSeenUz = (iso?: string): string => {
    if (!iso) return 'yaqinda onlayn edi';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'yaqinda onlayn edi';
    const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMin < 2) return 'hozirgina onlayn edi';
    if (diffMin < 60) return `${diffMin} daqiqa oldin`;
    const hhmm = d.toLocaleTimeString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Tashkent',
    });
    const datePart = d.toLocaleDateString('uz-UZ', {
      day: '2-digit',
      month: '2-digit',
      timeZone: 'Asia/Tashkent',
    });
    return `${datePart}, ${hhmm} da`;
  };
  const userMap = new Map<string, any>();
  const staffUsers: any[] = [];
  const viewerRow =
    allUsers.find((u) => strVal(u.user_id) === teacherUUID || strVal(u.display_code) === teacherUUID) || {};
  const viewerIsSuperAdmin = ['admin', 'super_admin', 'owner'].includes(strVal(viewerRow.role).toLowerCase());

  for (const u of allUsers) {
    const uid = strVal(u.user_id);
    if (uid) userMap.set(uid, u);
    const displayCode = strVal(u.display_code);
    const role = strVal(u.role).toLowerCase();
    // Strictly cloak hidden admin accounts from everyone except super-admins themselves
    if (u.is_hidden === true && !viewerIsSuperAdmin && uid !== teacherUUID) continue;
    const isOnlineNow = liveOnlineSet.has(uid) || (Boolean(displayCode) && liveOnlineSet.has(displayCode));
    const statusRow = onlineStatusMap.get(uid);
    const lastSeenIso = statusRow?.lastSeenAt || strVal(u.last_login_at);
    if (role !== 'student' && role !== 'parent') {
      staffUsers.push({
        id: firstNonEmpty(displayCode, uid),
        uuid: uid,
        name: firstNonEmpty(u.full_name, 'Xodim'),
        role: mapRoleLabel(role),
        dbRole: role,
        phone: strVal(u.phone),
        avatar: normalizeStoredAvatarUrl(u.avatar_gcs_url),
        branch: firstNonEmpty(u.branch_name, 'Asosiy filial'),
        online: isOnlineNow,
        lastSeenAt: lastSeenIso || undefined,
        lastSeen: isOnlineNow ? 'Hozir onlayn' : formatLastSeenUz(lastSeenIso),
      });
    }
  }

  const currentUserRow =
    userMap.get(teacherUUID) ||
    allUsers.find((u) => strVal(u.display_code) === teacherUUID) ||
    {};
  const currentTeacherUUID = strVal(currentUserRow.user_id) || teacherUUID;
  const currentRole = strVal(currentUserRow.role).toLowerCase();
  const isCenterWide = ['admin', 'director', 'reception'].includes(currentRole);

  const teacherProfile = mapUserRowToProfile(currentUserRow);

  // Scope groups strictly to authenticated teacher unless center-wide admin
  const scopedGroupsRaw = allGroups.filter(
    (g) =>
      g.is_active !== false &&
      (isCenterWide ||
        strVal(g.main_teacher_id) === currentTeacherUUID ||
        strVal(g.support_teacher_id) === currentTeacherUUID)
  );

  const todaySchedByGroup = new Map<string, any>();
  for (const sc of allSchedule) {
    if (strVal(sc.lesson_date).startsWith(timeMeta.tashkentDateIso)) {
      todaySchedByGroup.set(strVal(sc.group_id), sc);
    }
  }

  const unitById = new Map<string, any>();
  for (const u of allUnits) unitById.set(strVal(u.unit_id), u);

  const contactByStudent = new Map<string, any>();
  for (const c of allContacts) contactByStudent.set(strVal(c.student_id), c);

  // Build latest exam scores by student
  const examsByStudent = new Map<string, { quiz: number; mock: number; main: number }>();
  for (const ex of allExams) {
    const sid = strVal(ex.student_id);
    if (!sid) continue;
    const cur = examsByStudent.get(sid) || { quiz: 0, mock: 0, main: 0 };
    const eType = strVal(ex.exam_type).toLowerCase();
    const sc = Math.round(numVal(ex.score_pct, 0));
    if (eType === 'weekly_quiz' && cur.quiz === 0) cur.quiz = sc;
    else if (eType === 'mock_exam' && cur.mock === 0) cur.mock = sc;
    else if (eType === 'unit_end_main_exam' && cur.main === 0) cur.main = sc;
    examsByStudent.set(sid, cur);
  }

  const scheduleDateById = new Map<string, string>();
  for (const sc of allSchedule) {
    const scId = strVal(sc.schedule_id);
    const lDate = strVal(sc.lesson_date).slice(0, 10);
    if (scId && lDate) scheduleDateById.set(scId, lDate);
  }

  // Group records by today + historical stats & per-date attendance timeline per student
  const todayRecordByKey = new Map<string, any>();
  const studentAttStats = new Map<string, { total: number; attended: number; hwSum: number; hwCount: number }>();
  const studentAttTimeline = new Map<string, Array<{ lessonDate: string; attendance: string }>>();
  for (const r of allRecords) {
    const gid = strVal(r.group_id);
    const sid = strVal(r.student_id);
    const ts = todaySchedByGroup.get(gid);
    if (ts && strVal(r.schedule_id) === strVal(ts.schedule_id)) {
      todayRecordByKey.set(`${gid}:${sid}`, r);
    }
    const stat = studentAttStats.get(sid) || { total: 0, attended: 0, hwSum: 0, hwCount: 0 };
    const attLow = strVal(r.attendance).toLowerCase();
    if (attLow) {
      stat.total++;
      if (attLow === 'present' || attLow === 'late') stat.attended++;
      const lDate =
        scheduleDateById.get(strVal(r.schedule_id)) ||
        strVal(r.marked_at).slice(0, 10) ||
        timeMeta.tashkentDateIso;
      const arr = studentAttTimeline.get(sid) || [];
      arr.push({ lessonDate: lDate, attendance: attLow });
      studentAttTimeline.set(sid, arr);
    }
    if (r.ai_homework_score_pct !== null && r.ai_homework_score_pct !== undefined) {
      stat.hwSum += numVal(r.ai_homework_score_pct, 0);
      stat.hwCount++;
    }
    studentAttStats.set(sid, stat);
  }

  // Weekly ratings by group
  const weeklyPtsByGroup = new Map<string, number[]>();
  for (const wr of allWeeklyRatings) {
    const gid = strVal(wr.group_id);
    if (!gid) continue;
    const arr = weeklyPtsByGroup.get(gid) || [];
    arr.push(Math.round(numVal(wr.rating_pct ?? wr.avg_rating_pct, 0)));
    weeklyPtsByGroup.set(gid, arr);
  }

  // Hydrate Single Source of Truth from group_unit_progress so Home/Journal/Homework/Darslarim match on first paint
  const unitProgressRows = isUUID(currentTeacherUUID)
    ? await sbOptionalGet(
        `group_unit_progress?teacher_id=eq.${encodeURIComponent(currentTeacherUUID)}&order=updated_at.desc&limit=100`
      )
    : [];
  const unitProgressByGroup = new Map<string, any>();
  for (const row of unitProgressRows) {
    const key = strVal(row.group_id);
    if (key && !unitProgressByGroup.has(key)) {
      unitProgressByGroup.set(key, row);
    }
  }

  const groupByUUID = new Map<string, any>();
  const groups: any[] = scopedGroupsRaw.map((g, idx) => {
    const gid = strVal(g.group_id);
    const code = firstNonEmpty(g.group_code, `GRP-${idx + 1}`);
    const customDays = stringSliceVal(g.custom_days_list);
    const sched = mapScheduleInputToDB(strVal(g.schedule_type), customDays);
    const dur = numVal(g.lesson_duration_min, 90) || 90;
    const tInfo = formatTimeRangeDisplay(strVal(g.lesson_start_time), dur);
    const { displayLabel: levelLabel } = mapLevelInputToDB(strVal(g.level));
    const unitObj = unitById.get(strVal(g.current_unit_id));
    const progRow = unitProgressByGroup.get(code) || unitProgressByGroup.get(gid) || null;
    let unitCode = firstNonEmpty(g.current_unit_code, unitObj?.unit_code);
    let mergedCodes = stringSliceVal(g.merged_unit_codes);
    if (progRow) {
      const pCurr = Math.max(1, numVal(progRow.current_unit, 1));
      const pExtras = Array.isArray(progRow.extra_units) ? progRow.extra_units : [];
      const pMeta = pExtras.find((e: any) => e?.id === '__merged_units__');
      const pMerged = Array.isArray(pMeta?.mergedUnits)
        ? pMeta.mergedUnits.map((n: any) => Number(n)).filter((n: number) => n >= pCurr)
        : [];
      unitCode = pMerged.length > 1 ? `Unit ${pMerged[0]}–${pMerged[pMerged.length - 1]}` : `Unit ${pCurr}`;
      mergedCodes = pMerged.length > 1 ? pMerged.map((n: number) => `Unit ${n}`) : [];
    }
    const unitTitle = firstNonEmpty(progRow?.book_title ? '' : g.current_unit_title, unitObj?.title);
    const unitTopic = firstNonEmpty(g.current_unit_topic, unitObj?.ai_prompt_context, unitObj?.topic_description);
    const isLiveNow = boolVal(g.is_live_now, false);
    const isPinnedNow = boolVal(g.is_pinned, false);
    const monthlyPrice = numVal(g.monthly_price_som, 500000);
    const chartPts = (weeklyPtsByGroup.get(gid) || []).slice(-6);

    const grpObj: Record<string, any> = {
      id: code,
      uuid: gid,
      code,
      name: code,
      direction: firstNonEmpty(g.direction, 'General English'),
      level: levelLabel,
      days: sched.daysUz,
      daysUz: sched.daysUz,
      daysList: sched.daysList,
      scheduleDays: sched.daysList,
      scheduleType: sched.dbEnum,
      sched: sched.sched,
      cat: sched.cat,
      time: tInfo.range,
      startTime: tInfo.startHHMM,
      durationMin: dur,
      sortMin: tInfo.sortMin,
      room: firstNonEmpty(g.room_number, '1-xona'),
      price: monthlyPrice,
      monthlyPrice,
      teacherSharePct:
        g.teacher_share_pct !== null &&
        g.teacher_share_pct !== undefined &&
        g.teacher_share_pct !== '' &&
        Number.isFinite(Number(g.teacher_share_pct))
          ? Number(g.teacher_share_pct)
          : null,
      pinned: isPinnedNow,
      isPinned: isPinnedNow,
      live: isLiveNow,
      isLive: isLiveNow,
      startDate: strVal(g.start_date).slice(0, 10) || strVal(g.created_at).slice(0, 10) || timeMeta.tashkentDateIso,
      currentUnitId: strVal(g.current_unit_id),
      unit: unitCode ? `${levelLabel} • ${unitCode}` : levelLabel,
      unitCode,
      unitTitle,
      unitTopic,
      mergedUnitCodes: mergedCodes.length > 1 ? mergedCodes : [],
      rating: Math.round(numVal(g.group_rating_pct, 0)),
      avgRating: Math.round(numVal(g.group_rating_pct, 0)),
      att: 0,
      attPct: 0,
      hwPct: 0,
      students: 0,
      studentsCount: 0,
      paidCount: 0,
      debtCount: 0,
      teacherId: strVal(g.main_teacher_id),
      teacherUuid: strVal(g.main_teacher_id),
      mainTeacherId: strVal(g.main_teacher_id),
      chartPts,
      skills: [0, 0, 0, 0],
      unmarkedCount: 0,
      unmarkedNames: [] as string[],
      attendanceReminder: '',
    };
    groupByUUID.set(gid, grpObj);
    return grpObj;
  });

  // Students strictly inside scoped groups (exact store.go schema!)
  const students: any[] = [];
  const studentByUUID = new Map<string, any>();
  const groupStats = new Map<
    string,
    {
      activeCount: number;
      ratingSum: number;
      attSum: number;
      hwSum: number;
      paidCount: number;
      debtCount: number;
      unmarkedNames: string[];
    }
  >();

  for (const enr of allEnrollments) {
    const gid = strVal(enr.group_id);
    const grp = groupByUUID.get(gid);
    if (!grp) continue;
    const statusTag = firstNonEmpty(enr.status_tag, 'active').toLowerCase();
    const isArchived = statusTag === 'black_list' || statusTag === 'dropped' || statusTag === 'archived';
    const isTrial = statusTag === 'new_trial' || statusTag === 'trial_period';
    const sid = strVal(enr.student_id);
    const uRow = userMap.get(sid) || {};
    const contact = contactByStudent.get(sid) || {};
    const rec = todayRecordByKey.get(`${gid}:${sid}`);
    const hist = studentAttStats.get(sid) || { total: 0, attended: 0, hwSum: 0, hwCount: 0 };
    const exams = examsByStudent.get(sid) || { quiz: 0, mock: 0, main: 0 };

    const attUi = rec ? normalizeAttendanceForUI(strVal(rec.attendance)) : 'unmarked';
    const isAttMarked = Boolean(rec && strVal(rec.attendance));
    const attPct = hist.total > 0 ? Math.round((hist.attended / hist.total) * 100) : 0;
    const todayHw =
      rec && rec.ai_homework_score_pct !== null && rec.ai_homework_score_pct !== undefined
        ? Math.round(numVal(rec.ai_homework_score_pct, 0))
        : hist.hwCount > 0
          ? Math.round(hist.hwSum / hist.hwCount)
          : 0;
    const ratingVal = Math.round(numVal(enr.rolling_rating_pct, 0));
    const payStatusRaw = firstNonEmpty(enr.payment_status, 'paid').toLowerCase();
    const paidUntilIso = strVal(enr.paid_until_date).slice(0, 10);
    const isPastDueDate = Boolean(
      !isTrial && paidUntilIso && /^\d{4}-\d{2}-\d{2}$/.test(paidUntilIso) && paidUntilIso < timeMeta.tashkentDateIso
    );
    const isPaid =
      isTrial ||
      ((payStatusRaw === 'paid' || payStatusRaw === 'active') && !isPastDueDate);
    const remLessons = Math.max(0, Math.round(numVal(enr.remaining_paid_lessons, isPaid ? 12 : 0)));
    const quota = Math.max(1, Math.round(numVal(enr.monthly_lessons_quota, 12)));
    const debtAmt = isPaid ? 0 : Math.max(0, Math.round(numVal(enr.debt_amount_som, grp.price) || grp.price));

    const manualXavf = boolVal(enr.is_xavf_flagged, false);
    const manualNazorat = boolVal(enr.is_nazorat_flagged, false);
    const riskEval = evaluateStudentRiskFlags({
      attendanceHistory: studentAttTimeline.get(sid) || [],
      todayDateIso: timeMeta.tashkentDateIso,
      hwPct: todayHw,
      hasHomeworkData:
        hist.hwCount > 0 ||
        (rec !== undefined && rec?.ai_homework_score_pct !== null && rec?.ai_homework_score_pct !== undefined),
      rating: ratingVal,
      isPaid,
      isTrial,
      paidUntilIso,
      manualXavf,
      manualNazorat,
    });
    const isXavf = riskEval.isXavf;
    const isNazorat = riskEval.isNazorat;

    const fatherName = strVal(contact.father_name);
    const fatherPhone = strVal(contact.father_phone);
    const motherName = strVal(contact.mother_name);
    const motherPhone = strVal(contact.mother_phone);
    const primaryRel = firstNonEmpty(contact.primary_parent_relation, 'father');
    const parentName = formatParentDisplayName(fatherName, motherName, primaryRel);
    const parentPhone =
      primaryRel === 'mother'
        ? firstNonEmpty(motherPhone, fatherPhone)
        : firstNonEmpty(fatherPhone, motherPhone);
    const parentTg = strVal(contact.parent_telegram);
    const rawPhone = strVal(uRow.phone);
    const cleanPhone = rawPhone.startsWith('no-phone:') ? '' : rawPhone;
    const lastPayIso = strVal(enr.last_payment_date);
    const fullName = firstNonEmpty(uRow.full_name, "O'quvchi");
    const actGrade = rec ? Math.round(numVal(rec.activity_grade_1_5, 0)) : 0;

    const joinedAtIso = firstNonEmpty(enr.enrolled_at, uRow.created_at).slice(0, 10);
    const fullStuTimeline = (studentAttTimeline.get(sid) || []).filter((e) => {
      if (!e.lessonDate) return false;
      if (e.lessonDate > timeMeta.tashkentDateIso) return false;
      if (joinedAtIso && /^\d{4}-\d{2}-\d{2}$/.test(joinedAtIso) && e.lessonDate < joinedAtIso) return false;
      return true;
    });
    let stuPresentCnt = 0;
    let stuExcusedCnt = 0;
    let stuUnexcusedCnt = 0;
    for (const te of fullStuTimeline) {
      const a = strVal(te.attendance).toLowerCase();
      if (a === 'present' || a === 'late') stuPresentCnt++;
      else if (a === 'excused' || a === 'excused_support') stuExcusedCnt++;
      else if (a === 'absent') stuUnexcusedCnt++;
    }
    const stuObj = {
      id: firstNonEmpty(uRow.display_code, sid),
      uuid: sid,
      enrollmentId: strVal(enr.enrollment_id),
      name: fullName,
      phone: cleanPhone,
      avatar: normalizeStoredAvatarUrl(uRow.avatar_gcs_url),
      group: grp.id,
      groupId: grp.id,
      groupUuid: gid,
      level: grp.level,
      att: attUi,
      attendance: attUi,
      isAttendanceMarked: isAttMarked,
      attReason: rec ? strVal(rec.attendance_reason) : '',
      absenceReason: rec ? strVal(rec.attendance_reason) : '',
      attMarkedCount: rec ? Math.round(numVal(rec.attendance_change_count, 0)) : 0,
      attendanceChangeCount: rec ? Math.round(numVal(rec.attendance_change_count, 0)) : 0,
      joinedAt: firstNonEmpty(enr.enrolled_at, uRow.created_at),
      presentCount: stuPresentCnt,
      absentCount: stuExcusedCnt + stuUnexcusedCnt,
      excusedCount: stuExcusedCnt,
      unexcusedCount: stuUnexcusedCnt,
      attendanceHistory: fullStuTimeline.slice(0, 30),
      attPct,
      act: actGrade,
      grade: actGrade,
      hwDone: todayHw >= 50,
      hwPct: todayHw,
      coins: Math.round(numVal(uRow.total_coins, 0)),
      rating: ratingVal,
      paid: isPaid,
      pay: isPaid ? 'paid' : 'debt',
      finance: isPaid ? 'paid' : 'unpaid',
      paymentStatus: isPaid ? 'paid' : payStatusRaw === 'paid' ? 'overdue_locked' : payStatusRaw,
      paidUntil: paidUntilIso,
      dueDate: formatFullDisplayDateUz(paidUntilIso),
      nextPaymentDate: paidUntilIso,
      lastPaymentDate: lastPayIso,
      paymentOverdueDays: riskEval.paymentOverdueDays,
      remainingPaidLessons: remLessons,
      monthlyLessonsQuota: quota,
      price: grp.price,
      fee: grp.price,
      tuitionFee: grp.price,
      debt: debtAmt,
      debtAmount: debtAmt,
      risk: isXavf || statusTag === 'risk_group',
      redlist: statusTag === 'red_list' || (ratingVal > 0 && ratingVal < 60),
      isTrial,
      isArchived,
      status: statusTag,
      statusTag,
      flagged: isXavf,
      isPotentialFail: isXavf,
      isXavfFlagged: isXavf,
      autoXavf: riskEval.autoXavf,
      manualXavf,
      xavfReasons: riskEval.xavfReasons,
      warned: isNazorat,
      isWatchlist: isNazorat,
      isNazoratFlagged: isNazorat,
      autoNazorat: riskEval.autoNazorat,
      manualNazorat,
      nazoratReasons: riskEval.nazoratReasons,
      riskExplanation: riskEval.riskExplanation,
      unexcusedAbsencesLast14Days: riskEval.unexcusedAbsencesLast14Days,
      consecutiveAbsences: riskEval.consecutiveAbsences,
      watchlistReason: firstNonEmpty(strVal(enr.lost_reason), riskEval.nazoratReasons[0] || ''),
      weak: firstNonEmpty(enr.main_weak_topic, 'Belgilanmagan'),
      weakTopic: firstNonEmpty(enr.main_weak_topic, 'Belgilanmagan'),
      lastQuizScore: exams.quiz,
      mockExamScore: exams.mock,
      mainExamScore: exams.main,
      scores: {
        hwPct: todayHw,
        quiz: exams.quiz,
        mock: exams.mock,
        main: exams.main,
      },
      fatherName,
      fatherPhone,
      motherName,
      motherPhone,
      primaryParentRelation: primaryRel,
      parentName,
      parentPhone,
      parentTg,
      parentTelegram: parentTg,
      online: liveOnlineSet.has(sid) || (Boolean(strVal(uRow.display_code)) && liveOnlineSet.has(strVal(uRow.display_code))),
      isVerifiedStudent: Boolean(uRow.is_verified_student),
      verifiedBadgeReason: strVal(uRow.verified_badge_reason || ''),
      verifiedAt: strVal(uRow.verified_at || ''),
      lastSeenAt: onlineStatusMap.get(sid)?.lastSeenAt || strVal(uRow.last_login_at) || undefined,
      lastSeen:
        liveOnlineSet.has(sid) || (Boolean(strVal(uRow.display_code)) && liveOnlineSet.has(strVal(uRow.display_code)))
          ? 'Hozir onlayn'
          : formatLastSeenUz(onlineStatusMap.get(sid)?.lastSeenAt || strVal(uRow.last_login_at)),
    };
    students.push(stuObj);
    studentByUUID.set(sid, stuObj);

    if (!isArchived) {
      const st = groupStats.get(gid) || {
        activeCount: 0,
        ratingSum: 0,
        attSum: 0,
        hwSum: 0,
        paidCount: 0,
        debtCount: 0,
        unmarkedNames: [],
      };
      st.activeCount++;
      st.ratingSum += ratingVal;
      st.attSum += attPct;
      st.hwSum += todayHw;
      if (isPaid) st.paidCount++;
      else st.debtCount++;
      if (!isAttMarked) st.unmarkedNames.push(fullName);
      groupStats.set(gid, st);
    }
  }

  // Hydrate group aggregate metrics & unmarked reminders
  for (const grp of groups) {
    const st = groupStats.get(grp.uuid);
    if (!st) continue;
    grp.students = st.activeCount;
    grp.studentsCount = st.activeCount;
    grp.paidCount = st.paidCount;
    grp.debtCount = st.debtCount;
    if (st.activeCount > 0) {
      const avgR = Math.round(st.ratingSum / st.activeCount);
      if (avgR > 0) {
        grp.rating = avgR;
        grp.avgRating = avgR;
      }
      grp.att = Math.round(st.attSum / st.activeCount);
      grp.attPct = grp.att;
      grp.hwPct = Math.round(st.hwSum / st.activeCount);
    }
    const unmarked = buildUnmarkedSummary(st.activeCount, st.unmarkedNames);
    grp.unmarkedCount = unmarked.unmarkedCount;
    grp.unmarkedNames = unmarked.unmarkedNames;
    grp.attendanceReminder = unmarked.reminderText;
  }

  // Reactions & Read Receipts grouped by message
  const readByGroupMsgUsers = new Map<string, Set<string>>();
  const readByDirectMsgUsers = new Map<string, Set<string>>();
  for (const rr of allReadReceipts) {
    const rUid = strVal(rr.user_id);
    if (!rUid) continue;
    const gmid = strVal(rr.group_message_id);
    const dmid = strVal(rr.direct_message_id);
    if (gmid) {
      let s = readByGroupMsgUsers.get(gmid);
      if (!s) {
        s = new Set<string>();
        readByGroupMsgUsers.set(gmid, s);
      }
      s.add(rUid);
    }
    if (dmid) {
      let s = readByDirectMsgUsers.get(dmid);
      if (!s) {
        s = new Set<string>();
        readByDirectMsgUsers.set(dmid, s);
      }
      s.add(rUid);
    }
  }
  const hasOtherReader = (readerSet: Set<string> | undefined, senderId: string) => {
    if (!readerSet || readerSet.size === 0) return false;
    for (const rUid of readerSet) {
      if (rUid !== senderId) return true;
    }
    return false;
  };
  const reactionsByGroupMsg = new Map<string, any[]>();
  const reactionsByDirectMsg = new Map<string, any[]>();
  for (const rx of allReactions) {
    const gmid = strVal(rx.group_message_id);
    const dmid = strVal(rx.direct_message_id);
    const emojiVal = firstNonEmpty(rx.reaction_value, rx.emoji);
    const entry = {
      emoji: emojiVal,
      value: emojiVal,
      kind: firstNonEmpty(rx.reaction_kind, 'emoji'),
      userId: strVal(rx.user_id),
      userName: firstNonEmpty(userMap.get(strVal(rx.user_id))?.full_name, 'Foydalanuvchi'),
      userAvatar: normalizeStoredAvatarUrl(userMap.get(strVal(rx.user_id))?.avatar_gcs_url),
    };
    if (gmid) {
      const list = reactionsByGroupMsg.get(gmid) || [];
      list.push(entry);
      reactionsByGroupMsg.set(gmid, list);
    }
    if (dmid) {
      const list = reactionsByDirectMsg.get(dmid) || [];
      list.push(entry);
      reactionsByDirectMsg.set(dmid, list);
    }
  }

  const groupReactions = (list: any[] = []) => {
    const byEmoji = new Map<string, any[]>();
    for (const item of list) {
      if (!item.emoji) continue;
      const arr = byEmoji.get(item.emoji) || [];
      arr.push({
        id: item.userId,
        name: item.userName,
        avatar: item.userAvatar || '',
        isMine: item.userId === currentTeacherUUID,
      });
      byEmoji.set(item.emoji, arr);
    }
    return Array.from(byEmoji.entries()).map(([emoji, users]) => ({
      emoji,
      value: emoji,
      count: users.length,
      users,
    }));
  };

  // Chat messages
  const convById = new Map<string, any>();
  for (const c of allDirectConvs) convById.set(strVal(c.conversation_id), c);

  const chatMessages: Record<string, any[]> = {};
  const extractDateIso = (isoStr: string): string => {
    if (!isoStr) return timeMeta.tashkentDateIso;
    const d = new Date(isoStr);
    if (!Number.isNaN(d.getTime())) {
      const shifted = new Date(d.getTime() + 5 * 60 * 60 * 1000);
      return shifted.toISOString().slice(0, 10);
    }
    const m = isoStr.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : timeMeta.tashkentDateIso;
  };

  for (const msg of allGroupMsgs) {
    if (isMessageHiddenForUser(msg, currentTeacherUUID)) continue;
    const gid = strVal(msg.group_id);
    const grp = groupByUUID.get(gid);
    if (!grp && !isCenterWide) continue;
    const key = firstNonEmpty(grp?.id, gid);
    const msgId = strVal(msg.message_id);
    const senderUUID = firstNonEmpty(msg.sender_user_id, msg.sender_id);
    const sender = userMap.get(senderUUID) || {};
    const isMe = senderUUID === currentTeacherUUID;
    const ts = firstNonEmpty(msg.created_at, msg.sent_at);
    const msgType = firstNonEmpty(msg.message_type, 'text');
    const mediaUrl = strVal(msg.media_url);
    const obj: Record<string, any> = {
      id: msgId,
      dbTable: 'group_contextual_messages',
      sender: firstNonEmpty(sender.full_name, 'Foydalanuvchi'),
      senderId: senderUUID,
      role: mapRoleLabel(strVal(sender.role)),
      avatar: normalizeStoredAvatarUrl(sender.avatar_gcs_url),
      me: isMe,
      mine: isMe,
      text: strVal(msg.message_text),
      type: msgType,
      mediaUrl,
      mediaMeta: msg.media_meta || {},
      replyToId: strVal(msg.reply_to_message_id),
      clientMsgId: firstNonEmpty(msg.client_msg_id, msg.media_meta?.clientMsgId),
      date: extractDateIso(ts),
      time: extractHHMM(ts),
      sentAt: ts,
      createdAt: ts,
      status: hasOtherReader(readByGroupMsgUsers.get(msgId), senderUUID) ? 'read' : 'sent',
      reactions: groupReactions(reactionsByGroupMsg.get(msgId)),
      edited: boolVal(msg.is_edited, false),
      editedAt: strVal(msg.edited_at),
    };
    enrichChatMediaFields(obj, msgType, mediaUrl, msg.media_meta, strVal(msg.storage_path));
    chatMessages[key] = chatMessages[key] || [];
    chatMessages[key].push(obj);
  }

  for (const msg of allDirectMsgs) {
    if (isMessageHiddenForUser(msg, currentTeacherUUID)) continue;
    const msgId = strVal(msg.message_id);
    const senderUUID = firstNonEmpty(msg.sender_user_id, msg.sender_id);
    const convId = strVal(msg.conversation_id);
    let key = strVal(msg.chat_key);
    const conv = convById.get(convId);
    if (conv) {
      const lowId = strVal(conv.user_low_id);
      const highId = strVal(conv.user_high_id);
      if (lowId !== currentTeacherUUID && highId !== currentTeacherUUID && !isCenterWide) continue;
      if (lowId === currentTeacherUUID && highId === currentTeacherUUID) {
        key = 'saved';
      } else {
        const peerUUID = highId === currentTeacherUUID ? lowId : highId;
        const peerUser = userMap.get(peerUUID);
        key = firstNonEmpty(studentByUUID.get(peerUUID)?.id, peerUser?.display_code, peerUUID);
      }
    } else {
      const recipUUID = firstNonEmpty(msg.recipient_user_id, msg.recipient_id);
      if (senderUUID !== currentTeacherUUID && recipUUID !== currentTeacherUUID && !isCenterWide) {
        continue;
      }
      if (!key) {
        const peerUUID = senderUUID === currentTeacherUUID ? recipUUID : senderUUID;
        if (peerUUID === currentTeacherUUID) {
          key = 'saved';
        } else {
          const peerUser = userMap.get(peerUUID);
          key = firstNonEmpty(studentByUUID.get(peerUUID)?.id, peerUser?.display_code, peerUUID);
        }
      }
    }
    if (!key) continue;
    const sender = userMap.get(senderUUID) || {};
    const isMe = senderUUID === currentTeacherUUID;
    const ts = firstNonEmpty(msg.created_at, msg.sent_at);
    const msgType = firstNonEmpty(msg.message_type, 'text');
    const mediaUrl = strVal(msg.media_url);
    const obj: Record<string, any> = {
      id: msgId,
      conversationId: convId,
      dbTable: 'direct_messages',
      sender: firstNonEmpty(sender.full_name, 'Foydalanuvchi'),
      senderId: senderUUID,
      role: mapRoleLabel(strVal(sender.role)),
      avatar: normalizeStoredAvatarUrl(sender.avatar_gcs_url),
      me: isMe,
      mine: isMe,
      text: strVal(msg.message_text),
      type: msgType,
      mediaUrl,
      mediaMeta: msg.media_meta || {},
      replyToId: strVal(msg.reply_to_message_id),
      clientMsgId: firstNonEmpty(msg.client_msg_id, msg.media_meta?.clientMsgId),
      date: extractDateIso(ts),
      time: extractHHMM(ts),
      sentAt: ts,
      createdAt: ts,
      status: hasOtherReader(readByDirectMsgUsers.get(msgId), senderUUID) ? 'read' : 'sent',
      reactions: groupReactions(reactionsByDirectMsg.get(msgId)),
      edited: boolVal(msg.is_edited, false),
      editedAt: strVal(msg.edited_at),
    };
    enrichChatMediaFields(obj, msgType, mediaUrl, msg.media_meta, strVal(msg.storage_path));
    chatMessages[key] = chatMessages[key] || [];
    chatMessages[key].push(obj);
  }

  const chatSettings: Record<string, any> = {};
  for (const cs of allChatSettings) {
    const ck = strVal(cs.chat_key);
    if (!ck) continue;
    chatSettings[ck] = {
      isPinned: boolVal(cs.is_pinned, false),
      isMuted: boolVal(cs.is_muted, false),
      isArchived: boolVal(cs.is_archived, false),
      autoDeleteTtl: numVal(cs.auto_delete_ttl, 0),
      chatTheme: strVal(cs.chat_theme),
      lastReadAt: strVal(cs.last_read_at),
    };
  }

  // Library materials
  const likesCount = new Map<string, number>();
  const likedByMe = new Set<string>();
  for (const lk of allLibraryLikes) {
    const mid = strVal(lk.material_id);
    if (!mid) continue;
    likesCount.set(mid, (likesCount.get(mid) || 0) + 1);
    if (strVal(lk.user_id) === currentTeacherUUID) likedByMe.add(mid);
  }
  const libraryMaterials = allLibrary.map((m) => {
    const mid = strVal(m.material_id);
    const { desc, meta } = decodeLibraryMeta(strVal(m.description_text));
    const authorUUID = strVal(m.author_user_id);
    const callerLibRole = strVal(userMap.get(currentTeacherUUID)?.role).toLowerCase();
    const isPrivilegedLibAdmin = ['admin', 'director', 'super_admin', 'owner'].includes(callerLibRole);
    const isOwner = Boolean(currentTeacherUUID && authorUUID === currentTeacherUUID);
    return {
      id: mid,
      kind: firstNonEmpty(m.kind, 'book'),
      source: firstNonEmpty(m.source_type, 'teacher'),
      title: strVal(m.title),
      level: firstNonEmpty(m.level_label, 'Pre-Intermediate'),
      levelBadge: firstNonEmpty(m.level_label, 'Pre-Intermediate'),
      author: firstNonEmpty(m.author_name, 'Ustoz'),
      authorRole: firstNonEmpty(m.author_role, 'Ustoz'),
      uploadedBy: authorUUID,
      isOwner,
      is_owner: isOwner,
      canDelete: isOwner || isPrivilegedLibAdmin,
      duration: firstNonEmpty(m.duration_label, 'PDF'),
      pagesCount: numVal(m.pages_count, 1),
      desc,
      cover: strVal(m.cover_url),
      fileUrl: strVal(m.file_url),
      fileName: strVal(meta.fileName),
      fileSize: strVal(meta.fileSize),
      videoUrl: firstNonEmpty(meta.videoUrl, m.file_url),
      quizQuestions: meta.quizQuestions,
      subject: firstNonEmpty(meta.subject, 'Ingliz tili'),
      timeLimitMin: numVal(meta.timeLimitMin, 30),
      passScorePct: numVal(meta.passScorePct, 70),
      testMode: firstNonEmpty(meta.testMode, 'manual'),
      answerKey: meta.answerKey,
      totalQuestions: numVal(meta.totalQuestions, 0),
      isRecommended: boolVal(m.is_recommended, false),
      isPrimary: boolVal(m.is_recommended, false),
      likes: likesCount.get(mid) ?? numVal(m.likes_count, 0),
      likedByMe: likedByMe.has(mid),
      views: numVal(m.views_count, 0),
      createdAt: strVal(m.created_at),
    };
  });

  // Notifications for current teacher (exact columns: title_text, body_text, category_tag)
  const notifications = allNotifs
    .filter((n) => !n.teacher_id || strVal(n.teacher_id) === currentTeacherUUID || isCenterWide)
    .map((n) => {
      const title = firstNonEmpty(n.title_text, n.title, 'Bildirishnoma');
      const bodyText = firstNonEmpty(n.body_text, n.message, '');
      const rawTag = firstNonEmpty(n.category_tag, n.category, 'Xabarnoma');
      const normalizedCategory = classifyNotificationCategory(rawTag, `${title} ${bodyText}`);
      const grpRef = groupByUUID.get(strVal(n.group_id));
      const isRead = boolVal(n.is_read, false);
      return {
        id: strVal(n.notification_id || n.id),
        name: title,
        title,
        text: bodyText,
        tag: rawTag,
        tagColor: getNotifTagColor(normalizedCategory),
        category: normalizedCategory,
        type: normalizedCategory,
        groupCode: grpRef?.id || '',
        read: isRead,
        unread: !isRead,
        time: extractHHMM(n.created_at),
        createdAt: strVal(n.created_at),
      };
    });

  // Monthly payouts
  const monthlyPayouts = allMonthlyPayouts
    .filter((mp) => strVal(mp.teacher_id) === currentTeacherUUID || isCenterWide)
    .map((mp) => ({
      id: strVal(mp.payout_id),
      groupId: firstNonEmpty(groupByUUID.get(strVal(mp.group_id))?.id, mp.group_id),
      groupUuid: strVal(mp.group_id),
      billingMonth: strVal(mp.billing_month),
      appliedSharePct:
        mp.applied_share_pct !== null &&
        mp.applied_share_pct !== undefined &&
        mp.applied_share_pct !== ''
          ? numVal(mp.applied_share_pct, 0)
          : null,
      grossCollected: numVal(mp.gross_collected_som, 0),
      refunded: numVal(mp.refunded_som, 0),
      paymentsCount: numVal(mp.payments_count, 0),
      teacherAmountSom: numVal(mp.teacher_amount_som, 0),
      status: firstNonEmpty(mp.status, 'draft'),
      paidAt: strVal(mp.paid_at),
      note: strVal(mp.note),
    }));

  // Ranking / KPI — 100% REAL live PostgreSQL aggregate computation (zero stale/seed scores!)
  const realTeacherRows = allUsers
    .filter((u) => {
      const r = strVal(u.role).toLowerCase();
      return (r === 'main_teacher' || r === 'support_teacher') && u.is_active !== false;
    })
    .map((u) => {
      const tid = strVal(u.user_id);
      const tGroups = allGroups.filter(
        (g) => g.is_active !== false && (strVal(g.main_teacher_id) === tid || strVal(g.support_teacher_id) === tid)
      );
      const tGroupIds = new Set(tGroups.map((g) => strVal(g.group_id)));
      const tEnrollments = allEnrollments.filter((e) => {
        if (!tGroupIds.has(strVal(e.group_id))) return false;
        const st = firstNonEmpty(e.status_tag, 'active').toLowerCase();
        return st !== 'black_list' && st !== 'dropped' && st !== 'archived';
      });
      const activeStudentIds = Array.from(new Set(tEnrollments.map((e) => strVal(e.student_id))));
      const totalEnrCount = tEnrollments.length;

      let ratingSum = 0;
      let ratingCnt = 0;
      let attTot = 0;
      let attPres = 0;
      let hwSum = 0;
      let hwCnt = 0;

      for (const e of tEnrollments) {
        const rv = numVal(e.rolling_rating_pct, 0);
        if (rv > 0) {
          ratingSum += rv;
          ratingCnt++;
        }
        const h = studentAttStats.get(strVal(e.student_id));
        if (h) {
          attTot += h.total;
          attPres += h.attended;
          if (h.hwCount > 0) {
            hwSum += h.hwSum;
            hwCnt += h.hwCount;
          }
        }
      }

      const avgStudentScore = ratingCnt > 0 ? Math.round(ratingSum / ratingCnt) : 0;
      const attendancePct = attTot > 0 ? Math.round((attPres / attTot) * 100) : 0;
      const hwPct = hwCnt > 0 ? Math.round(hwSum / hwCnt) : 0;
      const allTeacherEnrs = allEnrollments.filter((e) => tGroupIds.has(strVal(e.group_id)));
      const retentionRate =
        allTeacherEnrs.length > 0 ? Math.round((totalEnrCount / allTeacherEnrs.length) * 100) : 0;
      const hasData = totalEnrCount > 0 && (attTot > 0 || ratingCnt > 0 || hwCnt > 0);
      const score = hasData
        ? Math.min(100, Math.round(attendancePct * 0.4 + hwPct * 0.25 + avgStudentScore * 0.35))
        : 0;

      return {
        id: tid,
        name: stripRoleParentheses(firstNonEmpty(u.full_name, 'Ustoz')) || 'Ustoz',
        role: mapRoleLabel(strVal(u.role)),
        avatar: normalizeStoredAvatarUrl(u.avatar_gcs_url),
        room: tGroups.map((g) => strVal(g.room_number)).filter(Boolean)[0] || '—',
        groupsCount: tGroups.length,
        students: activeStudentIds.length,
        studentsCount: activeStudentIds.length,
        attendancePct,
        hwPct,
        avgStudentScore,
        retentionRate: totalEnrCount > 0 ? retentionRate : 0,
        score,
        hasData,
        isMe: tid === currentTeacherUUID,
      };
    })
    .sort((a, b) => {
      if (a.hasData !== b.hasData) return a.hasData ? -1 : 1;
      if (b.score !== a.score) return b.score - a.score;
      return b.studentsCount - a.studentsCount;
    })
    .map((row, idx) => ({ ...row, rank: idx + 1 }));

  const myRow = realTeacherRows.find((r) => r.isMe) || null;
  const rankingData = {
    overallScore: myRow?.score ?? 0,
    rank: myRow?.rank ?? 0,
    retentionRate: myRow?.retentionRate ?? 0,
    avgStudentScore: myRow?.avgStudentScore ?? 0,
    attendancePct: myRow?.attendancePct ?? 0,
    hwPct: myRow?.hwPct ?? 0,
    hasData: Boolean(myRow?.hasData),
    estimatedBonusUzs: 0,
    leaderboard: realTeacherRows,
  };

  // Extra payout cards
  const extraCards = allExtraCards
    .filter((c) => strVal(c.teacher_id) === currentTeacherUUID)
    .map((c) => ({
      id: strVal(c.card_id),
      number: strVal(c.card_number),
      cardNumber: strVal(c.card_number),
      label: firstNonEmpty(c.card_label, 'Karta'),
      isPrimary: boolVal(c.is_primary, false),
    }));

  const coinsLog = allCoinsLedger
    .filter((cl) => studentByUUID.has(strVal(cl.student_id)) || isCenterWide)
    .map((cl) => {
      const stu = studentByUUID.get(strVal(cl.student_id));
      const delta = numVal(cl.delta_coins, 0);
      return {
        id: strVal(cl.ledger_id),
        studentId: firstNonEmpty(stu?.id, cl.student_id),
        name: firstNonEmpty(stu?.name, "O'quvchi"),
        student: firstNonEmpty(stu?.name, "O'quvchi"),
        group: firstNonEmpty(stu?.group, ''),
        amount: delta >= 0 ? `+${delta}` : String(delta),
        reason: firstNonEmpty(cl.reason_text, 'Faollik bonusi'),
        time: extractHHMM(cl.created_at),
      };
    });

  const curriculumUnits = allUnits.map((u) => ({
    id: strVal(u.unit_id),
    code: strVal(u.unit_code),
    unitCode: strVal(u.unit_code),
    title: strVal(u.title),
    level: mapLevelInputToDB(strVal(u.level)).displayLabel,
    topic: firstNonEmpty(u.ai_prompt_context, u.topic_description, u.description),
  }));

  const lessonPlans = allSchedule
    .filter((sc) => groupByUUID.has(strVal(sc.group_id)))
    .map((sc) => {
      const gid = strVal(sc.group_id);
      const grp = groupByUUID.get(gid);
      const unitObj = unitById.get(strVal(sc.primary_unit_id));
      const merged = stringSliceVal(sc.merged_unit_codes);
      const metaEntry = merged.find((x) => x.startsWith(PLAN_META_PREFIX));
      const planMeta = metaEntry ? decodeLessonPlanContext(metaEntry) : null;
      const cleanCodes = merged.filter((x) => !x.startsWith(PLAN_META_PREFIX));
      return {
        id: strVal(sc.schedule_id),
        scheduleId: strVal(sc.schedule_id),
        groupId: grp?.id || gid,
        groupUuid: gid,
        date: strVal(sc.lesson_date),
        lessonDate: strVal(sc.lesson_date),
        unitCode: firstNonEmpty(planMeta?.unitCode, cleanCodes[0], unitObj?.unit_code),
        topic: firstNonEmpty(planMeta?.topic, unitObj?.title, sc.topic_title),
        bookTitle: strVal(planMeta?.bookTitle),
        pagesRange: strVal(planMeta?.pagesRange),
        vocabCount: numVal(planMeta?.vocabCount, 0),
        homework: strVal(planMeta?.homework),
        lessonTime: firstNonEmpty(planMeta?.lessonTime, grp?.startTime),
        notes: strVal(planMeta?.notes),
        isExtra: boolVal(planMeta?.isExtra, false),
        status: firstNonEmpty(sc.lesson_status, 'planned'),
        category: firstNonEmpty(sc.category, 'regular'),
      };
    });

  const scopedTickets = allTickets.filter(
    (t) =>
      isCenterWide ||
      strVal(t.from_main_teacher_id) === currentTeacherUUID ||
      groupByUUID.has(strVal(t.group_id))
  );

  const receptionGateAlerts = scopedTickets
    .filter((t) => {
      const tt = strVal(t.ticket_type);
      return tt === 'debtor_notification' || tt === 'reception_gate';
    })
    .map((t) => {
      const stu = studentByUUID.get(strVal(t.student_id));
      const grp = groupByUUID.get(strVal(t.group_id));
      return {
        id: strVal(t.ticket_id),
        studentId: firstNonEmpty(stu?.id, t.student_id),
        studentName: firstNonEmpty(stu?.name, t.student_name, "O'quvchi"),
        group: firstNonEmpty(grp?.id, ''),
        reason: firstNonEmpty(t.weak_topic_title, t.reason_text, "To'lov muddati o'tgan"),
        status: firstNonEmpty(t.status, 'pending_reception'),
        time: extractHHMM(t.created_at),
        createdAt: strVal(t.created_at),
      };
    });

  const supportDispatchQueue = scopedTickets
    .filter((t) => {
      const tt = strVal(t.ticket_type);
      return tt !== 'debtor_notification' && tt !== 'reception_gate';
    })
    .map((t) => {
      const stu = studentByUUID.get(strVal(t.student_id));
      const grp = groupByUUID.get(strVal(t.group_id));
      return {
        id: strVal(t.ticket_id),
        studentId: firstNonEmpty(stu?.id, t.student_id),
        studentName: firstNonEmpty(stu?.name, t.student_name, "O'quvchi"),
        group: firstNonEmpty(grp?.id, ''),
        fromRoom: firstNonEmpty(t.from_room, '1-xona'),
        targetRoom: firstNonEmpty(t.target_support_room, 'Support xona'),
        weakTopic: firstNonEmpty(t.weak_topic_title, t.reason_text, 'Grammatika'),
        ticketType: strVal(t.ticket_type),
        status: firstNonEmpty(t.status, 'pending_reception'),
        time: extractHHMM(t.created_at),
        createdAt: strVal(t.created_at),
      };
    });

  const supportSlots = allSupportSlots.map((sl) => ({
    id: strVal(sl.slot_id),
    supportTeacher: strVal(sl.support_teacher_name),
    date: strVal(sl.slot_date),
    time: strVal(sl.slot_time),
    room: firstNonEmpty(sl.room_number, 'Support xona'),
    studentId: strVal(sl.student_id),
    weakTopic: strVal(sl.weak_topic),
    status: firstNonEmpty(sl.status, 'available'),
  }));

  const tuitionPayments = allPayments
    .filter((p) => isCenterWide || strVal(p.teacher_id) === currentTeacherUUID || groupByUUID.has(strVal(p.group_id)))
    .slice(0, 100)
    .map((p) => {
      const stu = studentByUUID.get(strVal(p.student_id));
      const grp = groupByUUID.get(strVal(p.group_id));
      return {
        id: strVal(p.payment_id),
        studentId: firstNonEmpty(stu?.id, p.student_id),
        studentName: firstNonEmpty(stu?.name, "O'quvchi"),
        group: firstNonEmpty(grp?.id, ''),
        amount: Math.round(numVal(p.paid_amount_som, 0)),
        expectedAmount: Math.round(numVal(p.expected_amount_som, 0)),
        method: firstNonEmpty(p.payment_method, 'card'),
        status: firstNonEmpty(p.payment_status, 'paid'),
        billingMonth: strVal(p.billing_month),
        note: strVal(p.receipt_note),
        paidAt: strVal(p.paid_at || p.created_at),
      };
    });

  const currentMonthKey = timeMeta.tashkentDateIso.slice(0, 7);
  const currentMonthPayments = tuitionPayments.filter(
    (p) =>
      p.status !== 'refunded' &&
      (p.billingMonth === currentMonthKey || String(p.paidAt || '').startsWith(currentMonthKey))
  );
  const currentMonthPayouts = monthlyPayouts.filter((mp) => mp.billingMonth === currentMonthKey);
  const ledgerGrossSom = currentMonthPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const payoutGrossSom = currentMonthPayouts.reduce((sum, mp) => sum + (Number(mp.grossCollected) || 0), 0);
  const payoutTeacherSom = currentMonthPayouts.reduce(
    (sum, mp) => sum + (Number(mp.teacherAmountSom) || 0),
    0
  );
  const activeNonArchivedStudents = students.filter((s) => !s.isArchived);
  const enrollmentPaidSom = activeNonArchivedStudents
    .filter((s) => s.paid && !s.isTrial)
    .reduce((sum, s) => sum + (Number(s.price) || 0), 0);
  const enrollmentDebtStudents = activeNonArchivedStudents.filter((s) => !s.paid && !s.isTrial);
  const totalDebtSom = enrollmentDebtStudents.reduce(
    (sum, s) => sum + (Number(s.debt) || Number(s.price) || 0),
    0
  );
  const monthlyCollectedSom = Math.max(ledgerGrossSom, payoutGrossSom, enrollmentPaidSom);
  const sharePct =
    teacherProfile.sharePct !== null &&
    teacherProfile.sharePct !== undefined &&
    Number.isFinite(Number(teacherProfile.sharePct))
      ? Number(teacherProfile.sharePct)
      : null;
  const effectiveShareRate = sharePct !== null ? sharePct / 100 : 0;
  const teacherMonthlySalarySom =
    payoutTeacherSom > 0 && payoutGrossSom >= monthlyCollectedSom
      ? payoutTeacherSom
      : Math.round(monthlyCollectedSom * effectiveShareRate);

  const financeSummary = {
    billingMonth: currentMonthKey,
    monthlyCollectedSom,
    ledgerCollectedSom: ledgerGrossSom,
    teacherSalarySom: teacherMonthlySalarySom,
    teacherSharePct: sharePct,
    totalDebtSom,
    expectedDebtShareSom: Math.round(totalDebtSom * effectiveShareRate),
    debtorsCount: enrollmentDebtStudents.length,
    paidStudentsCount: activeNonArchivedStudents.filter((s) => s.paid && !s.isTrial).length,
    paymentsCount: currentMonthPayments.length,
  };

  return {
    ...timeMeta,
    teacher: teacherProfile,
    staffUsers,
    groups,
    students,
    curriculumUnits,
    lessonPlans,
    notifications,
    coinsLog,
    chatMessages,
    chatSettings,
    libraryMaterials,
    rankingData,
    paymentHistory: monthlyPayouts,
    monthlyPayouts,
    tuitionPayments,
    financeSummary,
    receptionGateAlerts,
    supportDispatchQueue,
    supportSlots,
    extraCards,
    realtimeConnected: false,
    backendMode: 'direct_supabase',
  };
}

export async function persistAIMessagePairDirect(params: {
  teacherUUID: string;
  conversationId?: string;
  title: string;
  userText: string;
  assistantText: string;
}): Promise<string> {
  if (!params.teacherUUID) return params.conversationId || '';
  let convId = strVal(params.conversationId);
  const nowIso = new Date().toISOString();

  if (!convId || !UUID_RE.test(convId)) {
    const newId = crypto.randomUUID();
    const created = await sbRest<any[]>(
      'POST',
      'ai_conversations',
      {
        conversation_id: newId,
        user_id: params.teacherUUID,
        title: strVal(params.title).slice(0, 80) || 'Yangi suhbat',
        created_at: nowIso,
        updated_at: nowIso,
      },
      'return=representation'
    );
    if (created.ok) {
      convId = strVal(created.data?.[0]?.conversation_id) || newId;
    } else {
      console.warn('[persistAIMessagePairDirect] ai_conversations insert error:', created.status, created.errorText);
      return '';
    }
  } else {
    sbRest(
      'PATCH',
      `ai_conversations?conversation_id=eq.${encodeURIComponent(convId)}&user_id=eq.${encodeURIComponent(params.teacherUUID)}`,
      { updated_at: nowIso },
      'return=minimal'
    ).catch(() => {});
  }

  const msgIns = await sbRest(
    'POST',
    'ai_messages',
    [
      {
        ai_message_id: crypto.randomUUID(),
        conversation_id: convId,
        sender_role: 'user',
        content_text: params.userText,
        created_at: nowIso,
      },
      {
        ai_message_id: crypto.randomUUID(),
        conversation_id: convId,
        sender_role: 'assistant',
        content_text: params.assistantText,
        created_at: new Date(Date.now() + 5).toISOString(),
      },
    ],
    'return=minimal'
  );
  if (!msgIns.ok) {
    console.warn('[persistAIMessagePairDirect] ai_messages insert error:', msgIns.status, msgIns.errorText);
  }

  return convId;
}

async function listAIConversationsDirect(teacherUUID: string): Promise<any[]> {
  const convs = await sbOptionalGet(
    `ai_conversations?user_id=eq.${encodeURIComponent(teacherUUID)}&select=*&order=updated_at.desc&limit=40`
  );
  if (convs.length === 0) return [];
  const convIds = convs.map((c) => strVal(c.conversation_id)).filter(Boolean);
  const msgs = await sbOptionalGet(
    `ai_messages?conversation_id=in.(${convIds.map(encodeURIComponent).join(',')})&select=*&order=created_at.asc`
  );
  const msgsByConv = new Map<string, any[]>();
  for (const m of msgs) {
    const cid = strVal(m.conversation_id);
    const list = msgsByConv.get(cid) || [];
    const roleStr = strVal(m.sender_role || m.role);
    const contentStr = strVal(m.content_text ?? m.content);
    list.push({
      id: strVal(m.ai_message_id || m.message_id || m.id),
      role: roleStr === 'user' ? 'user' : 'assistant',
      content: contentStr,
      text: contentStr,
      createdAt: strVal(m.created_at),
    });
    msgsByConv.set(cid, list);
  }
  return convs.map((c) => {
    const cid = strVal(c.conversation_id);
    return {
      id: cid,
      title: firstNonEmpty(c.title, 'Suhbat'),
      updatedAt: strVal(c.updated_at || c.created_at),
      createdAt: strVal(c.created_at),
      messages: msgsByConv.get(cid) || [],
    };
  });
}

async function handleLoginDirect(req: Request, res: Response) {
  const body = parseJsonBody(req);
  const identifier = strVal(body.identifier || body.login || body.phone || body.email);
  const password = strVal(body.password);
  const rawPortal = strVal(body.portal || body.portalType).toLowerCase();
  const portal: 'student' | 'staff' | 'parent' =
    rawPortal === 'student' ? 'student' : rawPortal === 'parent' ? 'parent' : 'staff';
  if (!identifier) {
    return res.status(400).json({ ok: false, error: 'Foydalanuvchi ID raqamini kiriting' });
  }
  if (!password) {
    return res.status(400).json({ ok: false, error: 'Parolni kiriting' });
  }

  if (!hasServerDatabaseWriteAccess()) {
    return res.status(503).json({
      ok: false,
      error:
        "Ma'lumotlar bazasi server kaliti sozlanmagan (Secrets bo'limida SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY yoki DATABASE_URL hali namuna qiymatda). Haqiqiy Supabase kalitlarini kiriting.",
    });
  }

  const usersRes = await sbRest<any[]>('GET', 'users?select=*&order=created_at.asc');
  if (!usersRes.ok || !Array.isArray(usersRes.data)) {
    return res.status(503).json({
      ok: false,
      error: "Ma'lumotlar bazasi bilan aloqa o'rnatilmadi. Birozdan so'ng qayta urinib ko'ring.",
    });
  }

  if (usersRes.data.length === 0 && getSupabaseTransportMode() === 'anon_rest') {
    return res.status(503).json({
      ok: false,
      error:
        "Ma'lumotlar bazasi server kaliti noto'g'ri sozlangan (SUPABASE_SERVICE_ROLE_KEY yoki DATABASE_URL kerak). Secrets bo'limini tekshiring.",
    });
  }

  const cleanIdLower = identifier.toLowerCase();
  const idDigits = digitsOnly(identifier);
  let matched: any = null;
  let fallbackCode = '';
  let mainTeacherIdx = 0;

  for (const u of usersRes.data) {
    if (u.is_active === false) continue;
    const role = strVal(u.role).toLowerCase();
    const rawDisplay = strVal(u.display_code);
    let autoCode = '';
    if (role === 'main_teacher') {
      mainTeacherIdx++;
      autoCode = `2026${String(mainTeacherIdx).padStart(2, '0')}`;
    }
    // Zero-enumeration portal filter: student portal only authenticates students,
    // staff portal only authenticates staff (teachers, support, reception, admin, director).
    if (!matchesLoginPortal(role, portal)) continue;

    const effectiveCode = rawDisplay || autoCode;
    const uPhoneDigits = digitsOnly(u.phone);
    const matchCode = Boolean(effectiveCode && effectiveCode.toLowerCase() === cleanIdLower);
    const matchLegacyTCode = Boolean(portal === 'staff' && !rawDisplay && autoCode && cleanIdLower === `t${mainTeacherIdx}`);
    const matchEmail = Boolean(strVal(u.email) && strVal(u.email).toLowerCase() === cleanIdLower);
    const matchUuid = strVal(u.user_id).toLowerCase() === cleanIdLower;
    const matchAuthUid = Boolean(strVal(u.auth_uid) && strVal(u.auth_uid).toLowerCase() === cleanIdLower);
    const matchPhone =
      idDigits.length >= 7 &&
      uPhoneDigits.length >= 7 &&
      (uPhoneDigits === idDigits || uPhoneDigits.endsWith(idDigits) || idDigits.endsWith(uPhoneDigits));

    if (matchCode || matchLegacyTCode || matchEmail || matchUuid || matchAuthUid || matchPhone) {
      matched = u;
      fallbackCode = effectiveCode;
      break;
    }
  }

  if (!matched) {
    return res.status(401).json({
      ok: false,
      error: "ID raqami yoki parol noto'g'ri. Qayta urinib ko'ring.",
    });
  }

  const storedHash = strVal(matched.password_hash);
  let passwordOk = false;
  let needsHashUpgrade = false;
  if (storedHash) {
    passwordOk = await verifyPasswordHash(storedHash, password);
    if (passwordOk && !storedHash.startsWith('$2a$') && !storedHash.startsWith('$2b$') && !storedHash.startsWith('$2y$')) {
      needsHashUpgrade = true;
    }
  }
  if (!passwordOk && strVal(matched.email)) {
    passwordOk = await verifyViaSupabaseAuth(strVal(matched.email), password);
  }

  if (!passwordOk) {
    return res.status(401).json({
      ok: false,
      error: "ID raqami yoki parol noto'g'ri. Qayta urinib ko'ring.",
    });
  }

  const userUUID = strVal(matched.user_id);
  const accessToken = randomHexToken('bis_at_', 24);
  const refreshToken = randomHexToken('bis_rt_', 32);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
  const meta = extractClientMeta(req);

  const sessRes = await sbRest(
    'POST',
    'auth_sessions_and_ip_logs',
    {
      user_id: userUUID,
      access_token_hash: sha256Hex(accessToken),
      refresh_token_hash: sha256Hex(refreshToken),
      ip_address: meta.ipAddress,
      user_agent: meta.userAgent,
      app_mode: meta.appMode,
      is_revoked: false,
      last_active_at: nowIso,
      expires_at: expiresAt,
    },
    'return=minimal'
  );
  if (!sessRes.ok) {
    console.error(`[Auth Session Save Error] status=${sessRes.status}: ${sessRes.errorText.slice(0, 200)}`);
    return res.status(503).json({
      ok: false,
      error: "Sessiyani saqlab bo'lmadi. Qayta urinib ko'ring.",
    });
  }

  const userPatch: Record<string, any> = { updated_at: nowIso, last_login_at: nowIso };
  const rawPlatform = strVal(req.headers['x-app-platform'] || req.body?.appPlatform || '').toLowerCase().slice(0, 32);
  const trackedPlatform = rawPlatform || meta.appMode;
  if (trackedPlatform) {
    userPatch.app_platform = trackedPlatform;
    if (
      ['mobile_app', 'desktop_app', 'android_apk', 'windows_app', 'macos_app', 'ios_pwa', 'pwa'].includes(
        trackedPlatform
      ) &&
      !strVal(matched.app_installed_at)
    ) {
      userPatch.app_installed_at = nowIso;
    }
  }
  if (!strVal(matched.display_code) && fallbackCode && !isStudentDisplayCode(fallbackCode)) {
    userPatch.display_code = fallbackCode;
    matched.display_code = fallbackCode;
  }
  if (needsHashUpgrade) {
    try {
      userPatch.password_hash = await hashPasswordBcrypt(password);
    } catch {
      // ignore bcrypt upgrade error
    }
  }

  // Bridge BIS display_code (e.g. 202604) <-> Supabase Auth (auth.users.id) + real JWT
  const authBridge = await ensureSupabaseAuthBridge({
    userUUID,
    displayCode: firstNonEmpty(matched.display_code, fallbackCode),
    email: strVal(matched.email),
    fullName: firstNonEmpty(matched.full_name, "O'qituvchi"),
    role: firstNonEmpty(matched.role, 'main_teacher'),
    existingAuthUid: strVal(matched.auth_uid),
    password,
  }).catch(() => null);

  if (authBridge?.authUid && authBridge.authUid !== strVal(matched.auth_uid)) {
    userPatch.auth_uid = authBridge.authUid;
    matched.auth_uid = authBridge.authUid;
  }

  if (Object.keys(userPatch).length > 1) {
    const patchRes = await sbRest(
      'PATCH',
      `users?user_id=eq.${encodeURIComponent(userUUID)}`,
      userPatch,
      'return=minimal'
    );
    if (!patchRes.ok && isMissingColumnErr(patchRes.errorText) && userPatch.auth_uid) {
      delete userPatch.auth_uid;
      if (Object.keys(userPatch).length > 1) {
        await sbRest(
          'PATCH',
          `users?user_id=eq.${encodeURIComponent(userUUID)}`,
          userPatch,
          'return=minimal'
        ).catch(() => {});
      }
    }
  }

  const profile = mapUserRowToProfile(matched, fallbackCode);
  const realtimeJwt = mintSupabaseRealtimeJwt({
    sub: authBridge?.authUid || strVal(matched.auth_uid) || userUUID,
  });
  sessionCache.set(sha256Hex(accessToken), { profile, expiresAt: Date.now() + 25_000 });
  return res.json({
    ok: true,
    accessToken,
    refreshToken,
    expiresAt,
    redirectPath: profile.redirectPath,
    authUid: authBridge?.authUid || strVal(matched.auth_uid) || undefined,
    supabaseAccessToken: authBridge?.supabaseAccessToken || undefined,
    supabaseRefreshToken: authBridge?.supabaseRefreshToken || undefined,
    ...(realtimeJwt ? { realtimeJwt } : {}),
    user: profile,
    ...getTashkentTimeMeta(),
  });
}

async function handleRegisterDirect(req: Request, res: Response) {
  // Public self-registration is disabled. Only authenticated Reception/Admin/Director
  // accounts can provision new accounts via the platform.
  const actor = await verifyBearerDirectSupabase(extractBearer(req));
  if (!actor || !isReceptionOrAdminRole(actor.dbRole || actor.role)) {
    return res.status(403).json({
      ok: false,
      error: "Yangi hisoblar faqat Reception bo'limida ochiladi",
    });
  }

  const body = parseJsonBody(req);
  const fullName = firstNonEmpty(body.fullName, body.name);
  const rawPhone = strVal(body.phone);
  const phoneDigits = digitsOnly(rawPhone);
  const password = strVal(body.password);
  const email = strVal(body.email).toLowerCase();
  const branchName = firstNonEmpty(body.branch, 'Asosiy filial');

  if (fullName.length < 3 || fullName.length > 100) {
    return res.status(400).json({ ok: false, error: "To'liq ism-familiyangizni kiriting (kamida 3 ta harf)" });
  }
  if (phoneDigits.length < 9) {
    return res.status(400).json({ ok: false, error: "To'g'ri telefon raqamini kiriting" });
  }
  if (password.length < 6) {
    return res.status(400).json({ ok: false, error: "Parol kamida 6 ta belgidan iborat bo'lishi kerak" });
  }

  const reqRole = strVal(body.role).toLowerCase();
  let dbRole = 'main_teacher';
  if (reqRole === 'support_teacher' || reqRole === 'support') {
    dbRole = 'support_teacher';
  } else if (reqRole && reqRole !== 'main_teacher' && reqRole !== 'teacher') {
    return res.status(400).json({
      ok: false,
      error: "Faqat o'qituvchi yoki yordamchi o'qituvchi sifatida ro'yxatdan o'tish mumkin",
    });
  }

  if (!hasServerDatabaseWriteAccess()) {
    return res.status(503).json({
      ok: false,
      error:
        "Ma'lumotlar bazasi server kaliti sozlanmagan (Secrets bo'limida SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY yoki DATABASE_URL hali namuna qiymatda). Haqiqiy Supabase kalitlarini kiriting.",
    });
  }

  const usersRes = await sbRest<any[]>('GET', 'users?select=user_id,role,display_code,phone,email');
  if (!usersRes.ok || !Array.isArray(usersRes.data)) {
    return res.status(503).json({ ok: false, error: "Bazaga ulanib bo'lmadi" });
  }
  const existingCodes: string[] = [];
  let roleCount = 0;
  for (const u of usersRes.data) {
    const dc = strVal(u.display_code);
    if (dc) existingCodes.push(dc);
    if (strVal(u.role).toLowerCase() === dbRole) roleCount++;
    if (digitsOnly(u.phone) && digitsOnly(u.phone) === phoneDigits) {
      return res.status(400).json({
        ok: false,
        error: "Ushbu telefon raqami allaqachon ro'yxatdan o'tgan. Tizimga kirish bo'limidan foydalaning.",
      });
    }
    if (email && strVal(u.email).toLowerCase() === email) {
      return res.status(400).json({
        ok: false,
        error: "Ushbu elektron pochta allaqachon ro'yxatdan o'tgan.",
      });
    }
  }

  const assignedCode = nextRoleDisplayCode(dbRole, existingCodes, roleCount);
  const hashed = await hashPasswordBcrypt(password);
  const newUserId = crypto.randomUUID();
  const userPayload: Record<string, any> = {
    user_id: newUserId,
    display_code: assignedCode,
    full_name: fullName,
    role: dbRole,
    phone: rawPhone,
    branch_name: branchName,
    password_hash: hashed,
    is_active: true,
    ui_theme_mode: 'light',
    ui_language: 'uz',
  };
  if (email) userPayload.email = email;

  const ins = await sbRest<any[]>('POST', 'users', userPayload, 'return=representation');
  if (!ins.ok) {
    console.error(`[Auth Register Error] status=${ins.status}: ${strVal(ins.errorText).slice(0, 300)}`);
    const { httpStatus, message } = formatSupabaseError(ins, "Ro'yxatdan o'tkazishda xatolik yuz berdi");
    return res.status(httpStatus).json({ ok: false, error: message });
  }

  const accessToken = randomHexToken('bis_at_', 24);
  const refreshToken = randomHexToken('bis_rt_', 32);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
  const meta = extractClientMeta(req);
  await sbRest(
    'POST',
    'auth_sessions_and_ip_logs',
    {
      user_id: newUserId,
      access_token_hash: sha256Hex(accessToken),
      refresh_token_hash: sha256Hex(refreshToken),
      ip_address: meta.ipAddress,
      user_agent: meta.userAgent,
      app_mode: meta.appMode,
      is_revoked: false,
      last_active_at: nowIso,
      expires_at: expiresAt,
    },
    'return=minimal'
  );

  const profile = mapUserRowToProfile(ins.data?.[0] || userPayload, assignedCode);
  const realtimeJwt = mintSupabaseRealtimeJwt({ sub: newUserId });
  sessionCache.set(sha256Hex(accessToken), { profile, expiresAt: Date.now() + 25_000 });
  return res.json({
    ok: true,
    assignedId: assignedCode,
    accessToken,
    refreshToken,
    expiresAt,
    ...(realtimeJwt ? { realtimeJwt } : {}),
    user: profile,
    message: `Ro'yxatdan o'tish muvaffaqiyatli yakunlandi. Sizning ID: ${assignedCode}`,
    ...getTashkentTimeMeta(),
  });
}

async function handleRefreshDirect(req: Request, res: Response) {
  const body = parseJsonBody(req);
  const rawRefresh = strVal(body.refreshToken);
  if (!rawRefresh) {
    return res.status(401).json({ ok: false, error: 'Refresh token topilmadi' });
  }
  const refreshHash = sha256Hex(rawRefresh);
  const sessRes = await sbRest<any[]>(
    'GET',
    `auth_sessions_and_ip_logs?refresh_token_hash=eq.${encodeURIComponent(refreshHash)}&is_revoked=eq.false&select=*&limit=1`
  );
  if (!sessRes.ok || !Array.isArray(sessRes.data) || sessRes.data.length === 0) {
    return res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan' });
  }
  const sess = sessRes.data[0];
  const expMs = Date.parse(strVal(sess.expires_at));
  if (!Number.isNaN(expMs) && Date.now() > expMs) {
    return res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan' });
  }

  const newAccessToken = randomHexToken('bis_at_', 24);
  const nowIso = new Date().toISOString();
  const newExpiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
  const meta = extractClientMeta(req);

  await sbRest(
    'PATCH',
    `auth_sessions_and_ip_logs?session_id=eq.${encodeURIComponent(strVal(sess.session_id))}`,
    {
      access_token_hash: sha256Hex(newAccessToken),
      last_active_at: nowIso,
      expires_at: newExpiresAt,
      ip_address: meta.ipAddress,
      user_agent: meta.userAgent,
      app_mode: meta.appMode,
    },
    'return=minimal'
  );

  const userRes = await sbRest<any[]>(
    'GET',
    `users?user_id=eq.${encodeURIComponent(strVal(sess.user_id))}&select=*&limit=1`
  );
  if (!userRes.ok || !userRes.data?.length) {
    return res.status(401).json({ ok: false, error: 'Foydalanuvchi topilmadi' });
  }
  const profile = mapUserRowToProfile(userRes.data[0]);
  const realtimeJwt = mintSupabaseRealtimeJwt({
    sub: strVal(userRes.data[0]?.auth_uid) || strVal(sess.user_id),
  });
  sessionCache.set(sha256Hex(newAccessToken), { profile, expiresAt: Date.now() + 25_000 });
  return res.json({
    ok: true,
    accessToken: newAccessToken,
    refreshToken: rawRefresh,
    expiresAt: newExpiresAt,
    redirectPath: profile.redirectPath,
    ...(realtimeJwt ? { realtimeJwt } : {}),
    user: profile,
    ...getTashkentTimeMeta(),
  });
}

async function respondFreshState(res: Response, teacherUUID: string, extra: Record<string, any> = {}) {
  try {
    const state = await fetchPlatformStateDirect(teacherUUID);
    return res.json({
      ok: true,
      state,
      ...state,
      ...extra,
    });
  } catch (err: any) {
    const status = Number(err?.status) >= 400 ? Number(err.status) : 503;
    console.error('[respondFreshState Error]:', err?.message || err);
    return res.status(status).json({
      ok: false,
      error: err?.message || "Ma'lumotlar bazasidan holatni yuklab bo'lmadi.",
    });
  }
}

async function generateUniqueStudentCode(): Promise<string> {
  const rows = await sbOptionalGet('users?select=display_code,role');
  const existingCodes: string[] = [];
  let stuCount = 0;
  for (const r of rows) {
    const dc = strVal(r.display_code);
    if (dc) existingCodes.push(dc);
    if (strVal(r.role).toLowerCase() === 'student') stuCount++;
  }
  return nextRoleDisplayCode('student', existingCodes, stuCount);
}

/**
 * Complete direct Express -> Supabase API fallback handler.
 * Called automatically whenever Go backend (127.0.0.1:4080) is unreachable.
 */
export async function handleDirectSupabaseFallback(req: Request, res: Response): Promise<boolean> {
  const method = req.method.toUpperCase();
  const pathname = (req.originalUrl || req.url || '').split('?')[0];

  // Public health check
  if (method === 'GET' && pathname === '/api/health') {
    const hasWriteKey = hasServerDatabaseWriteAccess();
    const ping = hasWriteKey
      ? await sbRest<any[]>('GET', 'users?select=user_id&limit=1')
      : { ok: false, status: 503, data: null, errorText: 'missing_server_db_key' };
    const connected = Boolean(
      ping.ok && (getSupabaseTransportMode() !== 'anon_rest' || hasWriteKey)
    );
    res.json({
      ok: connected,
      service: 'bis-node-direct-supabase',
      supabaseConnected: connected,
      serverDbKeyConfigured: hasWriteKey,
      r2Configured: isR2Configured(),
      wsClients: getWsClientCount(),
      ...getTashkentTimeMeta(),
    });
    return true;
  }

  // Public auth endpoints
  if (method === 'POST' && pathname === '/api/auth/login') {
    await handleLoginDirect(req, res);
    return true;
  }
  if (method === 'POST' && pathname === '/api/auth/register') {
    await handleRegisterDirect(req, res);
    return true;
  }
  if (method === 'POST' && pathname === '/api/auth/refresh') {
    await handleRefreshDirect(req, res);
    return true;
  }
  if (method === 'POST' && pathname === '/api/auth/logout') {
    const body = parseJsonBody(req);
    const token = extractBearer(req) || strVal(body.accessToken);
    if (token) {
      const hash = sha256Hex(token);
      invalidateDirectSessionCache(hash);
      await sbRest(
        'PATCH',
        `auth_sessions_and_ip_logs?access_token_hash=eq.${encodeURIComponent(hash)}`,
        { is_revoked: true, last_active_at: new Date().toISOString() },
        'return=minimal'
      );
    }
    res.json({ ok: true });
    return true;
  }

  // Authenticated endpoints below
  const bearer = extractBearer(req);
  const user = await verifyBearerDirectSupabase(bearer);
  if (!user) {
    res.status(401).json({
      ok: false,
      error: "Sessiya muddati tugagan yoki avtorizatsiya talab qilinadi.",
    });
    return true;
  }
  const teacherUUID = strVal(user.uuid);
  const userRole = firstNonEmpty(user.dbRole, user.role, 'main_teacher');
  const body = method !== 'GET' && method !== 'HEAD' ? parseJsonBody(req) : {};

  // Session check
  if (method === 'GET' && pathname === '/api/auth/me') {
    const realtimeJwt = mintSupabaseRealtimeJwt({
      sub: strVal(user.authUid) || teacherUUID,
    });
    res.json({
      ok: true,
      user,
      redirectPath: user.redirectPath || resolveRoleRedirectPath(user.dbRole || user.role),
      ...(realtimeJwt ? { realtimeJwt } : {}),
      ...getTashkentTimeMeta(),
    });
    return true;
  }

  // Active Device Sessions List (real PostgreSQL `auth_sessions_and_ip_logs`)
  if (method === 'GET' && pathname === '/api/auth/sessions') {
    const currentHash = sha256Hex(bearer);
    const sRes = await sbRest<any[]>(
      'GET',
      `auth_sessions_and_ip_logs?user_id=eq.${encodeURIComponent(teacherUUID)}&is_revoked=eq.false&order=last_active_at.desc&limit=30`
    );
    const rows = Array.isArray(sRes.data) ? sRes.data : [];
    const nowMs = Date.now();
    const parseDevice = (ua: string, appMode: string) => {
      const low = String(ua || '').toLowerCase();
      const os = low.includes('android')
        ? 'Android'
        : low.includes('iphone') || low.includes('ipad')
          ? 'iPhone / iPad'
          : low.includes('windows')
            ? 'Windows'
            : low.includes('mac os') || low.includes('macintosh')
              ? 'macOS'
              : low.includes('linux')
                ? 'Linux'
                : 'Qurilma';
      const browser = low.includes('edg/')
        ? 'Edge'
        : low.includes('chrome/')
          ? 'Chrome'
          : low.includes('safari/') && !low.includes('chrome')
            ? 'Safari'
            : low.includes('firefox/')
              ? 'Firefox'
              : appMode === 'mobile_app'
                ? 'Blue Mobile'
                : appMode === 'desktop_app'
                  ? 'Blue Desktop'
                  : 'Brauzer';
      return `${os} · ${browser}`;
    };
    const items = rows
      .filter((r) => !r.expires_at || Date.parse(String(r.expires_at)) > nowMs)
      .map((r) => ({
        sessionId: strVal(r.session_id),
        ipAddress: strVal(r.ip_address),
        appMode: strVal(r.app_mode || 'web_desktop'),
        deviceLabel: parseDevice(strVal(r.user_agent), strVal(r.app_mode)),
        isCurrent: strVal(r.access_token_hash) === currentHash,
        createdAt: strVal(r.created_at),
        lastActiveAt: strVal(r.last_active_at),
        expiresAt: strVal(r.expires_at),
      }));
    res.json({ ok: true, items });
    return true;
  }

  if (method === 'POST' && pathname === '/api/auth/sessions/revoke-others') {
    const currentHash = sha256Hex(bearer);
    const sRes = await sbRest<any[]>(
      'GET',
      `auth_sessions_and_ip_logs?user_id=eq.${encodeURIComponent(teacherUUID)}&is_revoked=eq.false&select=session_id,access_token_hash`
    );
    const targets = (Array.isArray(sRes.data) ? sRes.data : []).filter(
      (r) => strVal(r.access_token_hash) !== currentHash
    );
    let revokedCount = 0;
    for (const t of targets) {
      invalidateDirectSessionCache(strVal(t.access_token_hash));
      const p = await sbRest(
        'PATCH',
        `auth_sessions_and_ip_logs?session_id=eq.${encodeURIComponent(strVal(t.session_id))}&user_id=eq.${encodeURIComponent(teacherUUID)}`,
        { is_revoked: true, last_active_at: new Date().toISOString() },
        'return=minimal'
      );
      if (p.ok) revokedCount++;
    }
    res.json({ ok: true, revokedCount, message: `${revokedCount} ta boshqa sessiya yakunlandi.` });
    return true;
  }

  if (method === 'DELETE' && pathname.startsWith('/api/auth/sessions/')) {
    const targetSessionId = decodeURIComponent(pathname.slice('/api/auth/sessions/'.length)).trim();
    if (!targetSessionId) {
      res.status(400).json({ ok: false, error: 'Sessiya ID ko‘rsatilmagan.' });
      return true;
    }
    const check = await sbRest<any[]>(
      'GET',
      `auth_sessions_and_ip_logs?session_id=eq.${encodeURIComponent(targetSessionId)}&user_id=eq.${encodeURIComponent(teacherUUID)}&select=session_id,access_token_hash&limit=1`
    );
    const row = check.data?.[0];
    if (!row) {
      res.status(404).json({ ok: false, error: 'Sessiya topilmadi.' });
      return true;
    }
    invalidateDirectSessionCache(strVal(row.access_token_hash));
    await sbRest(
      'PATCH',
      `auth_sessions_and_ip_logs?session_id=eq.${encodeURIComponent(targetSessionId)}&user_id=eq.${encodeURIComponent(teacherUUID)}`,
      { is_revoked: true, last_active_at: new Date().toISOString() },
      'return=minimal'
    );
    res.json({ ok: true, message: 'Sessiya yakunlandi.' });
    return true;
  }

  // Password change
  if (method === 'POST' && pathname === '/api/auth/change-password') {
    const curPwd = strVal(body.currentPassword);
    const newPwd = strVal(body.newPassword);
    if (newPwd.length < 6) {
      res.status(400).json({ ok: false, error: "Yangi parol kamida 6 ta belgidan iborat bo'lishi kerak" });
      return true;
    }
    const uRes = await sbRest<any[]>('GET', `users?user_id=eq.${encodeURIComponent(teacherUUID)}&select=*&limit=1`);
    const uRow = uRes.data?.[0];
    if (!uRow) {
      res.status(404).json({ ok: false, error: 'Foydalanuvchi topilmadi' });
      return true;
    }
    const storedHash = strVal(uRow.password_hash);
    if (storedHash) {
      const ok = await verifyPasswordHash(storedHash, curPwd);
      if (!ok) {
        res.status(400).json({ ok: false, error: "Joriy parol noto'g'ri kiritildi" });
        return true;
      }
    }
    const hashed = await hashPasswordBcrypt(newPwd);
    const upd = await sbRest(
      'PATCH',
      `users?user_id=eq.${encodeURIComponent(teacherUUID)}`,
      { password_hash: hashed, updated_at: new Date().toISOString() },
      'return=minimal'
    );
    if (!upd.ok) {
      res.status(500).json({ ok: false, error: "Parolni yangilab bo'lmadi" });
      return true;
    }
    if (isUUID(strVal(uRow.auth_uid))) {
      await syncSupabaseAuthPassword(strVal(uRow.auth_uid), newPwd);
    }
    const tgNotify = await notifyUserPasswordEventTelegram({
      userId: teacherUUID,
      eventType: 'changed',
    }).catch(() => ({ ok: false, status: 'error' }));
    res.json({
      ok: true,
      telegramNotified: Boolean(tgNotify.ok),
      telegramStatus: tgNotify.status,
      message: tgNotify.ok
        ? 'Parol yangilandi va Telegramga xavfsizlik xabari yuborildi.'
        : 'Parol muvaffaqiyatli yangilandi',
    });
    return true;
  }

  // Platform state
  if (method === 'GET' && pathname === '/api/platform/state') {
    await respondFreshState(res, teacherUUID);
    return true;
  }

  // Self-service profile endpoint for ALL roles (Reception, Director, Admin, Teacher, Student)
  if (method === 'GET' && pathname === '/api/auth/profile') {
    const uRes = await sbRest<any[]>(
      'GET',
      `users?user_id=eq.${encodeURIComponent(teacherUUID)}&select=user_id,display_code,full_name,role,phone,email,branch_name,title_badge,bio_text,telegram_handle,telegram_chat_id,avatar_gcs_url,ui_theme_mode,ui_language&limit=1`
    );
    const u = Array.isArray(uRes.data) ? uRes.data[0] : null;
    if (!u) {
      res.status(404).json({ ok: false, error: 'Foydalanuvchi topilmadi' });
      return true;
    }
    res.json({
      ok: true,
      profile: {
        userId: strVal(u.user_id),
        displayCode: strVal(u.display_code),
        fullName: strVal(u.full_name),
        role: strVal(u.role),
        phone: strVal(u.phone),
        email: strVal(u.email),
        branchName: strVal(u.branch_name),
        titleBadge: strVal(u.title_badge),
        bioText: strVal(u.bio_text),
        telegramHandle: strVal(u.telegram_handle),
        telegramChatId: strVal(u.telegram_chat_id),
        avatar: normalizeStoredAvatarUrl(strVal(u.avatar_gcs_url)),
        uiThemeMode: strVal(u.ui_theme_mode),
        uiLanguage: strVal(u.ui_language),
      },
    });
    return true;
  }

  if ((method === 'PUT' || method === 'PATCH') && pathname === '/api/auth/profile') {
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    const nextName = firstNonEmpty(body.fullName, body.name);
    if (body.fullName !== undefined || body.name !== undefined) {
      if (nextName.trim().length < 2) {
        res.status(400).json({ ok: false, error: "Ism-familiya kamida 2 ta harfdan iborat bo'lishi kerak." });
        return true;
      }
      patch.full_name = nextName.trim().slice(0, 140);
    }
    if (body.phone !== undefined) patch.phone = strVal(body.phone).trim().slice(0, 40);
    if (body.email !== undefined) patch.email = strVal(body.email).trim().slice(0, 160);
    if (body.bio !== undefined || body.bioText !== undefined) {
      patch.bio_text = firstNonEmpty(body.bioText, body.bio).slice(0, 800);
    }
    if (body.telegram !== undefined || body.telegramHandle !== undefined) {
      patch.telegram_handle = firstNonEmpty(body.telegramHandle, body.telegram).trim().slice(0, 80);
    }
    if (body.telegramChatId !== undefined || body.telegram_chat_id !== undefined) {
      patch.telegram_chat_id = firstNonEmpty(body.telegramChatId, body.telegram_chat_id).trim().slice(0, 64);
    }
    if (body.avatar !== undefined || body.avatarUrl !== undefined) {
      patch.avatar_gcs_url = normalizeStoredAvatarUrl(firstNonEmpty(body.avatar, body.avatarUrl));
    }
    const upd = await sbRest(
      'PATCH',
      `users?user_id=eq.${encodeURIComponent(teacherUUID)}`,
      patch,
      'return=representation'
    );
    if (!upd.ok) {
      res.status(500).json({ ok: false, error: "Profilni saqlab bo'lmadi" });
      return true;
    }
    invalidateDirectSessionCache(sha256Hex(bearer));
    broadcastDataChanged('profile', { action: 'updated', userId: teacherUUID });
    const row = Array.isArray(upd.data) ? upd.data[0] : null;
    res.json({
      ok: true,
      message: 'Profil saqlandi',
      profile: {
        userId: teacherUUID,
        fullName: strVal(row?.full_name || patch.full_name),
        phone: strVal(row?.phone ?? patch.phone),
        email: strVal(row?.email ?? patch.email),
        bioText: strVal(row?.bio_text ?? patch.bio_text),
        telegramHandle: strVal(row?.telegram_handle ?? patch.telegram_handle),
        telegramChatId: strVal(row?.telegram_chat_id ?? patch.telegram_chat_id),
        avatar: normalizeStoredAvatarUrl(strVal(row?.avatar_gcs_url ?? patch.avatar_gcs_url)),
      },
    });
    return true;
  }

  // Teacher profile update
  if ((method === 'PUT' || method === 'PATCH') && pathname === '/api/teacher') {
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (body.name !== undefined || body.fullName !== undefined) {
      const cleanedName = firstNonEmpty(body.name, body.fullName).trim();
      if (cleanedName.length < 2) {
        res.status(400).json({ ok: false, error: "Ism-familiya kamida 2 ta harfdan iborat bo'lishi kerak." });
        return true;
      }
      patch.full_name = cleanedName.slice(0, 140);
    }
    if (body.phone !== undefined) patch.phone = strVal(body.phone);
    if (body.email !== undefined) patch.email = strVal(body.email);
    if (body.branch !== undefined) patch.branch_name = strVal(body.branch);
    if (body.title !== undefined) patch.title_badge = strVal(body.title);
    if (body.bio !== undefined) patch.bio_text = strVal(body.bio);
    if (body.telegram !== undefined || body.telegramHandle !== undefined) {
      patch.telegram_handle = firstNonEmpty(body.telegram, body.telegramHandle);
    }
    if (body.telegramChatId !== undefined || body.telegram_chat_id !== undefined) {
      patch.telegram_chat_id = firstNonEmpty(body.telegramChatId, body.telegram_chat_id).trim().slice(0, 64);
    }
    if (body.cardNumber !== undefined || body.payoutCardNumber !== undefined) {
      patch.payout_card_number = firstNonEmpty(body.cardNumber, body.payoutCardNumber);
    }
    if (body.avatar !== undefined || body.avatarUrl !== undefined) {
      patch.avatar_gcs_url = normalizeStoredAvatarUrl(firstNonEmpty(body.avatar, body.avatarUrl));
    }
    if (body.notificationsEnabled !== undefined) {
      patch.notifications_enabled = Boolean(body.notificationsEnabled);
    }
    if (body.notifyBeforeMinutes !== undefined) {
      patch.notify_before_minutes = numVal(body.notifyBeforeMinutes, 10);
    }
    if (body.uiThemeMode !== undefined) patch.ui_theme_mode = strVal(body.uiThemeMode);
    if (body.uiLanguage !== undefined) patch.ui_language = strVal(body.uiLanguage);

    let upd = await sbRest(
      'PATCH',
      `users?user_id=eq.${encodeURIComponent(teacherUUID)}`,
      patch,
      'return=minimal'
    );
    if (!upd.ok && isMissingColumnErr(upd.errorText) && patch.ui_language !== undefined) {
      delete patch.ui_language;
      upd = await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(teacherUUID)}`,
        patch,
        'return=minimal'
      );
    }
    if (!upd.ok) {
      res.status(500).json({ ok: false, error: "Profilni saqlab bo'lmadi" });
      return true;
    }
    invalidateDirectSessionCache(sha256Hex(bearer));
    broadcastDataChanged('profile', { action: 'updated', userId: teacherUUID });
    await respondFreshState(res, teacherUUID, { message: 'Profil saqlandi' });
    return true;
  }

  // Reception / Admin controlled teacher salary share update (never self-editable by teachers)
  const shareMatch = pathname.match(/^\/api\/reception\/teachers\/([^/]+)\/share$/);
  if ((method === 'PATCH' || method === 'PUT') && shareMatch) {
    const callerRole = strVal(user.dbRole || user.role).toLowerCase();
    const isReceptionOrAdmin = ['reception', 'admin', 'director', 'super_admin', 'owner'].includes(callerRole);
    if (!isReceptionOrAdmin) {
      res.status(403).json({ ok: false, error: "Ustoz ulushini faqat Qabulxona yoki Admin o'zgartira oladi" });
      return true;
    }
    const targetRef = decodeURIComponent(shareMatch[1]);
    const nextShare = Number(body.sharePct ?? body.base_salary_share_pct);
    if (!Number.isFinite(nextShare) || nextShare < 0 || nextShare > 100) {
      res.status(400).json({ ok: false, error: "Ulush foizi 0 dan 100 gacha bo'lishi kerak" });
      return true;
    }
    const targetRows = await sbOptionalGet(
      `users?or=(user_id.eq.${encodeURIComponent(targetRef)},display_code.eq.${encodeURIComponent(targetRef)})&select=user_id&limit=1`
    );
    const targetUuid = strVal(targetRows[0]?.user_id);
    if (!targetUuid) {
      res.status(404).json({ ok: false, error: "O'qituvchi topilmadi" });
      return true;
    }
    const updShare = await sbRest(
      'PATCH',
      `users?user_id=eq.${encodeURIComponent(targetUuid)}`,
      { base_salary_share_pct: nextShare, updated_at: new Date().toISOString() },
      'return=minimal'
    );
    if (!updShare.ok) {
      res.status(500).json({ ok: false, error: "Ustoz ulushini saqlab bo'lmadi" });
      return true;
    }
    invalidateDirectSessionCache();
    res.json({ ok: true, teacherId: targetUuid, sharePct: nextShare, message: "Ustoz ulushi yangilandi" });
    return true;
  }

  // Avatar upload (100% Cloudflare R2 — strict raster image magic-bytes check, blocks SVG/HTML)
  if (method === 'POST' && pathname === '/api/storage/avatar') {
    const dataUrl = strVal(body.dataUrl);
    const commaIdx = dataUrl.indexOf(',');
    if (!dataUrl.startsWith('data:image/') || commaIdx < 0) {
      res.status(400).json({ ok: false, error: 'Rasm formati noto‘g‘ri' });
      return true;
    }
    const rawMime = dataUrl.slice(5, commaIdx).split(';')[0].trim().toLowerCase();
    const buf = Buffer.from(dataUrl.slice(commaIdx + 1), 'base64');
    const validated = validateUploadedBuffer({
      buffer: buf,
      mimeType: rawMime,
      maxBytes: 8 * 1024 * 1024,
      allowedCategories: ['image'],
    });
    if (!validated.ok) {
      res.status(validated.httpStatus).json({ ok: false, error: validated.error });
      return true;
    }

    if (!isR2Configured()) {
      res.status(503).json({
        ok: false,
        error: 'Cloudflare R2 sozlanmagan. Profil rasmini saqlash uchun R2 kalitlarini tekshiring.',
      });
      return true;
    }

    const r2Res = await uploadBufferToR2Detailed({
      prefix: 'chat-media',
      ownerFolder: `avatar-${teacherUUID}`,
      fileName: `avatar-${Date.now()}${validated.ext}`,
      contentType: validated.mimeType,
      buffer: buf,
    });
    if (!r2Res.ok || !r2Res.storagePath) {
      res.status(502).json({
        ok: false,
        error: (!r2Res.ok && r2Res.error) || "Cloudflare R2 ga profil rasmini yuklab bo'lmadi",
      });
      return true;
    }

    const avatarUrl = `/api/media/stream?path=${encodeURIComponent(r2Res.storagePath)}`;
    const avPatch = await sbRest(
      'PATCH',
      `users?user_id=eq.${encodeURIComponent(teacherUUID)}`,
      { avatar_gcs_url: avatarUrl, updated_at: new Date().toISOString() },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, avPatch, 'POST /api/storage/avatar', "Profil rasmini bazaga saqlab bo'lmadi")) {
      return true;
    }
    invalidateDirectSessionCache(sha256Hex(bearer));
    await respondFreshState(res, teacherUUID, {
      avatarUrl,
      r2Key: r2Res.storagePath,
      storageProvider: 'r2',
      message: 'Profil rasmi saqlandi',
    });
    return true;
  }

  // Teacher notification preferences
  if (method === 'POST' && pathname === '/api/teacher/notifications') {
    const enabledVal = Boolean(body.notificationsEnabled ?? body.enabled ?? true);
    const minutesVal = numVal(body.notifyBeforeMinutes, 10);
    let prefRes = await sbRest(
      'PATCH',
      `users?user_id=eq.${encodeURIComponent(teacherUUID)}`,
      {
        notifications_enabled: enabledVal,
        notify_before_minutes: minutesVal,
        updated_at: new Date().toISOString(),
      },
      'return=minimal'
    );
    if (!prefRes.ok) {
      // Retry with only notify_before_minutes if notifications_enabled/updated_at column is absent
      prefRes = await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(teacherUUID)}`,
        { notify_before_minutes: minutesVal },
        'return=minimal'
      );
    }
    invalidateDirectSessionCache(sha256Hex(bearer));
    await respondFreshState(res, teacherUUID, {
      message: 'Bildirishnoma sozlamasi saqlandi',
      notificationsEnabled: enabledVal,
      notifyBeforeMinutes: minutesVal,
    });
    return true;
  }

  // AI Conversations CRUD
  if (method === 'GET' && pathname === '/api/ai/conversations') {
    const conversations = await listAIConversationsDirect(teacherUUID);
    res.json({ ok: true, conversations });
    return true;
  }
  if (method === 'POST' && pathname === '/api/ai/conversations/persist') {
    const savedId = await persistAIMessagePairDirect({
      teacherUUID,
      conversationId: strVal(body.conversationId),
      title: strVal(body.title),
      userText: strVal(body.userText),
      assistantText: strVal(body.assistantText),
    });
    if (!savedId) {
      res.status(500).json({ ok: false, error: "AI suhbatini bazaga saqlab bo'lmadi" });
      return true;
    }
    res.json({ ok: true, conversationId: savedId });
    return true;
  }
  const aiConvMatch = pathname.match(/^\/api\/ai\/conversations\/([^/]+)$/);
  if (aiConvMatch) {
    const convId = decodeURIComponent(aiConvMatch[1]);
    if (method === 'PATCH') {
      const upd = await sbRest(
        'PATCH',
        `ai_conversations?conversation_id=eq.${encodeURIComponent(convId)}&user_id=eq.${encodeURIComponent(teacherUUID)}`,
        { title: strVal(body.title).slice(0, 80) || 'Suhbat', updated_at: new Date().toISOString() },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, upd, 'PATCH /api/ai/conversations', "Suhbat nomini yangilab bo'lmadi")) {
        return true;
      }
      res.json({ ok: true });
      return true;
    }
    if (method === 'DELETE') {
      const del = await sbRest(
        'DELETE',
        `ai_conversations?conversation_id=eq.${encodeURIComponent(convId)}&user_id=eq.${encodeURIComponent(teacherUUID)}`,
        undefined,
        'return=minimal'
      );
      if (!sbWriteOrFail(res, del, 'DELETE /api/ai/conversations', "Suhbatni o'chirib bo'lmadi")) {
        return true;
      }
      res.json({ ok: true });
      return true;
    }
  }

  // Paginated Chat History GET (scales smoothly for hundreds/thousands of users)
  const chatListMatch = pathname.match(/^\/api\/chat\/([^/]+)\/messages$/);
  if (method === 'GET' && chatListMatch) {
    const chatKey = decodeURIComponent(chatListMatch[1]).trim();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 60));
    const before = strVal(req.query.before);
    const beforeFilter = before ? `&created_at=lt.${encodeURIComponent(before)}` : '';

    const groupFilter = isUUID(chatKey)
      ? `group_id=eq.${encodeURIComponent(chatKey)}`
      : `group_code=eq.${encodeURIComponent(chatKey)}`;
    const grpRows = await sbOptionalGet(`groups?${groupFilter}&select=group_id,group_code&limit=1`);
    let rows: any[] = [];
    let isGroupTable = false;

    if (grpRows[0]?.group_id) {
      isGroupTable = true;
      rows = await sbOptionalGet(
        `group_contextual_messages?group_id=eq.${encodeURIComponent(strVal(grpRows[0].group_id))}&is_deleted=neq.true${beforeFilter}&select=*&order=created_at.desc&limit=${limit}`
      );
    } else {
      let peerUUID = teacherUUID;
      if (chatKey && chatKey.toLowerCase() !== 'saved') {
        if (isUUID(chatKey)) {
          peerUUID = chatKey;
        } else {
          const peerRows = await sbOptionalGet(
            `users?display_code=eq.${encodeURIComponent(chatKey)}&select=user_id&limit=1`
          );
          peerUUID = strVal(peerRows[0]?.user_id);
        }
      }
      if (peerUUID) {
        const [lowId, highId] =
          teacherUUID <= peerUUID ? [teacherUUID, peerUUID] : [peerUUID, teacherUUID];
        const convRows = await sbOptionalGet(
          `direct_conversations?user_low_id=eq.${encodeURIComponent(lowId)}&user_high_id=eq.${encodeURIComponent(highId)}&select=conversation_id&limit=1`
        );
        if (convRows[0]?.conversation_id) {
          rows = await sbOptionalGet(
            `direct_messages?conversation_id=eq.${encodeURIComponent(strVal(convRows[0].conversation_id))}&is_deleted=neq.true${beforeFilter}&select=*&order=created_at.desc&limit=${limit}`
          );
        }
      }
    }

    const visibleRows = rows.filter((r) => !isMessageHiddenForUser(r, teacherUUID));
    const ordered = visibleRows.slice().reverse();
    const senderIds = Array.from(
      new Set(ordered.map((r) => firstNonEmpty(r.sender_user_id, r.sender_id)).filter(Boolean))
    );
    const senderMap = new Map<string, any>();
    if (senderIds.length > 0) {
      const usersRows = await sbOptionalGet(
        `users?user_id=in.(${senderIds.map((id) => encodeURIComponent(id)).join(',')})&select=user_id,full_name,role,avatar_gcs_url`
      );
      for (const u of usersRows) senderMap.set(strVal(u.user_id), u);
    }

    const timeMeta = getTashkentTimeMeta();
    const messages = ordered.map((msg) => {
      const senderUUID = firstNonEmpty(msg.sender_user_id, msg.sender_id);
      const sender = senderMap.get(senderUUID) || {};
      const isMe = senderUUID === teacherUUID;
      const ts = firstNonEmpty(msg.created_at, msg.sent_at);
      const msgType = firstNonEmpty(msg.message_type, 'text');
      const mediaUrl = strVal(msg.media_url);
      const obj: Record<string, any> = {
        id: strVal(msg.message_id),
        dbTable: isGroupTable ? 'group_contextual_messages' : 'direct_messages',
        sender: firstNonEmpty(sender.full_name, 'Foydalanuvchi'),
        senderId: senderUUID,
        role: mapRoleLabel(strVal(sender.role)),
        avatar: normalizeStoredAvatarUrl(sender.avatar_gcs_url),
        me: isMe,
        mine: isMe,
        text: strVal(msg.message_text),
        type: msgType,
        mediaUrl,
        mediaMeta: msg.media_meta || {},
        replyToId: strVal(msg.reply_to_message_id),
        date: ts ? ts.slice(0, 10) : timeMeta.tashkentDateIso,
        time: extractHHMM(ts),
        createdAt: ts,
        status: 'sent',
        edited: boolVal(msg.is_edited, false),
        editedAt: strVal(msg.edited_at),
      };
      enrichChatMediaFields(obj, msgType, mediaUrl, msg.media_meta, strVal(msg.storage_path));
      return obj;
    });

    res.json({
      ok: true,
      chatKey,
      messages,
      hasMore: rows.length === limit,
      nextBefore: ordered[0]?.created_at || null,
    });
    return true;
  }

  // Backup POST /api/chat/:chatKey/messages handler (ensures chat send NEVER returns 404)
  const chatPostMatch = pathname.match(/^\/api\/chat\/([^/]+)\/messages$/);
  if (method === 'POST' && chatPostMatch) {
    const chatKey = decodeURIComponent(chatPostMatch[1]).trim();
    const text = strVal(body.text);
    const msgType = firstNonEmpty(body.type, 'text');
    const mediaUrl = strVal(body.mediaUrl || body.photoUrl || body.videoUrl || body.docUrl || body.voiceSrc);
    if (!text && !mediaUrl) {
      res.status(400).json({ ok: false, error: 'Xabar matnini kiriting' });
      return true;
    }

    const timeMeta = getTashkentTimeMeta();
    const nowIso = new Date().toISOString();
    const clientMsgId = strVal(body.clientMsgId).slice(0, 120);
    const mediaMeta: Record<string, any> = {};
    if (body.docName) mediaMeta.docName = strVal(body.docName);
    if (body.docSize) mediaMeta.docSize = strVal(body.docSize);
    if (body.voiceDur) mediaMeta.voiceDur = strVal(body.voiceDur);
    if (Number(body.voiceSeconds) > 0) mediaMeta.voiceSeconds = Number(body.voiceSeconds);
    if (Array.isArray(body.voicePeaks)) mediaMeta.voicePeaks = body.voicePeaks.slice(0, 64);

    // 1) Group match
    const grpFilter = isUUID(chatKey)
      ? `group_id=eq.${encodeURIComponent(chatKey)}`
      : `group_code=ilike.${encodeURIComponent(chatKey)}`;
    const grpRows = await sbOptionalGet(`groups?${grpFilter}&select=group_id,group_code&limit=1`);
    if (grpRows[0]?.group_id) {
      const canonicalGroupKey = firstNonEmpty(grpRows[0].group_code, chatKey);
      const grpPayload: Record<string, any> = {
        group_id: strVal(grpRows[0].group_id),
        sender_user_id: teacherUUID,
        message_text: text,
        message_type: msgType,
      };
      if (mediaUrl) grpPayload.media_url = mediaUrl;
      if (clientMsgId) {
        mediaMeta.clientMsgId = clientMsgId;
        if (isUUID(clientMsgId)) grpPayload.client_msg_id = clientMsgId;
      }
      if (Object.keys(mediaMeta).length > 0) grpPayload.media_meta = mediaMeta;

      let ins = await sbRest<any[]>('POST', 'group_contextual_messages', grpPayload, 'return=representation');
      for (let i = 0; i < 10 && !ins.ok; i++) {
        const errTxt = ins.errorText || '';
        if (isMissingColumnErr(errTxt)) {
          const m =
            errTxt.match(/Could not find the '([^']+)' column/i) ||
            errTxt.match(/column "([^"]+)" of relation/i);
          if (!m?.[1]) break;
          if (m[1] === 'sender_user_id') {
            delete grpPayload.sender_user_id;
            grpPayload.sender_id = teacherUUID;
          } else {
            delete grpPayload[m[1]];
          }
          ins = await sbRest<any[]>('POST', 'group_contextual_messages', grpPayload, 'return=representation');
          continue;
        }
        if (errTxt.includes('22P02') || /invalid input syntax/i.test(errTxt)) {
          if ('client_msg_id' in grpPayload) {
            delete grpPayload.client_msg_id;
            ins = await sbRest<any[]>('POST', 'group_contextual_messages', grpPayload, 'return=representation');
            continue;
          }
          if ('media_meta' in grpPayload) {
            delete grpPayload.media_meta;
            ins = await sbRest<any[]>('POST', 'group_contextual_messages', grpPayload, 'return=representation');
            continue;
          }
        }
        if (errTxt.includes('23502') || /not-null constraint/i.test(errTxt)) {
          let patched = false;
          if (errTxt.includes('sender_id') && !grpPayload.sender_id) {
            grpPayload.sender_id = teacherUUID;
            patched = true;
          }
          if (errTxt.includes('sender_role') && !grpPayload.sender_role) {
            grpPayload.sender_role = 'teacher';
            patched = true;
          }
          if (errTxt.includes('context_type') && !grpPayload.context_type) {
            grpPayload.context_type = 'group';
            patched = true;
          }
          if (errTxt.includes('chat_key') && !grpPayload.chat_key) {
            grpPayload.chat_key = canonicalGroupKey;
            patched = true;
          }
          if (patched) {
            ins = await sbRest<any[]>('POST', 'group_contextual_messages', grpPayload, 'return=representation');
            continue;
          }
        }
        if ((errTxt.includes('23514') || /check constraint/i.test(errTxt)) && grpPayload.message_type !== 'text') {
          grpPayload.message_type = 'text';
          ins = await sbRest<any[]>('POST', 'group_contextual_messages', grpPayload, 'return=representation');
          continue;
        }
        break;
      }
      if (!ins.ok) {
        const minPayload: Record<string, any> = {
          group_id: strVal(grpRows[0].group_id),
          sender_user_id: teacherUUID,
          message_text: text || (mediaUrl ? '[Media]' : ''),
          message_type: 'text',
        };
        if (mediaUrl) minPayload.media_url = mediaUrl;
        const retryMin = await sbRest<any[]>('POST', 'group_contextual_messages', minPayload, 'return=representation');
        if (retryMin.ok) ins = retryMin;
      }
      if (!ins.ok) {
        console.error('[FallbackChat] Group send failed:', ins.status, ins.errorText);
        res.status(500).json({ ok: false, error: "Guruh xabarini saqlab bo'lmadi" });
        return true;
      }
      const row =
        (Array.isArray(ins.data) ? ins.data[0] : ins.data && typeof ins.data === 'object' ? ins.data : null) || {
          message_id: crypto.randomUUID(),
          message_text: text,
          created_at: nowIso,
        };
      const sentMessage: Record<string, any> = {
        id: strVal(row.message_id || row.id) || crypto.randomUUID(),
        chatId: canonicalGroupKey,
        ...(clientMsgId ? { clientMsgId } : {}),
        sender: firstNonEmpty(user.name, 'Ustoz'),
        senderId: teacherUUID,
        mine: true,
        me: true,
        status: 'sent',
        text: row.message_text ?? text,
        type: msgType,
        mediaUrl,
        date: timeMeta.tashkentDateIso,
        time: extractHHMM(row.created_at || nowIso),
        createdAt: strVal(row.created_at) || nowIso,
      };
      enrichChatMediaFields(sentMessage, msgType, mediaUrl, mediaMeta, strVal(body.storagePath));
      broadcastWsEvent('chat:message', {
        chatKey: canonicalGroupKey,
        isDirect: false,
        clientMsgId: clientMsgId || undefined,
        message: { ...sentMessage, mine: false, me: false },
        senderUuid: teacherUUID,
        senderCode: firstNonEmpty(user.id, teacherUUID),
      });
      res.json({ ok: true, clientMsgId: clientMsgId || undefined, sentMessage, message: 'Xabar yuborildi' });
      return true;
    }

    // 2) Direct / Saved message
    const callerCode = strVal(user.id);
    let peerUUID = teacherUUID;
    let peerDisplayCode = chatKey;
    const isSelf =
      !chatKey ||
      chatKey.toLowerCase() === 'saved' ||
      chatKey === teacherUUID ||
      (callerCode && chatKey.toLowerCase() === callerCode.toLowerCase());
    if (!isSelf) {
      if (isUUID(chatKey)) {
        peerUUID = chatKey;
        const uRows = await sbOptionalGet(`users?user_id=eq.${encodeURIComponent(chatKey)}&select=user_id,display_code&limit=1`);
        if (uRows[0]?.display_code) peerDisplayCode = strVal(uRows[0].display_code);
      } else {
        const uRows = await sbOptionalGet(`users?display_code=ilike.${encodeURIComponent(chatKey)}&select=user_id,display_code&limit=1`);
        if (!uRows[0]?.user_id) {
          res.status(404).json({ ok: false, error: `"${chatKey}" foydalanuvchi yoki guruh topilmadi` });
          return true;
        }
        peerUUID = strVal(uRows[0].user_id);
        peerDisplayCode = firstNonEmpty(uRows[0].display_code, chatKey);
      }
    }

    const [lowId, highId] = teacherUUID <= peerUUID ? [teacherUUID, peerUUID] : [peerUUID, teacherUUID];
    let conversationId = '';
    const existingConv = await sbOptionalGet(
      `direct_conversations?user_low_id=eq.${encodeURIComponent(lowId)}&user_high_id=eq.${encodeURIComponent(highId)}&select=conversation_id&limit=1`
    );
    if (existingConv[0]?.conversation_id) {
      conversationId = strVal(existingConv[0].conversation_id);
    } else {
      const cIns = await sbRest<any[]>(
        'POST',
        'direct_conversations',
        { user_low_id: lowId, user_high_id: highId, last_message_at: nowIso },
        'return=representation'
      );
      if (cIns.ok && cIns.data?.[0]?.conversation_id) conversationId = strVal(cIns.data[0].conversation_id);
    }

    const isSavedSelf = peerUUID === teacherUUID;
    const canonicalDmKey = isSavedSelf ? 'saved' : peerDisplayCode;
    const dmPayload: Record<string, any> = {
      sender_user_id: teacherUUID,
      recipient_user_id: peerUUID,
      chat_key: canonicalDmKey,
      message_text: text,
      message_type: msgType,
    };
    if (conversationId) dmPayload.conversation_id = conversationId;
    if (mediaUrl) dmPayload.media_url = mediaUrl;
    if (clientMsgId) dmPayload.client_msg_id = clientMsgId;
    if (Object.keys(mediaMeta).length > 0) dmPayload.media_meta = mediaMeta;

    let dmIns = await sbRest<any[]>('POST', 'direct_messages', dmPayload, 'return=representation');
    for (let i = 0; i < 8 && !dmIns.ok; i++) {
      const errTxt = dmIns.errorText || '';
      const m =
        errTxt.match(/Could not find the '([^']+)' column/i) ||
        errTxt.match(/column "([^"]+)" of relation/i);
      if (m?.[1]) {
        if (m[1] === 'sender_user_id') {
          delete dmPayload.sender_user_id;
          dmPayload.sender_id = teacherUUID;
        } else if (m[1] === 'recipient_user_id') {
          delete dmPayload.recipient_user_id;
          dmPayload.recipient_id = peerUUID;
        } else {
          delete dmPayload[m[1]];
        }
        dmIns = await sbRest<any[]>('POST', 'direct_messages', dmPayload, 'return=representation');
        continue;
      }
      if (errTxt.includes('23502')) {
        let patched = false;
        if (errTxt.includes('sender_id') && !dmPayload.sender_id) {
          dmPayload.sender_id = teacherUUID;
          patched = true;
        }
        if (errTxt.includes('recipient_id') && !dmPayload.recipient_id) {
          dmPayload.recipient_id = peerUUID;
          patched = true;
        }
        if (patched) {
          dmIns = await sbRest<any[]>('POST', 'direct_messages', dmPayload, 'return=representation');
          continue;
        }
      }
      break;
    }

    if (!dmIns.ok || !dmIns.data?.[0]) {
      console.error('[FallbackChat] Direct message insert failed:', dmIns.status, dmIns.errorText);
      res.status(500).json({ ok: false, error: "Xabarni bazaga saqlab bo'lmadi" });
      return true;
    }

    const dmRow = dmIns.data[0];
    const sentMessage: Record<string, any> = {
      id: strVal(dmRow.message_id || dmRow.id),
      chatId: canonicalDmKey,
      ...(clientMsgId ? { clientMsgId } : {}),
      sender: firstNonEmpty(user.name, 'Ustoz'),
      senderId: teacherUUID,
      mine: true,
      me: true,
      status: 'sent',
      text: dmRow.message_text ?? text,
      type: msgType,
      mediaUrl,
      date: timeMeta.tashkentDateIso,
      time: extractHHMM(dmRow.created_at || nowIso),
      createdAt: strVal(dmRow.created_at) || nowIso,
    };
    enrichChatMediaFields(sentMessage, msgType, mediaUrl, mediaMeta, strVal(body.storagePath));
    const senderCode = firstNonEmpty(user.id, teacherUUID);
    broadcastWsEvent(
      'chat:message',
      {
        chatKey: isSavedSelf ? 'saved' : senderCode,
        peerChatKey: canonicalDmKey,
        isDirect: true,
        clientMsgId: clientMsgId || undefined,
        message: { ...sentMessage, mine: false, me: false },
        senderUuid: teacherUUID,
        senderCode,
        recipientUuid: peerUUID,
        recipientCode: canonicalDmKey,
      },
      isSavedSelf ? [teacherUUID] : [peerUUID, teacherUUID]
    );
    res.json({ ok: true, clientMsgId: clientMsgId || undefined, sentMessage, message: 'Xabar yuborildi' });
    return true;
  }

  // Chat message edit / delete (with archive!) / reactions / read / settings
  const chatMsgMatch = pathname.match(/^\/api\/chat\/([^/]+)\/messages\/([^/]+)$/);
  if (chatMsgMatch) {
    const chatKey = decodeURIComponent(chatMsgMatch[1]);
    const msgId = decodeURIComponent(chatMsgMatch[2]);

    const adaptivePatch = async (
      table: 'group_contextual_messages' | 'direct_messages',
      payloadObj: Record<string, any>
    ) => {
      const patchBody: Record<string, any> = { ...payloadObj };
      let resPatch = await sbRest<any[]>(
        'PATCH',
        `${table}?message_id=eq.${encodeURIComponent(msgId)}&sender_user_id=eq.${encodeURIComponent(teacherUUID)}`,
        patchBody,
        'return=representation'
      );
      for (let retry = 0; retry < 3 && !resPatch.ok && isMissingColumnErr(resPatch.errorText); retry++) {
        const m =
          resPatch.errorText.match(/Could not find the '([^']+)' column/i) ||
          resPatch.errorText.match(/column "([^"]+)" of relation/i);
        if (m && m[1] && m[1] in patchBody && m[1] !== 'message_text') {
          delete patchBody[m[1]];
          resPatch = await sbRest<any[]>(
            'PATCH',
            `${table}?message_id=eq.${encodeURIComponent(msgId)}&sender_user_id=eq.${encodeURIComponent(teacherUUID)}`,
            patchBody,
            'return=representation'
          );
        } else {
          break;
        }
      }
      return resPatch;
    };

    if (method === 'PATCH') {
      const newText = strVal(body.text);
      if (!newText) {
        res.status(400).json({ ok: false, error: "Xabar matni bo'sh bo'lishi mumkin emas" });
        return true;
      }
      const nowIso = new Date().toISOString();
      const [gRes, dRes] = await Promise.all([
        adaptivePatch('group_contextual_messages', {
          message_text: newText,
          is_edited: true,
          edited_at: nowIso,
        }),
        adaptivePatch('direct_messages', {
          message_text: newText,
          is_edited: true,
          edited_at: nowIso,
        }),
      ]);

      const updatedRow =
        (gRes.ok && Array.isArray(gRes.data) && gRes.data[0]) ||
        (dRes.ok && Array.isArray(dRes.data) && dRes.data[0]) ||
        null;

      if (!updatedRow) {
        if (!gRes.ok && !dRes.ok) {
          sbWriteOrFail(res, gRes, 'PATCH /api/chat/messages', "Xabarni tahrirlab bo'lmadi");
          return true;
        }
        res.status(403).json({
          ok: false,
          error: "Faqat o'zingiz yuborgan mavjud xabarni tahrirlashingiz mumkin",
        });
        return true;
      }

      const senderCode = strVal(req.body?.senderCode) || '';
      const editEventPayload = {
        chatKey,
        senderChatKey: senderCode,
        messageId: msgId,
        text: newText,
        edited: true,
        editedAt: nowIso,
        senderId: teacherUUID,
      };
      // Broadcast canonical chat:edited event so the 2nd party sees "(tahrirlandi)" live!
      broadcastWsEvent('chat:edited', editEventPayload);

      res.json({
        ok: true,
        editedMessage: {
          id: msgId,
          chatKey,
          text: newText,
          edited: true,
          editedAt: nowIso,
          senderId: teacherUUID,
          mine: true,
          me: true,
        },
        message: 'Xabar tahrirlandi va saqlandi',
      });
      return true;
    }

    if (method === 'DELETE') {
      const nowIso = new Date().toISOString();
      const requestedScope = firstNonEmpty(req.query.scope, body.scope, 'everyone');

      // 1. Fetch message row regardless of author so permission resolver can distinguish
      // author vs privileged group moderator vs non-author self-delete
      const [existingGroupRows, existingDirectRows] = await Promise.all([
        sbOptionalGet(
          `group_contextual_messages?message_id=eq.${encodeURIComponent(msgId)}&select=*&limit=1`
        ),
        sbOptionalGet(
          `direct_messages?message_id=eq.${encodeURIComponent(msgId)}&select=*&limit=1`
        ),
      ]);

      const existingRow = existingGroupRows[0] || existingDirectRows[0] || null;
      const sourceTable: 'group_contextual_messages' | 'direct_messages' | null = existingGroupRows[0]
        ? 'group_contextual_messages'
        : existingDirectRows[0]
          ? 'direct_messages'
          : null;

      if (!existingRow || !sourceTable) {
        res.json({
          ok: true,
          deletedId: msgId,
          scope: requestedScope === 'me' ? 'me' : 'everyone',
          archived: false,
          message: "Xabar allaqachon o'chirilgan",
        });
        return true;
      }

      const senderUuid = firstNonEmpty(existingRow.sender_user_id, existingRow.sender_id);
      const isAuthor = senderUuid === teacherUUID;
      const isGroupChat = sourceTable === 'group_contextual_messages';
      const perm = resolveMessageDeletePermission({
        isAuthor,
        isGroupChat,
        userRole,
        requestedScope,
      });

      if (!perm.allowed) {
        res.status(403).json({
          ok: false,
          error: "Bu xabarni o'chirishga ruxsat yo'q",
        });
        return true;
      }

      // Scope = 'me': hide ONLY for current user via deleted_for_user_ids (no global delete, no WS broadcast!)
      if (perm.effectiveScope === 'me') {
        const currentHidden = Array.isArray(existingRow.deleted_for_user_ids)
          ? existingRow.deleted_for_user_ids.map((id: any) => strVal(id)).filter(Boolean)
          : [];
        const nextHidden = Array.from(new Set([...currentHidden, teacherUUID]));
        const hideRes = await sbRest<any[]>(
          'PATCH',
          `${sourceTable}?message_id=eq.${encodeURIComponent(msgId)}`,
          { deleted_for_user_ids: nextHidden },
          'return=representation'
        );
        if (!hideRes.ok && !isMissingColumnErr(hideRes.errorText)) {
          sbWriteOrFail(res, hideRes, 'DELETE /api/chat/messages (scope=me)', "Xabarni o'chirib bo'lmadi");
          return true;
        }
        res.json({
          ok: true,
          deletedId: msgId,
          scope: 'me',
          archived: false,
          message: "Xabar faqat sizning oynangizdan o'chirildi",
        });
        return true;
      }

      // Scope = 'everyone': archive first, then soft-delete globally
      let archived = false;
      const meta = existingRow.media_meta && typeof existingRow.media_meta === 'object' ? existingRow.media_meta : {};
      const archiveRes = await sbRest(
        'POST',
        'chat_messages_archive',
        {
          source_table: sourceTable,
          original_message_id: msgId,
          chat_key: chatKey,
          group_id: existingRow.group_id || null,
          conversation_id: existingRow.conversation_id || null,
          sender_user_id: existingRow.sender_user_id || teacherUUID,
          recipient_user_id: existingRow.recipient_user_id || null,
          message_type: firstNonEmpty(existingRow.message_type, 'text'),
          message_text: strVal(existingRow.message_text),
          media_url: existingRow.media_url || null,
          storage_path: firstNonEmpty(existingRow.storage_path, meta.storage_path, meta.storagePath) || null,
          media_meta: meta,
          is_edited: boolVal(existingRow.is_edited, false),
          edited_at: existingRow.edited_at || null,
          original_created_at: existingRow.created_at || null,
          deleted_by: teacherUUID,
          deleted_at: nowIso,
        },
        'return=minimal'
      );
      archived = archiveRes.ok;

      const patchPayload: Record<string, any> = {
        is_deleted: true,
        deleted_at: nowIso,
        deleted_by: teacherUUID,
      };
      let delRes = await sbRest<any[]>(
        'PATCH',
        `${sourceTable}?message_id=eq.${encodeURIComponent(msgId)}`,
        patchPayload,
        'return=representation'
      );
      for (let retry = 0; retry < 3 && !delRes.ok && isMissingColumnErr(delRes.errorText); retry++) {
        const m =
          delRes.errorText.match(/Could not find the '([^']+)' column/i) ||
          delRes.errorText.match(/column "([^"]+)" of relation/i);
        if (m && m[1] && m[1] in patchPayload && m[1] !== 'is_deleted') {
          delete patchPayload[m[1]];
          delRes = await sbRest<any[]>(
            'PATCH',
            `${sourceTable}?message_id=eq.${encodeURIComponent(msgId)}`,
            patchPayload,
            'return=representation'
          );
        } else {
          break;
        }
      }

      if (!delRes.ok) {
        sbWriteOrFail(res, delRes, 'DELETE /api/chat/messages', "Xabarni o'chirib bo'lmadi");
        return true;
      }

      const deletedRow = Array.isArray(delRes.data) && delRes.data[0] ? delRes.data[0] : null;

      broadcastWsEvent('chat:deleted', {
        chatKey,
        messageId: msgId,
        scope: 'everyone',
        deletedAt: nowIso,
        deletedBy: teacherUUID,
        archived: archived || Boolean(deletedRow),
      });

      res.json({
        ok: true,
        deletedId: msgId,
        scope: 'everyone',
        archived: archived || Boolean(deletedRow),
        message: "Xabar hamma uchun o'chirildi va arxivga saqlandi",
      });
      return true;
    }
  }

  const chatReactMatch = pathname.match(/^\/api\/chat\/([^/]+)\/messages\/([^/]+)\/reactions$/);
  if (method === 'POST' && chatReactMatch) {
    const chatKey = decodeURIComponent(chatReactMatch[1]);
    const msgId = decodeURIComponent(chatReactMatch[2]);
    const emoji = firstNonEmpty(body.emoji, body.value);
    const kind = firstNonEmpty(body.kind, 'emoji');
    if (!emoji) {
      res.status(400).json({ ok: false, error: 'Reaksiya tanlanmadi' });
      return true;
    }
    if (!isUUID(msgId)) {
      res.status(400).json({ ok: false, error: "Xabar identifikatori noto'g'ri" });
      return true;
    }

    const lockKey = `${teacherUUID}:${msgId}`;
    await runSerializedReaction(lockKey, async () => {
      // Determine target column directly so queries never trigger PostgREST or-filter quirks
      const isDirectRows = await sbOptionalGet(
        `direct_messages?message_id=eq.${encodeURIComponent(msgId)}&select=message_id&limit=1`
      );
      const targetCol = isDirectRows.length > 0 ? 'direct_message_id' : 'group_message_id';

      // Fetch ALL existing reactions by this user on this message to enforce strict 1 person = 1 sticker
      const existing = await sbOptionalGet(
        `message_reactions?user_id=eq.${encodeURIComponent(teacherUUID)}&${targetCol}=eq.${encodeURIComponent(msgId)}&select=reaction_id,reaction_value&limit=20`
      );
      const plan = computeNextUserReaction(
        existing.map((row: any) => ({
          id: strVal(row.reaction_id),
          emoji: strVal(row.reaction_value),
        })),
        emoji
      );

      // Delete any previous reaction(s) by this user on this message
      for (const delId of plan.toDeleteIds) {
        const delRes = await sbRest(
          'DELETE',
          `message_reactions?reaction_id=eq.${encodeURIComponent(delId)}`,
          undefined,
          'return=minimal'
        );
        if (!sbWriteOrFail(res, delRes, 'DELETE message_reactions', "Reaksiyani yangilab bo'lmadi")) {
          return;
        }
      }

      // Insert new reaction if added or replaced (with idempotent 23505/409 recovery)
      if (plan.toInsertEmoji) {
        const payload: Record<string, any> = {
          user_id: teacherUUID,
          reaction_value: plan.toInsertEmoji,
          reaction_kind: kind,
          [targetCol]: msgId,
        };
        let insRes = await sbRest('POST', 'message_reactions', payload, 'return=minimal');
        if (
          !insRes.ok &&
          (insRes.status === 409 || String(insRes.errorText || '').includes('23505'))
        ) {
          await sbRest(
            'DELETE',
            `message_reactions?user_id=eq.${encodeURIComponent(teacherUUID)}&${targetCol}=eq.${encodeURIComponent(msgId)}`,
            undefined,
            'return=minimal'
          );
          insRes = await sbRest('POST', 'message_reactions', payload, 'return=minimal');
        }
        if (!sbWriteOrFail(res, insRes, 'POST message_reactions', "Reaksiyani saqlab bo'lmadi")) {
          return;
        }
      }

      // Query authoritative final reactions list for this message
      const allMsgReactions = await sbOptionalGet(
        `message_reactions?${targetCol}=eq.${encodeURIComponent(msgId)}&select=reaction_id,user_id,reaction_value,reaction_kind&order=created_at.asc`
      );
      const reactorIds = Array.from(
        new Set(allMsgReactions.map((r: any) => strVal(r.user_id)).filter(isUUID))
      );
      const userInfoMap = new Map<string, { full_name?: string; avatar_gcs_url?: string }>();
      userInfoMap.set(teacherUUID, {
        full_name: firstNonEmpty(user.name, "O'qituvchi"),
        avatar_gcs_url: normalizeStoredAvatarUrl(user.avatar),
      });
      if (reactorIds.length > 0) {
        const uRows = await sbOptionalGet(
          `users?user_id=in.(${reactorIds.join(',')})&select=user_id,full_name,avatar_gcs_url`
        );
        for (const u of uRows) {
          if (u?.user_id) {
            userInfoMap.set(strVal(u.user_id), {
              full_name: firstNonEmpty(u.full_name, 'Foydalanuvchi'),
              avatar_gcs_url: normalizeStoredAvatarUrl(u.avatar_gcs_url),
            });
          }
        }
      }

      const finalReactionsForCaller = groupReactionRowsForMessage(
        allMsgReactions,
        teacherUUID,
        userInfoMap
      );
      // Neutral broadcast list (clients compute `isMine` against their own user UUID)
      const finalReactionsNeutral = groupReactionRowsForMessage(
        allMsgReactions,
        '',
        userInfoMap
      );

      const reactedAt = new Date().toISOString();
      broadcastWsEvent('chat:reaction', {
        chatKey,
        messageId: msgId,
        emoji,
        previousEmoji: plan.previousEmoji,
        action: plan.action,
        added: plan.added,
        reactedAt,
        reactions: finalReactionsNeutral,
        user: {
          id: teacherUUID,
          code: strVal(user.id),
          name: firstNonEmpty(user.name, "O'qituvchi"),
          avatar: strVal(user.avatar),
        },
      });

      res.json({
        ok: true,
        added: plan.added,
        action: plan.action,
        emoji,
        previousEmoji: plan.previousEmoji,
        reactedAt,
        reactions: finalReactionsForCaller,
        message: 'Reaksiya yangilandi',
      });
    });
    return true;
  }

  const chatReadMatch = pathname.match(/^\/api\/chat\/([^/]+)\/read$/);
  if (method === 'POST' && chatReadMatch) {
    const rawChatKey = decodeURIComponent(chatReadMatch[1]);
    const cleanChatKey = rawChatKey.replace(/^(group|grp|dm):/i, '').trim();
    const readNowIso = new Date().toISOString();
    const readRes = await sbRest(
      'POST',
      'chat_user_settings?on_conflict=user_id,chat_key',
      { user_id: teacherUUID, chat_key: cleanChatKey || rawChatKey, last_read_at: readNowIso },
      'resolution=merge-duplicates,return=minimal'
    );
    if (!sbWriteOrFail(res, readRes, 'POST /api/chat/read', "O'qilganlik holatini saqlab bo'lmadi")) {
      return true;
    }

    const rawIds: string[] = Array.isArray(body.messageIds)
      ? Array.from(new Set(body.messageIds.map((x: any) => String(x || '').trim()).filter(isUUID))).slice(0, 100)
      : [];
    const readerCode = strVal(user.id || user.display_code || teacherUUID);
    const pool = getPgPool();
    let markedCount = 0;
    const participantUuids = new Set<string>([teacherUUID]);
    let peerChatKeyForBroadcast = cleanChatKey || rawChatKey;

    if (pool && isUUID(teacherUUID) && rawIds.length > 0) {
      try {
        const [grpFound, dmFound] = await Promise.all([
          pool.query(
            `SELECT message_id, sender_user_id, group_id FROM public.group_contextual_messages WHERE message_id = ANY($1::uuid[])`,
            [rawIds]
          ),
          pool.query(
            `SELECT message_id, sender_user_id, recipient_user_id, chat_key FROM public.direct_messages WHERE message_id = ANY($1::uuid[])`,
            [rawIds]
          ),
        ]);

        const grpMsgIds: string[] = [];
        for (const r of grpFound.rows || []) {
          if (r.sender_user_id && String(r.sender_user_id) !== teacherUUID) {
            grpMsgIds.push(String(r.message_id));
            participantUuids.add(String(r.sender_user_id));
          }
        }
        const dmMsgIds: string[] = [];
        for (const r of dmFound.rows || []) {
          if (r.sender_user_id && String(r.sender_user_id) !== teacherUUID) {
            dmMsgIds.push(String(r.message_id));
            participantUuids.add(String(r.sender_user_id));
          }
          if (r.recipient_user_id) participantUuids.add(String(r.recipient_user_id));
        }

        if (grpMsgIds.length > 0) {
          const insGrp = await pool.query(
            `INSERT INTO public.message_read_receipts (group_message_id, user_id, delivered_at, read_at)
             SELECT unnest($1::uuid[]), $2::uuid, $3::timestamptz, $3::timestamptz
             ON CONFLICT (group_message_id, user_id) WHERE group_message_id IS NOT NULL
             DO UPDATE SET read_at = COALESCE(public.message_read_receipts.read_at, EXCLUDED.read_at)`,
            [grpMsgIds, teacherUUID, readNowIso]
          );
          markedCount += insGrp.rowCount || grpMsgIds.length;
          const gRowId = grpFound.rows?.[0]?.group_id;
          if (gRowId) {
            const gCodeRes = await pool.query(
              `SELECT group_code FROM public.groups WHERE group_id = $1::uuid LIMIT 1`,
              [gRowId]
            );
            if (gCodeRes.rows?.[0]?.group_code) {
              peerChatKeyForBroadcast = String(gCodeRes.rows[0].group_code);
            }
          }
        }
        if (dmMsgIds.length > 0) {
          const insDm = await pool.query(
            `INSERT INTO public.message_read_receipts (direct_message_id, user_id, delivered_at, read_at)
             SELECT unnest($1::uuid[]), $2::uuid, $3::timestamptz, $3::timestamptz
             ON CONFLICT (direct_message_id, user_id) WHERE direct_message_id IS NOT NULL
             DO UPDATE SET read_at = COALESCE(public.message_read_receipts.read_at, EXCLUDED.read_at)`,
            [dmMsgIds, teacherUUID, readNowIso]
          );
          markedCount += insDm.rowCount || dmMsgIds.length;
          peerChatKeyForBroadcast = readerCode;
        }
        const confirmedReadIds = [...grpMsgIds, ...dmMsgIds];
        if (confirmedReadIds.length > 0) {
          broadcastWsEvent(
            'chat:read',
            {
              chatKey: peerChatKeyForBroadcast,
              originChatKey: cleanChatKey || rawChatKey,
              readerId: teacherUUID,
              readerCode,
              readAt: readNowIso,
              messageIds: confirmedReadIds,
            },
            Array.from(participantUuids)
          );
        }
        res.json({ ok: true, markedCount, messageIds: confirmedReadIds });
        return true;
      } catch (err: any) {
        console.error('[POST /api/chat/read PG Error]:', err?.message || err);
        res.status(500).json({ ok: false, error: "O'qilganlik holatini bazaga yozib bo'lmadi" });
        return true;
      }
    }

    res.json({ ok: true, markedCount: 0, messageIds: [] });
    return true;
  }

  const chatSettingsMatch = pathname.match(/^\/api\/chat\/([^/]+)\/settings$/);
  if ((method === 'PUT' || method === 'PATCH') && chatSettingsMatch) {
    const chatKey = decodeURIComponent(chatSettingsMatch[1]);
    const setRes = await sbRest(
      'POST',
      'chat_user_settings?on_conflict=user_id,chat_key',
      {
        user_id: teacherUUID,
        chat_key: chatKey,
        ...(body.isPinned !== undefined ? { is_pinned: Boolean(body.isPinned) } : {}),
        ...(body.isMuted !== undefined ? { is_muted: Boolean(body.isMuted) } : {}),
        ...(body.isArchived !== undefined ? { is_archived: Boolean(body.isArchived) } : {}),
        ...(body.autoDeleteTtl !== undefined ? { auto_delete_ttl: numVal(body.autoDeleteTtl, 0) } : {}),
        ...(body.chatTheme !== undefined ? { chat_theme: strVal(body.chatTheme) } : {}),
      },
      'resolution=merge-duplicates,return=minimal'
    );
    if (!sbWriteOrFail(res, setRes, 'PUT /api/chat/settings', "Chat sozlamalarini saqlab bo'lmadi")) {
      return true;
    }
    res.json({ ok: true, message: 'Chat sozlamalari saqlandi' });
    return true;
  }

  // Notifications actions
  if (method === 'POST' && pathname === '/api/notifications/mark-all-read') {
    let updRes = await sbRest(
      'PATCH',
      `teacher_notifications?teacher_id=eq.${encodeURIComponent(teacherUUID)}`,
      { is_read: true, read_at: new Date().toISOString() },
      'return=minimal'
    );
    if (!updRes.ok && isMissingColumnErr(updRes.errorText)) {
      updRes = await sbRest(
        'PATCH',
        `teacher_notifications?teacher_id=eq.${encodeURIComponent(teacherUUID)}`,
        { is_read: true },
        'return=minimal'
      );
    }
    if (!sbWriteOrFail(res, updRes, 'POST /api/notifications/mark-all-read', "Bildirishnomalarni yangilab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID);
    return true;
  }
  const notifReadMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (method === 'POST' && notifReadMatch) {
    const nid = decodeURIComponent(notifReadMatch[1]);
    if (!isUUID(nid)) {
      res.json({ ok: true, notificationId: nid, read: true });
      return true;
    }
    const scopedFilter = `teacher_notifications?notification_id=eq.${encodeURIComponent(nid)}&teacher_id=eq.${encodeURIComponent(teacherUUID)}`;
    let updRes = await sbRest(
      'PATCH',
      scopedFilter,
      { is_read: true, read_at: new Date().toISOString() },
      'return=minimal'
    );
    if (!updRes.ok && isMissingColumnErr(updRes.errorText)) {
      updRes = await sbRest('PATCH', scopedFilter, { is_read: true }, 'return=minimal');
    }
    if (!sbWriteOrFail(res, updRes, 'POST /api/notifications/read', "Bildirishnomani belgilab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { notificationId: nid, read: true });
    return true;
  }
  const notifDelMatch = pathname.match(/^\/api\/notifications\/([^/]+)$/);
  if (method === 'DELETE' && notifDelMatch) {
    const nid = decodeURIComponent(notifDelMatch[1]);
    if (!isUUID(nid)) {
      res.status(400).json({ ok: false, error: "Bildirishnoma identifikatori noto'g'ri" });
      return true;
    }
    const delRes = await sbRest(
      'DELETE',
      `teacher_notifications?notification_id=eq.${encodeURIComponent(nid)}&teacher_id=eq.${encodeURIComponent(teacherUUID)}`,
      undefined,
      'return=minimal'
    );
    if (!sbWriteOrFail(res, delRes, 'DELETE /api/notifications', "Bildirishnomani o'chirib bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: "Bildirishnoma o'chirildi" });
    return true;
  }

  // Library material like & primary toggle
  const libLikeMatch = pathname.match(/^\/api\/library\/materials\/([^/]+)\/like$/);
  if (method === 'POST' && libLikeMatch) {
    const mid = decodeURIComponent(libLikeMatch[1]);
    const existing = await sbOptionalGet(
      `library_material_likes?material_id=eq.${encodeURIComponent(mid)}&user_id=eq.${encodeURIComponent(teacherUUID)}&limit=1`
    );
    let likedByMe = false;
    if (existing.length > 0) {
      const delRes = await sbRest(
        'DELETE',
        `library_material_likes?material_id=eq.${encodeURIComponent(mid)}&user_id=eq.${encodeURIComponent(teacherUUID)}`,
        undefined,
        'return=minimal'
      );
      if (!sbWriteOrFail(res, delRes, 'DELETE library_material_likes', "Laykni olib tashlab bo'lmadi")) {
        return true;
      }
    } else {
      const insRes = await sbRest(
        'POST',
        'library_material_likes',
        { material_id: mid, user_id: teacherUUID },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, insRes, 'POST library_material_likes', "Laykni saqlab bo'lmadi")) {
        return true;
      }
      likedByMe = true;
    }
    const allLikes = await sbOptionalGet(`library_material_likes?material_id=eq.${encodeURIComponent(mid)}&select=user_id`);
    await respondFreshState(res, teacherUUID, { likes: allLikes.length, likedByMe });
    return true;
  }

  const libPrimMatch = pathname.match(/^\/api\/library\/materials\/([^/]+)\/primary$/);
  if (method === 'PATCH' && libPrimMatch) {
    const mid = decodeURIComponent(libPrimMatch[1]);
    const updRes = await sbRest(
      'PATCH',
      `library_materials?material_id=eq.${encodeURIComponent(mid)}`,
      { is_recommended: Boolean(body.isPrimary) },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, updRes, 'PATCH /api/library/materials/primary', "Material holatini yangilab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: 'Material holati yangilandi' });
    return true;
  }

  // Extra cards CRUD
  if (method === 'POST' && pathname === '/api/teacher/cards') {
    const cardNumber = firstNonEmpty(body.cardNumber, body.number);
    if (digitsOnly(cardNumber).length < 16) {
      res.status(400).json({ ok: false, error: '16 xonali karta raqamini kiriting' });
      return true;
    }
    const isPrimary = Boolean(body.setAsPrimary ?? body.isPrimary);
    if (isPrimary) {
      const resetRes = await sbRest(
        'PATCH',
        `teacher_payout_cards?teacher_id=eq.${encodeURIComponent(teacherUUID)}`,
        { is_primary: false },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, resetRes, 'PATCH teacher_payout_cards reset', "Karta holatini yangilab bo'lmadi")) {
        return true;
      }
    }
    const cardRow = {
      card_id: crypto.randomUUID(),
      teacher_id: teacherUUID,
      card_number: cardNumber,
      card_label: firstNonEmpty(body.cardLabel, body.label, 'Karta'),
      is_primary: isPrimary,
    };
    const insRes = await sbRest('POST', 'teacher_payout_cards', cardRow, 'return=minimal');
    if (!sbWriteOrFail(res, insRes, 'POST /api/teacher/cards', "Kartani qo'shib bo'lmadi")) {
      return true;
    }
    if (isPrimary) {
      const uRes = await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(teacherUUID)}`,
        { payout_card_number: cardNumber },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, uRes, 'PATCH users payout_card_number', "Asosiy kartani profilga saqlab bo'lmadi")) {
        return true;
      }
    }
    await respondFreshState(res, teacherUUID, { card: cardRow, message: "Karta muvaffaqiyatli qo'shildi" });
    return true;
  }
  const cardDelMatch = pathname.match(/^\/api\/teacher\/cards\/([^/]+)$/);
  if (method === 'DELETE' && cardDelMatch) {
    const cid = decodeURIComponent(cardDelMatch[1]);
    const delRes = await sbRest(
      'DELETE',
      `teacher_payout_cards?card_id=eq.${encodeURIComponent(cid)}&teacher_id=eq.${encodeURIComponent(teacherUUID)}`,
      undefined,
      'return=minimal'
    );
    if (!sbWriteOrFail(res, delRes, 'DELETE /api/teacher/cards', "Kartani o'chirib bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { message: "Karta o'chirildi" });
    return true;
  }

  // Group pin / delete / update
  const grpPinMatch = pathname.match(/^\/api\/groups\/([^/]+)\/toggle-pin$/);
  if (method === 'POST' && grpPinMatch) {
    const resolved = await resolveGroupScoped(decodeURIComponent(grpPinMatch[1]), teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      return true;
    }
    const nextPinned = !boolVal(resolved.row.is_pinned, false);
    const pinRes = await sbRest(
      'PATCH',
      `groups?group_id=eq.${encodeURIComponent(resolved.groupUUID)}`,
      { is_pinned: nextPinned },
      'return=minimal'
    );
    if (!sbWriteOrFail(res, pinRes, 'POST /api/groups/toggle-pin', "Guruhni qadab bo'lmadi")) {
      return true;
    }
    await respondFreshState(res, teacherUUID, { pinned: nextPinned, isPinned: nextPinned });
    return true;
  }

  const grpMatch = pathname.match(/^\/api\/groups\/([^/]+)$/);
  if (grpMatch) {
    const resolved = await resolveGroupScoped(decodeURIComponent(grpMatch[1]), teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      return true;
    }
    if (method === 'DELETE') {
      const delRes = await sbRest(
        'PATCH',
        `groups?group_id=eq.${encodeURIComponent(resolved.groupUUID)}`,
        { is_active: false },
        'return=minimal'
      );
      if (!sbWriteOrFail(res, delRes, 'DELETE /api/groups', "Guruhni o'chirib bo'lmadi")) {
        return true;
      }
      await respondFreshState(res, teacherUUID, { message: "Guruh o'chirildi" });
      return true;
    }
    if (method === 'PUT' || method === 'PATCH') {
      const patch: Record<string, any> = {};
      if (body.startDate !== undefined || body.start_date !== undefined) {
        const requestedStart = strVal(body.startDate ?? body.start_date).slice(0, 10);
        const curGrp = await sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(resolved.groupUUID)}&select=start_date&limit=1`);
        const existingStart = strVal(curGrp[0]?.start_date).slice(0, 10);
        if (existingStart && requestedStart && requestedStart !== existingStart) {
          res.status(400).json({
            ok: false,
            error: "Guruh boshlangan sanasi hisob-kitob aniqligi uchun o'zgartirilmaydi.",
          });
          return true;
        }
      }
      if (body.name || body.code) patch.group_code = firstNonEmpty(body.code, body.name);
      if (body.level) patch.level = mapLevelInputToDB(strVal(body.level)).dbEnum;
      if (body.room !== undefined) patch.room_number = strVal(body.room);
      if (body.time || body.startTime) {
        const parsed = parseLessonTimeRange(
          firstNonEmpty(body.time, body.startTime),
          numVal(body.durationMin, 90)
        );
        patch.lesson_start_time = parsed.startDB;
        patch.lesson_duration_min = parsed.durationMin;
        patch.lesson_end_time = parsed.endDB;
      }
      const customDays = stringSliceVal(body.daysList);
      const schedRaw = firstNonEmpty(body.cat, body.sched, body.scheduleType, body.days);
      if (schedRaw || customDays.length > 0) {
        const sInfo = mapScheduleInputToDB(schedRaw, customDays);
        patch.schedule_type = sInfo.dbEnum;
        if (customDays.length > 0) patch.custom_days_list = customDays;
      }
      if (body.monthlyPrice !== undefined || body.price !== undefined) {
        patch.monthly_price_som = numVal(body.monthlyPrice ?? body.price, 500000);
      }
      if (body.pinned !== undefined || body.isPinned !== undefined) {
        patch.is_pinned = boolVal(body.pinned ?? body.isPinned, false);
      }
      if (body.live !== undefined || body.isLive !== undefined) {
        patch.is_live_now = boolVal(body.live ?? body.isLive, false);
      }

      if (Object.keys(patch).length > 0) {
        let upd = await sbRest(
          'PATCH',
          `groups?group_id=eq.${encodeURIComponent(resolved.groupUUID)}`,
          patch,
          'return=minimal'
        );
        if (!upd.ok && isMissingColumnErr(upd.errorText)) {
          delete patch.custom_days_list;
          delete patch.lesson_end_time;
          upd = await sbRest(
            'PATCH',
            `groups?group_id=eq.${encodeURIComponent(resolved.groupUUID)}`,
            patch,
            'return=minimal'
          );
        }
        if (!sbWriteOrFail(res, upd, 'PUT /api/groups', "Guruh ma'lumotlarini saqlab bo'lmadi")) {
          return true;
        }
      }
      await respondFreshState(res, teacherUUID, { message: "Guruh ma'lumotlari saqlandi" });
      return true;
    }
  }

  // Delegate ALL remaining Go-parity domain routes (toggle-live, curriculum, lessons,
  // mark-all-present, close-lesson, curriculum-units, students CRUD/attendance/grade/scores/
  // coins/contact/payment, cards/primary, notifications/clear-read, reception-alerts,
  // support-dispatch/queue, diagnostics)
  const handledDomain = await handleFallbackDomainRoutes({
    method,
    pathname,
    body,
    teacherUUID,
    userRole,
    res,
    respondFreshState,
    nextStudentCode: generateUniqueStudentCode,
  });
  if (handledDomain) return true;

  // Reception schedule / Student library
  if (method === 'GET' && pathname === '/api/reception/schedule') {
    const state = await fetchPlatformStateDirect(teacherUUID);
    res.json({
      ok: true,
      teacher: state.teacher,
      groups: state.groups,
      dateIso: state.tashkentDateIso,
      weekday: state.weekdayUz,
      timeNow: state.tashkentTimeStr,
    });
    return true;
  }
  if (method === 'GET' && pathname === '/api/student/library') {
    const state = await fetchPlatformStateDirect(teacherUUID);
    res.json({ ok: true, materials: state.libraryMaterials });
    return true;
  }

  // Fallback for any other unmatched /api/* route: NEVER return 502 Bad Gateway!
  res.status(404).json({
    ok: false,
    error: `So'ralgan xizmat topilmadi (${method} ${pathname})`,
  });
  return true;
}
