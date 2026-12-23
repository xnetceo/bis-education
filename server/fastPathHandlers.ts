import { hasServerDatabaseWriteAccess as __bisHasDb } from './supabaseFallbackHelpers.ts';
import type { Express, Request, Response } from 'express';
import express from 'express';
import {
  deleteObjectFromR2,
  deletePrefixFromR2,
  extractR2KeyFromReference,
  getR2PresignedUrl,
  isR2Configured,
  validateR2StoragePath,
} from './r2Storage.ts';
import { broadcastWsEvent } from './wsHub.ts';
import { relayTeacherReplyToParentTelegram } from './parentTelegramBot.ts';
import {
  boolVal,
  firstNonEmpty,
  sbOptionalGet,
  sbRest as sbDirectRest,
  sbRest as sbUnifiedRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import {
  computeGroupUnmarkedAttendance,
  resolveGroupScoped,
} from './supabaseFallbackMutations.ts';
import { emitTeacherNotification } from './notificationScheduler.ts';
import {
  findActiveLiveSessionForTeacher,
  finishLiveLessonForTeacher,
  startLiveLessonForTeacher,
} from './liveLessonRoutes.ts';
import { handleDirectSupabaseFallback } from './supabaseFallback.ts';
import {
  deleteTeacherChatSession,
  listTeacherChatSessions,
  renameTeacherChatSession,
  saveAiFeedbackLesson,
} from './teacherMemory.ts';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readLocalJsonStore, writeLocalJsonStoreAtomic } from './localStoreGuard.ts';
import {
  formatChatMessageRow,
  groupReactionRowsForMessage,
  resolvePermanentMessageMediaUrl,
  type ReplyPreview,
} from './chatMessageMapper.ts';
import { isMessageHiddenForUser } from './chatPermissions.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_FEEDBACK_FILE = path.resolve(process.cwd(), 'uploads', '.ai-feedback-store.json');
const VALID_RATINGS = new Set(['like', 'dislike', 'report']);

interface StoredFeedbackRow {
  feedback_id: string;
  user_id: string;
  user_name?: string;
  user_role: string;
  model_used: string;
  user_prompt: string;
  ai_response: string;
  rating: 'like' | 'dislike' | 'report';
  issue_category: string | null;
  comment: string | null;
  message_key: string | null;
  created_at: string;
  updated_at: string;
}

function readLocalFeedbackStore(): StoredFeedbackRow[] {
  const parsed = readLocalJsonStore<StoredFeedbackRow[]>(LOCAL_FEEDBACK_FILE, []);
  return Array.isArray(parsed) ? parsed : [];
}

function writeLocalFeedbackStore(rows: StoredFeedbackRow[]) {
  writeLocalJsonStoreAtomic(LOCAL_FEEDBACK_FILE, rows.slice(0, 500));
}

export interface FastPathDeps {
  resolveSupabaseConfig: () => { url: string; serviceKey: string };
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
}

function isUUID(v: string): boolean {
  return UUID_RE.test(String(v || '').trim());
}

async function sbRest(
  _cfg: { url: string; serviceKey: string },
  method: string,
  pathAndQuery: string,
  body?: any,
  prefer?: string
): Promise<{ ok: boolean; status: number; data: any; errText: string }> {
  const res = await sbUnifiedRest(method, pathAndQuery, body, prefer);
  return { ok: res.ok, status: res.status, data: res.data, errText: res.errorText };
}

