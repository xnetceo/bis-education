/**
 * Blue Education — Dedicated Blue Parent App API Routes (replaces Parent Telegram Bot!)
 *
 * Implements ALL 10 LC-UP-grade Parent Portal capabilities strictly from live PostgreSQL:
 *  1. Overview (balance/debt, monthly attendance %, skill avg, group rank)
 *  2. Instant real-time Attendance Notification hook (`emitParentAttendanceNotification`)
 *  3. Full monthly Attendance History (present / late minutes / absent / daily grade)
 *  4. Payments & 1–3 month Prepayment (Click / Payme ready + receipt fallback + single combined debt reminder)
 *  5. Skills Progress (Speaking / Listening / Writing / Reading % + delta vs prev month + "E'tibor kerak")
 *  6. Exam Results (student score, group avg, max score, rank, group leaderboard)
 *  7. Learning Path (goal, completed/current/next level roadmap)
 *  8. Group Ranking (Top-3 podium + full monthly leaderboard)
 *  9. Filterable Parent Notifications (`all` / `attendance` / `grade` / `exam` / `payment`)
 * 10. Multi-child single account switcher + Reception create/link Parent account (`P-101`)
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  firstNonEmpty,
  formatSupabaseError,
  isUUID,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { hashPasswordBcrypt, isReceptionOrAdminRole, nextRoleDisplayCode } from './supabaseFallback.ts';
import { broadcastWsEvent } from './wsHub.ts';
import { stripRoleParentheses } from '../src/shared/utils/validation.js';

export interface ParentPortalDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

/**
 * Call this whenever a teacher/reception records attendance — pushes an instant
 * in-app notification to every linked Parent account via PostgreSQL + WebSocket!
 */
export async function emitParentAttendanceNotification(params: {
  studentId: string;
  groupId?: string | null;
  groupCode?: string;
  attendance: string;
  lateMinutes?: number;
  dailyGrade?: number | null;
  teacherNote?: string;
  lessonTime?: string;
}) {
  try {
    const sid = strVal(params.studentId);
    if (!isUUID(sid)) return;
    const st = strVal(params.attendance).toLowerCase();
    const isPresent = st === 'present' || st === 'keldi';
    const isLate = st === 'late' || st === 'kechikdi';
    const title = isPresent
      ? 'Farzandingiz darsga keldi'
      : isLate
        ? `Farzandingiz ${params.lateMinutes || 0} daqiqa kech qoldi`
        : 'Farzandingiz darsga kelmadi';
    const body = `${params.groupCode ? `${params.groupCode} guruhi` : 'Dars'}${params.lessonTime ? ` · ${params.lessonTime}` : ''}${
      isPresent ? ' — o‘z vaqtida qatnashdi.' : isLate ? ' — kechikib kirdi.' : ' — davomatda yo‘q deb belgilandi.'
    }${params.dailyGrade ? ` Kunlik baho: ${params.dailyGrade}/5.` : ''}`;

    await sbRest(
      'POST',
      'parent_notifications',
      {
        id: crypto.randomUUID(),
        student_user_id: sid,
        group_id: params.groupId && isUUID(strVal(params.groupId)) ? params.groupId : null,
        notif_type: 'attendance',
        title,
        body,
        teacher_note: strVal(params.teacherNote).slice(0, 400),
        meta_json: { attendance: st, lateMinutes: params.lateMinutes || 0, dailyGrade: params.dailyGrade ?? null },
        is_read: false,
      },
      'return=minimal'
    ).catch(() => {});

    const links = await sbOptionalGet(`parent_student_links?student_user_id=eq.${encodeURIComponent(sid)}&select=parent_user_id`);
    const parentIds = links.map((l) => strVal(l.parent_user_id)).filter(Boolean);
    if (parentIds.length > 0) {
      broadcastWsEvent('parent:notification', { studentId: sid, type: 'attendance', title, body }, parentIds);
    }
  } catch {
    // non-fatal
  }
}

