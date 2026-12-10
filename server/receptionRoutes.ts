/**
 * Blue Education — Reception Portal Backend API Routes
 *
 * Strictly protected by Reception / Admin / Director / Owner RBAC.
 * Uses ONLY `sbRest` / `sbOptionalGet` (never raw `/rest/v1/` fetches) so it works
 * identically against remote Supabase AND self-hosted local PostgreSQL fallback.
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  boolVal,
  digitsOnly,
  firstNonEmpty,
  formatSupabaseError,
  getTashkentTimeMeta,
  isMissingColumnErr,
  isUUID,
  normalizeAttendanceForDB,
  nullIfEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import {
  hashPasswordBcrypt,
  isReceptionOrAdminRole,
  nextRoleDisplayCode,
} from './supabaseFallback.ts';
import {
  buildSmsTemplate,
  generateStrongTempPassword,
  normalizeUzPhone,
  retrySmsLog,
  sendSms,
} from './smsService.ts';
import { broadcastWsEvent } from './wsHub.ts';

export interface ReceptionRouteDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const VALID_CALL_OUTCOMES = new Set([
  'excused',
  'warned',
  'no_answer',
  'will_attend_next',
  'risk_dropout',
  'resolved',
]);

function normalizeScheduleEnum(raw: unknown): string {
  const s = strVal(raw).toLowerCase();
  if (s === 'even' || s.includes('juft') || s.includes('sesh') || s.includes('tts')) return 'even';
  if (s === 'daily' || s.includes('har kun') || s.includes('5 kun') || s.includes('6 kun')) return 'daily';
  if (s === 'custom') return 'custom';
  return 'odd';
}

function scheduleLabelUz(scheduleType: string): string {
  const s = strVal(scheduleType).toLowerCase();
  if (s === 'even') return 'Seshanba · Payshanba · Shanba';
  if (s === 'daily') return 'Har kuni (Dush–Shan)';
  if (s === 'custom') return 'Maxsus jadval';
  return 'Dushanba · Chorshanba · Juma';
}

function normalizeAttendanceUiStatus(raw: unknown): 'present' | 'late' | 'excused' | 'absent' | 'unmarked' {
  const s = strVal(raw).toLowerCase();
  if (s === 'present' || s === 'keldi') return 'present';
  if (s === 'late' || s === 'kechikdi') return 'late';
  if (s === 'excused' || s === 'excused_support' || s === 'sababli') return 'excused';
  if (s === 'absent' || s === 'kelmadi') return 'absent';
  return 'unmarked';
}

function isStudentActiveStatus(enrollment: any): {
  category: 'excellent' | 'good' | 'nazorat' | 'risk' | 'debtor';
  label: string;
} {
  const debt = numVal(enrollment?.debt_amount_som, 0);
  const payStatus = strVal(enrollment?.payment_status).toLowerCase();
  const isRisk = boolVal(enrollment?.is_xavf_flagged, false);
  const isNazorat = boolVal(enrollment?.is_nazorat_flagged, false);
  const rating = numVal(enrollment?.rolling_rating_pct, 0);
  const tag = strVal(enrollment?.status_tag).toLowerCase();

  if (isRisk || tag === 'red' || tag === 'risk' || tag === 'xavf') {
    return { category: 'risk', label: 'Xavf' };
  }
  if (debt > 0 || payStatus === 'debtor' || payStatus === 'overdue' || payStatus === 'unpaid') {
    return { category: 'debtor', label: 'Qarzdor' };
  }
  if (isNazorat || tag === 'nazorat' || tag === 'watch' || (rating > 0 && rating < 65)) {
    return { category: 'nazorat', label: 'Nazorat' };
  }
  if (rating >= 85 || tag === 'excellent' || tag === 'top') {
    return { category: 'excellent', label: "A'lochi" };
  }
  return { category: 'good', label: 'Faol' };
}

async function requireReceptionActor(
  req: Request,
  res: Response,
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>
): Promise<any | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const user = await verifyBearerWithGo(authHeader);
  if (!user) {
    res.status(401).json({
      ok: false,
      error: "Sessiya muddati tugagan. Qayta tizimga kiring.",
    });
    return null;
  }
  const role = firstNonEmpty(user.dbRole, user.role);
  if (!isReceptionOrAdminRole(role)) {
    res.status(403).json({
      ok: false,
      error: "Bu bo'lim faqat Reception va rahbariyat xodimlari uchun ochiq.",
    });
    return null;
  }
  return user;
}

async function nextCodeForRole(role: string): Promise<string> {
  const rows = await sbOptionalGet('users?select=display_code,role');
  const existingCodes: string[] = [];
  let roleCount = 0;
  const targetRole = strVal(role).toLowerCase();
  for (const r of rows) {
    const dc = strVal(r.display_code);
    if (dc) existingCodes.push(dc);
    if (strVal(r.role).toLowerCase() === targetRole) roleCount++;
  }
  return nextRoleDisplayCode(targetRole, existingCodes, roleCount);
}

async function ensureScheduleForGroupDate(groupId: string, lessonDate: string): Promise<string | null> {
  const existing = await sbOptionalGet(
    `group_lesson_schedule?group_id=eq.${encodeURIComponent(groupId)}&lesson_date=eq.${encodeURIComponent(lessonDate)}&select=schedule_id&limit=1`
  );
  if (existing.length > 0 && strVal(existing[0].schedule_id)) {
    return strVal(existing[0].schedule_id);
  }
  const newScheduleId = crypto.randomUUID();
  const ins = await sbRest<any[]>(
    'POST',
    'group_lesson_schedule',
    {
      schedule_id: newScheduleId,
      group_id: groupId,
      lesson_date: lessonDate,
      category: 'main',
      lesson_status: 'scheduled',
    },
    'return=representation'
  );
  if (ins.ok) {
    return strVal(ins.data?.[0]?.schedule_id || newScheduleId);
  }
  // Retry minimal payload if optional columns differ
  const fallbackIns = await sbRest<any[]>(
    'POST',
    'group_lesson_schedule',
    {
      schedule_id: newScheduleId,
      group_id: groupId,
      lesson_date: lessonDate,
    },
    'return=representation'
  );
  return fallbackIns.ok ? strVal(fallbackIns.data?.[0]?.schedule_id || newScheduleId) : null;
}

async function notifyUserInApp(params: {
  userId: string;
  groupId?: string | null;
  type: string;
  title: string;
  body: string;
  actionUrl?: string;
}): Promise<void> {
  const uid = strVal(params.userId);
  if (!uid) return;
  await sbRest(
    'POST',
    'notifications',
    {
      id: crypto.randomUUID(),
      user_id: uid,
      group_id: nullIfEmpty(params.groupId),
      type: params.type,
      title: params.title,
      body: params.body,
      action_url: params.actionUrl || '/app/home',
      is_read: false,
    },
    'return=minimal'
  ).catch(() => {});

  // Also mirror into teacher_notifications for teacher bell compatibility
  await sbRest(
    'POST',
    'teacher_notifications',
    {
      teacher_id: uid,
      group_id: nullIfEmpty(params.groupId),
      category_tag: params.type,
      title_text: params.title,
      body_text: params.body,
      is_read: false,
    },
    'return=minimal'
  ).catch(() => {});

  broadcastWsEvent(
    'notification:new',
    {
      type: params.type,
      title: params.title,
      body: params.body,
      groupId: params.groupId || undefined,
      actionUrl: params.actionUrl || undefined,
      createdAt: new Date().toISOString(),
    },
    [uid]
  );
}

/**
 * Shared loader used by both GET /api/reception/attendance-calls and Reception AI tools.
 */
