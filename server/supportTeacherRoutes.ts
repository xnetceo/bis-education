/**
 * Blue Education — Support Teacher Workspace Backend API Routes
 *
 * Endpoints:
 * - GET   /api/support/workspace
 * - POST  /api/support/slots
 * - PATCH /api/support/slots/:slotId/complete
 *
 * Uses ONLY `sbRest`/`sbOptionalGet` (zero raw /rest/v1/ fetches).
 */

import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  firstNonEmpty,
  formatSupabaseError,
  getTashkentTimeMeta,
  isMissingColumnErr,
  nullIfEmpty,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { broadcastWsEvent } from './wsHub.ts';

export interface SupportTeacherRouteDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

const SUPPORT_ALLOWED_ROLES = new Set([
  'support_teacher',
  'main_teacher',
  'reception',
  'admin',
  'director',
  'super_admin',
  'owner',
]);

async function requireSupportActor(
  req: Request,
  res: Response,
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>
): Promise<any | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const user = await verifyBearerWithGo(authHeader);
  if (!user) {
    res.status(401).json({ ok: false, error: "Sessiya muddati tugagan. Qayta kiring." });
    return null;
  }
  const role = strVal(user.dbRole || user.role).toLowerCase();
  if (!SUPPORT_ALLOWED_ROLES.has(role)) {
    res.status(403).json({ ok: false, error: "Support xonasi faqat ustozlar va Reception uchun." });
    return null;
  }
  return user;
}