function parseTimeRange(rawTime: string, fallbackDur = 90) {
  const matches = [...String(rawTime || '').matchAll(/(\d{1,2}):(\d{2})/g)];
  let startMin = 9 * 60;
  let endMin = startMin + fallbackDur;
  if (matches.length >= 1) {
    startMin = Number(matches[0][1]) * 60 + Number(matches[0][2]);
    endMin = startMin + fallbackDur;
  }
  if (matches.length >= 2) {
    const parsedEnd = Number(matches[1][1]) * 60 + Number(matches[1][2]);
    if (parsedEnd > startMin) {
      endMin = parsedEnd;
    }
  }
  const durMin = Math.max(30, endMin - startMin);
  const fmt = (m: number) =>
    `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const startLabel = fmt(startMin);
  const endLabel = fmt(endMin);
  return {
    startMin,
    endMin,
    durMin,
    startDB: `${startLabel}:00`,
    endDB: `${endLabel}:00`,
    displayTime: `${startLabel} – ${endLabel}`,
  };
}

function parseHHMM(raw: string): number {
  const m = String(raw || '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return 9 * 60;
  return Number(m[1]) * 60 + Number(m[2]);
}

function resolveScheduleInfo(rawSched: string, customDays: string[]) {
  const days = Array.isArray(customDays)
    ? customDays.map((d) => String(d || '').trim()).filter(Boolean)
    : [];
  const low = String(rawSched || '').trim().toLowerCase();

  if (days.length > 0) {
    if (days.length >= 5) {
      return { dbEnum: 'daily_1h', daysList: days, daysUz: 'Har kuni', sched: 'daily' };
    }
    const evenSet = new Set(['seshanba', 'sesh', 'payshanba', 'pay', 'shanba', 'shan']);
    const evenHits = days.filter((d) => evenSet.has(d.toLowerCase())).length;
    if (evenHits > days.length / 2) {
      return {
        dbEnum: 'even_days_1_5h',
        daysList: days,
        daysUz: days.join(' • '),
        sched: 'even',
      };
    }
    return {
      dbEnum: 'odd_days_1_5h',
      daysList: days,
      daysUz: days.join(' • '),
      sched: 'odd',
    };
  }

  if (low.includes('even') || low.includes('juft') || low.includes('sesh')) {
    return {
      dbEnum: 'even_days_1_5h',
      daysList: ['Seshanba', 'Payshanba', 'Shanba'],
      daysUz: 'Seshanba – Payshanba – Shanba',
      sched: 'even',
    };
  }
  if (low.includes('daily') || low.includes('every') || low.includes('har')) {
    return {
      dbEnum: 'daily_1h',
      daysList: ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'],
      daysUz: 'Har kuni (Dush–Shan)',
      sched: 'daily',
    };
  }
  return {
    dbEnum: 'odd_days_1_5h',
    daysList: ['Dushanba', 'Chorshanba', 'Juma'],
    daysUz: 'Dushanba – Chorshanba – Juma',
    sched: 'odd',
  };
}

function resolveDaysFromRow(row: any): string[] {
  if (Array.isArray(row?.custom_days_list) && row.custom_days_list.length > 0) {
    return row.custom_days_list.map((d: any) => String(d || '').trim()).filter(Boolean);
  }
  const st = String(row?.schedule_type || '').toLowerCase();
  if (st.includes('even')) return ['Seshanba', 'Payshanba', 'Shanba'];
  if (st.includes('daily')) {
    return ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
  }
  return ['Dushanba', 'Chorshanba', 'Juma'];
}

function mapLevelToDB(raw: string): { dbEnum: string; label: string } {
  const low = String(raw || '').trim().toLowerCase();
  if (low.includes('a1') || low.includes('beginner') || low.includes('kids')) {
    return { dbEnum: 'A1_beginner', label: 'Beginner' };
  }
  if (low.includes('a2') || low.includes('elementary')) {
    return { dbEnum: 'A2_elementary', label: 'Elementary' };
  }
  if (low.includes('pre') || low === 'b1' || low === 'b1_pre_intermediate') {
    return { dbEnum: 'B1_pre_intermediate', label: 'Pre-Intermediate' };
  }
  if (low.includes('upper') || low.includes('b2') || low.includes('c1')) {
    return { dbEnum: 'B2_upper_intermediate', label: 'Upper-Intermediate' };
  }
  if (low.includes('b1_plus') || low.includes('intermediate')) {
    return { dbEnum: 'B1_plus_intermediate', label: 'Intermediate' };
  }
  if (low.includes('ielts')) {
    return { dbEnum: 'IELTS_band_7_plus', label: raw.trim() || 'IELTS' };
  }
  return { dbEnum: 'B1_pre_intermediate', label: 'Pre-Intermediate' };
}

function getTashkentTimeParts() {
  const now = new Date();
  const tashkent = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  const yyyy = tashkent.getUTCFullYear();
  const mm = String(tashkent.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(tashkent.getUTCDate()).padStart(2, '0');
  const hh = String(tashkent.getUTCHours()).padStart(2, '0');
  const min = String(tashkent.getUTCMinutes()).padStart(2, '0');
  return { dateIso: `${yyyy}-${mm}-${dd}`, timeStr: `${hh}:${min}` };
}

function encodeLibraryDescriptionWithMeta(desc: string, meta: Record<string, any>): string {
  const cleanDesc = String(desc || '').trim();
  const keys = Object.keys(meta).filter((k) => meta[k] !== undefined && meta[k] !== null && meta[k] !== '');
  if (keys.length === 0) return cleanDesc;
  const filtered: Record<string, any> = {};
  for (const k of keys) filtered[k] = meta[k];
  return `${cleanDesc}\n<!--BIS_META:${JSON.stringify(filtered)}-->`.trim();
}

function extractMissingColumn(errText: string): string | null {
  const m1 = errText.match(/Could not find the '([^']+)' column/i);
  if (m1) return m1[1];
  const m2 = errText.match(/column "([^"]+)" of relation/i);
  if (m2) return m2[1];
  return null;
}

function isPrivilegedAdmin(user: any): boolean {
  const role = String(user?.dbRole || user?.role || '').trim().toLowerCase();
  return ['admin', 'director', 'super_admin', 'owner'].includes(role);
}

/**
 * Registers ultra-fast, schema-resilient Supabase REST endpoints directly in Express
 * for the hot paths (Timetable group creation, Messenger send, Library CRUD & Signed URLs).
 * Eliminates the 18-table sequential reload bottleneck on every mutation.
 */
export function registerFastPathRoutes(app: Express, deps: FastPathDeps) {
  // =========================================================================
  // 1. FAST TIMETABLE GROUP CREATION (Strict non-overlap + schema auto-adapt)
  // =========================================================================
  app.post('/api/groups', express.json({ limit: '1mb' }), async (req: Request, res: Response, next) => {
    const cfg = deps.resolveSupabaseConfig();
    if (!__bisHasDb() && (!cfg.url || !cfg.serviceKey)) return next();

    const authHeader = String(req.headers.authorization || '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    const actorRole = String(user.dbRole || user.role || '').toLowerCase();
    if (actorRole === 'student') {
      res.status(403).json({ ok: false, error: "O'quvchilar yangi guruh yarata olmaydi." });
      return;
    }
    if (!isUUID(teacherUUID)) return next();

    const isCenterStaff = ['reception', 'director', 'admin', 'super_admin', 'owner'].includes(actorRole);
    const isTeacherProposal = !isCenterStaff;

    try {
      const payload = req.body || {};
      const code = String(payload.name || payload.groupCode || payload.id || '')
        .trim()
        .toUpperCase();
      if (!code) {
        res.status(400).json({ ok: false, error: 'Guruh kodi yoki nomini kiriting' });
        return;
      }

      const customDays = Array.isArray(payload.daysList)
        ? payload.daysList
        : Array.isArray(payload.days)
        ? payload.days
        : [];
      const schedInfo = resolveScheduleInfo(
        String(
          payload.sched ||
            payload.cat ||
            payload.scheduleType ||
            (!Array.isArray(payload.days) ? payload.days : '') ||
            'odd'
        ),
        customDays
      );
      const levelInfo = mapLevelToDB(String(payload.level || 'Pre-Intermediate'));
      const rawTimeStr =
        payload.time ||
        (payload.startTime && payload.endTime
          ? `${payload.startTime} – ${payload.endTime}`
          : payload.startTime || '09:00 – 10:30');
      const timeInfo = parseTimeRange(
        String(rawTimeStr),
        Number(payload.durationMin) || 90
      );
      const price = Math.max(0, Number(payload.monthlyPrice || payload.price) || 500000);

      // Fetch all relevant groups (active + pending approval + recruiting) for conflict checks & schema discovery
      const allActiveGroupsRes = await sbRest(
        cfg,
        'GET',
        'groups?select=*'
      );
      const rawAllGroups: any[] = Array.isArray(allActiveGroupsRes.data) ? allActiveGroupsRes.data : [];
      const sampleGroups: any[] = rawAllGroups.filter((eg) => {
        const st = String(eg?.approval_status || '').toLowerCase();
        if (st === 'rejected') return false;
        return eg?.is_active !== false || st === 'pending_approval' || st === 'recruiting';
      });
      const existingGroups: any[] = sampleGroups.filter(
        (eg) =>
          String(eg.main_teacher_id || '') === teacherUUID ||
          String(eg.support_teacher_id || '') === teacherUUID ||
          String(eg.third_teacher_id || '') === teacherUUID
      );

      const normRoom = (r: any) =>
        String(r || '')
          .trim()
          .toLowerCase()
          .replace(/[\s_-]*xona\b/g, '')
          .replace(/\b(room|xona)[\s_-]*/g, '')
          .replace(/\s+/g, '');
      const candRoomNorm = normRoom(payload.room || payload.roomNumber);

      // Strict time-overlap validation for BOTH teacher AND room (adjacent back-to-back lessons allowed!)
      const newDaysSet = new Set(schedInfo.daysList.map((d) => d.toLowerCase()));
      for (const eg of sampleGroups) {
        const egDays = resolveDaysFromRow(eg);
        const sharedDay = egDays.find((d) => newDaysSet.has(d.toLowerCase()));
        if (!sharedDay) continue;

        const egStart = parseHHMM(String(eg.lesson_start_time || '09:00'));
        const egDur = Math.max(30, Number(eg.lesson_duration_min) || 90);
        let egEnd = egStart + egDur;
        if (eg.lesson_end_time) {
          const pe = parseHHMM(String(eg.lesson_end_time));
          if (pe > egStart) egEnd = pe;
        }
        if (!(timeInfo.startMin < egEnd && egStart < timeInfo.endMin)) continue;

        const isSameTeacher =
          String(eg.main_teacher_id || '') === teacherUUID ||
          String(eg.support_teacher_id || '') === teacherUUID ||
          String(eg.third_teacher_id || '') === teacherUUID;
        if (isSameTeacher) {
          res.status(400).json({
            ok: false,
            error: `${sharedDay} kuni ${timeInfo.displayTime} vaqtda sizning ${eg.group_code || 'mavjud'} guruhingiz darsi bor. Bo'sh vaqtni tanlang.`,
          });
          return;
        }
        const egRoomNorm = normRoom(eg.room_number);
        if (candRoomNorm && egRoomNorm && candRoomNorm === egRoomNorm) {
          res.status(409).json({
            ok: false,
            error: `${sharedDay} kuni ${timeInfo.displayTime} vaqtda ${eg.room_number} xonasi ${eg.group_code || 'boshqa'} guruhi bilan band.`,
          });
          return;
        }
      }

      // Discover exact live column names and valid enum values from existing rows
      const knownCols = new Set<string>();
      let fixedRoom = '';
      let branchId = '';
      let sampleGenDir = '';
      let sampleIeltsDir = '';
      let sampleUnitId = '';
      let sampleSupportId = '';
      let sampleMaxCap = 15;

      for (const row of [...existingGroups, ...sampleGroups]) {
        if (!row || typeof row !== 'object') continue;
        Object.keys(row).forEach((k) => knownCols.add(k));
        if (!fixedRoom && row.main_teacher_id === teacherUUID && row.room_number) {
          fixedRoom = String(row.room_number).trim();
        }
        if (!branchId && row.branch_id) branchId = String(row.branch_id).trim();
        if (row.direction) {
          const d = String(row.direction).trim();
          if (d.toLowerCase().includes('ielts')) {
            if (!sampleIeltsDir) sampleIeltsDir = d;
          } else if (!sampleGenDir) {
            sampleGenDir = d;
          }
        }
        if (!sampleUnitId && isUUID(String(row.current_unit_id || ''))) {
          sampleUnitId = String(row.current_unit_id);
        }
        if (!sampleSupportId && isUUID(String(row.support_teacher_id || ''))) {
          sampleSupportId = String(row.support_teacher_id);
        }
        if (Number(row.max_capacity) > 0) {
          sampleMaxCap = Number(row.max_capacity);
        }
      }

      const wantIelts =
        String(payload.direction || '').toLowerCase().includes('ielts') ||
        String(payload.level || '').toLowerCase().includes('ielts');
      const directionEnum = wantIelts
        ? sampleIeltsDir || sampleGenDir || 'IELTS'
        : sampleGenDir || sampleIeltsDir || 'General English';
      const assignedRoom = fixedRoom || String(payload.room || '').trim() || '1-xona';

      const rawStartDate = String(payload.startDate || payload.start_date || '').trim().slice(0, 10);
      const startDateIso = /^\d{4}-\d{2}-\d{2}$/.test(rawStartDate)
        ? rawStartDate
        : getTashkentTimeParts().dateIso;
      const proposalNote = String(payload.proposalNote || payload.note || '').trim().slice(0, 500);
      const targetMaxCap = Math.max(4, Math.min(60, Number(payload.maxStudents || payload.maxCapacity) || sampleMaxCap || 15));
      const minStudentsToLaunch = Math.max(
        1,
        Math.min(targetMaxCap, Number(payload.minStudentsToLaunch || payload.minStudents) || 4)
      );

      const insertBody: Record<string, any> = {
        group_code: code,
        direction: directionEnum,
        level: levelInfo.dbEnum,
        schedule_type: schedInfo.dbEnum,
        lesson_start_time: timeInfo.startDB,
        lesson_duration_min: timeInfo.durMin,
        room_number: assignedRoom,
        main_teacher_id: teacherUUID,
        monthly_price_som: price,
        is_pinned: isTeacherProposal ? false : Boolean(payload.pinned || payload.isPinned),
        is_live_now: isTeacherProposal ? false : Boolean(payload.live || payload.isLive),
        group_rating_pct: 0,
        is_active: isTeacherProposal ? false : true,
        approval_status: isTeacherProposal ? 'pending_approval' : 'active',
        requested_by_teacher_id: teacherUUID,
        proposal_note: proposalNote,
        min_students_to_launch: minStudentsToLaunch,
        start_date: startDateIso,
      };

      if (branchId && (knownCols.size === 0 || knownCols.has('branch_id'))) {
        insertBody.branch_id = branchId;
      }
      if (knownCols.has('max_capacity')) insertBody.max_capacity = targetMaxCap;
      if (knownCols.has('max_students')) insertBody.max_students = targetMaxCap;
      if (sampleSupportId && (knownCols.size === 0 || knownCols.has('support_teacher_id'))) {
        insertBody.support_teacher_id = sampleSupportId;
      }
      if (knownCols.has('lesson_end_time')) insertBody.lesson_end_time = timeInfo.endDB;
      if (knownCols.has('custom_days_list') && customDays.length > 0) {
        insertBody.custom_days_list = schedInfo.daysList;
      }
      if (knownCols.has('current_unit_id') && sampleUnitId) {
        insertBody.current_unit_id = sampleUnitId;
      }

      // Adaptive insert: strip any unknown column or supply missing NOT NULL FK automatically
      let createdRes = await sbRest(cfg, 'POST', 'groups', insertBody, 'return=representation');
      for (let retry = 0; retry < 4 && !createdRes.ok; retry++) {
        const errTxt = createdRes.errText || '';
        if (errTxt.includes('23505')) {
          res.status(400).json({
            ok: false,
            error: `«${code}» nomli guruh allaqachon mavjud. Boshqa nom kiriting.`,
          });
          return;
        }
        const missingCol = extractMissingColumn(errTxt);
        if (missingCol && missingCol in insertBody) {
          delete insertBody[missingCol];
          createdRes = await sbRest(cfg, 'POST', 'groups', insertBody, 'return=representation');
          continue;
        }
        if (errTxt.includes('23502')) {
          if (errTxt.includes('current_unit_id') && sampleUnitId) {
            insertBody.current_unit_id = sampleUnitId;
          } else if (errTxt.includes('support_teacher_id') && sampleSupportId) {
            insertBody.support_teacher_id = sampleSupportId;
          } else if (errTxt.includes('branch_id') && branchId) {
            insertBody.branch_id = branchId;
          } else {
            break;
          }
          createdRes = await sbRest(cfg, 'POST', 'groups', insertBody, 'return=representation');
          continue;
        }
        if (errTxt.includes('22P02') && errTxt.toLowerCase().includes('direction')) {
          // Fallback to existing group's exact direction value
          if (sampleGenDir && insertBody.direction !== sampleGenDir) {
            insertBody.direction = sampleGenDir;
            createdRes = await sbRest(cfg, 'POST', 'groups', insertBody, 'return=representation');
            continue;
          }
        }
        break;
      }

      if (!createdRes.ok || !Array.isArray(createdRes.data) || createdRes.data.length === 0) {
        console.error('[FastPath CreateGroup Error]:', createdRes.status, createdRes.errText.slice(0, 300));
        res.status(400).json({
          ok: false,
          error: "Yangi darsni saqlab bo'lmadi. Ma'lumotlarni tekshirib qayta urinib ko'ring.",
        });
        return;
      }

      const row = createdRes.data[0];
      const formattedGroup = {
        id: row.group_code || code,
        uuid: row.group_id,
        teacherId: user.id || teacherUUID,
        name: row.group_code || code,
        level: levelInfo.label,
        room: row.room_number || assignedRoom,
        sched: schedInfo.sched,
        daysList: schedInfo.daysList,
        daysUz: schedInfo.daysUz,
        time: timeInfo.displayTime,
        sortMin: timeInfo.startMin,
        price,
        paidCount: 0,
        unpaidCount: 0,
        students: 0,
        rating: 0,
        attPct: 0,
        hwPct: 0,
        isLive: Boolean(row.is_live_now),
        isPinned: Boolean(row.is_pinned),
        isActive: row.is_active !== false,
        approvalStatus: String(row.approval_status || (isTeacherProposal ? 'pending_approval' : 'active')),
        proposalNote: String(row.proposal_note || proposalNote),
        minStudentsToLaunch: Number(row.min_students_to_launch || minStudentsToLaunch),
        maxStudents: Number(row.max_students || row.max_capacity || targetMaxCap),
        startDate: String(row.start_date || startDateIso).slice(0, 10),
        unit: row.current_unit_title || row.current_unit_code || 'Unit 1',
        unitCode: row.current_unit_code || 'Unit 1',
        unitTitle: row.current_unit_title || '',
        unitTopic: row.current_unit_topic || '',
      };

      if (isTeacherProposal) {
        // Notify all active Reception, Director, and Admin users in real time!
        try {
          const staffRows = await sbOptionalGet(
            'users?select=user_id,role,is_active'
          );
          const recipientIds = (Array.isArray(staffRows) ? staffRows : [])
            .filter((u: any) => {
              if (u?.is_active === false) return false;
              const r = String(u?.role || '').toLowerCase();
              return ['reception', 'director', 'admin', 'super_admin', 'owner'].includes(r);
            })
            .map((u: any) => String(u.user_id || '').trim())
            .filter(Boolean);
          const teacherName = String(user.full_name || user.name || 'Ustoz').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
          const notifTitle = `Yangi guruh so'rovi: ${formattedGroup.name}`;
          const notifBody = `${teacherName} • ${levelInfo.label} • ${schedInfo.daysUz} (${timeInfo.displayTime}) • ${assignedRoom}${proposalNote ? ` — ${proposalNote}` : ''}`;

          await Promise.all(
            recipientIds.map((rid) =>
              sbRest(cfg, 'POST', 'notifications', {
                id: crypto.randomUUID(),
                user_id: rid,
                group_id: String(row.group_id),
                type: 'group_request',
                title: notifTitle,
                body: notifBody,
                action_url: '/reception/groups?tab=requests',
                is_read: false,
              }, 'return=minimal').catch(() => {})
            )
          );
          if (recipientIds.length > 0) {
            broadcastWsEvent(
              'notification:new',
              {
                type: 'group_request',
                title: notifTitle,
                body: notifBody,
                groupId: String(row.group_id),
                actionUrl: '/reception/groups?tab=requests',
                createdAt: new Date().toISOString(),
              },
              recipientIds
            );
          }
        } catch (nErr: any) {
          console.warn('[FastPath CreateGroup Notify Warning]:', nErr?.message || nErr);
        }
        broadcastWsEvent('data:changed', { domain: 'groups', scope: 'groups', ts: Date.now() });
        broadcastWsEvent('data:changed', { domain: 'notifications', ts: Date.now() });

        res.json({
          ok: true,
          pendingApproval: true,
          group: formattedGroup,
          groupUuid: row.group_id,
          message: `${formattedGroup.name} guruhi bo'yicha so'rov Receptionga yuborildi. Tasdiqlanib, o'quvchilar to'lgach ishga tushiriladi.`,
        });
        return;
      }

      broadcastWsEvent('data:changed', { domain: 'groups', scope: 'groups', ts: Date.now() });
      res.json({
        ok: true,
        pendingApproval: false,
        group: formattedGroup,
        groupUuid: row.group_id,
        message: `${formattedGroup.name} guruhi jadvalga qo'shildi`,
      });
    } catch (err: any) {
      console.error('[FastPath CreateGroup Exception]:', err?.message || err);
      res.status(500).json({ ok: false, error: "Guruhni saqlab bo'lmadi, qayta urinib ko'ring" });
    }
  });

  // =========================================================================
  // 1B. TEACHER GROUP REQUESTS LIST (GET /api/groups/my-requests)
  // =========================================================================
  app.get('/api/groups/my-requests', async (req: Request, res: Response) => {
    const authHeader = String(req.headers.authorization || '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    const actorRole = String(user.dbRole || user.role || '').toLowerCase();
    const isCenterStaff = ['reception', 'director', 'admin', 'super_admin', 'owner'].includes(actorRole);
    try {
      const [allGroups, allEnrs] = await Promise.all([
        sbOptionalGet('groups?select=*&order=created_at.desc'),
        sbOptionalGet('group_enrollments?select=group_id,student_id'),
      ]);
      const countByGroup = new Map<string, number>();
      for (const e of Array.isArray(allEnrs) ? allEnrs : []) {
        const gid = String(e?.group_id || '');
        if (gid) countByGroup.set(gid, (countByGroup.get(gid) || 0) + 1);
      }
      const items = (Array.isArray(allGroups) ? allGroups : [])
        .filter((g: any) => {
          const st = String(g?.approval_status || 'active').toLowerCase();
          if (st !== 'pending_approval' && st !== 'recruiting' && st !== 'rejected') return false;
          if (isCenterStaff) return true;
          return (
            String(g?.requested_by_teacher_id || '') === teacherUUID ||
            String(g?.main_teacher_id || '') === teacherUUID
          );
        })
        .map((g: any) => {
          const gid = String(g.group_id || '');
          const st = String(g.approval_status || 'pending_approval').toLowerCase();
          const daysList = resolveDaysFromRow(g);
          const sTime = String(g.lesson_start_time || '09:00').slice(0, 5);
          const eTime = String(g.lesson_end_time || '').slice(0, 5);
          return {
            id: gid,
            groupCode: String(g.group_code || ''),
            level: String(g.level || 'Pre-Intermediate'),
            room: String(g.room_number || ''),
            scheduleType: String(g.schedule_type || 'odd'),
            daysList,
            daysUz: daysList.length >= 6 ? 'Har kuni' : daysList.map((d) => d.slice(0, 4)).join(' • '),
            time: eTime ? `${sTime} – ${eTime}` : sTime,
            approvalStatus: st,
            proposalNote: String(g.proposal_note || ''),
            rejectionReason: String(g.rejection_reason || ''),
            studentsCount: countByGroup.get(gid) || 0,
            minStudentsToLaunch: Math.max(1, Number(g.min_students_to_launch || 4)),
            maxStudents: Math.max(1, Number(g.max_students || g.max_capacity || 15)),
            createdAt: g.created_at || null,
            approvedAt: g.approved_at || null,
            startDate: g.start_date ? String(g.start_date).slice(0, 10) : '',
          };
        });
      res.json({ ok: true, items });
    } catch (err: any) {
      console.error('[GET /api/groups/my-requests]:', err?.message || err);
      res.status(500).json({ ok: false, error: "Guruh so'rovlarini yuklashda xatolik." });
    }
  });

  // =========================================================================
  // 2A. LIGHTWEIGHT ACTIVE-CHAT DELTA SYNC (GET /api/chat/:chatKey/messages)
  // =========================================================================
  app.get('/api/chat/:chatKey/messages', async (req: Request, res: Response) => {
    const cfg = deps.resolveSupabaseConfig();
    if (!__bisHasDb() && (!cfg.url || !cfg.serviceKey)) {
      res.status(503).json({ ok: false, error: "Ma'lumotlar bazasi ulanishi sozlanmagan" });
      return;
    }

    const authHeader = String(req.headers.authorization || '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    if (!isUUID(teacherUUID)) {
      res.status(401).json({ ok: false, error: 'Foydalanuvchi sessiyasi yaroqsiz' });
      return;
    }

    try {
      const rawChatKey = decodeURIComponent(String(req.params.chatKey || '')).trim();
      const chatKey = rawChatKey.replace(/^(group|grp|dm):/i, '').trim();
      const forceDirect = /^dm:/i.test(rawChatKey);
      const forceGroup = /^(group|grp):/i.test(rawChatKey);
      const rawLimit = Number(req.query.limit || 50);
      const limit = Number.isFinite(rawLimit) ? Math.max(5, Math.min(100, Math.floor(rawLimit))) : 50;
      if (!chatKey) {
        res.status(400).json({ ok: false, error: 'chatKey talab qilinadi' });
        return;
      }

      const teacherDisplayCode = String(user.id || user.display_code || '').trim();
      const isSelfCode = Boolean(
        chatKey.toLowerCase() === 'saved' ||
          chatKey === teacherUUID ||
          (teacherDisplayCode && chatKey.toLowerCase() === teacherDisplayCode.toLowerCase())
      );

      const hydrateMessages = async (
        rawRows: any[],
        dbTable: 'direct_messages' | 'group_contextual_messages',
        fallbackUserInfo?: Map<string, { full_name?: string; avatar_gcs_url?: string; role?: string }>
      ) => {
        const visibleRows = rawRows.filter((r: any) => !isMessageHiddenForUser(r, teacherUUID));
        if (visibleRows.length === 0) return [];

        const msgIds = Array.from(
          new Set(visibleRows.map((r: any) => String(r.message_id || r.id || '')).filter(isUUID))
        );
        const targetCol = dbTable === 'direct_messages' ? 'direct_message_id' : 'group_message_id';

        // Batch load reactions for all returned messages
        const reactionsByMsgId = new Map<string, any[]>();
        const readByOthersSet = new Set<string>();
        const senderByMsgId = new Map<string, string>();
        const extraUserIds = new Set<string>();
        visibleRows.forEach((r: any) => {
          const mid = String(r.message_id || r.id || '').trim();
          const sId = String(r.sender_user_id || r.sender_id || '').trim();
          if (mid && sId) senderByMsgId.set(mid, sId);
          if (isUUID(sId)) extraUserIds.add(sId);
        });

        if (msgIds.length > 0) {
          const rxRes = await sbRest(
            cfg,
            'GET',
            `message_reactions?select=reaction_id,${targetCol},user_id,reaction_value,reaction_kind&${targetCol}=in.(${msgIds.join(',')})&order=created_at.asc`
          );
          if (rxRes.ok && Array.isArray(rxRes.data)) {
            for (const rx of rxRes.data) {
              const mid = String(rx?.[targetCol] || '').trim();
              if (!mid) continue;
              const list = reactionsByMsgId.get(mid) || [];
              list.push(rx);
              reactionsByMsgId.set(mid, list);
              const uid = String(rx?.user_id || '').trim();
              if (isUUID(uid)) extraUserIds.add(uid);
            }
          }
          const rrRes = await sbRest(
            cfg,
            'GET',
            `message_read_receipts?select=${targetCol},user_id,read_at&${targetCol}=in.(${msgIds.join(',')})`
          );
          if (rrRes.ok && Array.isArray(rrRes.data)) {
            for (const rr of rrRes.data) {
              const rMid = String(rr?.[targetCol] || '').trim();
              const rUid = String(rr?.user_id || '').trim();
              const msgSender = senderByMsgId.get(rMid) || teacherUUID;
              if (rMid && rUid && rUid !== msgSender) readByOthersSet.add(rMid);
            }
          }
        }

        // Batch load any missing reply targets so replyTo preview always resolves
        const rowById = new Map<string, any>();
        visibleRows.forEach((r: any) => {
          const id = String(r.message_id || r.id || '').trim();
          if (id) rowById.set(id, r);
        });
        const missingReplyIds = Array.from(
          new Set(
            visibleRows
              .map((r: any) => String(r.reply_to_message_id || r.reply_to_id || '').trim())
              .filter((rid) => isUUID(rid) && !rowById.has(rid))
          )
        );
        if (missingReplyIds.length > 0) {
          const repRes = await sbRest(
            cfg,
            'GET',
            `${dbTable}?select=message_id,sender_user_id,message_text,message_type&message_id=in.(${missingReplyIds.join(',')})`
          );
          if (repRes.ok && Array.isArray(repRes.data)) {
            for (const rr of repRes.data) {
              const rid = String(rr?.message_id || rr?.id || '').trim();
              if (!rid) continue;
              rowById.set(rid, rr);
              const sId = String(rr?.sender_user_id || rr?.sender_id || '').trim();
              if (isUUID(sId)) extraUserIds.add(sId);
            }
          }
        }

        // Batch load user info (senders + reactors + reply authors)
        const userInfoMap = new Map<string, { full_name?: string; avatar_gcs_url?: string; role?: string }>(
          fallbackUserInfo ? Array.from(fallbackUserInfo.entries()) : []
        );
        userInfoMap.set(teacherUUID, {
          full_name: String(user.name || 'Ustoz'),
          avatar_gcs_url: String(user.avatar || ''),
          role: String(user.role || 'Ustoz'),
        });
        const missingUsers = Array.from(extraUserIds).filter((uid) => !userInfoMap.has(uid));
        if (missingUsers.length > 0) {
          const uRes = await sbRest(
            cfg,
            'GET',
            `users?select=user_id,full_name,avatar_gcs_url,role&user_id=in.(${missingUsers.join(',')})`
          );
          if (uRes.ok && Array.isArray(uRes.data)) {
            for (const u of uRes.data) {
              if (u?.user_id) {
                userInfoMap.set(String(u.user_id), {
                  full_name: String(u.full_name || 'Foydalanuvchi'),
                  avatar_gcs_url: String(u.avatar_gcs_url || '').includes('r2.cloudflarestorage.com')
                    ? `/api/media/stream?path=${encodeURIComponent(decodeURIComponent(new URL(String(u.avatar_gcs_url)).pathname.split('/').filter(Boolean).slice(1).join('/')))}`
                    : String(u.avatar_gcs_url || ''),
                  role: String(u.role || ''),
                });
              }
            }
          }
        }

        return visibleRows.map((r: any) => {
          const mid = String(r.message_id || r.id || '').trim();
          const sId = String(r.sender_user_id || r.sender_id || '').trim();
          const isMine = sId === teacherUUID;
          const sInfo = userInfoMap.get(sId);
          const replyId = String(r.reply_to_message_id || r.reply_to_id || '').trim();
          let replyTo: ReplyPreview | null = null;
          if (replyId && rowById.has(replyId)) {
            const repRow = rowById.get(replyId);
            const repSenderId = String(repRow.sender_user_id || repRow.sender_id || '').trim();
            const repSenderName =
              repSenderId === teacherUUID
                ? String(user.name || 'Ustoz')
                : String(userInfoMap.get(repSenderId)?.full_name || 'Foydalanuvchi');
            replyTo = {
              id: replyId,
              sender: repSenderName,
              text: String(repRow.message_text ?? repRow.body_text ?? repRow.content ?? ''),
              type: String(repRow.message_type || repRow.msg_type || 'text'),
            };
          }

          return formatChatMessageRow(r, {
            senderName: isMine ? String(user.name || 'Ustoz') : sInfo?.full_name || 'Foydalanuvchi',
            senderAvatar: sInfo?.avatar_gcs_url || '',
            isMine,
            isRead: readByOthersSet.has(mid),
            dbTable,
            reactions: groupReactionRowsForMessage(reactionsByMsgId.get(mid) || [], teacherUUID, userInfoMap),
            replyTo,
          });
        });
      };

      const fetchTableMessages = async (
        table: 'direct_messages' | 'group_contextual_messages',
        filterQuery: string
      ): Promise<any[]> => {
        const attempts = [
          `${table}?select=*&${filterQuery}&is_deleted=neq.true&order=created_at.desc&limit=${limit}`,
          `${table}?select=*&${filterQuery}&is_deleted=neq.true&order=sent_at.desc&limit=${limit}`,
          `${table}?select=*&${filterQuery}&order=created_at.desc&limit=${limit}`,
          `${table}?select=*&${filterQuery}&order=sent_at.desc&limit=${limit}`,
        ];
        for (const relPath of attempts) {
          const r = await sbRest(cfg, 'GET', relPath);
          if (r.ok && Array.isArray(r.data)) {
            return r.data.slice().reverse();
          }
          if (!extractMissingColumn(r.errText || '')) {
            break;
          }
        }
        return [];
      };

      // 1) Check if chatKey is a group first (when not self/saved and not explicitly dm:)
      if (!isSelfCode && !forceDirect) {
        const gFilter = isUUID(chatKey)
          ? `group_id=eq.${encodeURIComponent(chatKey)}`
          : `group_code=ilike.${encodeURIComponent(chatKey)}`;
        const gRes = await sbRest(cfg, 'GET', `groups?select=group_id,group_code&${gFilter}&limit=1`);
        const gRow = gRes.ok && Array.isArray(gRes.data) && gRes.data[0] ? gRes.data[0] : null;
        if (gRow?.group_id) {
          const rows = await fetchTableMessages(
            'group_contextual_messages',
            `group_id=eq.${encodeURIComponent(String(gRow.group_id))}`
          );
          const messages = await hydrateMessages(rows, 'group_contextual_messages');
          res.json({ ok: true, chatKey: gRow.group_code || rawChatKey, messages });
          return;
        }
        if (forceGroup) {
          res.json({ ok: true, chatKey: rawChatKey, messages: [] });
          return;
        }
      }

      // 2) Otherwise treat as direct / saved chat
      let peerUuid = teacherUUID;
      let peerName = String(user.name || 'Ustoz');
      let peerAvatar = String(user.avatar || '');
      if (!isSelfCode) {
        const uFilter = isUUID(chatKey)
          ? `user_id=eq.${encodeURIComponent(chatKey)}`
          : `display_code=ilike.${encodeURIComponent(chatKey)}`;
        const uRes = await sbRest(cfg, 'GET', `users?select=user_id,full_name,display_code,avatar_gcs_url&${uFilter}&limit=1`);
        const uRow = uRes.ok && Array.isArray(uRes.data) && uRes.data[0] ? uRes.data[0] : null;
        if (!uRow?.user_id) {
          res.json({ ok: true, chatKey, messages: [] });
          return;
        }
        peerUuid = String(uRow.user_id);
        peerName = String(uRow.full_name || 'Foydalanuvchi');
        peerAvatar = String(uRow.avatar_gcs_url || '');
      }

      const [lowId, highId] = teacherUUID <= peerUuid ? [teacherUUID, peerUuid] : [peerUuid, teacherUUID];
      const convRes = await sbRest(
        cfg,
        'GET',
        `direct_conversations?user_low_id=eq.${encodeURIComponent(lowId)}&user_high_id=eq.${encodeURIComponent(highId)}&select=conversation_id&limit=1`
      );
      const convId =
        convRes.ok && Array.isArray(convRes.data) && convRes.data[0]?.conversation_id
          ? String(convRes.data[0].conversation_id)
          : '';

      const orParts: string[] = [];
      if (convId) {
        orParts.push(`conversation_id.eq.${convId}`);
      }
      if (isSelfCode) {
        orParts.push(`and(sender_user_id.eq.${teacherUUID},recipient_user_id.eq.${teacherUUID})`);
      } else {
        orParts.push(`and(sender_user_id.eq.${teacherUUID},recipient_user_id.eq.${peerUuid})`);
        orParts.push(`and(sender_user_id.eq.${peerUuid},recipient_user_id.eq.${teacherUUID})`);
      }

      let dmRows = await fetchTableMessages('direct_messages', `or=(${orParts.join(',')})`);
      if (dmRows.length === 0 && convId) {
        dmRows = await fetchTableMessages('direct_messages', `conversation_id=eq.${encodeURIComponent(convId)}`);
      }

      const peerInfoMap = new Map<string, { full_name?: string; avatar_gcs_url?: string; role?: string }>();
      peerInfoMap.set(peerUuid, { full_name: peerName, avatar_gcs_url: peerAvatar });

      const messages = await hydrateMessages(dmRows, 'direct_messages', peerInfoMap);
      res.json({ ok: true, chatKey: isSelfCode ? 'saved' : chatKey, messages });
    } catch (err: any) {
      console.error('[ChatFastPath GET messages Error]:', err?.message || err);
      res.status(500).json({ ok: false, error: "Xabarlarni yuklab bo'lmadi" });
    }
  });

  // =========================================================================
  // 2. FAST CHAT MESSAGE SEND (~100ms single INSERT, no 18-table state reload)
  // =========================================================================
  app.post('/api/chat/:chatKey/messages', express.json({ limit: '2mb' }), async (req: Request, res: Response) => {
    const cfg = deps.resolveSupabaseConfig();
    if (!__bisHasDb() && (!cfg.url || !cfg.serviceKey)) {
      console.error('[ChatFastPath] Supabase configuration missing during POST /api/chat/:chatKey/messages');
      res.status(503).json({
        ok: false,
        error: "Ma'lumotlar bazasi ulanishi sozlanmagan. Server sozlamalarini tekshiring.",
      });
      return;
    }

    const authHeader = String(req.headers.authorization || '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    if (!isUUID(teacherUUID)) {
      res.status(401).json({ ok: false, error: 'Foydalanuvchi sessiyasi yaroqsiz' });
      return;
    }

    try {
      const rawPostChatKey = decodeURIComponent(String(req.params.chatKey || '')).trim();
      const chatKey = rawPostChatKey.replace(/^(group|grp|dm):/i, '').trim();
      const postForceDirect = /^dm:/i.test(rawPostChatKey);
      if (!chatKey) {
        res.status(400).json({ ok: false, error: 'Chat identifikatori ko‘rsatilmagan' });
        return;
      }
      const body = req.body || {};
      const text = String(body.text || '').trim();
      const msgType = String(body.type || 'text').trim() || 'text';
      const rawMediaUrl = String(
        body.mediaUrl || body.photoUrl || body.videoUrl || body.docUrl || body.voiceSrc || ''
      ).trim();

      const mediaMeta: Record<string, any> = {};
      if (body.docName) mediaMeta.docName = String(body.docName).trim();
      if (body.docSize) mediaMeta.docSize = String(body.docSize).trim();
      if (body.photoTitle) mediaMeta.photoTitle = String(body.photoTitle).trim();
      if (body.videoTitle) mediaMeta.videoTitle = String(body.videoTitle).trim();
      if (body.voiceDur) mediaMeta.voiceDur = String(body.voiceDur).trim();
      if (Number(body.voiceSeconds) > 0) mediaMeta.voiceSeconds = Number(body.voiceSeconds);
      if (Array.isArray(body.voicePeaks) && body.voicePeaks.length > 0) {
        mediaMeta.voicePeaks = body.voicePeaks
          .slice(0, 64)
          .map((n: any) => Math.max(3, Math.min(24, Math.round(Number(n) || 3))));
      }
      const incomingStoragePath = String(
        body.storage_path || body.storagePath || body.mediaStoragePath || mediaMeta.storage_path || ''
      ).trim();
      const mediaUrl = resolvePermanentMessageMediaUrl(rawMediaUrl, incomingStoragePath);

      if (!text && !mediaUrl) {
        res.status(400).json({ ok: false, error: 'Xabar matnini kiriting' });
        return;
      }

      const { dateIso, timeStr } = getTashkentTimeParts();

      // 1) Check if chatKey matches a group (UUID or group_code case-insensitively)
      const groupFilter = isUUID(chatKey)
        ? `group_id=eq.${encodeURIComponent(chatKey)}`
        : `group_code=ilike.${encodeURIComponent(chatKey)}`;
      const grpLookup = postForceDirect
        ? { ok: true, data: [] }
        : await sbRest(
            cfg,
            'GET',
            `groups?${groupFilter}&select=group_id,group_code,main_teacher_id,support_teacher_id&limit=1`
          );
      const matchedGroup = Array.isArray(grpLookup.data) && grpLookup.data[0] ? grpLookup.data[0] : null;

      if (matchedGroup?.group_id) {
        const clientMsgId = String(body.clientMsgId || '').trim().slice(0, 120);
        const storagePath = incomingStoragePath;
        const canonicalGroupKey = matchedGroup.group_code || chatKey;
        const insertPayload: Record<string, any> = {
          group_id: matchedGroup.group_id,
          sender_user_id: teacherUUID,
          message_text: text,
          message_type: msgType,
        };
        if (mediaUrl) insertPayload.media_url = mediaUrl;
        if (storagePath) {
          insertPayload.storage_path = storagePath;
          mediaMeta.storage_path = storagePath;
        }
        if (isUUID(String(body.replyToId || ''))) insertPayload.reply_to_message_id = body.replyToId;
        if (clientMsgId) {
          mediaMeta.clientMsgId = clientMsgId;
          if (isUUID(clientMsgId)) {
            insertPayload.client_msg_id = clientMsgId;
          }
        }
        if (Object.keys(mediaMeta).length > 0) insertPayload.media_meta = mediaMeta;

        let ins = await sbRest(cfg, 'POST', 'group_contextual_messages', insertPayload, 'return=representation');
        for (let attempt = 0; attempt < 12 && !ins.ok; attempt++) {
          const errTxt = ins.errText || '';
          const badCol = extractMissingColumn(errTxt);
          if (badCol) {
            if (badCol === 'sender_user_id') {
              delete insertPayload.sender_user_id;
              insertPayload.sender_id = teacherUUID;
            } else {
              delete insertPayload[badCol];
            }
            ins = await sbRest(cfg, 'POST', 'group_contextual_messages', insertPayload, 'return=representation');
            continue;
          }
          // 22P02: invalid input syntax (e.g. non-UUID client_msg_id or reply_to_message_id)
          if (errTxt.includes('22P02') || /invalid input syntax/i.test(errTxt)) {
            let stripped = false;
            if ('client_msg_id' in insertPayload) {
              delete insertPayload.client_msg_id;
              stripped = true;
            } else if ('reply_to_message_id' in insertPayload) {
              delete insertPayload.reply_to_message_id;
              stripped = true;
            } else if ('media_meta' in insertPayload) {
              delete insertPayload.media_meta;
              stripped = true;
            }
            if (stripped) {
              ins = await sbRest(cfg, 'POST', 'group_contextual_messages', insertPayload, 'return=representation');
              continue;
            }
          }
          // 23502: legacy NOT NULL columns (sender_id, sender_role, context_type, content, body, chat_key)
          if (errTxt.includes('23502') || /not-null constraint/i.test(errTxt)) {
            let patched = false;
            if (errTxt.includes('sender_id') && !insertPayload.sender_id) {
              insertPayload.sender_id = teacherUUID;
              patched = true;
            }
            if (errTxt.includes('sender_user_id') && !insertPayload.sender_user_id) {
              insertPayload.sender_user_id = teacherUUID;
              patched = true;
            }
            if (errTxt.includes('sender_role') && !insertPayload.sender_role) {
              insertPayload.sender_role = 'teacher';
              patched = true;
            }
            if (errTxt.includes('context_type') && !insertPayload.context_type) {
              insertPayload.context_type = 'group';
              patched = true;
            }
            if (errTxt.includes('chat_key') && !insertPayload.chat_key) {
              insertPayload.chat_key = canonicalGroupKey;
              patched = true;
            }
            if (errTxt.includes('"content"') && insertPayload.content === undefined) {
              insertPayload.content = text || ' ';
              patched = true;
            }
            if (errTxt.includes('"body"') && insertPayload.body === undefined) {
              insertPayload.body = text || ' ';
              patched = true;
            }
            if (patched) {
              ins = await sbRest(cfg, 'POST', 'group_contextual_messages', insertPayload, 'return=representation');
              continue;
            }
          }
          // 23514: CHECK constraint violation on message_type
          if ((errTxt.includes('23514') || /check constraint/i.test(errTxt)) && insertPayload.message_type !== 'text') {
            insertPayload.message_type = 'text';
            ins = await sbRest(cfg, 'POST', 'group_contextual_messages', insertPayload, 'return=representation');
            continue;
          }
          // 23505: duplicate client_msg_id -> idempotent lookup
          if ((errTxt.includes('23505') || /duplicate key/i.test(errTxt)) && insertPayload.client_msg_id) {
            const existing = await sbRest(
              cfg,
              'GET',
              `group_contextual_messages?group_id=eq.${encodeURIComponent(matchedGroup.group_id)}&client_msg_id=eq.${encodeURIComponent(String(insertPayload.client_msg_id))}&limit=1`
            );
            if (existing.ok && Array.isArray(existing.data) && existing.data[0]) {
              ins = existing;
              break;
            }
            delete insertPayload.client_msg_id;
            ins = await sbRest(cfg, 'POST', 'group_contextual_messages', insertPayload, 'return=representation');
            continue;
          }
          break;
        }

        // Last-resort minimal core insert if optional fields caused an unexpected schema error
        if (!ins.ok) {
          const minimalPayload: Record<string, any> = {
            group_id: matchedGroup.group_id,
            sender_user_id: teacherUUID,
            message_text: text || (mediaUrl ? '[Media]' : ''),
            message_type: 'text',
          };
          if (mediaUrl) minimalPayload.media_url = mediaUrl;
          const minIns = await sbRest(cfg, 'POST', 'group_contextual_messages', minimalPayload, 'return=representation');
          if (minIns.ok) {
            ins = minIns;
          }
        }

        const insertedRow = Array.isArray(ins.data)
          ? ins.data[0]
          : ins.data && typeof ins.data === 'object'
            ? ins.data
            : null;
        if (!ins.ok) {
          console.error('[ChatFastPath] Group message insert failed:', {
            chatKey,
            groupId: matchedGroup.group_id,
            status: ins.status,
            err: ins.errText,
          });
          res.status(500).json({
            ok: false,
            error: "Guruh xabarini saqlab bo'lmadi. Qayta urinib ko'ring.",
          });
          return;
        }
        const row = insertedRow || {
          message_id: crypto.randomUUID(),
          message_text: text,
          created_at: new Date().toISOString(),
        };
        const senderRoleLow = String(user.dbRole || user.role || '').toLowerCase();
        const senderRoleLabel =
          senderRoleLow === 'student'
            ? "O'quvchi"
            : senderRoleLow === 'support_teacher'
              ? 'Support ustoz'
              : senderRoleLow === 'reception'
                ? 'Qabulxona'
                : senderRoleLow === 'director'
                  ? 'Direktor'
                  : senderRoleLow === 'admin' || senderRoleLow === 'super_admin' || senderRoleLow === 'owner'
                    ? 'Admin'
                    : 'Ustoz';
        const senderRoleCls =
          senderRoleLow === 'student'
            ? 'rt-student'
            : senderRoleLow === 'support_teacher'
              ? 'rt-support'
              : senderRoleLow === 'reception' || senderRoleLow === 'director' || senderRoleLow === 'admin'
                ? 'rt-admin'
                : 'rt-main';
        const sentMessage: Record<string, any> = {
          id: row.message_id || row.id || crypto.randomUUID(),
          chatId: canonicalGroupKey,
          ...(clientMsgId ? { clientMsgId } : {}),
          sender: user.name || senderRoleLabel,
          senderId: teacherUUID,
          role: senderRoleLabel,
          roleCls: senderRoleCls,
          avatar: user.avatar || '',
          mine: true,
          me: true,
          status: 'sent',
          text: row.message_text ?? text,
          type: msgType,
          mediaUrl,
          ...(storagePath ? { storagePath, storage_path: storagePath, mediaStoragePath: storagePath } : {}),
          ...(body.replyTo ? { replyTo: body.replyTo } : {}),
          ...(isUUID(String(body.replyToId || '')) ? { replyToId: String(body.replyToId) } : {}),
          reactions: [],
          date: dateIso,
          time: timeStr,
          createdAt: row.created_at || new Date().toISOString(),
          ...(msgType === 'photo' ? { isPhoto: true, photoUrl: mediaUrl, photoRevealed: true } : {}),
          ...(msgType === 'video' ? { isVideo: true, videoUrl: mediaUrl } : {}),
          ...(msgType === 'document'
            ? { isDoc: true, docUrl: mediaUrl, docName: mediaMeta.docName || 'Hujjat', docSize: mediaMeta.docSize || '' }
            : {}),
          ...(msgType === 'voice'
            ? {
                isVoice: true,
                voiceSrc: mediaUrl,
                audioUrl: mediaUrl,
                voiceDur: mediaMeta.voiceDur || '0:03',
                voiceDuration: mediaMeta.voiceDur || '0:03',
                voiceSeconds: mediaMeta.voiceSeconds || 3,
                ...(mediaMeta.voicePeaks ? { voicePeaks: mediaMeta.voicePeaks } : {}),
              }
            : {}),
        };

        // Resolve group member UUIDs + center admins/directors for scoped WS broadcast
        const targetMembers = new Set<string>([teacherUUID]);
        if (isUUID(String(matchedGroup.main_teacher_id || ''))) targetMembers.add(String(matchedGroup.main_teacher_id));
        if (isUUID(String(matchedGroup.support_teacher_id || ''))) targetMembers.add(String(matchedGroup.support_teacher_id));
        try {
          const [enrRes, adminRes] = await Promise.all([
            sbRest(cfg, 'GET', `group_enrollments?group_id=eq.${encodeURIComponent(String(matchedGroup.group_id))}&select=student_id`),
            sbRest(cfg, 'GET', 'users?role=in.(admin,director,super_admin,owner)&select=user_id'),
          ]);
          if (enrRes.ok && Array.isArray(enrRes.data)) {
            enrRes.data.forEach((e: any) => {
              if (isUUID(String(e?.student_id || ''))) targetMembers.add(String(e.student_id));
            });
          }
          if (adminRes.ok && Array.isArray(adminRes.data)) {
            adminRes.data.forEach((a: any) => {
              if (isUUID(String(a?.user_id || ''))) targetMembers.add(String(a.user_id));
            });
          }
        } catch {
          // fallback cleanly to teacherUUID + group teachers
        }

        broadcastWsEvent(
          'chat:message',
          {
            chatKey: canonicalGroupKey,
            isDirect: false,
            clientMsgId: clientMsgId || undefined,
            message: { ...sentMessage, mine: false, me: false },
            senderUuid: teacherUUID,
            senderCode: String(user.id || user.display_code || teacherUUID),
          },
          Array.from(targetMembers)
        );
        res.json({ ok: true, clientMsgId: clientMsgId || undefined, sentMessage, message: 'Xabar yuborildi' });
        return;
      }

      // 2) Direct / Saved messages: resolve peer UUID via Saved, self display_code, UUID, or users.display_code
      const callerCode = String(user.id || user.display_code || '').trim();
      let peerUUID = teacherUUID;
      let peerDisplayCode = chatKey;
      const isExplicitSelf =
        !chatKey ||
        chatKey.toLowerCase() === 'saved' ||
        chatKey === teacherUUID ||
        (callerCode && chatKey.toLowerCase() === callerCode.toLowerCase());

      if (!isExplicitSelf) {
        if (isUUID(chatKey)) {
          peerUUID = chatKey;
          const uRes = await sbRest(
            cfg,
            'GET',
            `users?user_id=eq.${encodeURIComponent(chatKey)}&select=user_id,display_code&limit=1`
          );
          if (Array.isArray(uRes.data) && uRes.data[0]?.display_code) {
            peerDisplayCode = String(uRes.data[0].display_code).trim();
          }
        } else {
          let peerLookup = await sbRest(
            cfg,
            'GET',
            `users?display_code=eq.${encodeURIComponent(chatKey)}&select=user_id,display_code&limit=1`
          );
          if (!Array.isArray(peerLookup.data) || !peerLookup.data[0]?.user_id) {
            peerLookup = await sbRest(
              cfg,
              'GET',
              `users?display_code=ilike.${encodeURIComponent(chatKey)}&select=user_id,display_code&limit=1`
            );
          }
          if (Array.isArray(peerLookup.data) && peerLookup.data[0]?.user_id) {
            peerUUID = String(peerLookup.data[0].user_id);
            peerDisplayCode = String(peerLookup.data[0].display_code || chatKey).trim();
          } else {
            console.warn('[ChatFastPath] Direct chat target not found:', { chatKey, teacherUUID });
            res.status(404).json({
              ok: false,
              error: `"${chatKey}" foydalanuvchi yoki guruh topilmadi`,
            });
            return;
          }
        }
      }

      const [lowId, highId] = teacherUUID <= peerUUID ? [teacherUUID, peerUUID] : [peerUUID, teacherUUID];
      const nowIso = new Date().toISOString();
      let conversationId: string | null = null;

      const convLookup = await sbRest(
        cfg,
        'GET',
        `direct_conversations?user_low_id=eq.${encodeURIComponent(lowId)}&user_high_id=eq.${encodeURIComponent(highId)}&select=conversation_id&limit=1`
      );
      if (convLookup.ok && Array.isArray(convLookup.data) && convLookup.data[0]?.conversation_id) {
        conversationId = String(convLookup.data[0].conversation_id);
        sbRest(
          cfg,
          'PATCH',
          `direct_conversations?conversation_id=eq.${encodeURIComponent(conversationId)}`,
          { last_message_at: nowIso },
          'return=minimal'
        ).catch(() => {});
      } else if (convLookup.ok) {
        const createdConv = await sbRest(
          cfg,
          'POST',
          'direct_conversations',
          { user_low_id: lowId, user_high_id: highId, last_message_at: nowIso },
          'return=representation'
        );
        if (createdConv.ok && Array.isArray(createdConv.data) && createdConv.data[0]?.conversation_id) {
          conversationId = String(createdConv.data[0].conversation_id);
        } else {
          // Handle concurrent creation race cleanly
          const retryConv = await sbRest(
            cfg,
            'GET',
            `direct_conversations?user_low_id=eq.${encodeURIComponent(lowId)}&user_high_id=eq.${encodeURIComponent(highId)}&select=conversation_id&limit=1`
          );
          if (retryConv.ok && Array.isArray(retryConv.data) && retryConv.data[0]?.conversation_id) {
            conversationId = String(retryConv.data[0].conversation_id);
          } else {
            console.warn('[ChatFastPath] direct_conversations create skipped/failed:', createdConv.status, createdConv.errText);
          }
        }
      }

      const dmClientMsgId = String(body.clientMsgId || '').trim().slice(0, 120);
      const dmStoragePath = incomingStoragePath;
      const isSavedSelf = peerUUID === teacherUUID;
      const canonicalDmChatKey = isSavedSelf ? 'saved' : peerDisplayCode;

      const dmPayload: Record<string, any> = {
        sender_user_id: teacherUUID,
        recipient_user_id: peerUUID,
        chat_key: canonicalDmChatKey,
        message_text: text,
        message_type: msgType,
      };
      if (conversationId) dmPayload.conversation_id = conversationId;
      if (mediaUrl) dmPayload.media_url = mediaUrl;
      if (dmStoragePath) {
        dmPayload.storage_path = dmStoragePath;
        mediaMeta.storage_path = dmStoragePath;
      }
      if (isUUID(String(body.replyToId || ''))) dmPayload.reply_to_message_id = body.replyToId;
      if (dmClientMsgId) {
        mediaMeta.clientMsgId = dmClientMsgId;
        if (isUUID(dmClientMsgId)) dmPayload.client_msg_id = dmClientMsgId;
      }
      if (Object.keys(mediaMeta).length > 0) dmPayload.media_meta = mediaMeta;

      let dmIns = await sbRest(cfg, 'POST', 'direct_messages', dmPayload, 'return=representation');
      for (let attempt = 0; attempt < 10 && !dmIns.ok; attempt++) {
        const errTxt = dmIns.errText || '';
        const badCol = extractMissingColumn(errTxt);
        if (badCol) {
          if (badCol === 'sender_user_id') {
            delete dmPayload.sender_user_id;
            dmPayload.sender_id = teacherUUID;
          } else if (badCol === 'recipient_user_id') {
            delete dmPayload.recipient_user_id;
            dmPayload.recipient_id = peerUUID;
          } else {
            delete dmPayload[badCol];
          }
          dmIns = await sbRest(cfg, 'POST', 'direct_messages', dmPayload, 'return=representation');
          continue;
        }
        if (errTxt.includes('22P02') || /invalid input syntax/i.test(errTxt)) {
          if ('client_msg_id' in dmPayload) {
            delete dmPayload.client_msg_id;
            dmIns = await sbRest(cfg, 'POST', 'direct_messages', dmPayload, 'return=representation');
            continue;
          }
        }
        // 23505: duplicate client_msg_id -> idempotent lookup (never fail or create duplicate)
        if ((errTxt.includes('23505') || /duplicate key/i.test(errTxt)) && dmPayload.client_msg_id) {
          const existingDm = await sbRest(
            cfg,
            'GET',
            `direct_messages?sender_user_id=eq.${encodeURIComponent(teacherUUID)}&client_msg_id=eq.${encodeURIComponent(String(dmPayload.client_msg_id))}&limit=1`
          );
          if (existingDm.ok && Array.isArray(existingDm.data) && existingDm.data[0]) {
            dmIns = existingDm;
            break;
          }
          delete dmPayload.client_msg_id;
          dmIns = await sbRest(cfg, 'POST', 'direct_messages', dmPayload, 'return=representation');
          continue;
        }
        // Handle NOT NULL constraints on legacy schemas (sender_id / recipient_id / chat_key)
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
          if (errTxt.includes('chat_key') && !dmPayload.chat_key) {
            dmPayload.chat_key = canonicalDmChatKey;
            patched = true;
          }
          if (patched) {
            dmIns = await sbRest(cfg, 'POST', 'direct_messages', dmPayload, 'return=representation');
            continue;
          }
        }
        break;
      }
      if (!dmIns.ok || !Array.isArray(dmIns.data) || !dmIns.data[0]) {
        console.error('[ChatFastPath] Direct message insert failed:', {
          chatKey,
          peerUUID,
          conversationId,
          status: dmIns.status,
          err: dmIns.errText,
        });
        res.status(500).json({
          ok: false,
          error: "Xabarni bazaga saqlab bo'lmadi. Qayta urinib ko'ring.",
        });
        return;
      }
      const dmRow = dmIns.data[0];
      const dmSenderRoleLow = String(user.dbRole || user.role || '').toLowerCase();
      const dmRoleLabel =
        dmSenderRoleLow === 'student'
          ? "O'quvchi"
          : dmSenderRoleLow === 'support_teacher'
            ? 'Support ustoz'
            : dmSenderRoleLow === 'reception'
              ? 'Qabulxona'
              : dmSenderRoleLow === 'director'
                ? 'Direktor'
                : dmSenderRoleLow === 'admin' || dmSenderRoleLow === 'super_admin' || dmSenderRoleLow === 'owner'
                  ? 'Admin'
                  : 'Ustoz';
      const dmRoleCls =
        dmSenderRoleLow === 'student'
          ? 'rt-student'
          : dmSenderRoleLow === 'support_teacher'
            ? 'rt-support'
            : dmSenderRoleLow === 'reception' || dmSenderRoleLow === 'director' || dmSenderRoleLow === 'admin'
              ? 'rt-admin'
              : 'rt-main';
      const sentMessage: Record<string, any> = {
        id: dmRow.message_id || dmRow.id,
        chatId: canonicalDmChatKey,
        ...(dmClientMsgId ? { clientMsgId: dmClientMsgId } : {}),
        sender: user.name || dmRoleLabel,
        senderId: teacherUUID,
        role: dmRoleLabel,
        roleCls: dmRoleCls,
        avatar: user.avatar || '',
        mine: true,
        me: true,
        status: 'sent',
        text: dmRow.message_text ?? text,
        type: msgType,
        mediaUrl,
        ...(dmStoragePath ? { storagePath: dmStoragePath, storage_path: dmStoragePath, mediaStoragePath: dmStoragePath } : {}),
        ...(body.replyTo ? { replyTo: body.replyTo } : {}),
        ...(isUUID(String(body.replyToId || '')) ? { replyToId: String(body.replyToId) } : {}),
        reactions: [],
        date: dateIso,
        time: timeStr,
        createdAt: dmRow.created_at || nowIso,
        ...(msgType === 'photo' ? { isPhoto: true, photoUrl: mediaUrl, photoRevealed: true } : {}),
        ...(msgType === 'video' ? { isVideo: true, videoUrl: mediaUrl } : {}),
        ...(msgType === 'document'
          ? { isDoc: true, docUrl: mediaUrl, docName: mediaMeta.docName || 'Hujjat', docSize: mediaMeta.docSize || '' }
          : {}),
        ...(msgType === 'voice'
          ? {
              isVoice: true,
              voiceSrc: mediaUrl,
              audioUrl: mediaUrl,
              voiceDur: mediaMeta.voiceDur || '0:03',
              voiceDuration: mediaMeta.voiceDur || '0:03',
              voiceSeconds: mediaMeta.voiceSeconds || 3,
              ...(mediaMeta.voicePeaks ? { voicePeaks: mediaMeta.voicePeaks } : {}),
            }
          : {}),
      };
      const senderChatKeyForPeer = String(user.id || user.display_code || teacherUUID);
      broadcastWsEvent(
        'chat:message',
        {
          chatKey: isSavedSelf ? 'saved' : senderChatKeyForPeer,
          peerChatKey: canonicalDmChatKey,
          isDirect: true,
          clientMsgId: dmClientMsgId || undefined,
          message: { ...sentMessage, mine: false, me: false },
          senderUuid: teacherUUID,
          senderCode: senderChatKeyForPeer,
          recipientUuid: peerUUID,
          recipientCode: canonicalDmChatKey,
        },
        isSavedSelf ? [teacherUUID] : [peerUUID, teacherUUID]
      );
      // Auto-relay teacher/staff reply to parent's linked Telegram Bot chat (if linked)
      const senderRoleLow = String(user.dbRole || user.role || '').toLowerCase();
      if (!isSavedSelf && peerUUID && text && senderRoleLow !== 'student') {
        void relayTeacherReplyToParentTelegram({
          studentId: peerUUID,
          teacherName: String(user.name || 'Ustoz'),
          text,
        }).catch(() => {});
      }
      res.json({ ok: true, clientMsgId: dmClientMsgId || undefined, sentMessage, message: 'Xabar yuborildi' });
    } catch (err: any) {
      console.error('[ChatFastPath] Unexpected error in POST /api/chat/:chatKey/messages:', err?.message || err);
      res.status(500).json({
        ok: false,
        error: "Xabar yuborishda kutilmagan xatolik yuz berdi. Qayta urinib ko'ring.",
      });
    }
  });

  // =========================================================================
  // 3. FAST LIBRARY MATERIAL CREATE (~100ms single INSERT, no 18-table reload)
  // =========================================================================
  app.post('/api/library/materials', express.json({ limit: '5mb' }), async (req: Request, res: Response, next) => {
    const cfg = deps.resolveSupabaseConfig();
    if (!__bisHasDb() && (!cfg.url || !cfg.serviceKey)) return next();

    const authHeader = String(req.headers.authorization || '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    if (String(user.dbRole || user.role || '').toLowerCase() === 'student') {
      res.status(403).json({ ok: false, error: "O'quvchilar kutubxonaga material qo'sha olmaydi." });
      return;
    }
    if (!isUUID(teacherUUID)) return next();

    try {
      const payload = req.body || {};
      const title = String(payload.title || '').trim();
      if (!title) {
        res.status(400).json({ ok: false, error: 'Material nomini kiriting' });
        return;
      }

      const kind = String(payload.kind || 'book').trim();
      const level = String(payload.level || 'Pre-Intermediate').trim();
      const isPrimary = Boolean(payload.isPrimary || payload.isRecommended);

      const metaObj: Record<string, any> = {};
      if (payload.fileName) metaObj.fileName = String(payload.fileName).trim();
      if (payload.fileSize) metaObj.fileSize = String(payload.fileSize).trim();
      if (payload.videoUrl) metaObj.videoUrl = String(payload.videoUrl).trim();
      if (payload.quizQuestions) metaObj.quizQuestions = payload.quizQuestions;
      if (payload.subject) metaObj.subject = String(payload.subject).trim();
      if (Number(payload.timeLimitMin) > 0) metaObj.timeLimitMin = Number(payload.timeLimitMin);
      if (Number(payload.passScorePct) > 0) metaObj.passScorePct = Number(payload.passScorePct);
      if (payload.testMode) metaObj.testMode = String(payload.testMode).trim();
      if (payload.answerKey) metaObj.answerKey = payload.answerKey;
      if (Number(payload.totalQuestions) > 0) metaObj.totalQuestions = Number(payload.totalQuestions);

      const fullDesc = encodeLibraryDescriptionWithMeta(String(payload.desc || ''), metaObj);

      const ins = await sbRest(
        cfg,
        'POST',
        'library_materials',
        {
          kind,
          source_type: 'teacher',
          title,
          level_label: level,
          author_user_id: teacherUUID,
          author_name: user.name || 'Ustoz',
          author_role: 'Ustoz tavsiyasi',
          duration_label: String(payload.duration || payload.pagesOrDuration || (kind === 'book' ? 'PDF' : '')).trim() || 'PDF',
          pages_count: Math.max(1, Number(payload.pagesCount) || 1),
          description_text: fullDesc,
          cover_url: String(payload.cover || '').trim() || null,
          file_url: String(payload.fileUrl || payload.videoUrl || '').trim() || null,
          is_recommended: isPrimary,
        },
        'return=representation'
      );

      if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) {
        return next();
      }
      const row = ins.data[0];
      const formattedMaterial = {
        id: row.material_id,
        kind: row.kind || kind,
        title: row.title || title,
        level: row.level_label || level,
        subject: metaObj.subject || 'Ingliz tili',
        author: row.author_name || user.name || 'Ustoz',
        authorUserId: row.author_user_id || teacherUUID,
        isOwner: true,
        canDelete: true,
        duration: row.duration_label || 'PDF',
        desc: String(payload.desc || '').trim(),
        cover: row.cover_url || '',
        fileUrl: row.file_url || '',
        videoUrl: metaObj.videoUrl || '',
        fileName: metaObj.fileName || '',
        fileSize: metaObj.fileSize || '',
        isPrimary: Boolean(row.is_recommended),
        likes: Number(row.likes_count) || 0,
        likedByMe: false,
        quizQuestions: metaObj.quizQuestions || [],
        timeLimitMin: metaObj.timeLimitMin || 45,
        passScorePct: metaObj.passScorePct || 70,
        testMode: metaObj.testMode || 'manual',
        answerKey: metaObj.answerKey || {},
        totalQuestions: metaObj.totalQuestions || 0,
        createdAt: row.created_at || new Date().toISOString(),
      };

      res.json({
        ok: true,
        material: formattedMaterial,
        message: "Material kutubxonaga qo'shildi",
      });
    } catch {
      return next();
    }
  });

  // =========================================================================
  // 4. OWNERSHIP-ENFORCED LIBRARY DELETE ("Hamma o'qiydi, egasi o'chiradi")
  // =========================================================================
  app.delete('/api/library/materials/:id', async (req: Request, res: Response, next) => {
    const cfg = deps.resolveSupabaseConfig();
    if (!__bisHasDb() && (!cfg.url || !cfg.serviceKey)) return next();

    const authHeader = String(req.headers.authorization || '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const materialId = String(req.params.id || '').trim();
    if (!materialId) {
      res.status(400).json({ ok: false, error: 'Material ID kiritilmagan' });
      return;
    }

    try {
      const lookup = await sbRest(
        cfg,
        'GET',
        `library_materials?material_id=eq.${encodeURIComponent(materialId)}&select=material_id,author_user_id,file_url,cover_url&limit=1`
      );
      if (!lookup.ok) return next();
      const row = Array.isArray(lookup.data) ? lookup.data[0] : null;
      if (!row) {
        res.status(404).json({ ok: false, error: 'Material topilmadi' });
        return;
      }

      const ownerUuid = String(row.author_user_id || '').trim();
      const callerUuid = String(user.uuid || user.user_id || '').trim();
      const canDelete = (Boolean(ownerUuid) && ownerUuid === callerUuid) || isPrivilegedAdmin(user);

      if (!canDelete) {
        res.status(403).json({
          ok: false,
          error: "Faqat ushbu materialni yuklagan o'qituvchi uni o'chira oladi",
        });
        return;
      }

      // Delete files from Cloudflare R2 (when stored in R2) AND best-effort legacy Supabase Storage cleanup
      let r2Deleted = false;
      const r2KeysToDelete = new Set<string>();
      for (const fileRef of [row.file_url, row.cover_url, (row as any).file_path, (row as any).storage_path]) {
        const refStr = String(fileRef || '').trim();
        if (!refStr) continue;
        const r2Key = extractR2KeyFromReference(refStr);
        if (r2Key) {
          r2KeysToDelete.add(r2Key);
          continue;
        }
        const marker = '/storage/v1/object/public/';
        const idx = refStr.indexOf(marker);
        if (idx !== -1) {
          const rest = refStr.slice(idx + marker.length);
          const slashIdx = rest.indexOf('/');
          if (slashIdx > 0) {
            const bucket = rest.slice(0, slashIdx);
            const objPath = rest.slice(slashIdx + 1);
            fetch(`${cfg.url}/storage/v1/object/${encodeURIComponent(bucket)}`, {
              method: 'DELETE',
              headers: {
                apikey: cfg.serviceKey,
                Authorization: `Bearer ${cfg.serviceKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ prefixes: [objPath] }),
            }).catch(() => {});
          }
        }
      }

      const del = await sbRest(
        cfg,
        'DELETE',
        `library_materials?material_id=eq.${encodeURIComponent(materialId)}`,
        undefined,
        'return=minimal'
      );
      if (!del.ok) return next();

      if (isR2Configured()) {
        for (const key of r2KeysToDelete) {
          const [otherBooks, otherMats] = await Promise.all([
            sbRest(cfg, 'GET', `library_books?file_path=eq.${encodeURIComponent(key)}&select=id&limit=1`).catch(() => ({ ok: false, data: [] })),
            sbRest(cfg, 'GET', `library_materials?file_url=eq.${encodeURIComponent(key)}&select=material_id&limit=1`).catch(() => ({ ok: false, data: [] })),
          ]);
          const stillUsed =
            (otherBooks.ok && Array.isArray(otherBooks.data) && otherBooks.data.length > 0) ||
            (otherMats.ok && Array.isArray(otherMats.data) && otherMats.data.length > 0);
          if (!stillUsed) {
            const ok = await deleteObjectFromR2(key);
            if (ok) r2Deleted = true;
          }
        }
        deletePrefixFromR2(`book-pages-cache/${materialId.replace(/[^a-zA-Z0-9._-]/g, '_')}/`).catch(() => {});
      }

      res.json({ ok: true, deletedId: materialId, r2Deleted, message: "Material o'chirildi" });
    } catch {
      return next();
    }
  });

  // =========================================================================
  // 5. PRE-SIGNED ACCESS URL (4-hour TTL, inline read vs attachment download)
  // =========================================================================
  app.get('/api/materials/:id/access', async (req: Request, res: Response) => {
    const authHeader = String(req.headers.authorization || '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const materialId = String(req.params.id || '').trim();
    const mode = String(req.query.mode || req.query.action || 'read').toLowerCase() === 'download'
      ? 'download'
      : 'read';
    const cfg = deps.resolveSupabaseConfig();

    if ((!__bisHasDb() && (!cfg.url || !cfg.serviceKey)) || !materialId) {
      res.status(404).json({ ok: false, error: 'Material topilmadi' });
      return;
    }

    try {
      let lookup = await sbRest(
        cfg,
        'GET',
        `library_materials?material_id=eq.${encodeURIComponent(materialId)}&select=material_id,title,file_url&limit=1`
      );
      let row = Array.isArray(lookup.data) ? lookup.data[0] : null;
      if (!row || !row.file_url) {
        const bkLookup = await sbRest(
          cfg,
          'GET',
          `library_books?id=eq.${encodeURIComponent(materialId)}&select=id,title,file_path&limit=1`
        );
        const bk = Array.isArray(bkLookup.data) ? bkLookup.data[0] : null;
        if (bk && bk.file_path) row = { title: bk.title, file_url: bk.file_path };
      }
      if (!row || !row.file_url) {
        const catLookup = await sbRest(
          cfg,
          'GET',
          `catalog_books?slug=eq.${encodeURIComponent(materialId)}&select=slug,title,r2_key&limit=1`
        );
        const cb = Array.isArray(catLookup.data) ? catLookup.data[0] : null;
        if (cb && cb.r2_key) row = { title: cb.title, file_url: cb.r2_key };
      }
      if (!row || !row.file_url) {
        res.status(404).json({ ok: false, error: 'Material fayli topilmadi' });
        return;
      }

      const rawUrl = String(row.file_url).trim();
      if (isR2Configured()) {
        const cleanKey = rawUrl.replace(/^r2:\/\//i, '').replace(/^\/+/, '');
        const r2Check = validateR2StoragePath(cleanKey);
        const targetKey = r2Check.valid && r2Check.normalizedPath
          ? r2Check.normalizedPath
          : (/^(catalog-books|library-books|bis-library|chat-media|uploads)\//i.test(cleanKey) ? cleanKey : '');
        if (targetKey) {
          const safeDl = mode === 'download'
            ? String(row.title || 'material').replace(/[^a-zA-Z0-9._ -]/g, '_') + (targetKey.match(/\.[a-z0-9]{2,5}$/i)?.[0] || '.pdf')
            : undefined;
          const r2Signed = await getR2PresignedUrl(targetKey, 14400, safeDl);
          if (r2Signed) {
            res.json({ ok: true, url: r2Signed, mode, expiresInSeconds: 14400 });
            return;
          }
        }
      }

      const marker = '/storage/v1/object/public/';
      const idx = rawUrl.indexOf(marker);

      if (idx !== -1) {
        const rest = rawUrl.slice(idx + marker.length);
        const slashIdx = rest.indexOf('/');
        if (slashIdx > 0) {
          const bucket = rest.slice(0, slashIdx);
          const objPath = rest.slice(slashIdx + 1);
          const signEndpoint = `${cfg.url}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${objPath
            .split('/')
            .map(encodeURIComponent)
            .join('/')}`;
          const signResp = await fetch(signEndpoint, {
            method: 'POST',
            headers: {
              apikey: cfg.serviceKey,
              Authorization: `Bearer ${cfg.serviceKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ expiresIn: 14400 }), // 4 hours TTL
          });
          if (signResp.ok) {
            const signData: any = await signResp.json().catch(() => ({}));
            if (signData?.signedURL) {
              const signedBase = `${cfg.url}/storage/v1${signData.signedURL}`;
              const safeDownloadName = String(row.title || 'material').replace(/[^a-zA-Z0-9._ -]/g, '_');
              const finalUrl =
                mode === 'download'
                  ? `${signedBase}${signedBase.includes('?') ? '&' : '?'}download=${encodeURIComponent(safeDownloadName)}`
                  : signedBase;
              res.json({ ok: true, url: finalUrl, mode, expiresInSeconds: 14400 });
              return;
            }
          }
        }
      }

      // Direct URL fallback (for local /uploads/ or external links)
      const finalUrl =
        mode === 'download' && rawUrl.includes('.supabase.co/storage/v1/object/public/')
          ? `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}download=${encodeURIComponent(String(row.title || 'material'))}`
          : rawUrl;
      res.json({ ok: true, url: finalUrl, mode, expiresInSeconds: 14400 });
    } catch {
      res.status(502).json({ ok: false, error: 'Havola yaratib bo‘lmadi' });
    }
  });

  // =========================================================================
  // 6. AI MESSAGE FEEDBACK (Like / Dislike / Report -> Supabase ai_message_feedback)
  // =========================================================================
  app.post('/api/ai/feedback', express.json({ limit: '1mb' }), async (req: Request, res: Response) => {
    const authHeader = String(req.headers.authorization || '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const body = req.body || {};
    const rating = String(body.rating || '').trim().toLowerCase() as 'like' | 'dislike' | 'report';
    if (!VALID_RATINGS.has(rating)) {
      res.status(400).json({ ok: false, error: "Noto'g'ri baholash turi" });
      return;
    }

    const userId = String(user.uuid || user.user_id || user.id || '').trim() || 'anonymous';
    const userRole = String(user.dbRole || user.role || 'teacher').trim().slice(0, 64);
    const modelUsed = String(body.modelUsed || body.model_used || 'unknown').trim().slice(0, 160);
    const userPrompt = String(body.userPrompt || body.user_prompt || '').trim().slice(0, 6000);
    const aiResponse = String(body.aiResponse || body.ai_response || '').trim().slice(0, 12000);
    const issueCategory = String(body.issueCategory || body.issue_category || '').trim().slice(0, 120) || null;
    const comment = String(body.comment || '').trim().slice(0, 2000) || null;
    const messageKey =
      String(body.messageKey || body.message_key || body.messageId || body.message_id || '')
        .trim()
        .slice(0, 160) || null;
    const nowIso = new Date().toISOString();

    const cfg = deps.resolveSupabaseConfig();
    let savedRow: StoredFeedbackRow | null = null;
    let storage: 'supabase' | 'local' = 'local';

    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUUID(userId)) {
      try {
        // Check existing feedback for same user + message_key (for like/dislike toggles & inline comment updates)
        let existingId = '';
        if (messageKey && rating !== 'report') {
          const check = await sbRest(
            cfg,
            'GET',
            `ai_message_feedback?user_id=eq.${encodeURIComponent(userId)}&message_key=eq.${encodeURIComponent(messageKey)}&rating=in.(like,dislike)&select=feedback_id&limit=1`
          );
          if (check.ok && Array.isArray(check.data) && check.data[0]?.feedback_id) {
            existingId = String(check.data[0].feedback_id);
          }
        }

        const sbPayload: Record<string, any> = {
          user_id: userId,
          user_role: userRole,
          model_used: modelUsed,
          user_prompt: userPrompt,
          ai_response: aiResponse,
          rating,
          issue_category: issueCategory,
          comment,
          message_key: messageKey,
          updated_at: nowIso,
        };

        const sbResult = existingId
          ? await sbRest(
              cfg,
              'PATCH',
              `ai_message_feedback?feedback_id=eq.${encodeURIComponent(existingId)}`,
              sbPayload,
              'return=representation'
            )
          : await sbRest(cfg, 'POST', 'ai_message_feedback', sbPayload, 'return=representation');

        if (sbResult.ok && Array.isArray(sbResult.data) && sbResult.data[0]) {
          savedRow = sbResult.data[0];
          storage = 'supabase';
        }
      } catch {
        // Fall through to resilient local fallback store if table migration not yet applied
      }
    }

    if (!savedRow) {
      const store = readLocalFeedbackStore();
      const matchIdx =
        messageKey && rating !== 'report'
          ? store.findIndex(
              (r) => r.user_id === userId && r.message_key === messageKey && r.rating !== 'report'
            )
          : -1;

      const row: StoredFeedbackRow = {
        feedback_id: matchIdx >= 0 ? store[matchIdx].feedback_id : crypto.randomUUID(),
        user_id: userId,
        user_name: String(user.name || ''),
        user_role: userRole,
        model_used: modelUsed,
        user_prompt: userPrompt,
        ai_response: aiResponse,
        rating,
        issue_category: issueCategory,
        comment,
        message_key: messageKey,
        created_at: matchIdx >= 0 ? store[matchIdx].created_at : nowIso,
        updated_at: nowIso,
      };
      if (matchIdx >= 0) {
        store[matchIdx] = row;
      } else {
        store.unshift(row);
      }
      writeLocalFeedbackStore(store);
      savedRow = row;
      storage = 'local';
    }

    // Also persist a structured learned rule into Supabase ai_feedback_lessons so AI adapts on future turns
    let learnedLesson: any = null;
    try {
      learnedLesson = await saveAiFeedbackLesson(cfg, {
        teacherId: userId,
        messageId: messageKey,
        rating,
        comment,
        issueCategory,
        userPrompt,
      });
    } catch {
      // non-fatal
    }

    res.json({
      ok: true,
      storage,
      feedback: savedRow,
      learnedRule: learnedLesson?.learned_rule || undefined,
    });
  });

  app.get('/api/ai/feedback', async (req: Request, res: Response) => {
    const authHeader = String(req.headers.authorization || '');
    const user = await deps.verifyBearerWithGo(authHeader);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }

    const userId = String(user.uuid || user.user_id || user.id || '').trim();
    const isAdmin = isPrivilegedAdmin(user);
    const ratingFilter = String(req.query.rating || '').trim().toLowerCase();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));

    const cfg = deps.resolveSupabaseConfig();
    let rows: any[] = [];
    let storage: 'supabase' | 'local' = 'local';

    if (__bisHasDb() || (cfg.url && cfg.serviceKey)) {
      try {
        const filters: string[] = ['select=*', 'order=created_at.desc', `limit=${limit}`];
        if (!isAdmin && isUUID(userId)) {
          filters.push(`user_id=eq.${encodeURIComponent(userId)}`);
        }
        if (VALID_RATINGS.has(ratingFilter)) {
          filters.push(`rating=eq.${encodeURIComponent(ratingFilter)}`);
        } else if (ratingFilter === 'issues') {
          filters.push('rating=in.(dislike,report)');
        }
        const queryResp = await sbRest(cfg, 'GET', `ai_message_feedback?${filters.join('&')}`);
        if (queryResp.ok && Array.isArray(queryResp.data)) {
          rows = queryResp.data;
          storage = 'supabase';
        }
      } catch {
        // fall through to local store
      }
    }

    if (storage !== 'supabase') {
      const localRows = readLocalFeedbackStore();
      rows = localRows
        .filter((r) => (isAdmin ? true : r.user_id === userId))
        .filter((r) => {
          if (VALID_RATINGS.has(ratingFilter)) return r.rating === ratingFilter;
          if (ratingFilter === 'issues') return r.rating === 'dislike' || r.rating === 'report';
          return true;
        })
        .slice(0, limit);
    }

    const summary = {
      total: rows.length,
      likes: rows.filter((r) => r.rating === 'like').length,
      dislikes: rows.filter((r) => r.rating === 'dislike').length,
      reports: rows.filter((r) => r.rating === 'report').length,
    };

    const sanitizedItems = rows.map((r) => {
      const { model_used: _hiddenModel, ...rest } = r || {};
      return rest;
    });

    res.json({
      ok: true,
      storage,
      isAdmin,
      summary,
      items: sanitizedItems,
    });
  });

  // =========================================================================
  // 7. AUTHORITATIVE TOGGLE LIVE LESSON (Runs BEFORE legacy Go binary!)
  //    CRITICAL: Manual "Darsni boshlash" NEVER creates a notification!
  //    Reminders come strictly from DB-backed server/notificationScheduler.ts.
  // =========================================================================
  app.post('/api/groups/:id/toggle-live', express.json({ limit: '256kb' }), async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    const userRole = String(user.dbRole || user.role || 'teacher');
    const groupRef = decodeURIComponent(String(req.params.id || '').trim());
    const resolved = await resolveGroupScoped(groupRef, teacherUUID, userRole);
    if (!resolved) {
      res.status(404).json({ ok: false, error: 'Guruh topilmadi' });
      return;
    }
    const { groupUUID, row } = resolved;
    const groupCode = firstNonEmpty(row.group_code, groupRef);
    const nextLive =
      typeof req.body?.live === 'boolean'
        ? req.body.live
        : typeof req.body?.isLive === 'boolean'
          ? req.body.isLive
          : !boolVal(row.is_live_now, false);

    if (nextLive && (row.is_active === false || String(row.approval_status || 'active').toLowerCase() !== 'active')) {
      res.status(400).json({
        ok: false,
        error: "Bu guruh hali ishga tushirilmagan. Avval Reception tasdiqlashi va o'quvchilar to'lishi kerak.",
      });
      return;
    }

    const patchRes = await sbDirectRest(
      'PATCH',
      `groups?group_id=eq.${encodeURIComponent(groupUUID)}`,
      { is_live_now: nextLive },
      'return=minimal'
    );
    if (!patchRes.ok) {
      res.status(502).json({ ok: false, error: "Jonli dars holatini yangilab bo'lmadi" });
      return;
    }

    const room = firstNonEmpty(row.room_number, '1-xona');
    const unmarkedSummary = await computeGroupUnmarkedAttendance(groupUUID).catch(() => null);
    let liveSessionPayload: any = null;
    let finishedMeta: any = null;

    if (nextLive) {
      // Persist canonical server-backed LiveLessonSession so countdown survives tab switches & app restarts
      const startedRes = await startLiveLessonForTeacher({
        teacherId: teacherUUID,
        groupId: groupCode,
        groupName: groupCode,
        scheduleType: firstNonEmpty(row.schedule_type, row.schedule_days, 'odd'),
      }).catch(() => null);
      liveSessionPayload = startedRes?.session || null;

      const absentNames: string[] = Array.isArray(unmarkedSummary?.unmarkedNames)
        ? unmarkedSummary.unmarkedNames.filter(Boolean)
        : [];
      const baseText = `${groupCode} guruhida dars boshlandi (${room}). Barcha o'quvchilar darsga kirishi mumkin.`;
      const mentionLine =
        absentNames.length > 0
          ? `\nKelmaganlar: ${absentNames.slice(0, 12).map((n) => `@${n}`).join(', ')}${absentNames.length > 12 ? ` va yana ${absentNames.length - 12} nafar o'quvchi` : ''}`
          : '';
      const msgText = `${baseText}${mentionLine}`;
      await sbDirectRest(
        'POST',
        'group_contextual_messages',
        {
          group_id: groupUUID,
          sender_user_id: teacherUUID,
          message_type: 'system',
          message_text: msgText,
        },
        'return=minimal'
      ).catch(() => {});
    } else {
      const existingActive = await findActiveLiveSessionForTeacher(teacherUUID).catch(() => null);
      if (
        existingActive &&
        (existingActive.groupId === groupCode ||
          existingActive.groupId === groupUUID ||
          existingActive.groupName.toLowerCase() === groupCode.toLowerCase())
      ) {
        finishedMeta = await finishLiveLessonForTeacher({
          teacherId: teacherUUID,
          sessionId: existingActive.id,
          endedEarly: Boolean(req.body?.endedEarly),
          advanceToNextUnit: req.body?.advanceToNextUnit !== false,
        }).catch(() => null);
      }

      if (unmarkedSummary && unmarkedSummary.unmarkedCount > 0 && teacherUUID) {
        await emitTeacherNotification({
          teacherId: teacherUUID,
          groupId: groupUUID,
          groupCode,
          type: 'attendance_alert',
          categoryTag: 'Davomat',
          title: `${groupCode}: ${unmarkedSummary.unmarkedCount} ta o‘quvchining davomati belgilanmagan`,
          body: unmarkedSummary.reminderText || `${groupCode} guruhida davomat to‘liq belgilanmadi.`,
          actionUrl: '/app/journal',
        }).catch(() => {});
      }
    }

    broadcastWsEvent(
      'group:live_toggled',
      {
        groupId: groupCode,
        groupUuid: groupUUID,
        live: nextLive,
        liveSession: liveSessionPayload,
      },
      [teacherUUID]
    );

    res.json({
      ok: true,
      live: nextLive,
      isLive: nextLive,
      groupId: groupCode,
      liveSession: liveSessionPayload,
      nextUnit: finishedMeta?.nextUnit ?? null,
      actualDurationMinutes: finishedMeta?.actualDurationMinutes ?? null,
      unmarkedCount: unmarkedSummary?.unmarkedCount ?? 0,
      attendanceReminder: unmarkedSummary?.reminderText ?? '',
      message: nextLive ? `${groupCode} darsi boshlandi` : `${groupCode} darsi yakunlandi`,
    });
  });

  // =========================================================================
  // 8. AUTHORITATIVE NOTIFICATIONS API (1-click mark-as-read PATCH/POST, list, delete)
  //    Runs BEFORE Go proxy so PATCH /api/notifications/:id/read ALWAYS works!
  // =========================================================================
  const markSingleNotificationRead = async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    const notifId = decodeURIComponent(String(req.params.id || '').trim());
    if (!notifId || !isUUID(notifId)) {
      res.status(400).json({ ok: false, error: "Bildirishnoma identifikatori noto'g'ri" });
      return;
    }

    const scopeTeacher = isUUID(teacherUUID) ? `&teacher_id=eq.${encodeURIComponent(teacherUUID)}` : '';
    const scopeUser = isUUID(teacherUUID) ? `&user_id=eq.${encodeURIComponent(teacherUUID)}` : '';

    const [legacyRes, unifiedRes] = await Promise.all([
      sbDirectRest(
        'PATCH',
        `teacher_notifications?notification_id=eq.${encodeURIComponent(notifId)}${scopeTeacher}`,
        { is_read: true },
        'return=representation'
      ).catch(() => ({ ok: false, status: 500, data: null, errorText: 'failed' })),
      sbDirectRest(
        'PATCH',
        `notifications?id=eq.${encodeURIComponent(notifId)}${scopeUser}`,
        { is_read: true },
        'return=representation'
      ).catch(() => ({ ok: false, status: 500, data: null, errorText: 'failed' })),
    ]);

    if (!legacyRes.ok && !unifiedRes.ok) {
      res.status(502).json({ ok: false, error: "Bildirishnomani o'qilgan deb belgilab bo'lmadi" });
      return;
    }

    broadcastWsEvent('notification:read', { id: notifId, isRead: true }, teacherUUID);
    res.json({ ok: true, id: notifId, isRead: true, unread: false });
  };

  app.patch('/api/notifications/:id/read', markSingleNotificationRead);
  app.post('/api/notifications/:id/read', markSingleNotificationRead);

  app.get('/api/notifications', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    if (!isUUID(teacherUUID)) {
      res.json({ ok: true, notifications: [] });
      return;
    }

    const [legacyRows, unifiedRows] = await Promise.all([
      sbOptionalGet(
        `teacher_notifications?teacher_id=eq.${encodeURIComponent(teacherUUID)}&order=created_at.desc&limit=100`
      ),
      sbOptionalGet(
        `notifications?user_id=eq.${encodeURIComponent(teacherUUID)}&order=created_at.desc&limit=100`
      ),
    ]);

    const byId = new Map<string, any>();
    for (const n of legacyRows) {
      const id = strVal(n.notification_id || n.id);
      if (!id) continue;
      const isRead = boolVal(n.is_read, false);
      byId.set(id, {
        id,
        title: firstNonEmpty(n.title_text, n.title, 'Bildirishnoma'),
        body: firstNonEmpty(n.body_text, n.body),
        text: firstNonEmpty(n.body_text, n.body),
        category: firstNonEmpty(n.category_tag, 'Bildirishnoma'),
        groupId: strVal(n.group_id),
        unread: !isRead,
        isRead,
        createdAt: strVal(n.created_at),
      });
    }
    for (const u of unifiedRows) {
      const id = strVal(u.id);
      if (!id || byId.has(id)) continue;
      const isRead = boolVal(u.is_read, false);
      byId.set(id, {
        id,
        type: strVal(u.type),
        title: firstNonEmpty(u.title, 'Bildirishnoma'),
        body: strVal(u.body),
        text: strVal(u.body),
        category: firstNonEmpty(u.type, 'Bildirishnoma'),
        groupId: strVal(u.group_id),
        actionUrl: strVal(u.action_url),
        unread: !isRead,
        isRead,
        createdAt: strVal(u.created_at),
      });
    }

    const merged = Array.from(byId.values()).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
    res.json({ ok: true, notifications: merged });
  });

  app.post('/api/notifications/mark-all-read', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    if (!isUUID(teacherUUID)) {
      res.json({ ok: true });
      return;
    }
    await Promise.all([
      sbDirectRest(
        'PATCH',
        `teacher_notifications?teacher_id=eq.${encodeURIComponent(teacherUUID)}&is_read=eq.false`,
        { is_read: true },
        'return=minimal'
      ).catch(() => {}),
      sbDirectRest(
        'PATCH',
        `notifications?user_id=eq.${encodeURIComponent(teacherUUID)}&is_read=eq.false`,
        { is_read: true },
        'return=minimal'
      ).catch(() => {}),
    ]);
    broadcastWsEvent('notification:all_read', {}, teacherUUID);
    res.json({ ok: true });
  });

  app.post('/api/notifications/clear-read', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    if (!isUUID(teacherUUID)) {
      res.json({ ok: true });
      return;
    }
    await Promise.all([
      sbDirectRest(
        'DELETE',
        `teacher_notifications?teacher_id=eq.${encodeURIComponent(teacherUUID)}&is_read=eq.true`,
        undefined,
        'return=minimal'
      ).catch(() => {}),
      sbDirectRest(
        'DELETE',
        `notifications?user_id=eq.${encodeURIComponent(teacherUUID)}&is_read=eq.true`,
        undefined,
        'return=minimal'
      ).catch(() => {}),
    ]);
    res.json({ ok: true });
  });

  app.delete('/api/notifications/:id', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherUUID = String(user.uuid || user.user_id || '').trim();
    const notifId = decodeURIComponent(String(req.params.id || '').trim());
    if (!notifId || !isUUID(notifId)) {
      res.status(400).json({ ok: false, error: "Bildirishnoma identifikatori noto'g'ri" });
      return;
    }
    const scopeTeacher = isUUID(teacherUUID) ? `&teacher_id=eq.${encodeURIComponent(teacherUUID)}` : '';
    const scopeUser = isUUID(teacherUUID) ? `&user_id=eq.${encodeURIComponent(teacherUUID)}` : '';
    await Promise.all([
      sbDirectRest(
        'DELETE',
        `teacher_notifications?notification_id=eq.${encodeURIComponent(notifId)}${scopeTeacher}`,
        undefined,
        'return=minimal'
      ).catch(() => {}),
      sbDirectRest(
        'DELETE',
        `notifications?id=eq.${encodeURIComponent(notifId)}${scopeUser}`,
        undefined,
        'return=minimal'
      ).catch(() => {}),
    ]);
    res.json({ ok: true, id: notifId });
  });

  // =========================================================================
  // 10. AUTHORITATIVE CURRICULUM & UNIT SYNC (runs before legacy Go proxy so
  //     Jurnal "Tahrirlash" / "Biriktirish" ALWAYS syncs group_unit_progress)
  // =========================================================================
  const handleAuthoritativeCurriculum = async (req: Request, res: Response, next: any) => {
    try {
      const handled = await handleDirectSupabaseFallback(req, res);
      if (handled || res.headersSent) return;
    } catch (err) {
      console.error('[FastPath Curriculum Sync Error]:', err);
    }
    return next();
  };
  app.put('/api/groups/:id/curriculum', express.json({ limit: '1mb' }), handleAuthoritativeCurriculum);
  app.patch('/api/groups/:id/curriculum', express.json({ limit: '1mb' }), handleAuthoritativeCurriculum);

  // =========================================================================
  // 11. AUTHORITATIVE AI CHAT HISTORY (teacher_chat_sessions + teacher_chat_messages
  //     with legacy ai_conversations merge — fixes history loss on reload)
  // =========================================================================
  app.get('/api/ai/conversations', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = String(user.uuid || user.user_id || user.id || '').trim();
    const cfg = deps.resolveSupabaseConfig();

    const primarySessions = await listTeacherChatSessions(cfg, teacherId, 40).catch(() => []);
    const byId = new Map<string, any>();
    for (const s of primarySessions) {
      byId.set(s.id, s);
    }

    // Merge legacy ai_conversations rows if any exist and are not already in teacher_chat_sessions
    if ((__bisHasDb() || (cfg.url && cfg.serviceKey)) && isUUID(teacherId)) {
      const legacyRes = await sbDirectRest(
        'GET',
        `ai_conversations?user_id=eq.${encodeURIComponent(teacherId)}&order=updated_at.desc&limit=30`
      ).catch(() => ({ ok: false, data: [] }));
      if (legacyRes.ok && Array.isArray(legacyRes.data) && legacyRes.data.length > 0) {
        const missingIds = legacyRes.data
          .map((r: any) => String(r.conversation_id || r.id || '').trim())
          .filter((cid: string) => cid && !byId.has(cid));
        const msgsByConv = new Map<string, any[]>();
        if (missingIds.length > 0) {
          const legMsgsRes = await sbDirectRest(
            'GET',
            `ai_messages?conversation_id=in.(${missingIds.map(encodeURIComponent).join(',')})&order=created_at.asc&limit=500`
          ).catch(() => ({ ok: false, data: [] }));
          if (legMsgsRes.ok && Array.isArray(legMsgsRes.data)) {
            for (const lm of legMsgsRes.data) {
              const lcid = String(lm?.conversation_id || '').trim();
              if (!lcid) continue;
              const arr = msgsByConv.get(lcid) || [];
              arr.push(lm);
              msgsByConv.set(lcid, arr);
            }
          }
        }
        for (const r of legacyRes.data) {
          const cid = String(r.conversation_id || r.id || '').trim();
          if (!cid || byId.has(cid)) continue;
          const rawMsgs = Array.isArray(r.messages) ? r.messages : (msgsByConv.get(cid) || []);
          const normalizedMsgs = rawMsgs
            .map((m: any, idx: number) => {
              const txt = String(m?.content_text ?? m?.text ?? m?.content ?? '').trim();
              if (!txt) return null;
              const roleVal = String(m?.sender_role || m?.role || '');
              return {
                id: String(m?.ai_message_id || m?.message_id || m?.id || `${cid}-${idx}`),
                role: roleVal === 'assistant' || roleVal === 'model' ? 'assistant' : 'user',
                text: txt,
                content: txt,
                thinkingSteps: Array.isArray(m?.thinkingSteps) ? m.thinkingSteps : undefined,
                durationSec: typeof m?.durationSec === 'number' ? m.durationSec : undefined,
                createdAt: String(m?.created_at || m?.createdAt || m?.timestamp || r.updated_at || ''),
              };
            })
            .filter(Boolean);
          if (normalizedMsgs.length > 0) {
            byId.set(cid, {
              id: cid,
              title: String(r.title || 'Yangi suhbat'),
              createdAt: String(r.created_at || ''),
              updatedAt: String(r.updated_at || r.created_at || ''),
              messages: normalizedMsgs,
            });
          }
        }
      }
    }

    const conversations = Array.from(byId.values())
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      .slice(0, 40);

    res.json({ ok: true, conversations });
  });

  app.patch('/api/ai/conversations/:id', express.json({ limit: '256kb' }), async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = String(user.uuid || user.user_id || user.id || '').trim();
    const convId = decodeURIComponent(String(req.params.id || '').trim());
    const title = String(req.body?.title || '').trim().slice(0, 120);
    if (!convId || !title) {
      res.status(400).json({ ok: false, error: 'Suhbat nomi kiritilmagan' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    await Promise.all([
      renameTeacherChatSession(cfg, teacherId, convId, title).catch(() => false),
      isUUID(teacherId) && isUUID(convId)
        ? sbDirectRest(
            'PATCH',
            `ai_conversations?conversation_id=eq.${encodeURIComponent(convId)}&user_id=eq.${encodeURIComponent(teacherId)}`,
            { title, updated_at: new Date().toISOString() },
            'return=minimal'
          ).catch(() => {})
        : Promise.resolve(),
    ]);
    res.json({ ok: true, id: convId, title });
  });

  app.delete('/api/ai/conversations/:id', async (req: Request, res: Response) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = String(user.uuid || user.user_id || user.id || '').trim();
    const convId = decodeURIComponent(String(req.params.id || '').trim());
    if (!convId) {
      res.status(400).json({ ok: false, error: 'Suhbat identifikatori topilmadi' });
      return;
    }
    const cfg = deps.resolveSupabaseConfig();
    await Promise.all([
      deleteTeacherChatSession(cfg, teacherId, convId).catch(() => false),
      isUUID(teacherId) && isUUID(convId)
        ? sbDirectRest(
            'DELETE',
            `ai_conversations?conversation_id=eq.${encodeURIComponent(convId)}&user_id=eq.${encodeURIComponent(teacherId)}`,
            undefined,
            'return=minimal'
          ).catch(() => {})
        : Promise.resolve(),
    ]);
    res.json({ ok: true, id: convId });
  });
}
