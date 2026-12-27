/**
 * Blue Education — Phase 2 Routes:
 *   1. Real 2-way Direct Chat between Blue Parent App <-> Teacher / Support / Reception
 *      (reuses PostgreSQL `direct_conversations`, `direct_messages`, `message_read_receipts` + WS hub)
 *   2. Merit-based Verified Student Checkmark ("Galochka") System
 *      (Teacher nominates with real DB metrics -> Reception/Director reviews -> Shown everywhere)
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
import { stripRoleParentheses } from '../src/shared/utils/validation.js';
import { broadcastDataChanged, broadcastWsEvent } from './wsHub.ts';

export interface ParentChatAndBadgesDeps {
  verifyBearerWithGo: (authHeader?: string) => Promise<any | null>;
}

const REVIEWER_ROLES = new Set(['reception', 'director', 'admin', 'super_admin', 'owner']);
const TEACHER_ROLES = new Set(['main_teacher', 'support_teacher', 'teacher', 'admin', 'super_admin', 'owner']);
const PARENT_ROLES = new Set(['parent', 'admin', 'super_admin', 'owner']);

function roleOf(actor: any): string {
  return firstNonEmpty(actor?.dbRole, actor?.role).toLowerCase();
}

function orderedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

function roleLabelUz(r: string): string {
  const low = r.toLowerCase();
  if (low === 'main_teacher' || low === 'teacher') return 'Asosiy ustoz';
  if (low === 'support_teacher') return 'Support ustoz';
  if (low === 'reception') return 'Qabulxona';
  if (low === 'director') return 'Direktor';
  if (low === 'parent') return 'Ota-ona';
  if (low === 'admin' || low === 'super_admin' || low === 'owner') return 'Administrator';
  return "O'quvchi";
}

/**
 * Pure deterministic merit evaluator for Verified Student Checkmark ("Galochka").
 * Never fakes 100% when attendance is unmarked!
 */
export function evaluateStudentBadgeCriteria(input: {
  markedLessons: number;
  attendancePct: number | null;
  avgScorePct: number | null;
  debtSom: number;
}): {
  meetsCriteria: boolean;
  checks: Array<{ key: string; label: string; actual: string; target: string; passed: boolean }>;
} {
  const markedLessons = Math.max(0, Math.round(Number(input.markedLessons) || 0));
  const attendancePct = input.attendancePct === null || input.attendancePct === undefined ? null : Number(input.attendancePct);
  const avgScorePct = input.avgScorePct === null || input.avgScorePct === undefined ? null : Number(input.avgScorePct);
  const debtSom = Math.max(0, Math.round(Number(input.debtSom) || 0));

  const checks = [
    {
      key: 'lessons',
      label: 'Belgilangan darslar soni',
      actual: `${markedLessons} ta`,
      target: 'Kamida 3 ta',
      passed: markedLessons >= 3,
    },
    {
      key: 'attendance',
      label: 'Davomat darajasi',
      actual: attendancePct === null ? "Ma'lumot yo'q" : `${attendancePct}%`,
      target: '90% va undan yuqori',
      passed: attendancePct !== null && attendancePct >= 90,
    },
    {
      key: 'score',
      label: "O'rtacha o'zlashtirish",
      actual: avgScorePct === null ? "Ma'lumot yo'q" : `${avgScorePct}%`,
      target: '85% va undan yuqori',
      passed: avgScorePct !== null && avgScorePct >= 85,
    },
    {
      key: 'debt',
      label: "To'lov intizomi (qarzdorlik)",
      actual: debtSom === 0 ? "Qarzsiz" : `${debtSom.toLocaleString('uz-UZ')} so'm qarz`,
      target: "0 so'm",
      passed: debtSom === 0,
    },
  ];

  return {
    meetsCriteria: checks.every((c) => c.passed),
    checks,
  };
}

