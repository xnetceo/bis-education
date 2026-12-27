/**
 * Blue Education — Phase 3 Protection, Compliance & Governance Routes.
 *
 * Implements:
 *  1. Isolated multi-center workspaces (`GET /api/student/workspace`, `POST /api/student/workspaces/join-by-code`)
 *     with anti-poaching `showExplore = false` when bound to any active center group.
 *  2. O'RQ-547 (17/21-modda) & Apple 5.1.1(v) Data Export & Real Account Deletion
 *     (`GET /api/account/export-data`, `POST /api/account/delete-confirm`).
 *  3. Enrollment Freeze / Tanaffus preserving existing debt
 *     (`POST /api/enrollments/:enrollmentId/freeze`, `POST /api/enrollments/:enrollmentId/unfreeze`,
 *      pure helper `shouldAccrueTuitionDebt`).
 *  4. Accounting Month-Lock, Role Discount Limits & Director Security Audit Logs
 *     (`GET/POST /api/finance/month-locks`, `GET/PATCH /api/finance/discount-limits`,
 *      `GET /api/director/security-audit-logs`, plus exported `assertMonthUnlocked` & `assertDiscountWithinLimit`).
 */

import express, { type Express, type Request, type Response } from 'express';
import {
  firstNonEmpty,
  formatSupabaseError,
  getTashkentTimeMeta,
  isUUID,
  numVal,
  sbOptionalGet,
  sbRest,
  sha256Hex,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { getPgPool } from './pgFallback.ts';
import { invalidateDirectSessionCache, verifyPasswordHash } from './supabaseFallback.ts';
import { broadcastDataChanged } from './wsHub.ts';
import { stripRoleParentheses } from '../src/shared/utils/validation.js';

export interface Phase3ProtectionDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const DIRECTOR_ROLES = new Set(['director', 'admin', 'super_admin', 'owner']);
const STAFF_FREEZE_ROLES = new Set(['reception', 'director', 'admin', 'super_admin', 'owner']);
const ALLOWED_DISCOUNT_ROLES = new Set(['reception', 'director', 'admin', 'super_admin', 'owner']);
const INACTIVE_ENROLLMENT_STATUSES = new Set([
  'lost_churned',
  'black_list',
  'graduated',
  'dropped',
  'archived',
]);

const INVITE_CODE_RE = /^[A-Z0-9]{2,8}-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6,10}$/;
const BILLING_MONTH_RE = /^\d{4}-\d{2}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_ROLE_DISCOUNT_LIMITS: Record<string, number> = {
  reception: 10,
  director: 50,
  admin: 100,
  super_admin: 100,
  owner: 100,
};

export class Phase3GuardError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 403, code = 'GUARD_BLOCKED') {
    super(message);
    this.name = 'Phase3GuardError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function normalizeInviteCode(raw: unknown): string {
  return strVal(raw).toUpperCase().replace(/\s+/g, '');
}

export function validateWorkspaceJoinInput(inviteCode: unknown): {
  ok: boolean;
  normalizedCode: string;
  error?: string;
} {
  const normalizedCode = normalizeInviteCode(inviteCode);
  if (!normalizedCode) {
    return {
      ok: false,
      normalizedCode,
      error: "Markaz taklif kodini kiriting (masalan: BIS-6R547B).",
    };
  }
  if (!INVITE_CODE_RE.test(normalizedCode)) {
    return {
      ok: false,
      normalizedCode,
      error: "Taklif kodi formati noto'g'ri. Namuna: BIS-XXXXXX.",
    };
  }
  return { ok: true, normalizedCode };
}

export function evaluateWorkspaceBinding(
  enrollments: Array<Record<string, any>>,
  groupCenterMap?: Map<string, string>
): {
  isBoundToCenter: boolean;
  showExplore: boolean;
  activeEnrollmentCount: number;
  boundCenterIds: string[];
} {
  const boundSet = new Set<string>();
  let activeEnrollmentCount = 0;

  for (const enr of Array.isArray(enrollments) ? enrollments : []) {
    const status = strVal(enr?.status_tag).toLowerCase();
    const leftAt = strVal(enr?.left_at);
    if (INACTIVE_ENROLLMENT_STATUSES.has(status) || Boolean(leftAt)) {
      continue;
    }
    activeEnrollmentCount += 1;
    const directCenter = strVal(enr?.center_id);
    const mappedCenter = groupCenterMap ? strVal(groupCenterMap.get(strVal(enr?.group_id))) : '';
    const cid = directCenter || mappedCenter;
    if (cid) boundSet.add(cid);
  }

  const isBoundToCenter = activeEnrollmentCount > 0;
  return {
    isBoundToCenter,
    showExplore: !isBoundToCenter,
    activeEnrollmentCount,
    boundCenterIds: Array.from(boundSet),
  };
}

export function shouldAccrueTuitionDebt(
  enrollment: Record<string, any> | null | undefined,
  targetDateIso: string
): boolean {
  if (!enrollment) return false;
  const targetDate = strVal(targetDateIso).slice(0, 10);
  if (!ISO_DATE_RE.test(targetDate)) return false;

  const status = strVal(enrollment.status_tag).toLowerCase();
  if (INACTIVE_ENROLLMENT_STATUSES.has(status)) return false;

  const leftAt = strVal(enrollment.left_at).slice(0, 10);
  if (ISO_DATE_RE.test(leftAt) && leftAt <= targetDate) {
    return false;
  }

  if (status === 'frozen') {
    const pausedFrom = strVal(enrollment.paused_from).slice(0, 10);
    const pausedUntil = strVal(enrollment.paused_until).slice(0, 10);
    const hasFrom = ISO_DATE_RE.test(pausedFrom);
    const hasUntil = ISO_DATE_RE.test(pausedUntil);

    if (hasFrom && hasUntil) {
      return !(targetDate >= pausedFrom && targetDate <= pausedUntil);
    }
    if (hasFrom) {
      return targetDate < pausedFrom;
    }
    if (hasUntil) {
      return targetDate > pausedUntil;
    }
    return false;
  }

  return true;
}

export function extractBillingMonth(isoDate: string): string {
  const s = strVal(isoDate);
  if (BILLING_MONTH_RE.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 7);
  return '';
}

export function checkMonthLockRow(
  lockRow: { billing_month?: string; is_locked?: boolean; locked_reason?: string } | null | undefined,
  isoDate: string
): { ok: boolean; billingMonth: string; error?: string } {
  const billingMonth = extractBillingMonth(isoDate);
  if (!billingMonth) {
    return {
      ok: false,
      billingMonth: '',
      error: "Noto'g'ri sana formati. YYYY-MM yoki YYYY-MM-DD kutilmoqda.",
    };
  }
  if (lockRow?.is_locked) {
    const reasonSuffix = strVal(lockRow.locked_reason)
      ? ` Sabab: ${strVal(lockRow.locked_reason)}.`
      : '';
    return {
      ok: false,
      billingMonth,
      error: `${billingMonth} hisob-kitob oyi yopilgan (bloklangan). O'zgartirish kiritish taqiqlanadi.${reasonSuffix}`,
    };
  }
  return { ok: true, billingMonth };
}