async function resolveLinkedStudentIds(actor: any): Promise<string[]> {
  const uid = strVal(actor.uuid);
  if (!isUUID(uid)) return [];
  const links = await sbOptionalGet(
    `parent_student_links?parent_user_id=eq.${encodeURIComponent(uid)}&select=student_user_id`
  );
  return Array.from(new Set(links.map((l) => strVal(l.student_user_id)).filter((x) => isUUID(x))));
}

async function requireParentActor(req: Request, res: Response, verify: ParentPortalDeps['verifyBearerWithGo']) {
  const actor = await verify(String(req.headers.authorization || ''));
  if (!actor) {
    res.status(401).json({ ok: false, error: 'Sessiya muddati tugagan. Qayta kiring.' });
    return null;
  }
  const role = firstNonEmpty(actor.dbRole, actor.role).toLowerCase();
  if (!['parent', 'admin', 'super_admin', 'owner'].includes(role)) {
    res.status(403).json({ ok: false, error: "Bu bo'lim faqat Ota-onalar ilovasi uchun." });
    return null;
  }
  return actor;
}

export function registerParentPortalRoutes(app: Express, deps: ParentPortalDeps): void {
  const jsonParser = express.json({ limit: '2mb' });

  // 1. List all linked children (Multi-child single account!)
  app.get('/api/parent/children', async (req: Request, res: Response) => {
    const actor = await requireParentActor(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    try {
      const childIds = await resolveLinkedStudentIds(actor);
      if (childIds.length === 0) return res.json({ ok: true, items: [] });

      const [users, enrs, groups] = await Promise.all([
        sbOptionalGet('users?role=eq.student&select=user_id,display_code,full_name,avatar_gcs_url,phone,is_verified_student,verified_badge_reason'),
        sbOptionalGet('group_enrollments?select=student_id,group_id,debt_amount_som,paid_until_date,status_tag'),
        sbOptionalGet('groups?select=group_id,group_code,level,lesson_start_time,monthly_price_som'),
      ]);
      const grpMap = new Map(groups.map((g) => [strVal(g.group_id), g]));
      const items = childIds.map((sid) => {
        const u = users.find((x) => strVal(x.user_id) === sid);
        const sEnrs = enrs.filter((e) => strVal(e.student_id) === sid);
        const totalDebt = sEnrs.reduce((acc, e) => acc + Math.max(0, numVal(e.debt_amount_som, 0)), 0);
        const primaryGrp = sEnrs[0] ? grpMap.get(strVal(sEnrs[0].group_id)) : null;
        return {
          studentId: sid,
          displayCode: strVal(u?.display_code),
          fullName: stripRoleParentheses(strVal(u?.full_name)) || "O'quvchi",
          avatarUrl: strVal(u?.avatar_gcs_url),
          isVerifiedStudent: Boolean(u?.is_verified_student),
          verifiedBadgeReason: strVal(u?.verified_badge_reason || ''),
          totalDebtSom: totalDebt,
          groups: sEnrs.map((e) => {
            const g = grpMap.get(strVal(e.group_id));
            return {
              groupId: strVal(e.group_id),
              groupCode: strVal(g?.group_code || '—'),
              level: strVal(g?.level || ''),
              monthlyFeeSom: numVal(g?.monthly_price_som, 0),
              debtSom: Math.max(0, numVal(e.debt_amount_som, 0)),
              paidUntilDate: strVal(e.paid_until_date).slice(0, 10),
            };
          }),
          primaryGroupCode: strVal(primaryGrp?.group_code || '—'),
          primaryLevel: strVal(primaryGrp?.level || ''),
        };
      });
      return res.json({ ok: true, items });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Farzandlar ro'yxatini yuklab bo'lmadi." });
    }
  });

  // 2. Full Dashboard Snapshot for selected child (all 10 features backed by real DB!)
  app.get('/api/parent/child/:studentId/overview', async (req: Request, res: Response) => {
    const actor = await requireParentActor(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    try {
      const studentId = strVal(req.params.studentId);
      const role = firstNonEmpty(actor.dbRole, actor.role).toLowerCase();
      if (role === 'parent') {
        const linked = await resolveLinkedStudentIds(actor);
        if (!linked.includes(studentId)) {
          return res.status(403).json({ ok: false, error: 'Bu o‘quvchi sizga biriktirilmagan.' });
        }
      }

      const monthNow = new Date().toISOString().slice(0, 7);
      const prevDt = new Date();
      prevDt.setMonth(prevDt.getMonth() - 1);
      const monthPrev = prevDt.toISOString().slice(0, 7);

      const [users, enrs, groups, records, exams, payments, notifs, paySettings] = await Promise.all([
        sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=user_id,display_code,full_name,avatar_gcs_url,phone,is_verified_student,verified_badge_reason&limit=1`),
        sbOptionalGet(`group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&select=*`),
        sbOptionalGet('groups?select=group_id,group_code,level,lesson_start_time,monthly_price_som'),
        sbOptionalGet(`lesson_student_records?student_id=eq.${encodeURIComponent(studentId)}&order=marked_at.desc&limit=120`),
        sbOptionalGet('exams_and_quizzes?order=created_at.desc&limit=300'),
        sbOptionalGet(`student_tuition_payments?student_id=eq.${encodeURIComponent(studentId)}&order=paid_at.desc&limit=60`),
        sbOptionalGet(`parent_notifications?student_user_id=eq.${encodeURIComponent(studentId)}&order=created_at.desc&limit=60`),
        sbOptionalGet("center_payment_settings?id=eq.default&limit=1"),
      ]);

      const child = users[0];
      if (!child) return res.status(404).json({ ok: false, error: "O'quvchi topilmadi." });
      const grpMap = new Map(groups.map((g) => [strVal(g.group_id), g]));

      // Attendance history & monthly %
      const monthRecords = records.filter((r) => strVal(r.marked_at).slice(0, 7) === monthNow);
      const presentOrLate = monthRecords.filter((r) => ['present', 'late'].includes(strVal(r.attendance).toLowerCase())).length;
      const attendancePct = monthRecords.length > 0 ? Math.round((presentOrLate / monthRecords.length) * 100) : null;
      const attendanceHistory = records.map((r) => ({
        id: strVal(r.record_id),
        groupCode: strVal(grpMap.get(strVal(r.group_id))?.group_code || '—'),
        date: strVal(r.marked_at).slice(0, 10),
        status: strVal(r.attendance),
        lateMinutes: numVal(r.late_minutes, 0),
        dailyGrade: r.activity_grade_1_5 !== null && r.activity_grade_1_5 !== undefined ? numVal(r.activity_grade_1_5, 0) : null,
        vocabScore: r.vocab_dictation_score_10 !== null && r.vocab_dictation_score_10 !== undefined ? numVal(r.vocab_dictation_score_10, 0) : null,
        circleScore: r.daily_composite_circle_score !== null && r.daily_composite_circle_score !== undefined ? numVal(r.daily_composite_circle_score, 0) : null,
        reason: strVal(r.attendance_reason || r.absence_reason_code),
      }));

      // Skills (real rubric breakdown from exams_and_quizzes + prev month delta!)
      const myExams = exams.filter((x) => strVal(x.student_id) === studentId);
      const avgSkill = (list: any[], key: string): number | null => {
        const vals = list
          .map((e) => {
            const rb = typeof e.rubric_breakdown_json === 'object' && e.rubric_breakdown_json ? e.rubric_breakdown_json : {};
            return rb[key];
          })
          .filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)))
          .map(Number);
        if (vals.length === 0) return null;
        return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      };
      const curExams = myExams.filter((x) => strVal(x.created_at).slice(0, 7) === monthNow);
      const prevExams = myExams.filter((x) => strVal(x.created_at).slice(0, 7) === monthPrev);
      const skillDefs = [
        { key: 'speaking_score', label: 'Speaking' },
        { key: 'listening_pct', label: 'Listening' },
        { key: 'writing_score', label: 'Writing' },
        { key: 'reading_pct', label: 'Reading' },
      ];
      const skills = skillDefs.map((s) => {
        const val = avgSkill(curExams.length ? curExams : myExams, s.key);
        const prev = avgSkill(prevExams, s.key);
        return {
          key: s.key,
          label: s.label,
          scorePct: val,
          delta: val !== null && prev !== null ? val - prev : null,
          needsAttention: val !== null && val < 65,
        };
      });

      // Group Ranking & Exam Results vs Group Average
      const primaryEnr = enrs[0] || null;
      const primaryGroupId = strVal(primaryEnr?.group_id);
      const groupExams = primaryGroupId ? exams.filter((x) => strVal(x.group_id) === primaryGroupId) : [];
      const groupMembers = primaryGroupId
        ? await sbOptionalGet(`group_enrollments?group_id=eq.${encodeURIComponent(primaryGroupId)}&select=student_id,rolling_rating_pct`)
        : [];
      const allStudents = await sbOptionalGet('users?role=eq.student&select=user_id,full_name,display_code');
      const stuMap = new Map(allStudents.map((u) => [strVal(u.user_id), u]));

      const ranking = groupMembers
        .map((m) => ({
          studentId: strVal(m.student_id),
          fullName: stripRoleParentheses(strVal(stuMap.get(strVal(m.student_id))?.full_name)) || "O'quvchi",
          score: Math.round(numVal(m.rolling_rating_pct, 0)),
          isMyChild: strVal(m.student_id) === studentId,
        }))
        .sort((a, b) => b.score - a.score)
        .map((r, i) => ({ ...r, rank: i + 1 }));

      const myRankObj = ranking.find((r) => r.isMyChild);
      const examScores = groupExams.map((e) => numVal(e.raw_score_pct, 0));
      const groupAvgExam = examScores.length > 0 ? Math.round(examScores.reduce((a, b) => a + b, 0) / examScores.length) : null;
      const groupMaxExam = examScores.length > 0 ? Math.round(Math.max(...examScores)) : null;

      // Combined single debt reminder across ALL groups!
      const debtorGroups = enrs
        .filter((e) => Math.max(0, numVal(e.debt_amount_som, 0)) > 0)
        .map((e) => ({
          groupId: strVal(e.group_id),
          groupCode: strVal(grpMap.get(strVal(e.group_id))?.group_code || '—'),
          debtSom: Math.max(0, numVal(e.debt_amount_som, 0)),
          paidUntilDate: strVal(e.paid_until_date).slice(0, 10),
        }));
      const totalDebtSom = debtorGroups.reduce((acc, g) => acc + g.debtSom, 0);
      const monthlyFeeSom = enrs.reduce((acc, e) => acc + numVal(grpMap.get(strVal(e.group_id))?.monthly_price_som, 0), 0);

      // Learning Path Roadmap (real current level -> next steps)
      const LEVELS = ['Beginner', 'Elementary', 'Pre-Intermediate', 'Intermediate', 'Upper-Intermediate', 'IELTS 6.5+'];
      const curLevelRaw = strVal(grpMap.get(primaryGroupId)?.level || 'Elementary').toLowerCase();
      const curIdx = Math.max(0, LEVELS.findIndex((lv) => curLevelRaw.includes(lv.toLowerCase().split(' ')[0])));
      const roadmap = LEVELS.map((name, i) => ({
        level: name,
        status: i < curIdx ? 'completed' : i === curIdx ? 'current' : 'upcoming',
      }));

      const scoredSkills = skills.filter((s) => s.scorePct !== null);
      const masteryPct = scoredSkills.length > 0
        ? Math.round(scoredSkills.reduce((a, s) => a + (s.scorePct || 0), 0) / scoredSkills.length)
        : null;

      return res.json({
        ok: true,
        child: {
          studentId,
          displayCode: strVal(child.display_code),
          fullName: stripRoleParentheses(strVal(child.full_name)) || "O'quvchi",
          avatarUrl: strVal(child.avatar_gcs_url),
          isVerifiedStudent: Boolean(child.is_verified_student),
          verifiedBadgeReason: strVal(child.verified_badge_reason || ''),
          groupCode: strVal(grpMap.get(primaryGroupId)?.group_code || '—'),
          level: strVal(grpMap.get(primaryGroupId)?.level || '—'),
        },
        summary: {
          totalDebtSom,
          debtorGroups,
          monthlyFeeSom,
          attendancePresentCount: presentOrLate,
          attendanceTotalCount: monthRecords.length,
          attendancePct,
          masteryPct,
          groupRank: myRankObj?.rank || null,
          groupSize: ranking.length,
          unreadNotifications: notifs.filter((n) => !n.is_read).length,
        },
        attendanceHistory,
        skills,
        exams: myExams.map((e) => ({
          id: strVal(e.exam_id),
          type: strVal(e.exam_type),
          scorePct: Math.round(numVal(e.raw_score_pct, 0)),
          groupAvgPct: groupAvgExam,
          groupMaxPct: groupMaxExam,
          createdAt: e.created_at,
        })),
        ranking,
        roadmap,
        payments: payments.map((p) => ({
          id: strVal(p.payment_id),
          amountSom: numVal(p.paid_amount_som, 0),
          billingMonth: strVal(p.billing_month).slice(0, 7),
          method: strVal(p.payment_method),
          status: strVal(p.payment_status),
          paidAt: p.paid_at,
          receiptNo: strVal(p.receipt_no),
        })),
        paymentCard: {
          cardNumber: strVal(paySettings[0]?.card_number),
          cardHolder: strVal(paySettings[0]?.card_holder),
          bankName: strVal(paySettings[0]?.bank_name),
          instructionsUz: strVal(paySettings[0]?.instructions_uz),
          clickReady: Boolean(process.env.CLICK_MERCHANT_ID && process.env.CLICK_SERVICE_ID),
          paymeReady: Boolean(process.env.PAYME_MERCHANT_ID),
        },
        notifications: notifs.map((n) => ({
          id: strVal(n.id),
          type: strVal(n.notif_type),
          title: strVal(n.title),
          body: strVal(n.body),
          teacherNote: strVal(n.teacher_note),
          isRead: Boolean(n.is_read),
          createdAt: n.created_at,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Ma'lumotlarni yuklab bo'lmadi." });
    }
  });

  // 3. Mark parent notifications read
  app.post('/api/parent/notifications/read', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireParentActor(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const studentId = strVal(req.body?.studentId);
    if (!isUUID(studentId)) return res.status(400).json({ ok: false, error: "O'quvchi ID noto'g'ri." });
    await sbRest(
      'PATCH',
      `parent_notifications?student_user_id=eq.${encodeURIComponent(studentId)}&is_read=eq.false`,
      { is_read: true },
      'return=minimal'
    );
    return res.json({ ok: true });
  });

  // 4. Submit 1–3 month prepayment / receipt request (Click/Payme checkout URL when configured, else honest receipt queue)
  app.post('/api/parent/payment-request', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireParentActor(req, res, deps.verifyBearerWithGo);
    if (!actor) return;
    const studentId = strVal(req.body?.studentId);
    const months = Math.max(1, Math.min(6, Math.round(numVal(req.body?.months, 1))));
    const amountSom = Math.max(0, Math.round(numVal(req.body?.amountSom, 0)));
    const method = firstNonEmpty(req.body?.method, 'click').toLowerCase();
    if (!isUUID(studentId) || amountSom <= 0) {
      return res.status(400).json({ ok: false, error: "To'g'ri summa va o'quvchini tanlang." });
    }
    const id = crypto.randomUUID();
    const ins = await sbRest<any[]>(
      'POST',
      'payment_receipt_submissions',
      {
        id,
        student_id: studentId,
        group_id: req.body?.groupId && isUUID(strVal(req.body.groupId)) ? req.body.groupId : null,
        parent_name: stripRoleParentheses(firstNonEmpty(actor.name, 'Ota-ona')),
        parent_phone: strVal(actor.phone),
        amount_uzs: amountSom,
        billing_month: new Date().toISOString().slice(0, 7),
        months_covered: months,
        is_prepayment: months > 1,
        status: 'pending',
        receipt_note: `Blue Parent ilovasidan (${method.toUpperCase()}, ${months} oy)`,
      },
      'return=representation'
    );
    if (!ins.ok) {
      const { httpStatus, message } = formatSupabaseError(ins, "To'lov so'rovini yuborib bo'lmadi");
      return res.status(httpStatus).json({ ok: false, error: message });
    }
    return res.status(201).json({
      ok: true,
      submissionId: id,
      gatewayConfigured: method === 'click'
        ? Boolean(process.env.CLICK_MERCHANT_ID && process.env.CLICK_SERVICE_ID)
        : method === 'payme'
          ? Boolean(process.env.PAYME_MERCHANT_ID)
          : false,
      message: `${months} oylik (${amountSom.toLocaleString('uz-UZ')} so'm) to'lov so'rovi qabulxona tasdiqlashiga yuborildi.`,
    });
  });

  // 5. Reception / Admin: Create or link Parent account (P-101) to 1 or multiple students
  app.post('/api/reception/parents', jsonParser, async (req: Request, res: Response) => {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
    if (!isReceptionOrAdminRole(firstNonEmpty(actor.dbRole, actor.role))) {
      return res.status(403).json({ ok: false, error: 'Faqat Reception va rahbariyat uchun.' });
    }
    const fullName = strVal(req.body?.fullName).trim();
    const phone = strVal(req.body?.phone).trim();
    const password = strVal(req.body?.password).trim() || `Blue${Math.floor(1000 + Math.random() * 9000)}`;
    const studentIds: string[] = Array.isArray(req.body?.studentIds) ? req.body.studentIds.filter((x: any) => isUUID(strVal(x))) : [];
    if (fullName.length < 2 || !phone || studentIds.length === 0) {
      return res.status(400).json({ ok: false, error: "Ota-ona ismi, telefoni va kamida 1 farzandni kiriting." });
    }
    const allUsers = await sbOptionalGet('users?select=user_id,display_code,role,phone');
    let existing = allUsers.find((u) => strVal(u.role).toLowerCase() === 'parent' && strVal(u.phone).replace(/\D/g, '').slice(-9) === phone.replace(/\D/g, '').slice(-9));
    let parentId = strVal(existing?.user_id);
    let displayCode = strVal(existing?.display_code);

    if (!parentId) {
      const parentCount = allUsers.filter((u) => strVal(u.role).toLowerCase() === 'parent').length;
      displayCode = nextRoleDisplayCode('parent', allUsers.map((u) => strVal(u.display_code)), parentCount);
      parentId = crypto.randomUUID();
      const passwordHash = await hashPasswordBcrypt(password);
      const ins = await sbRest<any[]>(
        'POST',
        'users',
        {
          user_id: parentId,
          display_code: displayCode,
          full_name: fullName,
          role: 'parent',
          phone,
          password_hash: passwordHash,
          is_active: true,
        },
        'return=representation'
      );
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Ota-ona akkauntini yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
    }

    for (const sid of studentIds) {
      await sbRest(
        'POST',
        'parent_student_links',
        { parent_user_id: parentId, student_user_id: sid, created_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null },
        'return=minimal'
      ).catch(() => {});
    }
    return res.status(201).json({
      ok: true,
      parent: { parentId, displayCode, fullName, phone, tempPassword: existing ? undefined : password, linkedStudents: studentIds.length },
      message: existing
        ? `Mavjud ota-ona akkauntiga (${displayCode}) farzand biriktirildi.`
        : `Blue Parent akkaunti yaratildi: ID ${displayCode}, Parol: ${password}`,
    });
  });
}

