import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  fetchPlatformStateFromSupabase,
  loginTeacherOnSupabase,
  verifySessionTokenInSupabase,
  refreshSessionTokenInSupabase,
  revokeSessionTokenInSupabase,
  resolveStudentUuid,
  resolveGroupUuid,
  resolveTeacherFromSupabase,
  type TeacherProfile,
} from './server/db';
import {
  initGoBackendBridge,
  proxyToGoBackend,
  getSupabaseLiveDiagnostics,
  supabaseRestFetch,
  getTashkentTimeMeta,
  extractClientMeta,
  writeSecurityAuditLog,
  formatParentDisplayName,
  isSupabaseConfigured,
} from './server/supabaseBridge';

const PORT = 3000;

declare global {
  namespace Express {
    interface Request {
      authTeacher?: TeacherProfile;
      accessToken?: string;
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Start Go Clean Architecture Backend & verify Supabase data integrity
  initGoBackendBridge().catch((err) => {
    console.error('[Go Bridge Init Error]:', err);
  });

  // Proxy all /api/v1/* requests directly to the Go Backend (chi router)
  app.use('/api/v1', (req, res) => {
    return proxyToGoBackend(req, res);
  });

  // Live Supabase Diagnostics Endpoint
  app.get('/api/supabase/diagnostics', async (_req, res) => {
    const diag = await getSupabaseLiveDiagnostics();
    return res.json(diag);
  });

  // Health & Server Time (Asia/Tashkent) Endpoint
  app.get('/api/health', (_req, res) => {
    const timeMeta = getTashkentTimeMeta();
    return res.json({
      ok: true,
      service: 'bis-teacher-platform-api',
      supabaseConnected: isSupabaseConfigured(),
      ...timeMeta,
    });
  });

  // Public Auth Endpoints (Backed 100% by Supabase users + auth_sessions_and_ip_logs)
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const { identifier, password } = req.body || {};
    const clientMeta = extractClientMeta(req);
    const result = await loginTeacherOnSupabase({
      identifier: String(identifier || ''),
      password: String(password || ''),
      clientMeta,
    });
    if (!result.ok) {
      return res.status(result.status).json({
        ok: false,
        error: result.error,
      });
    }
    return res.json({
      ok: true,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresAt: result.expiresAt,
      user: result.user,
      ...getTashkentTimeMeta(),
    });
  });

  app.post('/api/auth/refresh', async (req: Request, res: Response) => {
    const { refreshToken } = req.body || {};
    const clientMeta = extractClientMeta(req);
    const result = await refreshSessionTokenInSupabase(
      String(refreshToken || ''),
      clientMeta
    );
    if (!result.ok) {
      return res.status(result.status).json({
        ok: false,
        error: result.error,
      });
    }
    return res.json({
      ok: true,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresAt: result.expiresAt,
      user: result.user,
      ...getTashkentTimeMeta(),
    });
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : String(req.body?.accessToken || '');
    const clientMeta = extractClientMeta(req);
    if (token) {
      await revokeSessionTokenInSupabase(token, clientMeta);
    }
    return res.json({ ok: true });
  });

  // Authentication middleware verifying token in public.auth_sessions_and_ip_logs
  const requireAuth = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const clientMeta = extractClientMeta(req);

    if (token) {
      const verifiedUser = await verifySessionTokenInSupabase(token, clientMeta);
      if (verifiedUser) {
        req.authTeacher = verifiedUser;
        req.accessToken = token;
        return next();
      }
    }

    // Check if X-Teacher-ID header was explicitly supplied for internal/service calls
    const explicitTeacherHeader = String(req.headers['x-teacher-id'] || '').trim();
    if (!token && explicitTeacherHeader) {
      const teacherRow = await resolveTeacherFromSupabase(explicitTeacherHeader);
      if (teacherRow) {
        req.authTeacher = {
          id: String(teacherRow.display_code || '202601'),
          uuid: String(teacherRow.user_id),
          name: String(teacherRow.full_name),
          role: "O'qituvchi",
          branch: String(teacherRow.branch_name || 'Yunusobod filiali'),
          title: String(teacherRow.title_badge || 'IELTS 8.0'),
          phone: String(teacherRow.phone || ''),
          email: String(teacherRow.email || ''),
          avatarUrl: String(teacherRow.avatar_gcs_url || ''),
          bio: String(teacherRow.bio_text || ''),
        };
        return next();
      }
    }

    return res.status(401).json({
      ok: false,
      error: 'Avtorizatsiya talab qilinadi',
    });
  };

  app.get('/api/auth/me', requireAuth, (req: Request, res: Response) => {
    return res.json({
      ok: true,
      user: req.authTeacher,
      ...getTashkentTimeMeta(),
    });
  });

  // Full Platform State hydrated 100% live from Supabase PostgreSQL
  app.get('/api/platform/state', requireAuth, async (req: Request, res: Response) => {
    try {
      const teacherIdentifier =
        String(req.query.teacherId || '').trim() ||
        req.authTeacher?.uuid ||
        req.authTeacher?.id ||
        '202601';
      const state = await fetchPlatformStateFromSupabase(teacherIdentifier);
      return res.json(state);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Supabase state xatosi',
      });
    }
  });

  // Teacher Profile Update -> public.users
  app.put('/api/teacher', requireAuth, async (req: Request, res: Response) => {
    const patch = req.body || {};
    const clientMeta = extractClientMeta(req);
    const teacherUuid = req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

    const dbPatch: Record<string, any> = {};
    if (patch.name !== undefined) dbPatch.full_name = String(patch.name).trim();
    if (patch.phone !== undefined) dbPatch.phone = String(patch.phone).trim();
    if (patch.email !== undefined) dbPatch.email = String(patch.email).trim();
    if (patch.branch !== undefined) dbPatch.branch_name = String(patch.branch).trim();
    if (patch.title !== undefined) dbPatch.title_badge = String(patch.title).trim();
    if (patch.bio !== undefined) dbPatch.bio_text = String(patch.bio).trim();
    if (patch.avatarUrl !== undefined)
      dbPatch.avatar_gcs_url = String(patch.avatarUrl).trim();
    if (patch.payoutCardNumber !== undefined) {
      const digitsOnly = String(patch.payoutCardNumber).replace(/\D+/g, '').slice(0, 16);
      const formatted = digitsOnly.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
      dbPatch.payout_card_number = formatted || String(patch.payoutCardNumber).trim();
    }
    if (patch.telegramHandle !== undefined)
      dbPatch.telegram_handle = String(patch.telegramHandle).trim();
    if (patch.notificationsEnabled !== undefined)
      dbPatch.notifications_enabled = Boolean(patch.notificationsEnabled);
    if (patch.notifyBeforeMinutes !== undefined)
      dbPatch.notify_before_minutes = Number(patch.notifyBeforeMinutes) || 10;
    if (patch.uiThemeMode !== undefined)
      dbPatch.ui_theme_mode = String(patch.uiThemeMode);

    if (Object.keys(dbPatch).length > 0) {
      await supabaseRestFetch(`users?user_id=eq.${teacherUuid}`, {
        method: 'PATCH',
        body: dbPatch,
      });
    }

    await writeSecurityAuditLog({
      actorUserId: teacherUuid,
      actorIp: clientMeta.ipAddress,
      appMode: clientMeta.appMode,
      actionType: 'teacher_profile_updated',
      entityType: 'users',
      entityId: teacherUuid,
      summaryText: `Ustoz profili yangilandi: ${dbPatch.full_name || req.authTeacher?.name}`,
      payloadJson: dbPatch,
    });

    const state = await fetchPlatformStateFromSupabase(teacherUuid);
    return res.json({ ok: true, teacher: state.teacher });
  });

  // Teacher Notification Settings -> public.users
  app.post(
    '/api/teacher/notifications',
    requireAuth,
    async (req: Request, res: Response) => {
      const { notificationsEnabled, notifyBeforeMinutes } = req.body || {};
      const clientMeta = extractClientMeta(req);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

      const dbPatch: Record<string, any> = {};
      if (typeof notificationsEnabled === 'boolean') {
        dbPatch.notifications_enabled = notificationsEnabled;
      }
      if (typeof notifyBeforeMinutes === 'number' && notifyBeforeMinutes > 0) {
        dbPatch.notify_before_minutes = notifyBeforeMinutes;
      }

      await supabaseRestFetch(`users?user_id=eq.${teacherUuid}`, {
        method: 'PATCH',
        body: dbPatch,
      });

      await writeSecurityAuditLog({
        actorUserId: teacherUuid,
        actorIp: clientMeta.ipAddress,
        appMode: clientMeta.appMode,
        actionType: 'teacher_notifications_updated',
        entityType: 'users',
        entityId: teacherUuid,
        summaryText: `Bildirishnoma sozlamasi o'zgartirildi: ${dbPatch.notifications_enabled ? 'Yoqildi' : "O'chirildi"}`,
        payloadJson: dbPatch,
      });

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({ ok: true, teacher: state.teacher });
    }
  );

  // Groups CRUD -> public.groups
  app.post('/api/groups', requireAuth, async (req: Request, res: Response) => {
    const payload = req.body || {};
    const clientMeta = extractClientMeta(req);
    const teacherUuid =
      req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

    const cat = payload.cat || 'odd';
    const scheduleType =
      cat === 'even'
        ? 'tue_thu_sat'
        : cat === 'every'
          ? 'daily_intensive'
          : 'mon_wed_fri';

    const rawTime = String(payload.time || '14:00').trim();
    const lessonStartTime = rawTime.length === 5 ? `${rawTime}:00` : rawTime;

    const newGroupBody = {
      group_code: String(payload.name || 'ENG-NEW').trim(),
      level: 'B1_pre_intermediate',
      schedule_type: scheduleType,
      lesson_start_time: lessonStartTime,
      room_number: String(payload.room || '1-xona').trim(),
      main_teacher_id: teacherUuid,
      monthly_price_som: Number(payload.monthlyPrice || 500000),
      is_pinned: Boolean(payload.pinned),
      is_live_now: Boolean(payload.live),
      group_rating_pct: 85,
    };

    const insertRes = await supabaseRestFetch<any[]>('groups', {
      method: 'POST',
      body: newGroupBody,
    });

    await writeSecurityAuditLog({
      actorUserId: teacherUuid,
      actorIp: clientMeta.ipAddress,
      appMode: clientMeta.appMode,
      actionType: 'group_created',
      entityType: 'groups',
      entityId: insertRes.data?.[0]?.group_id || newGroupBody.group_code,
      summaryText: `Yangi guruh ochildi: ${newGroupBody.group_code}`,
      payloadJson: newGroupBody,
    });

    const state = await fetchPlatformStateFromSupabase(teacherUuid);
    const createdGroup =
      state.groups.find((g) => g.name === newGroupBody.group_code) ||
      state.groups[state.groups.length - 1];
    return res.json({ ok: true, group: createdGroup, groups: state.groups });
  });

  app.put('/api/groups/:id', requireAuth, async (req: Request, res: Response) => {
    const groupUuid = await resolveGroupUuid(req.params.id);
    const patch = req.body || {};
    const clientMeta = extractClientMeta(req);
    const teacherUuid =
      req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

    if (!groupUuid) {
      return res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
    }

    const dbPatch: Record<string, any> = {};
    if (patch.name !== undefined) dbPatch.group_code = String(patch.name).trim();
    if (patch.room !== undefined) dbPatch.room_number = String(patch.room).trim();
    if (patch.time !== undefined) {
      const t = String(patch.time).trim();
      dbPatch.lesson_start_time = t.length === 5 ? `${t}:00` : t;
    }
    if (patch.cat !== undefined) {
      dbPatch.schedule_type =
        patch.cat === 'even'
          ? 'tue_thu_sat'
          : patch.cat === 'every'
            ? 'daily_intensive'
            : 'mon_wed_fri';
    }
    if (patch.monthlyPrice !== undefined) {
      dbPatch.monthly_price_som = Number(patch.monthlyPrice) || 500000;
    }
    if (patch.pinned !== undefined) dbPatch.is_pinned = Boolean(patch.pinned);
    if (patch.live !== undefined) dbPatch.is_live_now = Boolean(patch.live);

    if (Object.keys(dbPatch).length > 0) {
      await supabaseRestFetch(`groups?group_id=eq.${groupUuid}`, {
        method: 'PATCH',
        body: dbPatch,
      });
    }

    await writeSecurityAuditLog({
      actorUserId: teacherUuid,
      actorIp: clientMeta.ipAddress,
      appMode: clientMeta.appMode,
      actionType: 'group_updated',
      entityType: 'groups',
      entityId: groupUuid,
      summaryText: `Guruh yangilandi: ${req.params.id}`,
      payloadJson: dbPatch,
    });

    const state = await fetchPlatformStateFromSupabase(teacherUuid);
    const updatedGroup = state.groups.find((g) => g.uuid === groupUuid);
    return res.json({ ok: true, group: updatedGroup, groups: state.groups });
  });

  app.post(
    '/api/groups/:id/toggle-pin',
    requireAuth,
    async (req: Request, res: Response) => {
      const groupUuid = await resolveGroupUuid(req.params.id);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      if (!groupUuid) {
        return res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      }
      const grpRes = await supabaseRestFetch<any[]>(
        `groups?group_id=eq.${groupUuid}&select=is_pinned&limit=1`
      );
      const nextPinned = !Boolean(grpRes.data?.[0]?.is_pinned);
      await supabaseRestFetch(`groups?group_id=eq.${groupUuid}`, {
        method: 'PATCH',
        body: { is_pinned: nextPinned },
      });
      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      const group = state.groups.find((g) => g.uuid === groupUuid);
      return res.json({ ok: true, group, groups: state.groups });
    }
  );

  app.post(
    '/api/groups/:id/toggle-live',
    requireAuth,
    async (req: Request, res: Response) => {
      const groupUuid = await resolveGroupUuid(req.params.id);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      if (!groupUuid) {
        return res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      }
      const grpRes = await supabaseRestFetch<any[]>(
        `groups?group_id=eq.${groupUuid}&select=is_live_now&limit=1`
      );
      const nextLive = !Boolean(grpRes.data?.[0]?.is_live_now);

      // If turning live ON, turn live OFF on other groups of this teacher first
      if (nextLive) {
        await supabaseRestFetch(`groups?main_teacher_id=eq.${teacherUuid}`, {
          method: 'PATCH',
          body: { is_live_now: false },
        });
      }
      await supabaseRestFetch(`groups?group_id=eq.${groupUuid}`, {
        method: 'PATCH',
        body: { is_live_now: nextLive },
      });

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      const group = state.groups.find((g) => g.uuid === groupUuid);
      return res.json({ ok: true, group, groups: state.groups });
    }
  );

  app.post(
    '/api/groups/:id/close-lesson',
    requireAuth,
    async (req: Request, res: Response) => {
      const groupUuid = await resolveGroupUuid(req.params.id);
      const clientMeta = extractClientMeta(req);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      if (!groupUuid) {
        return res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      }

      await supabaseRestFetch(`groups?group_id=eq.${groupUuid}`, {
        method: 'PATCH',
        body: { is_live_now: false },
      });

      // Lock latest lesson schedule for this group
      await supabaseRestFetch(`group_lesson_schedule?group_id=eq.${groupUuid}`, {
        method: 'PATCH',
        body: { is_attendance_locked: true },
      });

      // Decrement remaining_paid_lessons by 1 for enrolled students who attended
      const enrRes = await supabaseRestFetch<any[]>(
        `group_enrollments?group_id=eq.${groupUuid}&select=enrollment_id,remaining_paid_lessons,payment_status`
      );
      for (const enr of enrRes.data || []) {
        const curRem = Number(enr.remaining_paid_lessons ?? 0);
        if (curRem > 0) {
          const nextRem = Math.max(0, curRem - 1);
          await supabaseRestFetch(
            `group_enrollments?enrollment_id=eq.${enr.enrollment_id}`,
            {
              method: 'PATCH',
              body: {
                remaining_paid_lessons: nextRem,
                ...(nextRem === 0 ? { payment_status: 'overdue_debt' } : {}),
              },
            }
          );
        }
      }

      await writeSecurityAuditLog({
        actorUserId: teacherUuid,
        actorIp: clientMeta.ipAddress,
        appMode: clientMeta.appMode,
        actionType: 'lesson_closed',
        entityType: 'groups',
        entityId: groupUuid,
        summaryText: `Guruh darsi yakunlandi va davomat qulflandi (${req.params.id})`,
      });

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({
        ok: true,
        groups: state.groups,
        students: state.students,
      });
    }
  );

  // Students CRUD -> public.users + public.student_parent_contacts + public.group_enrollments
  app.post('/api/students', requireAuth, async (req: Request, res: Response) => {
    const payload = req.body || {};
    const clientMeta = extractClientMeta(req);
    const teacherUuid =
      req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

    const groupUuid =
      (await resolveGroupUuid(payload.groupId || payload.group || 'ENG-512')) ||
      '4c6d44c1-2802-4aa1-a867-c526196851c8';

    const newUserId = crypto.randomUUID();
    const fullName = String(payload.name || "Yangi o'quvchi").trim();
    const phone = String(payload.phone || '+998 90 000 00 00').trim();

    await supabaseRestFetch('users', {
      method: 'POST',
      body: {
        user_id: newUserId,
        full_name: fullName,
        role: 'student',
        phone,
        is_active: true,
      },
    });

    const fatherName = String(payload.fatherName || payload.parentName || '').trim();
    const fatherPhone = String(payload.fatherPhone || payload.parentPhone || '').trim();
    const motherName = String(payload.motherName || '').trim();
    const motherPhone = String(payload.motherPhone || '').trim();
    const primaryRel = String(payload.primaryParentRelation || 'father').trim();
    const parentTelegram = String(payload.parentTelegram || '').trim();

    await supabaseRestFetch('student_parent_contacts', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=representation',
      body: {
        student_id: newUserId,
        father_name: fatherName || null,
        father_phone: fatherPhone || null,
        mother_name: motherName || null,
        mother_phone: motherPhone || null,
        primary_parent_relation: primaryRel,
        parent_telegram: parentTelegram || null,
      },
    });

    const isTrial = Boolean(payload.isTrial);
    const statusTag = isTrial ? 'trial_period' : 'active';
    const isPaid = payload.pay !== 'debt';
    const quota = Number(payload.monthlyLessonsQuota || 12);
    const remainingLessons = isPaid
      ? Number(payload.remainingPaidLessons ?? quota)
      : 0;

    await supabaseRestFetch('group_enrollments', {
      method: 'POST',
      body: {
        group_id: groupUuid,
        student_id: newUserId,
        status_tag: statusTag,
        rolling_rating_pct: Number(payload.rating ?? 80),
        payment_status: isPaid ? 'paid' : 'overdue_debt',
        paid_until_date:
          payload.paidUntil ||
          new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
            .toISOString()
            .slice(0, 10),
        last_payment_date: new Date().toISOString().slice(0, 10),
        remaining_paid_lessons: remainingLessons,
        monthly_lessons_quota: quota,
        debt_amount_som: isPaid ? 0 : Number(payload.debtAmount || 500000),
        is_xavf_flagged: Boolean(payload.flagged || payload.isXavfFlagged),
        is_nazorat_flagged: Boolean(payload.warned || payload.isNazoratFlagged),
        main_weak_topic: String(payload.weakTopic || 'Grammatika'),
      },
    });

    await writeSecurityAuditLog({
      actorUserId: teacherUuid,
      actorIp: clientMeta.ipAddress,
      appMode: clientMeta.appMode,
      actionType: 'student_created',
      entityType: 'users',
      entityId: newUserId,
      summaryText: `Yangi o'quvchi qo'shildi: ${fullName}`,
    });

    const state = await fetchPlatformStateFromSupabase(teacherUuid);
    const student = state.students.find((s) => s.uuid === newUserId);
    return res.json({ ok: true, student, students: state.students });
  });

  app.put('/api/students/:id', requireAuth, async (req: Request, res: Response) => {
    const stuUuid = resolveStudentUuid(req.params.id);
    const patch = req.body || {};
    const clientMeta = extractClientMeta(req);
    const teacherUuid =
      req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

    // 1. Update public.users if name or phone changed
    const userPatch: Record<string, any> = {};
    if (patch.name !== undefined) userPatch.full_name = String(patch.name).trim();
    if (patch.phone !== undefined) userPatch.phone = String(patch.phone).trim();
    if (Object.keys(userPatch).length > 0) {
      await supabaseRestFetch(`users?user_id=eq.${stuUuid}`, {
        method: 'PATCH',
        body: userPatch,
      });
    }

    // 2. Update public.group_enrollments if flags, rating, payment, or group changed
    const enrPatch: Record<string, any> = {};
    if (patch.flagged !== undefined || patch.isXavfFlagged !== undefined) {
      const nextXavf = Boolean(patch.isXavfFlagged ?? patch.flagged);
      enrPatch.is_xavf_flagged = nextXavf;
    }
    if (patch.warned !== undefined || patch.isNazoratFlagged !== undefined) {
      const nextNazorat = Boolean(patch.isNazoratFlagged ?? patch.warned);
      enrPatch.is_nazorat_flagged = nextNazorat;
    }
    if (patch.rating !== undefined) {
      enrPatch.rolling_rating_pct = Number(patch.rating);
    }
    if (patch.weakTopic !== undefined) {
      enrPatch.main_weak_topic = String(patch.weakTopic);
    }
    if (patch.remainingPaidLessons !== undefined) {
      enrPatch.remaining_paid_lessons = Number(patch.remainingPaidLessons);
    }
    if (patch.paidUntil !== undefined) {
      enrPatch.paid_until_date = patch.paidUntil;
    }
    if (patch.pay !== undefined) {
      enrPatch.payment_status = patch.pay === 'paid' ? 'paid' : 'overdue_debt';
    }
    if (patch.isTrial !== undefined) {
      enrPatch.status_tag = patch.isTrial ? 'trial_period' : 'active';
    } else if (enrPatch.is_xavf_flagged === true) {
      enrPatch.status_tag = 'risk_group';
    } else if (enrPatch.is_xavf_flagged === false && patch.statusTag === undefined) {
      // Restore status_tag based on rating
      const curEnr = await supabaseRestFetch<any[]>(
        `group_enrollments?student_id=eq.${stuUuid}&select=rolling_rating_pct&limit=1`
      );
      const r = Number(curEnr.data?.[0]?.rolling_rating_pct ?? 80);
      enrPatch.status_tag = r >= 80 ? 'excellent' : r < 60 ? 'red_list' : 'active';
    }

    if (Object.keys(enrPatch).length > 0) {
      await supabaseRestFetch(`group_enrollments?student_id=eq.${stuUuid}`, {
        method: 'PATCH',
        body: enrPatch,
      });
    }

    // 3. Update parent contacts if provided
    if (
      patch.fatherName !== undefined ||
      patch.fatherPhone !== undefined ||
      patch.motherName !== undefined ||
      patch.motherPhone !== undefined ||
      patch.parentTelegram !== undefined ||
      patch.primaryParentRelation !== undefined
    ) {
      const curContactRes = await supabaseRestFetch<any[]>(
        `student_parent_contacts?student_id=eq.${stuUuid}&select=*&limit=1`
      );
      const curContact = curContactRes.data?.[0] || {};
      await supabaseRestFetch('student_parent_contacts', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: {
          student_id: stuUuid,
          father_name:
            patch.fatherName !== undefined
              ? patch.fatherName
              : curContact.father_name || null,
          father_phone:
            patch.fatherPhone !== undefined
              ? patch.fatherPhone
              : curContact.father_phone || null,
          mother_name:
            patch.motherName !== undefined
              ? patch.motherName
              : curContact.mother_name || null,
          mother_phone:
            patch.motherPhone !== undefined
              ? patch.motherPhone
              : curContact.mother_phone || null,
          primary_parent_relation:
            patch.primaryParentRelation !== undefined
              ? patch.primaryParentRelation
              : curContact.primary_parent_relation || 'father',
          parent_telegram:
            patch.parentTelegram !== undefined
              ? patch.parentTelegram
              : curContact.parent_telegram || null,
          updated_at: new Date().toISOString(),
        },
      });
    }

    await writeSecurityAuditLog({
      actorUserId: teacherUuid,
      actorIp: clientMeta.ipAddress,
      appMode: clientMeta.appMode,
      actionType: 'student_updated',
      entityType: 'group_enrollments',
      entityId: stuUuid,
      summaryText: `O'quvchi ma'lumotlari yangilandi (${stuUuid})`,
      payloadJson: { ...userPatch, ...enrPatch },
    });

    const state = await fetchPlatformStateFromSupabase(teacherUuid);
    const student = state.students.find((s) => s.uuid === stuUuid);
    return res.json({ ok: true, student, students: state.students });
  });

  // Dedicated endpoint for XAVF / NAZORAT flags -> public.group_enrollments
  app.put(
    '/api/students/:id/flags',
    requireAuth,
    async (req: Request, res: Response) => {
      const stuUuid = resolveStudentUuid(req.params.id);
      const { flagged, warned, isXavfFlagged, isNazoratFlagged } = req.body || {};
      const clientMeta = extractClientMeta(req);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

      const curRes = await supabaseRestFetch<any[]>(
        `group_enrollments?student_id=eq.${stuUuid}&select=*&limit=1`
      );
      const cur = curRes.data?.[0];
      if (!cur) {
        return res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      }

      const nextXavf =
        isXavfFlagged !== undefined
          ? Boolean(isXavfFlagged)
          : flagged !== undefined
            ? Boolean(flagged)
            : Boolean(cur.is_xavf_flagged);
      const nextNazorat =
        isNazoratFlagged !== undefined
          ? Boolean(isNazoratFlagged)
          : warned !== undefined
            ? Boolean(warned)
            : Boolean(cur.is_nazorat_flagged);

      const rating = Number(cur.rolling_rating_pct || 75);
      const nextStatusTag = nextXavf
        ? 'risk_group'
        : rating < 60
          ? 'red_list'
          : rating >= 80
            ? 'excellent'
            : 'active';

      await supabaseRestFetch(`group_enrollments?student_id=eq.${stuUuid}`, {
        method: 'PATCH',
        body: {
          is_xavf_flagged: nextXavf,
          is_nazorat_flagged: nextNazorat,
          status_tag: nextStatusTag,
        },
      });

      await writeSecurityAuditLog({
        actorUserId: teacherUuid,
        actorIp: clientMeta.ipAddress,
        appMode: clientMeta.appMode,
        actionType: 'student_flags_updated',
        entityType: 'group_enrollments',
        entityId: stuUuid,
        summaryText: `O'quvchi Xavf/Nazorat holati o'zgartirildi: Xavf=${nextXavf}, Nazorat=${nextNazorat}`,
        payloadJson: { is_xavf_flagged: nextXavf, is_nazorat_flagged: nextNazorat },
      });

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      const student = state.students.find((s) => s.uuid === stuUuid);
      return res.json({ ok: true, student, students: state.students });
    }
  );

  // Attendance Endpoint with 2nd-Click Override Confirmation -> public.lesson_student_records
  app.put(
    '/api/students/:id/attendance',
    requireAuth,
    async (req: Request, res: Response) => {
      const stuUuid = resolveStudentUuid(req.params.id);
      const { attendance, reason, confirmOverride } = req.body || {};
      const clientMeta = extractClientMeta(req);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

      const recRes = await supabaseRestFetch<any[]>(
        `lesson_student_records?student_id=eq.${stuUuid}&order=updated_at.desc&limit=1`
      );
      const existingRec = recRes.data?.[0];

      if (existingRec) {
        const currentCount = Number(existingRec.attendance_change_count || 0);
        const statusChanged = existingRec.attendance !== attendance;
        const nextCount = statusChanged ? currentCount + 1 : currentCount;

        if (statusChanged && currentCount >= 1 && !confirmOverride) {
          return res.status(409).json({
            ok: false,
            requiresOverrideConfirmation: true,
            message:
              "Siz davomatni 2-marta o'zgartiryapsiz. Haqiqatan ham o'zgartirmoqchimisiz?",
          });
        }

        await supabaseRestFetch(
          `lesson_student_records?record_id=eq.${existingRec.record_id}`,
          {
            method: 'PATCH',
            body: {
              attendance: String(attendance || 'present'),
              attendance_reason: reason !== undefined ? String(reason) : existingRec.attendance_reason,
              attendance_change_count: nextCount,
              last_override_confirmed:
                confirmOverride ? true : Boolean(existingRec.last_override_confirmed),
              updated_at: new Date().toISOString(),
            },
          }
        );

        await writeSecurityAuditLog({
          actorUserId: teacherUuid,
          actorIp: clientMeta.ipAddress,
          appMode: clientMeta.appMode,
          actionType:
            nextCount >= 2
              ? 'attendance_override_confirmed'
              : 'attendance_marked',
          entityType: 'lesson_student_records',
          entityId: existingRec.record_id,
          summaryText: `Davomat belgilandi (${stuUuid}): ${attendance} (o'zgarish #${nextCount})`,
          payloadJson: {
            studentId: stuUuid,
            attendance,
            reason,
            changeCount: nextCount,
            confirmOverride: Boolean(confirmOverride),
          },
        });
      } else {
        // Find a schedule_id for the student's group
        const enrRes = await supabaseRestFetch<any[]>(
          `group_enrollments?student_id=eq.${stuUuid}&select=group_id,rolling_rating_pct&limit=1`
        );
        const groupId =
          enrRes.data?.[0]?.group_id || '4c6d44c1-2802-4aa1-a867-c526196851c8';
        const schRes = await supabaseRestFetch<any[]>(
          `group_lesson_schedule?group_id=eq.${groupId}&limit=1`
        );
        const scheduleId =
          schRes.data?.[0]?.schedule_id ||
          'f25f313e-2222-4ef8-bb6d-6bb9bd380222';
        const score = Number(enrRes.data?.[0]?.rolling_rating_pct || 80);

        await supabaseRestFetch('lesson_student_records', {
          method: 'POST',
          body: {
            schedule_id: scheduleId,
            student_id: stuUuid,
            attendance: String(attendance || 'present'),
            attendance_reason: String(reason || ''),
            attendance_change_count: 1,
            last_override_confirmed: Boolean(confirmOverride),
            activity_grade_1_5: 5,
            teacher_bonus_coins: 15,
            ai_homework_score_pct: score,
            daily_composite_circle_score: score,
          },
        });
      }

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      const student = state.students.find((s) => s.uuid === stuUuid);
      return res.json({ ok: true, student });
    }
  );

  app.put(
    '/api/students/:id/grade',
    requireAuth,
    async (req: Request, res: Response) => {
      const stuUuid = resolveStudentUuid(req.params.id);
      const { grade } = req.body || {};
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

      const recRes = await supabaseRestFetch<any[]>(
        `lesson_student_records?student_id=eq.${stuUuid}&order=updated_at.desc&limit=1`
      );
      if (recRes.data?.[0]) {
        await supabaseRestFetch(
          `lesson_student_records?record_id=eq.${recRes.data[0].record_id}`,
          {
            method: 'PATCH',
            body: {
              activity_grade_1_5: Math.max(1, Math.min(5, Number(grade) || 5)),
              updated_at: new Date().toISOString(),
            },
          }
        );
      }

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      const student = state.students.find((s) => s.uuid === stuUuid);
      return res.json({ ok: true, student });
    }
  );

  app.post(
    '/api/students/:id/coins',
    requireAuth,
    async (req: Request, res: Response) => {
      const stuUuid = resolveStudentUuid(req.params.id);
      const { delta = 5 } = req.body || {};
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

      const recRes = await supabaseRestFetch<any[]>(
        `lesson_student_records?student_id=eq.${stuUuid}&order=updated_at.desc&limit=1`
      );
      if (recRes.data?.[0]) {
        const curCoins = Number(recRes.data[0].teacher_bonus_coins || 0);
        await supabaseRestFetch(
          `lesson_student_records?record_id=eq.${recRes.data[0].record_id}`,
          {
            method: 'PATCH',
            body: {
              teacher_bonus_coins: Math.max(0, curCoins + Number(delta)),
              updated_at: new Date().toISOString(),
            },
          }
        );
      }

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      const student = state.students.find((s) => s.uuid === stuUuid);
      return res.json({
        ok: true,
        student,
        coinsLog: state.coinsLog,
      });
    }
  );

  // Student & Parent Contact Update -> public.users + public.student_parent_contacts
  app.put(
    '/api/students/:id/contact',
    requireAuth,
    async (req: Request, res: Response) => {
      const stuUuid = resolveStudentUuid(req.params.id);
      const {
        name,
        phone,
        parentName,
        parentPhone,
        fatherName,
        fatherPhone,
        motherName,
        motherPhone,
        primaryParentRelation,
        parentTelegram,
      } = req.body || {};
      const clientMeta = extractClientMeta(req);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

      const userPatch: Record<string, any> = {};
      if (typeof name === 'string' && name.trim())
        userPatch.full_name = name.trim();
      if (typeof phone === 'string' && phone.trim())
        userPatch.phone = phone.trim();
      if (Object.keys(userPatch).length > 0) {
        await supabaseRestFetch(`users?user_id=eq.${stuUuid}`, {
          method: 'PATCH',
          body: userPatch,
        });
      }

      const curContactRes = await supabaseRestFetch<any[]>(
        `student_parent_contacts?student_id=eq.${stuUuid}&select=*&limit=1`
      );
      const curContact = curContactRes.data?.[0] || {};

      const nextFatherName =
        fatherName !== undefined
          ? String(fatherName).trim()
          : curContact.father_name || (parentName ? String(parentName).replace(/\s*\(.*?\)\s*$/, '').trim() : '');
      const nextFatherPhone =
        fatherPhone !== undefined
          ? String(fatherPhone).trim()
          : curContact.father_phone || (parentPhone ? String(parentPhone).trim() : '');
      const nextMotherName =
        motherName !== undefined
          ? String(motherName).trim()
          : curContact.mother_name || '';
      const nextMotherPhone =
        motherPhone !== undefined
          ? String(motherPhone).trim()
          : curContact.mother_phone || '';
      const nextPrimaryRel =
        primaryParentRelation !== undefined
          ? String(primaryParentRelation).trim()
          : curContact.primary_parent_relation ||
            (nextMotherName && !nextFatherName ? 'mother' : 'father');
      const nextTelegram =
        parentTelegram !== undefined
          ? String(parentTelegram).trim()
          : curContact.parent_telegram || '';

      await supabaseRestFetch('student_parent_contacts', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: {
          student_id: stuUuid,
          father_name: nextFatherName || null,
          father_phone: nextFatherPhone || null,
          mother_name: nextMotherName || null,
          mother_phone: nextMotherPhone || null,
          primary_parent_relation: nextPrimaryRel,
          parent_telegram: nextTelegram || null,
          updated_at: new Date().toISOString(),
        },
      });

      await writeSecurityAuditLog({
        actorUserId: teacherUuid,
        actorIp: clientMeta.ipAddress,
        appMode: clientMeta.appMode,
        actionType: 'student_contact_updated',
        entityType: 'student_parent_contacts',
        entityId: stuUuid,
        summaryText: `O'quvchi va ota-ona aloqa ma'lumotlari saqlandi (${formatParentDisplayName({
          father_name: nextFatherName,
          mother_name: nextMotherName,
          primary_parent_relation: nextPrimaryRel,
        })})`,
      });

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      const student = state.students.find((s) => s.uuid === stuUuid);
      return res.json({ ok: true, student });
    }
  );

  // Record Monthly Tuition Payment -> public.student_tuition_payments + public.group_enrollments
  app.post(
    '/api/students/:id/payment',
    requireAuth,
    async (req: Request, res: Response) => {
      const stuUuid = resolveStudentUuid(req.params.id);
      const { amount, paidUntil, remainingPaidLessons } = req.body || {};
      const clientMeta = extractClientMeta(req);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

      const enrRes = await supabaseRestFetch<any[]>(
        `group_enrollments?student_id=eq.${stuUuid}&select=*&limit=1`
      );
      const enr = enrRes.data?.[0];
      if (!enr) {
        return res.status(404).json({ ok: false, error: "O'quvchi topilmadi" });
      }

      const grpRes = await supabaseRestFetch<any[]>(
        `groups?group_id=eq.${enr.group_id}&select=*&limit=1`
      );
      const grp = grpRes.data?.[0];
      const quota =
        Number(enr.monthly_lessons_quota) ||
        (grp?.schedule_type === 'daily_intensive' ? 20 : 12);
      const nextRemaining =
        remainingPaidLessons !== undefined
          ? Number(remainingPaidLessons)
          : quota;
      const paymentAmount =
        Number(amount) || Number(grp?.monthly_price_som || 500000);
      const nextPaidUntil =
        paidUntil ||
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10);
      const todayIso = getTashkentTimeMeta().tashkentDateIso;

      await supabaseRestFetch(`group_enrollments?student_id=eq.${stuUuid}`, {
        method: 'PATCH',
        body: {
          payment_status: 'paid',
          paid_until_date: nextPaidUntil,
          last_payment_date: todayIso,
          remaining_paid_lessons: nextRemaining,
          monthly_lessons_quota: quota,
          debt_amount_som: 0,
        },
      });

      await supabaseRestFetch('student_tuition_payments', {
        method: 'POST',
        body: {
          student_id: stuUuid,
          group_id: enr.group_id,
          amount_uzs: paymentAmount,
          coverage_start_date: todayIso,
          coverage_end_date: nextPaidUntil,
        },
      });

      await writeSecurityAuditLog({
        actorUserId: teacherUuid,
        actorIp: clientMeta.ipAddress,
        appMode: clientMeta.appMode,
        actionType: 'tuition_payment_recorded',
        entityType: 'student_tuition_payments',
        entityId: stuUuid,
        summaryText: `Oylik to'lov qabul qilindi: ${paymentAmount.toLocaleString()} so'm (${nextRemaining} dars)`,
        payloadJson: {
          studentId: stuUuid,
          amount: paymentAmount,
          paidUntil: nextPaidUntil,
          remainingPaidLessons: nextRemaining,
        },
      });

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      const student = state.students.find((s) => s.uuid === stuUuid);
      return res.json({
        ok: true,
        student,
        paymentEntry: state.paymentHistory[0],
        paymentHistory: state.paymentHistory,
        receptionGateAlerts: state.receptionGateAlerts,
      });
    }
  );

  app.delete(
    '/api/students/:id',
    requireAuth,
    async (req: Request, res: Response) => {
      const stuUuid = resolveStudentUuid(req.params.id);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      await supabaseRestFetch(`group_enrollments?student_id=eq.${stuUuid}`, {
        method: 'DELETE',
      });
      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({ ok: true, students: state.students });
    }
  );

  // Reception Gate Alerts -> public.support_and_reception_tickets
  app.post(
    '/api/reception-alerts',
    requireAuth,
    async (req: Request, res: Response) => {
      const { studentId, reason } = req.body || {};
      const stuUuid = resolveStudentUuid(studentId);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

      const enrRes = await supabaseRestFetch<any[]>(
        `group_enrollments?student_id=eq.${stuUuid}&select=group_id&limit=1`
      );
      const groupId =
        enrRes.data?.[0]?.group_id || 'b6f8b898-ddb3-4f02-a97a-234bb6b74b1b';

      await supabaseRestFetch('support_and_reception_tickets', {
        method: 'POST',
        body: {
          ticket_type: 'debtor_notification',
          student_id: stuUuid,
          group_id: groupId,
          issued_by_teacher_id: teacherUuid,
          Weak_topic_or_reason:
            reason ||
            "To'lov muddati o'tgan — Reception turniketida ogohlantirilsin",
          status: 'open',
        },
      });

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({
        ok: true,
        alert: state.receptionGateAlerts[0],
        receptionGateAlerts: state.receptionGateAlerts,
      });
    }
  );

  app.put(
    '/api/reception-alerts/:id/status',
    requireAuth,
    async (req: Request, res: Response) => {
      const { status } = req.body || {};
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      const dbStatus = status === 'resolved' ? 'resolved' : 'in_progress';
      await supabaseRestFetch(
        `support_and_reception_tickets?ticket_id=eq.${req.params.id}`,
        {
          method: 'PATCH',
          body: { status: dbStatus },
        }
      );
      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({
        ok: true,
        receptionGateAlerts: state.receptionGateAlerts,
      });
    }
  );

  // Support Teacher Dispatch -> public.support_and_reception_tickets
  app.post(
    '/api/support-dispatch',
    requireAuth,
    async (req: Request, res: Response) => {
      const { studentId, weakTopic, dispatchType } = req.body || {};
      const stuUuid = resolveStudentUuid(studentId);
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

      const enrRes = await supabaseRestFetch<any[]>(
        `group_enrollments?student_id=eq.${stuUuid}&select=group_id,main_weak_topic&limit=1`
      );
      const groupId =
        enrRes.data?.[0]?.group_id || '4c6d44c1-2802-4aa1-a867-c526196851c8';
      const ticketType =
        dispatchType === 'immediate'
          ? 'send_to_support_now'
          : dispatchType === 'ai_auto'
            ? 'ai_auto_support_booking'
            : 'after_class_support_booking';

      await supabaseRestFetch('support_and_reception_tickets', {
        method: 'POST',
        body: {
          ticket_type: ticketType,
          student_id: stuUuid,
          group_id: groupId,
          issued_by_teacher_id: teacherUuid,
          assigned_support_teacher_id: 'c2eedd77-7e2d-4ef8-bb6d-6bb9bd380c33',
          Weak_topic_or_reason:
            weakTopic || enrRes.data?.[0]?.main_weak_topic || 'Grammatika',
          status: 'open',
          scheduled_slot_time: new Date().toISOString(),
        },
      });

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({
        ok: true,
        entry: state.supportDispatchQueue[0],
        supportDispatchQueue: state.supportDispatchQueue,
      });
    }
  );

  app.put(
    '/api/support-dispatch/:id/status',
    requireAuth,
    async (req: Request, res: Response) => {
      const { status } = req.body || {};
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      const dbStatus = status === 'completed' ? 'resolved' : 'in_progress';
      await supabaseRestFetch(
        `support_and_reception_tickets?ticket_id=eq.${req.params.id}`,
        {
          method: 'PATCH',
          body: { status: dbStatus },
        }
      );
      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({
        ok: true,
        supportDispatchQueue: state.supportDispatchQueue,
      });
    }
  );

  // Notifications -> public.teacher_notifications
  app.post(
    '/api/notifications/mark-all-read',
    requireAuth,
    async (req: Request, res: Response) => {
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      await supabaseRestFetch(
        `teacher_notifications?teacher_id=eq.${teacherUuid}`,
        {
          method: 'PATCH',
          body: { is_read: true, read_at: new Date().toISOString() },
        }
      );
      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({ ok: true, notifications: state.notifications });
    }
  );

  app.post(
    '/api/notifications/:id/read',
    requireAuth,
    async (req: Request, res: Response) => {
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      await supabaseRestFetch(
        `teacher_notifications?notification_id=eq.${req.params.id}`,
        {
          method: 'PATCH',
          body: { is_read: true, read_at: new Date().toISOString() },
        }
      );
      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({ ok: true, notifications: state.notifications });
    }
  );

  // Chat Messages -> public.group_contextual_messages
  app.post(
    '/api/chat/:chatKey/messages',
    requireAuth,
    async (req: Request, res: Response) => {
      const { text } = req.body || {};
      const teacherUuid =
        req.authTeacher?.uuid || 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      const groupUuid =
        (await resolveGroupUuid(req.params.chatKey)) ||
        '4c6d44c1-2802-4aa1-a867-c526196851c8';

      await supabaseRestFetch('group_contextual_messages', {
        method: 'POST',
        body: {
          group_id: groupUuid,
          sender_id: teacherUuid,
          message_text: String(text || '').trim(),
          context_tag: 'Group Chat',
        },
      });

      const state = await fetchPlatformStateFromSupabase(teacherUuid);
      return res.json({
        ok: true,
        messages: state.chatMessages[req.params.chatKey] || [],
      });
    }
  );

  // Vite middleware in dev
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BIS Teacher Platform server running on http://localhost:${PORT}`);
  });
}

startServer();
