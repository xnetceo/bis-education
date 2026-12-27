/**
 * Blue Education — Student Portal Backend API Routes
 *
 * Accessible to authenticated `student` users (strictly their own records)
 * and center leadership (`admin`, `director`, `super_admin`, `owner`) in preview mode.
 * Uses ONLY `sbRest`/`sbOptionalGet` (zero raw /rest/v1/ fetches).
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  boolVal,
  firstNonEmpty,
  formatSupabaseError,
  getTashkentTimeMeta,
  isMissingColumnErr,
  isUUID,
  nullIfEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { broadcastWsEvent } from './wsHub.ts';

export interface StudentPortalRouteDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const ADMIN_PREVIEW_ROLES = new Set(['admin', 'director', 'super_admin', 'owner', 'reception']);

function scheduleDaysForEnum(scheduleType: string): string[] {
  const s = strVal(scheduleType).toLowerCase();
  if (s === 'even') return ['Seshanba', 'Payshanba', 'Shanba'];
  if (s === 'daily') return ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
  return ['Dushanba', 'Chorshanba', 'Juma'];
}

function normalizeStudentAttStatus(raw: unknown): 'present' | 'late' | 'excused' | 'absent' {
  const s = strVal(raw).toLowerCase();
  if (s === 'present' || s === 'keldi') return 'present';
  if (s === 'late' || s === 'kechikdi') return 'late';
  if (s === 'excused' || s === 'excused_support' || s === 'sababli') return 'excused';
  return 'absent';
}

export async function resolveStudentActor(
  req: Request,
  res: Response,
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>
): Promise<{ actor: any; studentId: string; isPreview: boolean } | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const actor = await verifyBearerWithGo(authHeader);
  if (!actor) {
    res.status(401).json({ ok: false, error: "Sessiya muddati tugagan. Qayta tizimga kiring." });
    return null;
  }
  const role = strVal(actor.dbRole || actor.role).toLowerCase();
  if (role === 'student') {
    return { actor, studentId: strVal(actor.uuid), isPreview: false };
  }
  if (ADMIN_PREVIEW_ROLES.has(role)) {
    const queryStudentId = strVal(req.query.studentId);
    if (queryStudentId) {
      return { actor, studentId: queryStudentId, isPreview: true };
    }
    const students = await sbOptionalGet('users?role=eq.student&is_active=eq.true&select=user_id&limit=1');
    if (students[0]?.user_id) {
      return { actor, studentId: strVal(students[0].user_id), isPreview: true };
    }
    return { actor, studentId: strVal(actor.uuid), isPreview: true };
  }
  res.status(403).json({ ok: false, error: "Bu bo'lim faqat o'quvchilar uchun." });
  return null;
}

export async function loadStudentCoreContext(studentId: string) {
  const [userRows, enrollments, allGroups, allUsers] = await Promise.all([
    sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=*&limit=1`),
    sbOptionalGet(`group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&select=*`),
    sbOptionalGet('groups?select=*'),
    sbOptionalGet('users?select=user_id,display_code,full_name,role,phone,avatar_gcs_url'),
  ]);

  const user = userRows[0] || null;
  const userById = new Map<string, any>();
  for (const u of allUsers) userById.set(strVal(u.user_id), u);
  const groupById = new Map<string, any>();
  for (const g of allGroups) groupById.set(strVal(g.group_id), g);

  const enrolledGroups = enrollments
    .map((enr) => {
      const grp = groupById.get(strVal(enr.group_id));
      if (!grp) return null;
      const mainT = userById.get(strVal(grp.main_teacher_id));
      const suppT = userById.get(strVal(grp.support_teacher_id));
      return {
        enrollment: enr,
        group: grp,
        id: strVal(grp.group_id),
        groupCode: strVal(grp.group_code),
        direction: strVal(grp.direction || 'General English'),
        level: strVal(grp.level || 'Elementary'),
        scheduleType: strVal(grp.schedule_type || 'odd'),
        daysList: scheduleDaysForEnum(strVal(grp.schedule_type || 'odd')),
        startTime: firstNonEmpty(grp.lesson_start_time, '09:00'),
        endTime: firstNonEmpty(grp.lesson_end_time, '10:30'),
        roomNumber: strVal(grp.room_number || '—'),
        monthlyPriceSom: numVal(grp.monthly_price_som, 0),
        isLiveNow: boolVal(grp.is_live_now, false),
        mainTeacherId: strVal(grp.main_teacher_id),
        mainTeacherName: strVal(mainT?.full_name || 'Belgilanmagan'),
        supportTeacherId: strVal(grp.support_teacher_id),
        supportTeacherName: strVal(suppT?.full_name || 'Belgilanmagan'),
        isRedList: boolVal(enr.is_red_list, false),
        redListReason: strVal(enr.red_list_reason),
      };
    })
    .filter(Boolean) as any[];

  return { user, enrollments, enrolledGroups, userById, groupById };
}

export function registerStudentPortalRoutes(app: Express, deps: StudentPortalRouteDeps): void {
  const jsonParser = express.json({ limit: '6mb' });

  // ============================================================================
  // 1. GET /api/student/bootstrap
  // ============================================================================
  app.get('/api/student/bootstrap', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const primaryGroup = core.enrolledGroups[0] || null;
      const groupIds = core.enrolledGroups.map((g) => g.id);
      const todayMeta = getTashkentTimeMeta();

      const [assignments, submissions, attRecords, supportSlots, coinsLedger, payments] =
        await Promise.all([
          sbOptionalGet('homework_assignments?select=*&order=created_at.desc&limit=100'),
          sbOptionalGet(
            `homework_submissions?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=submitted_at.desc`
          ),
          sbOptionalGet(
            `lesson_student_records?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=marked_at.desc&limit=60`
          ),
          sbOptionalGet(
            `support_slots?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=slot_date.asc,slot_time.asc&limit=20`
          ),
          sbOptionalGet(
            `coins_ledger?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=delta_coins,reason_text,created_at&order=created_at.desc&limit=40`
          ),
          sbOptionalGet(
            `student_tuition_payments?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=paid_at.desc&limit=10`
          ),
        ]);

      const groupIdSet = new Set(groupIds);
      const myAssignments = assignments.filter((a) => groupIdSet.has(strVal(a.group_id)));
      const submittedIds = new Set(submissions.map((s) => strVal(s.assignment_id)));
      const pendingHomeworks = myAssignments
        .filter((a) => !submittedIds.has(strVal(a.id)))
        .slice(0, 5)
        .map((a) => ({
          id: strVal(a.id),
          title: strVal(a.title || 'Uyga vazifa'),
          unitNumber: a.unit_number != null ? numVal(a.unit_number, 0) : null,
          type: strVal(a.type || 'practice'),
          dueAt: strVal(a.due_at || ''),
          groupId: strVal(a.group_id),
        }));

      const totalAtt = attRecords.length;
      const presentAtt = attRecords.filter((r) => {
        const st = normalizeStudentAttStatus(r.attendance ?? r.attendance_status);
        return st === 'present' || st === 'late';
      }).length;
      const attendancePct = totalAtt > 0 ? Math.round((presentAtt / totalAtt) * 100) : 100;

      const totalCoins = coinsLedger.reduce((sum, c) => sum + numVal(c.delta_coins ?? c.amount, 0), 0);

      const upcomingSupport =
        supportSlots.find(
          (s) =>
            strVal(s.slot_date) >= todayMeta.tashkentDateIso &&
            !['completed', 'cancelled'].includes(strVal(s.status).toLowerCase())
        ) || null;

      const primaryEnr = primaryGroup?.enrollment || null;
      const latestPayment = payments[0] || null;

      return res.json({
        ok: true,
        isPreview: ctx.isPreview,
        today: todayMeta.tashkentDateIso,
        weekdayUz: todayMeta.weekdayUz,
        tashkentTimeStr: todayMeta.tashkentTimeStr,
        student: {
          id: ctx.studentId,
          displayCode: strVal(core.user?.display_code || ctx.actor.id || ''),
          fullName: firstNonEmpty(core.user?.full_name, ctx.actor.name, "O'quvchi"),
          phone: strVal(core.user?.phone).startsWith('no-phone:') ? '' : strVal(core.user?.phone),
          branchName: strVal(core.user?.branch_name || 'Asosiy filial'),
          isVerifiedStudent: Boolean(core.user?.is_verified_student),
          verifiedBadgeReason: strVal(core.user?.verified_badge_reason || ''),
        },
        primaryGroup: primaryGroup
          ? {
              id: primaryGroup.id,
              groupCode: primaryGroup.groupCode,
              direction: primaryGroup.direction,
              level: primaryGroup.level,
              mainTeacherId: primaryGroup.mainTeacherId,
              mainTeacherName: primaryGroup.mainTeacherName,
              supportTeacherId: primaryGroup.supportTeacherId,
              supportTeacherName: primaryGroup.supportTeacherName,
              roomNumber: primaryGroup.roomNumber,
              startTime: primaryGroup.startTime,
              endTime: primaryGroup.endTime,
              daysList: primaryGroup.daysList,
              isLiveNow: primaryGroup.isLiveNow,
            }
          : null,
        groups: core.enrolledGroups.map((g) => ({
          id: g.id,
          groupCode: g.groupCode,
          level: g.level,
          mainTeacherName: g.mainTeacherName,
          supportTeacherName: g.supportTeacherName,
          roomNumber: g.roomNumber,
          startTime: g.startTime,
          endTime: g.endTime,
          daysList: g.daysList,
        })),
        stats: {
          attendancePct,
          coins: totalCoins,
          pendingHomeworkCount: myAssignments.filter((a) => !submittedIds.has(strVal(a.id))).length,
          completedHomeworkCount: submissions.length,
          ratingPct: numVal(primaryEnr?.rolling_rating_pct, 85),
        },
        pendingHomeworks,
        upcomingSupport: upcomingSupport
          ? {
              id: strVal(upcomingSupport.slot_id || upcomingSupport.id),
              slotDate: strVal(upcomingSupport.slot_date),
              slotTime: strVal(upcomingSupport.slot_time),
              roomNumber: strVal(upcomingSupport.room_number || 'Support xonasi'),
              supportTeacherName: strVal(upcomingSupport.support_teacher_name || 'Support ustoz'),
              weakTopic: strVal(upcomingSupport.weak_topic || ''),
              status: strVal(upcomingSupport.status || 'booked'),
            }
          : null,
        payment: {
          status: strVal(primaryEnr?.payment_status || 'paid'),
          debtAmountSom: numVal(primaryEnr?.debt_amount_som, 0),
          paidUntilDate: strVal(primaryEnr?.paid_until_date || latestPayment?.coverage_end_date || ''),
          monthlyPriceSom: numVal(primaryGroup?.monthlyPriceSom, 0),
          lastPaymentDate: strVal(primaryEnr?.last_payment_date || latestPayment?.paid_at || ''),
        },
      });
    } catch (err: any) {
      console.error('[GET /api/student/bootstrap]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Bosh sahifa ma'lumotlarini yuklashda xatolik." });
    }
  });

  // ============================================================================
  // 2. GET /api/student/homework & POST /api/student/homework/:assignmentId/submit
  // ============================================================================
  app.get('/api/student/homework', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const groupIdSet = new Set(core.enrolledGroups.map((g) => g.id));

      const [assignments, submissions, reviews] = await Promise.all([
        sbOptionalGet('homework_assignments?select=*&order=created_at.desc&limit=120'),
        sbOptionalGet(
          `homework_submissions?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=submitted_at.desc`
        ),
        sbOptionalGet('homework_ai_reviews?select=*&order=created_at.desc&limit=200'),
      ]);

      const subByAssignment = new Map<string, any>();
      for (const s of submissions) subByAssignment.set(strVal(s.assignment_id), s);

      const reviewBySub = new Map<string, any>();
      for (const r of reviews) reviewBySub.set(strVal(r.submission_id), r);

      const items = assignments
        .filter((a) => groupIdSet.has(strVal(a.group_id)))
        .map((a) => {
          const aid = strVal(a.id);
          const sub = subByAssignment.get(aid) || null;
          const review = sub ? reviewBySub.get(strVal(sub.id)) || null : null;
          const grp = core.groupById.get(strVal(a.group_id));

          let tabStatus: 'pending' | 'submitted' | 'reviewed' = 'pending';
          if (sub) {
            const st = strVal(sub.status).toLowerCase();
            tabStatus = review || st === 'reviewed' || st === 'returned' ? 'reviewed' : 'submitted';
          }

          let questions: any[] = [];
          if (Array.isArray(a.questions_json)) questions = a.questions_json;
          else if (Array.isArray(a.content_json?.tasks)) questions = a.content_json.tasks;
          else if (Array.isArray(a.content_json?.questions)) questions = a.content_json.questions;

          return {
            id: aid,
            groupId: strVal(a.group_id),
            groupCode: strVal(grp?.group_code || 'Guruh'),
            title: strVal(a.title || 'Uyga vazifa'),
            description: strVal(a.content_json?.description || a.description || ''),
            type: strVal(a.type || 'practice'),
            category: strVal(a.category || 'homework'),
            unitNumber: a.unit_number != null ? numVal(a.unit_number, 0) : null,
            dueAt: strVal(a.due_at || ''),
            createdAt: strVal(a.created_at || ''),
            questions,
            tabStatus,
            submission: sub
              ? {
                  id: strVal(sub.id),
                  submittedAt: strVal(sub.submitted_at),
                  status: strVal(sub.status),
                  answerJson: sub.answer_json || null,
                  audioPath: strVal(sub.audio_path || ''),
                  filePath: strVal(sub.file_path || ''),
                }
              : null,
            review: review
              ? {
                  scorePct: numVal(review.score_pct, 0),
                  vocabMasteryPct: numVal(review.vocab_mastery_pct, 0),
                  weakPoints: review.weak_points || [],
                  mistakesDetail: review.mistakes_detail || [],
                  recommendations: strVal(review.teacher_recommendations || ''),
                  summary: strVal(review.evidence_summary || ''),
                }
              : null,
          };
        });

      return res.json({
        ok: true,
        counts: {
          pending: items.filter((i) => i.tabStatus === 'pending').length,
          submitted: items.filter((i) => i.tabStatus === 'submitted').length,
          reviewed: items.filter((i) => i.tabStatus === 'reviewed').length,
        },
        items,
      });
    } catch (err: any) {
      console.error('[GET /api/student/homework]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Uyga vazifalarni yuklashda xatolik.' });
    }
  });

  app.post('/api/student/homework/:assignmentId/submit', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const assignmentId = strVal(req.params.assignmentId);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const textAnswer = strVal(body.textAnswer || body.answer || '');
      const selectedAnswers = body.selectedAnswers || body.answers || null;
      const audioBase64 = strVal(body.audioBase64 || '');
      const fileName = strVal(body.fileName || '');

      if (!textAnswer && !selectedAnswers && !audioBase64 && !fileName) {
        return res.status(400).json({ ok: false, error: 'Javobingizni kiriting yoki fayl biriktiring.' });
      }

      const existing = await sbOptionalGet(
        `homework_submissions?assignment_id=eq.${encodeURIComponent(assignmentId)}&student_id=eq.${encodeURIComponent(ctx.studentId)}&select=id&limit=1`
      );

      const answerPayload = {
        text: textAnswer,
        answers: selectedAnswers,
        fileName: fileName || undefined,
        hasAudio: Boolean(audioBase64),
      };

      const submissionId = existing[0]?.id ? strVal(existing[0].id) : crypto.randomUUID();
      let saveRes;
      if (existing.length > 0) {
        saveRes = await sbRest<any[]>(
          'PATCH',
          `homework_submissions?id=eq.${encodeURIComponent(submissionId)}`,
          {
            answer_json: answerPayload,
            status: 'submitted',
            submitted_at: new Date().toISOString(),
          },
          'return=representation'
        );
      } else {
        saveRes = await sbRest<any[]>(
          'POST',
          'homework_submissions',
          {
            id: submissionId,
            assignment_id: assignmentId,
            student_id: ctx.studentId,
            answer_json: answerPayload,
            status: 'submitted',
            submitted_at: new Date().toISOString(),
          },
          'return=representation'
        );
      }

      if (!saveRes.ok) {
        const { httpStatus, message } = formatSupabaseError(saveRes, "Vazifani topshirib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      // Compute quick automatic score if multiple-choice questions exist with correct answers
      const assRows = await sbOptionalGet(
        `homework_assignments?id=eq.${encodeURIComponent(assignmentId)}&select=id,title,teacher_id,group_id,questions_json&limit=1`
      );
      const ass = assRows[0];
      let autoScore: number | null = null;
      if (ass && Array.isArray(ass.questions_json) && selectedAnswers && typeof selectedAnswers === 'object') {
        const scorable = ass.questions_json.filter((q: any) => q && (q.correctIndex !== undefined || q.correctAnswer !== undefined));
        if (scorable.length > 0) {
          let right = 0;
          scorable.forEach((q: any, idx: number) => {
            const given = selectedAnswers[q.id ?? idx] ?? selectedAnswers[String(idx)];
            if (q.correctIndex !== undefined && Number(given) === Number(q.correctIndex)) right++;
            else if (
              q.correctAnswer !== undefined &&
              strVal(given).toLowerCase() === strVal(q.correctAnswer).toLowerCase()
            ) {
              right++;
            }
          });
          autoScore = Math.round((right / scorable.length) * 100);
          await sbRest(
            'POST',
            'homework_ai_reviews',
            {
              id: crypto.randomUUID(),
              submission_id: submissionId,
              score_pct: autoScore,
              vocab_mastery_pct: autoScore,
              evidence_summary: `${scorable.length} ta testdan ${right} tasi to'g'ri topildi.`,
              teacher_recommendations:
                autoScore >= 80
                  ? "Ajoyib natija! Keyingi bo'limga o'tishingiz mumkin."
                  : "Xato qilingan savollarni qayta ko'rib chiqish tavsiya etiladi.",
            },
            'return=minimal'
          ).catch(() => {});
          await sbRest(
            'PATCH',
            `homework_submissions?id=eq.${encodeURIComponent(submissionId)}`,
            { status: 'reviewed' },
            'return=minimal'
          ).catch(() => {});
        }
      }

      if (ass?.teacher_id) {
        broadcastWsEvent(
          'homework:submitted',
          {
            assignmentId,
            submissionId,
            studentId: ctx.studentId,
            groupId: strVal(ass.group_id),
            scorePct: autoScore,
          },
          [strVal(ass.teacher_id)]
        );
      }

      return res.json({
        ok: true,
        submissionId,
        autoScore,
        message:
          autoScore !== null
            ? `Vazifa topshirildi va tekshirildi: ${autoScore}%!`
            : 'Vazifa muvaffaqiyatli topshirildi. Ustoz tekshiruvini kuting.',
      });
    } catch (err: any) {
      console.error('[POST /api/student/homework/:id/submit]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Vazifani yuborishda xatolik yuz berdi.' });
    }
  });

  // ============================================================================
  // 3. GET /api/student/schedule
  // ============================================================================
  app.get('/api/student/schedule', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const supportSlots = await sbOptionalGet(
        `support_slots?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=slot_date.asc,slot_time.asc&limit=40`
      );

      const weekDays = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
      const weeklyMainLessons = weekDays.map((day) => {
        const lessons = core.enrolledGroups
          .filter((g) => g.daysList.includes(day))
          .map((g) => ({
            groupId: g.id,
            groupCode: g.groupCode,
            level: g.level,
            startTime: g.startTime,
            endTime: g.endTime,
            roomNumber: g.roomNumber,
            teacherName: g.mainTeacherName,
            isLiveNow: g.isLiveNow,
          }));
        return { day, lessons };
      });

      const supportSessions = supportSlots.map((s) => ({
        id: strVal(s.slot_id || s.id),
        slotDate: strVal(s.slot_date),
        slotTime: strVal(s.slot_time),
        roomNumber: strVal(s.room_number || 'Support xonasi'),
        supportTeacherName: strVal(s.support_teacher_name || 'Support ustoz'),
        weakTopic: strVal(s.weak_topic || ''),
        status: strVal(s.status || 'booked'),
      }));

      return res.json({
        ok: true,
        todayWeekdayUz: getTashkentTimeMeta().weekdayUz,
        weeklyMainLessons,
        supportSessions,
      });
    } catch (err: any) {
      console.error('[GET /api/student/schedule]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Dars jadvalini yuklashda xatolik.' });
    }
  });

  // ============================================================================
  // 4. GET /api/student/progress
  // ============================================================================
  app.get('/api/student/progress', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const primaryGroup = core.enrolledGroups[0] || null;

      const [records, schedules, coins, peerEnrollments] = await Promise.all([
        sbOptionalGet(
          `lesson_student_records?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=marked_at.desc&limit=60`
        ),
        sbOptionalGet('group_lesson_schedule?select=schedule_id,group_id,lesson_date&order=lesson_date.desc&limit=200'),
        sbOptionalGet(
          `coins_ledger?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=created_at.desc&limit=40`
        ),
        primaryGroup
          ? sbOptionalGet(
              `group_enrollments?group_id=eq.${encodeURIComponent(primaryGroup.id)}&select=student_id,rolling_rating_pct`
            )
          : Promise.resolve([]),
      ]);

      const schedById = new Map<string, any>();
      for (const s of schedules) schedById.set(strVal(s.schedule_id), s);

      const joinedAtIso = strVal(primaryGroup?.enrollment?.enrolled_at || core.user?.created_at).slice(0, 10);
      const todayIso = getTashkentTimeMeta().tashkentDateIso;
      const attendanceHistory = records
        .map((r) => {
          const sched = schedById.get(strVal(r.schedule_id));
          const grp = sched ? core.groupById.get(strVal(sched.group_id)) : null;
          return {
            id: strVal(r.record_id || `${r.schedule_id}_${r.student_id}`),
            date: strVal(sched?.lesson_date || strVal(r.marked_at || r.created_at).slice(0, 10)).slice(0, 10),
            groupCode: strVal(grp?.group_code || primaryGroup?.groupCode || 'Guruh'),
            status: normalizeStudentAttStatus(r.attendance ?? r.attendance_status),
            score: (r.activity_grade_1_5 ?? r.lesson_score) != null ? numVal(r.activity_grade_1_5 ?? r.lesson_score, 0) : null,
            homeworkDone: boolVal(r.homework_done, false),
            comment: strVal(r.attendance_reason || r.teacher_comment || ''),
          };
        })
        .filter((item) => {
          if (!item.date) return false;
          if (item.date > todayIso) return false;
          if (joinedAtIso && /^\d{4}-\d{2}-\d{2}$/.test(joinedAtIso) && item.date < joinedAtIso) return false;
          return true;
        });

      const presentCount = attendanceHistory.filter((a) => a.status === 'present' || a.status === 'late').length;
      const excusedCount = attendanceHistory.filter((a) => a.status === 'excused').length;
      const absentCount = attendanceHistory.filter((a) => a.status === 'absent').length;
      const attendancePct =
        attendanceHistory.length > 0 ? Math.round((presentCount / attendanceHistory.length) * 100) : 0;

      const leaderboard = peerEnrollments
        .map((e) => {
          const sid = strVal(e.student_id);
          const u = core.userById.get(sid);
          return {
            studentId: sid,
            name: strVal(u?.full_name || "O'quvchi"),
            ratingPct: numVal(e.rolling_rating_pct, 0),
            isMe: sid === ctx.studentId,
          };
        })
        .sort((a, b) => b.ratingPct - a.ratingPct)
        .map((row, idx) => ({ ...row, rank: idx + 1 }));

      const totalCoins = coins.reduce((sum, c) => sum + numVal(c.delta_coins ?? c.amount, 0), 0);

      return res.json({
        ok: true,
        summary: {
          attendancePct,
          presentCount,
          excusedCount,
          absentCount,
          totalCoins,
          myRank: leaderboard.find((l) => l.isMe)?.rank || 1,
          groupSize: leaderboard.length || 1,
        },
        attendanceHistory,
        coinsHistory: coins.map((c) => ({
          id: strVal(c.id || c.ledger_id || crypto.randomUUID()),
          amount: numVal(c.delta_coins ?? c.amount, 0),
          reason: firstNonEmpty(c.reason_text, c.reason, c.note, 'Faollik uchun'),
          createdAt: strVal(c.created_at),
        })),
        leaderboard: leaderboard.slice(0, 20),
      });
    } catch (err: any) {
      console.error('[GET /api/student/progress]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Natijalarni yuklashda xatolik." });
    }
  });

  // ============================================================================
  // 5. GET /api/student/books
  // ============================================================================
  app.get('/api/student/books', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const groupKeys = new Set<string>();
      for (const g of core.enrolledGroups) {
        if (g.id) groupKeys.add(g.id);
        if (g.groupCode) groupKeys.add(g.groupCode);
      }
      const studentCenterId = strVal((core.user as any)?.center_id || '');
      let usePlatformCatalog = true;
      if (studentCenterId) {
        const cRows = await sbOptionalGet(
          `centers?center_id=eq.${encodeURIComponent(studentCenterId)}&select=use_platform_catalog&limit=1`
        );
        if (cRows[0] && cRows[0].use_platform_catalog === false) {
          usePlatformCatalog = false;
        }
      }

      const [libraryBooks, catalogBooks] = await Promise.all([
        sbOptionalGet('library_books?select=*&order=created_at.desc&limit=100'),
        sbOptionalGet('catalog_books?select=*&order=order_index.asc&limit=50'),
      ]);
      const catalogBySlug = new Map(catalogBooks.map((cb) => [strVal(cb.slug), cb]));

      const items: any[] = [];
      for (const b of libraryBooks) {
        if (studentCenterId && b.center_id && strVal(b.center_id) !== studentCenterId) continue;
        const bid = strVal(b.book_id || b.id);
        const matchesGroup =
          groupKeys.has(strVal(b.group_id)) ||
          b.is_center_book === true;
        if (!matchesGroup) continue;
        const catalogSlug = strVal(b.catalog_slug || b.analysis_json?.catalogSlug || '');
        const catMeta = catalogSlug ? catalogBySlug.get(catalogSlug) : null;
        const rawPath = strVal(b.file_path || b.storage_path || b.r2_key || '');
        const streamUrl = catalogSlug
          ? `/api/catalog/books/${encodeURIComponent(catalogSlug)}/pdf`
          : `/api/books/${encodeURIComponent(bid)}/pdf`;
        items.push({
          id: bid,
          title: firstNonEmpty(b.title, b.book_title, 'Darslik'),
          level: firstNonEmpty(b.level, b.cefr_level, b.analysis_json?.level, catMeta?.level, 'English'),
          variant: strVal(b.variant || (catMeta?.book_role === 'workbook' ? 'wb' : 'sb')),
          totalPages: numVal(b.total_pages || b.page_count || b.analysis_json?.totalPages || catMeta?.total_printed_pages, 0),
          totalUnits: numVal(b.total_units || catMeta?.total_units, 1),
          catalogSlug,
          pairedCatalogSlug: strVal(catMeta?.paired_slug || b.analysis_json?.pairedCatalogSlug || ''),
          pageOffset: numVal(b.page_offset ?? catMeta?.page_offset, 0),
          pdfUrl: streamUrl,
          storagePath: rawPath,
          source: 'library',
        });
      }

      if (items.length === 0 && usePlatformCatalog) {
        for (const cb of catalogBooks) {
          const slug = strVal(cb.slug || cb.id);
          items.push({
            id: slug,
            title: firstNonEmpty(cb.title, cb.name, 'Darslik'),
            level: firstNonEmpty(cb.level, 'English'),
            variant: cb.book_role === 'workbook' ? 'wb' : 'sb',
            totalPages: numVal(cb.total_printed_pages || cb.total_pages, 0),
            totalUnits: numVal(cb.total_units, 1),
            catalogSlug: slug,
            pairedCatalogSlug: strVal(cb.paired_slug || ''),
            pageOffset: numVal(cb.page_offset, 0),
            pdfUrl: slug ? `/api/catalog/books/${encodeURIComponent(slug)}/pdf` : strVal(cb.pdf_url || ''),
            storagePath: strVal(cb.r2_key || ''),
            source: 'catalog',
          });
        }
      }

      return res.json({ ok: true, items });
    } catch (err: any) {
      console.error('[GET /api/student/books]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Darsliklarni yuklashda xatolik.' });
    }
  });

  // ============================================================================
  // 6. GET /api/student/support & POST /api/student/support/book
  // ============================================================================
  app.get('/api/student/support', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const [slots, teachers] = await Promise.all([
        sbOptionalGet(
          `support_slots?student_id=eq.${encodeURIComponent(ctx.studentId)}&select=*&order=slot_date.desc,slot_time.asc&limit=40`
        ),
        sbOptionalGet("users?role=eq.support_teacher&is_active=eq.true&select=user_id,full_name,display_code"),
      ]);

      return res.json({
        ok: true,
        supportTeachers: teachers.map((t) => ({
          id: strVal(t.user_id),
          name: strVal(t.full_name),
          code: strVal(t.display_code),
        })),
        defaultSupportTeacherId: strVal(core.enrolledGroups[0]?.supportTeacherId || teachers[0]?.user_id || ''),
        items: slots.map((s) => ({
          id: strVal(s.slot_id || s.id),
          slotDate: strVal(s.slot_date),
          slotTime: strVal(s.slot_time),
          roomNumber: strVal(s.room_number || 'Support xonasi'),
          supportTeacherId: strVal(s.support_teacher_id || ''),
          supportTeacherName: strVal(s.support_teacher_name || 'Support ustoz'),
          weakTopic: strVal(s.weak_topic || ''),
          status: strVal(s.status || 'booked'),
          outcomeNotes: strVal(s.outcome_notes || ''),
          masteryAfterPct: s.mastery_after_pct != null ? numVal(s.mastery_after_pct, 0) : null,
        })),
      });
    } catch (err: any) {
      console.error('[GET /api/student/support]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Support yozuvlarini yuklashda xatolik." });
    }
  });

  app.post('/api/student/support/book', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const weakTopic = firstNonEmpty(body.weakTopic, body.topic);
      const slotDate = strVal(body.slotDate || body.date) || getTashkentTimeMeta().tashkentDateIso;
      const slotTime = firstNonEmpty(body.slotTime, body.time, '15:00');
      if (weakTopic.length < 3) {
        return res.status(400).json({ ok: false, error: "Qaysi mavzuda yordam kerakligini yozing." });
      }

      const core = await loadStudentCoreContext(ctx.studentId);
      const primaryGroup = core.enrolledGroups[0] || null;
      const supportTeacherId = firstNonEmpty(body.supportTeacherId, primaryGroup?.supportTeacherId);
      const supportTeacher = supportTeacherId ? core.userById.get(supportTeacherId) : null;

      const slotId = crypto.randomUUID();
      const payload: Record<string, any> = {
        slot_id: slotId,
        support_teacher_id: nullIfEmpty(supportTeacherId),
        support_teacher_name: strVal(supportTeacher?.full_name || primaryGroup?.supportTeacherName || 'Support ustoz'),
        slot_date: slotDate,
        slot_time: slotTime,
        room_number: 'Support xonasi',
        student_id: ctx.studentId,
        group_id: nullIfEmpty(primaryGroup?.id),
        main_teacher_id: nullIfEmpty(primaryGroup?.mainTeacherId),
        booked_by_user_id: ctx.studentId,
        weak_topic: weakTopic,
        status: 'booked',
      };

      let ins = await sbRest<any[]>('POST', 'support_slots', payload, 'return=representation');
      if (!ins.ok && isMissingColumnErr(ins.errorText)) {
        delete payload.main_teacher_id;
        delete payload.booked_by_user_id;
        ins = await sbRest<any[]>('POST', 'support_slots', payload, 'return=representation');
      }
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Support darsiga yozilib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      const targetUsers = [ctx.studentId, supportTeacherId].filter((id) => id && isUUID(id));
      broadcastWsEvent(
        'support:booked',
        {
          slotId,
          studentId: ctx.studentId,
          supportTeacherId,
          slotDate,
          slotTime,
          weakTopic,
        },
        targetUsers.length > 0 ? targetUsers : [ctx.studentId]
      );

      return res.json({
        ok: true,
        slot: ins.data?.[0] || payload,
        message: "Support darsiga so'rovingiz qabul qilindi.",
      });
    } catch (err: any) {
      console.error('[POST /api/student/support/book]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Support darsiga yozilishda xatolik." });
    }
  });

  // Cancel student's own support booking (real DB update — no fake optimistic cancel!)
  app.post('/api/student/support/:bookingId/cancel', jsonParser, async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;
      const bookingId = strVal(req.params.bookingId);
      if (!bookingId || !isUUID(bookingId)) {
        return res.status(400).json({ ok: false, error: "Noto'g'ri booking ID." });
      }
      const rows = await sbOptionalGet(
        `support_slots?slot_id=eq.${encodeURIComponent(bookingId)}&student_id=eq.${encodeURIComponent(ctx.studentId)}&limit=1`
      );
      if (!rows || rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Support yozuvi topilmadi.' });
      }
      const upd = await sbRest(
        'PATCH',
        `support_slots?slot_id=eq.${encodeURIComponent(bookingId)}&student_id=eq.${encodeURIComponent(ctx.studentId)}`,
        { status: 'cancelled' },
        'return=minimal'
      );
      if (!upd.ok) {
        return res.status(500).json({ ok: false, error: "Bekor qilib bo'lmadi." });
      }
      return res.json({ ok: true, message: 'Support darsi bekor qilindi.' });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xatolik.' });
    }
  });

  // ============================================================================
  // 7. GET /api/student/chats
  // ============================================================================
  app.get('/api/student/chats', async (req: Request, res: Response) => {
    try {
      const ctx = await resolveStudentActor(req, res, deps.verifyBearerWithGo);
      if (!ctx) return;

      const core = await loadStudentCoreContext(ctx.studentId);
      const chats: any[] = [];
      const seenKeys = new Set<string>();

      for (const g of core.enrolledGroups) {
        const groupChatKey = `group:${g.id}`;
        if (!seenKeys.has(groupChatKey)) {
          seenKeys.add(groupChatKey);
          chats.push({
            chatKey: groupChatKey,
            type: 'group',
            title: `${g.groupCode} guruhi`,
            subtitle: `${g.level} · ${g.mainTeacherName}`,
            groupId: g.id,
          });
        }
        if (g.mainTeacherId) {
          const dmKey = `dm:${g.mainTeacherId}`;
          if (!seenKeys.has(dmKey)) {
            seenKeys.add(dmKey);
            chats.push({
              chatKey: dmKey,
              type: 'teacher',
              title: g.mainTeacherName,
              subtitle: `Asosiy ustoz (${g.groupCode})`,
              targetUserId: g.mainTeacherId,
            });
          }
        }
        if (g.supportTeacherId) {
          const sKey = `dm:${g.supportTeacherId}`;
          if (!seenKeys.has(sKey)) {
            seenKeys.add(sKey);
            chats.push({
              chatKey: sKey,
              type: 'support',
              title: g.supportTeacherName,
              subtitle: `Support ustoz (${g.groupCode})`,
              targetUserId: g.supportTeacherId,
            });
          }
        }
      }

      // Include ALL active teachers, support teachers, and reception so students can message directly (zero bots!)
      const allUsers = Array.from(core.userById.values());
      const [onlineRows, otherStaffRows] = await Promise.all([
        sbOptionalGet('user_online_status?select=user_id,is_online,last_seen_at'),
        allUsers.length < 5
          ? sbOptionalGet('users?is_active=eq.true&is_hidden=eq.false&select=user_id,full_name,display_code,role,avatar_gcs_url')
          : Promise.resolve(allUsers),
      ]);
      const onlineSet = new Set(
        onlineRows.filter((o) => Boolean(o.is_online)).map((o) => strVal(o.user_id))
      );

      for (const u of otherStaffRows) {
        if (u.is_hidden === true || u.is_active === false) continue;
        const r = strVal(u.role).toLowerCase();
        const uid = strVal(u.user_id);
        if (!uid) continue;
        const dmKey = `dm:${uid}`;
        if (seenKeys.has(dmKey)) continue;
        if (r === 'main_teacher' || r === 'teacher' || r === 'head_teacher') {
          seenKeys.add(dmKey);
          chats.push({
            chatKey: dmKey,
            type: 'teacher',
            title: firstNonEmpty(u.full_name, 'Ustoz'),
            subtitle: 'Ustoz',
            targetUserId: uid,
            avatar: strVal(u.avatar_gcs_url || ''),
            online: onlineSet.has(uid),
          });
        } else if (r === 'support_teacher') {
          seenKeys.add(dmKey);
          chats.push({
            chatKey: dmKey,
            type: 'support',
            title: firstNonEmpty(u.full_name, 'Support ustoz'),
            subtitle: 'Support ustoz',
            targetUserId: uid,
            avatar: strVal(u.avatar_gcs_url || ''),
            online: onlineSet.has(uid),
          });
        } else if (r === 'reception') {
          seenKeys.add(dmKey);
          chats.push({
            chatKey: dmKey,
            type: 'reception',
            title: firstNonEmpty(u.full_name, 'Reception'),
            subtitle: "Qabulxona · Markaz ma'muriyati",
            targetUserId: uid,
            avatar: strVal(u.avatar_gcs_url || ''),
            online: onlineSet.has(uid),
          });
        }
      }

      // Enrich assigned group/teacher/support entries with live online status & avatar
      const enriched = chats.map((c) => ({
        ...c,
        online: c.targetUserId ? onlineSet.has(strVal(c.targetUserId)) : Boolean(c.online),
        avatar:
          c.avatar ||
          (c.targetUserId ? strVal(core.userById.get(strVal(c.targetUserId))?.avatar_gcs_url || '') : ''),
      }));

      return res.json({ ok: true, items: enriched });
    } catch (err: any) {
      console.error('[GET /api/student/chats]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Chatlarni yuklashda xatolik.' });
    }
  });
}