export function registerSupportTeacherRoutes(app: Express, deps: SupportTeacherRouteDeps): void {
  const jsonParser = express.json({ limit: '2mb' });

  // ============================================================================
  // 1. GET /api/support/workspace
  // ============================================================================
  app.get('/api/support/workspace', async (req: Request, res: Response) => {
    try {
      const actor = await requireSupportActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const actorId = strVal(actor.uuid);
      const actorRole = strVal(actor.dbRole || actor.role).toLowerCase();
      const today = getTashkentTimeMeta().tashkentDateIso;

      const [allSlots, users, groups, enrollments] = await Promise.all([
        sbOptionalGet('support_slots?select=*&order=slot_date.asc,slot_time.asc&limit=200'),
        sbOptionalGet('users?select=user_id,display_code,full_name,role,phone,is_active'),
        sbOptionalGet('groups?select=group_id,group_code,main_teacher_id,support_teacher_id,level,is_active'),
        sbOptionalGet('group_enrollments?select=group_id,student_id,main_weak_topic,rolling_rating_pct'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);
      const groupById = new Map<string, any>();
      for (const g of groups) groupById.set(strVal(g.group_id), g);

      const isGlobalView = actorRole === 'reception' || actorRole === 'admin' || actorRole === 'director' || actorRole === 'super_admin' || actorRole === 'owner';

      const mySlots = allSlots.filter((s) => {
        if (isGlobalView) return true;
        if (actorRole === 'support_teacher') {
          return !strVal(s.support_teacher_id) || strVal(s.support_teacher_id) === actorId;
        }
        // Main teacher sees slots for their groups
        const grp = groupById.get(strVal(s.group_id));
        return strVal(grp?.main_teacher_id) === actorId || strVal(s.main_teacher_id) === actorId;
      });

      const slots = mySlots.map((s) => {
        const stu = userById.get(strVal(s.student_id));
        const grp = groupById.get(strVal(s.group_id));
        const mainT = grp ? userById.get(strVal(grp.main_teacher_id)) : null;
        const suppT = userById.get(strVal(s.support_teacher_id));
        return {
          id: strVal(s.slot_id || s.id),
          studentId: strVal(s.student_id),
          studentName: strVal(stu?.full_name || "O'quvchi"),
          studentCode: strVal(stu?.display_code || ''),
          studentPhone: strVal(stu?.phone).startsWith('no-phone:') ? '' : strVal(stu?.phone),
          groupId: strVal(s.group_id),
          groupCode: strVal(grp?.group_code || '—'),
          mainTeacherId: strVal(grp?.main_teacher_id || s.main_teacher_id || ''),
          mainTeacherName: strVal(mainT?.full_name || '—'),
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

      const todaySlots = slots.filter((s) => s.slotDate === today);
      const completedSlots = slots.filter((s) => s.status === 'completed');
      const noShowSlots = slots.filter((s) => s.status === 'no_show');
      const activeQueue = slots.filter((s) => s.status === 'booked' || s.status === 'scheduled');
      const masterySamples = completedSlots.filter((s) => s.masteryAfterPct !== null);
      const avgMasteryPct =
        masterySamples.length > 0
          ? Math.round(
              masterySamples.reduce((acc, s) => acc + Number(s.masteryAfterPct || 0), 0) /
                masterySamples.length
            )
          : 0;

      // Provide quick student list for creating new support slots
      const studentOptions = users
        .filter((u) => strVal(u.role).toLowerCase() === 'student' && u.is_active !== false)
        .slice(0, 120)
        .map((u) => {
          const sid = strVal(u.user_id);
          const enr = enrollments.find((e) => strVal(e.student_id) === sid);
          const grp = enr ? groupById.get(strVal(enr.group_id)) : null;
          return {
            id: sid,
            name: strVal(u.full_name),
            code: strVal(u.display_code),
            groupId: strVal(enr?.group_id || ''),
            groupCode: strVal(grp?.group_code || ''),
            weakTopic: strVal(enr?.main_weak_topic || ''),
          };
        });

      return res.json({
        ok: true,
        today,
        kpis: {
          todayTotal: todaySlots.length,
          activeQueueCount: activeQueue.length,
          completedCount: completedSlots.length,
          noShowCount: noShowSlots.length,
          avgMasteryPct,
        },
        slots,
        students: studentOptions,
      });
    } catch (err: any) {
      console.error('[GET /api/support/workspace]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Support xonasini yuklashda xatolik." });
    }
  });

  // ============================================================================
  // 2. POST /api/support/slots
  // ============================================================================
  app.post('/api/support/slots', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireSupportActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const studentId = strVal(body.studentId);
      const slotDate = strVal(body.slotDate) || getTashkentTimeMeta().tashkentDateIso;
      const slotTime = firstNonEmpty(body.slotTime, '15:00');
      const roomNumber = firstNonEmpty(body.roomNumber, 'Support xonasi');
      const weakTopic = firstNonEmpty(body.weakTopic, body.topic, "Qo'shimcha mashg'ulot");
      let groupId = strVal(body.groupId);

      if (!studentId) {
        return res.status(400).json({ ok: false, error: "O'quvchini tanlang." });
      }

      if (!groupId) {
        const enrs = await sbOptionalGet(
          `group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&select=group_id&limit=1`
        );
        if (enrs[0]?.group_id) groupId = strVal(enrs[0].group_id);
      }

      const grpRows = groupId
        ? await sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,main_teacher_id&limit=1`)
        : [];
      const mainTeacherId = strVal(grpRows[0]?.main_teacher_id || '');

      const slotId = crypto.randomUUID();
      const payload: Record<string, any> = {
        slot_id: slotId,
        support_teacher_id: strVal(body.supportTeacherId || actor.uuid),
        support_teacher_name: firstNonEmpty(body.supportTeacherName, actor.name, 'Support ustoz'),
        slot_date: slotDate,
        slot_time: slotTime,
        room_number: roomNumber,
        student_id: studentId,
        group_id: nullIfEmpty(groupId),
        main_teacher_id: nullIfEmpty(mainTeacherId),
        booked_by_user_id: strVal(actor.uuid),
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
        const { httpStatus, message } = formatSupabaseError(ins, "Support darsini qo'shib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      return res.json({
        ok: true,
        slot: ins.data?.[0] || payload,
        message: 'Yangi Support darsi jadvalga qoshildi.',
      });
    } catch (err: any) {
      console.error('[POST /api/support/slots]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Support yozuvi yaratishda xatolik." });
    }
  });

  // ============================================================================
  // 3. PATCH /api/support/slots/:slotId/complete
  // ============================================================================
  app.patch('/api/support/slots/:slotId/complete', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireSupportActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const slotId = strVal(req.params.slotId);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rawStatus = strVal(body.status || 'completed').toLowerCase();
      const status =
        rawStatus === 'no_show' || rawStatus === 'cancelled' || rawStatus === 'completed'
          ? rawStatus
          : 'completed';
      const outcomeNotes = strVal(body.outcomeNotes || body.notes);
      const masteryAfterPct =
        body.masteryAfterPct !== undefined && body.masteryAfterPct !== ''
          ? Math.max(0, Math.min(100, Math.round(numVal(body.masteryAfterPct, 80))))
          : null;

      const slotRows = await sbOptionalGet(
        `support_slots?slot_id=eq.${encodeURIComponent(slotId)}&select=*&limit=1`
      );
      const slot = slotRows[0];
      if (!slot) {
        return res.status(404).json({ ok: false, error: 'Support yozuvi topilmadi.' });
      }

      const nowIso = new Date().toISOString();
      const patch: Record<string, any> = {
        status,
        outcome_notes: outcomeNotes || null,
        mastery_after_pct: masteryAfterPct,
        completed_at: status === 'completed' ? nowIso : null,
        updated_at: nowIso,
      };

      let upd = await sbRest(
        'PATCH',
        `support_slots?slot_id=eq.${encodeURIComponent(slotId)}`,
        patch,
        'return=minimal'
      );
      if (!upd.ok && isMissingColumnErr(upd.errorText)) {
        upd = await sbRest(
          'PATCH',
          `support_slots?slot_id=eq.${encodeURIComponent(slotId)}`,
          { status },
          'return=minimal'
        );
      }
      if (!upd.ok) {
        return res.status(500).json({ ok: false, error: "Support natijasini saqlab bo'lmadi." });
      }

      const studentId = strVal(slot.student_id);
      const groupId = strVal(slot.group_id);
      const [stuRows, grpRows, receptionUsers] = await Promise.all([
        studentId
          ? sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=user_id,full_name&limit=1`)
          : Promise.resolve([]),
        groupId
          ? sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,group_code,main_teacher_id&limit=1`)
          : Promise.resolve([]),
        sbOptionalGet("users?role=in.(reception,admin,director)&is_active=eq.true&select=user_id"),
      ]);

      const studentName = strVal(stuRows[0]?.full_name || "O'quvchi");
      const groupCode = strVal(grpRows[0]?.group_code || 'Guruh');
      const mainTeacherId = strVal(grpRows[0]?.main_teacher_id || slot.main_teacher_id || '');
      const receptionIds = receptionUsers.map((u) => strVal(u.user_id)).filter(Boolean);

      if (status === 'completed') {
        const summaryBody = `Mavzu: ${strVal(slot.weak_topic || 'Support')}${
          masteryAfterPct !== null ? ` · O'zlashtirish: ${masteryAfterPct}%` : ''
        }${outcomeNotes ? ` — ${outcomeNotes}` : ''}`;

        const notifyIds = Array.from(
          new Set([mainTeacherId, studentId, ...receptionIds].filter(Boolean))
        );
        for (const uid of notifyIds) {
          await sbRest(
            'POST',
            'notifications',
            {
              id: crypto.randomUUID(),
              user_id: uid,
              group_id: nullIfEmpty(groupId),
              type: 'support_completed',
              title: `Support darsi yakunlandi: ${studentName}`,
              body: summaryBody,
              action_url: uid === studentId ? '/student/support' : '/app/support',
              is_read: false,
            },
            'return=minimal'
          ).catch(() => {});
        }
        broadcastWsEvent(
          'support:completed',
          {
            slotId,
            studentId,
            studentName,
            groupCode,
            masteryAfterPct,
            outcomeNotes,
          },
          notifyIds
        );
      } else if (status === 'no_show') {
        // Push directly to reception_alerts so Reception calls parents
        await sbRest(
          'POST',
          'reception_alerts',
          {
            id: crypto.randomUUID(),
            teacher_id: nullIfEmpty(actor.uuid),
            group_id: nullIfEmpty(groupId),
            group_name: `${groupCode} (Support)`,
            student_id: nullIfEmpty(studentId),
            student_name: studentName,
            attendance_status: 'absent',
            reason: outcomeNotes || `Support darsiga kelmadi (${strVal(slot.slot_date)} ${strVal(slot.slot_time)})`,
            lesson_date: strVal(slot.slot_date) || getTashkentTimeMeta().tashkentDateIso,
            is_resolved: false,
          },
          'return=minimal'
        ).catch(() => {});

        broadcastWsEvent(
          'reception:alert',
          {
            type: 'support_no_show',
            slotId,
            studentId,
            studentName,
            groupCode,
            reason: outcomeNotes || 'Support darsiga kelmadi',
          },
          receptionIds
        );
      }

      return res.json({
        ok: true,
        status,
        message:
          status === 'completed'
            ? "Support darsi yakunlandi va natija ustoz hamda o'quvchiga yuborildi."
            : status === 'no_show'
              ? "Kelmadi deb qayd etildi va Reception navbatiga yuborildi."
              : 'Support yozuvi bekor qilindi.',
      });
    } catch (err: any) {
      console.error('[PATCH /api/support/slots/:slotId/complete]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Support natijasini saqlashda xatolik.' });
    }
  });
}
