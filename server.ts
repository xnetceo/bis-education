import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { GoogleGenAI } from '@google/genai';
import {
  loadDatabase,
  getDatabaseState,
  authenticateTeacherInDb,
  getUserBySessionTokenInDb,
  revokeSessionTokenInDb,
  changeTeacherPasswordInDb,
  createGroupInDb,
  updateGroupInDb,
  toggleGroupPinInDb,
  deleteGroupInDb,
  createStudentInDb,
  updateStudentInDb,
  updateStudentContactInDb,
  updateStudentAttendanceInDb,
  markGroupPresentInDb,
  toggleGroupLiveInDb,
  updateStudentActivityInDb,
  addStudentCoinsInDb,
  recordStudentPaymentInDb,
  createReceptionAlertInDb,
  createBatchReceptionAlertsInDb,
  saveTeacherProfileInDb,
  toggleStudentFlagInDb,
  dispatchSupportTicketInDb,
  updateSupportTicketStatusInDb,
  recordTeacherActionInDb,
  deleteStudentFromDb,
  restoreStudentInDb,
} from './server/db.js';
import {
  type DbUserRecord,
  PRIMARY_TEACHER_UUID,
  resolveCanonicalTeacherId,
  buildAiPlatformContextPrompt,
  answerFromPlatformData,
  evaluateLessonStartEligibility,
  evaluateAttendanceEligibility,
} from './src/features/finance/financeUtils.js';
import {
  buildMultiRoleReceptionOverview,
  getSupabaseLiveDiagnostics,
  resolveSupabaseCredentials,
  syncDatabaseToSupabase,
  uploadAvatarDataUrlToSupabase,
} from './server/supabaseBridge.js';

const GO_BACKEND_PORT = process.env.GO_PORT || '4080';

function startGoBackendDaemon(): void {
  const binPath = path.resolve(process.cwd(), 'backend/bin/bis-api');
  if (!fs.existsSync(binPath)) {
    return;
  }
  const creds = resolveSupabaseCredentials();
  const child = spawn(binPath, [], {
    cwd: path.resolve(process.cwd(), 'backend'),
    env: {
      ...process.env,
      GO_PORT: GO_BACKEND_PORT,
      PORT: GO_BACKEND_PORT,
      SUPABASE_URL: creds.baseUrl || process.env.SUPABASE_URL || '',
      SUPABASE_SERVICE_ROLE_KEY:
        creds.serviceRoleKey || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
      SUPABASE_ANON_KEY: creds.anonKey || process.env.SUPABASE_ANON_KEY || '',
      SUPABASE_JWT_SECRET:
        process.env.SUPABASE_JWT_SECRET || 'bis-supabase-jwt-secret',
    },
    stdio: 'inherit',
  });
  child.on('error', (err) => {
    console.error('[Go Backend] Failed to start:', err.message);
  });
}

interface AuthenticatedRequest extends express.Request {
  teacherId?: string;
  authUser?: Omit<DbUserRecord, 'password'>;
}

function extractBearerToken(req: express.Request): string {
  const authHeader = req.header('authorization') || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) return '';
  return authHeader.slice(7).trim();
}

function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const token = extractBearerToken(req);
  const authUser = getUserBySessionTokenInDb(token);
  if (!authUser) {
    res.status(401).json({
      ok: false,
      message: "Sessiya topilmadi yoki muddati tugagan. Qaytadan tizimga kiring.",
    });
    return;
  }
  const authedReq = req as AuthenticatedRequest;
  authedReq.teacherId = resolveCanonicalTeacherId(authUser.id);
  authedReq.authUser = authUser;
  next();
}

function getReqTeacherId(req: express.Request): string {
  return resolveCanonicalTeacherId((req as AuthenticatedRequest).teacherId || '202601');
}

async function generateAiAnswerFromBackend(
  teacherId: string,
  userPrompt: string,
  historyMessages: Array<{ role: string; content: string }>
): Promise<{ reply: string; source: 'gemini' | 'nvidia' | 'database' }> {
  const db = getDatabaseState(teacherId);
  const systemInstruction = buildAiPlatformContextPrompt(
    db.groups,
    db.students,
    db.teacher
  );

  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey && geminiKey.trim().length > 10) {
    try {
      const ai = new GoogleGenAI({
        apiKey: geminiKey.trim(),
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const conversationTranscript = historyMessages
        .slice(-8)
        .map((m) => `${m.role === 'assistant' ? 'AI' : 'Ustoz'}: ${m.content}`)
        .join('\n');

      const fullPrompt = conversationTranscript
        ? `${conversationTranscript}\nUstoz: ${userPrompt}`
        : userPrompt;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: fullPrompt,
        config: {
          systemInstruction,
        },
      });

      const text = response.text?.trim();
      if (text) {
        return { reply: text, source: 'gemini' };
      }
    } catch {
      // Fall through to database engine
    }
  }

  const dbReply = answerFromPlatformData(
    userPrompt,
    db.groups,
    db.students,
    db.teacher
  );
  return { reply: dbReply, source: 'database' };
}