async function computeStudentMetricsFromDb(studentId: string) {
  const [enrs, records, users] = await Promise.all([
    sbOptionalGet(`group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&select=group_id,debt_amount_som,rolling_rating_pct`),
    sbOptionalGet(`lesson_student_records?student_id=eq.${encodeURIComponent(studentId)}&select=attendance,daily_composite_circle_score,activity_grade_1_5,vocab_dictation_score_10&limit=300`),
    sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=user_id,full_name,display_code,center_id,is_verified_student,verified_badge_reason,verified_at&limit=1`),
  ]);

  const student = users[0] || null;
  const debtSom = enrs.reduce((sum, e) => sum + Math.max(0, numVal(e.debt_amount_som, 0)), 0);

  let markedLessons = 0;
  let presentCount = 0;
  const scores: number[] = [];
  for (const r of records) {
    const att = strVal(r.attendance).toLowerCase();
    if (att === 'present' || att === 'late' || att === 'absent' || att === 'excused' || att === 'absent_excused' || att === 'absent_unexcused') {
      markedLessons += 1;
      if (att === 'present' || att === 'late') presentCount += 1;
    }
    const circ = numVal(r.daily_composite_circle_score, NaN);
    if (Number.isFinite(circ) && circ > 0) {
      scores.push(Math.min(100, circ));
    } else if (numVal(r.activity_grade_1_5, 0) > 0) {
      scores.push(Math.min(100, (numVal(r.activity_grade_1_5, 0) / 5) * 100));
    }
  }

  const attendancePct = markedLessons > 0 ? Math.round((presentCount / markedLessons) * 100) : null;
  const avgScorePct = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const evaluated = evaluateStudentBadgeCriteria({ markedLessons, attendancePct, avgScorePct, debtSom });

  return {
    student,
    groupId: strVal(enrs[0]?.group_id || ''),
    markedLessons,
    attendancePct,
    avgScorePct,
    debtSom,
    ...evaluated,
  };
}

async function getOrCreateConversation(userA: string, userB: string): Promise<string | null> {
  const [low, high] = orderedPair(userA, userB);
  const existing = await sbOptionalGet(
    `direct_conversations?user_low_id=eq.${encodeURIComponent(low)}&user_high_id=eq.${encodeURIComponent(high)}&select=conversation_id&limit=1`
  );
  if (existing[0]?.conversation_id) return strVal(existing[0].conversation_id);

  const convId = crypto.randomUUID();
  const ins = await sbRest<any[]>(
    'POST',
    'direct_conversations',
    {
      conversation_id: convId,
      user_low_id: low,
      user_high_id: high,
      created_at: new Date().toISOString(),
    },
    'return=representation'
  );
  if (ins.ok && ins.data?.[0]?.conversation_id) {
    return strVal(ins.data[0].conversation_id);
  }
  const retry = await sbOptionalGet(
    `direct_conversations?user_low_id=eq.${encodeURIComponent(low)}&user_high_id=eq.${encodeURIComponent(high)}&select=conversation_id&limit=1`
  );
  return retry[0]?.conversation_id ? strVal(retry[0].conversation_id) : null;
}

async function loadThreadSummary(meId: string, peerId: string) {
  const [low, high] = orderedPair(meId, peerId);
  const convRows = await sbOptionalGet(
    `direct_conversations?user_low_id=eq.${encodeURIComponent(low)}&user_high_id=eq.${encodeURIComponent(high)}&select=conversation_id,last_message_at&limit=1`
  );
  const convId = strVal(convRows[0]?.conversation_id || '');
  if (!convId) {
    return { conversationId: '', lastMessageText: '', lastMessageAt: '', unreadCount: 0 };
  }
  const msgs = await sbOptionalGet(
    `direct_messages?conversation_id=eq.${encodeURIComponent(convId)}&is_deleted=eq.false&select=message_id,sender_user_id,message_text,created_at&order=created_at.desc&limit=25`
  );
  const last = msgs[0] || null;
  const incomingIds = msgs.filter((m) => strVal(m.sender_user_id) !== meId).map((m) => strVal(m.message_id));
  let readSet = new Set<string>();
  if (incomingIds.length > 0) {
    const receipts = await sbOptionalGet(
      `message_read_receipts?user_id=eq.${encodeURIComponent(meId)}&select=message_id&limit=300`
    );
    readSet = new Set(receipts.map((r) => strVal(r.message_id)));
  }
  const unreadCount = incomingIds.filter((id) => !readSet.has(id)).length;
  return {
    conversationId: convId,
    lastMessageText: strVal(last?.message_text || '').slice(0, 140),
    lastMessageAt: strVal(last?.created_at || convRows[0]?.last_message_at || ''),
    unreadCount,
  };
}

export function registerParentChatAndBadgesRoutes(app: Express, deps: ParentChatAndBadgesDeps): void {
  const jsonParser = express.json({ limit: '1mb' });

  async function requireAuth(req: Request, res: Response, allowedRoles?: Set<string>) {
    const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!actor || !isUUID(strVal(actor.uuid))) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      return null;
    }
    if (allowedRoles && !allowedRoles.has(roleOf(actor))) {
      res.status(403).json({ ok: false, error: "Bu amal uchun ruxsatingiz yo'q." });
      return null;
    }
    return actor;
  }

  // =========================================================================
  // 1A. PARENT APP -> CONTACTS (child's teachers + support + center reception)
  // =========================================================================
  app.get('/api/chat/parent/contacts', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, PARENT_ROLES);
    if (!actor) return;
    try {
      const meId = strVal(actor.uuid);
      const [links, enrs, groups, users] = await Promise.all([
        sbOptionalGet(`parent_student_links?parent_user_id=eq.${encodeURIComponent(meId)}&select=student_user_id`),
        sbOptionalGet('group_enrollments?select=student_id,group_id'),
        sbOptionalGet('groups?select=group_id,group_code,main_teacher_id,support_teacher_id,center_id'),
        sbOptionalGet('users?select=user_id,full_name,role,display_code,avatar_gcs_url,is_active,center_id'),
      ]);
      const userMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const grpMap = new Map(groups.map((g) => [strVal(g.group_id), g]));
      const meUser = userMap.get(meId);
      const myCenterId = strVal(meUser?.center_id || '');

      const contactMap = new Map<string, any>();
      const addContact = (uid: string, contextLabel: string) => {
        if (!isUUID(uid) || uid === meId) return;
        const u = userMap.get(uid);
        if (!u || u.is_active === false) return;
        const existing = contactMap.get(uid);
        if (existing) {
          if (contextLabel && !existing.contextLabels.includes(contextLabel)) {
            existing.contextLabels.push(contextLabel);
          }
          return;
        }
        contactMap.set(uid, {
          userId: uid,
          fullName: stripRoleParentheses(strVal(u.full_name)) || roleLabelUz(strVal(u.role)),
          role: strVal(u.role),
          roleLabel: roleLabelUz(strVal(u.role)),
          avatar: strVal(u.avatar_gcs_url || ''),
          contextLabels: contextLabel ? [contextLabel] : [],
        });
      };

      const childIds = new Set(links.map((l) => strVal(l.student_user_id)));
      for (const e of enrs) {
        const sid = strVal(e.student_id);
        if (!childIds.has(sid)) continue;
        const childName = stripRoleParentheses(strVal(userMap.get(sid)?.full_name)) || "Farzand";
        const grp = grpMap.get(strVal(e.group_id));
        if (!grp) continue;
        const label = `${childName} · ${strVal(grp.group_code || '')}`;
        if (grp.main_teacher_id) addContact(strVal(grp.main_teacher_id), label);
        if (grp.support_teacher_id) addContact(strVal(grp.support_teacher_id), label);
      }

      // Always include active reception staff of the same center
      for (const u of users) {
        if (strVal(u.role).toLowerCase() !== 'reception') continue;
        if (u.is_active === false) continue;
        if (myCenterId && u.center_id && strVal(u.center_id) !== myCenterId) continue;
        addContact(strVal(u.user_id), "Markaz qabulxonasi");
      }

      const contacts = await Promise.all(
        Array.from(contactMap.values()).map(async (c) => {
          const summary = await loadThreadSummary(meId, c.userId);
          return {
            ...c,
            contextLabel: c.contextLabels.join(' · '),
            ...summary,
          };
        })
      );

      contacts.sort((a, b) => {
        if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
        if (a.lastMessageAt && b.lastMessageAt) return b.lastMessageAt.localeCompare(a.lastMessageAt);
        if (a.lastMessageAt) return -1;
        if (b.lastMessageAt) return 1;
        return a.fullName.localeCompare(b.fullName);
      });

      return res.json({ ok: true, items: contacts });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Kontaktlarni yuklab bo'lmadi." });
    }
  });

  // =========================================================================
  // 1B. STAFF (Teacher / Support / Reception / Director) -> PARENT THREADS
  // =========================================================================
  app.get('/api/chat/staff/parent-threads', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res);
    if (!actor) return;
    const myRole = roleOf(actor);
    if (!TEACHER_ROLES.has(myRole) && !REVIEWER_ROLES.has(myRole)) {
      return res.status(403).json({ ok: false, error: "Faqat xodimlar uchun." });
    }
    try {
      const meId = strVal(actor.uuid);
      const isGlobalViewer = REVIEWER_ROLES.has(myRole);

      const [links, enrs, groups, users] = await Promise.all([
        sbOptionalGet('parent_student_links?select=parent_user_id,student_user_id'),
        sbOptionalGet('group_enrollments?select=student_id,group_id'),
        sbOptionalGet('groups?select=group_id,group_code,main_teacher_id,support_teacher_id,center_id'),
        sbOptionalGet('users?select=user_id,full_name,phone,display_code,role,avatar_gcs_url,center_id,is_active'),
      ]);
      const userMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const grpMap = new Map(groups.map((g) => [strVal(g.group_id), g]));
      const myCenterId = strVal(userMap.get(meId)?.center_id || '');

      const allowedStudentIds = new Set<string>();
      const studentGroupLabel = new Map<string, string>();
      for (const e of enrs) {
        const grp = grpMap.get(strVal(e.group_id));
        if (!grp) continue;
        if (myCenterId && grp.center_id && strVal(grp.center_id) !== myCenterId) continue;
        const teachesGroup =
          strVal(grp.main_teacher_id) === meId || strVal(grp.support_teacher_id) === meId;
        if (isGlobalViewer || teachesGroup) {
          allowedStudentIds.add(strVal(e.student_id));
          studentGroupLabel.set(strVal(e.student_id), strVal(grp.group_code || ''));
        }
      }

      const parentMap = new Map<string, any>();
      for (const l of links) {
        const pid = strVal(l.parent_user_id);
        const sid = strVal(l.student_user_id);
        if (!isGlobalViewer && !allowedStudentIds.has(sid)) continue;
        const pUser = userMap.get(pid);
        if (!pUser || pUser.is_active === false) continue;
        if (myCenterId && pUser.center_id && strVal(pUser.center_id) !== myCenterId) continue;
        const childName = stripRoleParentheses(strVal(userMap.get(sid)?.full_name)) || "O'quvchi";
        const gCode = studentGroupLabel.get(sid) || '';
        const label = gCode ? `${childName} (${gCode})` : childName;
        const cur = parentMap.get(pid);
        if (cur) {
          if (!cur.childrenLabels.includes(label)) cur.childrenLabels.push(label);
        } else {
          parentMap.set(pid, {
            userId: pid,
            fullName: stripRoleParentheses(strVal(pUser.full_name)) || 'Ota-ona',
            phone: strVal(pUser.phone || ''),
            displayCode: strVal(pUser.display_code || ''),
            avatar: strVal(pUser.avatar_gcs_url || ''),
            roleLabel: 'Ota-ona',
            childrenLabels: [label],
          });
        }
      }

      const items = await Promise.all(
        Array.from(parentMap.values()).map(async (p) => {
          const summary = await loadThreadSummary(meId, p.userId);
          return {
            ...p,
            contextLabel: p.childrenLabels.join(' · '),
            ...summary,
          };
        })
      );

      items.sort((a, b) => {
        if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
        if (a.lastMessageAt && b.lastMessageAt) return b.lastMessageAt.localeCompare(a.lastMessageAt);
        if (a.lastMessageAt) return -1;
        if (b.lastMessageAt) return 1;
        return a.fullName.localeCompare(b.fullName);
      });

      return res.json({ ok: true, items });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Ota-onalar chatini yuklab bo'lmadi." });
    }
  });

  // =========================================================================
  // 1C. SHARED DIRECT MESSAGE THREAD (GET + POST) FOR PARENT <-> STAFF
  // =========================================================================
  app.get('/api/chat/direct-pair/:peerUserId/messages', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res);
    if (!actor) return;
    const meId = strVal(actor.uuid);
    const peerId = strVal(req.params.peerUserId);
    if (!isUUID(peerId) || peerId === meId) {
      return res.status(400).json({ ok: false, error: "Foydalanuvchi ID noto'g'ri." });
    }
    try {
      const [low, high] = orderedPair(meId, peerId);
      const convRows = await sbOptionalGet(
        `direct_conversations?user_low_id=eq.${encodeURIComponent(low)}&user_high_id=eq.${encodeURIComponent(high)}&select=conversation_id&limit=1`
      );
      const convId = strVal(convRows[0]?.conversation_id || '');
      if (!convId) return res.json({ ok: true, conversationId: '', items: [] });

      const msgs = await sbOptionalGet(
        `direct_messages?conversation_id=eq.${encodeURIComponent(convId)}&is_deleted=eq.false&order=created_at.asc&limit=200`
      );

      // Mark unread incoming messages as read
      const incoming = msgs.filter((m) => strVal(m.sender_user_id) !== meId);
      for (const m of incoming.slice(-50)) {
        await sbRest(
          'POST',
          'message_read_receipts?on_conflict=message_id,user_id',
          {
            message_id: strVal(m.message_id),
            user_id: meId,
            read_at: new Date().toISOString(),
          },
          'resolution=ignore-duplicates,return=minimal'
        ).catch(() => {});
      }

      const items = msgs.map((m) => ({
        id: strVal(m.message_id),
        conversationId: convId,
        senderId: strVal(m.sender_user_id),
        isMine: strVal(m.sender_user_id) === meId,
        text: strVal(m.message_text || ''),
        createdAt: strVal(m.created_at || ''),
      }));

      return res.json({ ok: true, conversationId: convId, items });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Xabarlarni yuklab bo'lmadi." });
    }
  });

  app.post('/api/chat/direct-pair/:peerUserId/messages', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res);
    if (!actor) return;
    const meId = strVal(actor.uuid);
    const peerId = strVal(req.params.peerUserId);
    const text = strVal(req.body?.text || '').trim().slice(0, 2000);
    if (!isUUID(peerId) || peerId === meId) {
      return res.status(400).json({ ok: false, error: "Suhbatdosh tanlanmagan." });
    }
    if (!text) {
      return res.status(400).json({ ok: false, error: "Xabar matnini kiriting." });
    }
    try {
      const convId = await getOrCreateConversation(meId, peerId);
      if (!convId) {
        return res.status(500).json({ ok: false, error: "Suhbat yaratib bo'lmadi." });
      }
      const msgId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const ins = await sbRest<any[]>(
        'POST',
        'direct_messages',
        {
          message_id: msgId,
          conversation_id: convId,
          sender_user_id: meId,
          recipient_user_id: peerId,
          message_text: text,
          message_type: 'text',
          chat_key: `dm_${orderedPair(meId, peerId).join('_')}`,
          created_at: nowIso,
        },
        'return=representation'
      );
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Xabarni saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      await sbRest(
        'PATCH',
        `direct_conversations?conversation_id=eq.${encodeURIComponent(convId)}`,
        { last_message_at: nowIso },
        'return=minimal'
      ).catch(() => {});

      const message = {
        id: msgId,
        conversationId: convId,
        senderId: meId,
        recipientId: peerId,
        senderName: stripRoleParentheses(firstNonEmpty(actor.name, roleLabelUz(roleOf(actor)))),
        text,
        createdAt: nowIso,
      };
      broadcastWsEvent('parent_chat:message', { message }, [meId, peerId]);
      broadcastDataChanged('tickets', { action: 'parent_chat_message', peerId, senderId: meId });

      return res.status(201).json({ ok: true, message: { ...message, isMine: true } });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Xabarni yuborib bo'lmadi." });
    }
  });

  // =========================================================================
  // 2. MERIT-BASED VERIFIED STUDENT BADGE ("Galochka") SYSTEM
  // =========================================================================
  app.get('/api/badges/student/:studentId/eligibility', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res);
    if (!actor) return;
    const studentId = strVal(req.params.studentId);
    if (!isUUID(studentId)) {
      return res.status(400).json({ ok: false, error: "O'quvchi ID noto'g'ri." });
    }
    try {
      const m = await computeStudentMetricsFromDb(studentId);
      if (!m.student) {
        return res.status(404).json({ ok: false, error: "O'quvchi topilmadi." });
      }
      const reqs = await sbOptionalGet(
        `student_badge_requests?student_id=eq.${encodeURIComponent(studentId)}&order=created_at.desc&limit=5`
      );
      return res.json({
        ok: true,
        studentId,
        studentName: stripRoleParentheses(strVal(m.student.full_name)),
        isVerified: Boolean(m.student.is_verified_student),
        verifiedReason: strVal(m.student.verified_badge_reason || ''),
        verifiedAt: strVal(m.student.verified_at || ''),
        markedLessons: m.markedLessons,
        attendancePct: m.attendancePct,
        avgScorePct: m.avgScorePct,
        debtSom: m.debtSom,
        meetsCriteria: m.meetsCriteria,
        checks: m.checks,
        latestRequest: reqs[0] || null,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Mezonlarni hisoblab bo'lmadi." });
    }
  });

  app.get('/api/badges/requests', async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res);
    if (!actor) return;
    const myRole = roleOf(actor);
    if (!REVIEWER_ROLES.has(myRole) && !TEACHER_ROLES.has(myRole)) {
      return res.status(403).json({ ok: false, error: "Ruxsat yo'q." });
    }
    try {
      const status = strVal(req.query.status || 'all').toLowerCase();
      const filter =
        ['pending', 'approved', 'rejected', 'revoked'].includes(status)
          ? `&status=eq.${encodeURIComponent(status)}`
          : '';
      const [rows, users, groups] = await Promise.all([
        sbOptionalGet(`student_badge_requests?select=*${filter}&order=created_at.desc&limit=200`),
        sbOptionalGet('users?select=user_id,full_name,display_code,is_verified_student,center_id'),
        sbOptionalGet('groups?select=group_id,group_code'),
      ]);
      const userMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const grpMap = new Map(groups.map((g) => [strVal(g.group_id), strVal(g.group_code)]));
      const myId = strVal(actor.uuid);
      const isReviewer = REVIEWER_ROLES.has(myRole);

      const items = rows
        .filter((r) => isReviewer || strVal(r.requested_by_user_id) === myId)
        .map((r) => {
          const st = userMap.get(strVal(r.student_id));
          return {
            id: strVal(r.id),
            studentId: strVal(r.student_id),
            studentName: stripRoleParentheses(strVal(st?.full_name)) || "O'quvchi",
            studentCode: strVal(st?.display_code || ''),
            isVerifiedNow: Boolean(st?.is_verified_student),
            groupCode: grpMap.get(strVal(r.group_id)) || '—',
            requestedByName: strVal(r.requested_by_name || 'Ustoz'),
            reasonUz: strVal(r.reason_uz || ''),
            attendancePct: r.attendance_pct === null || r.attendance_pct === undefined ? null : Number(r.attendance_pct),
            avgScorePct: r.avg_score_pct === null || r.avg_score_pct === undefined ? null : Number(r.avg_score_pct),
            debtSom: numVal(r.debt_som, 0),
            markedLessons: numVal(r.marked_lessons, 0),
            meetsCriteria: Boolean(r.meets_criteria),
            status: strVal(r.status || 'pending'),
            reviewedByName: strVal(r.reviewed_by_name || ''),
            reviewNote: strVal(r.review_note || ''),
            createdAt: strVal(r.created_at || ''),
            reviewedAt: strVal(r.reviewed_at || ''),
          };
        });

      return res.json({
        ok: true,
        items,
        pendingCount: rows.filter((r) => strVal(r.status) === 'pending').length,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Arizalarni yuklab bo'lmadi." });
    }
  });

  app.post('/api/badges/request', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, TEACHER_ROLES);
    if (!actor) return;
    const studentId = strVal(req.body?.studentId);
    const reasonUz = strVal(req.body?.reasonUz || '').trim();
    if (!isUUID(studentId)) {
      return res.status(400).json({ ok: false, error: "O'quvchini tanlang." });
    }
    if (reasonUz.length < 8) {
      return res.status(400).json({
        ok: false,
        error: "Galochka uchun kamida 8 belgidan iborat asosli izoh yozing.",
      });
    }
    try {
      const m = await computeStudentMetricsFromDb(studentId);
      if (!m.student) {
        return res.status(404).json({ ok: false, error: "O'quvchi topilmadi." });
      }
      if (m.student.is_verified_student) {
        return res.status(400).json({ ok: false, error: "Bu o'quvchida galochka allaqachon faol." });
      }
      const existingPending = await sbOptionalGet(
        `student_badge_requests?student_id=eq.${encodeURIComponent(studentId)}&status=eq.pending&select=id&limit=1`
      );
      if (existingPending[0]) {
        return res.status(409).json({
          ok: false,
          error: "Bu o'quvchi bo'yicha ariza allaqachon ko'rib chiqilmoqda.",
        });
      }

      const ins = await sbRest<any[]>(
        'POST',
        'student_badge_requests',
        {
          id: crypto.randomUUID(),
          center_id: m.student.center_id || null,
          student_id: studentId,
          group_id: isUUID(m.groupId) ? m.groupId : null,
          requested_by_user_id: strVal(actor.uuid),
          requested_by_name: stripRoleParentheses(firstNonEmpty(actor.name, 'Ustoz')),
          reason_uz: reasonUz.slice(0, 600),
          attendance_pct: m.attendancePct,
          avg_score_pct: m.avgScorePct,
          debt_som: m.debtSom,
          marked_lessons: m.markedLessons,
          meets_criteria: m.meetsCriteria,
          status: 'pending',
          created_at: new Date().toISOString(),
        },
        'return=representation'
      );
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Arizani yuborib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastDataChanged('students', { action: 'badge_requested', studentId });
      return res.status(201).json({
        ok: true,
        item: ins.data?.[0],
        meetsCriteria: m.meetsCriteria,
        message: m.meetsCriteria
          ? "Galochka arizasi qabulxonaga yuborildi."
          : "Ariza yuborildi (mezonlar to'liq emas — rahbariyat alohida ko'rib chiqadi).",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Arizani yuborishda xatolik." });
    }
  });

  app.post('/api/badges/requests/:id/review', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, REVIEWER_ROLES);
    if (!actor) return;
    const id = strVal(req.params.id);
    const action = strVal(req.body?.action).toLowerCase();
    const reviewNote = strVal(req.body?.reviewNote || '').trim();
    if (!['approve', 'reject'].includes(action)) {
      return res.status(400).json({ ok: false, error: "Noto'g'ri qaror." });
    }
    if (action === 'reject' && reviewNote.length < 3) {
      return res.status(400).json({ ok: false, error: 'Rad etish sababini yozing.' });
    }
    try {
      const rows = await sbOptionalGet(
        `student_badge_requests?id=eq.${encodeURIComponent(id)}&select=*&limit=1`
      );
      const r = rows[0];
      if (!r) return res.status(404).json({ ok: false, error: 'Ariza topilmadi.' });
      if (strVal(r.status) !== 'pending') {
        return res.status(400).json({ ok: false, error: "Bu ariza allaqachon ko'rib chiqilgan." });
      }
      const nowIso = new Date().toISOString();
      const reviewerName = stripRoleParentheses(firstNonEmpty(actor.name, roleLabelUz(roleOf(actor))));
      const nextStatus = action === 'approve' ? 'approved' : 'rejected';

      const updReq = await sbRest(
        'PATCH',
        `student_badge_requests?id=eq.${encodeURIComponent(id)}`,
        {
          status: nextStatus,
          reviewed_by_user_id: strVal(actor.uuid),
          reviewed_by_name: reviewerName,
          review_note: reviewNote.slice(0, 500),
          reviewed_at: nowIso,
        },
        'return=minimal'
      );
      if (!updReq.ok) {
        const { httpStatus, message } = formatSupabaseError(updReq, "Qarorni saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      if (action === 'approve') {
        await sbRest(
          'PATCH',
          `users?user_id=eq.${encodeURIComponent(strVal(r.student_id))}`,
          {
            is_verified_student: true,
            verified_badge_reason: firstNonEmpty(reviewNote, strVal(r.reason_uz)).slice(0, 300),
            verified_at: nowIso,
            updated_at: nowIso,
          },
          'return=minimal'
        );
      }

      broadcastDataChanged('students', { action: `badge_${nextStatus}`, studentId: strVal(r.student_id) });
      return res.json({
        ok: true,
        status: nextStatus,
        message: action === 'approve' ? "Galochka tasdiqlandi." : "Ariza rad etildi.",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Qarorni saqlashda xatolik." });
    }
  });

  app.post('/api/badges/direct', jsonParser, async (req: Request, res: Response) => {
    const actor = await requireAuth(req, res, REVIEWER_ROLES);
    if (!actor) return;
    const studentId = strVal(req.body?.studentId);
    const action = strVal(req.body?.action).toLowerCase();
    const reasonUz = strVal(req.body?.reasonUz || '').trim();
    if (!isUUID(studentId)) {
      return res.status(400).json({ ok: false, error: "O'quvchini tanlang." });
    }
    if (!['grant', 'revoke'].includes(action)) {
      return res.status(400).json({ ok: false, error: "Noto'g'ri amal." });
    }
    if (reasonUz.length < 8) {
      return res.status(400).json({ ok: false, error: "Kamida 8 belgidan iborat asos yozing." });
    }
    try {
      const m = await computeStudentMetricsFromDb(studentId);
      if (!m.student) {
        return res.status(404).json({ ok: false, error: "O'quvchi topilmadi." });
      }
      const nowIso = new Date().toISOString();
      const reviewerName = stripRoleParentheses(firstNonEmpty(actor.name, roleLabelUz(roleOf(actor))));
      const isGrant = action === 'grant';

      await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(studentId)}`,
        {
          is_verified_student: isGrant,
          verified_badge_reason: isGrant ? reasonUz.slice(0, 300) : '',
          verified_at: isGrant ? nowIso : null,
          updated_at: nowIso,
        },
        'return=minimal'
      );

      await sbRest(
        'POST',
        'student_badge_requests',
        {
          id: crypto.randomUUID(),
          center_id: m.student.center_id || null,
          student_id: studentId,
          group_id: isUUID(m.groupId) ? m.groupId : null,
          requested_by_user_id: strVal(actor.uuid),
          requested_by_name: reviewerName,
          reason_uz: reasonUz.slice(0, 600),
          attendance_pct: m.attendancePct,
          avg_score_pct: m.avgScorePct,
          debt_som: m.debtSom,
          marked_lessons: m.markedLessons,
          meets_criteria: m.meetsCriteria,
          status: isGrant ? 'approved' : 'revoked',
          reviewed_by_user_id: strVal(actor.uuid),
          reviewed_by_name: reviewerName,
          review_note: reasonUz.slice(0, 500),
          created_at: nowIso,
          reviewed_at: nowIso,
        },
        'return=minimal'
      );

      broadcastDataChanged('students', { action: isGrant ? 'badge_granted' : 'badge_revoked', studentId });
      return res.json({
        ok: true,
        isVerified: isGrant,
        message: isGrant ? "Galochka berildi." : "Galochka bekor qilindi.",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Amalni bajarib bo'lmadi." });
    }
  });
}

