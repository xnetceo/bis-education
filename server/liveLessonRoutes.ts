/**
 * BIS Education — Live Lesson Countdown Timer Routes
 *
 * Rules:
 * - 3 days/week group (Odd/Even: Dush-Chor-Jum, Sesh-Pay-Shan, Toq, Juft, MWF, TTS, or 3 custom days) => 90 minutes.
 * - Daily / 5-6 days/week group (Har kuni, Daily, 5 kun, 6 kun, Mon-Fri, Dush-Shan, etc.) => 60 minutes.
 * - Starting a live lesson NEVER spams a start notification to the teacher.
 * - Finishing a live lesson (`POST /api/live-lessons/:id/finish`, triggered automatically at 00:00:00
 *   or manually by the teacher) is idempotent (`end_notified = true`) and emits a notification
 *   STRICTLY to that teacher (`teacher_id`):
 *   "Dars yakunlandi: [Guruh nomi] (90 daqiqa)" (or 60 daqiqa).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import {
  firstNonEmpty,
  isMissingColumnErr,
  isUUID,
  sbOptionalGet,
  sbRest,
  strVal,
  stringSliceVal,
} from './supabaseFallbackHelpers.ts';
import { readLocalJsonStore, writeLocalJsonStoreAtomic } from './localStoreGuard.ts';
import { emitTeacherNotification } from './notificationScheduler.ts';
import { broadcastWsEvent } from './wsHub.ts';
import { getGroupUnitProgress, upsertGroupUnitProgress } from './teacherMemory.ts';
import { ensureAutoHomeworkForGroupUnit } from './autoHomeworkService.ts';
import { isCatalogAdminRole } from './catalogBooksRoutes.ts';

export type LiveScheduleType = '3_days_weekly' | 'daily';

export interface LiveLessonSession {
  id: string;
  teacherId: string;
  groupId: string;
  groupName: string;
  scheduleType: LiveScheduleType;
  durationMinutes: 60 | 90;
  lessonDate?: string;
  unitNumber?: number | null;
  actualDurationMinutes?: number;
  endedEarly?: boolean;
  confirmedUnits?: number[];
  autoAdvanced?: boolean;
  nextUnit?: number | null;
  startedAt: string;
  endsAt: string;
  endedAt: string | null;
  status: 'live' | 'completed';
  endNotified: boolean;
}

export interface LessonDurationClassification {
  scheduleType: LiveScheduleType;
  durationMinutes: 60 | 90;
}

const LOCAL_LIVE_SESSIONS_FILE = path.resolve(process.cwd(), '.bis-live-lesson-sessions.json');

function readLocalLiveSessions(): LiveLessonSession[] {
  const parsed = readLocalJsonStore<LiveLessonSession[]>(LOCAL_LIVE_SESSIONS_FILE, []);
  return Array.isArray(parsed) ? parsed : [];
}

function writeLocalLiveSessions(list: LiveLessonSession[]): void {
  writeLocalJsonStoreAtomic(LOCAL_LIVE_SESSIONS_FILE, list.slice(0, 120));
}

function upsertLocalLiveSession(session: LiveLessonSession): void {
  const list = readLocalLiveSessions();
  const idx = list.findIndex((s) => s.id === session.id);
  if (idx >= 0) list[idx] = session;
  else list.unshift(session);
  writeLocalLiveSessions(list);
}

// ============================================================================
// Pure Testable Helpers (90m vs 60m classification + remaining seconds)
// ============================================================================

export function computeLessonDurationMinutes(input: {
  scheduleType?: string | null;
  daysList?: string[] | null;
  lessonDurationMin?: number | null;
}): LessonDurationClassification {
  const raw = String(input.scheduleType || '')
    .trim()
    .toLowerCase()
    .replace(/[‘’`´']/g, "'");
  const days = Array.isArray(input.daysList)
    ? input.daysList.map((d) => String(d || '').trim()).filter(Boolean)
    : [];

  // 1) Explicit daily / 5-6 days weekly signals => 60 minutes
  if (
    raw === 'daily' ||
    raw === 'everyday' ||
    raw === 'every_day' ||
    raw.includes('har kun') ||
    raw.includes('harkun') ||
    raw.includes('daily') ||
    raw.includes('5 kun') ||
    raw.includes('6 kun') ||
    raw.includes('5_days') ||
    raw.includes('6_days') ||
    raw.includes('mon-fri') ||
    raw.includes('mon-sat') ||
    raw.includes('dush-shan') ||
    raw.includes('du-sha') ||
    raw.includes('du-ju')
  ) {
    return { scheduleType: 'daily', durationMinutes: 60 };
  }

  // 2) Explicit 3-days-weekly signals (Toq / Juft / Odd / Even / MWF / TTS) => 90 minutes
  if (
    raw === '3_days_weekly' ||
    raw === 'odd' ||
    raw === 'even' ||
    raw === 'toq' ||
    raw === 'juft' ||
    raw.includes('toq') ||
    raw.includes('juft') ||
    raw.includes('odd') ||
    raw.includes('even') ||
    raw.includes('3 kun') ||
    raw.includes('3_days') ||
    raw.includes('mwf') ||
    raw.includes('tts') ||
    raw.includes('dush-chor-jum') ||
    raw.includes('sesh-pay-shan') ||
    raw.includes('du-cho-ju') ||
    raw.includes('se-pa-sha')
  ) {
    return { scheduleType: '3_days_weekly', durationMinutes: 90 };
  }

  // 3) Check custom day count
  if (days.length >= 5) {
    return { scheduleType: 'daily', durationMinutes: 60 };
  }
  if (days.length > 0 && days.length <= 4) {
    return { scheduleType: '3_days_weekly', durationMinutes: 90 };
  }

  // 4) Fallback to explicit DB lesson_duration_min if configured to 60
  const explicitMin = Number(input.lessonDurationMin);
  if (Number.isFinite(explicitMin) && explicitMin > 0 && explicitMin <= 65) {
    return { scheduleType: 'daily', durationMinutes: 60 };
  }

  // Default BIS standard group is 3 days/week (90 minutes)
  return { scheduleType: '3_days_weekly', durationMinutes: 90 };
}

export function computeRemainingSeconds(endsAtIso: string, nowMs = Date.now()): number {
  const endMs = Date.parse(String(endsAtIso || ''));
  if (!Number.isFinite(endMs)) return 0;
  return Math.max(0, Math.ceil((endMs - nowMs) / 1000));
}

export function computeActualDurationMinutes(
  startedAtIso: string,
  endedAtIso: string,
  plannedMinutes: number
): number {
  const startMs = Date.parse(String(startedAtIso || ''));
  const endMs = Date.parse(String(endedAtIso || ''));
  const planned = Math.max(1, Math.round(Number(plannedMinutes) || 90));
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return planned;
  }
  const elapsedMin = Math.max(1, Math.round((endMs - startMs) / 60_000));
  return Math.min(planned, elapsedMin);
}

export function computeNextUnitAfterLesson(input: {
  currentUnit?: number | null;
  totalUnits?: number | null;
  mergedUnits?: number[] | null;
  confirmedUnits?: number[] | null;
}): {
  completedUnits: number[];
  highestCovered: number;
  nextUnit: number;
  totalUnits: number;
} {
  const totalUnits = Math.max(1, Math.floor(Number(input.totalUnits) || 12));
  const curUnit = Math.max(1, Math.min(totalUnits, Math.floor(Number(input.currentUnit) || 1)));
  const validMerged = (Array.isArray(input.mergedUnits) ? input.mergedUnits : [])
    .map((n) => Math.floor(Number(n)))
    .filter((n) => Number.isFinite(n) && n >= curUnit && n <= totalUnits);
  const validConfirmed = (Array.isArray(input.confirmedUnits) ? input.confirmedUnits : [])
    .map((n) => Math.floor(Number(n)))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= totalUnits);

  const completedUnits =
    validConfirmed.length > 0
      ? Array.from(new Set(validConfirmed)).sort((a, b) => a - b)
      : validMerged.length > 0
        ? Array.from(new Set([curUnit, ...validMerged])).sort((a, b) => a - b)
        : [curUnit];

  const highestCovered = Math.max(...completedUnits);
  const nextUnit = Math.min(totalUnits, highestCovered + 1);
  return {
    completedUnits,
    highestCovered,
    nextUnit,
    totalUnits,
  };
}

export function buildLessonFinishedNotificationCopy(
  groupName: string,
  durationMinutes: number,
  options?: {
    endedEarly?: boolean;
    completedUnits?: number[];
    nextUnit?: number | null;
    autoAdvanced?: boolean;
  }
): { title: string; body: string } {
  const cleanGroup = String(groupName || 'Guruh').trim();
  const mins = Math.max(1, Math.round(Number(durationMinutes) || 90));
  const earlyTag = options?.endedEarly ? ' · vaqtidan oldin' : '';
  const completed = Array.isArray(options?.completedUnits)
    ? Array.from(
        new Set(options.completedUnits.map((n) => Math.floor(Number(n))).filter((n) => n >= 1))
      ).sort((a, b) => a - b)
    : [];
  const completedLabel =
    completed.length > 1
      ? `Unit ${completed[0]}–${completed[completed.length - 1]}`
      : completed.length === 1
        ? `Unit ${completed[0]}`
        : '';
  const nextNum = Number(options?.nextUnit);
  const hasConsistentNext =
    Number.isFinite(nextNum) &&
    nextNum >= 1 &&
    (completed.length === 0 || nextNum > completed[completed.length - 1]);

  let unitNote = '';
  if (completedLabel && hasConsistentNext) {
    unitNote = ` O'tilgan: ${completedLabel} · Keyingi dars: Unit ${nextNum}.`;
  } else if (completedLabel) {
    unitNote = ` ${completedLabel} yakunlandi.`;
  } else if (hasConsistentNext && nextNum > 1) {
    unitNote = ` Keyingi dars: Unit ${nextNum}.`;
  }

  return {
    title: `Dars yakunlandi: ${cleanGroup} (${mins} daqiqa${earlyTag})`,
    body: `${cleanGroup} guruhi darsi ${mins} daqiqa davom etdi.${unitNote} Jurnal va davomatni tekshirib qo'yishingiz mumkin.`,
  };
}

function mapDbSessionRow(row: Record<string, any>): LiveLessonSession {
  const duration = Number(row.duration_minutes) === 60 ? 60 : 90;
  return {
    id: strVal(row.id),
    teacherId: strVal(row.teacher_id),
    groupId: strVal(row.group_id),
    groupName: firstNonEmpty(row.group_name, row.group_id, 'Guruh'),
    scheduleType: row.schedule_type === 'daily' ? 'daily' : '3_days_weekly',
    durationMinutes: duration,
    startedAt: strVal(row.started_at),
    endsAt: strVal(row.ends_at),
    endedAt: row.ended_at ? strVal(row.ended_at) : null,
    status: row.status === 'completed' ? 'completed' : 'live',
    endNotified: Boolean(row.end_notified),
    lessonDate: row.lesson_date ? strVal(row.lesson_date).slice(0, 10) : undefined,
    unitNumber: row.unit_number != null && Number.isFinite(Number(row.unit_number)) ? Number(row.unit_number) : null,
    actualDurationMinutes:
      row.actual_duration_minutes != null && Number.isFinite(Number(row.actual_duration_minutes))
        ? Number(row.actual_duration_minutes)
        : undefined,
  };
}

function parseUnitNumberSafe(raw: unknown): number | null {
  const m = String(raw || '').match(/(\d{1,2})/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

async function sbAdaptiveWriteLiveSession(
  method: 'POST' | 'PATCH',
  relPath: string,
  payload: Record<string, any>
): Promise<void> {
  const bodyObj = { ...payload };
  let res = await sbRest(method, relPath, bodyObj, 'return=minimal');
  for (let i = 0; i < 4 && !res.ok && isMissingColumnErr(res.errorText); i++) {
    const m =
      res.errorText.match(/Could not find the '([^']+)' column/i) ||
      res.errorText.match(/column "([^"]+)" of relation/i);
    if (m && m[1] && m[1] in bodyObj) {
      delete bodyObj[m[1]];
      res = await sbRest(method, relPath, bodyObj, 'return=minimal');
    } else {
      break;
    }
  }
}

// ============================================================================
// Core Persistence Operations (Supabase + seamless local fallback)
// ============================================================================

async function resolveTeacherGroup(
  teacherId: string,
  groupKey: string
): Promise<Record<string, any> | null> {
  if (!teacherId || !groupKey) return null;
  const rows = isUUID(teacherId)
    ? await sbOptionalGet(
        `groups?main_teacher_id=eq.${encodeURIComponent(teacherId)}&select=group_id,group_code,schedule_type,custom_days_list,lesson_duration_min,lesson_start_time,room_number,current_unit_code,start_date&limit=50`
      )
    : [];
  const cleanKey = strVal(groupKey).toLowerCase();
  const matched = rows.find(
    (g) =>
      strVal(g.group_id).toLowerCase() === cleanKey ||
      strVal(g.group_code).toLowerCase() === cleanKey
  );
  return matched || null;
}

export async function findActiveLiveSessionForTeacher(
  teacherId: string
): Promise<LiveLessonSession | null> {
  const tid = strVal(teacherId);
  if (!tid) return null;

  if (isUUID(tid)) {
    const dbRows = await sbOptionalGet(
      `live_lesson_sessions?teacher_id=eq.${encodeURIComponent(tid)}&status=eq.live&order=started_at.desc&limit=1`
    );
    if (dbRows.length > 0 && dbRows[0]?.id) {
      const mapped = mapDbSessionRow(dbRows[0]);
      upsertLocalLiveSession(mapped);
      return mapped;
    }
  }

  const local = readLocalLiveSessions().find(
    (s) => s.teacherId === tid && s.status === 'live'
  );
  return local || null;
}

export async function startLiveLessonForTeacher(params: {
  teacherId: string;
  groupId: string;
  groupName?: string;
  scheduleType?: string;
  daysList?: string[];
  startedAtIso?: string;
  isAutoStart?: boolean;
}): Promise<{ ok: boolean; session?: LiveLessonSession; error?: string }> {
  const teacherId = strVal(params.teacherId);
  const groupKey = strVal(params.groupId);
  if (!teacherId || !groupKey) {
    return { ok: false, error: 'Guruh identifikatori topilmadi' };
  }

  const groupRow = await resolveTeacherGroup(teacherId, groupKey);
  // Strict ownership check when teacher has groups in DB
  if (isUUID(teacherId) && !groupRow && !params.groupName) {
    const teacherGroups = await sbOptionalGet(
      `groups?main_teacher_id=eq.${encodeURIComponent(teacherId)}&select=group_id&limit=1`
    );
    if (teacherGroups.length > 0) {
      return { ok: false, error: 'Ushbu guruh sizga biriktirilmagan' };
    }
  }

  const resolvedGroupId = firstNonEmpty(groupRow?.group_id, groupKey);
  const resolvedGroupName = firstNonEmpty(groupRow?.group_code, params.groupName, groupKey);

  // If this exact group already has an active LIVE session for this teacher, reuse it cleanly
  const existingActive = await findActiveLiveSessionForTeacher(teacherId);
  if (
    existingActive &&
    (existingActive.groupId === resolvedGroupId || existingActive.groupName === resolvedGroupName)
  ) {
    return { ok: true, session: existingActive };
  }

  // Close any other active LIVE session for this teacher silently (without false end notification)
  if (existingActive) {
    const closeIso = new Date().toISOString();
    existingActive.status = 'completed';
    existingActive.endedAt = closeIso;
    upsertLocalLiveSession(existingActive);
    if (isUUID(existingActive.id) && isUUID(teacherId)) {
      await sbRest(
        'PATCH',
        `live_lesson_sessions?id=eq.${encodeURIComponent(existingActive.id)}&teacher_id=eq.${encodeURIComponent(teacherId)}`,
        { status: 'completed', ended_at: closeIso },
        'return=minimal'
      ).catch(() => {});
    }
  }

  const customDays = groupRow ? stringSliceVal(groupRow.custom_days_list) : params.daysList || [];
  const durationMeta = computeLessonDurationMinutes({
    scheduleType: firstNonEmpty(groupRow?.schedule_type, params.scheduleType),
    daysList: customDays,
    lessonDurationMin: groupRow ? Number(groupRow.lesson_duration_min) : undefined,
  });

  const parsedStartMs = params.startedAtIso ? Date.parse(params.startedAtIso) : NaN;
  const startedAtMs = Number.isFinite(parsedStartMs) ? parsedStartMs : Date.now();
  const startedAt = new Date(startedAtMs).toISOString();
  const endsAt = new Date(startedAtMs + durationMeta.durationMinutes * 60 * 1000).toISOString();
  const lessonDate = getTashkentDateParts(startedAtMs).dateKey;

  let resolvedUnitNumber: number | null = parseUnitNumberSafe(groupRow?.current_unit_code);
  if (!resolvedUnitNumber && isUUID(teacherId)) {
    const prog = await getGroupUnitProgress(
      resolveSupabaseCfgForProgress(),
      teacherId,
      resolvedGroupName || resolvedGroupId
    ).catch(() => null);
    if (prog && Number(prog.current_unit) >= 1) {
      resolvedUnitNumber = Number(prog.current_unit);
    }
  }

  const session: LiveLessonSession = {
    id: crypto.randomUUID(),
    teacherId,
    groupId: resolvedGroupId,
    groupName: resolvedGroupName,
    scheduleType: durationMeta.scheduleType,
    durationMinutes: durationMeta.durationMinutes,
    startedAt,
    endsAt,
    endedAt: null,
    status: 'live',
    endNotified: false,
    lessonDate,
    unitNumber: resolvedUnitNumber,
  };

  if (isUUID(teacherId)) {
    const insertPayload: Record<string, any> = {
      id: session.id,
      teacher_id: session.teacherId,
      group_id: session.groupId,
      group_name: session.groupName,
      schedule_type: session.scheduleType,
      duration_minutes: session.durationMinutes,
      started_at: session.startedAt,
      ends_at: session.endsAt,
      status: 'live',
      end_notified: false,
      lesson_date: lessonDate,
    };
    if (resolvedUnitNumber !== null) insertPayload.unit_number = resolvedUnitNumber;
    await sbAdaptiveWriteLiveSession('POST', 'live_lesson_sessions', insertPayload).catch(() => {});
  }

  upsertLocalLiveSession(session);

  // Sync live state via WS to the teacher's active tabs (NEVER sends a start notification)
  broadcastWsEvent(
    'live_lesson:started',
    {
      ...session,
      remainingSeconds: computeRemainingSeconds(session.endsAt),
    },
    teacherId
  );

  return { ok: true, session };
}

function resolveSupabaseCfgForProgress(): { url: string; serviceKey: string } {
  const url = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      ''
  ).trim();
  return { url, serviceKey };
}

export async function finishLiveLessonForTeacher(params: {
  teacherId: string;
  sessionId: string;
  endedEarly?: boolean;
  confirmedUnits?: number[];
  advanceToNextUnit?: boolean;
  isAutoSweep?: boolean;
}): Promise<{
  ok: boolean;
  session?: LiveLessonSession;
  notified?: boolean;
  notificationTitle?: string;
  actualDurationMinutes?: number;
  nextUnit?: number | null;
  autoAdvanced?: boolean;
  error?: string;
}> {
  const teacherId = strVal(params.teacherId);
  const sessionId = strVal(params.sessionId);
  if (!teacherId || !sessionId) {
    return { ok: false, error: 'Sessiya identifikatori topilmadi' };
  }

  let session: LiveLessonSession | null = null;
  if (isUUID(teacherId) && isUUID(sessionId)) {
    const dbRows = await sbOptionalGet(
      `live_lesson_sessions?id=eq.${encodeURIComponent(sessionId)}&teacher_id=eq.${encodeURIComponent(teacherId)}&limit=1`
    );
    if (dbRows.length > 0 && dbRows[0]?.id) {
      session = mapDbSessionRow(dbRows[0]);
    }
  }
  if (!session) {
    session =
      readLocalLiveSessions().find((s) => s.id === sessionId && s.teacherId === teacherId) || null;
  }
  if (!session) {
    return { ok: false, error: 'Jonli dars sessiyasi topilmadi' };
  }

  const alreadyNotified = Boolean(session.endNotified);
  const endedAt = session.endedAt || new Date().toISOString();
  const remainingBeforeEnd = computeRemainingSeconds(session.endsAt, Date.parse(endedAt));
  const endedEarly = Boolean(params.endedEarly || (!params.isAutoSweep && remainingBeforeEnd >= 120));
  const actualDurationMinutes = params.isAutoSweep
    ? session.durationMinutes
    : computeActualDurationMinutes(session.startedAt, endedAt, session.durationMinutes);

  // Advance group_unit_progress cleanly on lesson completion (explicit confirmation OR offline auto-sweep)
  const shouldAdvance =
    !alreadyNotified &&
    (params.isAutoSweep === true ||
      params.advanceToNextUnit === true ||
      (Array.isArray(params.confirmedUnits) && params.confirmedUnits.length > 0));

  let nextUnit: number | null = null;
  let confirmedUnitsFinal: number[] = Array.isArray(params.confirmedUnits)
    ? params.confirmedUnits.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n >= 1)
    : [];
  let autoAdvanced = false;

  if (shouldAdvance && (session.groupId || session.groupName)) {
    try {
      const cfg = resolveSupabaseCfgForProgress();
      const canonicalGroupCode = strVal(session.groupName);
      const canonicalGroupId = strVal(session.groupId);
      const candidates = Array.from(new Set([canonicalGroupCode, canonicalGroupId].filter(Boolean)));

      // Check both group_code (preferred by Darslarim/Catalog) and group UUID to never lose startingUnit
      let bestProg: any = null;
      let progressGroupKey = canonicalGroupCode || canonicalGroupId;
      for (const candidateKey of candidates) {
        const prog = await getGroupUnitProgress(cfg, teacherId, candidateKey);
        const hasRealRow = Boolean(prog?.book_id || prog?.updated_at || Number(prog?.current_unit) > 1);
        if (hasRealRow) {
          bestProg = prog;
          progressGroupKey = candidateKey;
          break;
        }
        if (!bestProg) bestProg = prog;
      }

      // Resolve accurate totalUnits from attached group library book when progress row has default/missing total
      let resolvedTotal = Math.max(1, Number(bestProg?.total_units) || 0);
      if ((!resolvedTotal || resolvedTotal === 12) && isUUID(teacherId) && progressGroupKey) {
        const bookRows = await sbOptionalGet(
          `library_books?teacher_id=eq.${encodeURIComponent(teacherId)}&group_id=eq.${encodeURIComponent(progressGroupKey)}&select=id,title,total_units&limit=10`
        );
        const matchedBook =
          bookRows.find((b) => bestProg?.book_id && strVal(b.id) === strVal(bestProg.book_id)) ||
          bookRows[0];
        if (matchedBook && Number(matchedBook.total_units) > 0) {
          resolvedTotal = Math.max(1, Number(matchedBook.total_units));
        }
      }
      if (!resolvedTotal) resolvedTotal = 12;

      const step = computeNextUnitAfterLesson({
        currentUnit: Number(bestProg?.current_unit) || 1,
        totalUnits: resolvedTotal,
        mergedUnits: Array.isArray(bestProg?.merged_units) ? bestProg.merged_units : [],
        confirmedUnits: confirmedUnitsFinal,
      });

      confirmedUnitsFinal = step.completedUnits;
      const sequentialCompleted = Array.from(
        { length: Math.max(0, step.nextUnit - 1) },
        (_, idx) => idx + 1
      );

      await upsertGroupUnitProgress(cfg, teacherId, {
        groupId: progressGroupKey,
        bookId: bestProg?.book_id || undefined,
        bookTitle: bestProg?.book_title || undefined,
        currentUnit: step.nextUnit,
        completedUnits: sequentialCompleted,
        mergedUnits: [],
        totalUnits: step.totalUnits,
      });

      // Keep groups.current_unit_code in sync with group_unit_progress
      if (isUUID(teacherId) && isUUID(canonicalGroupId)) {
        await sbRest(
          'PATCH',
          `groups?group_id=eq.${encodeURIComponent(canonicalGroupId)}&main_teacher_id=eq.${encodeURIComponent(teacherId)}`,
          { current_unit_code: `Unit ${step.nextUnit}` },
          'return=minimal'
        ).catch(() => {});
      }

      // Auto-generate homework for the next unit in background when unit advances
      if (step.nextUnit && isUUID(teacherId)) {
        ensureAutoHomeworkForGroupUnit(cfg, {
          teacherId,
          groupId: progressGroupKey,
          groupUuid: isUUID(canonicalGroupId) ? canonicalGroupId : undefined,
          bookId: bestProg?.book_id || undefined,
          bookTitle: bestProg?.book_title || undefined,
          unitNumber: step.nextUnit,
        }).catch(() => {});
      }

      nextUnit = step.nextUnit;
      autoAdvanced = Boolean(params.isAutoSweep);
      broadcastWsEvent(
        'curriculum:unit_advanced',
        {
          groupId: progressGroupKey,
          groupName: session.groupName,
          confirmedUnits: confirmedUnitsFinal,
          currentUnit: step.nextUnit,
          autoAdvanced,
        },
        teacherId
      );
    } catch (err) {
      console.error('[LiveLesson] Failed to advance group unit progress:', err);
    }
  }

  const archivedUnitNumber =
    confirmedUnitsFinal.length > 0
      ? confirmedUnitsFinal[0]
      : session.unitNumber ?? (nextUnit ? Math.max(1, nextUnit - 1) : null);
  const archivedLessonDate =
    session.lessonDate || getTashkentDateParts(Date.parse(session.startedAt) || Date.now()).dateKey;

  const updated: LiveLessonSession = {
    ...session,
    status: 'completed',
    endedAt,
    endNotified: true,
    lessonDate: archivedLessonDate,
    unitNumber: archivedUnitNumber,
    actualDurationMinutes,
    endedEarly,
    confirmedUnits: confirmedUnitsFinal,
    autoAdvanced,
    nextUnit,
  };

  if (isUUID(teacherId) && isUUID(sessionId)) {
    const finishPatch: Record<string, any> = {
      status: 'completed',
      ended_at: endedAt,
      end_notified: true,
      actual_duration_minutes: actualDurationMinutes,
      lesson_date: archivedLessonDate,
    };
    if (archivedUnitNumber !== null) finishPatch.unit_number = archivedUnitNumber;
    await sbAdaptiveWriteLiveSession(
      'PATCH',
      `live_lesson_sessions?id=eq.${encodeURIComponent(sessionId)}&teacher_id=eq.${encodeURIComponent(teacherId)}`,
      finishPatch
    ).catch(() => {});
  }

  // Keep groups.is_live_now in sync when a live lesson auto-finishes or is ended manually
  if (isUUID(teacherId) && isUUID(updated.groupId)) {
    await sbRest(
      'PATCH',
      `groups?group_id=eq.${encodeURIComponent(updated.groupId)}&main_teacher_id=eq.${encodeURIComponent(teacherId)}`,
      { is_live_now: false },
      'return=minimal'
    ).catch(() => {});
  }

  upsertLocalLiveSession(updated);

  const copy = buildLessonFinishedNotificationCopy(updated.groupName, actualDurationMinutes, {
    endedEarly,
    completedUnits: confirmedUnitsFinal,
    nextUnit,
    autoAdvanced,
  });
  let notified = false;
  if (!alreadyNotified) {
    await emitTeacherNotification({
      teacherId: updated.teacherId,
      groupId: updated.groupId,
      groupCode: updated.groupName,
      type: 'lesson_reminder',
      categoryTag: 'Dars yakunlandi',
      title: copy.title,
      body: copy.body,
      actionUrl: '/app/journal',
    }).catch(() => {});
    notified = true;
  }

  broadcastWsEvent(
    'live_lesson:finished',
    {
      ...updated,
      notificationTitle: copy.title,
      notificationBody: copy.body,
    },
    teacherId
  );
  broadcastWsEvent(
    'lesson:live_changed',
    {
      groupId: updated.groupId,
      groupName: updated.groupName,
      isLive: false,
      endedAt,
      actualDurationMinutes,
      endedEarly,
      nextUnit,
    },
    teacherId
  );

  return {
    ok: true,
    session: updated,
    notified,
    notificationTitle: copy.title,
    actualDurationMinutes,
    nextUnit,
    autoAdvanced,
  };
}

// ============================================================================
// Server-Side 24/7 Auto-Start Engine (Asia/Tashkent UTC+5)
// Works even when the teacher has completely closed the app or browser.
// ============================================================================

export interface ServerAutoStartGroupRow {
  group_id: string;
  group_code?: string | null;
  main_teacher_id?: string | null;
  schedule_type?: string | null;
  custom_days_list?: unknown;
  lesson_start_time?: string | null;
  lesson_duration_min?: number | null;
  room_number?: string | null;
  is_live_now?: boolean | null;
  is_active?: boolean | null;
  is_archived?: boolean | null;
  start_date?: string | null;
  current_unit_code?: string | null;
  status?: string | null;
}

export interface DueAutoStartEntry {
  groupId: string;
  groupCode: string;
  teacherId: string;
  room: string;
  scheduleType: LiveScheduleType;
  durationMinutes: 60 | 90;
  slotKey: string;
  scheduledStartIso: string;
}

function getTashkentDateParts(nowMs: number): {
  dateKey: string;
  weekday: number; // 0=Sun..6=Sat
  nowMin: number;
  dayStartUtcMs: number;
} {
  // Asia/Tashkent is fixed UTC+5 (no DST)
  const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
  const shifted = new Date(nowMs + TASHKENT_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const weekday = shifted.getUTCDay();
  const nowMin = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const dayStartUtcMs = Date.UTC(year, month, day, 0, 0, 0) - TASHKENT_OFFSET_MS;
  return { dateKey, weekday, nowMin, dayStartUtcMs };
}

function parseStartTimeMinutes(rawTime: unknown): number | null {
  const s = String(rawTime || '').trim();
  const m = s.match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

function doesGroupRunOnWeekday(
  scheduleType: unknown,
  customDaysRaw: unknown,
  weekday: number
): boolean {
  if (weekday === 0) return false; // Sunday rest day unless explicitly in custom_days_list
  const raw = String(scheduleType || '')
    .trim()
    .toLowerCase()
    .replace(/[‘’`´']/g, "'");
  const customDays = stringSliceVal(customDaysRaw).map((d) => d.toLowerCase());

  if (customDays.length > 0) {
    const dayTokensByWeekday: Record<number, string[]> = {
      0: ['yak', 'sun', 'sunday', 'yakshanba'],
      1: ['du', 'dush', 'mon', 'monday', 'dushanba'],
      2: ['se', 'sesh', 'tue', 'tuesday', 'seshanba'],
      3: ['ch', 'cho', 'chor', 'wed', 'wednesday', 'chorshanba'],
      4: ['pa', 'pay', 'thu', 'thursday', 'payshanba'],
      5: ['ju', 'jum', 'fri', 'friday', 'juma'],
      6: ['sh', 'sha', 'shan', 'sat', 'saturday', 'shanba'],
    };
    const tokens = dayTokensByWeekday[weekday] || [];
    return customDays.some((d) => tokens.some((t) => d === t || d.startsWith(t)));
  }

  if (
    raw === 'daily' ||
    raw === 'everyday' ||
    raw === 'every_day' ||
    raw.includes('har kun') ||
    raw.includes('daily') ||
    raw.includes('5 kun') ||
    raw.includes('6 kun') ||
    raw.includes('mon-sat') ||
    raw.includes('dush-shan')
  ) {
    if (raw.includes('5 kun') || raw.includes('mon-fri') || raw.includes('du-ju')) {
      return weekday >= 1 && weekday <= 5;
    }
    return weekday >= 1 && weekday <= 6;
  }

  if (
    raw === 'odd' ||
    raw === 'toq' ||
    raw.includes('toq') ||
    raw.includes('odd') ||
    raw.includes('mwf') ||
    raw.includes('dush-chor-jum') ||
    raw.includes('du-cho-ju')
  ) {
    return weekday === 1 || weekday === 3 || weekday === 5;
  }

  if (
    raw === 'even' ||
    raw === 'juft' ||
    raw.includes('juft') ||
    raw.includes('even') ||
    raw.includes('tts') ||
    raw.includes('sesh-pay-shan') ||
    raw.includes('se-pa-sha')
  ) {
    return weekday === 2 || weekday === 4 || weekday === 6;
  }

  return false;
}

export function findGroupsDueForServerAutoStart(
  groups: ServerAutoStartGroupRow[],
  nowMs: number,
  handledGroupDayKeys: Set<string> = new Set()
): DueAutoStartEntry[] {
  const { dateKey, weekday, nowMin, dayStartUtcMs } = getTashkentDateParts(nowMs);
  const due: DueAutoStartEntry[] = [];

  for (const g of groups) {
    if (!g || !g.group_id || !g.main_teacher_id) continue;
    if (g.is_active === false) continue;
    if (g.is_archived === true) continue;
    if (g.status && String(g.status).toLowerCase() === 'archived') continue;
    if (g.is_live_now) continue;

    // Respect group start_date (YYYY-MM-DD in Asia/Tashkent): do not auto-start before start_date
    const startDateStr = strVal(g.start_date).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(startDateStr) && dateKey < startDateStr) continue;

    if (!doesGroupRunOnWeekday(g.schedule_type, g.custom_days_list, weekday)) continue;
    const startMin = parseStartTimeMinutes(g.lesson_start_time);
    if (startMin === null) continue;

    const customDays = stringSliceVal(g.custom_days_list);
    const durMeta = computeLessonDurationMinutes({
      scheduleType: strVal(g.schedule_type),
      daysList: customDays,
      lessonDurationMin: Number(g.lesson_duration_min) || undefined,
    });

    // Only auto-start within [startMin, startMin + durationMinutes - 2)
    // (gives at least 2 minutes remaining so we don't auto-start a class that's literally ending)
    const endMin = startMin + durMeta.durationMinutes;
    if (nowMin < startMin || nowMin >= endMin - 2) continue;

    const groupId = strVal(g.group_id);
    const groupCode = firstNonEmpty(g.group_code, groupId);
    const teacherId = strVal(g.main_teacher_id);
    const slotKey = `${groupId}:${dateKey}`;
    const codeSlotKey = `${groupCode.toLowerCase()}:${dateKey}`;
    if (handledGroupDayKeys.has(slotKey) || handledGroupDayKeys.has(codeSlotKey)) continue;

    const scheduledStartIso = new Date(dayStartUtcMs + startMin * 60 * 1000).toISOString();
    due.push({
      groupId,
      groupCode,
      teacherId,
      room: firstNonEmpty(g.room_number, '1-xona'),
      scheduleType: durMeta.scheduleType,
      durationMinutes: durMeta.durationMinutes,
      slotKey,
      scheduledStartIso,
    });
  }

  return due;
}

const serverAutoStartedSlotCache = new Set<string>();

export async function sweepDueAutoStartLessons(opts?: {
  nowMs?: number;
}): Promise<{ checkedCount: number; startedIds: string[] }> {
  const nowMs = typeof opts?.nowMs === 'number' ? opts.nowMs : Date.now();
  const { dateKey, dayStartUtcMs } = getTashkentDateParts(nowMs);
  const dayStartIso = new Date(dayStartUtcMs).toISOString();

  // Fetch active groups across all teachers (use real is_active column, never non-existent is_archived!)
  let groupRows = (await sbOptionalGet(
    'groups?select=group_id,group_code,main_teacher_id,schedule_type,custom_days_list,lesson_start_time,lesson_duration_min,room_number,is_live_now,is_active,start_date,current_unit_code&limit=250'
  )) as ServerAutoStartGroupRow[];
  if (!Array.isArray(groupRows) || groupRows.length === 0) {
    // Fallback if start_date column is not yet migrated
    groupRows = (await sbOptionalGet(
      'groups?select=group_id,group_code,main_teacher_id,schedule_type,custom_days_list,lesson_start_time,lesson_duration_min,room_number,is_live_now,is_active,current_unit_code&limit=250'
    )) as ServerAutoStartGroupRow[];
  }
  if (!Array.isArray(groupRows) || groupRows.length === 0) {
    return { checkedCount: 0, startedIds: [] };
  }

  // Collect groups that already had a live session today (live or completed) so we NEVER re-start
  // a class the teacher already started manually or ended early today.
  const handledKeys = new Set<string>(serverAutoStartedSlotCache);
  const todayDbSessions = await sbOptionalGet(
    `live_lesson_sessions?started_at=gte.${encodeURIComponent(dayStartIso)}&select=group_id,group_name,status&limit=250`
  );
  for (const s of todayDbSessions) {
    if (s?.group_id) handledKeys.add(`${strVal(s.group_id)}:${dateKey}`);
    if (s?.group_name) handledKeys.add(`${strVal(s.group_name).toLowerCase()}:${dateKey}`);
  }
  for (const local of readLocalLiveSessions()) {
    const startMs = Date.parse(local.startedAt || '');
    if (Number.isFinite(startMs) && startMs >= dayStartUtcMs) {
      if (local.groupId) handledKeys.add(`${local.groupId}:${dateKey}`);
      if (local.groupName) handledKeys.add(`${local.groupName.toLowerCase()}:${dateKey}`);
    }
  }

  const dueEntries = findGroupsDueForServerAutoStart(groupRows, nowMs, handledKeys);
  const startedIds: string[] = [];

  for (const entry of dueEntries) {
    serverAutoStartedSlotCache.add(entry.slotKey);
    try {
      // 1) Mark group live in DB
      if (isUUID(entry.groupId)) {
        await sbRest(
          'PATCH',
          `groups?group_id=eq.${encodeURIComponent(entry.groupId)}`,
          { is_live_now: true },
          'return=minimal'
        ).catch(() => {});
      }

      // 2) Create persistent live_lesson_sessions anchored to scheduled start time
      const started = await startLiveLessonForTeacher({
        teacherId: entry.teacherId,
        groupId: entry.groupId,
        groupName: entry.groupCode,
        scheduleType: entry.scheduleType,
        startedAtIso: entry.scheduledStartIso,
        isAutoStart: true,
      });

      if (!started.ok || !started.session) continue;
      startedIds.push(entry.groupId);

      // 3) Push real-time WebSocket event silently (never spam "Dars boshlandi — taymer ishga tushdi" notifications)
      broadcastWsEvent(
        'lesson:auto_started',
        {
          groupId: entry.groupId,
          groupName: entry.groupCode,
          room: entry.room,
          isLive: true,
          autoStarted: true,
          liveSession: started.session,
        },
        entry.teacherId
      );
    } catch {
      // Isolate individual group failures
    }
  }

  return { checkedCount: dueEntries.length, startedIds };
}

export async function sweepExpiredLiveLessonSessions(opts?: {
  nowMs?: number;
  sessionsOverride?: LiveLessonSession[];
  finishSession?: (params: {
    teacherId: string;
    sessionId: string;
  }) => Promise<{ ok: boolean; notified?: boolean }>;
}): Promise<{ checkedCount: number; finishedIds: string[]; notifiedIds: string[] }> {
  const nowMs = typeof opts?.nowMs === 'number' ? opts.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const finishFn = opts?.finishSession || finishLiveLessonForTeacher;

  const expiredById = new Map<string, LiveLessonSession>();

  if (Array.isArray(opts?.sessionsOverride)) {
    for (const s of opts.sessionsOverride) {
      if (s.status === 'live' && computeRemainingSeconds(s.endsAt, nowMs) <= 0) {
        expiredById.set(s.id, s);
      }
    }
  } else {
    // 1) Check Supabase for expired live sessions across all teachers
    const remoteRows = await sbOptionalGet(
      `live_lesson_sessions?status=eq.live&ends_at=lte.${encodeURIComponent(nowIso)}&order=ends_at.asc&limit=50`
    );
    for (const row of remoteRows) {
      if (row?.id) {
        const mapped = mapDbSessionRow(row);
        if (mapped.status === 'live' && computeRemainingSeconds(mapped.endsAt, nowMs) <= 0) {
          expiredById.set(mapped.id, mapped);
        }
      }
    }

    // 2) Also check local fallback store in case migration 016 isn't applied yet
    for (const local of readLocalLiveSessions()) {
      if (local.status === 'live' && computeRemainingSeconds(local.endsAt, nowMs) <= 0) {
        if (!expiredById.has(local.id)) {
          expiredById.set(local.id, local);
        }
      }
    }
  }

  const finishedIds: string[] = [];
  const notifiedIds: string[] = [];

  for (const session of expiredById.values()) {
    try {
      const res = await finishFn({
        teacherId: session.teacherId,
        sessionId: session.id,
        advanceToNextUnit: true,
        isAutoSweep: true,
      } as any);
      if (res?.ok) {
        finishedIds.push(session.id);
        if (res.notified) notifiedIds.push(session.id);
      }
    } catch {
      // Isolate individual session failures so remaining sessions still auto-finish
    }
  }

  return {
    checkedCount: expiredById.size,
    finishedIds,
    notifiedIds,
  };
}

export function startLiveLessonAutoFinishScheduler(intervalMs = 30_000): () => void {
  let running = false;
  const runTick = async () => {
    if (running) return;
    running = true;
    try {
      await sweepDueAutoStartLessons();
      await sweepExpiredLiveLessonSessions();
    } catch (err) {
      console.error('[LiveLesson AutoScheduler Sweep Error]:', err);
    } finally {
      running = false;
    }
  };

  // Run an initial sweep shortly after startup, then every 30s
  const initialTimer = setTimeout(() => {
    void runTick();
  }, 5_000);
  if (typeof initialTimer.unref === 'function') initialTimer.unref();

  const timer = setInterval(() => {
    void runTick();
  }, Math.max(10_000, intervalMs));
  if (typeof timer.unref === 'function') timer.unref();

  return () => {
    clearTimeout(initialTimer);
    clearInterval(timer);
  };
}

export async function syncLiveSessionFromGroupToggle(params: {
  teacherId: string;
  groupId: string;
  isLive: boolean;
}): Promise<void> {
  if (!params.teacherId || !params.groupId) return;
  if (params.isLive) {
    await startLiveLessonForTeacher({
      teacherId: params.teacherId,
      groupId: params.groupId,
    }).catch(() => {});
  } else {
    const active = await findActiveLiveSessionForTeacher(params.teacherId);
    if (
      active &&
      (active.groupId === params.groupId ||
        active.groupName.toLowerCase() === params.groupId.toLowerCase())
    ) {
      await finishLiveLessonForTeacher({
        teacherId: params.teacherId,
        sessionId: active.id,
      }).catch(() => {});
    }
  }
}

// ============================================================================
// Express Route Registration
// ============================================================================

export function registerLiveLessonRoutes(
  app: Express,
  deps: {
    verifyBearerWithGo: (authHeader: string) => Promise<any>;
  }
): void {
  // POST /api/live-lessons/start — starts 90-min (3-day) or 60-min (daily) LIVE session
  app.post('/api/live-lessons/start', express.json({ limit: '1mb' }), async (req, res) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = strVal(user.uuid || user.user_id || user.id);
    const groupId = strVal(req.body?.groupId || req.body?.group_id);
    if (!groupId) {
      res.status(400).json({ ok: false, error: 'Guruh tanlanmagan' });
      return;
    }

    const result = await startLiveLessonForTeacher({
      teacherId,
      groupId,
      groupName: strVal(req.body?.groupName || req.body?.group_name),
      scheduleType: strVal(req.body?.scheduleType || req.body?.schedule_type),
      daysList: Array.isArray(req.body?.daysList) ? req.body.daysList : undefined,
    });

    if (!result.ok || !result.session) {
      res.status(403).json({ ok: false, error: result.error || 'Darsni boshlab bo‘lmadi' });
      return;
    }

    res.json({
      ok: true,
      session: result.session,
      remainingSeconds: computeRemainingSeconds(result.session.endsAt),
      serverNow: new Date().toISOString(),
    });
  });

  // GET /api/live-lessons/active — returns active LIVE session & exact remaining seconds
  app.get('/api/live-lessons/active', async (req, res) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = strVal(user.uuid || user.user_id || user.id);
    const active = await findActiveLiveSessionForTeacher(teacherId);
    if (!active) {
      res.json({ ok: true, session: null, remainingSeconds: 0, serverNow: new Date().toISOString() });
      return;
    }

    const remainingSeconds = computeRemainingSeconds(active.endsAt);
    res.json({
      ok: true,
      session: active,
      remainingSeconds,
      serverNow: new Date().toISOString(),
    });
  });

  // POST /api/live-lessons/:id/finish — completes session, logs actual duration & advances confirmed units
  app.post('/api/live-lessons/:id/finish', express.json({ limit: '512kb' }), async (req, res) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const teacherId = strVal(user.uuid || user.user_id || user.id);
    const sessionId = strVal(req.params.id);
    const endedEarly = Boolean(req.body?.endedEarly);
    const confirmedUnits = Array.isArray(req.body?.confirmedUnits)
      ? req.body.confirmedUnits.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n >= 1)
      : undefined;
    const advanceToNextUnit = req.body?.advanceToNextUnit === true;

    const result = await finishLiveLessonForTeacher({
      teacherId,
      sessionId,
      endedEarly,
      confirmedUnits,
      advanceToNextUnit,
    });
    if (!result.ok || !result.session) {
      res.status(404).json({ ok: false, error: result.error || 'Sessiya topilmadi' });
      return;
    }

    res.json({
      ok: true,
      session: result.session,
      notified: Boolean(result.notified),
      notificationTitle: result.notificationTitle || '',
      actualDurationMinutes: result.actualDurationMinutes ?? result.session.durationMinutes,
      nextUnit: result.nextUnit ?? null,
      autoAdvanced: Boolean(result.autoAdvanced),
    });
  });

  // GET /api/reports/lessons-export?format=csv — Hidden Admin/Director lesson archive report
  app.get('/api/reports/lessons-export', async (req, res) => {
    const user = await deps.verifyBearerWithGo(String(req.headers.authorization || ''));
    if (!user) {
      res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' });
      return;
    }
    const perm = isCatalogAdminRole(user);
    const rawRole = strVal(user.dbRole || user.role).toLowerCase();
    const isReportAllowed = perm.isAdmin || ['manager', 'super_admin'].includes(rawRole);
    if (!isReportAllowed) {
      res.status(403).json({
        ok: false,
        error: "Darslar hisobotini faqat admin yoki direktor yuklab olishi mumkin",
      });
      return;
    }

    const fromDate = strVal(req.query.from).slice(0, 10);
    const toDate = strVal(req.query.to).slice(0, 10);
    const format = strVal(req.query.format || 'csv').toLowerCase();

    const dbRows = await sbOptionalGet(
      'live_lesson_sessions?select=*&order=started_at.desc&limit=1000'
    );
    const byId = new Map<string, LiveLessonSession>();
    for (const r of dbRows) {
      if (r?.id) byId.set(strVal(r.id), mapDbSessionRow(r));
    }
    for (const loc of readLocalLiveSessions()) {
      if (loc?.id && !byId.has(loc.id)) byId.set(loc.id, loc);
    }

    const teacherRows = await sbOptionalGet('users?select=user_id,full_name,display_code&limit=500');
    const teacherNameById = new Map<string, string>();
    for (const t of teacherRows) {
      if (t?.user_id) {
        teacherNameById.set(
          strVal(t.user_id),
          firstNonEmpty(t.full_name, t.display_code, t.user_id)
        );
      }
    }

    const rows = Array.from(byId.values())
      .map((s) => {
        const startMs = Date.parse(s.startedAt || '');
        const endMs = s.endedAt ? Date.parse(s.endedAt) : NaN;
        const tParts = getTashkentDateParts(Number.isFinite(startMs) ? startMs : Date.now());
        const lessonDate = s.lessonDate || tParts.dateKey;
        const startHHMM = Number.isFinite(startMs)
          ? new Date(startMs + 5 * 3600 * 1000).toISOString().slice(11, 16)
          : '';
        const endHHMM = Number.isFinite(endMs)
          ? new Date(endMs + 5 * 3600 * 1000).toISOString().slice(11, 16)
          : '';
        const actualMin =
          typeof s.actualDurationMinutes === 'number'
            ? s.actualDurationMinutes
            : s.endedAt
              ? computeActualDurationMinutes(s.startedAt, s.endedAt, s.durationMinutes)
              : 0;
        return {
          id: s.id,
          lessonDate,
          groupName: s.groupName,
          teacherName: teacherNameById.get(s.teacherId) || s.teacherId,
          startedAt: startHHMM,
          endedAt: endHHMM,
          actualDurationMinutes: actualMin,
          plannedDurationMinutes: s.durationMinutes,
          unitNumber: s.unitNumber ?? '',
          status: s.status === 'completed' ? 'Yakunlangan' : 'Jarayonda',
        };
      })
      .filter((r) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate) && r.lessonDate < fromDate) return false;
        if (/^\d{4}-\d{2}-\d{2}$/.test(toDate) && r.lessonDate > toDate) return false;
        return true;
      })
      .sort((a, b) => `${b.lessonDate} ${b.startedAt}`.localeCompare(`${a.lessonDate} ${a.startedAt}`));

    if (format === 'json') {
      res.json({ ok: true, count: rows.length, lessons: rows });
      return;
    }

    const csvCell = (val: unknown): string => {
      let s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
      if (/^[=+\-@]/.test(s)) s = `'${s}`;
      if (/[",]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
      return s;
    };

    const header = [
      'Sana',
      'Guruh',
      'Ustoz',
      'Boshlanish',
      'Tugash',
      'Haqiqiy davomiylik (daq)',
      'Reja (daq)',
      'Unit',
      'Holat',
    ];
    const lines = [
      header.join(','),
      ...rows.map((r) =>
        [
          csvCell(r.lessonDate),
          csvCell(r.groupName),
          csvCell(r.teacherName),
          csvCell(r.startedAt),
          csvCell(r.endedAt),
          csvCell(r.actualDurationMinutes),
          csvCell(r.plannedDurationMinutes),
          csvCell(r.unitNumber ? `Unit ${r.unitNumber}` : ''),
          csvCell(r.status),
        ].join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bis-lessons-report.csv"');
    res.send(`\uFEFF${lines.join('\n')}`);
  });
}