async function startServer() {
  startGoBackendDaemon();

  const app = express();
  app.use(express.json({ limit: '6mb' }));

  // Forward /api/v1/* requests to the standalone Go backend on port 8080
  app.use('/api/v1', async (req, res) => {
    const targetUrl = `http://127.0.0.1:${GO_BACKEND_PORT}/api/v1${req.url}`;
    try {
      const headers: Record<string, string> = {};
      if (req.headers.authorization) {
        headers['Authorization'] = String(req.headers.authorization);
      }
      if (req.headers['content-type']) {
        headers['Content-Type'] = String(req.headers['content-type']);
      }
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const upstream = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: hasBody && req.body ? JSON.stringify(req.body) : undefined,
      });
      const text = await upstream.text();
      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
      res.send(text);
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        error: `Go backend unavailable: ${err?.message || 'connection refused'}`,
      });
    }
  });

  // Ensure DB is loaded & migrated on startup
  loadDatabase();

  // ==================== PUBLIC HEALTH & AUTH ROUTES ====================

  app.get('/api/health', (_req, res) => {
    const db = loadDatabase();
    res.json({
      status: 'ok',
      version: db.version,
      updatedAt: db.updatedAt,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { identifier, password } = req.body || {};
    const authResult = authenticateTeacherInDb(
      String(identifier || ''),
      String(password || '')
    );
    if (!authResult) {
      res.status(401).json({
        ok: false,
        message: "ID raqami yoki parol noto'g'ri. Qayta tekshirib kiriting.",
      });
      return;
    }
    res.json({
      ok: true,
      accessToken: authResult.accessToken,
      refreshToken: authResult.refreshToken,
      user: authResult.user,
    });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const authedReq = req as AuthenticatedRequest;
    res.json({
      ok: true,
      user: authedReq.authUser,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      revokeSessionTokenInDb(token);
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const { currentPassword, newPassword } = req.body || {};
    const result = changeTeacherPasswordInDb(
      teacherId,
      String(currentPassword || ''),
      String(newPassword || '')
    );
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  // ==================== PROTECTED TEACHER-SCOPED ROUTES ====================

  app.get('/api/platform/state', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const state = getDatabaseState(teacherId);
    res.json({ ok: true, state });
  });

  // Groups CRUD
  app.post('/api/groups', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const { group } = createGroupInDb(teacherId, req.body || {});
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'group_create',
      entityId: group.id,
      summary: `${group.name} guruhi yaratildi`,
    });
    res.json({ ok: true, group, state });
  });

  app.put('/api/groups/:id', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const groupId = req.params.id;
    updateGroupInDb(teacherId, groupId, req.body || {});
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'group_update',
      entityId: groupId,
      summary: `${groupId} guruhi tahrirlandi`,
    });
    res.json({ ok: true, state });
  });

  app.post('/api/groups/:id/toggle-pin', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const groupId = req.params.id;
    toggleGroupPinInDb(teacherId, groupId);
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'group_pin',
      entityId: groupId,
      summary: `${groupId} pin holati o'zgartirildi`,
    });
    res.json({ ok: true, state });
  });

  app.delete('/api/groups/:id', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const groupId = req.params.id;
    deleteGroupInDb(teacherId, groupId);
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'delete',
      entityType: 'group_delete',
      entityId: groupId,
      summary: `${groupId} guruhi o'chirildi`,
    });
    res.json({ ok: true, state });
  });

  app.post('/api/groups/:id/mark-all-present', requireAuth, (req, res) => {
    const groupId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const db = loadDatabase();
    if (groupId === 'all') {
      const hasAnyLive = db.groups.some(
        (g) => resolveCanonicalTeacherId(g.teacherId) === teacherId && g.isLive
      );
      if (!hasAnyLive) {
        res.status(400).json({
          ok: false,
          message: "Yo'qlama belgilash uchun avval darsni o'z vaqtida boshlang",
        });
        return;
      }
    } else {
      const targetGroup = db.groups.find(
        (g) => g.id === groupId && resolveCanonicalTeacherId(g.teacherId) === teacherId
      );
      const attCheck = evaluateAttendanceEligibility(targetGroup);
      if (!attCheck.allowed) {
        res.status(400).json({ ok: false, message: attCheck.message });
        return;
      }
    }
    markGroupPresentInDb(groupId, teacherId);
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'group_attendance',
      entityId: groupId,
      summary: `${groupId} barchasi keldi`,
    });
    res.json({ ok: true, state });
  });

  app.post('/api/groups/:id/toggle-live', requireAuth, (req, res) => {
    const groupId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const db = loadDatabase();
    const targetGroup = db.groups.find(
      (g) => g.id === groupId && resolveCanonicalTeacherId(g.teacherId) === teacherId
    );
    const eligibility = evaluateLessonStartEligibility(targetGroup, new Date());
    if (!eligibility.allowed) {
      res.status(400).json({
        ok: false,
        reasonCode: eligibility.reasonCode,
        message: eligibility.message,
      });
      return;
    }
    toggleGroupLiveInDb(groupId, teacherId);
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'group_live',
      entityId: groupId,
      summary: `${groupId} jonli dars holati o'zgartirildi`,
    });
    res.json({ ok: true, state });
  });

  // Students CRUD, Contacts, Attendance, Coins, Payments
  app.post('/api/students', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const { student } = createStudentInDb(teacherId, req.body || {});
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'student_create',
      entityId: student.id,
      summary: `${student.name} guruhga qo'shildi`,
    });
    res.json({ ok: true, student, state });
  });

  app.put('/api/students/:id', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const studentId = req.params.id;
    updateStudentInDb(teacherId, studentId, req.body || {});
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'student_update',
      entityId: studentId,
      summary: "O'quvchi ma'lumotlari yangilandi",
    });
    res.json({ ok: true, state });
  });

  app.put('/api/students/:id/contact', requireAuth, (req, res) => {
    const studentId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const {
      name,
      parentName,
      fatherName,
      fatherPhone,
      motherName,
      motherPhone,
      phone,
      parentPhone,
      parentTg,
    } = req.body || {};
    updateStudentContactInDb(
      studentId,
      {
        name,
        parentName,
        fatherName,
        fatherPhone,
        motherName,
        motherPhone,
        phone,
        parentPhone,
        parentTg,
      },
      teacherId
    );
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'student_contact',
      entityId: studentId,
      summary: "O'quvchi aloqa ma'lumoti yangilandi",
    });
    res.json({ ok: true, state });
  });

  app.put('/api/students/:id/attendance', requireAuth, (req, res) => {
    const studentId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const { att, reason, confirmedOverride } = req.body || {};
    const db = loadDatabase();
    const targetStudent = db.students.find(
      (s) => s.id === studentId && resolveCanonicalTeacherId(s.teacherId) === teacherId
    );
    const targetGroup = targetStudent
      ? db.groups.find(
          (g) =>
            g.id === targetStudent.group &&
            resolveCanonicalTeacherId(g.teacherId) === teacherId
        )
      : undefined;
    const attCheck = evaluateAttendanceEligibility(targetGroup);
    if (!attCheck.allowed) {
      res.status(400).json({ ok: false, message: attCheck.message });
      return;
    }

    const nextAtt = String(att || 'present');
    const markedCount = Number(targetStudent?.attMarkedCount || 0);
    if (
      targetStudent &&
      markedCount >= 1 &&
      targetStudent.att !== nextAtt &&
      !confirmedOverride
    ) {
      res.status(409).json({
        ok: false,
        requiresConfirmation: true,
        studentId,
        currentAtt: targetStudent.att,
        requestedAtt: nextAtt,
        attMarkedCount: markedCount,
        message:
          "Siz davomatni o'zgartirmoqchimisiz? Ha, adashib bosibman — o'zgartirilsin deb tasdiqlang.",
      });
      return;
    }

    updateStudentAttendanceInDb(
      studentId,
      nextAtt,
      String(reason || ''),
      teacherId
    );
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'attendance',
      entityId: studentId,
      summary: `Davomat: ${nextAtt}${confirmedOverride ? ' (tasdiqlab yangilandi)' : ''}`,
    });
    res.json({ ok: true, state });
  });

  app.put('/api/students/:id/activity', requireAuth, (req, res) => {
    const studentId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const { act, time } = req.body || {};
    updateStudentActivityInDb(
      studentId,
      Number(act || 5),
      String(time || '14:10'),
      teacherId
    );
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'activity',
      entityId: studentId,
      summary: `Faollik bahosi: ${act || 5}`,
    });
    res.json({ ok: true, state });
  });

  app.post('/api/students/:id/coins', requireAuth, (req, res) => {
    const studentId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const { delta, reason, time } = req.body || {};
    addStudentCoinsInDb(
      studentId,
      Number(delta || 5),
      String(reason || "Ustoz rag'batlantirishi"),
      String(time || '14:10'),
      teacherId
    );
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'coins',
      entityId: studentId,
      summary: `+${delta || 5} tanga berildi`,
    });
    res.json({ ok: true, state });
  });

  app.post('/api/students/:id/payment', requireAuth, (req, res) => {
    const studentId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const { amount, nextPaymentDate } = req.body || {};
    const { student } = recordStudentPaymentInDb(teacherId, studentId, {
      amount: amount !== undefined ? Number(amount) : undefined,
      nextPaymentDate: typeof nextPaymentDate === 'string' ? nextPaymentDate : undefined,
    });
    if (!student) {
      res.status(404).json({ ok: false, message: "O'quvchi topilmadi" });
      return;
    }
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'student_payment',
      entityId: studentId,
      summary: `${student.name}: oylik to'lov qabul qilindi`,
    });
    res.json({ ok: true, student, state });
  });

  app.post('/api/reception-alerts', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const { studentId, batchAllDebtors, time } = req.body || {};
    if (batchAllDebtors) {
      const { alerts } = createBatchReceptionAlertsInDb(
        String(time || '14:00'),
        teacherId
      );
      const state = recordTeacherActionInDb({
        teacherId,
        actionType: 'write',
        entityType: 'reception_batch',
        entityId: 'all',
        summary: `${alerts.length} nafar qarzdor qabulxonaga yuborildi`,
      });
      res.json({ ok: true, alerts, state });
      return;
    }
    const { alert } = createReceptionAlertInDb(
      String(studentId || ''),
      String(time || '14:00'),
      teacherId
    );
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'reception_alert',
      entityId: String(studentId || ''),
      summary: 'Qabulxonaga eshik nazorati yuborildi',
    });
    res.json({ ok: true, alert, state });
  });

  app.put('/api/teacher', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    saveTeacherProfileInDb(req.body || {}, teacherId);
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'teacher_profile',
      entityId: teacherId,
      summary: "Ustoz ma'lumotlari yangilandi",
    });
    res.json({ ok: true, state });
  });

  app.post('/api/teacher/notifications', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const enabled = Boolean(req.body?.notificationsEnabled ?? req.body?.enabled ?? true);
    const leadMinutes = Number(req.body?.notifyBeforeMinutes || 10);
    saveTeacherProfileInDb(
      {
        notificationsEnabled: enabled,
        notifyBeforeMinutes: leadMinutes,
      },
      teacherId
    );
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'teacher_notifications',
      entityId: teacherId,
      summary: enabled
        ? `Dars ogohlantirishlari yoqildi (darsdan ${leadMinutes} daqiqa oldin)`
        : "Dars ogohlantirishlari o'chirildi",
    });
    res.json({
      ok: true,
      notificationsEnabled: enabled,
      notifyBeforeMinutes: leadMinutes,
      state,
    });
  });

  app.post('/api/storage/avatar', requireAuth, async (req, res) => {
    const teacherId = getReqTeacherId(req);
    const { dataUrl, targetUuid, ownerId } = req.body || {};
    const ownerUuid =
      typeof targetUuid === 'string' && targetUuid.trim()
        ? targetUuid.trim()
        : typeof ownerId === 'string' && ownerId.trim()
        ? ownerId.trim()
        : teacherId === '202601'
        ? PRIMARY_TEACHER_UUID
        : teacherId;
    const publicUrl = await uploadAvatarDataUrlToSupabase(ownerUuid, String(dataUrl || ''));
    saveTeacherProfileInDb({ avatar: publicUrl || String(dataUrl || '') }, teacherId);
    const state = getDatabaseState(teacherId);
    res.json({
      ok: true,
      uuid: ownerUuid,
      avatarUrl: publicUrl || String(dataUrl || ''),
      state,
    });
  });

  app.get('/api/reception/overview', (_req, res) => {
    const db = loadDatabase();
    const overview = buildMultiRoleReceptionOverview(db);
    res.json({ ok: true, overview });
  });

  app.get('/api/supabase/diagnostics', async (_req, res) => {
    const db = loadDatabase();
    await syncDatabaseToSupabase(db);
    const diag = await getSupabaseLiveDiagnostics();
    res.json(diag);
  });

  app.post('/api/supabase/sync', requireAuth, async (_req, res) => {
    const db = loadDatabase();
    await syncDatabaseToSupabase(db);
    const diag = await getSupabaseLiveDiagnostics();
    res.json({ ok: true, diag });
  });

  app.put('/api/students/:id/flags', requireAuth, (req, res) => {
    const studentId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const { flagType, reason } = req.body || {};
    const validType = flagType === 'nazorat' ? 'nazorat' : 'xavf';
    toggleStudentFlagInDb(studentId, validType, reason, teacherId);
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'student_flag',
      entityId: studentId,
      summary: `${validType} belgisi yangilandi`,
    });
    res.json({ ok: true, state });
  });

  app.get('/api/support-queue', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const state = getDatabaseState(teacherId);
    res.json({ ok: true, queue: state.supportDispatchQueue || [] });
  });

  app.post('/api/support-queue', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const { studentId, triggerType, reason, unitCode, latestScore, assignedSlot } =
      req.body || {};
    const { ticket } = dispatchSupportTicketInDb(
      {
        studentId: String(studentId || ''),
        triggerType,
        reason,
        unitCode,
        latestScore: typeof latestScore === 'number' ? latestScore : undefined,
        assignedSlot,
      },
      teacherId
    );
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'support_ticket',
      entityId: String(studentId || ''),
      summary: reason || 'Yordamchi ustozga biriktirildi',
    });
    res.json({ ok: true, ticket, state });
  });

  app.patch('/api/support-queue/:id', requireAuth, (req, res) => {
    const ticketId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const status = req.body?.status;
    const nextStatus =
      status === 'in_progress' || status === 'resolved' ? status : 'pending';
    updateSupportTicketStatusInDb(ticketId, nextStatus, teacherId);
    const state = recordTeacherActionInDb({
      teacherId,
      actionType: 'write',
      entityType: 'support_ticket_status',
      entityId: ticketId,
      summary: `Holat: ${nextStatus}`,
    });
    res.json({ ok: true, state });
  });

  app.delete('/api/students/:id', requireAuth, (req, res) => {
    const studentId = req.params.id;
    const teacherId = getReqTeacherId(req);
    const { state, removed } = deleteStudentFromDb(studentId, teacherId);
    res.json({ ok: true, removed, state });
  });

  app.post('/api/students/:id/restore', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const { student, index } = req.body || {};
    if (!student || !student.id) {
      res.status(400).json({ ok: false, message: 'Student payload missing' });
      return;
    }
    const state = restoreStudentInDb(student, Number(index || 0), teacherId);
    res.json({ ok: true, state });
  });

  app.get('/api/teacher/activity', requireAuth, (req, res) => {
    const teacherId = getReqTeacherId(req);
    const db = loadDatabase();
    const logs = (db.teacherAuditLog || []).filter((e) => e.teacherId === teacherId);
    res.json({ ok: true, teacherId, logs });
  });

  app.post('/api/ai/chat', requireAuth, async (req, res) => {
    const teacherId = getReqTeacherId(req);
    try {
      const { prompt, message, question, messages } = req.body || {};
      const historyList = Array.isArray(messages) ? messages : [];
      const rawPrompt = prompt || message || question || '';
      const lastMsg =
        typeof rawPrompt === 'string' && rawPrompt.trim()
          ? rawPrompt.trim()
          : historyList.length > 0
          ? String(historyList[historyList.length - 1]?.content || '').trim()
          : '';

      if (!lastMsg) {
        res.status(400).json({ ok: false, message: 'Savol kiritilmadi' });
        return;
      }

      const { reply, source } = await generateAiAnswerFromBackend(
        teacherId,
        lastMsg,
        historyList
      );
      const db = getDatabaseState(teacherId);
      res.json({
        ok: true,
        reply,
        content: reply,
        source,
        dbMeta: {
          groupsCount: db.groups.length,
          studentsCount: db.students.length,
        },
      });
    } catch {
      const db = getDatabaseState(teacherId);
      const fallback = answerFromPlatformData(
        String(req.body?.prompt || ''),
        db.groups,
        db.students,
        db.teacher
      );
      res.json({
        ok: true,
        reply: fallback,
        content: fallback,
        source: 'database',
      });
    }
  });

  const distPath = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (isProd) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BIS Full-Stack Server listening on http://localhost:${PORT}`);
  });
}

startServer();