export function checkDiscountWithinLimitValue(
  role: string,
  discountPct: number,
  limitsMap: Record<string, number> = DEFAULT_ROLE_DISCOUNT_LIMITS
): { ok: boolean; maxAllowedPct: number; error?: string } {
  const normRole = strVal(role).toLowerCase();
  const pct = Number(discountPct);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    return {
      ok: false,
      maxAllowedPct: 0,
      error: "Chegirma foizi 0 dan 100 gacha bo'lishi kerak.",
    };
  }
  const configured =
    Object.prototype.hasOwnProperty.call(limitsMap, normRole)
      ? Number(limitsMap[normRole])
      : Object.prototype.hasOwnProperty.call(DEFAULT_ROLE_DISCOUNT_LIMITS, normRole)
        ? DEFAULT_ROLE_DISCOUNT_LIMITS[normRole]
        : 0;
  const maxAllowedPct = Number.isFinite(configured) ? configured : 0;

  if (pct > maxAllowedPct) {
    return {
      ok: false,
      maxAllowedPct,
      error: `Sizning rolingiz (${normRole || 'noma\'lum'}) uchun maksimal chegirma limiti ${maxAllowedPct}%. Kiritilgan qiymat: ${pct}%.`,
    };
  }
  return { ok: true, maxAllowedPct };
}

export function validateDeletionConfirmation(params: {
  confirmationText: unknown;
  hasPasswordHash: boolean;
  password?: unknown;
  passwordVerified?: boolean;
  recentSessionConfirmed?: boolean;
  sessionAgeMinutes?: number | null;
}): {
  ok: boolean;
  statusCode?: number;
  authMethod?: 'password' | 'recent_session';
  error?: string;
} {
  const confirm = strVal(params.confirmationText);
  if (confirm !== 'OCHIRISH') {
    return {
      ok: false,
      statusCode: 400,
      error: "Hisobni o'chirishni tasdiqlash uchun aynan \"OCHIRISH\" so'zini kiriting.",
    };
  }

  if (params.hasPasswordHash) {
    const pwd = strVal(params.password);
    if (!pwd) {
      return {
        ok: false,
        statusCode: 400,
        error: "Hisobni o'chirish uchun amaldagi parolingizni kiriting.",
      };
    }
    if (!params.passwordVerified) {
      return {
        ok: false,
        statusCode: 403,
        error: "Kiritilgan parol noto'g'ri. Hisob o'chirilmadi.",
      };
    }
    return { ok: true, authMethod: 'password' };
  }

  if (!params.recentSessionConfirmed) {
    return {
      ok: false,
      statusCode: 400,
      error: "Parolsiz (SSO/maxsus) hisobni o'chirish uchun joriy sessiyani tasdiqlang.",
    };
  }
  const age = params.sessionAgeMinutes;
  if (typeof age !== 'number' || !Number.isFinite(age) || age < 0 || age > 30) {
    return {
      ok: false,
      statusCode: 403,
      error: "Xavfsizlik talabi: hisobni o'chirish uchun oxirgi 30 daqiqa ichida qayta tizimga kiring.",
    };
  }
  return { ok: true, authMethod: 'recent_session' };
}

export async function assertMonthUnlocked(isoDate: string): Promise<void> {
  const billingMonth = extractBillingMonth(isoDate);
  if (!billingMonth) {
    throw new Phase3GuardError(
      "Noto'g'ri sana formati. YYYY-MM yoki YYYY-MM-DD kutilmoqda.",
      400,
      'INVALID_BILLING_MONTH'
    );
  }
  const pool = getPgPool();
  let lockRow: any = null;
  if (pool) {
    const q = await pool.query(
      `SELECT billing_month, is_locked, locked_reason
         FROM public.accounting_month_locks
        WHERE billing_month = $1
        LIMIT 1`,
      [billingMonth]
    );
    lockRow = q.rows[0] || null;
  } else {
    const rows = await sbOptionalGet(
      `accounting_month_locks?billing_month=eq.${encodeURIComponent(billingMonth)}&select=billing_month,is_locked,locked_reason&limit=1`
    );
    lockRow = rows[0] || null;
  }

  const check = checkMonthLockRow(lockRow, isoDate);
  if (!check.ok) {
    throw new Phase3GuardError(check.error || 'Hisob-kitob oyi yopilgan.', 403, 'MONTH_LOCKED');
  }
}

export async function assertDiscountWithinLimit(role: string, discountPct: number): Promise<void> {
  const normRole = strVal(role).toLowerCase();
  const pool = getPgPool();
  const limitsMap: Record<string, number> = { ...DEFAULT_ROLE_DISCOUNT_LIMITS };

  if (pool) {
    const q = await pool.query(
      `SELECT role, max_discount_pct FROM public.role_discount_limits WHERE role = $1 LIMIT 1`,
      [normRole]
    );
    if (q.rows[0]) {
      limitsMap[normRole] = numVal(q.rows[0].max_discount_pct, limitsMap[normRole] ?? 0);
    }
  } else {
    const rows = await sbOptionalGet(
      `role_discount_limits?role=eq.${encodeURIComponent(normRole)}&select=role,max_discount_pct&limit=1`
    );
    if (rows[0]) {
      limitsMap[normRole] = numVal(rows[0].max_discount_pct, limitsMap[normRole] ?? 0);
    }
  }

  const check = checkDiscountWithinLimitValue(normRole, discountPct, limitsMap);
  if (!check.ok) {
    throw new Phase3GuardError(
      check.error || 'Chegirma limiti oshib ketdi.',
      403,
      'DISCOUNT_LIMIT_EXCEEDED'
    );
  }
}

function getClientIp(req: Request): string {
  const xff = strVal(req.headers['x-forwarded-for']);
  if (xff) return xff.split(',')[0].trim().slice(0, 120);
  return strVal(req.socket?.remoteAddress).slice(0, 120);
}

function extractBearerToken(req: Request): string {
  const raw = strVal(req.headers.authorization);
  return raw.toLowerCase().startsWith('bearer ') ? raw.slice(7).trim() : raw;
}

function actorRoleOf(actor: any): string {
  return firstNonEmpty(actor?.dbRole, actor?.role).toLowerCase();
}

