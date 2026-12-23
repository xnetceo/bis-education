/**
 * Blue Education — Director Executive Overview & App/Bot Adoption Routes
 *
 * Strict RBAC:
 * - `/api/director/*` -> ONLY director, admin, super_admin, owner (NEVER reception/teachers/students)
 * - `/api/adoption/stats` -> reception, director, admin, super_admin, owner (real PG stats for coverage badges)
 * - Zero fake/mock numbers: every KPI comes strictly from live PostgreSQL rows.
 */

import type { Express, Request, Response } from 'express';
import {
  firstNonEmpty,
  numVal,
  sbOptionalGet,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { normalizeLeadStage } from './leadsRoutes.ts';
import { queryUserActivityReport } from './wsHub.ts';
import { stripRoleParentheses } from '../src/shared/utils/validation.js';

export interface DirectorRoutesDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const DIRECTOR_ROLES = new Set(['director', 'admin', 'super_admin', 'owner']);
const ADOPTION_ROLES = new Set(['reception', 'director', 'admin', 'super_admin', 'owner']);

function isNativeOrInstalledPlatform(platform: string): boolean {
  const p = strVal(platform).toLowerCase();
  return p === 'android_apk' || p === 'ios_app' || p === 'windows_app' || p === 'macos_app' || p === 'pwa';
}

function formatPlatformUz(platform: string): string {
  const p = strVal(platform).toLowerCase();
  if (p === 'android_apk') return 'Android APK';
  if (p === 'ios_app') return 'iOS Ilova';
  if (p === 'windows_app') return 'Windows';
  if (p === 'macos_app') return 'macOS';
  if (p === 'pwa') return 'PWA Ilova';
  if (p === 'web_mobile') return 'Mobil brauzer';
  if (p === 'web_desktop') return 'Kompyuter brauzer';
  return 'Hali kirmagan';
}

export async function computeAdoptionSnapshot() {
  const [usersRows, contactsRows, enrollRows, groupsRows] = await Promise.all([
    sbOptionalGet(
      'users?select=user_id,display_code,full_name,role,phone,is_active,is_hidden,app_platform,app_installed_at,last_login_at,branch_name'
    ),
    sbOptionalGet(
      'student_parent_contacts?select=student_id,parent_telegram_chat_id,parent_telegram,father_phone,mother_phone'
    ),
    sbOptionalGet('group_enrollments?select=student_id,group_id,status_tag'),
    sbOptionalGet('groups?select=group_id,group_code'),
  ]);

  const groupMap = new Map(groupsRows.map((g) => [strVal(g.group_id), strVal(g.group_code)]));
  const contactMap = new Map(contactsRows.map((c) => [strVal(c.student_id), c]));
  const enrMap = new Map<string, string[]>();
  for (const e of enrollRows) {
    const sid = strVal(e.student_id);
    if (!sid) continue;
    if (['black_list', 'dropped', 'archived'].includes(strVal(e.status_tag).toLowerCase())) continue;
    const gCode = groupMap.get(strVal(e.group_id));
    if (gCode) {
      const list = enrMap.get(sid) || [];
      if (!list.includes(gCode)) list.push(gCode);
      enrMap.set(sid, list);
    }
  }

  const visibleUsers = usersRows.filter((u) => !u.is_hidden && u.is_active !== false);
  const students = visibleUsers.filter((u) => strVal(u.role).toLowerCase() === 'student');
  const staff = visibleUsers.filter((u) => strVal(u.role).toLowerCase() !== 'student');

  let studentsAppInstalled = 0;
  let studentsParentLinked = 0;
  let staffAppInstalled = 0;
  const platformCounts: Record<string, number> = {};

  const studentItems = students.map((u) => {
    const sid = strVal(u.user_id);
    const contact = contactMap.get(sid);
    const hasParentTg = Boolean(strVal(contact?.parent_telegram_chat_id));
    const plat = strVal(u.app_platform).toLowerCase();
    const installed = isNativeOrInstalledPlatform(plat);
    if (installed) studentsAppInstalled += 1;
    if (hasParentTg) studentsParentLinked += 1;
    const platKey = plat || 'unknown';
    platformCounts[platKey] = (platformCounts[platKey] || 0) + 1;

    return {
      userId: sid,
      displayCode: strVal(u.display_code),
      fullName: stripRoleParentheses(strVal(u.full_name)) || "O'quvchi",
      phone: strVal(u.phone).startsWith('no-phone:') ? '' : strVal(u.phone),
      groups: enrMap.get(sid) || [],
      appPlatform: plat,
      appPlatformLabel: formatPlatformUz(plat),
      appInstalled: installed,
      appInstalledAt: u.app_installed_at || null,
      lastLoginAt: u.last_login_at || null,
      parentTelegramLinked: hasParentTg,
      parentTelegram: strVal(contact?.parent_telegram),
    };
  });

  const staffItems = staff.map((u) => {
    const plat = strVal(u.app_platform).toLowerCase();
    const installed = isNativeOrInstalledPlatform(plat);
    if (installed) staffAppInstalled += 1;
    return {
      userId: strVal(u.user_id),
      displayCode: strVal(u.display_code),
      fullName: stripRoleParentheses(strVal(u.full_name)) || 'Xodim',
      role: strVal(u.role),
      appPlatform: plat,
      appPlatformLabel: formatPlatformUz(plat),
      appInstalled: installed,
      appInstalledAt: u.app_installed_at || null,
      lastLoginAt: u.last_login_at || null,
    };
  });

  const totalStudents = students.length;
  const totalStaff = staff.length;

  return {
    summary: {
      totalStudents,
      studentsAppInstalled,
      studentsAppPct: totalStudents > 0 ? Math.round((studentsAppInstalled / totalStudents) * 100) : 0,
      studentsParentLinked,
      studentsParentUnlinked: Math.max(0, totalStudents - studentsParentLinked),
      studentsParentPct: totalStudents > 0 ? Math.round((studentsParentLinked / totalStudents) * 100) : 0,
      totalStaff,
      staffAppInstalled,
      staffAppPct: totalStaff > 0 ? Math.round((staffAppInstalled / totalStaff) * 100) : 0,
      platformCounts,
    },
    students: studentItems,
    staff: staffItems,
  };
}

export function registerDirectorRoutes(app: Express, deps: DirectorRoutesDeps): void {
  // Shared live coverage stats (Reception + Director + Admin)
  app.get('/api/adoption/stats', async (req: Request, res: Response) => {
    try {
      const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
      if (!actor) {
        return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      }
      const role = firstNonEmpty(actor.dbRole, actor.role).toLowerCase();
      if (!ADOPTION_ROLES.has(role)) {
        return res.status(403).json({ ok: false, error: "Bu bo'lim faqat Reception va rahbariyat uchun." });
      }
      const snapshot = await computeAdoptionSnapshot();
      return res.json({ ok: true, ...snapshot });
    } catch (err: any) {
      console.error('[GET /api/adoption/stats]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Qamrov ma'lumotlarini yuklab bo'lmadi." });
    }
  });

  // Executive-only Director Overview (strictly Director / Admin / Owner — NOT Reception!)
  app.get('/api/director/overview', async (req: Request, res: Response) => {
    try {
      const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
      if (!actor) {
        return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      }
      const role = firstNonEmpty(actor.dbRole, actor.role).toLowerCase();
      if (!DIRECTOR_ROLES.has(role)) {
        return res.status(403).json({
          ok: false,
          error: "Direktor paneli faqat Direktor va rahbariyat uchun ochiq.",
        });
      }

      const currentMonth = new Date().toISOString().slice(0, 7);
      const todayIso = new Date().toISOString().slice(0, 10);

      const [
        usersRows,
        groupsRows,
        enrollRows,
        paymentsRows,
        attendanceRows,
        leadsRows,
        adoption,
        activityItems,
      ] = await Promise.all([
        sbOptionalGet('users?select=user_id,display_code,full_name,role,is_active,is_hidden,branch_name,base_salary_share_pct'),
        sbOptionalGet('groups?select=group_id,group_code,level,main_teacher_id,support_teacher_id,is_active,branch_name,monthly_price_som'),
        sbOptionalGet('group_enrollments?select=group_id,student_id,status_tag,debt_amount_som,payment_status'),
        sbOptionalGet('student_tuition_payments?select=student_id,group_id,paid_amount_som,paid_at,billing_month,created_at,payment_status'),
        sbOptionalGet('lesson_student_records?select=group_id,student_id,marked_at,attendance'),
        sbOptionalGet('leads?select=id,stage,source,lost_reason,created_at'),
        computeAdoptionSnapshot(),
        queryUserActivityReport({ includeHidden: ['admin', 'super_admin', 'owner'].includes(role) }).catch(() => []),
      ]);

      const visibleUsers = usersRows.filter((u) => !u.is_hidden && u.is_active !== false);
      const teachers = visibleUsers.filter((u) => {
        const r = strVal(u.role).toLowerCase();
        return r === 'main_teacher' || r === 'support_teacher';
      });
      const activeGroups = groupsRows.filter((g) => g.is_active !== false);
      const activeEnrollments = enrollRows.filter(
        (e) => !['black_list', 'dropped', 'archived'].includes(strVal(e.status_tag).toLowerCase())
      );

      let monthlyRevenueSom = 0;
      let totalRevenueSom = 0;
      for (const p of paymentsRows) {
        const pst = strVal(p.payment_status).toLowerCase();
        if (pst === 'cancelled' || pst === 'refunded' || pst === 'rejected') continue;
        const amt = Math.max(0, numVal(p.paid_amount_som, 0));
        totalRevenueSom += amt;
        const pDate = firstNonEmpty(p.billing_month, p.paid_at, p.created_at).slice(0, 7);
        if (pDate === currentMonth) monthlyRevenueSom += amt;
      }

      let totalDebtSom = 0;
      let debtorCount = 0;
      for (const e of activeEnrollments) {
        const debt = Math.max(0, numVal(e.debt_amount_som, 0));
        if (debt > 0 || strVal(e.payment_status).toLowerCase() === 'debtor') {
          totalDebtSom += debt;
          debtorCount += 1;
        }
      }

      // 7-Stage Leads Funnel
      const funnelCounts: Record<string, number> = {
        new: 0,
        contacted: 0,
        trial_booked: 0,
        trial_attended: 0,
        payment_pending: 0,
        enrolled: 0,
        lost: 0,
      };
      const lostReasonCounts: Record<string, number> = {};
      let newLeadsToday = 0;
      for (const l of leadsRows) {
        const st = normalizeLeadStage(l.stage);
        if (funnelCounts[st] !== undefined) funnelCounts[st] += 1;
        if (strVal(l.created_at).slice(0, 10) === todayIso) newLeadsToday += 1;
        if (st === 'lost') {
          const reason = firstNonEmpty(l.lost_reason, "Ko'rsatilmagan");
          lostReasonCounts[reason] = (lostReasonCounts[reason] || 0) + 1;
        }
      }
      const totalLeads = leadsRows.length;
      const conversionPct = totalLeads > 0 ? Math.round((funnelCounts.enrolled / totalLeads) * 100) : 0;

      // Teacher real KPI leaderboard
      const teacherKpis = teachers.map((t) => {
        const tid = strVal(t.user_id);
        const tGroups = activeGroups.filter(
          (g) => strVal(g.main_teacher_id) === tid || strVal(g.support_teacher_id) === tid
        );
        const tGroupIds = new Set(tGroups.map((g) => strVal(g.group_id)));
        const tStudents = new Set(
          activeEnrollments
            .filter((e) => tGroupIds.has(strVal(e.group_id)))
            .map((e) => strVal(e.student_id))
        );
        const tAtt = attendanceRows.filter((a) => tGroupIds.has(strVal(a.group_id)));
        const presentOrLate = tAtt.filter((a) => {
          const s = strVal(a.attendance).toLowerCase();
          return s === 'present' || s === 'late' || s === 'keldi' || s === 'kechikdi';
        }).length;
        const attendancePct = tAtt.length > 0 ? Math.round((presentOrLate / tAtt.length) * 100) : null;
        const groupRevenueSom = paymentsRows
          .filter((p) => tGroupIds.has(strVal(p.group_id)) && !['cancelled', 'refunded', 'rejected'].includes(strVal(p.payment_status).toLowerCase()))
          .filter((p) => firstNonEmpty(p.billing_month, p.paid_at, p.created_at).slice(0, 7) === currentMonth)
          .reduce((acc, p) => acc + Math.max(0, numVal(p.paid_amount_som, 0)), 0);

        return {
          teacherId: tid,
          displayCode: strVal(t.display_code),
          fullName: stripRoleParentheses(strVal(t.full_name)) || 'Ustoz',
          role: strVal(t.role),
          groupsCount: tGroups.length,
          studentsCount: tStudents.size,
          attendancePct,
          attendanceRecordsCount: tAtt.length,
          monthlyRevenueSom: groupRevenueSom,
          sharePct: numVal(t.base_salary_share_pct, 0),
        };
      }).sort((a, b) => b.studentsCount - a.studentsCount || b.monthlyRevenueSom - a.monthlyRevenueSom);

      // Attendance overall (past/recorded only)
      const recordedTotal = attendanceRows.length;
      const recordedPresent = attendanceRows.filter((a) => {
        const s = strVal(a.attendance).toLowerCase();
        return s === 'present' || s === 'late' || s === 'keldi' || s === 'kechikdi';
      }).length;
      const overallAttendancePct = recordedTotal > 0 ? Math.round((recordedPresent / recordedTotal) * 100) : null;

      const onlineNowCount = (activityItems as any[]).filter((u) => Boolean(u?.isOnline)).length;

      return res.json({
        ok: true,
        month: currentMonth,
        kpis: {
          activeStudents: adoption.summary.totalStudents,
          activeGroups: activeGroups.length,
          activeTeachers: teachers.length,
          monthlyRevenueSom,
          totalRevenueSom,
          totalDebtSom,
          debtorCount,
          overallAttendancePct,
          recordedAttendanceCount: recordedTotal,
          totalLeads,
          newLeadsToday,
          conversionPct,
          onlineNowCount,
        },
        funnel: funnelCounts,
        lostReasons: Object.entries(lostReasonCounts)
          .map(([reason, count]) => ({ reason, count }))
          .sort((a, b) => b.count - a.count),
        teacherKpis,
        adoption: adoption.summary,
      });
    } catch (err: any) {
      console.error('[GET /api/director/overview]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Direktor hisobotini yuklab bo'lmadi." });
    }
  });
}