export async function loadReceptionAttendanceCalls(dateIso?: string, filter?: string) {
  const today = strVal(dateIso) || getTashkentTimeMeta().tashkentDateIso;
  const [users, groups, enrollments, schedules, records, parentContacts, callLogs, alerts] =
    await Promise.all([
      sbOptionalGet('users?select=user_id,display_code,full_name,role,phone,is_active,branch_name'),
      sbOptionalGet(
        'groups?select=group_id,group_code,direction,level,main_teacher_id,support_teacher_id,schedule_type,lesson_start_time,lesson_end_time,room_number,is_live_now,is_active'
      ),
      sbOptionalGet(
        'group_enrollments?select=group_id,student_id,status_tag,rolling_rating_pct,payment_status,debt_amount_som,is_xavf_flagged,is_nazorat_flagged,main_weak_topic'
      ),
      sbOptionalGet(
        `group_lesson_schedule?lesson_date=eq.${encodeURIComponent(today)}&select=schedule_id,group_id,lesson_date,lesson_status`
      ),
      sbOptionalGet(
        'lesson_student_records?select=schedule_id,student_id,attendance_status,lesson_score,homework_done,teacher_comment'
      ),
      sbOptionalGet(
        'student_parent_contacts?select=student_id,father_name,father_phone,mother_name,mother_phone,primary_parent_relation,parent_telegram'
      ),
      sbOptionalGet(
        'parent_call_logs?select=id,student_id,group_id,lesson_date,called_by_user_id,called_phone,parent_name,call_outcome,excuse_reason,notes,sms_sent,created_at&order=created_at.desc&limit=300'
      ),
      sbOptionalGet(
        `reception_alerts?lesson_date=eq.${encodeURIComponent(today)}&select=id,teacher_id,group_id,group_name,student_id,student_name,attendance_status,reason,is_resolved,created_at&order=created_at.desc`
      ),
    ]);

  const userById = new Map<string, any>();
  for (const u of users) userById.set(strVal(u.user_id), u);

  const groupById = new Map<string, any>();
  for (const g of groups) groupById.set(strVal(g.group_id), g);

  const parentByStudent = new Map<string, any>();
  for (const p of parentContacts) parentByStudent.set(strVal(p.student_id), p);

  const schedById = new Map<string, any>();
  const schedIdsToday = new Set<string>();
  for (const s of schedules) {
    const sid = strVal(s.schedule_id);
    schedById.set(sid, s);
    schedIdsToday.add(sid);
  }

  // Build attendance lookup for today: key = `${groupId}:${studentId}`
  const attMap = new Map<string, any>();
  for (const r of records) {
    const sid = strVal(r.schedule_id);
    if (!schedIdsToday.has(sid)) continue;
    const sched = schedById.get(sid);
    if (!sched) continue;
    attMap.set(`${strVal(sched.group_id)}:${strVal(r.student_id)}`, r);
  }

  // Merge reception_alerts for today in case teacher alerted without a schedule record
  for (const al of alerts) {
    const key = `${strVal(al.group_id)}:${strVal(al.student_id)}`;
    if (!attMap.has(key) && strVal(al.student_id)) {
      attMap.set(key, {
        student_id: al.student_id,
        attendance_status: al.attendance_status || 'absent',
        teacher_comment: al.reason || '',
        from_alert: true,
        alert_id: al.id,
      });
    }
  }

  // Group call logs by student_id (most recent first)
  const callsByStudent = new Map<string, any[]>();
  for (const c of callLogs) {
    const sid = strVal(c.student_id);
    if (!sid) continue;
    const list = callsByStudent.get(sid) || [];
    list.push({
      id: strVal(c.id),
      lessonDate: strVal(c.lesson_date),
      calledPhone: strVal(c.called_phone),
      parentName: strVal(c.parent_name),
      outcome: strVal(c.call_outcome),
      excuseReason: strVal(c.excuse_reason),
      notes: strVal(c.notes),
      smsSent: boolVal(c.sms_sent, false),
      calledByName: strVal(userById.get(strVal(c.called_by_user_id))?.full_name || 'Reception'),
      createdAt: strVal(c.created_at),
    });
    callsByStudent.set(sid, list);
  }

  const rows: any[] = [];
  const seenKeys = new Set<string>();

  for (const enr of enrollments) {
    const studentId = strVal(enr.student_id);
    const groupId = strVal(enr.group_id);
    if (!studentId || !groupId) continue;
    const key = `${groupId}:${studentId}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const student = userById.get(studentId);
    const group = groupById.get(groupId);
    if (!student || student.is_active === false) continue;
    if (!group || group.is_active === false) continue;

    const teacher = userById.get(strVal(group.main_teacher_id));
    const parent = parentByStudent.get(studentId) || {};
    const rec = attMap.get(key);
    const status = rec ? normalizeAttendanceUiStatus(rec.attendance_status) : 'unmarked';
    const studentCalls = callsByStudent.get(studentId) || [];
    const todayCall = studentCalls.find((c) => c.lessonDate === today) || null;

    const fatherName = strVal(parent.father_name);
    const fatherPhone = strVal(parent.father_phone);
    const motherName = strVal(parent.mother_name);
    const motherPhone = strVal(parent.mother_phone);
    const primaryRel = strVal(parent.primary_parent_relation || 'father').toLowerCase();
    const primaryParentName =
      primaryRel === 'mother'
        ? firstNonEmpty(motherName, fatherName, 'Ota-ona')
        : firstNonEmpty(fatherName, motherName, 'Ota-ona');
    const primaryParentPhone =
      primaryRel === 'mother'
        ? firstNonEmpty(motherPhone, fatherPhone, strVal(student.phone))
        : firstNonEmpty(fatherPhone, motherPhone, strVal(student.phone));

    const needsCall =
      status === 'absent' && (!todayCall || todayCall.outcome === 'no_answer');

    rows.push({
      id: key,
      studentId,
      studentCode: strVal(student.display_code || studentId.slice(0, 8)),
      studentName: strVal(student.full_name || "O'quvchi"),
      studentPhone: strVal(student.phone).startsWith('no-phone:') ? '' : strVal(student.phone),
      groupId,
      groupCode: strVal(group.group_code || 'Guruh'),
      teacherId: strVal(group.main_teacher_id),
      teacherName: strVal(teacher?.full_name || 'Ustoz biriktirilmagan'),
      lessonTime: firstNonEmpty(group.lesson_start_time, '09:00'),
      roomNumber: strVal(group.room_number),
      date: today,
      status,
      reason: strVal(rec?.teacher_comment || todayCall?.excuseReason || ''),
      needsCall,
      isRisk: boolVal(enr.is_xavf_flagged, false),
      debtAmountSom: numVal(enr.debt_amount_som, 0),
      parent: {
        primaryName: primaryParentName,
        primaryPhone: primaryParentPhone.startsWith('no-phone:') ? '' : primaryParentPhone,
        fatherName,
        fatherPhone,
        motherName,
        motherPhone,
        telegram: strVal(parent.parent_telegram),
      },
      lastCall: studentCalls[0] || null,
      todayCall,
      callHistory: studentCalls.slice(0, 5),
    });
  }

  // Sort: unexcused needing call first, then absent, late, excused, present, unmarked
  const statusWeight: Record<string, number> = {
    absent: 0,
    late: 1,
    excused: 2,
    present: 3,
    unmarked: 4,
  };
  rows.sort((a, b) => {
    if (a.needsCall !== b.needsCall) return a.needsCall ? -1 : 1;
    const wa = statusWeight[a.status] ?? 9;
    const wb = statusWeight[b.status] ?? 9;
    if (wa !== wb) return wa - wb;
    return a.studentName.localeCompare(b.studentName);
  });

  const counts = {
    all: rows.length,
    unexcused: rows.filter((r) => r.status === 'absent').length,
    needsCall: rows.filter((r) => r.needsCall).length,
    excused: rows.filter((r) => r.status === 'excused').length,
    late: rows.filter((r) => r.status === 'late').length,
    present: rows.filter((r) => r.status === 'present').length,
    unmarked: rows.filter((r) => r.status === 'unmarked').length,
  };

  const normalizedFilter = strVal(filter).toLowerCase();
  let filtered = rows;
  if (normalizedFilter === 'unexcused' || normalizedFilter === 'absent') {
    filtered = rows.filter((r) => r.status === 'absent');
  } else if (normalizedFilter === 'excused') {
    filtered = rows.filter((r) => r.status === 'excused');
  } else if (normalizedFilter === 'late') {
    filtered = rows.filter((r) => r.status === 'late');
  } else if (normalizedFilter === 'present') {
    filtered = rows.filter((r) => r.status === 'present');
  }

  return { date: today, counts, items: filtered, allItems: rows };
}

export function registerReceptionRoutes(app: Express, deps: ReceptionRouteDeps): void {
  const jsonParser = express.json({ limit: '4mb' });

  // ============================================================================
  // 1. GET /api/reception/overview
  // ============================================================================
  app.get('/api/reception/overview', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const todayMeta = getTashkentTimeMeta();
      const today = todayMeta.tashkentDateIso;

      const [
        attendanceData,
        users,
        groups,
        enrollments,
        escalations,
        supportSlots,
        alerts,
        smsLogs,
      ] = await Promise.all([
        loadReceptionAttendanceCalls(today, 'all'),
        sbOptionalGet('users?select=user_id,display_code,full_name,role,phone,is_active'),
        sbOptionalGet(
          'groups?select=group_id,group_code,direction,level,main_teacher_id,support_teacher_id,schedule_type,lesson_start_time,lesson_end_time,room_number,is_live_now,is_active'
        ),
        sbOptionalGet(
          'group_enrollments?select=group_id,student_id,debt_amount_som,is_xavf_flagged,is_nazorat_flagged,rolling_rating_pct'
        ),
        sbOptionalGet('ceo_escalations?select=id,status,summary,urgency,created_at&order=created_at.desc&limit=50'),
        sbOptionalGet('support_slots?select=slot_id,status,slot_date,slot_time,student_id,support_teacher_name&order=slot_date.asc&limit=100'),
        sbOptionalGet('reception_alerts?select=id,is_resolved,lesson_date,student_name,group_name,attendance_status,reason&order=created_at.desc&limit=100'),
        sbOptionalGet('sms_delivery_logs?select=id,status,created_at&order=created_at.desc&limit=100'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);

      const activeStudents = users.filter(
        (u) => strVal(u.role).toLowerCase() === 'student' && u.is_active !== false
      );
      const activeTeachers = users.filter((u) => {
        const r = strVal(u.role).toLowerCase();
        return (r === 'main_teacher' || r === 'support_teacher') && u.is_active !== false;
      });
      const activeGroups = groups.filter((g) => g.is_active !== false);
      const liveGroups = activeGroups.filter((g) => boolVal(g.is_live_now, false));

      const markedTotal =
        attendanceData.counts.present +
        attendanceData.counts.late +
        attendanceData.counts.excused +
        attendanceData.counts.absent;
      const presentOrLate = attendanceData.counts.present + attendanceData.counts.late;
      const attendancePct =
        markedTotal > 0 ? Math.round((presentOrLate / markedTotal) * 100) : 100;

      const openComplaints = escalations.filter((e) => {
        const s = strVal(e.status).toLowerCase();
        return s === 'open' || s === 'in_review' || !s;
      });
      const openSupportSlots = supportSlots.filter((s) => {
        const st = strVal(s.status).toLowerCase();
        return st === 'booked' || st === 'scheduled' || st === 'pending';
      });
      const unresolvedAlerts = alerts.filter((a) => !boolVal(a.is_resolved, false));

      const enrollmentCountByGroup = new Map<string, number>();
      let riskStudentsCount = 0;
      let debtorsCount = 0;
      for (const enr of enrollments) {
        const gid = strVal(enr.group_id);
        enrollmentCountByGroup.set(gid, (enrollmentCountByGroup.get(gid) || 0) + 1);
        if (boolVal(enr.is_xavf_flagged, false)) riskStudentsCount++;
        if (numVal(enr.debt_amount_som, 0) > 0) debtorsCount++;
      }

      const urgentCalls = attendanceData.allItems
        .filter((item) => item.status === 'absent' || item.needsCall)
        .slice(0, 8);

      const liveAndUpcomingLessons = activeGroups.slice(0, 12).map((g) => {
        const mainT = userById.get(strVal(g.main_teacher_id));
        const suppT = userById.get(strVal(g.support_teacher_id));
        const groupRows = attendanceData.allItems.filter((r) => r.groupId === strVal(g.group_id));
        const markedInGroup = groupRows.filter((r) => r.status !== 'unmarked').length;
        const absentInGroup = groupRows.filter((r) => r.status === 'absent').length;
        return {
          groupId: strVal(g.group_id),
          groupCode: strVal(g.group_code),
          level: strVal(g.level || g.direction || 'General'),
          teacherId: strVal(g.main_teacher_id),
          teacherName: strVal(mainT?.full_name || 'Belgilanmagan'),
          supportTeacherName: strVal(suppT?.full_name || ''),
          roomNumber: strVal(g.room_number || '—'),
          startTime: firstNonEmpty(g.lesson_start_time, '09:00'),
          endTime: firstNonEmpty(g.lesson_end_time, '10:30'),
          scheduleLabel: scheduleLabelUz(strVal(g.schedule_type)),
          isLiveNow: boolVal(g.is_live_now, false),
          studentsCount: enrollmentCountByGroup.get(strVal(g.group_id)) || 0,
          attendanceMarked: markedInGroup > 0,
          absentCount: absentInGroup,
        };
      });

      liveAndUpcomingLessons.sort((a, b) => {
        if (a.isLiveNow !== b.isLiveNow) return a.isLiveNow ? -1 : 1;
        return a.startTime.localeCompare(b.startTime);
      });

      const todaySmsCount = smsLogs.filter((s) =>
        strVal(s.created_at).startsWith(today)
      ).length;

      return res.json({
        ok: true,
        date: today,
        weekdayUz: todayMeta.weekdayUz,
        tashkentTimeStr: todayMeta.tashkentTimeStr,
        kpis: {
          attendancePct,
          unexcusedCount: attendanceData.counts.unexcused,
          needsCallCount: attendanceData.counts.needsCall,
          excusedCount: attendanceData.counts.excused,
          liveLessonsCount: liveGroups.length,
          openTicketsCount: openComplaints.length + openSupportSlots.length,
          openComplaintsCount: openComplaints.length,
          openSupportCount: openSupportSlots.length,
          unresolvedAlertsCount: unresolvedAlerts.length,
          totalStudents: activeStudents.length,
          totalTeachers: activeTeachers.length,
          totalGroups: activeGroups.length,
          riskStudentsCount,
          debtorsCount,
          todaySmsCount,
        },
        urgentCalls,
        liveLessons: liveAndUpcomingLessons,
      });
    } catch (err: any) {
      console.error('[GET /api/reception/overview]:', err?.message || err);
      return res.status(500).json({
        ok: false,
        error: "Boshqaruv ma'lumotlarini yuklashda xatolik yuz berdi.",
      });
    }
  });

  // ============================================================================
  // 2. GET /api/reception/attendance-calls
  // ============================================================================
  app.get('/api/reception/attendance-calls', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const dateParam = strVal(req.query.date);
      const filterParam = strVal(req.query.filter || 'all');
      const data = await loadReceptionAttendanceCalls(dateParam, filterParam);
      return res.json({
        ok: true,
        date: data.date,
        counts: data.counts,
        items: data.items,
      });
    } catch (err: any) {
      console.error('[GET /api/reception/attendance-calls]:', err?.message || err);
      return res.status(500).json({
        ok: false,
        error: "Qo'ng'iroq navbatini yuklashda xatolik yuz berdi.",
      });
    }
  });

  // ============================================================================
  // 3. POST /api/reception/calls
  // ============================================================================
  app.post('/api/reception/calls', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const studentId = strVal(body.studentId || body.student_id);
      const groupId = strVal(body.groupId || body.group_id);
      const lessonDate = strVal(body.lessonDate || body.date) || getTashkentTimeMeta().tashkentDateIso;
      const rawOutcome = strVal(body.outcome || body.callOutcome || 'resolved').toLowerCase();
      const callOutcome = VALID_CALL_OUTCOMES.has(rawOutcome) ? rawOutcome : 'resolved';
      const excuseReason = strVal(body.excuseReason || body.reason);
      const notes = strVal(body.notes);
      const sendSmsFlag = boolVal(body.sendSms, false);
      const customSmsMessage = strVal(body.smsMessage);

      if (!studentId) {
        return res.status(400).json({ ok: false, error: "O'quvchi tanlanmagan." });
      }

      const [studentRows, parentRows, groupRows] = await Promise.all([
        sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=user_id,full_name,phone&limit=1`),
        sbOptionalGet(`student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}&select=*&limit=1`),
        groupId
          ? sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,group_code,main_teacher_id&limit=1`)
          : Promise.resolve([]),
      ]);

      const student = studentRows[0];
      if (!student) {
        return res.status(404).json({ ok: false, error: "O'quvchi topilmadi." });
      }
      const parent = parentRows[0] || {};
      const group = groupRows[0] || null;
      const calledPhone = firstNonEmpty(
        body.calledPhone,
        parent.father_phone,
        parent.mother_phone,
        strVal(student.phone).startsWith('no-phone:') ? '' : student.phone
      );
      const parentName = firstNonEmpty(
        body.parentName,
        parent.father_name,
        parent.mother_name,
        'Ota-ona'
      );

      let smsResult: any = null;
      if (sendSmsFlag && calledPhone) {
        const msg =
          customSmsMessage ||
          buildSmsTemplate('absence_alert', {
            studentName: strVal(student.full_name),
            groupCode: strVal(group?.group_code || ''),
            lessonDate,
            reason: excuseReason || notes,
          });
        smsResult = await sendSms({
          phone: calledPhone,
          message: msg,
          recipientUserId: studentId,
          smsType: 'absence_alert',
          sentByUserId: strVal(actor.uuid),
        });
      }

      const logId = crypto.randomUUID();
      const logIns = await sbRest<any[]>(
        'POST',
        'parent_call_logs',
        {
          id: logId,
          student_id: studentId,
          group_id: nullIfEmpty(groupId),
          lesson_date: lessonDate,
          called_by_user_id: nullIfEmpty(actor.uuid),
          called_phone: calledPhone || null,
          parent_name: parentName,
          call_outcome: callOutcome,
          excuse_reason: excuseReason || null,
          notes: notes || null,
          sms_sent: Boolean(smsResult?.ok),
        },
        'return=representation'
      );

      if (!logIns.ok) {
        const { httpStatus, message } = formatSupabaseError(logIns, "Qo'ng'iroq natijasini saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      // If outcome is 'excused', update today's lesson_student_records to excused_support
      if (callOutcome === 'excused' && groupId) {
        const scheduleId = await ensureScheduleForGroupDate(groupId, lessonDate);
        if (scheduleId) {
          const dbStatus = normalizeAttendanceForDB('excused');
          const existingRec = await sbOptionalGet(
            `lesson_student_records?schedule_id=eq.${encodeURIComponent(scheduleId)}&student_id=eq.${encodeURIComponent(studentId)}&select=record_id,schedule_id,student_id&limit=1`
          );
          const commentText = excuseReason
            ? `Reception (Sababli): ${excuseReason}`
            : 'Reception orqali sababli qilindi';
          if (existingRec.length > 0) {
            await sbRest(
              'PATCH',
              `lesson_student_records?schedule_id=eq.${encodeURIComponent(scheduleId)}&student_id=eq.${encodeURIComponent(studentId)}`,
              { attendance_status: dbStatus, teacher_comment: commentText },
              'return=minimal'
            ).catch(() => {});
          } else {
            await sbRest(
              'POST',
              'lesson_student_records',
              {
                schedule_id: scheduleId,
                student_id: studentId,
                attendance_status: dbStatus,
                teacher_comment: commentText,
              },
              'return=minimal'
            ).catch(() => {});
          }
        }
      }

      // If outcome is 'risk_dropout', flag student in group_enrollments
      if (callOutcome === 'risk_dropout' && groupId) {
        await sbRest(
          'PATCH',
          `group_enrollments?group_id=eq.${encodeURIComponent(groupId)}&student_id=eq.${encodeURIComponent(studentId)}`,
          { is_xavf_flagged: true, status_tag: 'red' },
          'return=minimal'
        ).catch(() => {});
      }

      // Resolve any open reception_alerts for this student on lessonDate
      if (callOutcome !== 'no_answer') {
        await sbRest(
          'PATCH',
          `reception_alerts?student_id=eq.${encodeURIComponent(studentId)}&lesson_date=eq.${encodeURIComponent(lessonDate)}`,
          { is_resolved: true, resolved_at: new Date().toISOString() },
          'return=minimal'
        ).catch(() => {});
      }

      // Notify main teacher via WS + in-app notification
      if (group?.main_teacher_id) {
        const outcomeLabels: Record<string, string> = {
          excused: 'Sababli deb tasdiqlandi',
          warned: 'Ota-ona ogohlantirildi',
          no_answer: "Qo'ng'iroqqa javob berilmadi",
          will_attend_next: 'Keyingi darsga keladi',
          risk_dropout: 'Ketib qolish xavfi aniqlandi',
          resolved: 'Holat hal qilindi',
        };
        await notifyUserInApp({
          userId: strVal(group.main_teacher_id),
          groupId,
          type: 'reception_call',
          title: `Reception: ${strVal(student.full_name)}`,
          body: `${outcomeLabels[callOutcome] || callOutcome}${excuseReason ? ` — ${excuseReason}` : ''}`,
          actionUrl: '/app/journal',
        });
      }

      broadcastWsEvent('reception:call_logged', {
        id: logId,
        studentId,
        groupId,
        lessonDate,
        outcome: callOutcome,
      });

      return res.json({
        ok: true,
        callLog: logIns.data?.[0] || { id: logId, call_outcome: callOutcome },
        sms: smsResult,
        message: "Qo'ng'iroq natijasi saqlandi.",
      });
    } catch (err: any) {
      console.error('[POST /api/reception/calls]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Qo'ng'iroqni qayd etishda xatolik yuz berdi." });
    }
  });

  // ============================================================================
  // 4. GET /api/reception/students
  // ============================================================================
  app.get('/api/reception/students', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const statusFilter = strVal(req.query.status || 'all').toLowerCase();
      const groupFilter = strVal(req.query.groupId || '');
      const q = strVal(req.query.q || '').toLowerCase();

      const [users, groups, enrollments, parents] = await Promise.all([
        sbOptionalGet('users?select=user_id,display_code,full_name,role,phone,email,branch_name,is_active,created_at&order=created_at.desc'),
        sbOptionalGet('groups?select=group_id,group_code,direction,level,main_teacher_id,support_teacher_id,monthly_price_som,is_active'),
        sbOptionalGet('group_enrollments?select=group_id,student_id,status_tag,rolling_rating_pct,payment_status,paid_until_date,debt_amount_som,is_xavf_flagged,is_nazorat_flagged,main_weak_topic'),
        sbOptionalGet('student_parent_contacts?select=*'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);
      const groupById = new Map<string, any>();
      for (const g of groups) groupById.set(strVal(g.group_id), g);
      const parentByStudent = new Map<string, any>();
      for (const p of parents) parentByStudent.set(strVal(p.student_id), p);

      const enrByStudent = new Map<string, any[]>();
      for (const e of enrollments) {
        const sid = strVal(e.student_id);
        const list = enrByStudent.get(sid) || [];
        list.push(e);
        enrByStudent.set(sid, list);
      }

      const studentUsers = users.filter((u) => strVal(u.role).toLowerCase() === 'student');
      const items = studentUsers.map((u) => {
        const sid = strVal(u.user_id);
        const studentEnrs = enrByStudent.get(sid) || [];
        const primaryEnr = studentEnrs[0] || null;
        const primaryGroup = primaryEnr ? groupById.get(strVal(primaryEnr.group_id)) : null;
        const mainTeacher = primaryGroup ? userById.get(strVal(primaryGroup.main_teacher_id)) : null;
        const parent = parentByStudent.get(sid) || {};
        const statusInfo = isStudentActiveStatus(primaryEnr);

        return {
          id: sid,
          displayCode: strVal(u.display_code || sid.slice(0, 8)),
          fullName: strVal(u.full_name || "O'quvchi"),
          phone: strVal(u.phone).startsWith('no-phone:') ? '' : strVal(u.phone),
          branchName: strVal(u.branch_name || 'Asosiy filial'),
          isActive: u.is_active !== false,
          createdAt: strVal(u.created_at),
          groupId: strVal(primaryGroup?.group_id || ''),
          groupCode: strVal(primaryGroup?.group_code || 'Guruhsiz'),
          groupLevel: strVal(primaryGroup?.level || primaryGroup?.direction || ''),
          teacherId: strVal(primaryGroup?.main_teacher_id || ''),
          teacherName: strVal(mainTeacher?.full_name || '—'),
          allGroupIds: studentEnrs.map((e) => strVal(e.group_id)),
          ratingPct: numVal(primaryEnr?.rolling_rating_pct, 0),
          debtAmountSom: numVal(primaryEnr?.debt_amount_som, 0),
          paymentStatus: strVal(primaryEnr?.payment_status || 'paid'),
          paidUntilDate: strVal(primaryEnr?.paid_until_date || ''),
          weakTopic: strVal(primaryEnr?.main_weak_topic || ''),
          statusCategory: statusInfo.category,
          statusLabel: statusInfo.label,
          parent: {
            fatherName: strVal(parent.father_name),
            fatherPhone: strVal(parent.father_phone),
            motherName: strVal(parent.mother_name),
            motherPhone: strVal(parent.mother_phone),
            primaryRelation: strVal(parent.primary_parent_relation || 'father'),
            telegram: strVal(parent.parent_telegram),
          },
        };
      });

      const counts = {
        all: items.length,
        excellent: items.filter((i) => i.statusCategory === 'excellent').length,
        nazorat: items.filter((i) => i.statusCategory === 'nazorat').length,
        risk: items.filter((i) => i.statusCategory === 'risk').length,
        debtor: items.filter((i) => i.debtAmountSom > 0 || i.statusCategory === 'debtor').length,
      };

      const filtered = items.filter((item) => {
        if (groupFilter && !item.allGroupIds.includes(groupFilter)) return false;
        if (statusFilter === 'excellent' && item.statusCategory !== 'excellent') return false;
        if (statusFilter === 'nazorat' && item.statusCategory !== 'nazorat') return false;
        if (statusFilter === 'risk' && item.statusCategory !== 'risk') return false;
        if (statusFilter === 'debtor' && item.debtAmountSom <= 0 && item.statusCategory !== 'debtor') return false;
        if (q) {
          const hay = [
            item.displayCode,
            item.fullName,
            item.phone,
            item.groupCode,
            item.teacherName,
            item.parent.fatherName,
            item.parent.fatherPhone,
            item.parent.motherName,
            item.parent.motherPhone,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      return res.json({
        ok: true,
        counts,
        items: filtered,
      });
    } catch (err: any) {
      console.error('[GET /api/reception/students]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "O'quvchilar ro'yxatini yuklashda xatolik." });
    }
  });

  // ============================================================================
  // 5. POST /api/reception/students
  // ============================================================================
  app.post('/api/reception/students', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const fullName = firstNonEmpty(body.fullName, body.name);
      if (fullName.length < 2) {
        return res.status(400).json({ ok: false, error: "O'quvchining to'liq ismini kiriting." });
      }

      const rawStudentPhone = strVal(body.phone || body.studentPhone);
      const normalizedStudentPhone = normalizeUzPhone(rawStudentPhone) || rawStudentPhone;
      const fatherName = strVal(body.fatherName || body.parentName);
      const fatherPhone = normalizeUzPhone(body.fatherPhone || body.parentPhone) || strVal(body.fatherPhone || body.parentPhone);
      const motherName = strVal(body.motherName);
      const motherPhone = normalizeUzPhone(body.motherPhone) || strVal(body.motherPhone);
      const parentTelegram = strVal(body.parentTelegram || body.telegram);
      const groupId = strVal(body.groupId);
      const branchName = firstNonEmpty(body.branchName, actor.branch, 'Asosiy filial');
      const sendSmsFlag = body.sendSms !== false;
      const customPassword = strVal(body.password);

      const studentCode = await nextCodeForRole('student');
      const plainPassword = customPassword.length >= 6 ? customPassword : generateStrongTempPassword('Blue');
      const passwordHash = await hashPasswordBcrypt(plainPassword);
      const studentId = crypto.randomUUID();

      const dbPhone = normalizedStudentPhone || `no-phone:${studentCode}`;
      const userIns = await sbRest<any[]>(
        'POST',
        'users',
        {
          user_id: studentId,
          display_code: studentCode,
          full_name: fullName,
          role: 'student',
          phone: dbPhone,
          branch_name: branchName,
          password_hash: passwordHash,
          is_active: true,
          ui_theme_mode: 'light',
          ui_language: 'uz',
        },
        'return=representation'
      );

      if (!userIns.ok) {
        const { httpStatus, message } = formatSupabaseError(userIns, "O'quvchi yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      // Save parent contacts
      if (fatherName || fatherPhone || motherName || motherPhone || parentTelegram) {
        await sbRest(
          'POST',
          'student_parent_contacts',
          {
            student_id: studentId,
            father_name: fatherName || null,
            father_phone: fatherPhone || null,
            mother_name: motherName || null,
            mother_phone: motherPhone || null,
            primary_parent_relation: fatherPhone ? 'father' : motherPhone ? 'mother' : 'father',
            parent_telegram: parentTelegram || null,
          },
          'return=minimal'
        ).catch(() => {});
      }

      // Enroll in group if selected
      let groupCode = '';
      if (groupId && isUUID(groupId)) {
        const grpRows = await sbOptionalGet(
          `groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,group_code,main_teacher_id,monthly_price_som&limit=1`
        );
        const grp = grpRows[0];
        if (grp) {
          groupCode = strVal(grp.group_code);
          await sbRest(
            'POST',
            'group_enrollments',
            {
              group_id: groupId,
              student_id: studentId,
              status_tag: 'active',
              rolling_rating_pct: 80,
              payment_status: 'paid',
              debt_amount_som: 0,
              is_xavf_flagged: false,
              is_nazorat_flagged: false,
            },
            'return=minimal'
          ).catch(() => {});

          if (grp.main_teacher_id) {
            await notifyUserInApp({
              userId: strVal(grp.main_teacher_id),
              groupId,
              type: 'student_enrolled',
              title: `Yangi o'quvchi: ${fullName}`,
              body: `${groupCode} guruhiga Reception tomonidan qo'shildi (${studentCode}).`,
              actionUrl: '/app/students',
            });
          }
        }
      }

      // Send credentials SMS to student and/or parent
      const smsTargets = new Set<string>();
      if (sendSmsFlag) {
        if (normalizedStudentPhone && !normalizedStudentPhone.startsWith('no-phone:')) {
          smsTargets.add(normalizedStudentPhone);
        }
        if (fatherPhone) smsTargets.add(fatherPhone);
        else if (motherPhone) smsTargets.add(motherPhone);
      }

      const smsDeliveries: any[] = [];
      for (const phone of smsTargets) {
        const smsText = buildSmsTemplate('student_credentials', {
          fullName,
          displayCode: studentCode,
          password: plainPassword,
          groupCode,
        });
        const smsRes = await sendSms({
          phone,
          message: smsText,
          recipientUserId: studentId,
          smsType: 'credentials',
          sentByUserId: strVal(actor.uuid),
        });
        smsDeliveries.push(smsRes);
      }

      return res.json({
        ok: true,
        student: {
          id: studentId,
          displayCode: studentCode,
          fullName,
          phone: normalizedStudentPhone,
          groupId,
          groupCode,
        },
        credentials: {
          displayCode: studentCode,
          password: plainPassword,
          loginPath: '/login/student',
        },
        sms: smsDeliveries[0] || null,
        smsDeliveries,
        message: `O'quvchi yaratildi (${studentCode}).`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/students]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "O'quvchi yaratishda xatolik yuz berdi." });
    }
  });

  // ============================================================================
  // 6. PATCH /api/reception/students/:id
  // ============================================================================
  app.patch('/api/reception/students/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const studentId = strVal(req.params.id);
      if (!studentId) return res.status(400).json({ ok: false, error: "O'quvchi ID kerak." });

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const userPatch: Record<string, any> = {};
      if (body.fullName !== undefined || body.name !== undefined) {
        userPatch.full_name = firstNonEmpty(body.fullName, body.name);
      }
      if (body.phone !== undefined) {
        const p = normalizeUzPhone(body.phone) || strVal(body.phone);
        if (p) userPatch.phone = p;
      }
      if (body.isActive !== undefined) {
        userPatch.is_active = Boolean(body.isActive);
      }
      if (body.branchName !== undefined) {
        userPatch.branch_name = strVal(body.branchName);
      }

      if (Object.keys(userPatch).length > 0) {
        const upd = await sbRest(
          'PATCH',
          `users?user_id=eq.${encodeURIComponent(studentId)}`,
          userPatch,
          'return=minimal'
        );
        if (!upd.ok) {
          const { httpStatus, message } = formatSupabaseError(upd, "O'quvchi ma'lumotlarini yangilab bo'lmadi");
          return res.status(httpStatus).json({ ok: false, error: message });
        }
      }

      // Upsert parent contact info if provided
      const hasParentFields =
        body.fatherName !== undefined ||
        body.fatherPhone !== undefined ||
        body.motherName !== undefined ||
        body.motherPhone !== undefined ||
        body.parentTelegram !== undefined;

      if (hasParentFields) {
        const existingParent = await sbOptionalGet(
          `student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}&select=student_id&limit=1`
        );
        const parentPayload: Record<string, any> = {};
        if (body.fatherName !== undefined) parentPayload.father_name = nullIfEmpty(body.fatherName);
        if (body.fatherPhone !== undefined) {
          parentPayload.father_phone = nullIfEmpty(normalizeUzPhone(body.fatherPhone) || body.fatherPhone);
        }
        if (body.motherName !== undefined) parentPayload.mother_name = nullIfEmpty(body.motherName);
        if (body.motherPhone !== undefined) {
          parentPayload.mother_phone = nullIfEmpty(normalizeUzPhone(body.motherPhone) || body.motherPhone);
        }
        if (body.parentTelegram !== undefined) {
          parentPayload.parent_telegram = nullIfEmpty(body.parentTelegram);
        }

        if (existingParent.length > 0) {
          await sbRest(
            'PATCH',
            `student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}`,
            parentPayload,
            'return=minimal'
          ).catch(() => {});
        } else {
          await sbRest(
            'POST',
            'student_parent_contacts',
            { student_id: studentId, ...parentPayload },
            'return=minimal'
          ).catch(() => {});
        }
      }

      return res.json({ ok: true, message: "O'quvchi ma'lumotlari yangilandi." });
    } catch (err: any) {
      console.error('[PATCH /api/reception/students/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Ma'lumotlarni yangilashda xatolik." });
    }
  });

  // ============================================================================
  // 7. POST /api/reception/students/:id/transfer
  // ============================================================================
  app.post('/api/reception/students/:id/transfer', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const studentId = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const fromGroupId = strVal(body.fromGroupId);
      const toGroupId = strVal(body.toGroupId);
      const reason = strVal(body.reason || "Reception orqali guruh almashtirildi");

      if (!studentId || !toGroupId) {
        return res.status(400).json({ ok: false, error: "Yangi guruhni tanlang." });
      }
      if (fromGroupId && fromGroupId === toGroupId) {
        return res.status(400).json({ ok: false, error: "O'quvchi allaqachon shu guruhda." });
      }

      const [studentRows, toGrpRows, fromGrpRows] = await Promise.all([
        sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=user_id,full_name&limit=1`),
        sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(toGroupId)}&select=group_id,group_code,main_teacher_id&limit=1`),
        fromGroupId
          ? sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(fromGroupId)}&select=group_id,group_code,main_teacher_id&limit=1`)
          : Promise.resolve([]),
      ]);

      const student = studentRows[0];
      const toGroup = toGrpRows[0];
      const fromGroup = fromGrpRows[0] || null;
      if (!student || !toGroup) {
        return res.status(404).json({ ok: false, error: "O'quvchi yoki yangi guruh topilmadi." });
      }

      if (fromGroupId) {
        await sbRest(
          'DELETE',
          `group_enrollments?group_id=eq.${encodeURIComponent(fromGroupId)}&student_id=eq.${encodeURIComponent(studentId)}`,
          undefined,
          'return=minimal'
        ).catch(() => {});
      }

      const existingTarget = await sbOptionalGet(
        `group_enrollments?group_id=eq.${encodeURIComponent(toGroupId)}&student_id=eq.${encodeURIComponent(studentId)}&select=group_id&limit=1`
      );
      if (existingTarget.length === 0) {
        await sbRest(
          'POST',
          'group_enrollments',
          {
            group_id: toGroupId,
            student_id: studentId,
            status_tag: 'active',
            rolling_rating_pct: 80,
            payment_status: 'paid',
            debt_amount_som: 0,
          },
          'return=minimal'
        );
      }

      await sbRest(
        'POST',
        'student_group_transfers',
        {
          id: crypto.randomUUID(),
          student_id: studentId,
          from_group_id: nullIfEmpty(fromGroupId),
          to_group_id: toGroupId,
          transferred_by_user_id: nullIfEmpty(actor.uuid),
          reason,
        },
        'return=minimal'
      ).catch(() => {});

      const studentName = strVal(student.full_name);
      if (fromGroup?.main_teacher_id) {
        await notifyUserInApp({
          userId: strVal(fromGroup.main_teacher_id),
          groupId: fromGroupId,
          type: 'group_transfer',
          title: `Guruhdan o'tkazildi: ${studentName}`,
          body: `${strVal(fromGroup.group_code)} -> ${strVal(toGroup.group_code)}. Sabab: ${reason}`,
          actionUrl: '/app/students',
        });
      }
      if (toGroup?.main_teacher_id) {
        await notifyUserInApp({
          userId: strVal(toGroup.main_teacher_id),
          groupId: toGroupId,
          type: 'group_transfer',
          title: `Yangi o'quvchi keldi: ${studentName}`,
          body: `${fromGroup ? `${strVal(fromGroup.group_code)} guruhidan ` : ''}${strVal(toGroup.group_code)} guruhiga o'tkazildi.`,
          actionUrl: '/app/students',
        });
      }

      return res.json({
        ok: true,
        message: `${studentName} ${strVal(toGroup.group_code)} guruhiga o'tkazildi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/students/:id/transfer]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruhga o'tkazishda xatolik yuz berdi." });
    }
  });

  // ============================================================================
  // 8. POST /api/reception/users/:id/resend-credentials
  // ============================================================================
  app.post('/api/reception/users/:id/resend-credentials', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const targetUserId = strVal(req.params.id);
      const uRows = await sbOptionalGet(
        `users?user_id=eq.${encodeURIComponent(targetUserId)}&select=user_id,display_code,full_name,role,phone&limit=1`
      );
      const target = uRows[0];
      if (!target) {
        return res.status(404).json({ ok: false, error: 'Foydalanuvchi topilmadi.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const newPassword = generateStrongTempPassword('Blue');
      const passwordHash = await hashPasswordBcrypt(newPassword);

      const upd = await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(targetUserId)}`,
        { password_hash: passwordHash },
        'return=minimal'
      );
      if (!upd.ok) {
        return res.status(500).json({ ok: false, error: "Parolni yangilab bo'lmadi." });
      }

      let phone = normalizeUzPhone(body.phone || target.phone);
      if (!phone && strVal(target.role).toLowerCase() === 'student') {
        const pRows = await sbOptionalGet(
          `student_parent_contacts?student_id=eq.${encodeURIComponent(targetUserId)}&select=father_phone,mother_phone&limit=1`
        );
        phone = normalizeUzPhone(pRows[0]?.father_phone || pRows[0]?.mother_phone);
      }

      const role = strVal(target.role).toLowerCase();
      const smsText = buildSmsTemplate(
        role === 'student' ? 'student_credentials' : 'teacher_credentials',
        {
          fullName: strVal(target.full_name),
          displayCode: strVal(target.display_code),
          password: newPassword,
          roleLabel: role === 'support_teacher' ? 'Support ustoz' : "O'qituvchi",
        }
      );

      let smsResult: any = null;
      if (phone) {
        smsResult = await sendSms({
          phone,
          message: smsText,
          recipientUserId: targetUserId,
          smsType: 'password_reset',
          sentByUserId: strVal(actor.uuid),
        });
      }

      return res.json({
        ok: true,
        credentials: {
          displayCode: strVal(target.display_code),
          password: newPassword,
          loginPath: role === 'student' ? '/login/student' : '/login/staff',
        },
        sms: smsResult,
        message: phone
          ? `Yangi parol yaratildi va ${phone} raqamiga SMS yuborildi.`
          : 'Yangi parol yaratildi (telefon raqami kiritilmagan).',
      });
    } catch (err: any) {
      console.error('[POST /api/reception/users/:id/resend-credentials]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Parolni qayta yuborishda xatolik." });
    }
  });

  // ============================================================================
  // 9. GET / POST / PATCH /api/reception/teachers
  // ============================================================================
  app.get('/api/reception/teachers', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const [users, groups, enrollments, escalations, supportSlots] = await Promise.all([
        sbOptionalGet('users?select=user_id,display_code,full_name,role,phone,email,branch_name,is_active,created_at&order=created_at.asc'),
        sbOptionalGet('groups?select=group_id,group_code,direction,level,main_teacher_id,support_teacher_id,schedule_type,lesson_start_time,lesson_end_time,room_number,is_live_now,is_active'),
        sbOptionalGet('group_enrollments?select=group_id,student_id,rolling_rating_pct,is_xavf_flagged,is_nazorat_flagged,debt_amount_som'),
        sbOptionalGet('ceo_escalations?select=id,reported_by_user_id,group_id,status'),
        sbOptionalGet('support_slots?select=slot_id,support_teacher_id,status'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);

      const teachers = users.filter((u) => {
        const r = strVal(u.role).toLowerCase();
        return r === 'main_teacher' || r === 'support_teacher';
      });

      const items = teachers.map((t) => {
        const tid = strVal(t.user_id);
        const role = strVal(t.role).toLowerCase();
        const teacherGroups = groups.filter(
          (g) =>
            g.is_active !== false &&
            (strVal(g.main_teacher_id) === tid || strVal(g.support_teacher_id) === tid)
        );
        const groupIdSet = new Set(teacherGroups.map((g) => strVal(g.group_id)));
        const teacherEnrollments = enrollments.filter((e) => groupIdSet.has(strVal(e.group_id)));

        const studentIds = new Set<string>();
        let strongCount = 0;
        let riskCount = 0;
        let ratingSum = 0;
        let ratingCount = 0;

        const studentsDetail = teacherEnrollments.map((e) => {
          const sid = strVal(e.student_id);
          studentIds.add(sid);
          const rating = numVal(e.rolling_rating_pct, 0);
          if (rating > 0) {
            ratingSum += rating;
            ratingCount++;
          }
          if (boolVal(e.is_xavf_flagged, false)) riskCount++;
          else if (rating >= 75) strongCount++;
          const stu = userById.get(sid);
          const grp = teacherGroups.find((g) => strVal(g.group_id) === strVal(e.group_id));
          return {
            id: sid,
            displayCode: strVal(stu?.display_code || ''),
            fullName: strVal(stu?.full_name || "O'quvchi"),
            groupCode: strVal(grp?.group_code || ''),
            ratingPct: rating,
            isRisk: boolVal(e.is_xavf_flagged, false),
          };
        });

        const complaintsCount = escalations.filter(
          (e) => groupIdSet.has(strVal(e.group_id)) || strVal(e.reported_by_user_id) === tid
        ).length;
        const completedSupportCount = supportSlots.filter(
          (s) => strVal(s.support_teacher_id) === tid && strVal(s.status).toLowerCase() === 'completed'
        ).length;

        const disciplinePct =
          ratingCount > 0 ? Math.min(100, Math.round(ratingSum / ratingCount)) : teacherGroups.length > 0 ? 92 : 100;

        return {
          id: tid,
          displayCode: strVal(t.display_code || tid.slice(0, 8)),
          fullName: strVal(t.full_name || "O'qituvchi"),
          role,
          roleLabel: role === 'support_teacher' ? 'Support ustoz' : 'Asosiy ustoz',
          phone: strVal(t.phone),
          email: strVal(t.email),
          branchName: strVal(t.branch_name || 'Asosiy filial'),
          isActive: t.is_active !== false,
          groupsCount: teacherGroups.length,
          studentsCount: studentIds.size,
          strongStudentsCount: strongCount,
          riskStudentsCount: riskCount,
          disciplinePct,
          complaintsCount,
          completedSupportCount,
          isLiveNow: teacherGroups.some((g) => boolVal(g.is_live_now, false)),
          groups: teacherGroups.map((g) => ({
            id: strVal(g.group_id),
            groupCode: strVal(g.group_code),
            level: strVal(g.level || g.direction || ''),
            scheduleLabel: scheduleLabelUz(strVal(g.schedule_type)),
            startTime: firstNonEmpty(g.lesson_start_time, '09:00'),
            endTime: firstNonEmpty(g.lesson_end_time, '10:30'),
            roomNumber: strVal(g.room_number || '—'),
            isLiveNow: boolVal(g.is_live_now, false),
          })),
          students: studentsDetail.slice(0, 60),
        };
      });

      return res.json({ ok: true, items });
    } catch (err: any) {
      console.error('[GET /api/reception/teachers]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Ustozlar ro'yxatini yuklashda xatolik." });
    }
  });

  app.post('/api/reception/teachers', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const fullName = firstNonEmpty(body.fullName, body.name);
      const rawPhone = strVal(body.phone);
      const phone = normalizeUzPhone(rawPhone) || rawPhone;
      const rawRole = strVal(body.role || 'main_teacher').toLowerCase();
      const dbRole = rawRole === 'support_teacher' || rawRole === 'support' ? 'support_teacher' : 'main_teacher';
      const branchName = firstNonEmpty(body.branchName, actor.branch, 'Asosiy filial');
      const email = strVal(body.email).toLowerCase();
      const sendSmsFlag = body.sendSms !== false;

      if (fullName.length < 3) {
        return res.status(400).json({ ok: false, error: "Ustozning to'liq ismini kiriting." });
      }
      if (digitsOnly(phone).length < 9) {
        return res.status(400).json({ ok: false, error: "To'g'ri telefon raqamini kiriting." });
      }

      const displayCode = await nextCodeForRole(dbRole);
      const plainPassword =
        strVal(body.password).length >= 6 ? strVal(body.password) : generateStrongTempPassword('Blue');
      const passwordHash = await hashPasswordBcrypt(plainPassword);
      const teacherId = crypto.randomUUID();

      const payload: Record<string, any> = {
        user_id: teacherId,
        display_code: displayCode,
        full_name: fullName,
        role: dbRole,
        phone,
        branch_name: branchName,
        password_hash: passwordHash,
        is_active: true,
        ui_theme_mode: 'light',
        ui_language: 'uz',
      };
      if (email) payload.email = email;

      const ins = await sbRest<any[]>('POST', 'users', payload, 'return=representation');
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Ustoz kabinetini yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      let smsResult: any = null;
      if (sendSmsFlag && phone) {
        const smsText = buildSmsTemplate('teacher_credentials', {
          fullName,
          displayCode,
          password: plainPassword,
          roleLabel: dbRole === 'support_teacher' ? 'Support ustoz' : 'Asosiy ustoz',
        });
        smsResult = await sendSms({
          phone,
          message: smsText,
          recipientUserId: teacherId,
          smsType: 'credentials',
          sentByUserId: strVal(actor.uuid),
        });
      }

      return res.json({
        ok: true,
        teacher: {
          id: teacherId,
          displayCode,
          fullName,
          role: dbRole,
          phone,
          branchName,
        },
        credentials: {
          displayCode,
          password: plainPassword,
          loginPath: '/login/staff',
        },
        sms: smsResult,
        message: `${fullName} kabineti yaratildi (${displayCode}).`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/teachers]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Ustoz yaratishda xatolik yuz berdi." });
    }
  });

  app.patch('/api/reception/teachers/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const teacherId = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch: Record<string, any> = {};
      if (body.fullName !== undefined || body.name !== undefined) {
        patch.full_name = firstNonEmpty(body.fullName, body.name);
      }
      if (body.phone !== undefined) {
        patch.phone = normalizeUzPhone(body.phone) || strVal(body.phone);
      }
      if (body.role !== undefined) {
        const r = strVal(body.role).toLowerCase();
        if (r === 'main_teacher' || r === 'support_teacher') patch.role = r;
      }
      if (body.branchName !== undefined) patch.branch_name = strVal(body.branchName);
      if (body.isActive !== undefined) patch.is_active = Boolean(body.isActive);

      const upd = await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(teacherId)}`,
        patch,
        'return=minimal'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Ustoz ma'lumotlarini yangilab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      return res.json({ ok: true, message: "Ustoz ma'lumotlari yangilandi." });
    } catch (err: any) {
      console.error('[PATCH /api/reception/teachers/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Ustozni yangilashda xatolik." });
    }
  });

  // ============================================================================
  // 10. GET / POST / PATCH /api/reception/groups
  // ============================================================================
  app.get('/api/reception/groups', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const [groups, users, enrollments] = await Promise.all([
        sbOptionalGet('groups?select=*&order=created_at.desc'),
        sbOptionalGet('users?select=user_id,full_name,display_code,role,is_active'),
        sbOptionalGet('group_enrollments?select=group_id,student_id'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);

      const countByGroup = new Map<string, number>();
      for (const e of enrollments) {
        const gid = strVal(e.group_id);
        countByGroup.set(gid, (countByGroup.get(gid) || 0) + 1);
      }

      const items = groups.map((g) => {
        const gid = strVal(g.group_id);
        const mainT = userById.get(strVal(g.main_teacher_id));
        const suppT = userById.get(strVal(g.support_teacher_id));
        return {
          id: gid,
          groupCode: strVal(g.group_code),
          direction: strVal(g.direction || 'General English'),
          level: strVal(g.level || 'Beginner'),
          mainTeacherId: strVal(g.main_teacher_id || ''),
          mainTeacherName: strVal(mainT?.full_name || 'Belgilanmagan'),
          supportTeacherId: strVal(g.support_teacher_id || ''),
          supportTeacherName: strVal(suppT?.full_name || 'Belgilanmagan'),
          scheduleType: strVal(g.schedule_type || 'odd'),
          scheduleLabel: scheduleLabelUz(strVal(g.schedule_type || 'odd')),
          lessonStartTime: firstNonEmpty(g.lesson_start_time, '09:00'),
          lessonEndTime: firstNonEmpty(g.lesson_end_time, '10:30'),
          roomNumber: strVal(g.room_number || ''),
          monthlyPriceSom: numVal(g.monthly_price_som, 0),
          startDate: strVal(g.start_date || ''),
          isLiveNow: boolVal(g.is_live_now, false),
          isActive: g.is_active !== false,
          studentsCount: countByGroup.get(gid) || 0,
        };
      });

      return res.json({ ok: true, items });
    } catch (err: any) {
      console.error('[GET /api/reception/groups]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruhlarni yuklashda xatolik." });
    }
  });

  app.post('/api/reception/groups', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const groupCode = firstNonEmpty(body.groupCode, body.code, body.name).toUpperCase();
      if (groupCode.length < 2) {
        return res.status(400).json({ ok: false, error: 'Guruh kodini kiriting (masalan: ENG-804).' });
      }

      const scheduleType = normalizeScheduleEnum(body.scheduleType || body.schedule);
      const groupId = crypto.randomUUID();
      const payload: Record<string, any> = {
        group_id: groupId,
        group_code: groupCode,
        direction: firstNonEmpty(body.direction, 'General English'),
        level: firstNonEmpty(body.level, 'Elementary'),
        main_teacher_id: nullIfEmpty(body.mainTeacherId),
        support_teacher_id: nullIfEmpty(body.supportTeacherId),
        schedule_type: scheduleType,
        lesson_start_time: firstNonEmpty(body.lessonStartTime, body.startTime, '09:00'),
        lesson_end_time: firstNonEmpty(body.lessonEndTime, body.endTime, scheduleType === 'daily' ? '10:00' : '10:30'),
        lesson_duration_min: scheduleType === 'daily' ? 60 : 90,
        room_number: firstNonEmpty(body.roomNumber, body.room, '101'),
        monthly_price_som: numVal(body.monthlyPriceSom, 550000),
        start_date: nullIfEmpty(body.startDate) || getTashkentTimeMeta().tashkentDateIso,
        is_active: body.isActive !== false,
        is_live_now: false,
      };

      const ins = await sbRest<any[]>('POST', 'groups', payload, 'return=representation');
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Yangi guruh yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      if (payload.main_teacher_id) {
        await notifyUserInApp({
          userId: payload.main_teacher_id,
          groupId,
          type: 'group_assigned',
          title: `Yangi guruh biriktirildi: ${groupCode}`,
          body: `${payload.level} · ${scheduleLabelUz(scheduleType)} (${payload.lesson_start_time})`,
          actionUrl: '/app/groups',
        });
      }

      return res.json({
        ok: true,
        group: ins.data?.[0] || payload,
        message: `${groupCode} guruhi yaratildi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/groups]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruh yaratishda xatolik." });
    }
  });

  app.patch('/api/reception/groups/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const groupId = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch: Record<string, any> = {};

      if (body.groupCode !== undefined) patch.group_code = strVal(body.groupCode).toUpperCase();
      if (body.direction !== undefined) patch.direction = strVal(body.direction);
      if (body.level !== undefined) patch.level = strVal(body.level);
      if (body.mainTeacherId !== undefined) patch.main_teacher_id = nullIfEmpty(body.mainTeacherId);
      if (body.supportTeacherId !== undefined) patch.support_teacher_id = nullIfEmpty(body.supportTeacherId);
      if (body.scheduleType !== undefined) {
        const st = normalizeScheduleEnum(body.scheduleType);
        patch.schedule_type = st;
        patch.lesson_duration_min = st === 'daily' ? 60 : 90;
      }
      if (body.lessonStartTime !== undefined) patch.lesson_start_time = strVal(body.lessonStartTime);
      if (body.lessonEndTime !== undefined) patch.lesson_end_time = strVal(body.lessonEndTime);
      if (body.roomNumber !== undefined) patch.room_number = strVal(body.roomNumber);
      if (body.monthlyPriceSom !== undefined) patch.monthly_price_som = numVal(body.monthlyPriceSom, 0);
      if (body.startDate !== undefined) patch.start_date = nullIfEmpty(body.startDate);
      if (body.isActive !== undefined) patch.is_active = Boolean(body.isActive);

      const upd = await sbRest(
        'PATCH',
        `groups?group_id=eq.${encodeURIComponent(groupId)}`,
        patch,
        'return=minimal'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Guruh sozlamalarini saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      return res.json({ ok: true, message: 'Guruh sozlamalari yangilandi.' });
    } catch (err: any) {
      console.error('[PATCH /api/reception/groups/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Guruhni yangilashda xatolik.' });
    }
  });

  // ============================================================================
  // 11. GET /api/reception/complaints-and-support, PATCH /complaints/:id, POST/PATCH /support-slots
  // ============================================================================
  app.get('/api/reception/complaints-and-support', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const [escalations, supportSlots, users, groups, parents] = await Promise.all([
        sbOptionalGet('ceo_escalations?select=*&order=created_at.desc&limit=120'),
        sbOptionalGet('support_slots?select=*&order=slot_date.desc,slot_time.asc&limit=150'),
        sbOptionalGet('users?select=user_id,display_code,full_name,role,phone'),
        sbOptionalGet('groups?select=group_id,group_code'),
        sbOptionalGet('student_parent_contacts?select=student_id,father_name,father_phone,mother_name,mother_phone'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);
      const groupById = new Map<string, any>();
      for (const g of groups) groupById.set(strVal(g.group_id), g);
      const parentByStudent = new Map<string, any>();
      for (const p of parents) parentByStudent.set(strVal(p.student_id), p);

      const complaints = escalations.map((e) => {
        const sid = strVal(e.student_id);
        const student = userById.get(sid);
        const reporter = userById.get(strVal(e.reported_by_user_id));
        const grp = groupById.get(strVal(e.group_id));
        const parent = parentByStudent.get(sid) || {};
        return {
          id: strVal(e.id),
          studentId: sid,
          studentName: strVal(student?.full_name || 'Umumiy murojaat'),
          studentCode: strVal(student?.display_code || ''),
          groupId: strVal(e.group_id),
          groupCode: strVal(grp?.group_code || '—'),
          teacherId: strVal(e.reported_by_user_id),
          teacherName: strVal(reporter?.full_name || "O'qituvchi"),
          parentPhone: firstNonEmpty(parent.father_phone, parent.mother_phone, strVal(student?.phone)),
          parentName: firstNonEmpty(parent.father_name, parent.mother_name, 'Ota-ona'),
          category: strVal(e.category || 'general'),
          urgency: strVal(e.urgency || 'normal'),
          summary: strVal(e.summary || 'Shikoyat'),
          details: strVal(e.details || ''),
          status: strVal(e.status || 'open'),
          createdAt: strVal(e.created_at),
          resolvedAt: strVal(e.resolved_at),
        };
      });

      const slots = supportSlots.map((s) => {
        const sid = strVal(s.student_id);
        const student = userById.get(sid);
        const suppT = userById.get(strVal(s.support_teacher_id));
        const grp = groupById.get(strVal(s.group_id));
        return {
          id: strVal(s.slot_id || s.id),
          studentId: sid,
          studentName: strVal(student?.full_name || "O'quvchi"),
          studentCode: strVal(student?.display_code || ''),
          groupId: strVal(s.group_id),
          groupCode: strVal(grp?.group_code || '—'),
          supportTeacherId: strVal(s.support_teacher_id),
          supportTeacherName: firstNonEmpty(suppT?.full_name, s.support_teacher_name, 'Support ustoz'),
          slotDate: strVal(s.slot_date),
          slotTime: strVal(s.slot_time),
          roomNumber: strVal(s.room_number || 'Support xonasi'),
          weakTopic: strVal(s.weak_topic || ''),
          status: strVal(s.status || 'booked'),
          outcomeNotes: strVal(s.outcome_notes || ''),
          masteryAfterPct: s.mastery_after_pct != null ? numVal(s.mastery_after_pct, 0) : null,
          completedAt: strVal(s.completed_at || ''),
        };
      });

      return res.json({ ok: true, complaints, supportSlots: slots });
    } catch (err: any) {
      console.error('[GET /api/reception/complaints-and-support]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Shikoyatlar va Support yozuvlarini yuklashda xatolik." });
    }
  });

  app.patch('/api/reception/complaints/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const id = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const status = strVal(body.status || 'resolved').toLowerCase();
      const allowed = new Set(['open', 'in_review', 'resolved', 'dismissed']);
      const safeStatus = allowed.has(status) ? status : 'resolved';

      const patch: Record<string, any> = { status: safeStatus };
      if (safeStatus === 'resolved' || safeStatus === 'dismissed') {
        patch.resolved_at = new Date().toISOString();
      }
      if (body.resolutionNote) {
        patch.details = strVal(body.resolutionNote);
      }

      const upd = await sbRest(
        'PATCH',
        `ceo_escalations?id=eq.${encodeURIComponent(id)}`,
        patch,
        'return=minimal'
      );
      if (!upd.ok) {
        return res.status(500).json({ ok: false, error: "Shikoyat holatini yangilab bo'lmadi." });
      }
      return res.json({ ok: true, message: 'Murojaat holati yangilandi.' });
    } catch (err: any) {
      console.error('[PATCH /api/reception/complaints/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Holatni yangilashda xatolik.' });
    }
  });

  app.post('/api/reception/support-slots', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const studentId = strVal(body.studentId);
      const supportTeacherId = strVal(body.supportTeacherId);
      const slotDate = strVal(body.slotDate) || getTashkentTimeMeta().tashkentDateIso;
      const slotTime = firstNonEmpty(body.slotTime, '15:00');
      const roomNumber = firstNonEmpty(body.roomNumber, 'Support xonasi');
      const weakTopic = firstNonEmpty(body.weakTopic, body.topic, "Qo'shimcha mashg'ulot");
      let groupId = strVal(body.groupId);

      if (!studentId) {
        return res.status(400).json({ ok: false, error: "O'quvchini tanlang." });
      }

      const [studentRows, teacherRows, enrollRows] = await Promise.all([
        sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=user_id,full_name,phone&limit=1`),
        supportTeacherId
          ? sbOptionalGet(`users?user_id=eq.${encodeURIComponent(supportTeacherId)}&select=user_id,full_name&limit=1`)
          : Promise.resolve([]),
        !groupId
          ? sbOptionalGet(`group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&select=group_id&limit=1`)
          : Promise.resolve([]),
      ]);

      const student = studentRows[0];
      const supportTeacher = teacherRows[0] || null;
      if (!groupId && enrollRows[0]) groupId = strVal(enrollRows[0].group_id);

      const slotId = crypto.randomUUID();
      const payload: Record<string, any> = {
        slot_id: slotId,
        support_teacher_id: nullIfEmpty(supportTeacherId),
        support_teacher_name: strVal(supportTeacher?.full_name || 'Support ustoz'),
        slot_date: slotDate,
        slot_time: slotTime,
        room_number: roomNumber,
        student_id: studentId,
        group_id: nullIfEmpty(groupId),
        weak_topic: weakTopic,
        status: 'booked',
        booked_by_user_id: nullIfEmpty(actor.uuid),
      };

      let ins = await sbRest<any[]>('POST', 'support_slots', payload, 'return=representation');
      if (!ins.ok && isMissingColumnErr(ins.errorText)) {
        delete payload.booked_by_user_id;
        ins = await sbRest<any[]>('POST', 'support_slots', payload, 'return=representation');
      }
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Support darsini yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      if (supportTeacherId) {
        await notifyUserInApp({
          userId: supportTeacherId,
          groupId,
          type: 'support_booked',
          title: `Yangi Support darsi: ${strVal(student?.full_name || "O'quvchi")}`,
          body: `${slotDate} · ${slotTime} · ${roomNumber} — ${weakTopic}`,
          actionUrl: '/app/support',
        });
      }

      if (boolVal(body.sendSms, false)) {
        const phone = normalizeUzPhone(student?.phone);
        if (phone) {
          await sendSms({
            phone,
            message: buildSmsTemplate('support_booking', {
              studentName: strVal(student?.full_name || "O'quvchi"),
              slotDate,
              slotTime,
              roomNumber,
              weakTopic,
            }),
            recipientUserId: studentId,
            smsType: 'support_booking',
            sentByUserId: strVal(actor.uuid),
          });
        }
      }

      return res.json({
        ok: true,
        slot: ins.data?.[0] || payload,
        message: "Support darsiga muvaffaqiyatli yozildi.",
      });
    } catch (err: any) {
      console.error('[POST /api/reception/support-slots]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Support yozuvini saqlashda xatolik." });
    }
  });

  app.patch('/api/reception/support-slots/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const slotId = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch: Record<string, any> = { updated_at: new Date().toISOString() };
      if (body.status !== undefined) patch.status = strVal(body.status);
      if (body.slotDate !== undefined) patch.slot_date = strVal(body.slotDate);
      if (body.slotTime !== undefined) patch.slot_time = strVal(body.slotTime);
      if (body.roomNumber !== undefined) patch.room_number = strVal(body.roomNumber);
      if (body.weakTopic !== undefined) patch.weak_topic = strVal(body.weakTopic);
      if (body.supportTeacherId !== undefined) patch.support_teacher_id = nullIfEmpty(body.supportTeacherId);
      if (body.outcomeNotes !== undefined) patch.outcome_notes = strVal(body.outcomeNotes);

      let upd = await sbRest(
        'PATCH',
        `support_slots?slot_id=eq.${encodeURIComponent(slotId)}`,
        patch,
        'return=minimal'
      );
      if (!upd.ok && isMissingColumnErr(upd.errorText)) {
        delete patch.updated_at;
        delete patch.outcome_notes;
        upd = await sbRest(
          'PATCH',
          `support_slots?slot_id=eq.${encodeURIComponent(slotId)}`,
          patch,
          'return=minimal'
        );
      }
      if (!upd.ok) {
        return res.status(500).json({ ok: false, error: "Support yozuvini yangilab bo'lmadi." });
      }
      return res.json({ ok: true, message: 'Support yozuvi yangilandi.' });
    } catch (err: any) {
      console.error('[PATCH /api/reception/support-slots/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Support yozuvini yangilashda xatolik.' });
    }
  });

  // ============================================================================
  // 12. GET /api/reception/sms-logs, POST /api/reception/sms/send, POST /api/reception/sms/:id/retry
  // ============================================================================
  app.get('/api/reception/sms-logs', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const [logs, users] = await Promise.all([
        sbOptionalGet('sms_delivery_logs?select=*&order=created_at.desc&limit=150'),
        sbOptionalGet('users?select=user_id,full_name,display_code'),
      ]);
      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);

      const items = logs.map((l) => {
        const recUser = userById.get(strVal(l.recipient_user_id));
        const sender = userById.get(strVal(l.sent_by_user_id));
        return {
          id: strVal(l.id),
          recipientPhone: strVal(l.recipient_phone),
          recipientName: strVal(recUser?.full_name || ''),
          recipientCode: strVal(recUser?.display_code || ''),
          smsType: strVal(l.sms_type || 'custom'),
          messageBody: strVal(l.message_body),
          provider: strVal(l.provider || 'traccar'),
          status: strVal(l.status || 'queued'),
          errorText: strVal(l.error_text || ''),
          sentByName: strVal(sender?.full_name || 'Reception'),
          createdAt: strVal(l.created_at),
          sentAt: strVal(l.sent_at || ''),
        };
      });

      return res.json({ ok: true, items });
    } catch (err: any) {
      console.error('[GET /api/reception/sms-logs]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'SMS jurnalini yuklashda xatolik.' });
    }
  });

  app.post('/api/reception/sms/send', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const phone = strVal(body.phone || body.recipientPhone);
      const message = strVal(body.message || body.text);
      const smsType = strVal(body.smsType || 'custom') as any;
      const recipientUserId = strVal(body.recipientUserId);

      if (!phone || !message) {
        return res.status(400).json({ ok: false, error: 'Telefon raqami va SMS matnini kiriting.' });
      }

      const result = await sendSms({
        phone,
        message,
        recipientUserId: recipientUserId || null,
        smsType,
        sentByUserId: strVal(actor.uuid),
      });

      return res.json({
        ok: result.ok,
        sms: result,
        message: result.ok
          ? result.status === 'simulated_queued'
            ? "SMS navbatga yozildi (gateway kaliti kiritilmagan — simulyatsiya rejimi)."
            : 'SMS muvaffaqiyatli yuborildi.'
          : result.errorText || "SMS yuborishda xatolik yuz berdi.",
      });
    } catch (err: any) {
      console.error('[POST /api/reception/sms/send]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'SMS yuborishda xatolik yuz berdi.' });
    }
  });

  app.post('/api/reception/sms/:id/retry', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const logId = strVal(req.params.id);
      const result = await retrySmsLog(logId, strVal(actor.uuid));
      return res.json({
        ok: result.ok,
        sms: result,
        message: result.ok ? 'SMS qayta yuborildi.' : result.errorText || 'SMS qayta yuborilmadi.',
      });
    } catch (err: any) {
      console.error('[POST /api/reception/sms/:id/retry]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'SMS qayta yuborishda xatolik.' });
    }
  });
}