async function writeSecurityAuditLog(params: {
  actorUserId: string | null;
  actorRole: string;
  actorIp?: string;
  appMode?: string;
  actionType: string;
  entityType: string;
  entityId?: string | null;
  summaryText: string;
  details?: Record<string, any>;
  client?: any;
}): Promise<void> {
  const payload = {
    actor_role: params.actorRole || '',
    ...(params.details || {}),
  };
  const appMode = strVal(params.appMode || 'web_desktop').slice(0, 30);
  const actionType = strVal(params.actionType).slice(0, 80);
  const entityType = strVal(params.entityType).slice(0, 60);
  const entityId = strVal(params.entityId) || null;
  const actorId = params.actorUserId && isUUID(params.actorUserId) ? params.actorUserId : null;

  try {
    const queryable = params.client || getPgPool();
    if (queryable) {
      await queryable.query(
        `INSERT INTO public.security_audit_logs
           (actor_user_id, actor_ip, app_mode, action_type, entity_type, entity_id, summary_text, payload_json)
         VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          actorId,
          strVal(params.actorIp) || null,
          appMode,
          actionType,
          entityType,
          entityId,
          strVal(params.summaryText),
          JSON.stringify(payload),
        ]
      );
      return;
    }

    const r = await sbRest(
      'POST',
      'security_audit_logs',
      {
        actor_user_id: actorId,
        actor_ip: strVal(params.actorIp) || null,
        app_mode: appMode,
        action_type: actionType,
        entity_type: entityType,
        entity_id: entityId,
        summary_text: strVal(params.summaryText),
        payload_json: payload,
      },
      'return=minimal'
    );
    if (!r.ok) {
      console.warn('[security_audit_logs] write failed:', r.status, r.errorText);
    }
  } catch (err: any) {
    if (params.client) throw err;
    console.warn('[security_audit_logs] write warning:', err?.message || err);
  }
}

async function requireAuth(
  req: Request,
  res: Response,
  verify: Phase3ProtectionDeps['verifyBearerWithGo'],
  allowedRoles?: Set<string>
): Promise<any | null> {
  const actor = await verify(String(req.headers.authorization || ''));
  if (!actor) {
    res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan. Qayta kiring.' });
    return null;
  }
  const role = actorRoleOf(actor);
  if (allowedRoles && !allowedRoles.has(role)) {
    res.status(403).json({ ok: false, error: "Bu bo'lim uchun ruxsatingiz yetarli emas." });
    return null;
  }
  return actor;
}

export function registerPhase3ProtectionRoutes(app: Express, deps: Phase3ProtectionDeps): void {
  const jsonParser = express.json({ limit: '1mb' });

  // =========================================================================
  // 1. ISOLATED MULTI-CENTER WORKSPACES (Anti-poaching + Join by Invite Code)
  // =========================================================================
  app.get('/api/student/workspace', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo);
    if (!actor) return;

    const uid = strVal(actor.uuid);
    if (!isUUID(uid)) {
      return res.status(401).json({ ok: false, error: 'Foydalanuvchi aniqlanmadi.' });
    }

    try {
      const [userRows, enrollRows, groupRows, membershipRows, centerRows] = await Promise.all([
        sbOptionalGet(
          `users?user_id=eq.${encodeURIComponent(uid)}&select=user_id,center_id,membership_locked_by_center&limit=1`
        ),
        sbOptionalGet(
          `group_enrollments?student_id=eq.${encodeURIComponent(uid)}&select=enrollment_id,group_id,status_tag,left_at,paused_from,paused_until`
        ),
        sbOptionalGet('groups?select=group_id,center_id,group_code,is_active'),
        sbOptionalGet(
          `student_center_memberships?student_id=eq.${encodeURIComponent(uid)}&order=is_primary.desc,joined_at.asc`
        ),
        sbOptionalGet(
          'centers?is_active=eq.true&select=center_id,center_code,name,city,address,phone,description'
        ),
      ]);

      const userRow = userRows[0] || {};
      const centerById = new Map(centerRows.map((c) => [strVal(c.center_id), c]));
      const groupCenterMap = new Map(groupRows.map((g) => [strVal(g.group_id), strVal(g.center_id)]));

      const binding = evaluateWorkspaceBinding(enrollRows, groupCenterMap);
      const userCenterId = strVal(userRow.center_id);
      const activeCenterId =
        (binding.boundCenterIds[0] && centerById.has(binding.boundCenterIds[0])
          ? binding.boundCenterIds[0]
          : '') ||
        (userCenterId && centerById.has(userCenterId) ? userCenterId : '') ||
        strVal(membershipRows.find((m) => strVal(m.status) === 'active')?.center_id);

      const formatCenter = (c: any) =>
        c
          ? {
              centerId: strVal(c.center_id),
              centerCode: strVal(c.center_code),
              name: strVal(c.name),
              city: strVal(c.city),
              address: strVal(c.address),
              phone: strVal(c.phone),
              description: strVal(c.description),
            }
          : null;

      const joinedMap = new Map<string, Record<string, any>>();
      const activeEnrCountByCenter = new Map<string, number>();
      for (const e of enrollRows) {
        const st = strVal(e.status_tag).toLowerCase();
        if (INACTIVE_ENROLLMENT_STATUSES.has(st) || Boolean(strVal(e.left_at))) continue;
        const cid = strVal(groupCenterMap.get(strVal(e.group_id)));
        if (cid) {
          activeEnrCountByCenter.set(cid, (activeEnrCountByCenter.get(cid) || 0) + 1);
        }
      }

      if (activeCenterId && centerById.has(activeCenterId)) {
        const c = centerById.get(activeCenterId);
        joinedMap.set(activeCenterId, {
          centerId: activeCenterId,
          centerCode: strVal(c?.center_code),
          name: strVal(c?.name),
          city: strVal(c?.city),
          status: 'active',
          isPrimary: true,
          isIsolatedWorkspace: false,
          activeGroupsCount: activeEnrCountByCenter.get(activeCenterId) || 0,
          joinedAt: null,
        });
      }

      for (const m of membershipRows) {
        const cid = strVal(m.center_id);
        const c = centerById.get(cid);
        if (!c) continue;
        const existing = joinedMap.get(cid);
        joinedMap.set(cid, {
          centerId: cid,
          centerCode: strVal(c.center_code),
          name: strVal(c.name),
          city: strVal(c.city),
          status: strVal(m.status || 'active'),
          isPrimary: Boolean(m.is_primary || existing?.isPrimary),
          isIsolatedWorkspace: cid !== activeCenterId,
          activeGroupsCount: activeEnrCountByCenter.get(cid) || 0,
          joinedAt: m.joined_at || null,
        });
      }

      return res.json({
        ok: true,
        activeCenter: formatCenter(activeCenterId ? centerById.get(activeCenterId) : null),
        isBoundToCenter: binding.isBoundToCenter,
        showExplore: binding.showExplore,
        activeEnrollmentCount: binding.activeEnrollmentCount,
        joinedCenters: Array.from(joinedMap.values()),
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Ish maydoni ma'lumotlarini yuklab bo'lmadi.",
      });
    }
  });

  app.post('/api/student/workspaces/join-by-code', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo, new Set(['student']));
    if (!actor) return;

    const uid = strVal(actor.uuid);
    const check = validateWorkspaceJoinInput(req.body?.inviteCode ?? req.body?.code);
    if (!check.ok) {
      return res.status(400).json({ ok: false, error: check.error });
    }

    try {
      const pool = getPgPool();
      if (!pool) {
        return res.status(503).json({ ok: false, error: "Ma'lumotlar bazasi ulanishi mavjud emas." });
      }

      const centerRes = await pool.query(
        `SELECT center_id, center_code, name, city, address, phone, description
           FROM public.centers
          WHERE upper(invite_code) = $1 AND is_active = TRUE
          LIMIT 1`,
        [check.normalizedCode]
      );
      const center = centerRes.rows[0];
      if (!center) {
        return res.status(404).json({
          ok: false,
          error: "Bu taklif kodi bo'yicha faol o'quv markazi topilmadi.",
        });
      }

      const centerId = strVal(center.center_id);
      const existingRes = await pool.query(
        `SELECT membership_id, status, is_primary, joined_at
           FROM public.student_center_memberships
          WHERE student_id = $1::uuid AND center_id = $2::uuid
          LIMIT 1`,
        [uid, centerId]
      );

      if (existingRes.rows[0] && existingRes.rows[0].status === 'active') {
        return res.json({
          ok: true,
          alreadyJoined: true,
          message: `Siz allaqachon "${center.name}" markaziga ulangansiz.`,
          membership: {
            membershipId: strVal(existingRes.rows[0].membership_id),
            centerId,
            status: 'active',
            isPrimary: Boolean(existingRes.rows[0].is_primary),
            joinedAt: existingRes.rows[0].joined_at,
          },
          center: {
            centerId,
            centerCode: strVal(center.center_code),
            name: strVal(center.name),
            city: strVal(center.city),
          },
        });
      }

      const userRes = await pool.query(
        `SELECT center_id FROM public.users WHERE user_id = $1::uuid LIMIT 1`,
        [uid]
      );
      const currentCenterId = strVal(userRes.rows[0]?.center_id);
      const isPrimary = !currentCenterId || currentCenterId === centerId;

      const upsertRes = await pool.query(
        `INSERT INTO public.student_center_memberships
           (student_id, center_id, status, joined_via_code, is_primary, joined_at, updated_at)
         VALUES ($1::uuid, $2::uuid, 'active', $3, $4, NOW(), NOW())
         ON CONFLICT (student_id, center_id) DO UPDATE
         SET status = 'active',
             joined_via_code = EXCLUDED.joined_via_code,
             updated_at = NOW()
         RETURNING membership_id, status, is_primary, joined_at`,
        [uid, centerId, check.normalizedCode, isPrimary]
      );

      const membership = upsertRes.rows[0];
      await writeSecurityAuditLog({
        actorUserId: uid,
        actorRole: actorRoleOf(actor),
        actorIp: getClientIp(req),
        actionType: 'workspace_joined_by_code',
        entityType: 'student_center_memberships',
        entityId: strVal(membership.membership_id),
        summaryText: `O'quvchi taklif kodi orqali "${center.name}" markaziga qo'shildi`,
        details: {
          centerId,
          centerCode: strVal(center.center_code),
          isolatedWorkspace: currentCenterId !== '' && currentCenterId !== centerId,
        },
      });

      broadcastDataChanged('profile', { action: 'workspace_joined_center', studentId: uid, centerId });

      return res.status(201).json({
        ok: true,
        alreadyJoined: false,
        message: `"${center.name}" markaziga muvaffaqiyatli qo'shildingiz.`,
        membership: {
          membershipId: strVal(membership.membership_id),
          centerId,
          status: strVal(membership.status),
          isPrimary: Boolean(membership.is_primary),
          joinedAt: membership.joined_at,
        },
        center: {
          centerId,
          centerCode: strVal(center.center_code),
          name: strVal(center.name),
          city: strVal(center.city),
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Taklif kodi bilan qo'shilishda xatolik yuz berdi.",
      });
    }
  });

  // =========================================================================
  // 2. O'RQ-547 (17/21-modda) & APPLE 5.1.1(v) — EXPORT & REAL DELETION
  // =========================================================================
  app.get('/api/account/export-data', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo);
    if (!actor) return;

    const uid = strVal(actor.uuid);
    if (!isUUID(uid)) {
      return res.status(401).json({ ok: false, error: 'Foydalanuvchi aniqlanmadi.' });
    }

    try {
      const [
        userRows,
        enrollRows,
        groupRows,
        paymentRows,
        attendanceRows,
        directSentRows,
        directRecvRows,
        groupMsgRows,
        workspaceRows,
        parentContactRows,
      ] = await Promise.all([
        sbOptionalGet(
          `users?user_id=eq.${encodeURIComponent(uid)}&select=user_id,display_code,full_name,phone,email,role,branch_name,bio_text,birth_date,gender,address_text,ui_language,ui_theme_mode,total_coins,total_xp,total_crystals,total_stars,streak_days,is_active,created_at,last_login_at,center_id&limit=1`
        ),
        sbOptionalGet(
          `group_enrollments?student_id=eq.${encodeURIComponent(uid)}&select=enrollment_id,group_id,status_tag,payment_status,paid_until_date,debt_amount_som,discount_pct,joined_at,left_at,paused_from,paused_until,pause_reason`
        ),
        sbOptionalGet('groups?select=group_id,group_code,level,center_id'),
        sbOptionalGet(
          `student_tuition_payments?student_id=eq.${encodeURIComponent(uid)}&order=paid_at.desc&select=payment_id,group_id,billing_month,expected_amount_som,discount_pct,paid_amount_som,payment_method,payment_status,receipt_no,paid_at`
        ),
        sbOptionalGet(
          `lesson_student_records?student_id=eq.${encodeURIComponent(uid)}&order=marked_at.desc&limit=500&select=record_id,group_id,schedule_id,attendance,late_minutes,activity_grade_1_5,vocab_dictation_score_10,marked_at`
        ),
        sbOptionalGet(
          `direct_messages?sender_user_id=eq.${encodeURIComponent(uid)}&order=created_at.desc&limit=200&select=message_id,conversation_id,message_type,message_text,is_deleted,created_at`
        ),
        sbOptionalGet(
          `direct_messages?recipient_user_id=eq.${encodeURIComponent(uid)}&order=created_at.desc&limit=200&select=message_id,conversation_id,message_type,is_deleted,created_at`
        ),
        sbOptionalGet(
          `group_contextual_messages?sender_user_id=eq.${encodeURIComponent(uid)}&order=created_at.desc&limit=100&select=message_id,group_id,message_type,is_deleted,created_at`
        ),
        sbOptionalGet(
          `student_center_memberships?student_id=eq.${encodeURIComponent(uid)}&select=membership_id,center_id,status,is_primary,joined_at`
        ),
        sbOptionalGet(
          `student_parent_contacts?student_id=eq.${encodeURIComponent(uid)}&select=father_name,father_phone,mother_name,mother_phone,guardian_name,guardian_phone,primary_parent_relation,parent_telegram`
        ),
      ]);

      const groupMap = new Map(groupRows.map((g) => [strVal(g.group_id), g]));
      const attendanceCounts = { present: 0, late: 0, absent: 0, excused_support: 0 };
      for (const r of attendanceRows) {
        const key = strVal(r.attendance) as keyof typeof attendanceCounts;
        if (Object.prototype.hasOwnProperty.call(attendanceCounts, key)) {
          attendanceCounts[key] += 1;
        }
      }

      const exportedAt = new Date().toISOString();
      const dateTag = getTashkentTimeMeta().tashkentDateIso;

      await writeSecurityAuditLog({
        actorUserId: uid,
        actorRole: actorRoleOf(actor),
        actorIp: getClientIp(req),
        actionType: 'account_data_exported',
        entityType: 'users',
        entityId: uid,
        summaryText: "Foydalanuvchi o'zining shaxsiy ma'lumotlarini JSON formatda eksport qildi",
        details: {
          enrollmentsCount: enrollRows.length,
          paymentsCount: paymentRows.length,
          attendanceCount: attendanceRows.length,
          directMessagesSent: directSentRows.length,
          directMessagesReceived: directRecvRows.length,
        },
      });

      res.setHeader('Content-Disposition', `attachment; filename="bis-my-data-${dateTag}.json"`);
      return res.json({
        ok: true,
        exportedAt,
        legalBasis: "O'RQ-547 (17/21-modda) / Apple App Store 5.1.1(v)",
        data: {
          profile: userRows[0] || null,
          workspaces: workspaceRows,
          enrollments: enrollRows.map((e) => {
            const g = groupMap.get(strVal(e.group_id));
            return {
              ...e,
              group_code: strVal(g?.group_code),
              level: strVal(g?.level),
            };
          }),
          payments: paymentRows.map((p) => {
            const g = groupMap.get(strVal(p.group_id));
            return {
              ...p,
              group_code: strVal(g?.group_code),
            };
          }),
          attendance: {
            summary: attendanceCounts,
            records: attendanceRows.map((a) => ({
              ...a,
              group_code: strVal(groupMap.get(strVal(a.group_id))?.group_code),
            })),
          },
          parentContacts: parentContactRows[0] || null,
          messagesSummary: {
            directSentCount: directSentRows.length,
            directReceivedCount: directRecvRows.length,
            groupMessagesSentCount: groupMsgRows.length,
            recentDirectSent: directSentRows,
            recentDirectReceivedMeta: directRecvRows,
            recentGroupMessagesMeta: groupMsgRows,
          },
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Ma'lumotlarni eksport qilib bo'lmadi.",
      });
    }
  });

  app.post('/api/account/delete-confirm', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo);
    if (!actor) return;

    const uid = strVal(actor.uuid);
    const pool = getPgPool();
    if (!isUUID(uid) || !pool) {
      return res.status(503).json({ ok: false, error: "Ma'lumotlar bazasi ulanishi mavjud emas." });
    }

    const confirmationText = req.body?.confirmationText;
    const password = strVal(req.body?.password);
    const reason = strVal(req.body?.reason).slice(0, 500);
    const recentSessionConfirmed = Boolean(req.body?.confirmRecentSession);
    const bearer = extractBearerToken(req);
    const currentTokenHash = bearer ? sha256Hex(bearer) : '';

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const uRes = await client.query(
        `SELECT user_id, role, password_hash, is_active, deleted_at
           FROM public.users
          WHERE user_id = $1::uuid
          FOR UPDATE`,
        [uid]
      );
      const uRow = uRes.rows[0];
      if (!uRow || !uRow.is_active || uRow.deleted_at) {
        await client.query('ROLLBACK');
        return res.status(404).json({ ok: false, error: 'Hisob topilmadi yoki allaqachon o\'chirilgan.' });
      }

      const storedHash = strVal(uRow.password_hash);
      const hasPasswordHash = storedHash.length > 0;
      const passwordVerified = hasPasswordHash ? await verifyPasswordHash(storedHash, password) : false;

      let sessionAgeMinutes: number | null = null;
      if (currentTokenHash) {
        const sAgeRes = await client.query(
          `SELECT created_at
             FROM public.auth_sessions_and_ip_logs
            WHERE user_id = $1::uuid AND access_token_hash = $2 AND is_revoked = FALSE
            LIMIT 1`,
          [uid, currentTokenHash]
        );
        const createdAt = sAgeRes.rows[0]?.created_at;
        if (createdAt) {
          const createdMs = new Date(createdAt).getTime();
          if (Number.isFinite(createdMs)) {
            sessionAgeMinutes = Math.max(0, (Date.now() - createdMs) / 60_000);
          }
        }
      }

      const guard = validateDeletionConfirmation({
        confirmationText,
        hasPasswordHash,
        password,
        passwordVerified,
        recentSessionConfirmed,
        sessionAgeMinutes,
      });

      if (!guard.ok) {
        await client.query('ROLLBACK');
        return res.status(guard.statusCode || 400).json({ ok: false, error: guard.error });
      }

      // Satisfy trg_lock_user_full_name cleanly inside this transaction only
      await client.query(`SELECT set_config('request.jwt.claim.role', 'service_role', true)`);

      const scrubbedFields = [
        'full_name',
        'phone',
        'email',
        'avatar_gcs_url',
        'password_hash',
        'bio_text',
        'telegram_handle',
        'telegram_chat_id',
        'payout_card_number',
        'birth_date',
        'gender',
        'address_text',
        'referral_code',
      ];

      const delAtRes = await client.query(
        `UPDATE public.users
            SET full_name = 'O''chirilgan foydalanuvchi',
                phone = 'deleted:' || user_id::text,
                email = NULL,
                avatar_gcs_url = NULL,
                password_hash = NULL,
                bio_text = NULL,
                telegram_handle = NULL,
                telegram_chat_id = '',
                telegram_linked_at = NULL,
                payout_card_number = NULL,
                birth_date = NULL,
                gender = NULL,
                address_text = NULL,
                referral_code = NULL,
                app_platform = '',
                is_name_locked = FALSE,
                is_active = FALSE,
                deleted_at = NOW(),
                updated_at = NOW()
          WHERE user_id = $1::uuid
        RETURNING deleted_at`,
        [uid]
      );
      const deletedAt = delAtRes.rows[0]?.deleted_at || new Date().toISOString();

      // Fetch token hashes before deleting sessions so every cached bearer is invalidated
      const sessHashesRes = await client.query(
        `DELETE FROM public.auth_sessions_and_ip_logs
          WHERE user_id = $1::uuid
        RETURNING access_token_hash`,
        [uid]
      );
      const revokedTokenHashes = sessHashesRes.rows
        .map((r: any) => strVal(r.access_token_hash))
        .filter(Boolean);

      // Delete personal receipts, contacts, links, settings, push/telegram bindings, cards, notifications
      await client.query(`DELETE FROM public.message_read_receipts WHERE user_id = $1::uuid`, [uid]);
      await client.query(`DELETE FROM public.student_parent_contacts WHERE student_id = $1::uuid`, [uid]);
      await client.query(
        `DELETE FROM public.parent_student_links WHERE parent_user_id = $1::uuid OR student_user_id = $1::uuid`,
        [uid]
      );
      await client.query(`DELETE FROM public.chat_user_settings WHERE user_id = $1::uuid`, [uid]);
      await client.query(`DELETE FROM public.user_online_status WHERE user_id = $1::uuid`, [uid]);
      await client.query(`DELETE FROM public.user_activity_sessions WHERE user_id = $1::uuid`, [uid]);
      await client.query(`DELETE FROM public.notifications WHERE user_id = $1::uuid`, [uid]);
      await client.query(`DELETE FROM public.teacher_payout_cards WHERE teacher_id = $1::uuid`, [uid]);
      await client.query(`DELETE FROM public.student_center_memberships WHERE student_id = $1::uuid`, [uid]);
      await client.query(
        `UPDATE public.telegram_bot_sessions
            SET linked_phone = '',
                parent_name = '',
                state_data = '{}'::jsonb,
                active_teacher_id = CASE WHEN active_teacher_id = $1::uuid THEN NULL ELSE active_teacher_id END,
                active_student_id = CASE WHEN active_student_id = $1::uuid THEN NULL ELSE active_student_id END,
                updated_at = NOW()
          WHERE active_teacher_id = $1::uuid OR active_student_id = $1::uuid`,
        [uid]
      );

      const userRole = strVal(uRow.role) || actorRoleOf(actor);
      const reqRes = await client.query(
        `INSERT INTO public.account_deletion_requests
           (user_id, user_role, reason, status, auth_method, sessions_revoked_count, scrubbed_fields_json, completed_at)
         VALUES ($1::uuid, $2, $3, 'completed', $4, $5, $6::jsonb, NOW())
         RETURNING request_id`,
        [
          uid,
          userRole,
          reason,
          guard.authMethod || 'password',
          revokedTokenHashes.length,
          JSON.stringify(scrubbedFields),
        ]
      );
      const requestId = strVal(reqRes.rows[0]?.request_id);

      await writeSecurityAuditLog({
        client,
        actorUserId: uid,
        actorRole: userRole,
        actorIp: getClientIp(req),
        actionType: 'account_deleted',
        entityType: 'users',
        entityId: uid,
        summaryText: "Foydalanuvchi o'z hisobini va shaxsiy ma'lumotlarini o'chirdi (O'RQ-547 / Apple 5.1.1(v))",
        details: {
          requestId,
          authMethod: guard.authMethod,
          sessionsRevokedCount: revokedTokenHashes.length,
          scrubbedFields,
          reasonProvided: Boolean(reason),
        },
      });

      await client.query('COMMIT');

      for (const h of revokedTokenHashes) {
        invalidateDirectSessionCache(h);
      }
      if (currentTokenHash) {
        invalidateDirectSessionCache(currentTokenHash);
      }
      broadcastDataChanged('profile', { action: 'account_deleted', userId: uid });

      return res.json({
        ok: true,
        message: "Hisobingiz va shaxsiy ma'lumotlaringiz muvaffaqiyatli o'chirildi.",
        requestId,
        deletedAt,
        sessionsRevokedCount: revokedTokenHashes.length,
        scrubbedFields,
      });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      return res.status(500).json({
        ok: false,
        error: err?.message || "Hisobni o'chirishda xatolik yuz berdi.",
      });
    } finally {
      client.release();
    }
  });

  // =========================================================================
  // 3. FREEZE / TANAFFUS (Preserves existing debt_amount_som!)
  // =========================================================================
  app.post('/api/enrollments/:enrollmentId/freeze', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo, STAFF_FREEZE_ROLES);
    if (!actor) return;

    const enrollmentId = strVal(req.params.enrollmentId);
    if (!isUUID(enrollmentId)) {
      return res.status(400).json({ ok: false, error: "Noto'g'ri yozilish ID." });
    }

    const reason = strVal(req.body?.reason ?? req.body?.pauseReason);
    if (reason.length < 3) {
      return res.status(400).json({
        ok: false,
        error: "Tanaffus (muzlatish) sababi kamida 3 ta belgidan iborat bo'lishi shart.",
      });
    }

    const todayIso = getTashkentTimeMeta().tashkentDateIso;
    const pausedFrom = strVal(req.body?.pausedFrom ?? req.body?.paused_from) || todayIso;
    const pausedUntilRaw = strVal(req.body?.pausedUntil ?? req.body?.paused_until);
    const pausedUntil = pausedUntilRaw ? pausedUntilRaw.slice(0, 10) : null;

    if (!ISO_DATE_RE.test(pausedFrom.slice(0, 10))) {
      return res.status(400).json({ ok: false, error: "Boshlanish sanasi noto'g'ri (YYYY-MM-DD)." });
    }
    const cleanFrom = pausedFrom.slice(0, 10);
    if (pausedUntil && !ISO_DATE_RE.test(pausedUntil)) {
      return res.status(400).json({ ok: false, error: "Tugash sanasi noto'g'ri (YYYY-MM-DD)." });
    }
    if (pausedUntil && pausedUntil < cleanFrom) {
      return res.status(400).json({
        ok: false,
        error: "Tanaffus tugash sanasi boshlanish sanasidan oldin bo'lishi mumkin emas.",
      });
    }

    try {
      await assertMonthUnlocked(cleanFrom);
    } catch (err: any) {
      if (err instanceof Phase3GuardError) {
        return res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
      }
      throw err;
    }

    try {
      const existingRows = await sbOptionalGet(
        `group_enrollments?enrollment_id=eq.${encodeURIComponent(enrollmentId)}&select=enrollment_id,group_id,student_id,status_tag,debt_amount_som,paused_from,paused_until,pause_reason&limit=1`
      );
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ ok: false, error: "O'quvchining guruhga yozilishi topilmadi." });
      }

      const preservedDebtSom = numVal(existing.debt_amount_som, 0);
      const pool = getPgPool();
      let updated: any;
      if (pool) {
        const up = await pool.query(
          `UPDATE public.group_enrollments
              SET status_tag = 'frozen'::public.student_group_status,
                  paused_from = $2::date,
                  paused_until = $3::date,
                  pause_reason = $4,
                  updated_at = NOW()
            WHERE enrollment_id = $1::uuid
          RETURNING enrollment_id, group_id, student_id, status_tag, debt_amount_som, paused_from, paused_until, pause_reason`,
          [enrollmentId, cleanFrom, pausedUntil, reason]
        );
        updated = up.rows[0];
      } else {
        const up = await sbRest(
          'PATCH',
          `group_enrollments?enrollment_id=eq.${encodeURIComponent(enrollmentId)}`,
          {
            status_tag: 'frozen',
            paused_from: cleanFrom,
            paused_until: pausedUntil,
            pause_reason: reason,
            updated_at: new Date().toISOString(),
          },
          'return=representation'
        );
        if (!up.ok) {
          const fmt = formatSupabaseError(up, 'Tanaffusga chiqarishda xatolik');
          return res.status(fmt.httpStatus || up.status || 500).json({
            ok: false,
            error: fmt.message,
          });
        }
        updated = Array.isArray(up.data) ? up.data[0] : up.data;
      }

      await writeSecurityAuditLog({
        actorUserId: strVal(actor.uuid),
        actorRole: actorRoleOf(actor),
        actorIp: getClientIp(req),
        actionType: 'enrollment_frozen',
        entityType: 'group_enrollments',
        entityId: enrollmentId,
        summaryText: `O'quvchi tanaffusga (frozen) chiqarildi: ${cleanFrom}${pausedUntil ? ` - ${pausedUntil}` : ''}. Mavjud qarz (${preservedDebtSom} so'm) saqlab qolindi.`,
        details: {
          groupId: strVal(existing.group_id),
          studentId: strVal(existing.student_id),
          previousStatus: strVal(existing.status_tag),
          pausedFrom: cleanFrom,
          pausedUntil,
          reason,
          preservedDebtSom,
        },
      });

      broadcastDataChanged('students', {
        action: 'enrollment_frozen',
        enrollmentId,
        groupId: strVal(existing.group_id),
        studentId: strVal(existing.student_id),
      });

      return res.json({
        ok: true,
        message: "O'quvchi tanaffusga chiqarildi. Mavjud qarzdorlik o'zgarmadi, tanaffus davrida yangi to'lov hisoblanmaydi.",
        enrollment: {
          enrollmentId: strVal(updated?.enrollment_id || enrollmentId),
          groupId: strVal(updated?.group_id || existing.group_id),
          studentId: strVal(updated?.student_id || existing.student_id),
          statusTag: strVal(updated?.status_tag || 'frozen'),
          debtAmountSom: numVal(updated?.debt_amount_som, preservedDebtSom),
          pausedFrom: strVal(updated?.paused_from || cleanFrom).slice(0, 10),
          pausedUntil: updated?.paused_until ? strVal(updated.paused_until).slice(0, 10) : null,
          pauseReason: strVal(updated?.pause_reason || reason),
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Tanaffusga chiqarishda xatolik yuz berdi.",
      });
    }
  });

  app.post('/api/enrollments/:enrollmentId/unfreeze', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo, STAFF_FREEZE_ROLES);
    if (!actor) return;

    const enrollmentId = strVal(req.params.enrollmentId);
    if (!isUUID(enrollmentId)) {
      return res.status(400).json({ ok: false, error: "Noto'g'ri yozilish ID." });
    }

    try {
      const existingRows = await sbOptionalGet(
        `group_enrollments?enrollment_id=eq.${encodeURIComponent(enrollmentId)}&select=enrollment_id,group_id,student_id,status_tag,debt_amount_som,paused_from,paused_until,pause_reason&limit=1`
      );
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ ok: false, error: "O'quvchining guruhga yozilishi topilmadi." });
      }

      const pool = getPgPool();
      let updated: any;
      if (pool) {
        const up = await pool.query(
          `UPDATE public.group_enrollments
              SET status_tag = 'active'::public.student_group_status,
                  paused_from = NULL,
                  paused_until = NULL,
                  pause_reason = NULL,
                  updated_at = NOW()
            WHERE enrollment_id = $1::uuid
          RETURNING enrollment_id, group_id, student_id, status_tag, debt_amount_som, paused_from, paused_until, pause_reason`,
          [enrollmentId]
        );
        updated = up.rows[0];
      } else {
        const up = await sbRest(
          'PATCH',
          `group_enrollments?enrollment_id=eq.${encodeURIComponent(enrollmentId)}`,
          {
            status_tag: 'active',
            paused_from: null,
            paused_until: null,
            pause_reason: null,
            updated_at: new Date().toISOString(),
          },
          'return=representation'
        );
        if (!up.ok) {
          const fmt = formatSupabaseError(up, 'Tanaffusdan qaytarishda xatolik');
          return res.status(fmt.httpStatus || up.status || 500).json({
            ok: false,
            error: fmt.message,
          });
        }
        updated = Array.isArray(up.data) ? up.data[0] : up.data;
      }

      await writeSecurityAuditLog({
        actorUserId: strVal(actor.uuid),
        actorRole: actorRoleOf(actor),
        actorIp: getClientIp(req),
        actionType: 'enrollment_unfrozen',
        entityType: 'group_enrollments',
        entityId: enrollmentId,
        summaryText: "O'quvchi tanaffusdan faol (active) holatga qaytarildi",
        details: {
          groupId: strVal(existing.group_id),
          studentId: strVal(existing.student_id),
          previousStatus: strVal(existing.status_tag),
          previousPausedFrom: existing.paused_from || null,
          previousPausedUntil: existing.paused_until || null,
          previousReason: existing.pause_reason || null,
          preservedDebtSom: numVal(existing.debt_amount_som, 0),
        },
      });

      broadcastDataChanged('students', {
        action: 'enrollment_unfrozen',
        enrollmentId,
        groupId: strVal(existing.group_id),
        studentId: strVal(existing.student_id),
      });

      return res.json({
        ok: true,
        message: "O'quvchi yana faol holatga qaytarildi.",
        enrollment: {
          enrollmentId: strVal(updated?.enrollment_id || enrollmentId),
          groupId: strVal(updated?.group_id || existing.group_id),
          studentId: strVal(updated?.student_id || existing.student_id),
          statusTag: strVal(updated?.status_tag || 'active'),
          debtAmountSom: numVal(updated?.debt_amount_som, numVal(existing.debt_amount_som, 0)),
          pausedFrom: null,
          pausedUntil: null,
          pauseReason: null,
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Tanaffusdan qaytarishda xatolik yuz berdi.",
      });
    }
  });

  // =========================================================================
  // 4. MONTH-LOCK, ROLE DISCOUNT LIMITS & SECURITY AUDIT LOGS (Director/Admin)
  // =========================================================================
  app.get('/api/finance/month-locks', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;

    try {
      const pool = getPgPool();
      let rows: any[] = [];
      if (pool) {
        const q = await pool.query(
          `SELECT l.billing_month, l.is_locked, l.locked_by_user_id, l.locked_reason, l.locked_at,
                  u.full_name AS locked_by_name
             FROM public.accounting_month_locks l
             LEFT JOIN public.users u ON u.user_id = l.locked_by_user_id
            ORDER BY l.billing_month DESC`
        );
        rows = q.rows;
      } else {
        rows = await sbOptionalGet('accounting_month_locks?order=billing_month.desc');
      }

      return res.json({
        ok: true,
        items: rows.map((r) => ({
          billingMonth: strVal(r.billing_month),
          isLocked: Boolean(r.is_locked),
          lockedByUserId: r.locked_by_user_id ? strVal(r.locked_by_user_id) : null,
          lockedByName: stripRoleParentheses(strVal(r.locked_by_name)) || '',
          lockedReason: strVal(r.locked_reason),
          lockedAt: r.locked_at || null,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Oylar blokirovkasini yuklab bo'lmadi.",
      });
    }
  });

  app.post('/api/finance/month-locks', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;

    const billingMonth = extractBillingMonth(strVal(req.body?.billingMonth ?? req.body?.billing_month));
    if (!billingMonth) {
      return res.status(400).json({
        ok: false,
        error: "Oy formati noto'g'ri (YYYY-MM ko'rinishida kiriting).",
      });
    }
    const isLocked = Boolean(req.body?.isLocked ?? req.body?.is_locked);
    const reason = strVal(req.body?.reason ?? req.body?.lockedReason ?? req.body?.locked_reason);
    if (reason.length < 3) {
      return res.status(400).json({
        ok: false,
        error: "Sabab kamida 3 ta belgidan iborat bo'lishi shart.",
      });
    }

    try {
      const uid = strVal(actor.uuid);
      const pool = getPgPool();
      if (!pool) {
        return res.status(503).json({ ok: false, error: "Ma'lumotlar bazasi ulanishi mavjud emas." });
      }

      const up = await pool.query(
        `INSERT INTO public.accounting_month_locks
           (billing_month, is_locked, locked_by_user_id, locked_reason, locked_at)
         VALUES ($1, $2, $3::uuid, $4, NOW())
         ON CONFLICT (billing_month) DO UPDATE
         SET is_locked = EXCLUDED.is_locked,
             locked_by_user_id = EXCLUDED.locked_by_user_id,
             locked_reason = EXCLUDED.locked_reason,
             locked_at = NOW()
         RETURNING billing_month, is_locked, locked_by_user_id, locked_reason, locked_at`,
        [billingMonth, isLocked, isUUID(uid) ? uid : null, reason]
      );
      const row = up.rows[0];

      await writeSecurityAuditLog({
        actorUserId: isUUID(uid) ? uid : null,
        actorRole: actorRoleOf(actor),
        actorIp: getClientIp(req),
        actionType: isLocked ? 'month_locked' : 'month_unlocked',
        entityType: 'accounting_month_locks',
        entityId: billingMonth,
        summaryText: `${billingMonth} hisob-kitob oyi ${isLocked ? 'yopildi (bloklandi)' : 'qayta ochildi'}: ${reason}`,
        details: { billingMonth, isLocked, reason },
      });

      broadcastDataChanged('finance', { action: 'month_lock_updated', billingMonth, isLocked });

      return res.json({
        ok: true,
        message: `${billingMonth} oyi ${isLocked ? 'yopildi' : 'ochildi'}.`,
        item: {
          billingMonth: strVal(row.billing_month),
          isLocked: Boolean(row.is_locked),
          lockedByUserId: row.locked_by_user_id ? strVal(row.locked_by_user_id) : null,
          lockedReason: strVal(row.locked_reason),
          lockedAt: row.locked_at,
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Oy blokirovkasini saqlab bo'lmadi.",
      });
    }
  });

  app.get('/api/finance/discount-limits', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;

    try {
      const pool = getPgPool();
      let rows: any[] = [];
      if (pool) {
        const q = await pool.query(
          `SELECT r.role, r.max_discount_pct, r.updated_by, r.updated_at, u.full_name AS updated_by_name
             FROM public.role_discount_limits r
             LEFT JOIN public.users u ON u.user_id = r.updated_by
            ORDER BY r.max_discount_pct ASC, r.role ASC`
        );
        rows = q.rows;
      } else {
        rows = await sbOptionalGet('role_discount_limits?order=max_discount_pct.asc');
      }

      return res.json({
        ok: true,
        items: rows.map((r) => ({
          role: strVal(r.role),
          maxDiscountPct: numVal(r.max_discount_pct, 0),
          updatedBy: r.updated_by ? strVal(r.updated_by) : null,
          updatedByName: stripRoleParentheses(strVal(r.updated_by_name)) || '',
          updatedAt: r.updated_at || null,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Chegirma limitlarini yuklab bo'lmadi.",
      });
    }
  });

  app.patch('/api/finance/discount-limits', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;

    const rawEntries: Array<{ role: string; maxDiscountPct: number }> = Array.isArray(req.body?.limits)
      ? req.body.limits.map((l: any) => ({
          role: strVal(l?.role).toLowerCase(),
          maxDiscountPct: Number(l?.maxDiscountPct ?? l?.max_discount_pct),
        }))
      : [
          {
            role: strVal(req.body?.role).toLowerCase(),
            maxDiscountPct: Number(req.body?.maxDiscountPct ?? req.body?.max_discount_pct),
          },
        ];

    if (rawEntries.length === 0) {
      return res.status(400).json({ ok: false, error: "Kamida bitta rol limitini kiriting." });
    }
    for (const e of rawEntries) {
      if (!ALLOWED_DISCOUNT_ROLES.has(e.role)) {
        return res.status(400).json({ ok: false, error: `Noma'lum rol: ${e.role || '—'}` });
      }
      if (!Number.isFinite(e.maxDiscountPct) || e.maxDiscountPct < 0 || e.maxDiscountPct > 100) {
        return res.status(400).json({
          ok: false,
          error: `${e.role} uchun chegirma limiti 0 dan 100 gacha bo'lishi kerak.`,
        });
      }
    }

    try {
      const uid = strVal(actor.uuid);
      const pool = getPgPool();
      if (!pool) {
        return res.status(503).json({ ok: false, error: "Ma'lumotlar bazasi ulanishi mavjud emas." });
      }

      const client = await pool.connect();
      const updatedItems: any[] = [];
      try {
        await client.query('BEGIN');
        for (const e of rawEntries) {
          const r = await client.query(
            `INSERT INTO public.role_discount_limits (role, max_discount_pct, updated_by, updated_at)
             VALUES ($1, $2, $3::uuid, NOW())
             ON CONFLICT (role) DO UPDATE
             SET max_discount_pct = EXCLUDED.max_discount_pct,
                 updated_by = EXCLUDED.updated_by,
                 updated_at = NOW()
             RETURNING role, max_discount_pct, updated_by, updated_at`,
            [e.role, e.maxDiscountPct, isUUID(uid) ? uid : null]
          );
          const row = r.rows[0];
          updatedItems.push({
            role: strVal(row.role),
            maxDiscountPct: numVal(row.max_discount_pct, 0),
            updatedBy: row.updated_by ? strVal(row.updated_by) : null,
            updatedAt: row.updated_at,
          });
        }

        await writeSecurityAuditLog({
          client,
          actorUserId: isUUID(uid) ? uid : null,
          actorRole: actorRoleOf(actor),
          actorIp: getClientIp(req),
          actionType: 'discount_limit_updated',
          entityType: 'role_discount_limits',
          entityId: rawEntries.map((e) => e.role).join(','),
          summaryText: `Chegirma limitlari yangilandi: ${rawEntries.map((e) => `${e.role}=${e.maxDiscountPct}%`).join(', ')}`,
          details: { limits: rawEntries },
        });
        await client.query('COMMIT');
      } catch (innerErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw innerErr;
      } finally {
        client.release();
      }

      broadcastDataChanged('finance', { action: 'discount_limit_updated' });

      return res.json({
        ok: true,
        message: 'Chegirma limitlari saqlandi.',
        items: updatedItems,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Chegirma limitlarini saqlab bo'lmadi.",
      });
    }
  });

  app.get('/api/director/security-audit-logs', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, deps.verifyBearerWithGo, DIRECTOR_ROLES);
    if (!actor) return;

    const actionFilter = strVal(req.query.action).slice(0, 80);

    try {
      const pool = getPgPool();
      let rows: any[] = [];
      if (pool) {
        const params: any[] = [];
        let whereClause = '';
        if (actionFilter) {
          params.push(actionFilter);
          whereClause = `WHERE l.action_type = $1`;
        }
        const q = await pool.query(
          `SELECT l.audit_id, l.actor_user_id, l.actor_ip, l.app_mode, l.action_type,
                  l.entity_type, l.entity_id, l.summary_text, l.payload_json, l.created_at,
                  u.full_name AS actor_name, u.role AS actor_db_role
             FROM public.security_audit_logs l
             LEFT JOIN public.users u ON u.user_id = l.actor_user_id
             ${whereClause}
            ORDER BY l.created_at DESC
            LIMIT 200`,
          params
        );
        rows = q.rows;
      } else {
        const filterPart = actionFilter ? `&action_type=eq.${encodeURIComponent(actionFilter)}` : '';
        rows = await sbOptionalGet(`security_audit_logs?order=created_at.desc&limit=200${filterPart}`);
      }

      return res.json({
        ok: true,
        items: rows.map((r) => {
          const payload = r.payload_json && typeof r.payload_json === 'object' ? r.payload_json : {};
          const roleVal = firstNonEmpty(r.actor_db_role, payload.actor_role, '');
          return {
            id: strVal(r.audit_id),
            auditId: strVal(r.audit_id),
            actorUserId: r.actor_user_id ? strVal(r.actor_user_id) : null,
            actorName: stripRoleParentheses(strVal(r.actor_name)) || '',
            actorRole: roleVal,
            actorIp: strVal(r.actor_ip),
            action: strVal(r.action_type),
            actionType: strVal(r.action_type),
            targetType: strVal(r.entity_type),
            targetId: strVal(r.entity_id),
            summaryText: strVal(r.summary_text),
            detailsJson: payload,
            createdAt: r.created_at || null,
          };
        }),
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || "Xavfsizlik jurnalini yuklab bo'lmadi.",
      });
    }
  });
}
