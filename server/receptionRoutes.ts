/**
 * Blue Education — Reception Portal Backend API Routes
 *
 * Strictly protected by Reception / Admin / Director / Owner RBAC.
 * Uses ONLY `sbRest` / `sbOptionalGet` (never raw `/rest/v1/` fetches) so it works
 * identically against remote Supabase AND self-hosted local PostgreSQL fallback.
 */

import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';
import { signLocalUploadUrl } from './uploadValidation.ts';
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
  sendTelegramBotMessage,
} from './smsService.ts';
import { notifyParentReceiptDecisionTelegram } from './parentTelegramBot.ts';
import { broadcastDataChanged, broadcastWsEvent } from './wsHub.ts';
import {
  Phase3GuardError,
  assertDiscountWithinLimit,
  assertMonthUnlocked,
} from './phase3ProtectionRoutes.ts';
import { evaluateStudentRiskFlags } from './studentRiskRules.ts';
import { CATALOG_BOOKS } from '../shared/catalogBooksData.ts';
import {
  distributeMonthlyCoins,
  isValidStrictUzPhone,
  normalizeStrictUzPhone,
  stripRoleParentheses,
  validatePasswordStandard,
} from '../src/shared/utils/validation.js';

function cleanName(raw: unknown, fallback = ''): string {
  const cleaned = stripRoleParentheses(strVal(raw));
  return cleaned || fallback;
}

function broadcastReceptionChange(scope: string) {
  try {
    broadcastWsEvent('reception:data_changed', {
      scope,
      ts: new Date().toISOString(),
    });
  } catch {
    // non-fatal
  }
}

export function computeRealAttendancePct(
  presentOrLate: number,
  markedTotal: number
): number | null {
  if (!Number.isFinite(markedTotal) || markedTotal <= 0) return null;
  const safePresent = Math.max(0, Math.min(markedTotal, Number(presentOrLate) || 0));
  return Math.round((safePresent / markedTotal) * 100);
}

export function parseTimeToMinutes(raw: unknown): number | null {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

export function normalizeRoomKey(raw: unknown): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  return s
    .replace(/[\s_-]*xona\b/g, '')
    .replace(/\b(room|xona)[\s_-]*/g, '')
    .replace(/\s+/g, '');
}

export function resolveScheduleIsoDays(scheduleType: unknown, customDaysList?: unknown): number[] {
  const low = String(scheduleType || '').trim().toLowerCase();
  if (low.includes('custom') && Array.isArray(customDaysList) && customDaysList.length > 0) {
    const mapDay = (v: any): number | null => {
      const n = Number(v);
      if (Number.isInteger(n) && n >= 1 && n <= 7) return n;
      const t = String(v || '').trim().toLowerCase();
      if (t.startsWith('mon') || t.startsWith('dush')) return 1;
      if (t.startsWith('tue') || t.startsWith('sesh')) return 2;
      if (t.startsWith('wed') || t.startsWith('chor')) return 3;
      if (t.startsWith('thu') || t.startsWith('pay')) return 4;
      if (t.startsWith('fri') || t.startsWith('jum')) return 5;
      if (t.startsWith('sat') || t.startsWith('shan')) return 6;
      if (t.startsWith('sun') || t.startsWith('yak')) return 7;
      return null;
    };
    const parsed = Array.from(new Set(customDaysList.map(mapDay).filter((x): x is number => x !== null)));
    if (parsed.length > 0) return parsed.sort((a, b) => a - b);
  }
  if (low.includes('even') || low.includes('juft') || low.includes('sesh')) return [2, 4, 6];
  if (low.includes('daily') || low.includes('har') || low.includes('dush-shan')) {
    return [1, 2, 3, 4, 5, 6];
  }
  return [1, 3, 5];
}

export function getIsoWeekdayForDate(dateIso: string): number {
  const m = String(dateIso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    const now = new Date();
    const d = now.getDay();
    return d === 0 ? 7 : d;
  }
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const d = dt.getUTCDay();
  return d === 0 ? 7 : d;
}

export interface ScheduleConflictResult {
  type: 'teacher' | 'room';
  conflictGroupId: string;
  conflictGroupCode: string;
  conflictTime: string;
  sharedDays: number[];
  message: string;
}

export function findScheduleOverlapConflict(
  candidate: {
    groupId?: string;
    mainTeacherId?: string | null;
    supportTeacherId?: string | null;
    thirdTeacherId?: string | null;
    roomNumber?: string | null;
    scheduleType: string;
    customDaysList?: unknown;
    lessonStartTime: string;
    lessonEndTime: string;
    isActive?: boolean;
  },
  existingGroups: Array<Record<string, any>>
): ScheduleConflictResult | null {
  if (candidate.isActive === false) return null;
  const candStart = parseTimeToMinutes(candidate.lessonStartTime);
  const candEndRaw = parseTimeToMinutes(candidate.lessonEndTime);
  if (candStart === null) return null;
  const candEnd = candEndRaw !== null && candEndRaw > candStart ? candEndRaw : candStart + 90;
  const candDays = new Set(resolveScheduleIsoDays(candidate.scheduleType, candidate.customDaysList));
  const candTeachers = new Set(
    [candidate.mainTeacherId, candidate.supportTeacherId, candidate.thirdTeacherId]
      .map((x) => strVal(x))
      .filter(Boolean)
  );
  const candRoom = normalizeRoomKey(candidate.roomNumber);
  const selfId = strVal(candidate.groupId);

  for (const g of existingGroups || []) {
    const gApproval = strVal(g.approval_status || 'active').toLowerCase();
    if (gApproval === 'rejected') continue;
    if (g.is_active === false && gApproval !== 'pending_approval' && gApproval !== 'recruiting') continue;
    const gid = strVal(g.group_id || g.id);
    if (selfId && gid === selfId) continue;

    const gDays = resolveScheduleIsoDays(g.schedule_type || g.scheduleType, g.custom_days_list || g.customDaysList);
    const sharedDays = gDays.filter((d) => candDays.has(d));
    if (sharedDays.length === 0) continue;

    const gStart = parseTimeToMinutes(g.lesson_start_time || g.startTime);
    if (gStart === null) continue;
    const gEndRaw = parseTimeToMinutes(g.lesson_end_time || g.endTime);
    const gEnd = gEndRaw !== null && gEndRaw > gStart ? gEndRaw : gStart + 90;

    // Interval overlap check: [candStart, candEnd) intersects [gStart, gEnd)
    const overlaps = candStart < gEnd && gStart < candEnd;
    if (!overlaps) continue;

    const gCode = firstNonEmpty(g.group_code, g.groupCode, 'Guruh');
    const gStartStr = strVal(g.lesson_start_time || g.startTime).slice(0, 5);
    const gEndStr = strVal(g.lesson_end_time || g.endTime).slice(0, 5);
    const gTimeLabel = gEndStr ? `${gStartStr}–${gEndStr}` : gStartStr;

    const gTeachers = [g.main_teacher_id || g.mainTeacherId, g.support_teacher_id || g.supportTeacherId, g.third_teacher_id || g.thirdTeacherId]
      .map((x) => strVal(x))
      .filter(Boolean);
    const matchedTeacher = gTeachers.find((tid) => candTeachers.has(tid));
    if (matchedTeacher) {
      return {
        type: 'teacher',
        conflictGroupId: gid,
        conflictGroupCode: gCode,
        conflictTime: gTimeLabel,
        sharedDays,
        message: `Bu ustozda shu vaqtda allaqachon ${gCode} (${gTimeLabel}) guruhi bor. Bir vaqtda bitta ustozga ikkita dars biriktirib bo'lmaydi.`,
      };
    }

    const gRoom = normalizeRoomKey(g.room_number || g.roomNumber);
    if (candRoom && gRoom && candRoom === gRoom) {
      return {
        type: 'room',
        conflictGroupId: gid,
        conflictGroupCode: gCode,
        conflictTime: gTimeLabel,
        sharedDays,
        message: `${strVal(candidate.roomNumber)}-xona shu vaqtda ${gCode} (${gTimeLabel}) guruhi bilan band. Boshqa xona yoki vaqt tanlang.`,
      };
    }
  }
  return null;
}

export interface ReceptionScheduleLesson {
  groupId: string;
  groupCode: string;
  level: string;
  direction: string;
  roomNumber: string;
  maxCapacity: number;
  teacherId: string;
  teacherName: string;
  supportTeacherName: string;
  scheduleType: string;
  startTime: string;
  endTime: string;
  currentBookTitle: string;
  currentUnitCode: string;
  status: 'live' | 'upcoming' | 'finished';
  enrolledCount: number;
  attendanceMarked: boolean;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  seatedNowCount: number | null;
  freeSeats: number;
  trialGuestsCount: number;
  hasTeacherConflict: boolean;
  hasRoomConflict: boolean;
  students: Array<{
    studentId: string;
    displayCode: string;
    fullName: string;
    phone: string;
    attendanceStatus: string | null;
  }>;
}

export function computeReceptionScheduleSnapshot(params: {
  dateIso: string;
  nowTimeStr: string;
  isToday: boolean;
  groups: any[];
  users: any[];
  enrollments: any[];
  schedules: any[];
  attendanceRecords: any[];
  unitProgress: any[];
  trials: any[];
}) {
  const { dateIso, nowTimeStr, isToday, groups, users, enrollments, schedules, attendanceRecords, unitProgress, trials } = params;
  const targetWeekday = getIsoWeekdayForDate(dateIso);
  const nowMin = parseTimeToMinutes(nowTimeStr) ?? 720;

  const userById = new Map<string, any>();
  for (const u of users || []) userById.set(strVal(u.user_id), u);

  const activeGroups = (groups || []).filter((g) => g.is_active !== false);

  const enrollmentsByGroup = new Map<string, any[]>();
  for (const e of enrollments || []) {
    const gid = strVal(e.group_id);
    if (!gid) continue;
    const list = enrollmentsByGroup.get(gid) || [];
    list.push(e);
    enrollmentsByGroup.set(gid, list);
  }

  const scheduleIdByGroup = new Map<string, string>();
  for (const s of schedules || []) {
    if (strVal(s.lesson_date).slice(0, 10) === dateIso) {
      scheduleIdByGroup.set(strVal(s.group_id), strVal(s.schedule_id));
    }
  }

  const recordsBySchedule = new Map<string, any[]>();
  for (const r of attendanceRecords || []) {
    const sid = strVal(r.schedule_id);
    if (!sid) continue;
    const list = recordsBySchedule.get(sid) || [];
    list.push(r);
    recordsBySchedule.set(sid, list);
  }

  const progressByGroup = new Map<string, any>();
  for (const p of unitProgress || []) {
    const gid = strVal(p.group_id);
    if (gid && !progressByGroup.has(gid)) progressByGroup.set(gid, p);
  }

  const trialsByGroup = new Map<string, number>();
  for (const t of trials || []) {
    if (strVal(t.trial_date).slice(0, 10) === dateIso && strVal(t.status) !== 'cancelled') {
      const gid = strVal(t.group_id);
      if (gid) trialsByGroup.set(gid, (trialsByGroup.get(gid) || 0) + 1);
    }
  }

  const buildLessonEntry = (g: any): ReceptionScheduleLesson => {
    const gid = strVal(g.group_id);
    const startTime = strVal(g.lesson_start_time || '09:00').slice(0, 5);
    const endTime = strVal(g.lesson_end_time || '10:30').slice(0, 5);
    const startMin = parseTimeToMinutes(startTime) ?? 540;
    const endMin = parseTimeToMinutes(endTime) ?? startMin + 90;
    const teacher = userById.get(strVal(g.main_teacher_id));
    const support = userById.get(strVal(g.support_teacher_id));
    const prog = progressByGroup.get(gid);
    const groupEnrs = enrollmentsByGroup.get(gid) || [];
    const maxCap = Math.max(1, Number(g.max_capacity ?? g.max_students ?? 14) || 14);
    const enrolledCount = groupEnrs.length;

    const schedId = scheduleIdByGroup.get(gid) || '';
    const attRows = schedId ? recordsBySchedule.get(schedId) || [] : [];
    const attByStudent = new Map<string, string>();
    let presentCount = 0;
    let lateCount = 0;
    let absentCount = 0;
    let excusedCount = 0;

    for (const row of attRows) {
      const st = strVal(row.attendance_status).toLowerCase();
      if (!st || st === 'unmarked') continue;
      const sid = strVal(row.student_id);
      if (st === 'present' || st === 'keldi') {
        attByStudent.set(sid, 'present');
        presentCount += 1;
      } else if (st === 'late' || st === 'kechikdi') {
        attByStudent.set(sid, 'late');
        lateCount += 1;
      } else if (st === 'excused' || st === 'sababli') {
        attByStudent.set(sid, 'excused');
        excusedCount += 1;
      } else if (st === 'absent' || st === 'kelmadi') {
        attByStudent.set(sid, 'absent');
        absentCount += 1;
      }
    }

    const attendanceMarked = attByStudent.size > 0;
    const seatedNowCount = attendanceMarked ? presentCount + lateCount : null;

    let status: 'live' | 'upcoming' | 'finished' = 'upcoming';
    if (boolVal(g.is_live_now, false) && isToday) {
      status = 'live';
    } else if (isToday) {
      if (nowMin >= startMin && nowMin < endMin) status = 'live';
      else if (nowMin >= endMin) status = 'finished';
      else status = 'upcoming';
    } else {
      status = dateIso < getTashkentTimeMeta().tashkentDateIso ? 'finished' : 'upcoming';
    }

    const conflict = findScheduleOverlapConflict(
      {
        groupId: gid,
        mainTeacherId: strVal(g.main_teacher_id),
        roomNumber: strVal(g.room_number),
        scheduleType: strVal(g.schedule_type || 'odd'),
        lessonStartTime: startTime,
        lessonEndTime: endTime,
        isActive: true,
      },
      activeGroups
    );

    const students = groupEnrs
      .map((e) => {
        const u = userById.get(strVal(e.student_id));
        return {
          studentId: strVal(e.student_id),
          displayCode: strVal(u?.display_code || ''),
          fullName: cleanName(u?.full_name, "O'quvchi"),
          phone: strVal(u?.phone || ''),
          attendanceStatus: attByStudent.get(strVal(e.student_id)) || null,
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    return {
      groupId: gid,
      groupCode: strVal(g.group_code || 'Guruh'),
      level: strVal(g.level || ''),
      direction: strVal(g.direction || 'General English'),
      roomNumber: firstNonEmpty(g.room_number, '1-xona'),
      maxCapacity: maxCap,
      teacherId: strVal(g.main_teacher_id),
      teacherName: cleanName(teacher?.full_name, 'Biriktirilmagan'),
      supportTeacherName: support ? cleanName(support.full_name, '') : '',
      scheduleType: strVal(g.schedule_type || 'odd'),
      startTime,
      endTime,
      currentBookTitle: strVal(prog?.book_title || ''),
      currentUnitCode: firstNonEmpty(
        g.current_unit_code,
        prog?.current_unit ? `Unit ${prog.current_unit}` : ''
      ),
      status,
      enrolledCount,
      attendanceMarked,
      presentCount,
      lateCount,
      absentCount,
      excusedCount,
      seatedNowCount,
      freeSeats: Math.max(0, maxCap - enrolledCount),
      trialGuestsCount: trialsByGroup.get(gid) || 0,
      hasTeacherConflict: conflict?.type === 'teacher',
      hasRoomConflict: conflict?.type === 'room',
      students,
    };
  };

  const todayLessons = activeGroups
    .filter((g) => resolveScheduleIsoDays(g.schedule_type).includes(targetWeekday))
    .map(buildLessonEntry)
    .sort((a, b) => (parseTimeToMinutes(a.startTime) ?? 0) - (parseTimeToMinutes(b.startTime) ?? 0));

  // Build room occupancy cards across all known rooms
  const roomMap = new Map<
    string,
    {
      roomNumber: string;
      maxCapacity: number;
      todayLessons: ReceptionScheduleLesson[];
    }
  >();
  for (const g of activeGroups) {
    const rn = firstNonEmpty(g.room_number, '1-xona');
    const cap = Math.max(1, Number(g.max_capacity ?? g.max_students ?? 14) || 14);
    const existing = roomMap.get(rn);
    if (!existing) {
      roomMap.set(rn, { roomNumber: rn, maxCapacity: cap, todayLessons: [] });
    } else if (cap > existing.maxCapacity) {
      existing.maxCapacity = cap;
    }
  }
  for (const l of todayLessons) {
    const entry = roomMap.get(l.roomNumber);
    if (entry) entry.todayLessons.push(l);
    else roomMap.set(l.roomNumber, { roomNumber: l.roomNumber, maxCapacity: l.maxCapacity, todayLessons: [l] });
  }

  const rooms = Array.from(roomMap.values())
    .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }))
    .map((r) => {
      const currentLesson = r.todayLessons.find((l) => l.status === 'live') || null;
      const nextLessonToday = r.todayLessons.find((l) => l.status === 'upcoming') || null;
      return {
        roomNumber: r.roomNumber,
        maxCapacity: currentLesson?.maxCapacity || r.maxCapacity,
        isOccupiedNow: Boolean(currentLesson),
        currentLesson,
        nextLessonToday,
        todayLessonsCount: r.todayLessons.length,
        seatedNowCount: currentLesson ? currentLesson.seatedNowCount : null,
        enrolledCount: currentLesson ? currentLesson.enrolledCount : 0,
        freeSeats: currentLesson ? currentLesson.freeSeats : r.maxCapacity,
      };
    });

  // Build 6-day weeklyGrid (Dushanba..Shanba)
  const WEEKDAY_NAMES: Array<{ isoDay: number; name: string; short: string }> = [
    { isoDay: 1, name: 'Dushanba', short: 'Dush' },
    { isoDay: 2, name: 'Seshanba', short: 'Sesh' },
    { isoDay: 3, name: 'Chorshanba', short: 'Chor' },
    { isoDay: 4, name: 'Payshanba', short: 'Pay' },
    { isoDay: 5, name: 'Juma', short: 'Jum' },
    { isoDay: 6, name: 'Shanba', short: 'Shan' },
  ];

  const weeklyGrid = WEEKDAY_NAMES.map((day) => {
    const items = activeGroups
      .filter((g) => resolveScheduleIsoDays(g.schedule_type).includes(day.isoDay))
      .map((g) => {
        const gid = strVal(g.group_id);
        const teacher = userById.get(strVal(g.main_teacher_id));
        const maxCap = Math.max(1, Number(g.max_capacity ?? g.max_students ?? 14) || 14);
        const enrolledCount = (enrollmentsByGroup.get(gid) || []).length;
        return {
          groupId: gid,
          groupCode: strVal(g.group_code || 'Guruh'),
          level: strVal(g.level || ''),
          roomNumber: firstNonEmpty(g.room_number, '1-xona'),
          teacherName: cleanName(teacher?.full_name, 'Biriktirilmagan'),
          startTime: strVal(g.lesson_start_time || '09:00').slice(0, 5),
          endTime: strVal(g.lesson_end_time || '10:30').slice(0, 5),
          enrolledCount,
          maxCapacity: maxCap,
          freeSeats: Math.max(0, maxCap - enrolledCount),
          isLiveNow: day.isoDay === targetWeekday && isToday && boolVal(g.is_live_now, false),
        };
      })
      .sort((a, b) => (parseTimeToMinutes(a.startTime) ?? 0) - (parseTimeToMinutes(b.startTime) ?? 0));
    return {
      isoDay: day.isoDay,
      dayName: day.name,
      shortName: day.short,
      isToday: day.isoDay === targetWeekday && isToday,
      lessons: items,
    };
  });

  return {
    date: dateIso,
    weekdayIso: targetWeekday,
    lessons: todayLessons,
    rooms,
    weeklyGrid,
  };
}

export async function loadReceptionScheduleSnapshot(requestedDate?: string) {
  const meta = getTashkentTimeMeta();
  const dateIso =
    requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
      ? requestedDate
      : meta.tashkentDateIso;
  const isToday = dateIso === meta.tashkentDateIso;

  const [groups, users, enrollments, schedules, unitProgress, trials] = await Promise.all([
    sbOptionalGet(
      'groups?select=group_id,group_code,direction,level,main_teacher_id,support_teacher_id,schedule_type,lesson_start_time,lesson_end_time,room_number,max_students,max_capacity,current_unit_code,is_active,is_live_now'
    ),
    sbOptionalGet('users?select=user_id,display_code,full_name,role,phone,is_active'),
    sbOptionalGet('group_enrollments?select=group_id,student_id'),
    sbOptionalGet(
      `group_lesson_schedule?lesson_date=eq.${encodeURIComponent(dateIso)}&select=schedule_id,group_id,lesson_date`
    ),
    sbOptionalGet('group_unit_progress?select=group_id,book_title,current_unit'),
    sbOptionalGet(
      `trial_lessons?trial_date=eq.${encodeURIComponent(dateIso)}&select=id,group_id,trial_date,status`
    ),
  ]);

  let attendanceRecords: any[] = [];
  const scheduleIds = schedules.map((s) => strVal(s.schedule_id)).filter(Boolean);
  if (scheduleIds.length > 0) {
    const inClause = scheduleIds.map((id) => encodeURIComponent(id)).join(',');
    attendanceRecords = await sbOptionalGet(
      `lesson_student_records?schedule_id=in.(${inClause})&select=schedule_id,student_id,attendance`
    );
    attendanceRecords = attendanceRecords.map((r: any) => ({
      ...r,
      attendance_status: r.attendance_status ?? r.attendance,
    }));
  }

  return computeReceptionScheduleSnapshot({
    dateIso,
    nowTimeStr: meta.tashkentTimeStr,
    isToday,
    groups,
    users,
    enrollments,
    schedules,
    attendanceRecords,
    unitProgress,
    trials,
  });
}

export function computeTeacherDisciplinePct(params: {
  ratings?: number[];
  attendancePresent?: number;
  attendanceTotal?: number;
}): number | null {
  const validRatings = (params.ratings || []).filter((n) => Number.isFinite(n) && n > 0);
  const attTotal = Number(params.attendanceTotal) || 0;
  const attPresent = Math.max(0, Math.min(attTotal, Number(params.attendancePresent) || 0));
  if (validRatings.length === 0 && attTotal <= 0) return null;

  const avgRating =
    validRatings.length > 0
      ? validRatings.reduce((sum, v) => sum + v, 0) / validRatings.length
      : null;
  const attPct = attTotal > 0 ? (attPresent / attTotal) * 100 : null;

  if (avgRating !== null && attPct !== null) {
    return Math.min(100, Math.round(avgRating * 0.6 + attPct * 0.4));
  }
  if (avgRating !== null) return Math.min(100, Math.round(avgRating));
  return Math.min(100, Math.round(attPct as number));
}

export function computeTeacherPayrollRow(params: {
  teacherId: string;
  displayCode: string;
  fullName: string;
  role: string;
  sharePct: number;
  groups: Array<{ id: string; groupCode: string; monthlyPriceSom: number }>;
  enrollments: Array<{
    student_id: string;
    group_id: string;
    debt_amount_som?: number;
    payment_status?: string;
    is_red_list?: boolean;
  }>;
  monthPayments: Array<{
    student_id: string;
    group_id: string;
    paid_amount_som?: number;
    payment_status?: string;
  }>;
}) {
  const groupPriceMap = new Map<string, number>();
  for (const g of params.groups) groupPriceMap.set(g.id, Math.max(0, Number(g.monthlyPriceSom) || 0));

  const studentIds = new Set<string>();
  const paidStudentIds = new Set<string>();
  const debtorStudentIds = new Set<string>();
  const redListStudentIds = new Set<string>();

  let expectedUzs = 0;
  let debtUzs = 0;
  for (const enr of params.enrollments) {
    const sid = strVal(enr.student_id);
    const gid = strVal(enr.group_id);
    if (!sid) continue;
    studentIds.add(sid);
    expectedUzs += groupPriceMap.get(gid) || 0;
    const d = Math.max(0, numVal(enr.debt_amount_som, 0));
    debtUzs += d;
    if (d > 0 || strVal(enr.payment_status).toLowerCase() === 'debtor') {
      debtorStudentIds.add(sid);
    } else if (strVal(enr.payment_status).toLowerCase() === 'paid') {
      paidStudentIds.add(sid);
    }
    if (boolVal(enr.is_red_list, false)) {
      redListStudentIds.add(sid);
    }
  }

  let collectedUzs = 0;
  for (const pay of params.monthPayments) {
    if (strVal(pay.payment_status).toLowerCase() === 'refunded') continue;
    const amt = Math.max(0, numVal(pay.paid_amount_som, 0));
    collectedUzs += amt;
    if (amt > 0 && strVal(pay.student_id)) {
      paidStudentIds.add(strVal(pay.student_id));
    }
  }

  const safeSharePct = Math.max(0, Math.min(100, Number.isFinite(params.sharePct) ? params.sharePct : 50));
  const salaryDueUzs = Math.round((collectedUzs * safeSharePct) / 100);

  return {
    teacherId: params.teacherId,
    displayCode: params.displayCode,
    fullName: params.fullName,
    role: params.role,
    roleLabel: params.role === 'support_teacher' ? 'Support ustoz' : 'Asosiy ustoz',
    groupsCount: params.groups.length,
    studentsCount: studentIds.size,
    paidCount: paidStudentIds.size,
    debtorCount: debtorStudentIds.size,
    redListCount: redListStudentIds.size,
    expectedUzs,
    collectedUzs,
    debtUzs,
    sharePct: safeSharePct,
    salaryDueUzs,
  };
}

export function normalizeTrialInput(raw: any): {
  ok: boolean;
  error?: string;
  data?: {
    studentName: string;
    studentPhone: string;
    parentName: string;
    parentPhone: string;
    teacherId: string | null;
    groupId: string | null;
    trialDate: string;
    trialTime: string;
    assessedLevel: string;
    contactNote: string;
  };
} {
  const body = raw && typeof raw === 'object' ? raw : {};
  const studentName = firstNonEmpty(body.studentName, body.fullName, body.name);
  if (studentName.length < 2) {
    return { ok: false, error: "Sinov darsiga yoziluvchi o'quvchi ismini kiriting." };
  }
  const studentPhone = normalizeUzPhone(body.studentPhone || body.phone) || strVal(body.studentPhone || body.phone);
  const parentName = strVal(body.parentName);
  const parentPhone = normalizeUzPhone(body.parentPhone) || strVal(body.parentPhone);
  const teacherId = nullIfEmpty(body.teacherId);
  const groupId = nullIfEmpty(body.groupId);
  const trialDate = firstNonEmpty(body.trialDate, getTashkentTimeMeta().tashkentDateIso);
  const trialTime = firstNonEmpty(body.trialTime, '14:00');
  const assessedLevel = strVal(body.assessedLevel || body.level);
  const contactNote = strVal(body.contactNote || body.note);
  return {
    ok: true,
    data: {
      studentName,
      studentPhone,
      parentName,
      parentPhone,
      teacherId,
      groupId,
      trialDate,
      trialTime,
      assessedLevel,
      contactNote,
    },
  };
}

function parseUnitNumberFromCode(code: unknown, fallback = 1): number {
  const m = String(code || '').match(/(\d+)/);
  if (m && Number.isFinite(Number(m[1]))) {
    return Math.max(1, Math.min(60, Number(m[1])));
  }
  return fallback;
}

export interface PublicInquiryInput {
  fullName: string;
  centerName: string;
  phone: string;
  note: string;
  honeypotTriggered: boolean;
}

export interface ReceptionRouteDeps {
  verifyBearerWithGo: (authHeader: string) => Promise<any | null>;
  savePublicInquiry?: (record: Record<string, any>) => Promise<{ ok: boolean; error?: string }>;
  notifyReceptionUsers?: (params: { title: string; body: string; actionUrl: string }) => Promise<void>;
  publicInquiryRateLimiter?: ReturnType<typeof createPublicInquiryRateLimiter>;
}

const PUBLIC_INQUIRY_GROUP_TAG = 'website_inquiry';
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export function createPublicInquiryRateLimiter(maxRequests = 5, windowMs = 10 * 60 * 1000) {
  const hits = new Map<string, number[]>();
  return {
    check(ip: string, now = Date.now()): { allowed: boolean; remaining: number; retryAfterSec: number } {
      const key = strVal(ip) || 'unknown';
      const cutoff = now - windowMs;
      const list = (hits.get(key) || []).filter((ts) => ts > cutoff);
      if (list.length >= maxRequests) {
        hits.set(key, list);
        const oldest = list[0] || now;
        const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        return { allowed: false, remaining: 0, retryAfterSec };
      }
      list.push(now);
      hits.set(key, list);
      // Opportunistic cleanup to keep memory bounded
      if (hits.size > 2000) {
        for (const [k, timestamps] of hits.entries()) {
          const fresh = timestamps.filter((ts) => ts > cutoff);
          if (fresh.length === 0) hits.delete(k);
          else hits.set(k, fresh);
        }
      }
      return { allowed: true, remaining: Math.max(0, maxRequests - list.length), retryAfterSec: 0 };
    },
    reset(): void {
      hits.clear();
    },
  };
}

function cleanSingleLine(raw: unknown, maxLen: number): string {
  return strVal(raw)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function validatePublicInquiryPayload(raw: any):
  | { ok: true; data: PublicInquiryInput }
  | { ok: false; error: string } {
  const body = raw && typeof raw === 'object' ? raw : {};
  const honeypot = firstNonEmpty(body.website, body.companyWebsite, body.hp, body._gotcha);
  if (honeypot) {
    return {
      ok: true,
      data: {
        fullName: '',
        centerName: '',
        phone: '',
        note: '',
        honeypotTriggered: true,
      },
    };
  }

  const fullName = cleanSingleLine(firstNonEmpty(body.fullName, body.name), 120);
  if (fullName.length < 2) {
    return { ok: false, error: 'Iltimos, ismingizni kiriting.' };
  }

  const rawPhone = strVal(body.phone);
  const digits = digitsOnly(rawPhone);
  if (digits.length < 9 || digits.length > 15) {
    return { ok: false, error: "Telefon raqamingizni to'g'ri kiriting (kamida 9 ta raqam)." };
  }
  const normalizedPhone = normalizeUzPhone(rawPhone) || `+${digits}`;

  const centerName = cleanSingleLine(firstNonEmpty(body.centerName, body.organization), 120);
  const note = cleanSingleLine(firstNonEmpty(body.note, body.message, body.comment), 600);

  return {
    ok: true,
    data: {
      fullName,
      centerName,
      phone: normalizedPhone,
      note,
      honeypotTriggered: false,
    },
  };
}

export function formatWebsiteInquiryReason(data: {
  phone: string;
  centerName?: string;
  note?: string;
}): string {
  const parts = [`Telefon: ${data.phone}`];
  if (data.centerName) parts.push(`Markaz: ${data.centerName}`);
  if (data.note) parts.push(`Izoh: ${data.note}`);
  return parts.join(' | ');
}

export function parseWebsiteInquiryAlertToComplaint(alert: any) {
  const reason = strVal(alert?.reason || '');
  const phoneMatch = reason.match(/Telefon:\s*(\+?\d[\d\s()-]{7,20})/);
  const extractedPhone = phoneMatch ? phoneMatch[1].trim() : '';
  const centerName = strVal(alert?.group_name || '');
  const fullName = strVal(alert?.student_name || 'Sayt mehmoni');
  const isResolved = boolVal(alert?.is_resolved, false);

  return {
    id: strVal(alert?.id),
    source: 'website_inquiry',
    studentId: '',
    studentName: fullName,
    studentCode: '',
    groupId: PUBLIC_INQUIRY_GROUP_TAG,
    groupCode: centerName && centerName !== 'Sayt murojaati' ? centerName : 'Sayt murojaati',
    teacherId: '',
    teacherName: 'Blue sayti',
    parentPhone: extractedPhone,
    parentName: fullName,
    category: PUBLIC_INQUIRY_GROUP_TAG,
    urgency: 'normal',
    summary:
      centerName && centerName !== 'Sayt murojaati'
        ? `Saytdan murojaat: ${fullName} (${centerName})`
        : `Saytdan murojaat: ${fullName}`,
    details: reason,
    status: isResolved ? 'resolved' : 'open',
    createdAt: strVal(alert?.created_at || ''),
    resolvedAt: strVal(alert?.resolved_at || ''),
  };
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
  category: 'excellent' | 'good' | 'nazorat' | 'risk' | 'debtor' | 'frozen';
  label: string;
} {
  const debt = numVal(enrollment?.debt_amount_som, 0);
  const payStatus = strVal(enrollment?.payment_status).toLowerCase();
  const isRisk = boolVal(enrollment?.is_xavf_flagged, false);
  const isNazorat = boolVal(enrollment?.is_nazorat_flagged, false);
  const rating = numVal(enrollment?.rolling_rating_pct, 0);
  const tag = strVal(enrollment?.status_tag).toLowerCase();

  if (tag === 'frozen') {
    return { category: 'frozen', label: 'Muzlatilgan' };
  }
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
        'lesson_student_records?select=record_id,schedule_id,group_id,student_id,attendance,activity_grade_1_5,vocab_dictation_score_10,daily_composite_circle_score,attendance_reason,marked_at'
      ),
      sbOptionalGet(
        'student_parent_contacts?select=student_id,father_name,father_phone,mother_name,mother_phone,primary_parent_relation,parent_telegram'
      ),
      sbOptionalGet(
        'parent_call_logs?select=id,student_id,group_id,lesson_date,called_by,parent_phone,parent_name,outcome,note,created_at&order=created_at.desc&limit=300'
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
    attMap.set(`${strVal(sched.group_id)}:${strVal(r.student_id)}`, {
      ...r,
      attendance_status: r.attendance_status ?? r.attendance,
      teacher_comment: r.teacher_comment ?? r.attendance_reason,
    });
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
      calledPhone: strVal(c.parent_phone || c.called_phone),
      parentName: strVal(c.parent_name),
      outcome: strVal(c.outcome || c.call_outcome),
      excuseReason: strVal(c.excuse_reason || c.note),
      notes: strVal(c.note || c.notes),
      smsSent: boolVal(c.sms_sent, false),
      calledByName: strVal(userById.get(strVal(c.called_by || c.called_by_user_id))?.full_name || 'Reception'),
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

  const unexcusedCount = rows.filter((r) => r.status === 'absent').length;
  const counts = {
    all: rows.length,
    absent: unexcusedCount,
    unexcused: unexcusedCount,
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
  const publicInquiryParser = express.json({ limit: '32kb' });
  const publicInquiryLimiter = deps.publicInquiryRateLimiter || createPublicInquiryRateLimiter(5, 10 * 60 * 1000);

  // ============================================================================
  // 0. POST /api/public/inquiries (Public landing lead form -> Reception queue)
  // ============================================================================
  app.post('/api/public/inquiries', publicInquiryParser, async (req: Request, res: Response) => {
    try {
      const validated = validatePublicInquiryPayload(req.body);
      if (!validated.ok) {
        return res.status(400).json({ ok: false, error: validated.error });
      }

      // Silent accept if honeypot field was filled by a bot
      if (validated.data.honeypotTriggered) {
        return res.status(200).json({
          ok: true,
          message: "So'rovingiz qabul qilindi. Tez orada siz bilan bog'lanamiz.",
        });
      }

      const clientIp = strVal(req.ip || req.socket?.remoteAddress || 'unknown');
      const limitCheck = publicInquiryLimiter.check(clientIp);
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
        return res.status(429).json({
          ok: false,
          error: "Juda ko'p so'rov yuborildi. Iltimos, birozdan keyin qayta urinib ko'ring.",
        });
      }

      const { fullName, centerName, phone, note } = validated.data;
      const inquiryId = crypto.randomUUID();
      const today = getTashkentTimeMeta().tashkentDateIso;
      const reasonText = formatWebsiteInquiryReason({ phone, centerName, note });

      let receptionUsers: any[] = [];
      if (!deps.savePublicInquiry || !deps.notifyReceptionUsers) {
        const allUsers = await sbOptionalGet('users?select=user_id,role,is_active');
        receptionUsers = allUsers.filter(
          (u) => u.is_active !== false && isReceptionOrAdminRole(strVal(u.role))
        );
      }

      const primaryRecipientId =
        strVal(receptionUsers[0]?.user_id) && isUUID(strVal(receptionUsers[0]?.user_id))
          ? strVal(receptionUsers[0].user_id)
          : NIL_UUID;

      const alertRecord = {
        id: inquiryId,
        teacher_id: primaryRecipientId,
        group_id: PUBLIC_INQUIRY_GROUP_TAG,
        group_name: centerName || 'Sayt murojaati',
        student_id: null,
        student_name: fullName,
        attendance_status: 'absent',
        reason: reasonText,
        lesson_date: today,
        is_resolved: false,
      };

      if (deps.savePublicInquiry) {
        const saved = await deps.savePublicInquiry(alertRecord);
        if (!saved.ok) {
          return res.status(500).json({
            ok: false,
            error: saved.error || "So'rovni saqlashda xatolik yuz berdi. Qayta urinib ko'ring.",
          });
        }
      } else {
        const ins = await sbRest<any[]>('POST', 'reception_alerts', alertRecord, 'return=representation');
        if (!ins.ok) {
          const { httpStatus, message } = formatSupabaseError(
            ins,
            "So'rovni saqlashda xatolik yuz berdi"
          );
          return res.status(httpStatus).json({ ok: false, error: message });
        }
        // Also persist website inquiry cleanly into public.leads for the Leads Inbox
        const phoneNorm = normalizeStrictUzPhone(phone) || normalizeUzPhone(phone);
        await sbRest(
          'POST',
          'leads',
          {
            id: crypto.randomUUID(),
            branch_name: firstNonEmpty(centerName, 'Asosiy filial'),
            full_name: fullName,
            phone: phoneNorm || phone,
            phone_normalized: phoneNorm || digitsOnly(phone),
            source: 'website',
            source_detail: firstNonEmpty(centerName, 'Sayt formasi'),
            interested_course: firstNonEmpty(note, ''),
            stage: 'new',
          },
          'return=minimal'
        ).catch(() => {});
      }

      const notifTitle = 'Saytdan yangi murojaat';
      const notifBody = centerName
        ? `Saytdan yangi murojaat: ${fullName} (${phone}) · ${centerName}`
        : `Saytdan yangi murojaat: ${fullName} (${phone})`;

      if (deps.notifyReceptionUsers) {
        await deps.notifyReceptionUsers({
          title: notifTitle,
          body: notifBody,
          actionUrl: '/reception/tickets',
        });
      } else {
        await Promise.all(
          receptionUsers.map((u) =>
            notifyUserInApp({
              userId: strVal(u.user_id),
              groupId: null,
              type: PUBLIC_INQUIRY_GROUP_TAG,
              title: notifTitle,
              body: notifBody,
              actionUrl: '/reception/tickets',
            })
          )
        );
      }

      broadcastDataChanged('tickets', { action: 'public_inquiry', id: inquiryId });
      return res.status(201).json({
        ok: true,
        inquiryId,
        message: "So'rovingiz qabul qilindi. Tez orada siz bilan bog'lanamiz.",
      });
    } catch (err: any) {
      console.error('[POST /api/public/inquiries]:', err?.message || err);
      return res.status(500).json({
        ok: false,
        error: "So'rov yuborishda kutilmagan xatolik yuz berdi. Qayta urinib ko'ring.",
      });
    }
  });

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
        liveSessions,
        trials,
        lessonRecords,
        hwAssignments,
        hwSubmissions,
        parentContacts,
      ] = await Promise.all([
        loadReceptionAttendanceCalls(today, 'all'),
        sbOptionalGet('users?select=user_id,display_code,full_name,role,phone,is_active'),
        sbOptionalGet(
          'groups?select=group_id,group_code,direction,level,main_teacher_id,support_teacher_id,third_teacher_id,schedule_type,lesson_start_time,lesson_end_time,room_number,is_live_now,is_active,approval_status,current_unit_code'
        ),
        sbOptionalGet('group_enrollments?select=*'),
        sbOptionalGet('ceo_escalations?select=escalation_id,status,summary,urgency,created_at&order=created_at.desc&limit=50'),
        sbOptionalGet('support_slots?select=slot_id,status,slot_date,slot_time,student_id,support_teacher_name&order=slot_date.asc&limit=100'),
        sbOptionalGet('reception_alerts?select=id,is_resolved,lesson_date,student_name,group_name,attendance_status,reason&order=created_at.desc&limit=100'),
        sbOptionalGet('sms_delivery_logs?select=id,status,created_at&order=created_at.desc&limit=100'),
        sbOptionalGet('live_lesson_sessions?select=id,group_id,teacher_id,status,started_at&limit=100'),
        sbOptionalGet('trial_lessons?select=id,status,trial_date,contacted&limit=300'),
        sbOptionalGet('lesson_student_records?select=student_id,attendance,activity_grade_1_5,daily_composite_circle_score,marked_at&order=marked_at.desc&limit=1200'),
        sbOptionalGet('homework_assignments?select=id,group_id,title,due_at,created_at&order=created_at.desc&limit=120'),
        sbOptionalGet('homework_submissions?select=id,assignment_id,student_id,status,submitted_at&limit=1200'),
        sbOptionalGet('student_parent_contacts?select=student_id,father_name,father_phone,mother_name,mother_phone'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);
      const groupById = new Map<string, any>();
      for (const g of groups) groupById.set(strVal(g.group_id), g);
      const parentByStudent = new Map<string, any>();
      for (const p of parentContacts) parentByStudent.set(strVal(p.student_id), p);

      const activeStudents = users.filter(
        (u) => strVal(u.role).toLowerCase() === 'student' && u.is_active !== false
      );
      const activeTeachers = users.filter((u) => {
        const r = strVal(u.role).toLowerCase();
        return (r === 'main_teacher' || r === 'support_teacher') && u.is_active !== false;
      });
      const activeGroups = groups.filter(
        (g) => g.is_active !== false && strVal(g.approval_status || 'active').toLowerCase() === 'active'
      );
      const pendingGroupRequestsCount = groups.filter(
        (g) => strVal(g.approval_status || '').toLowerCase() === 'pending_approval'
      ).length;
      const recruitingGroupsCount = groups.filter(
        (g) => strVal(g.approval_status || '').toLowerCase() === 'recruiting'
      ).length;

      const activeLiveSessionGroupIds = new Set<string>();
      for (const s of liveSessions) {
        const st = strVal(s.status).toLowerCase();
        if (st === 'live' || st === 'active') {
          if (strVal(s.group_id)) activeLiveSessionGroupIds.add(strVal(s.group_id));
        }
      }

      const markedTotal =
        attendanceData.counts.present +
        attendanceData.counts.late +
        attendanceData.counts.excused +
        attendanceData.counts.absent;
      const presentOrLate = attendanceData.counts.present + attendanceData.counts.late;
      const attendancePct = computeRealAttendancePct(presentOrLate, markedTotal);

      const openComplaints = escalations.filter((e) => {
        const s = strVal(e.status).toLowerCase();
        return s === 'open' || s === 'in_review' || !s;
      });
      const openSupportSlots = supportSlots.filter((s) => {
        const st = strVal(s.status).toLowerCase();
        return st === 'booked' || st === 'scheduled' || st === 'pending';
      });
      const unresolvedAlerts = alerts.filter((a) => !boolVal(a.is_resolved, false));

      // Aggregate per-student attendance & homework records for real risk & HW KPIs
      const recordsByStudent = new Map<string, any[]>();
      for (const rec of lessonRecords) {
        const sid = strVal(rec.student_id);
        if (!sid) continue;
        const arr = recordsByStudent.get(sid) || [];
        arr.push(rec);
        recordsByStudent.set(sid, arr);
      }

      const recentAssignmentsByGroup = new Map<string, any[]>();
      for (const hw of hwAssignments) {
        const gid = strVal(hw.group_id);
        if (!gid) continue;
        const arr = recentAssignmentsByGroup.get(gid) || [];
        if (arr.length < 10) arr.push(hw);
        recentAssignmentsByGroup.set(gid, arr);
      }
      const submittedKeys = new Set<string>();
      for (const sub of hwSubmissions) {
        const st = strVal(sub.status).toLowerCase();
        if (st !== 'rejected' && st !== 'missing') {
          submittedKeys.add(`${strVal(sub.assignment_id)}:${strVal(sub.student_id)}`);
        }
      }

      const enrollmentCountByGroup = new Map<string, number>();
      let excellentCount = 0;
      let watchlistCount = 0;
      let riskStudentsCount = 0;
      let redListCount = 0;
      let debtorsCount = 0;
      let totalDebtUzs = 0;
      let hwDoneCount = 0;
      let hwNotDoneCount = 0;

      const churnRiskStudents: any[] = [];
      const homeworkMissingStudents: any[] = [];
      const redListStudents: any[] = [];

      for (const enr of enrollments) {
        const gid = strVal(enr.group_id);
        const sid = strVal(enr.student_id);
        enrollmentCountByGroup.set(gid, (enrollmentCountByGroup.get(gid) || 0) + 1);

        const stu = userById.get(sid);
        if (!stu || stu.is_active === false) continue;
        const grp = groupById.get(gid);
        const teacher = grp ? userById.get(strVal(grp.main_teacher_id)) : null;
        const parent = parentByStudent.get(sid) || {};
        const stuDisplayName = cleanName(stu.full_name, "O'quvchi");
        const teacherDisplayName = cleanName(teacher?.full_name, '—');

        const stuRecs = recordsByStudent.get(sid) || [];
        let consecutiveAbsences = 0;
        let absentCount = 0;
        let hwMissedStreak = 0;
        const scoreHistory: number[] = [];

        for (const r of stuRecs) {
          const att = strVal(r.attendance ?? r.attendance_status).toLowerCase();
          if (att === 'absent' || att === 'unexcused') {
            absentCount++;
          }
          const sc = numVal(r.activity_grade_1_5 ?? r.lesson_score, 0);
          if (sc > 0) scoreHistory.push(sc);
        }
        for (const r of stuRecs) {
          const att = strVal(r.attendance ?? r.attendance_status).toLowerCase();
          if (att === 'absent' || att === 'unexcused') consecutiveAbsences++;
          else break;
        }
        for (const r of stuRecs) {
          if (r.homework_done === false) hwMissedStreak++;
          else if (r.homework_done === true) break;
        }

        // Check formal homework assignments for this group
        const grpHws = recentAssignmentsByGroup.get(gid) || [];
        let studentHwDone = 0;
        let studentHwMissing = 0;
        for (const hw of grpHws) {
          const key = `${strVal(hw.id)}:${sid}`;
          if (submittedKeys.has(key)) {
            studentHwDone++;
            hwDoneCount++;
          } else {
            studentHwMissing++;
            hwNotDoneCount++;
          }
        }
        if (grpHws.length === 0 && stuRecs.length > 0) {
          for (const r of stuRecs.slice(0, 5)) {
            if (r.homework_done === true) {
              studentHwDone++;
              hwDoneCount++;
            } else if (r.homework_done === false) {
              studentHwMissing++;
              hwNotDoneCount++;
            }
          }
        }
        if (studentHwMissing > 0) {
          homeworkMissingStudents.push({
            studentId: sid,
            displayCode: strVal(stu.display_code || ''),
            studentName: stuDisplayName,
            groupId: gid,
            groupCode: strVal(grp?.group_code || ''),
            teacherName: teacherDisplayName,
            missingCount: studentHwMissing,
            doneCount: studentHwDone,
            parentPhone: firstNonEmpty(parent.father_phone, parent.mother_phone, stu.phone),
          });
        }

        const debt = Math.max(0, numVal(enr.debt_amount_som, 0));
        totalDebtUzs += debt;
        if (debt > 0) debtorsCount++;

        const isManualRedList = boolVal(enr.is_red_list, false);
        const isHwRedList = studentHwMissing > 0;
        const isRedList = isManualRedList || isHwRedList;
        if (isRedList) {
          redListCount++;
          const redReasons: string[] = [];
          if (studentHwMissing > 0) {
            redReasons.push(`Uyga vazifa topshirilmagan (${studentHwMissing} ta)`);
          }
          if (strVal(enr.red_list_reason)) {
            redReasons.push(strVal(enr.red_list_reason));
          } else if (isManualRedList && redReasons.length === 0) {
            redReasons.push('Red listga kiritilgan');
          }
          redListStudents.push({
            studentId: sid,
            displayCode: strVal(stu.display_code || ''),
            studentName: stuDisplayName,
            groupId: gid,
            groupCode: strVal(grp?.group_code || 'Guruhsiz'),
            teacherName: teacherDisplayName,
            missingHwCount: studentHwMissing,
            doneHwCount: studentHwDone,
            isManualRedList,
            reasons: redReasons,
            parentPhone: firstNonEmpty(parent.father_phone, parent.mother_phone, stu.phone),
          });
        }

        const ratingPct = numVal(enr.rolling_rating_pct, 0);
        const overviewHwTotal = studentHwDone + studentHwMissing;
        const overviewHwPct = overviewHwTotal > 0 ? Math.round((studentHwDone / overviewHwTotal) * 100) : 100;
        const riskEval = evaluateStudentRiskFlags({
          attendanceHistory: stuRecs.map((r) => ({
            lessonDate: strVal(r.lesson_date || r.marked_at || r.created_at).slice(0, 10),
            attendance: normalizeAttendanceForDB(r.attendance ?? r.attendance_status),
          })),
          todayDateIso: today,
          hwPct: overviewHwPct,
          hasHomeworkData: overviewHwTotal > 0,
          rating: ratingPct,
          isPaid: debt <= 0 && strVal(enr.payment_status).toLowerCase() !== 'debtor',
          isTrial: strVal(enr.status_tag).toLowerCase() === 'trial',
          paidUntilIso: strVal(enr.paid_until_date),
          manualXavf: boolVal(enr.is_xavf_flagged, false),
          manualNazorat: boolVal(enr.is_nazorat_flagged, false),
        });

        if (riskEval.isNazorat) watchlistCount++;
        if (riskEval.isXavf) {
          riskStudentsCount++;
          churnRiskStudents.push({
            studentId: sid,
            displayCode: strVal(stu.display_code || ''),
            studentName: stuDisplayName,
            groupId: gid,
            groupCode: strVal(grp?.group_code || 'Guruhsiz'),
            teacherName: teacherDisplayName,
            ratingPct,
            debtAmountUzs: debt,
            isRedList,
            isWatchlist: riskEval.isNazorat,
            xavfReasons: riskEval.xavfReasons,
            nazoratReasons: riskEval.nazoratReasons,
            riskExplanation: riskEval.riskExplanation,
            parentName: firstNonEmpty(parent.father_name, parent.mother_name, 'Ota-ona'),
            parentPhone: firstNonEmpty(parent.father_phone, parent.mother_phone, stu.phone),
          });
        } else if (ratingPct >= 85 && !isRedList && !riskEval.isNazorat && debt <= 0) {
          excellentCount++;
        }
      }

      const activeTrialsCount = trials.filter((t) => {
        const st = strVal(t.status).toLowerCase();
        return st !== 'enrolled' && st !== 'declined';
      }).length;
      const uncontactedTrialsCount = trials.filter((t) => {
        const st = strVal(t.status).toLowerCase();
        return !boolVal(t.contacted, false) && st !== 'enrolled' && st !== 'declined';
      }).length;

      const urgentCalls = attendanceData.allItems
        .filter((item) => item.status === 'absent' || item.needsCall)
        .slice(0, 10);

      const allMappedLessons = activeGroups.map((g) => {
        const gid = strVal(g.group_id);
        const mainT = userById.get(strVal(g.main_teacher_id));
        const suppT = userById.get(strVal(g.support_teacher_id));
        const thirdT = userById.get(strVal(g.third_teacher_id));
        const groupRows = attendanceData.allItems.filter((r) => r.groupId === gid);
        const markedInGroup = groupRows.filter((r) => r.status !== 'unmarked').length;
        const absentInGroup = groupRows.filter((r) => r.status === 'absent').length;
        const isLive = boolVal(g.is_live_now, false) || activeLiveSessionGroupIds.has(gid);
        return {
          groupId: gid,
          groupCode: strVal(g.group_code),
          level: strVal(g.level || g.direction || 'General'),
          teacherId: strVal(g.main_teacher_id),
          teacherName: strVal(mainT?.full_name || 'Belgilanmagan'),
          supportTeacherName: strVal(suppT?.full_name || ''),
          thirdTeacherName: strVal(thirdT?.full_name || ''),
          roomNumber: strVal(g.room_number || '—'),
          startTime: firstNonEmpty(g.lesson_start_time, '09:00'),
          endTime: firstNonEmpty(g.lesson_end_time, '10:30'),
          scheduleLabel: scheduleLabelUz(strVal(g.schedule_type)),
          currentUnitCode: strVal(g.current_unit_code || ''),
          isLiveNow: isLive,
          studentsCount: enrollmentCountByGroup.get(gid) || 0,
          attendanceMarked: markedInGroup > 0,
          absentCount: absentInGroup,
        };
      });

      const liveLessonsNow = allMappedLessons
        .filter((l) => l.isLiveNow)
        .sort((a, b) => a.startTime.localeCompare(b.startTime));

      const todayWeekday = getIsoWeekdayForDate(today);
      const todayScheduledLessons = allMappedLessons
        .filter((l) => {
          const g = activeGroups.find((ag) => strVal(ag.group_id) === l.groupId);
          return l.isLiveNow || resolveScheduleIsoDays(g?.schedule_type).includes(todayWeekday);
        })
        .sort((a, b) => {
          if (a.isLiveNow !== b.isLiveNow) return a.isLiveNow ? -1 : 1;
          return a.startTime.localeCompare(b.startTime);
        })
        .slice(0, 16);

      const hwTotal = hwDoneCount + hwNotDoneCount;
      const homeworkStats = {
        doneCount: hwDoneCount,
        notDoneCount: hwNotDoneCount,
        totalAssigned: hwTotal,
        completionPct: hwTotal > 0 ? Math.round((hwDoneCount / hwTotal) * 100) : null,
      };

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
          attendanceMarkedTotal: markedTotal,
          presentCount: attendanceData.counts.present || 0,
          lateCount: attendanceData.counts.late || 0,
          unmarkedCount: attendanceData.counts.unmarked || 0,
          unexcusedCount: attendanceData.counts.unexcused,
          needsCallCount: attendanceData.counts.needsCall,
          excusedCount: attendanceData.counts.excused,
          absentTodayCount: attendanceData.counts.absent + attendanceData.counts.excused,
          liveLessonsCount: liveLessonsNow.length,
          openTicketsCount: openComplaints.length + openSupportSlots.length,
          openComplaintsCount: openComplaints.length,
          openSupportCount: openSupportSlots.length,
          unresolvedAlertsCount: unresolvedAlerts.length,
          totalStudents: activeStudents.length,
          totalTeachers: activeTeachers.length,
          totalGroups: activeGroups.length,
          activeGroups: activeGroups.length,
          pendingGroupRequestsCount,
          recruitingGroupsCount,
          trialCount: activeTrialsCount,
          uncontactedTrialsCount,
          excellentCount,
          watchlistCount,
          riskStudentsCount,
          churnRiskCount: churnRiskStudents.length,
          redListCount,
          debtorsCount,
          totalDebtUzs,
          todaySmsCount,
        },
        homeworkStats,
        urgentCalls,
        churnRiskStudents: churnRiskStudents.slice(0, 12),
        redListStudents: redListStudents
          .sort((a, b) => (b.missingHwCount || 0) - (a.missingHwCount || 0))
          .slice(0, 20),
        homeworkMissingStudents: homeworkMissingStudents
          .sort((a, b) => b.missingCount - a.missingCount)
          .slice(0, 12),
        liveLessonsNow,
        liveLessons: liveLessonsNow,
        todayScheduledLessons,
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
            date: lessonDate,
            customMessage: excuseReason || notes,
          });
        smsResult = await sendSms({
          phone: calledPhone,
          message: msg,
          recipientUserId: studentId,
          smsType: 'absence_alert',
          createdBy: strVal(actor.uuid),
        });
      }

      const logId = crypto.randomUUID();
      const combinedNote = [excuseReason ? `Sabab: ${excuseReason}` : '', notes].filter(Boolean).join(' — ');
      const logIns = await sbRest<any[]>(
        'POST',
        'parent_call_logs',
        {
          id: logId,
          student_id: studentId,
          group_id: nullIfEmpty(groupId),
          lesson_date: lessonDate,
          called_by: nullIfEmpty(actor.uuid),
          parent_phone: calledPhone || '',
          parent_name: parentName,
          outcome: callOutcome,
          note: combinedNote,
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
              { attendance: dbStatus, attendance_reason: commentText },
              'return=minimal'
            ).catch(() => {});
          } else {
            await sbRest(
              'POST',
              'lesson_student_records',
              {
                schedule_id: scheduleId,
                group_id: groupId,
                student_id: studentId,
                attendance: dbStatus,
                attendance_reason: commentText,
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
          { is_xavf_flagged: true, status_tag: 'red_list' },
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
      const todayIso = getTashkentTimeMeta().tashkentDateIso;

      const [users, groups, enrollments, parents, lessonRecords, schedules, hwAssignments, hwSubmissions, payments, botSessions] =
        await Promise.all([
          sbOptionalGet('users?select=*&order=created_at.desc'),
          sbOptionalGet('groups?select=group_id,group_code,direction,level,main_teacher_id,support_teacher_id,monthly_price_som,is_active'),
          sbOptionalGet('group_enrollments?select=*'),
          sbOptionalGet('student_parent_contacts?select=*'),
          sbOptionalGet('lesson_student_records?select=student_id,schedule_id,attendance,activity_grade_1_5,marked_at&order=marked_at.desc&limit=2000'),
          sbOptionalGet('group_lesson_schedule?select=schedule_id,group_id,lesson_date&limit=1000'),
          sbOptionalGet('homework_assignments?select=id,group_id,created_at&order=created_at.desc&limit=200'),
          sbOptionalGet('homework_submissions?select=assignment_id,student_id,status&limit=2000'),
          sbOptionalGet('student_tuition_payments?select=student_id,paid_amount_som,paid_at,created_at,payment_status&order=paid_at.desc&limit=1000'),
          sbOptionalGet('telegram_bot_sessions?select=chat_id,linked_student_ids,active_student_id'),
        ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);
      const groupById = new Map<string, any>();
      for (const g of groups) groupById.set(strVal(g.group_id), g);
      const parentByStudent = new Map<string, any>();
      for (const p of parents) parentByStudent.set(strVal(p.student_id), p);
      const botChatByStudent = new Map<string, string>();
      for (const bs of Array.isArray(botSessions) ? botSessions : []) {
        const cid = strVal(bs?.chat_id);
        if (!cid) continue;
        if (bs.active_student_id && !botChatByStudent.has(strVal(bs.active_student_id))) {
          botChatByStudent.set(strVal(bs.active_student_id), cid);
        }
        for (const lsid of Array.isArray(bs.linked_student_ids) ? bs.linked_student_ids : []) {
          if (lsid && !botChatByStudent.has(strVal(lsid))) botChatByStudent.set(strVal(lsid), cid);
        }
      }

      const scheduleById = new Map<string, any>();
      const groupDatesMap = new Map<string, Set<string>>();
      for (const sch of schedules) {
        const sid = strVal(sch.schedule_id);
        const gid = strVal(sch.group_id);
        const dt = strVal(sch.lesson_date);
        scheduleById.set(sid, sch);
        if (gid && dt) {
          const set = groupDatesMap.get(gid) || new Set<string>();
          set.add(dt);
          groupDatesMap.set(gid, set);
        }
      }

      const recordsByStudent = new Map<string, any[]>();
      for (const rec of lessonRecords) {
        const sid = strVal(rec.student_id);
        if (!sid) continue;
        const arr = recordsByStudent.get(sid) || [];
        arr.push(rec);
        recordsByStudent.set(sid, arr);
      }

      const hwByGroup = new Map<string, any[]>();
      for (const hw of hwAssignments) {
        const gid = strVal(hw.group_id);
        if (!gid) continue;
        const arr = hwByGroup.get(gid) || [];
        arr.push(hw);
        hwByGroup.set(gid, arr);
      }

      const submittedSet = new Set<string>();
      for (const sub of hwSubmissions) {
        const st = strVal(sub.status).toLowerCase();
        if (st !== 'rejected' && st !== 'missing') {
          submittedSet.add(`${strVal(sub.assignment_id)}:${strVal(sub.student_id)}`);
        }
      }

      const lastPaidByStudent = new Map<string, string>();
      for (const pay of payments) {
        const sid = strVal(pay.student_id);
        if (!sid || lastPaidByStudent.has(sid)) continue;
        if (strVal(pay.payment_status).toLowerCase() !== 'refunded') {
          lastPaidByStudent.set(sid, firstNonEmpty(pay.paid_at, pay.created_at));
        }
      }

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
        const primaryGroupId = strVal(primaryEnr?.group_id || '');
        const primaryGroup = primaryEnr ? groupById.get(primaryGroupId) : null;
        const mainTeacher = primaryGroup ? userById.get(strVal(primaryGroup.main_teacher_id)) : null;
        const parent = parentByStudent.get(sid) || {};
        const statusInfo = isStudentActiveStatus(primaryEnr);

        const stuRecs = recordsByStudent.get(sid) || [];
        let totalLessonsAttended = 0;
        let firstAttendedAt = '';
        let consecutiveAbsences = 0;
        let absentCount = 0;
        let hwMissedStreak = 0;
        const scoreHistory: number[] = [];

        for (const r of stuRecs) {
          const att = strVal(r.attendance ?? r.attendance_status).toLowerCase();
          if (att === 'present' || att === 'late') {
            totalLessonsAttended++;
            const sch = scheduleById.get(strVal(r.schedule_id));
            const dt = firstNonEmpty(sch?.lesson_date, strVal(r.marked_at || r.created_at).slice(0, 10));
            if (dt && (!firstAttendedAt || dt < firstAttendedAt)) {
              firstAttendedAt = dt;
            }
          } else if (att === 'absent' || att === 'unexcused') {
            absentCount++;
          }
          const sc = numVal(r.activity_grade_1_5 ?? r.lesson_score, 0);
          if (sc > 0) scoreHistory.push(sc);
        }
        for (const r of stuRecs) {
          const att = strVal(r.attendance ?? r.attendance_status).toLowerCase();
          if (att === 'absent' || att === 'unexcused') consecutiveAbsences++;
          else break;
        }
        for (const r of stuRecs) {
          if (r.homework_done === false) hwMissedStreak++;
          else if (r.homework_done === true) break;
        }

        const grpHws = hwByGroup.get(primaryGroupId) || [];
        let homeworkDoneCount = 0;
        let homeworkTotalCount = grpHws.length;
        if (grpHws.length > 0) {
          for (const hw of grpHws) {
            if (submittedSet.has(`${strVal(hw.id)}:${sid}`)) homeworkDoneCount++;
          }
        } else {
          const hwRecs = stuRecs.filter((r) => typeof r.homework_done === 'boolean');
          homeworkTotalCount = hwRecs.length;
          homeworkDoneCount = hwRecs.filter((r) => r.homework_done === true).length;
        }
        const homeworkPct =
          homeworkTotalCount > 0 ? Math.round((homeworkDoneCount / homeworkTotalCount) * 100) : null;

        const debt = Math.max(0, numVal(primaryEnr?.debt_amount_som, 0));
        const ratingPct = numVal(primaryEnr?.rolling_rating_pct, 0);
        const isManualRedList = boolVal(primaryEnr?.is_red_list, false);
        const isHwMissing = homeworkTotalCount > 0 && homeworkDoneCount < homeworkTotalCount;
        const isRedList = isManualRedList || isHwMissing;
        const redListReason =
          strVal(primaryEnr?.red_list_reason || '') ||
          (isHwMissing ? `Uyga vazifa topshirilmagan (${homeworkTotalCount - homeworkDoneCount} ta)` : '');

        const riskEval = evaluateStudentRiskFlags({
          attendanceHistory: stuRecs.map((r) => {
            const sch = scheduleById.get(strVal(r.schedule_id));
            return {
              lessonDate: firstNonEmpty(sch?.lesson_date, strVal(r.marked_at || r.created_at).slice(0, 10)),
              attendance: normalizeAttendanceForDB(r.attendance ?? r.attendance_status),
            };
          }),
          todayDateIso: todayIso,
          hwPct: homeworkPct ?? 100,
          hasHomeworkData: homeworkTotalCount > 0,
          rating: ratingPct,
          isPaid: debt <= 0 && strVal(primaryEnr?.payment_status).toLowerCase() !== 'debtor',
          isTrial: strVal(primaryEnr?.status_tag).toLowerCase() === 'trial',
          paidUntilIso: strVal(primaryEnr?.paid_until_date),
          manualXavf: boolVal(primaryEnr?.is_xavf_flagged, false),
          manualNazorat: boolVal(primaryEnr?.is_nazorat_flagged, false),
        });

        const isChurnRisk = riskEval.isXavf;
        const isWatchlist = riskEval.isNazorat;
        const combinedRiskReasons = [...riskEval.xavfReasons, ...riskEval.nazoratReasons];
        const totalGroupLessons = (groupDatesMap.get(primaryGroupId)?.size) || stuRecs.length;

        let presentTotal = 0;
        let excusedTotal = 0;
        let unexcusedTotal = 0;
        for (const r of stuRecs) {
          const norm = normalizeAttendanceForDB(r.attendance ?? r.attendance_status);
          if (norm === 'present' || norm === 'late') presentTotal++;
          else if (norm === 'excused' || norm === 'excused_support') excusedTotal++;
          else if (norm === 'absent') unexcusedTotal++;
        }

        return {
          id: sid,
          displayCode: strVal(u.display_code || sid.slice(0, 8)),
          fullName: cleanName(u.full_name, "O'quvchi"),
          phone: strVal(u.phone).startsWith('no-phone:') ? '' : strVal(u.phone),
          branchName: strVal(u.branch_name || 'Asosiy filial'),
          isActive: u.is_active !== false,
          createdAt: strVal(u.created_at),
          joinedAt: firstNonEmpty(primaryEnr?.enrolled_at, u.created_at),
          firstAttendedAt,
          totalLessonsAttended,
          totalGroupLessons,
          presentCount: presentTotal,
          absentCount: excusedTotal + unexcusedTotal,
          excusedCount: excusedTotal,
          unexcusedCount: unexcusedTotal,
          description: firstNonEmpty(u.student_description, primaryEnr?.student_note),
          groupId: primaryGroupId,
          groupCode: strVal(primaryGroup?.group_code || 'Guruhsiz'),
          groupLevel: strVal(primaryGroup?.level || primaryGroup?.direction || ''),
          teacherId: strVal(primaryGroup?.main_teacher_id || ''),
          teacherName: cleanName(mainTeacher?.full_name, '—'),
          allGroupIds: studentEnrs.map((e) => strVal(e.group_id)),
          ratingPct,
          homeworkDoneCount,
          homeworkTotalCount,
          homeworkPct,
          isHwMissing,
          debtAmountSom: debt,
          debtAmountUzs: debt,
          paymentStatus: strVal(primaryEnr?.payment_status || (debt > 0 ? 'debtor' : 'paid')),
          paidUntilDate: strVal(primaryEnr?.paid_until_date || ''),
          lastPaidAt: lastPaidByStudent.get(sid) || '',
          weakTopic: strVal(primaryEnr?.main_weak_topic || ''),
          isManualRedList,
          isRedList,
          redListReason,
          isWatchlist,
          isChurnRisk,
          riskReasons: combinedRiskReasons,
          xavfReasons: riskEval.xavfReasons,
          nazoratReasons: riskEval.nazoratReasons,
          riskExplanation: riskEval.riskExplanation,
          isVerifiedStudent: Boolean(u.is_verified_student),
          verifiedBadgeReason: strVal(u.verified_badge_reason || ''),
          verifiedAt: strVal(u.verified_at || ''),
          enrollmentId: strVal(primaryEnr?.enrollment_id || ''),
          enrollmentStatus: strVal(primaryEnr?.status_tag || 'active'),
          pausedFrom: strVal(primaryEnr?.paused_from || ''),
          pausedUntil: strVal(primaryEnr?.paused_until || ''),
          pauseReason: strVal(primaryEnr?.pause_reason || ''),
          statusCategory:
            strVal(primaryEnr?.status_tag).toLowerCase() === 'frozen'
              ? 'frozen'
              : isRedList
                ? 'red_list'
                : isChurnRisk
                  ? 'risk'
                  : isWatchlist
                    ? 'nazorat'
                    : statusInfo.category,
          statusLabel:
            strVal(primaryEnr?.status_tag).toLowerCase() === 'frozen'
              ? 'Muzlatilgan'
              : isRedList
                ? 'Red list'
                : isChurnRisk
                  ? 'Ketish xavfi'
                  : isWatchlist
                    ? 'Nazoratda'
                    : statusInfo.label,
          parent: {
            fatherName: strVal(parent.father_name),
            fatherPhone: strVal(parent.father_phone),
            motherName: strVal(parent.mother_name),
            motherPhone: strVal(parent.mother_phone),
            primaryRelation: strVal(parent.primary_parent_relation || 'father'),
            telegram: strVal(parent.parent_telegram),
            telegramChatId: firstNonEmpty(parent.parent_telegram_chat_id, botChatByStudent.get(sid)),
          },
          parentTelegramLinked: Boolean(firstNonEmpty(parent.parent_telegram_chat_id, botChatByStudent.get(sid))),
        };
      });

      const counts = {
        all: items.length,
        excellent: items.filter((i) => i.ratingPct >= 85 && !i.isChurnRisk && !i.isRedList && i.debtAmountSom <= 0).length,
        nazorat: items.filter((i) => i.isWatchlist).length,
        risk: items.filter((i) => i.isChurnRisk).length,
        churn_risk: items.filter((i) => i.isChurnRisk).length,
        red_list: items.filter((i) => i.isRedList).length,
        hw_missing: items.filter((i) => i.isHwMissing).length,
        debtor: items.filter((i) => i.debtAmountSom > 0 || i.paymentStatus === 'debtor').length,
        tg_linked: items.filter((i) => i.parentTelegramLinked).length,
        tg_unlinked: items.filter((i) => !i.parentTelegramLinked).length,
      };

      const filtered = items.filter((item) => {
        if (groupFilter && !item.allGroupIds.includes(groupFilter)) return false;
        if (statusFilter === 'excellent' && !(item.ratingPct >= 85 && !item.isChurnRisk && !item.isRedList && item.debtAmountSom <= 0)) return false;
        if (statusFilter === 'nazorat' && !item.isWatchlist) return false;
        if ((statusFilter === 'risk' || statusFilter === 'churn_risk') && !item.isChurnRisk) return false;
        if (statusFilter === 'red_list' && !item.isRedList) return false;
        if (statusFilter === 'hw_missing' && !item.isHwMissing) return false;
        if (statusFilter === 'debtor' && item.debtAmountSom <= 0 && item.paymentStatus !== 'debtor') return false;
        if (statusFilter === 'tg_linked' && !item.parentTelegramLinked) return false;
        if (statusFilter === 'tg_unlinked' && item.parentTelegramLinked) return false;
        if (q) {
          const hay = [
            item.displayCode,
            item.fullName,
            item.phone,
            item.groupCode,
            item.teacherName,
            item.description,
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
      const fullName = cleanName(firstNonEmpty(body.fullName, body.name));
      if (fullName.length < 2) {
        return res.status(400).json({ ok: false, field: 'fullName', error: "O'quvchining to'liq ismini kiriting." });
      }

      const rawStudentPhone = strVal(body.phone || body.studentPhone);
      if (rawStudentPhone && !isValidStrictUzPhone(rawStudentPhone)) {
        return res.status(400).json({
          ok: false,
          field: 'phone',
          error: "Telefon raqami +998 bilan boshlanib, 9 ta raqamdan iborat bo'lishi kerak.",
        });
      }
      const normalizedStudentPhone = rawStudentPhone ? normalizeStrictUzPhone(rawStudentPhone) : '';

      const fatherName = strVal(body.fatherName || body.parentName);
      const rawFatherPhone = strVal(body.fatherPhone || body.parentPhone);
      if (rawFatherPhone && !isValidStrictUzPhone(rawFatherPhone)) {
        return res.status(400).json({
          ok: false,
          field: 'fatherPhone',
          error: "Ota telefon raqami +998 va 9 ta raqamdan iborat bo'lishi kerak.",
        });
      }
      const fatherPhone = rawFatherPhone ? normalizeStrictUzPhone(rawFatherPhone) : '';

      const motherName = strVal(body.motherName);
      const rawMotherPhone = strVal(body.motherPhone);
      if (rawMotherPhone && !isValidStrictUzPhone(rawMotherPhone)) {
        return res.status(400).json({
          ok: false,
          field: 'motherPhone',
          error: "Ona telefon raqami +998 va 9 ta raqamdan iborat bo'lishi kerak.",
        });
      }
      const motherPhone = rawMotherPhone ? normalizeStrictUzPhone(rawMotherPhone) : '';
      const parentTelegram = strVal(body.parentTelegram || body.telegram);
      const groupId = strVal(body.groupId);
      const branchName = firstNonEmpty(body.branchName, actor.branch, 'Asosiy filial');
      const sendSmsFlag = body.sendSms !== false;
      const customPassword = strVal(body.password);

      if (customPassword) {
        const pwdCheck = validatePasswordStandard(customPassword);
        if (!pwdCheck.valid) {
          return res.status(400).json({ ok: false, field: 'password', error: pwdCheck.error });
        }
      }

      // Check group approval status & max capacity before creating/enrolling
      if (groupId && isUUID(groupId)) {
        const [grpCheckRows, grpEnrRows] = await Promise.all([
          sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,group_code,max_students,approval_status&limit=1`),
          sbOptionalGet(`group_enrollments?group_id=eq.${encodeURIComponent(groupId)}&select=student_id`),
        ]);
        const targetGrp = grpCheckRows[0];
        if (targetGrp) {
          const gApp = strVal(targetGrp.approval_status || 'active').toLowerCase();
          if (gApp === 'pending_approval' || gApp === 'rejected') {
            return res.status(400).json({
              ok: false,
              field: 'groupId',
              error: `${strVal(targetGrp.group_code)} guruhi hali tasdiqlanmagan. Avval guruh so'rovini tasdiqlang.`,
            });
          }
          const maxStudents = Math.max(1, numVal(targetGrp.max_students, 15));
          if (grpEnrRows.length >= maxStudents) {
            return res.status(400).json({
              ok: false,
              field: 'groupId',
              error: `${strVal(targetGrp.group_code)} guruhi to'lgan (maksimal ${maxStudents} nafar o'quvchi).`,
            });
          }
        }
      }

      const studentCode = await nextCodeForRole('student');
      const plainPassword = customPassword || generateStrongTempPassword(8);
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
          `groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,group_code,main_teacher_id,monthly_price_som,approval_status,min_students_to_launch&limit=1`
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

          if (strVal(grp.approval_status || '').toLowerCase() === 'recruiting') {
            const enrAll = await sbOptionalGet(`group_enrollments?group_id=eq.${encodeURIComponent(groupId)}&select=student_id`);
            const minNeed = Math.max(1, numVal(grp.min_students_to_launch, 4));
            if (enrAll.length === minNeed) {
              const staffRows = await sbOptionalGet('users?select=user_id,role,is_active');
              for (const su of staffRows) {
                if (su.is_active === false || !isReceptionOrAdminRole(strVal(su.role))) continue;
                await notifyUserInApp({
                  userId: strVal(su.user_id),
                  groupId,
                  type: 'group_ready_to_launch',
                  title: `Guruh ishga tushirishga tayyor: ${groupCode}`,
                  body: `${enrAll.length} / ${minNeed} nafar o'quvchi yig'ildi! Endi guruhni ishga tushirishingiz mumkin.`,
                  actionUrl: '/reception/groups?tab=recruiting',
                });
              }
            }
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
        const smsText = buildSmsTemplate('credentials', {
          displayCode: studentCode,
          tempPassword: plainPassword,
          studentName: fullName,
          groupCode,
        });
        const smsRes = await sendSms({
          phone,
          message: smsText,
          recipientUserId: studentId,
          smsType: 'credentials',
          createdBy: strVal(actor.uuid),
        });
        smsDeliveries.push(smsRes);
      }

      broadcastReceptionChange('students');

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
        const cleaned = cleanName(firstNonEmpty(body.fullName, body.name));
        if (cleaned.length < 2) {
          return res.status(400).json({ ok: false, field: 'fullName', error: "To'liq ism kamida 2 ta harf bo'lishi kerak." });
        }
        userPatch.full_name = cleaned;
      }
      if (body.phone !== undefined) {
        const rawP = strVal(body.phone);
        if (rawP && !isValidStrictUzPhone(rawP)) {
          return res.status(400).json({
            ok: false,
            field: 'phone',
            error: "Telefon raqami +998 bilan boshlanib, 9 ta raqamdan iborat bo'lishi kerak.",
          });
        }
        userPatch.phone = rawP ? normalizeStrictUzPhone(rawP) : '';
      }
      if (body.isActive !== undefined) {
        userPatch.is_active = Boolean(body.isActive);
      }
      if (body.branchName !== undefined) {
        userPatch.branch_name = strVal(body.branchName);
      }
      if (body.description !== undefined || body.studentDescription !== undefined) {
        userPatch.student_description = strVal(body.description ?? body.studentDescription);
      }

      if (Object.keys(userPatch).length > 0) {
        let upd = await sbRest(
          'PATCH',
          `users?user_id=eq.${encodeURIComponent(studentId)}`,
          userPatch,
          'return=minimal'
        );
        if (!upd.ok && userPatch.student_description !== undefined && isMissingColumnErr(upd.errorText)) {
          const { student_description: _ignored, ...restPatch } = userPatch;
          if (Object.keys(restPatch).length > 0) {
            upd = await sbRest(
              'PATCH',
              `users?user_id=eq.${encodeURIComponent(studentId)}`,
              restPatch,
              'return=minimal'
            );
          } else {
            upd = { ok: true, status: 200, data: null, errorText: '' };
          }
        }
        if (!upd.ok) {
          const { httpStatus, message } = formatSupabaseError(upd, "O'quvchi ma'lumotlarini yangilab bo'lmadi");
          return res.status(httpStatus).json({ ok: false, error: message });
        }
      }

      // Update enrollment-level flags (red list, description note, watchlist/risk)
      const enrPatch: Record<string, any> = {};
      if (body.description !== undefined || body.studentDescription !== undefined) {
        enrPatch.student_note = strVal(body.description ?? body.studentDescription);
      }
      if (body.isRedList !== undefined) {
        enrPatch.is_red_list = Boolean(body.isRedList);
      }
      if (body.redListReason !== undefined) {
        enrPatch.red_list_reason = strVal(body.redListReason);
      }
      if (body.isWatchlist !== undefined) {
        enrPatch.is_nazorat_flagged = Boolean(body.isWatchlist);
      }
      if (body.isRisk !== undefined || body.isChurnRisk !== undefined) {
        enrPatch.is_xavf_flagged = Boolean(body.isRisk ?? body.isChurnRisk);
      }
      if (Object.keys(enrPatch).length > 0) {
        const enrUpd = await sbRest(
          'PATCH',
          `group_enrollments?student_id=eq.${encodeURIComponent(studentId)}`,
          enrPatch,
          'return=minimal'
        );
        if (!enrUpd.ok && isMissingColumnErr(enrUpd.errorText)) {
          const fallbackEnrPatch: Record<string, any> = {};
          if (enrPatch.is_nazorat_flagged !== undefined) fallbackEnrPatch.is_nazorat_flagged = enrPatch.is_nazorat_flagged;
          if (enrPatch.is_xavf_flagged !== undefined) fallbackEnrPatch.is_xavf_flagged = enrPatch.is_xavf_flagged;
          if (Object.keys(fallbackEnrPatch).length > 0) {
            await sbRest(
              'PATCH',
              `group_enrollments?student_id=eq.${encodeURIComponent(studentId)}`,
              fallbackEnrPatch,
              'return=minimal'
            ).catch(() => {});
          }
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

      broadcastReceptionChange('students');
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

      const [studentRows, toGrpRows, fromGrpRows, toEnrRows] = await Promise.all([
        sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=user_id,full_name&limit=1`),
        sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(toGroupId)}&select=group_id,group_code,main_teacher_id,max_students,approval_status,min_students_to_launch&limit=1`),
        fromGroupId
          ? sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(fromGroupId)}&select=group_id,group_code,main_teacher_id&limit=1`)
          : Promise.resolve([]),
        sbOptionalGet(`group_enrollments?group_id=eq.${encodeURIComponent(toGroupId)}&select=student_id`),
      ]);

      const student = studentRows[0];
      const toGroup = toGrpRows[0];
      const fromGroup = fromGrpRows[0] || null;
      if (!student || !toGroup) {
        return res.status(404).json({ ok: false, error: "O'quvchi yoki yangi guruh topilmadi." });
      }
      const toAppStatus = strVal(toGroup.approval_status || 'active').toLowerCase();
      if (toAppStatus === 'pending_approval' || toAppStatus === 'rejected') {
        return res.status(400).json({
          ok: false,
          error: `${strVal(toGroup.group_code)} guruhi hali tasdiqlanmagan. Avval guruh so'rovini tasdiqlang.`,
        });
      }
      const toMax = Math.max(1, numVal(toGroup.max_students, 15));
      const alreadyInTo = toEnrRows.some((e: any) => strVal(e.student_id) === studentId);
      if (!alreadyInTo && toEnrRows.length >= toMax) {
        return res.status(400).json({
          ok: false,
          error: `${strVal(toGroup.group_code)} guruhi to'lgan (maksimal ${toMax} nafar o'quvchi).`,
        });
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
          transferred_by: nullIfEmpty(actor.uuid),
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
      if (toAppStatus === 'recruiting' && !alreadyInTo) {
        const newCount = toEnrRows.length + 1;
        const minNeed = Math.max(1, numVal(toGroup.min_students_to_launch, 4));
        if (newCount === minNeed) {
          const staffRows = await sbOptionalGet('users?select=user_id,role,is_active');
          for (const su of staffRows) {
            if (su.is_active === false || !isReceptionOrAdminRole(strVal(su.role))) continue;
            await notifyUserInApp({
              userId: strVal(su.user_id),
              groupId: toGroupId,
              type: 'group_ready_to_launch',
              title: `Guruh ishga tushirishga tayyor: ${strVal(toGroup.group_code)}`,
              body: `${newCount} / ${minNeed} nafar o'quvchi yig'ildi! Endi guruhni ishga tushirishingiz mumkin.`,
              actionUrl: '/reception/groups?tab=recruiting',
            });
          }
        }
      }

      broadcastReceptionChange('students');
      broadcastReceptionChange('groups');

      return res.json({
        ok: true,
        message: `${cleanName(studentName)} ${strVal(toGroup.group_code)} guruhiga o'tkazildi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/students/:id/transfer]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruhga o'tkazishda xatolik yuz berdi." });
    }
  });

  // ============================================================================
  // 8. POST /api/reception/users/:id/resend-credentials & /reset-password
  //    Supports custom password (min 6 chars) or generated strong password,
  //    and dispatches honestly via SMS gateway and/or configured Telegram Bot.
  // ============================================================================
  const handleResetUserPassword = async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const targetUserId = strVal(req.params.id);
      const uRows = await sbOptionalGet(
        `users?user_id=eq.${encodeURIComponent(targetUserId)}&select=user_id,display_code,full_name,role,phone,telegram_chat_id&limit=1`
      );
      const target = uRows[0];
      if (!target) {
        return res.status(404).json({ ok: false, error: 'Foydalanuvchi topilmadi.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rawCustomPassword = strVal(body.customPassword ?? body.newPassword ?? body.password);
      let newPassword = '';
      if (rawCustomPassword) {
        if (rawCustomPassword.length < 6) {
          return res.status(400).json({
            ok: false,
            error: "Yangi parol kamida 6 ta belgidan iborat bo'lishi kerak.",
          });
        }
        if (rawCustomPassword.length > 72) {
          return res.status(400).json({
            ok: false,
            error: "Parol 72 ta belgidan oshmasligi kerak.",
          });
        }
        newPassword = rawCustomPassword;
      } else {
        newPassword = generateStrongTempPassword(8);
      }

      const passwordHash = await hashPasswordBcrypt(newPassword);
      const upd = await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(targetUserId)}`,
        { password_hash: passwordHash, updated_at: new Date().toISOString() },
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
      const smsText = buildSmsTemplate('password_reset', {
        displayCode: strVal(target.display_code),
        tempPassword: newPassword,
      });

      const sendVia = strVal(body.channel || 'both').toLowerCase();
      let smsResult: any = null;
      if (phone && (sendVia === 'sms' || sendVia === 'both')) {
        smsResult = await sendSms({
          phone,
          message: smsText,
          recipientUserId: targetUserId,
          smsType: 'password_reset',
          createdBy: strVal(actor.uuid),
        });
      }

      let telegramResult: { ok: boolean; status: string; messageId?: number; error?: string } = {
        ok: false,
        status: 'skipped',
      };
      if (sendVia === 'telegram' || sendVia === 'both') {
        const targetChatId = strVal(body.telegramChatId || target.telegram_chat_id);
        const tgChannels = await sbOptionalGet(
          `lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=access_token,chat_id&order=updated_at.desc&limit=1`
        );
        const botToken = strVal(tgChannels[0]?.access_token);
        if (!botToken) {
          telegramResult = { ok: false, status: 'not_configured', error: 'Telegram Bot ulanmagan.' };
        } else if (!targetChatId) {
          telegramResult = { ok: false, status: 'missing_chat_id', error: 'Foydalanuvchi Telegram Chat ID ulanmagan.' };
        } else {
          const tgText = `🔐 Blue Platforma — Yangi parol\n👤 ${strVal(target.full_name)}\n🆔 ID: ${strVal(target.display_code)}\n🔑 Yangi parol: ${newPassword}`;
          telegramResult = await sendTelegramBotMessage({
            botToken,
            chatId: targetChatId,
            text: tgText,
          });
        }
      }

      const smsDelivered = Boolean(smsResult && smsResult.ok && smsResult.provider !== 'console' && smsResult.status !== 'simulated_queued');
      const tgDelivered = Boolean(telegramResult.ok);

      let honestMessage = 'Yangi parol saqlandi.';
      if (smsDelivered && tgDelivered) {
        honestMessage = `Yangi parol saqlandi va SMS (${phone}) hamda Telegram orqali yuborildi.`;
      } else if (smsDelivered) {
        honestMessage = `Yangi parol saqlandi va ${phone} raqamiga SMS yuborildi.`;
      } else if (tgDelivered) {
        honestMessage = `Yangi parol saqlandi va Telegram bot orqali yuborildi.`;
      } else {
        honestMessage = `Yangi parol saqlandi, lekin tashqi xabar (SMS/Telegram) yuborilmadi — provayder yoki chat ID ulanmagan. Parolni foydalanuvchiga qo'lda yetkazing.`;
      }

      broadcastDataChanged('profile', { action: 'password_reset', userId: targetUserId });

      return res.json({
        ok: true,
        credentials: {
          displayCode: strVal(target.display_code),
          password: newPassword,
          loginPath: role === 'student' ? '/login/student' : '/login/staff',
        },
        sms: smsResult
          ? { ...smsResult, deliveredLive: smsDelivered }
          : { ok: false, deliveredLive: false, status: phone ? 'skipped' : 'no_phone' },
        telegram: { ...telegramResult, deliveredLive: tgDelivered },
        message: honestMessage,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/users/:id/reset-password]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Parolni qayta yuborishda xatolik." });
    }
  };
  app.post('/api/reception/users/:id/resend-credentials', jsonParser, handleResetUserPassword);
  app.post('/api/reception/users/:id/reset-password', jsonParser, handleResetUserPassword);

  // ============================================================================
  // 9. GET / POST / PATCH /api/reception/teachers
  // ============================================================================
  app.get('/api/reception/teachers', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const [users, groups, enrollments, escalations, supportSlots, unitProgressRows, libraryBooks, lessonRecords, schedules] =
        await Promise.all([
          sbOptionalGet('users?select=*&order=created_at.asc'),
          sbOptionalGet('groups?select=*'),
          sbOptionalGet('group_enrollments?select=*'),
          sbOptionalGet('ceo_escalations?select=escalation_id,reported_by_user_id,group_id,status'),
          sbOptionalGet('support_slots?select=slot_id,support_teacher_id,status'),
          sbOptionalGet('group_unit_progress?select=*&order=updated_at.desc&limit=400'),
          sbOptionalGet('library_books?select=id,group_id,title,total_units,is_center_book&limit=400'),
          sbOptionalGet('lesson_student_records?select=student_id,schedule_id,attendance,activity_grade_1_5&limit=2000'),
          sbOptionalGet('group_lesson_schedule?select=schedule_id,group_id&limit=1000'),
        ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);

      const scheduleGroupMap = new Map<string, string>();
      for (const s of schedules) scheduleGroupMap.set(strVal(s.schedule_id), strVal(s.group_id));

      const progressByGroupKey = new Map<string, any>();
      for (const p of unitProgressRows) {
        const key = strVal(p.group_id);
        if (key && !progressByGroupKey.has(key)) progressByGroupKey.set(key, p);
      }

      const booksByGroupKey = new Map<string, any[]>();
      for (const b of libraryBooks) {
        const key = strVal(b.group_id);
        if (!key) continue;
        const arr = booksByGroupKey.get(key) || [];
        arr.push(b);
        booksByGroupKey.set(key, arr);
      }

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
        const ratings: number[] = [];

        const studentsDetail = teacherEnrollments.map((e) => {
          const sid = strVal(e.student_id);
          studentIds.add(sid);
          const rating = numVal(e.rolling_rating_pct, 0);
          if (rating > 0) ratings.push(rating);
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

        let attPresent = 0;
        let attTotal = 0;
        for (const rec of lessonRecords) {
          const gid = scheduleGroupMap.get(strVal(rec.schedule_id)) || '';
          if (!gid || !groupIdSet.has(gid)) continue;
          const att = strVal(rec.attendance ?? rec.attendance_status).toLowerCase();
          if (att === 'present' || att === 'late') {
            attPresent++;
            attTotal++;
          } else if (att === 'absent' || att === 'excused' || att === 'unexcused') {
            attTotal++;
          }
        }

        const complaintsCount = escalations.filter(
          (e) => groupIdSet.has(strVal(e.group_id)) || strVal(e.reported_by_user_id) === tid
        ).length;
        const completedSupportCount = supportSlots.filter(
          (s) => strVal(s.support_teacher_id) === tid && strVal(s.status).toLowerCase() === 'completed'
        ).length;

        const disciplinePct = computeTeacherDisciplinePct({
          ratings,
          attendancePresent: attPresent,
          attendanceTotal: attTotal,
        });

        const rawShare = t.base_salary_share_pct;
        const salarySharePct =
          rawShare !== null && rawShare !== undefined && rawShare !== '' && Number.isFinite(Number(rawShare))
            ? Number(rawShare)
            : 50;

        return {
          id: tid,
          displayCode: strVal(t.display_code || tid.slice(0, 8)),
          fullName: cleanName(t.full_name, "O'qituvchi"),
          role,
          roleLabel: role === 'support_teacher' ? 'Support ustoz' : 'Asosiy ustoz',
          phone: strVal(t.phone),
          email: strVal(t.email),
          branchName: strVal(t.branch_name || 'Asosiy filial'),
          isActive: t.is_active !== false,
          salarySharePct,
          payoutCardNumber: strVal(t.payout_card_number || ''),
          groupsCount: teacherGroups.length,
          studentsCount: studentIds.size,
          strongStudentsCount: strongCount,
          riskStudentsCount: riskCount,
          disciplinePct,
          complaintsCount,
          completedSupportCount,
          isLiveNow: teacherGroups.some((g) => boolVal(g.is_live_now, false)),
          groups: teacherGroups.map((g) => {
            const gid = strVal(g.group_id);
            const gCode = strVal(g.group_code);
            const prog = progressByGroupKey.get(gid) || progressByGroupKey.get(gCode) || null;
            const grpBooks = booksByGroupKey.get(gid) || booksByGroupKey.get(gCode) || [];
            const currentBookTitle = firstNonEmpty(prog?.book_title, grpBooks[0]?.title);
            const currentUnitCode = firstNonEmpty(
              g.current_unit_code,
              prog?.current_unit ? `Unit ${prog.current_unit}` : ''
            );
            const grpStuCount = teacherEnrollments.filter((e) => strVal(e.group_id) === gid).length;
            return {
              id: gid,
              groupCode: gCode,
              level: strVal(g.level || g.direction || ''),
              scheduleLabel: scheduleLabelUz(strVal(g.schedule_type)),
              startTime: firstNonEmpty(g.lesson_start_time, '09:00'),
              endTime: firstNonEmpty(g.lesson_end_time, '10:30'),
              roomNumber: strVal(g.room_number || '—'),
              isLiveNow: boolVal(g.is_live_now, false),
              studentsCount: grpStuCount,
              maxStudents: Math.max(1, numVal(g.max_students, 15)),
              currentBookTitle,
              currentUnitCode,
            };
          }),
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
      const fullName = cleanName(firstNonEmpty(body.fullName, body.name));
      const rawPhone = strVal(body.phone);
      const rawRole = strVal(body.role || 'main_teacher').toLowerCase();
      const dbRole = rawRole === 'support_teacher' || rawRole === 'support' ? 'support_teacher' : 'main_teacher';
      const branchName = firstNonEmpty(body.branchName, actor.branch, 'Asosiy filial');
      const email = strVal(body.email).toLowerCase();
      const sendSmsFlag = body.sendSms !== false;
      const sharePctRaw = Number(body.salarySharePct ?? body.sharePct ?? 50);
      const salarySharePct = Number.isFinite(sharePctRaw) ? Math.max(0, Math.min(100, Math.round(sharePctRaw))) : 50;
      const customPassword = strVal(body.password);

      if (fullName.length < 2) {
        return res.status(400).json({ ok: false, field: 'fullName', error: "Ustozning to'liq ismini kiriting." });
      }
      if (!isValidStrictUzPhone(rawPhone)) {
        return res.status(400).json({
          ok: false,
          field: 'phone',
          error: "Telefon raqami +998 bilan boshlanib, 9 ta raqamdan iborat bo'lishi kerak.",
        });
      }
      if (customPassword) {
        const pwdCheck = validatePasswordStandard(customPassword);
        if (!pwdCheck.valid) {
          return res.status(400).json({ ok: false, field: 'password', error: pwdCheck.error });
        }
      }
      const phone = normalizeStrictUzPhone(rawPhone);

      const displayCode = await nextCodeForRole(dbRole);
      const plainPassword = customPassword || generateStrongTempPassword(8);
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
        base_salary_share_pct: salarySharePct,
        is_active: true,
        ui_theme_mode: 'light',
        ui_language: 'uz',
      };
      if (email) payload.email = email;

      let ins = await sbRest<any[]>('POST', 'users', payload, 'return=representation');
      if (!ins.ok && isMissingColumnErr(ins.errorText)) {
        const { base_salary_share_pct: _ign, ...rest } = payload;
        ins = await sbRest<any[]>('POST', 'users', rest, 'return=representation');
      }
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Ustoz kabinetini yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      let smsResult: any = null;
      if (sendSmsFlag && phone) {
        const smsText = buildSmsTemplate('credentials', {
          displayCode,
          tempPassword: plainPassword,
          studentName: fullName,
        });
        smsResult = await sendSms({
          phone,
          message: smsText,
          recipientUserId: teacherId,
          smsType: 'credentials',
          createdBy: strVal(actor.uuid),
        });
      }

      broadcastReceptionChange('teachers');
      return res.json({
        ok: true,
        teacher: {
          id: teacherId,
          displayCode,
          fullName,
          role: dbRole,
          phone,
          branchName,
          salarySharePct,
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
      if (!teacherId) return res.status(400).json({ ok: false, error: 'Ustoz ID kerak.' });

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch: Record<string, any> = {};
      if (body.fullName !== undefined || body.name !== undefined) {
        const cleaned = cleanName(firstNonEmpty(body.fullName, body.name));
        if (cleaned.length < 2) {
          return res.status(400).json({ ok: false, field: 'fullName', error: "Ism kamida 2 ta belgidan iborat bo'lishi kerak." });
        }
        patch.full_name = cleaned;
      }
      if (body.phone !== undefined) {
        const rawP = strVal(body.phone);
        if (rawP && !isValidStrictUzPhone(rawP)) {
          return res.status(400).json({
            ok: false,
            field: 'phone',
            error: "Telefon raqami +998 bilan boshlanib, 9 ta raqamdan iborat bo'lishi kerak.",
          });
        }
        if (rawP) patch.phone = normalizeStrictUzPhone(rawP);
      }
      if (body.role !== undefined) {
        const r = strVal(body.role).toLowerCase();
        if (r === 'main_teacher' || r === 'support_teacher') patch.role = r;
      }
      if (body.branchName !== undefined) patch.branch_name = strVal(body.branchName);
      if (body.isActive !== undefined) patch.is_active = Boolean(body.isActive);
      if (body.payoutCardNumber !== undefined) {
        patch.payout_card_number = strVal(body.payoutCardNumber).replace(/\s+/g, '');
      }
      if (body.salarySharePct !== undefined || body.sharePct !== undefined) {
        const n = Number(body.salarySharePct ?? body.sharePct);
        if (!Number.isFinite(n) || n < 0 || n > 100) {
          return res.status(400).json({ ok: false, field: 'salarySharePct', error: "Ulush foizi 0 dan 100 gacha bo'lishi kerak." });
        }
        patch.base_salary_share_pct = Math.round(n);
      }

      if (Object.keys(patch).length === 0) {
        return res.json({ ok: true, message: "O'zgartirish kiritilmadi." });
      }

      let upd = await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(teacherId)}`,
        patch,
        'return=minimal'
      );
      if (!upd.ok && isMissingColumnErr(upd.errorText)) {
        const safePatch = { ...patch };
        if (String(upd.errorText).includes('payout_card_number')) delete safePatch.payout_card_number;
        if (String(upd.errorText).includes('base_salary_share_pct')) delete safePatch.base_salary_share_pct;
        if (Object.keys(safePatch).length > 0) {
          upd = await sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(teacherId)}`, safePatch, 'return=minimal');
        }
      }
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Ustoz ma'lumotlarini yangilab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastReceptionChange('teachers');
      return res.json({ ok: true, message: "Ustoz ma'lumotlari yangilandi." });
    } catch (err: any) {
      console.error('[PATCH /api/reception/teachers/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Ustozni yangilashda xatolik." });
    }
  });

  app.patch('/api/reception/teachers/:id/share', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const teacherId = strVal(req.params.id);
      const rawShare = Number(req.body?.sharePct ?? req.body?.salarySharePct);
      if (!teacherId || !Number.isFinite(rawShare) || rawShare < 0 || rawShare > 100) {
        return res.status(400).json({ ok: false, error: "Ulush foizi 0 dan 100 gacha bo'lishi kerak." });
      }

      const upd = await sbRest(
        'PATCH',
        `users?user_id=eq.${encodeURIComponent(teacherId)}`,
        { base_salary_share_pct: Math.round(rawShare) },
        'return=minimal'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Ulush foizini saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastReceptionChange('teachers');
      return res.json({
        ok: true,
        sharePct: Math.round(rawShare),
        message: `Ustoz ulushi ${Math.round(rawShare)}% qilib saqlandi.`,
      });
    } catch (err: any) {
      console.error('[PATCH /api/reception/teachers/:id/share]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Ulush foizini yangilashda xatolik." });
    }
  });

  // ============================================================================
  // 10. GET / POST / PATCH /api/reception/groups + Students + Curriculum
  // ============================================================================
  app.get('/api/reception/groups', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const [groups, users, enrollments, unitProgressRows, libraryBooks, liveSessions] = await Promise.all([
        sbOptionalGet('groups?select=*&order=created_at.desc'),
        sbOptionalGet('users?select=user_id,full_name,display_code,role,phone,is_active'),
        sbOptionalGet('group_enrollments?select=*'),
        sbOptionalGet('group_unit_progress?select=*&order=updated_at.desc&limit=400'),
        sbOptionalGet('library_books?select=id,group_id,title,total_units,total_lessons,is_center_book,created_at&order=created_at.desc&limit=400'),
        sbOptionalGet('live_lesson_sessions?select=group_id,status&limit=100'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);

      const liveSessionGroupIds = new Set<string>();
      for (const s of liveSessions) {
        const st = strVal(s.status).toLowerCase();
        if (st === 'live' || st === 'active') liveSessionGroupIds.add(strVal(s.group_id));
      }

      const progressByGroupKey = new Map<string, any>();
      for (const p of unitProgressRows) {
        const key = strVal(p.group_id);
        if (key && !progressByGroupKey.has(key)) progressByGroupKey.set(key, p);
      }

      const booksByGroupKey = new Map<string, any[]>();
      for (const b of libraryBooks) {
        const key = strVal(b.group_id);
        if (!key) continue;
        const arr = booksByGroupKey.get(key) || [];
        arr.push(b);
        booksByGroupKey.set(key, arr);
      }

      const enrsByGroup = new Map<string, any[]>();
      for (const e of enrollments) {
        const gid = strVal(e.group_id);
        const arr = enrsByGroup.get(gid) || [];
        arr.push(e);
        enrsByGroup.set(gid, arr);
      }

      const items = groups.map((g) => {
        const gid = strVal(g.group_id);
        const gCode = strVal(g.group_code);
        const mainT = userById.get(strVal(g.main_teacher_id));
        const suppT = userById.get(strVal(g.support_teacher_id));
        const thirdT = userById.get(strVal(g.third_teacher_id));
        const grpEnrs = enrsByGroup.get(gid) || [];
        const prog = progressByGroupKey.get(gid) || progressByGroupKey.get(gCode) || null;
        const assignedBooks = [
          ...(booksByGroupKey.get(gid) || []),
          ...(gCode && gCode !== gid ? booksByGroupKey.get(gCode) || [] : []),
        ].map((b) => ({
          id: strVal(b.id),
          title: strVal(b.title),
          totalUnits: numVal(b.total_units, 12) || 12,
        }));

        const currentBookId = firstNonEmpty(prog?.book_id, assignedBooks[0]?.id);
        const currentBookTitle = firstNonEmpty(prog?.book_title, assignedBooks[0]?.title);
        const currentUnitNum = prog?.current_unit
          ? numVal(prog.current_unit, 1)
          : parseUnitNumberFromCode(g.current_unit_code, 1);
        const totalUnits = Math.max(1, numVal(prog?.total_units, assignedBooks[0]?.totalUnits || 12));
        const currentUnitCode = firstNonEmpty(
          g.current_unit_code,
          prog?.current_unit ? `Unit ${prog.current_unit}` : ''
        );
        const progressPct = currentBookTitle || currentUnitCode
          ? Math.min(100, Math.round((currentUnitNum / totalUnits) * 100))
          : null;

        const reqTeacher = userById.get(strVal(g.requested_by_teacher_id || g.main_teacher_id));
        const appStatus = strVal(g.approval_status || (g.is_active === false ? 'recruiting' : 'active')).toLowerCase();
        const minToLaunch = Math.max(1, numVal(g.min_students_to_launch, 4));

        return {
          id: gid,
          groupCode: gCode,
          direction: strVal(g.direction || 'General English'),
          level: strVal(g.level || 'Beginner'),
          mainTeacherId: strVal(g.main_teacher_id || ''),
          mainTeacherName: cleanName(mainT?.full_name, 'Belgilanmagan'),
          supportTeacherId: strVal(g.support_teacher_id || ''),
          supportTeacherName: cleanName(suppT?.full_name, 'Belgilanmagan'),
          thirdTeacherId: strVal(g.third_teacher_id || ''),
          thirdTeacherName: thirdT ? cleanName(thirdT.full_name, '') : '',
          scheduleType: strVal(g.schedule_type || 'odd'),
          scheduleLabel: scheduleLabelUz(strVal(g.schedule_type || 'odd')),
          lessonStartTime: firstNonEmpty(g.lesson_start_time, '09:00'),
          lessonEndTime: firstNonEmpty(g.lesson_end_time, '10:30'),
          roomNumber: strVal(g.room_number || ''),
          monthlyPriceSom: numVal(g.monthly_price_som, 0),
          maxStudents: Math.max(1, numVal(g.max_students, 15)),
          minStudentsToLaunch: minToLaunch,
          approvalStatus: appStatus,
          proposalNote: strVal(g.proposal_note || ''),
          rejectionReason: strVal(g.rejection_reason || ''),
          requestedByTeacherId: strVal(g.requested_by_teacher_id || ''),
          requestedByTeacherName: reqTeacher ? cleanName(reqTeacher.full_name, '') : '',
          approvedAt: g.approved_at || null,
          launchedAt: g.launched_at || null,
          readyToLaunch: appStatus === 'recruiting' && grpEnrs.length >= minToLaunch,
          startDate: strVal(g.start_date || ''),
          isLiveNow: boolVal(g.is_live_now, false) || liveSessionGroupIds.has(gid),
          isActive: g.is_active !== false,
          studentsCount: grpEnrs.length,
          currentBookId,
          currentBookTitle,
          currentUnitCode,
          currentUnitTitle: strVal(g.current_unit_title || ''),
          currentUnitNumber: currentUnitNum,
          totalUnits,
          progressPct,
          assignedBooks,
        };
      });

      return res.json({ ok: true, items });
    } catch (err: any) {
      console.error('[GET /api/reception/groups]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruhlarni yuklashda xatolik." });
    }
  });

  app.get('/api/reception/groups/:id/students', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const groupId = strVal(req.params.id);
      if (!groupId) return res.status(400).json({ ok: false, error: 'Guruh ID kerak.' });

      const [enrollments, users, parents] = await Promise.all([
        sbOptionalGet(`group_enrollments?group_id=eq.${encodeURIComponent(groupId)}&select=*`),
        sbOptionalGet('users?select=*'),
        sbOptionalGet('student_parent_contacts?select=*'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);
      const parentByStudent = new Map<string, any>();
      for (const p of parents) parentByStudent.set(strVal(p.student_id), p);

      const items = enrollments.map((e) => {
        const sid = strVal(e.student_id);
        const stu = userById.get(sid) || {};
        const parent = parentByStudent.get(sid) || {};
        return {
          id: sid,
          displayCode: strVal(stu.display_code || sid.slice(0, 8)),
          fullName: strVal(stu.full_name || "O'quvchi"),
          phone: strVal(stu.phone).startsWith('no-phone:') ? '' : strVal(stu.phone),
          parentName: firstNonEmpty(parent.father_name, parent.mother_name),
          parentPhone: firstNonEmpty(parent.father_phone, parent.mother_phone),
          ratingPct: numVal(e.rolling_rating_pct, 0),
          debtAmountSom: Math.max(0, numVal(e.debt_amount_som, 0)),
          paymentStatus: strVal(e.payment_status || 'paid'),
          isRedList: boolVal(e.is_red_list, false),
          isRisk: boolVal(e.is_xavf_flagged, false),
          joinedAt: firstNonEmpty(e.enrolled_at, stu.created_at),
          description: firstNonEmpty(stu.student_description, e.student_note),
        };
      });

      return res.json({ ok: true, items });
    } catch (err: any) {
      console.error('[GET /api/reception/groups/:id/students]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruh o'quvchilarini yuklashda xatolik." });
    }
  });

  app.patch('/api/reception/groups/:id/curriculum', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const groupId = strVal(req.params.id);
      if (!groupId) return res.status(400).json({ ok: false, error: 'Guruh ID kerak.' });

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const bookId = strVal(body.bookId || body.currentBookId);
      const bookTitle = strVal(body.bookTitle || body.currentBookTitle);
      const currentUnitCode = firstNonEmpty(
        body.currentUnitCode,
        body.currentUnit ? `Unit ${body.currentUnit}` : ''
      );
      const currentUnitNumber = body.currentUnit
        ? Math.max(1, Math.min(60, Number(body.currentUnit) || 1))
        : parseUnitNumberFromCode(currentUnitCode, 1);
      const totalUnits = Math.max(1, Math.min(60, Number(body.totalUnits) || 12));

      const grpRows = await sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=*&limit=1`);
      const grp = grpRows[0];
      if (!grp) return res.status(404).json({ ok: false, error: 'Guruh topilmadi.' });

      if (currentUnitCode) {
        const grpPatch: Record<string, any> = { current_unit_code: currentUnitCode };
        if (body.currentUnitTitle !== undefined) {
          grpPatch.current_unit_title = strVal(body.currentUnitTitle);
        }
        const upd = await sbRest('PATCH', `groups?group_id=eq.${encodeURIComponent(groupId)}`, grpPatch, 'return=minimal');
        if (!upd.ok && isMissingColumnErr(upd.errorText)) {
          await sbRest(
            'PATCH',
            `groups?group_id=eq.${encodeURIComponent(groupId)}`,
            { current_unit_code: currentUnitCode },
            'return=minimal'
          ).catch(() => {});
        }
      }

      const teacherId = firstNonEmpty(grp.main_teacher_id, actor.uuid);
      const existingProg = await sbOptionalGet(
        `group_unit_progress?group_id=eq.${encodeURIComponent(groupId)}&select=id&limit=1`
      );
      const progPayload = {
        teacher_id: teacherId,
        group_id: groupId,
        book_id: bookId,
        book_title: bookTitle,
        current_unit: currentUnitNumber,
        total_units: totalUnits,
        updated_at: new Date().toISOString(),
      };
      if (existingProg.length > 0) {
        await sbRest(
          'PATCH',
          `group_unit_progress?id=eq.${encodeURIComponent(strVal(existingProg[0].id))}`,
          progPayload,
          'return=minimal'
        );
      } else {
        await sbRest(
          'POST',
          'group_unit_progress',
          { id: crypto.randomUUID(), ...progPayload, completed_units: [], extra_units: [] },
          'return=minimal'
        );
      }

      return res.json({
        ok: true,
        curriculum: {
          groupId,
          bookId,
          bookTitle,
          currentUnitCode: currentUnitCode || `Unit ${currentUnitNumber}`,
          currentUnitNumber,
          totalUnits,
        },
        message: "Guruh kitobi va joriy unit yangilandi.",
      });
    } catch (err: any) {
      console.error('[PATCH /api/reception/groups/:id/curriculum]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruh o'quv dasturini yangilashda xatolik." });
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
      const maxStudents = Math.max(1, Math.min(60, Number(body.maxStudents ?? body.maxCapacity ?? 14) || 14));
      const mainTeacherId = nullIfEmpty(body.mainTeacherId);
      const lessonStartTime = firstNonEmpty(body.lessonStartTime, body.startTime, '09:00');
      const lessonEndTime = firstNonEmpty(body.lessonEndTime, body.endTime, scheduleType === 'daily' ? '10:00' : '10:30');
      const roomNumber = firstNonEmpty(body.roomNumber, body.room, '101');

      // Enforce strict 1-profile = 1-role separation (Reception/Director/Student cannot be bound as a teacher)
      if (mainTeacherId) {
        const tRows = await sbOptionalGet(
          `users?user_id=eq.${encodeURIComponent(mainTeacherId)}&select=user_id,role,full_name&limit=1`
        );
        const tRole = strVal(tRows[0]?.role).toLowerCase();
        if (tRows[0] && tRole !== 'main_teacher' && tRole !== 'support_teacher') {
          return res.status(400).json({
            ok: false,
            error: "Reception yoki rahbar profilini ustoz sifatida guruhga biriktirib bo'lmaydi. Har bir profil faqat o'z bo'limiga bog'langan.",
          });
        }
      }

      // Enforce strict teacher & room schedule conflict guard (no double-booked lessons!)
      const existingGroups = await sbOptionalGet(
        'groups?select=group_id,group_code,main_teacher_id,support_teacher_id,third_teacher_id,schedule_type,custom_days_list,lesson_start_time,lesson_end_time,room_number,is_active,approval_status'
      );
      const conflict = findScheduleOverlapConflict(
        {
          mainTeacherId,
          supportTeacherId: nullIfEmpty(body.supportTeacherId),
          thirdTeacherId: nullIfEmpty(body.thirdTeacherId),
          roomNumber,
          scheduleType,
          customDaysList: body.customDaysList,
          lessonStartTime,
          lessonEndTime,
          isActive: true,
        },
        existingGroups
      );
      if (conflict) {
        return res.status(409).json({ ok: false, error: conflict.message, conflict });
      }

      const startMins = parseTimeToMinutes(lessonStartTime);
      const endMins = parseTimeToMinutes(lessonEndTime);
      const computedDuration =
        startMins !== null && endMins !== null && endMins > startMins
          ? Math.min(360, endMins - startMins)
          : scheduleType === 'daily'
            ? 60
            : 90;

      const startAsRecruiting = body.approvalStatus === 'recruiting' || body.startAsRecruiting === true;
      const minStudentsToLaunch = Math.max(1, Math.min(maxStudents, Number(body.minStudentsToLaunch) || 4));
      const groupId = crypto.randomUUID();
      const payload: Record<string, any> = {
        group_id: groupId,
        group_code: groupCode,
        direction: firstNonEmpty(body.direction, 'General English'),
        level: firstNonEmpty(body.level, 'Elementary'),
        main_teacher_id: mainTeacherId,
        support_teacher_id: nullIfEmpty(body.supportTeacherId),
        third_teacher_id: nullIfEmpty(body.thirdTeacherId),
        schedule_type: scheduleType,
        lesson_start_time: lessonStartTime,
        lesson_end_time: lessonEndTime,
        lesson_duration_min: computedDuration,
        room_number: roomNumber,
        monthly_price_som: numVal(body.monthlyPriceSom, 550000),
        max_students: maxStudents,
        max_capacity: maxStudents,
        min_students_to_launch: minStudentsToLaunch,
        approval_status: startAsRecruiting ? 'recruiting' : 'active',
        approved_by_user_id: strVal(actor.uuid) || null,
        approved_at: new Date().toISOString(),
        launched_at: startAsRecruiting ? null : new Date().toISOString(),
        start_date: nullIfEmpty(body.startDate) || getTashkentTimeMeta().tashkentDateIso,
        is_active: !startAsRecruiting && body.isActive !== false,
        is_live_now: false,
      };

      let ins = await sbRest<any[]>('POST', 'groups', payload, 'return=representation');
      if (!ins.ok && isMissingColumnErr(ins.errorText)) {
        const { max_students: _ign1, max_capacity: _ign2, ...rest } = payload;
        ins = await sbRest<any[]>('POST', 'groups', rest, 'return=representation');
      }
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
          actionUrl: '/app/students/groups',
        });
      }

      broadcastReceptionChange('groups');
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
      if (body.thirdTeacherId !== undefined) patch.third_teacher_id = nullIfEmpty(body.thirdTeacherId);
      if (body.scheduleType !== undefined) {
        const st = normalizeScheduleEnum(body.scheduleType);
        patch.schedule_type = st;
        patch.lesson_duration_min = st === 'daily' ? 60 : 90;
      }
      if (body.lessonStartTime !== undefined) patch.lesson_start_time = strVal(body.lessonStartTime);
      if (body.lessonEndTime !== undefined) patch.lesson_end_time = strVal(body.lessonEndTime);
      if (body.roomNumber !== undefined) patch.room_number = strVal(body.roomNumber);
      if (body.monthlyPriceSom !== undefined) patch.monthly_price_som = numVal(body.monthlyPriceSom, 0);
      if (body.maxStudents !== undefined || body.maxCapacity !== undefined) {
        const cap = Math.max(1, Math.min(60, Number(body.maxStudents ?? body.maxCapacity) || 14));
        patch.max_students = cap;
        patch.max_capacity = cap;
      }
      if (body.minStudentsToLaunch !== undefined) {
        patch.min_students_to_launch = Math.max(1, Math.min(60, Number(body.minStudentsToLaunch) || 4));
      }
      // Strict immutable start_date lock once a group already has a start_date
      if (body.startDate !== undefined) {
        const curRows = await sbOptionalGet(
          `groups?group_id=eq.${encodeURIComponent(groupId)}&select=start_date&limit=1`
        );
        const existingStart = strVal(curRows[0]?.start_date).slice(0, 10);
        const requestedStart = strVal(nullIfEmpty(body.startDate)).slice(0, 10);
        if (existingStart && requestedStart && requestedStart !== existingStart) {
          return res.status(400).json({
            ok: false,
            error: "Guruh boshlangan sanasi hisob-kitob aniqligi uchun o'zgartirilmaydi.",
          });
        }
        if (!existingStart && requestedStart) {
          patch.start_date = requestedStart;
        }
      }
      if (body.isActive !== undefined) patch.is_active = Boolean(body.isActive);

      // Strict teacher-only role validation on PATCH
      if (patch.main_teacher_id) {
        const tRows = await sbOptionalGet(
          `users?user_id=eq.${encodeURIComponent(patch.main_teacher_id)}&select=user_id,role&limit=1`
        );
        const tRole = strVal(tRows[0]?.role).toLowerCase();
        if (tRows[0] && tRole !== 'main_teacher' && tRole !== 'support_teacher') {
          return res.status(400).json({
            ok: false,
            error: "Reception yoki rahbar profilini ustoz sifatida guruhga biriktirib bo'lmaydi.",
          });
        }
      }

      // Enforce strict teacher & room schedule conflict guard when schedule/teacher/room/active changes
      if (
        patch.main_teacher_id !== undefined ||
        patch.support_teacher_id !== undefined ||
        patch.third_teacher_id !== undefined ||
        patch.room_number !== undefined ||
        patch.schedule_type !== undefined ||
        patch.lesson_start_time !== undefined ||
        patch.lesson_end_time !== undefined ||
        patch.is_active === true
      ) {
        const existingGroups = await sbOptionalGet(
          'groups?select=group_id,group_code,main_teacher_id,support_teacher_id,third_teacher_id,schedule_type,custom_days_list,lesson_start_time,lesson_end_time,room_number,is_active,approval_status'
        );
        const current = existingGroups.find((g) => strVal(g.group_id) === groupId) || {};
        const effStart =
          patch.lesson_start_time !== undefined
            ? patch.lesson_start_time
            : strVal(current.lesson_start_time || '09:00');
        const effEnd =
          patch.lesson_end_time !== undefined
            ? patch.lesson_end_time
            : strVal(current.lesson_end_time || '10:30');
        const conflict = findScheduleOverlapConflict(
          {
            groupId,
            mainTeacherId:
              patch.main_teacher_id !== undefined ? patch.main_teacher_id : current.main_teacher_id,
            supportTeacherId:
              patch.support_teacher_id !== undefined ? patch.support_teacher_id : current.support_teacher_id,
            thirdTeacherId:
              patch.third_teacher_id !== undefined ? patch.third_teacher_id : current.third_teacher_id,
            roomNumber:
              patch.room_number !== undefined ? patch.room_number : current.room_number,
            scheduleType:
              patch.schedule_type !== undefined ? patch.schedule_type : strVal(current.schedule_type || 'odd'),
            customDaysList: current.custom_days_list,
            lessonStartTime: effStart,
            lessonEndTime: effEnd,
            isActive: patch.is_active !== undefined ? patch.is_active : current.is_active !== false,
          },
          existingGroups
        );
        if (conflict) {
          return res.status(409).json({ ok: false, error: conflict.message, conflict });
        }
        const sM = parseTimeToMinutes(effStart);
        const eM = parseTimeToMinutes(effEnd);
        if (sM !== null && eM !== null && eM > sM) {
          patch.lesson_duration_min = Math.min(360, eM - sM);
        }
      }

      let upd = await sbRest(
        'PATCH',
        `groups?group_id=eq.${encodeURIComponent(groupId)}`,
        patch,
        'return=minimal'
      );
      if (!upd.ok && (patch.max_students !== undefined || patch.max_capacity !== undefined) && isMissingColumnErr(upd.errorText)) {
        const { max_students: _ign1, max_capacity: _ign2, ...rest } = patch;
        upd = await sbRest('PATCH', `groups?group_id=eq.${encodeURIComponent(groupId)}`, rest, 'return=minimal');
      }
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Guruh sozlamalarini saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      broadcastReceptionChange('groups');
      return res.json({ ok: true, message: 'Guruh sozlamalari yangilandi.' });
    } catch (err: any) {
      console.error('[PATCH /api/reception/groups/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Guruhni yangilashda xatolik.' });
    }
  });

  app.delete('/api/reception/groups/:id', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const groupId = strVal(req.params.id);
      if (!groupId) return res.status(400).json({ ok: false, error: 'Guruh ID kerak.' });

      const grpRows = await sbOptionalGet(
        `groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,group_code,main_teacher_id&limit=1`
      );
      const grp = grpRows[0];
      if (!grp) return res.status(404).json({ ok: false, error: 'Guruh topilmadi.' });

      await sbRest(
        'DELETE',
        `group_enrollments?group_id=eq.${encodeURIComponent(groupId)}`,
        undefined,
        'return=minimal'
      ).catch(() => {});

      const del = await sbRest(
        'DELETE',
        `groups?group_id=eq.${encodeURIComponent(groupId)}`,
        undefined,
        'return=minimal'
      );
      if (!del.ok) {
        // Fallback soft-deactivate if historical foreign keys reference this group
        const soft = await sbRest(
          'PATCH',
          `groups?group_id=eq.${encodeURIComponent(groupId)}`,
          { is_active: false, is_live_now: false, main_teacher_id: null, support_teacher_id: null },
          'return=minimal'
        );
        if (!soft.ok) {
          const { httpStatus, message } = formatSupabaseError(del, "Guruhni o'chirib bo'lmadi");
          return res.status(httpStatus).json({ ok: false, error: message });
        }
      }

      if (grp.main_teacher_id) {
        await notifyUserInApp({
          userId: strVal(grp.main_teacher_id),
          groupId: null,
          type: 'group_removed',
          title: `Guruh o'chirildi: ${strVal(grp.group_code)}`,
          body: `${strVal(grp.group_code)} guruhi Reception tomonidan yopildi.`,
          actionUrl: '/app/students/groups',
        });
      }

      broadcastReceptionChange('groups');
      return res.json({ ok: true, message: `${strVal(grp.group_code)} guruhi o'chirildi.` });
    } catch (err: any) {
      console.error('[DELETE /api/reception/groups/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruhni o'chirishda xatolik." });
    }
  });

  // ============================================================================
  // 10B. GROUP PROPOSAL WORKFLOW: APPROVE -> RECRUIT -> LAUNCH (or REJECT)
  // ============================================================================
  app.post('/api/reception/groups/:id/approve', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const groupId = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const grpRows = await sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=*&limit=1`);
      const grp = grpRows[0];
      if (!grp) return res.status(404).json({ ok: false, error: 'Guruh topilmadi.' });

      const currentStatus = strVal(grp.approval_status || 'active').toLowerCase();
      if (currentStatus === 'active' && grp.is_active !== false) {
        return res.json({ ok: true, alreadyActive: true, message: `${strVal(grp.group_code)} allaqachon faol.` });
      }

      const maxStudents = Math.max(
        1,
        Math.min(60, Number(body.maxStudents ?? grp.max_students ?? grp.max_capacity ?? 15) || 15)
      );
      const minStudentsToLaunch = Math.max(
        1,
        Math.min(maxStudents, Number(body.minStudentsToLaunch ?? grp.min_students_to_launch ?? 4) || 4)
      );
      const patch: Record<string, any> = {
        approval_status: 'recruiting',
        is_active: false,
        is_live_now: false,
        approved_by_user_id: strVal(actor.uuid) || null,
        approved_at: new Date().toISOString(),
        rejection_reason: '',
        max_students: maxStudents,
        max_capacity: maxStudents,
        min_students_to_launch: minStudentsToLaunch,
      };
      if (body.roomNumber !== undefined && strVal(body.roomNumber)) patch.room_number = strVal(body.roomNumber);
      if (body.supportTeacherId !== undefined) patch.support_teacher_id = nullIfEmpty(body.supportTeacherId);
      if (body.thirdTeacherId !== undefined) patch.third_teacher_id = nullIfEmpty(body.thirdTeacherId);
      if (body.monthlyPriceSom !== undefined) patch.monthly_price_som = numVal(body.monthlyPriceSom, 550000);
      if (body.lessonStartTime !== undefined && strVal(body.lessonStartTime)) patch.lesson_start_time = strVal(body.lessonStartTime);
      if (body.lessonEndTime !== undefined && strVal(body.lessonEndTime)) patch.lesson_end_time = strVal(body.lessonEndTime);
      if (body.scheduleType !== undefined) patch.schedule_type = normalizeScheduleEnum(body.scheduleType);

      // Verify no schedule overlap with active/recruiting/pending groups
      const existingGroups = await sbOptionalGet(
        'groups?select=group_id,group_code,main_teacher_id,support_teacher_id,third_teacher_id,schedule_type,custom_days_list,lesson_start_time,lesson_end_time,room_number,is_active,approval_status'
      );
      const conflict = findScheduleOverlapConflict(
        {
          groupId,
          mainTeacherId: grp.main_teacher_id,
          supportTeacherId: patch.support_teacher_id !== undefined ? patch.support_teacher_id : grp.support_teacher_id,
          thirdTeacherId: patch.third_teacher_id !== undefined ? patch.third_teacher_id : grp.third_teacher_id,
          roomNumber: patch.room_number !== undefined ? patch.room_number : grp.room_number,
          scheduleType: patch.schedule_type !== undefined ? patch.schedule_type : strVal(grp.schedule_type || 'odd'),
          customDaysList: grp.custom_days_list,
          lessonStartTime: patch.lesson_start_time || strVal(grp.lesson_start_time || '09:00'),
          lessonEndTime: patch.lesson_end_time || strVal(grp.lesson_end_time || '10:30'),
          isActive: true,
        },
        existingGroups
      );
      if (conflict) {
        return res.status(409).json({ ok: false, error: conflict.message, conflict });
      }

      const upd = await sbRest('PATCH', `groups?group_id=eq.${encodeURIComponent(groupId)}`, patch, 'return=minimal');
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Guruh so'rovini tasdiqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      const notifyTeacherId = firstNonEmpty(grp.requested_by_teacher_id, grp.main_teacher_id);
      const groupCode = strVal(grp.group_code);
      if (notifyTeacherId) {
        await notifyUserInApp({
          userId: notifyTeacherId,
          groupId,
          type: 'group_approved',
          title: `Guruh tasdiqlandi: ${groupCode}`,
          body: `Reception guruh so'rovingizni tasdiqladi. Endi o'quvchilar yig'ilmoqda (kamida ${minStudentsToLaunch} nafar to'lgach ishga tushiriladi).`,
          actionUrl: '/app/timetable',
        });
      }

      broadcastReceptionChange('groups');
      broadcastWsEvent('data:changed', { domain: 'notifications', ts: Date.now() });
      return res.json({
        ok: true,
        approvalStatus: 'recruiting',
        message: `${groupCode} tasdiqlandi — endi o'quvchilar yig'ish bosqichiga o'tdi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/groups/:id/approve]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruhni tasdiqlashda xatolik." });
    }
  });

  app.post('/api/reception/groups/:id/reject', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const groupId = strVal(req.params.id);
      const reason = firstNonEmpty(req.body?.reason, "Reception tomonidan hozircha rad etildi.").slice(0, 500);
      const grpRows = await sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=*&limit=1`);
      const grp = grpRows[0];
      if (!grp) return res.status(404).json({ ok: false, error: 'Guruh topilmadi.' });

      const upd = await sbRest(
        'PATCH',
        `groups?group_id=eq.${encodeURIComponent(groupId)}`,
        {
          approval_status: 'rejected',
          is_active: false,
          is_live_now: false,
          rejection_reason: reason,
          approved_by_user_id: strVal(actor.uuid) || null,
          approved_at: new Date().toISOString(),
        },
        'return=minimal'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Guruh so'rovini rad etib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      const notifyTeacherId = firstNonEmpty(grp.requested_by_teacher_id, grp.main_teacher_id);
      const groupCode = strVal(grp.group_code);
      if (notifyTeacherId) {
        await notifyUserInApp({
          userId: notifyTeacherId,
          groupId,
          type: 'group_rejected',
          title: `Guruh so'rovi rad etildi: ${groupCode}`,
          body: reason,
          actionUrl: '/app/timetable',
        });
      }

      broadcastReceptionChange('groups');
      broadcastWsEvent('data:changed', { domain: 'notifications', ts: Date.now() });
      return res.json({
        ok: true,
        approvalStatus: 'rejected',
        message: `${groupCode} so'rovi rad etildi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/groups/:id/reject]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "So'rovni rad etishda xatolik." });
    }
  });

  app.post('/api/reception/groups/:id/launch', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const groupId = strVal(req.params.id);
      const forceLaunch = Boolean(req.body?.forceLaunch);
      const [grpRows, enrRows] = await Promise.all([
        sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=*&limit=1`),
        sbOptionalGet(`group_enrollments?group_id=eq.${encodeURIComponent(groupId)}&select=student_id`),
      ]);
      const grp = grpRows[0];
      if (!grp) return res.status(404).json({ ok: false, error: 'Guruh topilmadi.' });

      const currentStatus = strVal(grp.approval_status || 'active').toLowerCase();
      const groupCode = strVal(grp.group_code);
      if (currentStatus === 'pending_approval') {
        return res.status(400).json({
          ok: false,
          error: "Avval guruh so'rovini tasdiqlang, keyin o'quvchilar to'lgach ishga tushiring.",
        });
      }
      if (currentStatus === 'rejected') {
        return res.status(400).json({
          ok: false,
          error: "Rad etilgan guruhni to'g'ridan-to'g'ri ishga tushirib bo'lmaydi. Avval tasdiqlang.",
        });
      }

      const studentsCount = enrRows.length;
      const minToLaunch = Math.max(1, numVal(grp.min_students_to_launch, 4));
      if (studentsCount === 0) {
        return res.status(400).json({
          ok: false,
          error: `${groupCode} guruhida hali o'quvchilar yo'q. O'quvchilar yig'ilgach ishga tushiring.`,
        });
      }
      if (studentsCount < minToLaunch && !forceLaunch) {
        return res.status(409).json({
          ok: false,
          needsConfirm: true,
          studentsCount,
          minStudentsToLaunch: minToLaunch,
          error: `${groupCode} guruhida hozir ${studentsCount} / ${minToLaunch} nafar o'quvchi bor — belgilangan miqdorga hali to'lmagan. Baribir ishga tushirasizmi?`,
        });
      }

      const existingGroups = await sbOptionalGet(
        'groups?select=group_id,group_code,main_teacher_id,support_teacher_id,third_teacher_id,schedule_type,custom_days_list,lesson_start_time,lesson_end_time,room_number,is_active,approval_status'
      );
      const conflict = findScheduleOverlapConflict(
        {
          groupId,
          mainTeacherId: grp.main_teacher_id,
          supportTeacherId: grp.support_teacher_id,
          thirdTeacherId: grp.third_teacher_id,
          roomNumber: grp.room_number,
          scheduleType: strVal(grp.schedule_type || 'odd'),
          customDaysList: grp.custom_days_list,
          lessonStartTime: strVal(grp.lesson_start_time || '09:00'),
          lessonEndTime: strVal(grp.lesson_end_time || '10:30'),
          isActive: true,
        },
        existingGroups
      );
      if (conflict) {
        return res.status(409).json({ ok: false, error: conflict.message, conflict });
      }

      const upd = await sbRest(
        'PATCH',
        `groups?group_id=eq.${encodeURIComponent(groupId)}`,
        {
          approval_status: 'active',
          is_active: true,
          launched_at: new Date().toISOString(),
          start_date: strVal(grp.start_date) || getTashkentTimeMeta().tashkentDateIso,
        },
        'return=minimal'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Guruhni ishga tushirib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      const notifyTargets = new Set<string>();
      if (grp.main_teacher_id) notifyTargets.add(strVal(grp.main_teacher_id));
      if (grp.support_teacher_id) notifyTargets.add(strVal(grp.support_teacher_id));
      if (grp.requested_by_teacher_id) notifyTargets.add(strVal(grp.requested_by_teacher_id));
      for (const tid of notifyTargets) {
        await notifyUserInApp({
          userId: tid,
          groupId,
          type: 'group_launched',
          title: `Guruh ishga tushirildi: ${groupCode}`,
          body: `${studentsCount} nafar o'quvchi bilan ${groupCode} guruhi rasman boshlandi va jadvalingizga qo'shildi.`,
          actionUrl: '/app/timetable',
        });
      }

      broadcastReceptionChange('groups');
      broadcastReceptionChange('students');
      broadcastWsEvent('data:changed', { domain: 'notifications', ts: Date.now() });
      return res.json({
        ok: true,
        approvalStatus: 'active',
        studentsCount,
        message: `${groupCode} guruhi ${studentsCount} nafar o'quvchi bilan ishga tushirildi!`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/groups/:id/launch]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Guruhni ishga tushirishda xatolik." });
    }
  });

  // ============================================================================
  // 11. GET /api/reception/complaints-and-support, PATCH /complaints/:id, POST/PATCH /support-slots
  // ============================================================================
  app.get('/api/reception/complaints-and-support', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const [escalations, websiteAlerts, supportSlots, users, groups, parents] = await Promise.all([
        sbOptionalGet('ceo_escalations?select=*&order=created_at.desc&limit=120'),
        sbOptionalGet(
          `reception_alerts?group_id=eq.${PUBLIC_INQUIRY_GROUP_TAG}&select=*&order=created_at.desc&limit=100`
        ),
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

      const escalationComplaints = escalations.map((e) => {
        const sid = strVal(e.student_id);
        const student = userById.get(sid);
        const reporter = userById.get(strVal(e.reported_by_user_id));
        const grp = groupById.get(strVal(e.group_id));
        const parent = parentByStudent.get(sid) || {};
        return {
          id: strVal(e.id || e.escalation_id),
          source: 'escalation',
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

      const inquiryComplaints = websiteAlerts.map((alert) => parseWebsiteInquiryAlertToComplaint(alert));

      const complaints = [...inquiryComplaints, ...escalationComplaints].sort((a, b) =>
        strVal(b.createdAt).localeCompare(strVal(a.createdAt))
      );

      const defaultMonth = getTashkentTimeMeta().tashkentDateIso.slice(0, 7);
      const rawMonth = strVal(req.query.month || defaultMonth);
      const selectedMonth = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : defaultMonth;

      const slots = supportSlots.map((s) => {
        const sid = strVal(s.student_id);
        const student = userById.get(sid);
        const suppT = userById.get(strVal(s.support_teacher_id));
        const grp = groupById.get(strVal(s.group_id));
        return {
          id: strVal(s.slot_id || s.id),
          studentId: sid,
          studentName: cleanName(student?.full_name, "O'quvchi"),
          studentCode: strVal(student?.display_code || ''),
          groupId: strVal(s.group_id),
          groupCode: strVal(grp?.group_code || '—'),
          supportTeacherId: strVal(s.support_teacher_id),
          supportTeacherName: cleanName(firstNonEmpty(suppT?.full_name, s.support_teacher_name), 'Support ustoz'),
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

      const monthlySlots = slots.filter((s) => s.slotDate.startsWith(selectedMonth));
      const monthlyStudentMap = new Map<string, any>();
      for (const s of monthlySlots) {
        const key = s.studentId || s.studentName;
        const cur = monthlyStudentMap.get(key) || {
          studentId: s.studentId,
          studentName: s.studentName,
          studentCode: s.studentCode,
          groupCode: s.groupCode,
          bookingsCount: 0,
          completedCount: 0,
          lastSlotDate: s.slotDate,
          topics: [],
        };
        cur.bookingsCount += 1;
        if (s.status === 'completed') cur.completedCount += 1;
        if (s.slotDate > cur.lastSlotDate) cur.lastSlotDate = s.slotDate;
        if (s.weakTopic && !cur.topics.includes(s.weakTopic)) cur.topics.push(s.weakTopic);
        monthlyStudentMap.set(key, cur);
      }

      return res.json({
        ok: true,
        selectedMonth,
        complaints,
        supportSlots: slots,
        monthlySupportSlots: monthlySlots,
        monthlySupportStudents: Array.from(monthlyStudentMap.values()).sort(
          (a, b) => b.bookingsCount - a.bookingsCount
        ),
      });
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

      const upd = await sbRest<any[]>(
        'PATCH',
        `ceo_escalations?escalation_id=eq.${encodeURIComponent(id)}`,
        patch,
        'return=representation'
      );

      const updatedEscalation = upd.ok && Array.isArray(upd.data) && upd.data.length > 0;
      if (!updatedEscalation) {
        const isResolved = safeStatus === 'resolved' || safeStatus === 'dismissed';
        const alertUpd = await sbRest<any[]>(
          'PATCH',
          `reception_alerts?id=eq.${encodeURIComponent(id)}&group_id=eq.${PUBLIC_INQUIRY_GROUP_TAG}`,
          {
            is_resolved: isResolved,
            resolved_at: isResolved ? new Date().toISOString() : null,
          },
          'return=representation'
        );
        if (!alertUpd.ok && !upd.ok) {
          return res.status(500).json({ ok: false, error: "Shikoyat holatini yangilab bo'lmadi." });
        }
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
              date: slotDate,
              time: slotTime,
              room: roomNumber,
              topic: weakTopic,
            }),
            recipientUserId: studentId,
            smsType: 'support_booking',
            createdBy: strVal(actor.uuid),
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
        const sender = userById.get(strVal(l.created_by || l.sent_by_user_id));
        return {
          id: strVal(l.id),
          recipientPhone: firstNonEmpty(l.phone, l.recipient_phone),
          recipientName: strVal(recUser?.full_name || ''),
          recipientCode: strVal(recUser?.display_code || ''),
          smsType: strVal(l.sms_type || 'custom'),
          messageBody: firstNonEmpty(l.message_preview, l.message_body),
          provider: strVal(l.provider || 'traccar'),
          status: strVal(l.status || 'queued'),
          errorText:
            strVal(l.status) === 'failed'
              ? firstNonEmpty(l.provider_response, l.error_text)
              : strVal(l.error_text || ''),
          sentByName: strVal(sender?.full_name || 'Reception'),
          createdAt: strVal(l.created_at),
          sentAt: firstNonEmpty(l.sent_at, l.created_at),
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
        createdBy: strVal(actor.uuid),
      });

      return res.json({
        ok: result.ok,
        sms: result,
        message: result.ok
          ? result.status === 'simulated_queued'
            ? "SMS navbatga yozildi (gateway kaliti kiritilmagan — simulyatsiya rejimi)."
            : 'SMS muvaffaqiyatli yuborildi.'
          : result.error || "SMS yuborishda xatolik yuz berdi.",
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
        message: result.ok
          ? result.status === 'simulated_queued'
            ? "SMS navbatga yozildi (gateway kaliti kiritilmagan — simulyatsiya rejimi)."
            : 'SMS qayta yuborildi.'
          : result.error || 'SMS qayta yuborilmadi.',
      });
    } catch (err: any) {
      console.error('[POST /api/reception/sms/:id/retry]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'SMS qayta yuborishda xatolik.' });
    }
  });

  // ============================================================================
  // 13. TRIAL LESSONS PIPELINE (GET / POST / PATCH / ENROLL)
  // ============================================================================
  app.get('/api/reception/trials', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const filter = strVal(req.query.filter || 'all').toLowerCase();
      const q = strVal(req.query.q || '').toLowerCase();

      const [trials, users, groups] = await Promise.all([
        sbOptionalGet('trial_lessons?select=*&order=trial_date.desc,created_at.desc&limit=400'),
        sbOptionalGet('users?select=user_id,full_name,display_code,role,phone'),
        sbOptionalGet('groups?select=group_id,group_code,level,lesson_start_time,lesson_end_time,room_number,main_teacher_id'),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);
      const groupById = new Map<string, any>();
      for (const g of groups) groupById.set(strVal(g.group_id), g);

      const items = trials.map((t) => {
        const teacher = userById.get(strVal(t.teacher_id));
        const grp = groupById.get(strVal(t.group_id));
        const studentUser = userById.get(strVal(t.student_user_id));
        return {
          id: strVal(t.id),
          studentName: strVal(t.student_name),
          studentPhone: strVal(t.student_phone),
          parentName: strVal(t.parent_name),
          parentPhone: strVal(t.parent_phone),
          studentUserId: strVal(t.student_user_id || ''),
          studentDisplayCode: strVal(studentUser?.display_code || ''),
          teacherId: strVal(t.teacher_id || ''),
          teacherName: strVal(teacher?.full_name || 'Belgilanmagan'),
          groupId: strVal(t.group_id || ''),
          groupCode: strVal(grp?.group_code || ''),
          groupLevel: strVal(grp?.level || ''),
          trialDate: strVal(t.trial_date),
          trialTime: firstNonEmpty(t.trial_time, '14:00'),
          attendedTrial: t.attended_trial === null || t.attended_trial === undefined ? null : Boolean(t.attended_trial),
          testScore: t.test_score === null || t.test_score === undefined ? null : Number(t.test_score),
          assessedLevel: strVal(t.assessed_level),
          teacherFeedback: strVal(t.teacher_feedback),
          attendedNextLesson:
            t.attended_next_lesson === null || t.attended_next_lesson === undefined
              ? null
              : Boolean(t.attended_next_lesson),
          contacted: boolVal(t.contacted, false),
          contactedAt: strVal(t.contacted_at),
          contactNote: strVal(t.contact_note),
          absenceReason: strVal(t.absence_reason || ''),
          nextDecision: strVal(t.next_decision || ''),
          nextTrialDate: strVal(t.next_trial_date || ''),
          status: firstNonEmpty(t.status, 'scheduled'),
          createdAt: strVal(t.created_at),
        };
      });

      const counts = {
        all: items.length,
        scheduled: items.filter((i) => i.status === 'scheduled').length,
        attended: items.filter((i) => i.status === 'attended' || (i.attendedTrial === true && i.status !== 'enrolled' && i.status !== 'declined' && i.status !== 'thinking')).length,
        absent: items.filter((i) => i.status === 'absent' || (i.attendedTrial === false && i.status !== 'follow_up' && i.status !== 'thinking' && i.status !== 'declined' && i.status !== 'enrolled')).length,
        follow_up: items.filter((i) => i.status === 'follow_up').length,
        thinking: items.filter((i) => i.status === 'thinking').length,
        not_contacted: items.filter((i) => !i.contacted && i.status !== 'enrolled' && i.status !== 'declined').length,
        enrolled: items.filter((i) => i.status === 'enrolled').length,
        declined: items.filter((i) => i.status === 'declined').length,
      };

      const filtered = items.filter((item) => {
        if (filter === 'scheduled' && item.status !== 'scheduled') return false;
        if (filter === 'attended' && !(item.status === 'attended' || (item.attendedTrial === true && item.status !== 'enrolled' && item.status !== 'declined' && item.status !== 'thinking'))) return false;
        if (filter === 'absent' && !(item.status === 'absent' || (item.attendedTrial === false && item.status !== 'follow_up' && item.status !== 'thinking' && item.status !== 'declined' && item.status !== 'enrolled'))) return false;
        if (filter === 'follow_up' && item.status !== 'follow_up') return false;
        if (filter === 'thinking' && item.status !== 'thinking') return false;
        if (filter === 'not_contacted' && (item.contacted || item.status === 'enrolled' || item.status === 'declined')) return false;
        if (filter === 'enrolled' && item.status !== 'enrolled') return false;
        if (filter === 'declined' && item.status !== 'declined') return false;
        if (q) {
          const hay = [
            item.studentName,
            item.studentPhone,
            item.parentName,
            item.parentPhone,
            item.teacherName,
            item.groupCode,
            item.assessedLevel,
            item.contactNote,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      return res.json({ ok: true, counts, items: filtered });
    } catch (err: any) {
      console.error('[GET /api/reception/trials]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Sinov darslarini yuklashda xatolik." });
    }
  });

  app.post('/api/reception/trials', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const parsed = normalizeTrialInput(req.body);
      if (!parsed.ok || !parsed.data) {
        return res.status(400).json({ ok: false, error: parsed.error || "Ma'lumotlar to'liq emas." });
      }
      const d = parsed.data;
      const trialId = crypto.randomUUID();
      const payload = {
        id: trialId,
        student_name: d.studentName,
        student_phone: d.studentPhone,
        parent_name: d.parentName,
        parent_phone: d.parentPhone,
        teacher_id: d.teacherId,
        group_id: d.groupId,
        trial_date: d.trialDate,
        trial_time: d.trialTime,
        assessed_level: d.assessedLevel,
        contact_note: d.contactNote,
        contacted: false,
        status: 'scheduled',
        created_by: nullIfEmpty(actor.uuid),
      };

      const ins = await sbRest<any[]>('POST', 'trial_lessons', payload, 'return=representation');
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Sinov darsini yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      if (d.teacherId) {
        await notifyUserInApp({
          userId: d.teacherId,
          groupId: d.groupId,
          type: 'trial_scheduled',
          title: `Yangi sinov darsi: ${d.studentName}`,
          body: `${d.trialDate} · ${d.trialTime} ga sinov darsi belgilandi.`,
          actionUrl: '/app/home',
        });
      }

      return res.json({
        ok: true,
        trial: ins.data?.[0] || payload,
        message: `${d.studentName} sinov darsiga yozildi (${d.trialDate} ${d.trialTime}).`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/trials]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Sinov darsini yaratishda xatolik." });
    }
  });

  app.patch('/api/reception/trials/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const trialId = strVal(req.params.id);
      if (!trialId) return res.status(400).json({ ok: false, error: 'Sinov darsi ID kerak.' });

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch: Record<string, any> = { updated_at: new Date().toISOString() };

      if (body.studentName !== undefined) patch.student_name = strVal(body.studentName);
      if (body.studentPhone !== undefined) patch.student_phone = normalizeUzPhone(body.studentPhone) || strVal(body.studentPhone);
      if (body.parentName !== undefined) patch.parent_name = strVal(body.parentName);
      if (body.parentPhone !== undefined) patch.parent_phone = normalizeUzPhone(body.parentPhone) || strVal(body.parentPhone);
      if (body.teacherId !== undefined) patch.teacher_id = nullIfEmpty(body.teacherId);
      if (body.groupId !== undefined) patch.group_id = nullIfEmpty(body.groupId);
      if (body.trialDate !== undefined) patch.trial_date = strVal(body.trialDate);
      if (body.trialTime !== undefined) patch.trial_time = strVal(body.trialTime);
      if (body.attendedTrial !== undefined) {
        patch.attended_trial = body.attendedTrial === null ? null : Boolean(body.attendedTrial);
        if (body.status === undefined) {
          patch.status = body.attendedTrial === true ? 'attended' : body.attendedTrial === false ? 'absent' : 'scheduled';
        }
      }
      if (body.testScore !== undefined) {
        if (body.testScore === null || body.testScore === '') {
          patch.test_score = null;
        } else {
          const s = Number(body.testScore);
          if (Number.isFinite(s)) patch.test_score = Math.max(0, Math.min(100, Math.round(s)));
        }
      }
      if (body.assessedLevel !== undefined) patch.assessed_level = strVal(body.assessedLevel);
      if (body.teacherFeedback !== undefined) patch.teacher_feedback = strVal(body.teacherFeedback);
      if (body.attendedNextLesson !== undefined) {
        patch.attended_next_lesson = body.attendedNextLesson === null ? null : Boolean(body.attendedNextLesson);
      }
      if (body.contacted !== undefined) {
        patch.contacted = Boolean(body.contacted);
        if (patch.contacted) patch.contacted_at = new Date().toISOString();
      }
      if (body.contactNote !== undefined) patch.contact_note = strVal(body.contactNote);
      if (body.absenceReason !== undefined) patch.absence_reason = strVal(body.absenceReason);
      if (body.nextDecision !== undefined) {
        const nd = strVal(body.nextDecision).toLowerCase();
        patch.next_decision = nd;
        if (nd === 'reschedule' || nd === 'follow_up') {
          patch.status = 'follow_up';
          patch.contacted = true;
          patch.contacted_at = new Date().toISOString();
          patch.attended_next_lesson = true;
        } else if (nd === 'thinking') {
          patch.status = 'thinking';
          patch.contacted = true;
          patch.contacted_at = new Date().toISOString();
          patch.attended_next_lesson = null;
        } else if (nd === 'decline' || nd === 'declined') {
          patch.status = 'declined';
          patch.contacted = true;
          patch.contacted_at = new Date().toISOString();
          patch.attended_next_lesson = false;
        }
      }
      if (body.nextTrialDate !== undefined) {
        const ndt = strVal(body.nextTrialDate).trim();
        patch.next_trial_date = /^\d{4}-\d{2}-\d{2}$/.test(ndt) ? ndt : null;
        if (patch.next_trial_date && body.trialDate === undefined) {
          patch.trial_date = patch.next_trial_date;
        }
      }
      if (body.status !== undefined) {
        const st = strVal(body.status).toLowerCase();
        if (['scheduled', 'attended', 'absent', 'follow_up', 'thinking', 'enrolled', 'declined'].includes(st)) {
          patch.status = st;
        }
      }

      const upd = await sbRest(
        'PATCH',
        `trial_lessons?id=eq.${encodeURIComponent(trialId)}`,
        patch,
        'return=minimal'
      );
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Sinov darsini yangilab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }
      return res.json({ ok: true, message: "Sinov darsi ma'lumotlari yangilandi." });
    } catch (err: any) {
      console.error('[PATCH /api/reception/trials/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Sinov darsini yangilashda xatolik." });
    }
  });

  app.post('/api/reception/trials/:id/enroll', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const trialId = strVal(req.params.id);
      const trialRows = await sbOptionalGet(`trial_lessons?id=eq.${encodeURIComponent(trialId)}&select=*&limit=1`);
      const trial = trialRows[0];
      if (!trial) return res.status(404).json({ ok: false, error: 'Sinov darsi topilmadi.' });
      if (strVal(trial.status) === 'enrolled' && strVal(trial.student_user_id)) {
        return res.status(400).json({ ok: false, error: "Bu o'quvchi allaqachon doimiy o'quvchi qilingan." });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const fullName = firstNonEmpty(body.fullName, trial.student_name);
      const studentPhone = normalizeUzPhone(body.studentPhone || trial.student_phone) || strVal(trial.student_phone);
      const parentName = firstNonEmpty(body.parentName, trial.parent_name);
      const parentPhone = normalizeUzPhone(body.parentPhone || trial.parent_phone) || strVal(trial.parent_phone);
      const groupId = firstNonEmpty(body.groupId, trial.group_id);
      const sendSmsFlag = body.sendSms !== false;
      const description = firstNonEmpty(body.description, trial.teacher_feedback, trial.contact_note);

      const studentCode = await nextCodeForRole('student');
      const plainPassword = generateStrongTempPassword(8);
      const passwordHash = await hashPasswordBcrypt(plainPassword);
      const studentId = crypto.randomUUID();
      const dbPhone = studentPhone || `no-phone:${studentCode}`;

      const userPayload: Record<string, any> = {
        user_id: studentId,
        display_code: studentCode,
        full_name: fullName,
        role: 'student',
        phone: dbPhone,
        branch_name: firstNonEmpty(actor.branch, 'Asosiy filial'),
        password_hash: passwordHash,
        student_description: description,
        is_active: true,
        ui_theme_mode: 'light',
        ui_language: 'uz',
      };

      let userIns = await sbRest<any[]>('POST', 'users', userPayload, 'return=representation');
      if (!userIns.ok && isMissingColumnErr(userIns.errorText)) {
        const { student_description: _ign, ...rest } = userPayload;
        userIns = await sbRest<any[]>('POST', 'users', rest, 'return=representation');
      }
      if (!userIns.ok) {
        const { httpStatus, message } = formatSupabaseError(userIns, "Doimiy o'quvchi yaratib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      if (parentName || parentPhone) {
        await sbRest(
          'POST',
          'student_parent_contacts',
          {
            student_id: studentId,
            father_name: parentName || null,
            father_phone: parentPhone || null,
            primary_parent_relation: 'father',
          },
          'return=minimal'
        ).catch(() => {});
      }

      let groupCode = '';
      if (groupId && isUUID(groupId)) {
        const grpRows = await sbOptionalGet(
          `groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,group_code,main_teacher_id&limit=1`
        );
        const grp = grpRows[0];
        if (grp) {
          groupCode = strVal(grp.group_code);
          const enrPayload: Record<string, any> = {
            group_id: groupId,
            student_id: studentId,
            status_tag: 'active',
            rolling_rating_pct: Number.isFinite(Number(trial.test_score)) ? Number(trial.test_score) : 80,
            payment_status: 'paid',
            debt_amount_som: 0,
            is_xavf_flagged: false,
            is_nazorat_flagged: false,
            enrolled_at: new Date().toISOString(),
            student_note: description,
          };
          const enrIns = await sbRest('POST', 'group_enrollments', enrPayload, 'return=minimal');
          if (!enrIns.ok && isMissingColumnErr(enrIns.errorText)) {
            const { enrolled_at: _e, student_note: _n, ...minimalEnr } = enrPayload;
            await sbRest('POST', 'group_enrollments', minimalEnr, 'return=minimal').catch(() => {});
          }
          if (grp.main_teacher_id) {
            await notifyUserInApp({
              userId: strVal(grp.main_teacher_id),
              groupId,
              type: 'student_enrolled',
              title: `Sinovdan o'tdi: ${fullName}`,
              body: `${groupCode} guruhiga doimiy o'quvchi sifatida qo'shildi (${studentCode}).`,
              actionUrl: '/app/students',
            });
          }
        }
      }

      await sbRest(
        'PATCH',
        `trial_lessons?id=eq.${encodeURIComponent(trialId)}`,
        {
          status: 'enrolled',
          student_user_id: studentId,
          attended_trial: trial.attended_trial === null ? true : trial.attended_trial,
          contacted: true,
          contacted_at: trial.contacted_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        'return=minimal'
      );

      const smsTargets = new Set<string>();
      if (sendSmsFlag) {
        if (studentPhone) smsTargets.add(studentPhone);
        if (parentPhone) smsTargets.add(parentPhone);
      }
      const smsDeliveries: any[] = [];
      for (const phone of smsTargets) {
        const smsText = buildSmsTemplate('credentials', {
          displayCode: studentCode,
          tempPassword: plainPassword,
          studentName: fullName,
          groupCode,
        });
        const smsRes = await sendSms({
          phone,
          message: smsText,
          recipientUserId: studentId,
          smsType: 'credentials',
          createdBy: strVal(actor.uuid),
        });
        smsDeliveries.push(smsRes);
      }

      return res.json({
        ok: true,
        student: {
          id: studentId,
          displayCode: studentCode,
          fullName,
          groupId,
          groupCode,
        },
        credentials: {
          displayCode: studentCode,
          password: plainPassword,
          loginPath: '/login/student',
        },
        smsDeliveries,
        message: `${fullName} doimiy o'quvchi qilib ro'yxatga olindi (${studentCode}).`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/trials/:id/enroll]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "O'quvchini rasmiylashtirishda xatolik." });
    }
  });

  // ============================================================================
  // 14. FINANCE & TEACHER PAYROLL (GET /api/reception/finance, POST /payments)
  // ============================================================================
  app.get('/api/reception/finance', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const defaultMonth = getTashkentTimeMeta().tashkentDateIso.slice(0, 7);
      const rawMonth = strVal(req.query.month || defaultMonth);
      const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : defaultMonth;

      const [users, groups, enrollments, payments, parents, payoutCards, payoutTransfers] = await Promise.all([
        sbOptionalGet('users?select=*'),
        sbOptionalGet('groups?select=*'),
        sbOptionalGet('group_enrollments?select=*'),
        sbOptionalGet('student_tuition_payments?select=*&order=paid_at.desc&limit=1500'),
        sbOptionalGet('student_parent_contacts?select=*'),
        sbOptionalGet('teacher_payout_cards?select=*&order=is_primary.desc,created_at.desc&limit=300'),
        sbOptionalGet(`teacher_payout_transfers?billing_month=eq.${encodeURIComponent(month)}&select=*&order=created_at.desc&limit=300`),
      ]);

      const cardByTeacher = new Map<string, string>();
      for (const c of payoutCards) {
        const tid = strVal(c.teacher_id);
        const cnum = strVal(c.card_number);
        if (tid && cnum && !cardByTeacher.has(tid)) {
          cardByTeacher.set(tid, cnum);
        }
      }

      const transfersByTeacher = new Map<string, any[]>();
      for (const tr of payoutTransfers) {
        const tid = strVal(tr.teacher_id);
        if (!tid) continue;
        const arr = transfersByTeacher.get(tid) || [];
        arr.push({
          id: strVal(tr.id),
          amountUzs: Math.max(0, numVal(tr.amount_uzs, 0)),
          payoutCardNumber: strVal(tr.payout_card_number),
          note: strVal(tr.note),
          createdAt: strVal(tr.created_at),
        });
        transfersByTeacher.set(tid, arr);
      }

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);
      const groupById = new Map<string, any>();
      for (const g of groups) groupById.set(strVal(g.group_id), g);
      const parentByStudent = new Map<string, any>();
      for (const p of parents) parentByStudent.set(strVal(p.student_id), p);

      const monthPayments = payments.filter((p) => {
        const st = strVal(p.payment_status).toLowerCase();
        if (st === 'refunded' || st === 'pending' || st === 'rejected') return false;
        const bm = strVal(p.billing_month).slice(0, 7);
        const pa = firstNonEmpty(p.paid_at, p.created_at).slice(0, 7);
        return bm === month || pa === month;
      });

      const collectedTotalUzs = monthPayments.reduce(
        (sum, p) => sum + Math.max(0, numVal(p.paid_amount_som, 0)),
        0
      );

      let expectedTotalUzs = 0;
      let totalDebtUzs = 0;

      const paidByStudentGroupMonth = new Map<string, number>();
      const lastPaidByStudentGroup = new Map<string, string>();
      for (const p of monthPayments) {
        const sid = strVal(p.student_id);
        const gid = strVal(p.group_id);
        const key = `${sid}:${gid}`;
        paidByStudentGroupMonth.set(key, (paidByStudentGroupMonth.get(key) || 0) + Math.max(0, numVal(p.paid_amount_som, 0)));
        if (!lastPaidByStudentGroup.has(key)) {
          lastPaidByStudentGroup.set(key, firstNonEmpty(p.paid_at, p.created_at));
        }
      }

      const todayIso = getTashkentTimeMeta().tashkentDateIso;
      const paidStudents: any[] = [];
      const debtorStudents: any[] = [];
      const blackListStudents: any[] = [];
      const redListStudents: any[] = [];

      for (const enr of enrollments) {
        const sid = strVal(enr.student_id);
        const gid = strVal(enr.group_id);
        const stu = userById.get(sid);
        if (!stu || stu.is_active === false) continue;
        const grp = groupById.get(gid);
        const teacher = grp ? userById.get(strVal(grp.main_teacher_id)) : null;
        const parent = parentByStudent.get(sid) || {};
        const monthlyPrice = Math.max(0, numVal(grp?.monthly_price_som, 0));
        const debt = Math.max(0, numVal(enr.debt_amount_som, 0));
        const sgKey = `${sid}:${gid}`;
        const paidInMonth = paidByStudentGroupMonth.get(sgKey) || 0;
        const isRedList = boolVal(enr.is_red_list, false);
        const rawPayStatus = strVal(enr.payment_status).toLowerCase();
        const paidUntilStr = strVal(enr.paid_until_date || '').slice(0, 10);
        const isExpiredPaidUntil =
          /^\d{4}-\d{2}-\d{2}$/.test(paidUntilStr) && paidUntilStr < todayIso;
        const isUnpaid =
          debt > 0 ||
          rawPayStatus === 'overdue_locked' ||
          rawPayStatus === 'debtor' ||
          (isExpiredPaidUntil && paidInMonth <= 0) ||
          (paidInMonth <= 0 && rawPayStatus !== 'paid' && rawPayStatus !== 'trial_grace_3d');
        const effectiveDebt =
          debt > 0 ? debt : isUnpaid && monthlyPrice > paidInMonth ? Math.max(0, monthlyPrice - paidInMonth) : 0;
        const hasTelegramBot = Boolean(strVal(parent.parent_telegram_chat_id));

        expectedTotalUzs += monthlyPrice;
        totalDebtUzs += effectiveDebt;

        const row = {
          enrollmentId: strVal(enr.enrollment_id),
          studentId: sid,
          displayCode: strVal(stu.display_code || ''),
          fullName: cleanName(stu.full_name, "O'quvchi"),
          phone: strVal(stu.phone).startsWith('no-phone:') ? '' : strVal(stu.phone),
          parentName: firstNonEmpty(parent.father_name, parent.mother_name),
          parentPhone: firstNonEmpty(parent.father_phone, parent.mother_phone),
          hasTelegramBot,
          groupId: gid,
          groupCode: strVal(grp?.group_code || 'Guruhsiz'),
          teacherId: strVal(grp?.main_teacher_id || ''),
          teacherName: cleanName(teacher?.full_name, '—'),
          monthlyPriceUzs: monthlyPrice,
          paidThisMonthUzs: paidInMonth,
          debtAmountUzs: effectiveDebt,
          paymentStatus: isUnpaid ? 'overdue_locked' : rawPayStatus || 'paid',
          paidUntilDate: paidUntilStr,
          lastPaidAt: lastPaidByStudentGroup.get(sgKey) || '',
          isRedList,
          redListReason: strVal(enr.red_list_reason || ''),
          isBlackList: isUnpaid,
        };

        if (isRedList) redListStudents.push(row);
        if (isUnpaid) {
          debtorStudents.push(row);
          blackListStudents.push(row);
        } else {
          paidStudents.push(row);
        }
      }

      const teachers = users.filter((u) => {
        const r = strVal(u.role).toLowerCase();
        return (r === 'main_teacher' || r === 'support_teacher') && u.is_active !== false;
      });

      const teacherPayroll = teachers.map((t) => {
        const tid = strVal(t.user_id);
        const tGroups = groups
          .filter((g) => g.is_active !== false && strVal(g.main_teacher_id) === tid)
          .map((g) => ({
            id: strVal(g.group_id),
            groupCode: strVal(g.group_code),
            monthlyPriceSom: numVal(g.monthly_price_som, 0),
          }));
        const gIds = new Set(tGroups.map((g) => g.id));
        const tEnrs = enrollments.filter((e) => gIds.has(strVal(e.group_id)));
        const tPayments = monthPayments.filter(
          (p) => strVal(p.teacher_id) === tid || gIds.has(strVal(p.group_id))
        );
        const rawShare = t.base_salary_share_pct;
        const sharePct =
          rawShare !== null && rawShare !== undefined && rawShare !== '' && Number.isFinite(Number(rawShare))
            ? Number(rawShare)
            : 50;

        const baseRow = computeTeacherPayrollRow({
          teacherId: tid,
          displayCode: strVal(t.display_code || ''),
          fullName: cleanName(t.full_name, "O'qituvchi"),
          role: strVal(t.role).toLowerCase(),
          sharePct,
          groups: tGroups,
          enrollments: tEnrs,
          monthPayments: tPayments,
        });
        const teacherTransfers = transfersByTeacher.get(tid) || [];
        const paidOutThisMonthUzs = teacherTransfers.reduce((s, tr) => s + tr.amountUzs, 0);
        return {
          ...baseRow,
          payoutCardNumber: firstNonEmpty(t.payout_card_number, cardByTeacher.get(tid)),
          paidOutThisMonthUzs,
          remainingDueUzs: Math.max(0, baseRow.salaryDueUzs - paidOutThisMonthUzs),
          payoutTransfers: teacherTransfers,
        };
      });

      const totalTeacherPayrollUzs = teacherPayroll.reduce((s, r) => s + r.salaryDueUzs, 0);

      const recentPayments = monthPayments.slice(0, 60).map((p) => {
        const stu = userById.get(strVal(p.student_id));
        const grp = groupById.get(strVal(p.group_id));
        return {
          id: strVal(p.payment_id || p.id),
          studentId: strVal(p.student_id),
          studentName: strVal(stu?.full_name || "O'quvchi"),
          displayCode: strVal(stu?.display_code || ''),
          groupCode: strVal(grp?.group_code || ''),
          amountUzs: Math.max(0, numVal(p.paid_amount_som, 0)),
          method: firstNonEmpty(p.payment_method, 'cash'),
          billingMonth: firstNonEmpty(p.billing_month, month),
          note: strVal(p.receipt_note),
          paidAt: firstNonEmpty(p.paid_at, p.created_at),
        };
      });

      return res.json({
        ok: true,
        month,
        summary: {
          collectedTotalUzs,
          expectedTotalUzs,
          totalDebtUzs,
          totalTeacherPayrollUzs,
          paidCount: paidStudents.length,
          debtorCount: debtorStudents.length,
          blackListCount: blackListStudents.length,
          redListCount: redListStudents.length,
        },
        teacherPayroll,
        paidStudents,
        debtorStudents,
        blackListStudents,
        redListStudents,
        recentPayments,
      });
    } catch (err: any) {
      console.error('[GET /api/reception/finance]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Moliya ma'lumotlarini yuklashda xatolik." });
    }
  });

  app.post('/api/reception/finance/payments', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const studentId = strVal(body.studentId);
      const amountUzs = Math.round(Number(body.amountUzs ?? body.amount ?? 0));
      const method = firstNonEmpty(body.method, 'cash');
      const todayIso = getTashkentTimeMeta().tashkentDateIso;
      const rawBillingMonth = firstNonEmpty(body.billingMonth, todayIso.slice(0, 7));
      const billingMonthYm = /^\d{4}-\d{2}/.test(rawBillingMonth) ? rawBillingMonth.slice(0, 7) : todayIso.slice(0, 7);
      const billingMonthDate = `${billingMonthYm}-01`;
      const note = strVal(body.note);

      if (!studentId) return res.status(400).json({ ok: false, error: "O'quvchini tanlang." });
      if (!Number.isFinite(amountUzs) || amountUzs <= 0) {
        return res.status(400).json({ ok: false, error: "To'lov summasini to'g'ri kiriting." });
      }

      const actorRole = firstNonEmpty(actor.dbRole, actor.role, 'reception').toLowerCase();
      try {
        await assertMonthUnlocked(billingMonthYm);
      } catch (guardErr: any) {
        if (guardErr instanceof Phase3GuardError) {
          return res.status(guardErr.statusCode).json({ ok: false, code: guardErr.code, error: guardErr.message });
        }
        throw guardErr;
      }

      const enrs = await sbOptionalGet(
        `group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&select=*&limit=10`
      );
      const targetEnr =
        enrs.find((e) => strVal(e.group_id) === strVal(body.groupId)) || enrs[0] || null;
      if (!targetEnr || !strVal(targetEnr.enrollment_id) || !strVal(targetEnr.group_id)) {
        return res.status(400).json({ ok: false, error: "O'quvchi hali faol guruhga biriktirilmagan. Avval guruhga qo'shing." });
      }

      const groupId = strVal(targetEnr.group_id);
      const enrollmentId = strVal(targetEnr.enrollment_id);
      let teacherId = '';
      let branchId = '';
      let expectedAmount = amountUzs;
      const grpRows = await sbOptionalGet(
        `groups?group_id=eq.${encodeURIComponent(groupId)}&select=group_id,branch_id,main_teacher_id,monthly_price_som,teacher_share_pct&limit=1`
      );
      const grp = grpRows[0] || null;
      if (grp) {
        teacherId = strVal(grp.main_teacher_id);
        branchId = strVal(grp.branch_id);
        expectedAmount = Math.max(amountUzs, numVal(grp.monthly_price_som, amountUzs));
      }

      const monthsCovered = Math.max(1, Math.min(24, Number(body.monthsCovered || 1) || 1));
      const baseTs = Math.max(
        Date.now(),
        targetEnr.paid_until_date ? Date.parse(`${String(targetEnr.paid_until_date).slice(0, 10)}T00:00:00Z`) || 0 : 0
      );
      const nextPaidUntil = new Date(baseTs + monthsCovered * 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

      const explicitDiscount =
        body.discountPct !== undefined && body.discountPct !== null && String(body.discountPct).trim() !== ''
          ? Number(body.discountPct)
          : null;
      const discountPct =
        explicitDiscount !== null && Number.isFinite(explicitDiscount)
          ? explicitDiscount
          : expectedAmount > amountUzs
            ? Math.round(((expectedAmount - amountUzs) / expectedAmount) * 100)
            : 0;
      try {
        await assertDiscountWithinLimit(actorRole, discountPct);
      } catch (guardErr: any) {
        if (guardErr instanceof Phase3GuardError) {
          return res.status(guardErr.statusCode).json({ ok: false, code: guardErr.code, error: guardErr.message });
        }
        throw guardErr;
      }

      const paymentId = crypto.randomUUID();
      const payPayload: Record<string, any> = {
        payment_id: paymentId,
        student_id: studentId,
        group_id: groupId,
        enrollment_id: enrollmentId,
        teacher_id: nullIfEmpty(teacherId),
        branch_id: nullIfEmpty(branchId),
        paid_amount_som: amountUzs,
        expected_amount_som: expectedAmount,
        discount_pct: discountPct,
        payment_method: method,
        payment_status: 'paid',
        billing_month: billingMonthDate,
        coverage_start_date: todayIso,
        coverage_end_date: nextPaidUntil,
        receipt_note: note,
        recorded_by_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
        recorded_by_role: strVal(actor.dbRole || actor.role || 'reception'),
        paid_at: new Date().toISOString(),
      };

      const ins = await sbRest('POST', 'student_tuition_payments', payPayload, 'return=representation');
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "To'lovni saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      const prevDebt = Math.max(0, numVal(targetEnr.debt_amount_som, 0));
      const nextDebt = Math.max(0, prevDebt - amountUzs);
      const updEnr = await sbRest(
        'PATCH',
        `group_enrollments?enrollment_id=eq.${encodeURIComponent(enrollmentId)}`,
        {
          debt_amount_som: nextDebt,
          payment_status: nextDebt > 0 ? 'overdue_locked' : 'paid',
          paid_until_date: nextPaidUntil,
          last_payment_date: todayIso,
        },
        'return=minimal'
      );
      if (!updEnr.ok) {
        console.error('[POST /api/reception/finance/payments] enrollment PATCH failed:', updEnr.status, updEnr.errorText);
      }

      broadcastReceptionChange('finance');
      return res.json({
        ok: true,
        paymentId,
        paidUntilDate: nextPaidUntil,
        message: `${amountUzs.toLocaleString('uz-UZ')} so'm to'lov qabul qilindi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/finance/payments]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "To'lovni qayd etishda xatolik." });
    }
  });

  // Center Bank Card Settings (used live by Parent Telegram Bot)
  app.get('/api/reception/payment-settings', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const rows = await sbOptionalGet('center_payment_settings?id=eq.default&limit=1');
      const r = rows[0] || {};
      return res.json({
        ok: true,
        settings: {
          cardNumber: strVal(r.card_number),
          cardHolder: strVal(r.card_holder),
          bankName: strVal(r.bank_name),
          instructionsUz: firstNonEmpty(r.instructions_uz, "To'lovni amalga oshirgach, chek suratini shu botga yuboring."),
          monthlyDueDay: Math.max(1, Math.min(28, Number(r.monthly_due_day || 5))),
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Karta sozlamalarini yuklab bo‘lmadi.' });
    }
  });

  app.patch('/api/reception/payment-settings', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const payload = {
        id: 'default',
        card_number: strVal(body.cardNumber).trim(),
        card_holder: strVal(body.cardHolder).trim(),
        bank_name: strVal(body.bankName).trim(),
        instructions_uz: firstNonEmpty(body.instructionsUz, "To'lovni amalga oshirgach, chek suratini shu botga yuboring."),
        monthly_due_day: Math.max(1, Math.min(28, Number(body.monthlyDueDay || 5))),
        updated_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
        updated_at: new Date().toISOString(),
      };
      const upd = await sbRest('POST', 'center_payment_settings?on_conflict=id', payload, 'resolution=merge-duplicates,return=representation');
      if (!upd.ok) {
        return res.status(500).json({ ok: false, error: "Karta sozlamalarini saqlab bo'lmadi." });
      }
      broadcastDataChanged('finance', { action: 'payment_settings_updated' });
      return res.json({
        ok: true,
        message: 'Markaz kartasi sozlamalari saqlandi (Telegram bot darhol yangi kartani ko‘rsatadi).',
        settings: {
          cardNumber: payload.card_number,
          cardHolder: payload.card_holder,
          bankName: payload.bank_name,
          instructionsUz: payload.instructions_uz,
          monthlyDueDay: payload.monthly_due_day,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Karta sozlamalarini saqlashda xatolik.' });
    }
  });

  // Payment Receipt Submissions Queue (from Parent Telegram Bot)
  app.get('/api/reception/payment-receipts', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const status = strVal(req.query.status || 'all').toLowerCase();
      const [receipts, users, groups] = await Promise.all([
        sbOptionalGet(
          status && status !== 'all'
            ? `payment_receipt_submissions?status=eq.${encodeURIComponent(status)}&order=created_at.desc&limit=100`
            : 'payment_receipt_submissions?order=created_at.desc&limit=100'
        ),
        sbOptionalGet('users?select=user_id,full_name,display_code'),
        sbOptionalGet('groups?select=group_id,group_code'),
      ]);
      const uMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const gMap = new Map(groups.map((g) => [strVal(g.group_id), g]));
      return res.json({
        ok: true,
        items: receipts.map((r) => {
          const stu = uMap.get(strVal(r.student_id));
          const grp = gMap.get(strVal(r.group_id));
          return {
            id: strVal(r.id),
            studentId: strVal(r.student_id),
            studentName: cleanName(stu?.full_name || r.parent_name, "O'quvchi"),
            studentCode: strVal(stu?.display_code),
            groupId: strVal(r.group_id),
            groupCode: strVal(grp?.group_code || '—'),
            parentName: strVal(r.parent_name),
            parentPhone: strVal(r.parent_phone),
            parentTelegramChatId: strVal(r.parent_telegram_chat_id),
            amountUzs: numVal(r.amount_uzs, 0),
            billingMonth: strVal(r.billing_month),
            monthsCovered: Math.max(1, numVal(r.months_covered, 1)),
            isPrepayment: boolVal(r.is_prepayment, false),
            receiptUrl: (() => {
              const raw = strVal(r.receipt_url);
              if (raw.startsWith('/uploads/') && !raw.includes('sig=')) {
                return signLocalUploadUrl(path.basename(raw), 7 * 24 * 3600);
              }
              return raw;
            })(),
            note: strVal(r.note),
            status: strVal(r.status),
            reviewNote: strVal(r.review_note),
            createdAt: r.created_at,
            reviewedAt: r.reviewed_at,
          };
        }),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Cheklarni yuklab bo‘lmadi.' });
    }
  });

  app.post('/api/reception/payment-receipts/:id/decision', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const id = strVal(req.params.id);
      const decision = strVal(req.body?.decision).toLowerCase();
      const reviewNote = strVal(req.body?.note).trim();
      const overrideAmount = Math.round(Number(req.body?.amountUzs || 0));
      if (decision !== 'approved' && decision !== 'rejected') {
        return res.status(400).json({ ok: false, error: "decision 'approved' yoki 'rejected' bo'lishi kerak." });
      }

      const rows = await sbOptionalGet(`payment_receipt_submissions?id=eq.${encodeURIComponent(id)}&limit=1`);
      const receipt = rows[0];
      if (!receipt) return res.status(404).json({ ok: false, error: 'Chek topilmadi.' });
      if (strVal(receipt.status) !== 'pending') {
        return res.status(400).json({ ok: false, error: 'Bu chek allaqachon ko‘rib chiqilgan.' });
      }

      const amountUzs = overrideAmount > 0 ? overrideAmount : Math.max(0, numVal(receipt.amount_uzs, 0));
      const monthsCovered = Math.max(1, numVal(receipt.months_covered, 1));
      let linkedPaymentId: string | null = null;
      let nextPaidUntil = '';

      if (decision === 'approved') {
        if (!receipt.student_id) {
          return res.status(400).json({ ok: false, error: "Chek o'quvchiga biriktirilmagan. Avval o'quvchini aniqlang." });
        }
        if (amountUzs <= 0) {
          return res.status(400).json({ ok: false, error: "Tasdiqlashdan oldin to'lov summasini (> 0) kiriting." });
        }
      }

      if (decision === 'approved' && receipt.student_id && amountUzs > 0) {
        const todayIso = getTashkentTimeMeta().tashkentDateIso;
        const rawBm = firstNonEmpty(receipt.billing_month, todayIso.slice(0, 7));
        const billingMonthDate = `${/^\d{4}-\d{2}/.test(rawBm) ? rawBm.slice(0, 7) : todayIso.slice(0, 7)}-01`;
        try {
          await assertMonthUnlocked(billingMonthDate);
        } catch (guardErr: any) {
          if (guardErr instanceof Phase3GuardError) {
            return res.status(guardErr.statusCode).json({ ok: false, code: guardErr.code, error: guardErr.message });
          }
          throw guardErr;
        }
        const enrRows = await sbOptionalGet(
          `group_enrollments?student_id=eq.${encodeURIComponent(strVal(receipt.student_id))}${receipt.group_id ? `&group_id=eq.${encodeURIComponent(strVal(receipt.group_id))}` : ''}&limit=1`
        );
        const enr = enrRows[0];
        if (!enr || !strVal(enr.enrollment_id) || !strVal(enr.group_id)) {
          return res.status(400).json({ ok: false, error: "O'quvchining faol guruhi topilmadi. Avval guruhga biriktiring." });
        }
        const baseTs = Math.max(
          Date.now(),
          enr.paid_until_date ? Date.parse(`${String(enr.paid_until_date).slice(0, 10)}T00:00:00Z`) || 0 : 0
        );
        nextPaidUntil = new Date(baseTs + monthsCovered * 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

        linkedPaymentId = crypto.randomUUID();
        const payIns = await sbRest(
          'POST',
          'student_tuition_payments',
          {
            payment_id: linkedPaymentId,
            student_id: strVal(receipt.student_id),
            group_id: strVal(enr.group_id),
            enrollment_id: strVal(enr.enrollment_id),
            teacher_id: nullIfEmpty(receipt.teacher_id),
            billing_month: billingMonthDate,
            expected_amount_som: amountUzs,
            discount_pct: 0,
            paid_amount_som: amountUzs,
            payment_method: 'card',
            payment_status: 'paid',
            coverage_start_date: todayIso,
            coverage_end_date: nextPaidUntil,
            receipt_note: `TG chek tasdiqlandi (${monthsCovered} oy)${reviewNote ? ` • ${reviewNote}` : ''}`,
            recorded_by_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
            recorded_by_role: strVal(actor.dbRole || actor.role || 'reception'),
            paid_at: new Date().toISOString(),
          },
          'return=minimal'
        );
        if (!payIns.ok) {
          const { message } = formatSupabaseError(payIns, "To'lovni bazaga yozib bo'lmadi");
          return res.status(500).json({ ok: false, error: message });
        }

        const prevDebt = Math.max(0, numVal(enr.debt_amount_som, 0));
        const nextDebt = Math.max(0, prevDebt - amountUzs);
        await sbRest(
          'PATCH',
          `group_enrollments?enrollment_id=eq.${encodeURIComponent(strVal(enr.enrollment_id))}`,
          {
            debt_amount_som: nextDebt,
            payment_status: nextDebt > 0 ? 'overdue_locked' : 'paid',
            paid_until_date: nextPaidUntil,
            last_payment_date: todayIso,
          },
          'return=minimal'
        );
      }

      await sbRest(
        'PATCH',
        `payment_receipt_submissions?id=eq.${encodeURIComponent(id)}`,
        {
          status: decision,
          amount_uzs: amountUzs,
          review_note: reviewNote,
          reviewed_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
          reviewed_at: new Date().toISOString(),
          linked_payment_id: linkedPaymentId,
        },
        'return=minimal'
      );

      // Notify parent via real Telegram Bot
      const stuRows = receipt.student_id
        ? await sbOptionalGet(`users?user_id=eq.${encodeURIComponent(strVal(receipt.student_id))}&select=full_name&limit=1`)
        : [];
      const stuName = cleanName(stuRows[0]?.full_name || receipt.parent_name, "O'quvchi");
      const tgSent = await notifyParentReceiptDecisionTelegram({
        chatId: strVal(receipt.parent_telegram_chat_id),
        approved: decision === 'approved',
        studentName: stuName,
        amountUzs,
        monthsCovered,
        paidUntilDate: nextPaidUntil,
        note: reviewNote,
      }).catch(() => false);

      broadcastReceptionChange('finance');
      return res.json({
        ok: true,
        decision,
        telegramNotified: tgSent,
        message: decision === 'approved'
          ? `Chek tasdiqlandi (${amountUzs.toLocaleString('uz-UZ')} so'm to'lov qo'shildi)${tgSent ? " va ota-onaga Telegram xabar yuborildi." : '.'}`
          : `Chek rad etildi${tgSent ? " va ota-onaga Telegram xabar yuborildi." : '.'}`,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Chek qarorini saqlashda xatolik.' });
    }
  });

  app.post('/api/reception/finance/teacher-payout', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const teacherId = strVal(body.teacherId);
      const amountUzs = Math.round(Number(body.amountUzs ?? body.amount ?? 0));
      const billingMonth = firstNonEmpty(body.billingMonth, getTashkentTimeMeta().tashkentDateIso.slice(0, 7));
      const note = strVal(body.note);

      if (!teacherId) return res.status(400).json({ ok: false, error: 'Ustozni tanlang.' });
      if (!Number.isFinite(amountUzs) || amountUzs <= 0) {
        return res.status(400).json({ ok: false, error: "O'tkazma summasini to'g'ri kiriting." });
      }

      const [tRows, cardRows] = await Promise.all([
        sbOptionalGet(`users?user_id=eq.${encodeURIComponent(teacherId)}&select=user_id,full_name,payout_card_number&limit=1`),
        sbOptionalGet(`teacher_payout_cards?teacher_id=eq.${encodeURIComponent(teacherId)}&select=card_number&order=is_primary.desc,created_at.desc&limit=1`),
      ]);
      const teacher = tRows[0];
      if (!teacher) return res.status(404).json({ ok: false, error: 'Ustoz topilmadi.' });

      const payoutCardNumber = firstNonEmpty(
        strVal(body.payoutCardNumber || body.cardNumber).replace(/\s+/g, ''),
        teacher.payout_card_number,
        cardRows[0]?.card_number
      );
      const transferId = crypto.randomUUID();

      const ins = await sbRest(
        'POST',
        'teacher_payout_transfers',
        {
          id: transferId,
          teacher_id: teacherId,
          billing_month: billingMonth,
          amount_uzs: amountUzs,
          payout_card_number: payoutCardNumber,
          note,
          paid_by: nullIfEmpty(actor.uuid),
        },
        'return=representation'
      );
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Oylik o'tkazmasini saqlab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      await notifyUserInApp({
        userId: teacherId,
        groupId: null,
        type: 'salary_payout',
        title: `Oylik o'tkazildi: ${amountUzs.toLocaleString('uz-UZ')} so'm`,
        body: payoutCardNumber
          ? `${billingMonth} oyi uchun ${payoutCardNumber.slice(-4)} kartasiga o'tkazildi.${note ? ` ${note}` : ''}`
          : `${billingMonth} oyi uchun oylik to'lov qayd etildi.${note ? ` ${note}` : ''}`,
        actionUrl: '/app/cabinet',
      });

      broadcastReceptionChange('finance');
      return res.json({
        ok: true,
        transferId,
        payoutCardNumber,
        message: `${cleanName(teacher.full_name, 'Ustoz')}ga ${amountUzs.toLocaleString('uz-UZ')} so'm oylik o'tkazmasi qayd etildi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/finance/teacher-payout]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Oylik o'tkazmasini qayd etishda xatolik." });
    }
  });

  // ============================================================================
  // 14B. MONTHLY MOTIVATION COINS SYSTEM (GET /coins, POST /coins/budget, POST /coins/award)
  // ============================================================================
  app.get('/api/reception/coins', async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers.authorization || '').trim();
      const actor = await deps.verifyBearerWithGo(authHeader);
      if (!actor) {
        return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      }
      const actorRole = strVal(actor.dbRole || actor.role).toLowerCase();
      if (!isReceptionOrAdminRole(actorRole) && actorRole !== 'main_teacher' && actorRole !== 'support_teacher') {
        return res.status(403).json({ ok: false, error: "Tangalar tizimiga ruxsat yo'q." });
      }

      const defaultMonth = getTashkentTimeMeta().tashkentDateIso.slice(0, 7);
      const rawMonth = strVal(req.query.month || defaultMonth);
      const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : defaultMonth;

      const [users, groups, enrollments, budgets, overrides, ledger] = await Promise.all([
        sbOptionalGet('users?select=user_id,display_code,full_name,role,is_active'),
        sbOptionalGet('groups?select=group_id,group_code,main_teacher_id,support_teacher_id,is_active'),
        sbOptionalGet('group_enrollments?select=group_id,student_id'),
        sbOptionalGet(`center_coin_budgets?budget_month=eq.${encodeURIComponent(month)}&select=*&limit=1`),
        sbOptionalGet(`teacher_coin_allocations?budget_month=eq.${encodeURIComponent(month)}&select=*`),
        sbOptionalGet(`student_coin_ledger?budget_month=eq.${encodeURIComponent(month)}&select=*&order=created_at.desc&limit=500`),
      ]);

      const userById = new Map<string, any>();
      for (const u of users) userById.set(strVal(u.user_id), u);
      const groupById = new Map<string, any>();
      for (const g of groups) groupById.set(strVal(g.group_id), g);

      const totalBudgetCoins = Math.max(0, numVal(budgets[0]?.total_coins, 1000));
      const overrideByTeacher = new Map<string, { allocatedCoins: number; isManualOverride: boolean }>();
      for (const ov of overrides) {
        if (boolVal(ov.is_manual_override, false)) {
          overrideByTeacher.set(strVal(ov.teacher_id), {
            allocatedCoins: Math.max(0, numVal(ov.allocated_coins, 0)),
            isManualOverride: true,
          });
        }
      }

      const activeTeachers = users.filter((u) => {
        const r = strVal(u.role).toLowerCase();
        return (r === 'main_teacher' || r === 'support_teacher') && u.is_active !== false;
      });

      const teacherStudentCounts = new Map<string, number>();
      for (const t of activeTeachers) {
        const tid = strVal(t.user_id);
        const tGroupIds = new Set(
          groups
            .filter(
              (g) =>
                g.is_active !== false &&
                (strVal(g.main_teacher_id) === tid || strVal(g.support_teacher_id) === tid)
            )
            .map((g) => strVal(g.group_id))
        );
        const sIds = new Set<string>();
        for (const e of enrollments) {
          if (tGroupIds.has(strVal(e.group_id))) sIds.add(strVal(e.student_id));
        }
        teacherStudentCounts.set(tid, sIds.size);
      }

      const spentByTeacher = new Map<string, number>();
      const balanceByStudent = new Map<string, number>();
      for (const entry of ledger) {
        const delta = Number(entry.delta_coins) || 0;
        const sid = strVal(entry.student_id);
        const tid = strVal(entry.teacher_id);
        if (sid) balanceByStudent.set(sid, (balanceByStudent.get(sid) || 0) + delta);
        if (tid && delta > 0) spentByTeacher.set(tid, (spentByTeacher.get(tid) || 0) + delta);
      }

      const split = distributeMonthlyCoins(
        totalBudgetCoins,
        activeTeachers.map((t) => {
          const tid = strVal(t.user_id);
          const ov = overrideByTeacher.get(tid);
          return {
            teacherId: tid,
            studentsCount: teacherStudentCounts.get(tid) || 0,
            manualOverrideCoins: ov ? ov.allocatedCoins : null,
          };
        })
      );
      const splitByTeacher = new Map<string, any>();
      for (const s of split) splitByTeacher.set(s.teacherId, s);

      const teacherAllocations = activeTeachers.map((t) => {
        const tid = strVal(t.user_id);
        const alloc = splitByTeacher.get(tid) || { allocatedCoins: 0, sharePct: 0, isManualOverride: false };
        const awardedCoins = spentByTeacher.get(tid) || 0;
        return {
          teacherId: tid,
          displayCode: strVal(t.display_code || ''),
          fullName: cleanName(t.full_name, "O'qituvchi"),
          role: strVal(t.role).toLowerCase(),
          studentsCount: teacherStudentCounts.get(tid) || 0,
          allocatedCoins: alloc.allocatedCoins,
          awardedCoins,
          remainingCoins: Math.max(0, alloc.allocatedCoins - awardedCoins),
          sharePct: alloc.sharePct,
          isManualOverride: alloc.isManualOverride,
        };
      });

      const activeStudents = users.filter(
        (u) => strVal(u.role).toLowerCase() === 'student' && u.is_active !== false
      );
      const groupByStudent = new Map<string, string>();
      for (const e of enrollments) {
        const sid = strVal(e.student_id);
        if (!groupByStudent.has(sid)) {
          groupByStudent.set(sid, strVal(groupById.get(strVal(e.group_id))?.group_code || 'Guruhsiz'));
        }
      }

      const studentLeaderboard = activeStudents
        .map((s) => {
          const sid = strVal(s.user_id);
          return {
            studentId: sid,
            displayCode: strVal(s.display_code || ''),
            fullName: cleanName(s.full_name, "O'quvchi"),
            groupCode: groupByStudent.get(sid) || 'Guruhsiz',
            coinsBalance: balanceByStudent.get(sid) || 0,
          };
        })
        .sort((a, b) => b.coinsBalance - a.coinsBalance || a.fullName.localeCompare(b.fullName));

      const recentLedger = ledger.slice(0, 60).map((entry) => {
        const stu = userById.get(strVal(entry.student_id));
        const tea = userById.get(strVal(entry.teacher_id));
        const grp = groupById.get(strVal(entry.group_id));
        return {
          id: strVal(entry.id),
          studentId: strVal(entry.student_id),
          studentName: cleanName(stu?.full_name, "O'quvchi"),
          teacherName: cleanName(tea?.full_name, 'Reception'),
          groupCode: strVal(grp?.group_code || ''),
          deltaCoins: Number(entry.delta_coins) || 0,
          reason: strVal(entry.reason || ''),
          createdAt: strVal(entry.created_at),
        };
      });

      return res.json({
        ok: true,
        month,
        totalBudgetCoins,
        totalAwardedCoins: teacherAllocations.reduce((s, t) => s + t.awardedCoins, 0),
        teacherAllocations,
        studentLeaderboard,
        recentLedger,
      });
    } catch (err: any) {
      console.error('[GET /api/reception/coins]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Tangalar tizimi ma'lumotlarini yuklashda xatolik." });
    }
  });

  app.post('/api/reception/coins/budget', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const defaultMonth = getTashkentTimeMeta().tashkentDateIso.slice(0, 7);
      const month = /^\d{4}-\d{2}$/.test(strVal(body.month)) ? strVal(body.month) : defaultMonth;
      const totalCoins = Math.max(0, Math.min(1000000, Math.round(Number(body.totalCoins ?? 1000) || 0)));

      const existing = await sbOptionalGet(
        `center_coin_budgets?budget_month=eq.${encodeURIComponent(month)}&select=id&limit=1`
      );
      if (existing.length > 0) {
        await sbRest(
          'PATCH',
          `center_coin_budgets?budget_month=eq.${encodeURIComponent(month)}`,
          { total_coins: totalCoins, updated_by: nullIfEmpty(actor.uuid), updated_at: new Date().toISOString() },
          'return=minimal'
        );
      } else {
        await sbRest(
          'POST',
          'center_coin_budgets',
          {
            id: crypto.randomUUID(),
            budget_month: month,
            total_coins: totalCoins,
            updated_by: nullIfEmpty(actor.uuid),
          },
          'return=minimal'
        );
      }

      if (body.resetOverrides) {
        await sbRest(
          'DELETE',
          `teacher_coin_allocations?budget_month=eq.${encodeURIComponent(month)}`,
          undefined,
          'return=minimal'
        ).catch(() => {});
      }

      if (Array.isArray(body.teacherOverrides)) {
        for (const ov of body.teacherOverrides) {
          const tid = strVal(ov?.teacherId);
          if (!tid) continue;
          const alloc = Math.max(0, Math.round(Number(ov?.allocatedCoins) || 0));
          const exOv = await sbOptionalGet(
            `teacher_coin_allocations?budget_month=eq.${encodeURIComponent(month)}&teacher_id=eq.${encodeURIComponent(tid)}&select=id&limit=1`
          );
          if (exOv.length > 0) {
            await sbRest(
              'PATCH',
              `teacher_coin_allocations?budget_month=eq.${encodeURIComponent(month)}&teacher_id=eq.${encodeURIComponent(tid)}`,
              { allocated_coins: alloc, is_manual_override: true, updated_at: new Date().toISOString() },
              'return=minimal'
            );
          } else {
            await sbRest(
              'POST',
              'teacher_coin_allocations',
              {
                id: crypto.randomUUID(),
                budget_month: month,
                teacher_id: tid,
                allocated_coins: alloc,
                is_manual_override: true,
              },
              'return=minimal'
            );
          }
        }
      }

      broadcastReceptionChange('coins');
      return res.json({
        ok: true,
        month,
        totalBudgetCoins: totalCoins,
        message: `${month} oyi uchun tanga limiti ${totalCoins.toLocaleString('uz-UZ')} tanga qilib saqlandi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/coins/budget]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Tanga limitini saqlashda xatolik.' });
    }
  });

  app.post('/api/reception/coins/award', jsonParser, async (req: Request, res: Response) => {
    try {
      const authHeader = String(req.headers.authorization || '').trim();
      const actor = await deps.verifyBearerWithGo(authHeader);
      if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      const actorRole = strVal(actor.dbRole || actor.role).toLowerCase();
      if (!isReceptionOrAdminRole(actorRole) && actorRole !== 'main_teacher' && actorRole !== 'support_teacher') {
        return res.status(403).json({ ok: false, error: "Tanga berish huquqi yo'q." });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const studentId = strVal(body.studentId);
      const deltaCoins = Math.round(Number(body.deltaCoins ?? body.coins ?? 0));
      const reason = firstNonEmpty(body.reason, deltaCoins > 0 ? 'Darsda faollik uchun' : "Sovg'aga almashtirildi");
      const defaultMonth = getTashkentTimeMeta().tashkentDateIso.slice(0, 7);
      const month = /^\d{4}-\d{2}$/.test(strVal(body.month)) ? strVal(body.month) : defaultMonth;
      const teacherId =
        actorRole === 'main_teacher' || actorRole === 'support_teacher'
          ? strVal(actor.uuid)
          : firstNonEmpty(body.teacherId, actor.uuid);
      const groupId = strVal(body.groupId);

      if (!studentId) return res.status(400).json({ ok: false, error: "O'quvchini tanlang." });
      if (!Number.isFinite(deltaCoins) || deltaCoins === 0 || Math.abs(deltaCoins) > 5000) {
        return res.status(400).json({ ok: false, error: "Tanga miqdorini to'g'ri kiriting." });
      }

      // Teachers may only award/adjust coins for students enrolled in their own groups
      if (actorRole === 'main_teacher' || actorRole === 'support_teacher') {
        const myUuid = strVal(actor.uuid);
        const [enrs, myGroups] = await Promise.all([
          sbOptionalGet(`group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&left_at=is.null&select=group_id`),
          sbOptionalGet(`groups?or=(main_teacher_id.eq.${encodeURIComponent(myUuid)},support_teacher_id.eq.${encodeURIComponent(myUuid)},third_teacher_id.eq.${encodeURIComponent(myUuid)})&select=group_id`),
        ]);
        const myGroupIds = new Set(myGroups.map((g) => strVal(g.group_id)));
        const teachesStudent = enrs.some((e) => myGroupIds.has(strVal(e.group_id)));
        if (!teachesStudent) {
          return res.status(403).json({ ok: false, error: "Faqat o'z guruhingizdagi o'quvchilarga tanga bera olasiz." });
        }
      }

      // Enforce teacher monthly coin budget allocation when awarding positive coins
      if (deltaCoins > 0 && teacherId) {
        const [ovRows, spentRows] = await Promise.all([
          sbOptionalGet(`teacher_coin_allocations?budget_month=eq.${encodeURIComponent(month)}&teacher_id=eq.${encodeURIComponent(teacherId)}&is_manual_override=eq.true&select=allocated_coins&limit=1`),
          sbOptionalGet(`student_coin_ledger?budget_month=eq.${encodeURIComponent(month)}&teacher_id=eq.${encodeURIComponent(teacherId)}&select=delta_coins`),
        ]);
        const cap = ovRows[0] ? numVal(ovRows[0].allocated_coins, 0) : null;
        if (cap !== null) {
          const spent = spentRows.reduce((s, r) => s + Math.max(0, numVal(r.delta_coins, 0)), 0);
          if (spent + deltaCoins > cap) {
            return res.status(400).json({
              ok: false,
              error: `Ustozning oylik tanga limiti yetarli emas (qoldiq: ${Math.max(0, cap - spent)} tanga). Avval limitni oshiring.`,
            });
          }
        }
      }

      const entryId = crypto.randomUUID();
      const ins = await sbRest(
        'POST',
        'student_coin_ledger',
        {
          id: entryId,
          student_id: studentId,
          teacher_id: nullIfEmpty(teacherId),
          group_id: nullIfEmpty(groupId),
          budget_month: month,
          delta_coins: deltaCoins,
          reason,
        },
        'return=representation'
      );
      if (!ins.ok) {
        const { httpStatus, message } = formatSupabaseError(ins, "Tangani yozib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      await notifyUserInApp({
        userId: studentId,
        groupId: nullIfEmpty(groupId),
        type: 'coin_award',
        title: deltaCoins > 0 ? `+${deltaCoins} tanga qo'shildi!` : `${deltaCoins} tanga ishlatildi`,
        body: reason,
        actionUrl: '/student/progress',
      });

      broadcastReceptionChange('coins');
      // Keep canonical coins_ledger + users.total_coins in sync (using real PK ledger_id & awarded_by_teacher_id)
      try {
        await sbRest(
          'POST',
          'coins_ledger',
          {
            ledger_id: crypto.randomUUID(),
            student_id: studentId,
            group_id: nullIfEmpty(groupId),
            awarded_by_teacher_id: nullIfEmpty(teacherId),
            delta_coins: deltaCoins,
            reason_text: reason,
          },
          'return=minimal'
        );
        const stuRows = await sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=total_coins&limit=1`);
        const nextCoins = Math.max(0, Number(stuRows[0]?.total_coins || 0) + deltaCoins);
        await sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(studentId)}`, { total_coins: nextCoins }, 'return=minimal');
      } catch {
        // non-fatal sync
      }
      return res.json({
        ok: true,
        id: entryId,
        deltaCoins,
        message:
          deltaCoins > 0
            ? `O'quvchiga +${deltaCoins} tanga berildi.`
            : `O'quvchi hisobidan ${Math.abs(deltaCoins)} tanga yechib olindi.`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/coins/award]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Tanga yozishda xatolik yuz berdi.' });
    }
  });

  // ============================================================================
  // 15. CENTER LIBRARY (GET /api/reception/library, POST /library/assign)
  // ============================================================================
  app.get('/api/reception/library', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const [libraryBooks, groups, unitProgressRows, libraryMaterials, actorCenterRows] = await Promise.all([
        sbOptionalGet('library_books?select=*&order=created_at.desc&limit=400'),
        sbOptionalGet('groups?select=group_id,group_code,level,main_teacher_id,current_unit_code,is_active'),
        sbOptionalGet('group_unit_progress?select=*&order=updated_at.desc&limit=400'),
        sbOptionalGet('library_materials?select=*&order=created_at.desc&limit=400'),
        actor?.uuid && isUUID(strVal(actor.uuid))
          ? sbOptionalGet(`users?user_id=eq.${encodeURIComponent(strVal(actor.uuid))}&select=center_id&limit=1`)
          : Promise.resolve([]),
      ]);
      const actorCenterId = strVal(actorCenterRows?.[0]?.center_id || '');
      let usePlatformCatalog = true;
      if (actorCenterId) {
        const cRows = await sbOptionalGet(
          `centers?center_id=eq.${encodeURIComponent(actorCenterId)}&select=use_platform_catalog&limit=1`
        );
        if (cRows[0] && cRows[0].use_platform_catalog === false) {
          usePlatformCatalog = false;
        }
      }

      const groupById = new Map<string, any>();
      const groupByCode = new Map<string, any>();
      for (const g of groups) {
        groupById.set(strVal(g.group_id), g);
        groupByCode.set(strVal(g.group_code), g);
      }

      const assignedGroupsByTitle = new Map<string, Array<{ groupId: string; groupCode: string; currentUnit: string }>>();
      for (const p of unitProgressRows) {
        const bt = strVal(p.book_title).toLowerCase();
        const bid = strVal(p.book_id);
        const grp = groupById.get(strVal(p.group_id)) || groupByCode.get(strVal(p.group_id));
        if (!grp) continue;
        const entry = {
          groupId: strVal(grp.group_id),
          groupCode: strVal(grp.group_code),
          currentUnit: p.current_unit ? `Unit ${p.current_unit}` : strVal(grp.current_unit_code || 'Unit 1'),
        };
        if (bt) {
          const list = assignedGroupsByTitle.get(bt) || [];
          if (!list.some((x) => x.groupId === entry.groupId)) list.push(entry);
          assignedGroupsByTitle.set(bt, list);
        }
        if (bid) {
          const list = assignedGroupsByTitle.get(bid) || [];
          if (!list.some((x) => x.groupId === entry.groupId)) list.push(entry);
          assignedGroupsByTitle.set(bid, list);
        }
      }

      const uploadedCoursebooks: any[] = [];
      const librarySectionBooks: any[] = [];
      for (const b of libraryBooks) {
        if (actorCenterId && b.center_id && strVal(b.center_id) !== actorCenterId) continue;
        const gid = strVal(b.group_id);
        const grp = groupById.get(gid) || groupByCode.get(gid);
        const assigned = [
          ...(assignedGroupsByTitle.get(strVal(b.id)) || []),
          ...(assignedGroupsByTitle.get(strVal(b.title).toLowerCase()) || []),
        ];
        if (grp && !assigned.some((x) => x.groupId === strVal(grp.group_id))) {
          assigned.push({
            groupId: strVal(grp.group_id),
            groupCode: strVal(grp.group_code),
            currentUnit: strVal(grp.current_unit_code || 'Unit 1'),
          });
        }
        const uniqueAssigned = Array.from(new Map(assigned.map((a) => [a.groupId, a])).values());
        const explicitCategory = strVal(b.book_category).toLowerCase();
        const isLibraryItem = explicitCategory === 'library';
        const isCatalogCopy = Boolean(strVal(b.catalog_slug)) && !isLibraryItem;
        const itemObj = {
          id: strVal(b.id),
          source: 'uploaded',
          title: strVal(b.title),
          level: strVal(b.level || (isLibraryItem ? 'Kutubxona' : 'Darslik')),
          totalUnits: numVal(b.total_units, 12) || 12,
          filePath: strVal(b.file_path),
          catalogSlug: strVal(b.catalog_slug),
          isCenterBook: boolVal(b.is_center_book, false),
          bookCategory: isLibraryItem ? 'library' : 'coursebook',
          ownerUserId: strVal(b.teacher_id),
          createdAt: strVal(b.created_at),
          assignedGroups: uniqueAssigned,
        };
        if (isLibraryItem) {
          librarySectionBooks.push(itemObj);
        } else if (!isCatalogCopy) {
          // Exclude duplicate group-attached copies of canonical catalog books from "Yuklangan darsliklar"
          uploadedCoursebooks.push(itemObj);
        }
      }

      const catalogItems = usePlatformCatalog
        ? (CATALOG_BOOKS || []).map((cb: any) => {
            const assigned = [
              ...(assignedGroupsByTitle.get(strVal(cb.slug)) || []),
              ...(assignedGroupsByTitle.get(strVal(cb.id)) || []),
              ...(assignedGroupsByTitle.get(strVal(cb.title).toLowerCase()) || []),
            ];
            const uniqueAssigned = Array.from(new Map(assigned.map((a) => [a.groupId, a])).values());
            return {
              id: strVal(cb.slug || cb.id),
              source: 'catalog',
              title: strVal(cb.title),
              level: strVal(cb.level || cb.category || 'Katalog'),
              totalUnits: Array.isArray(cb.units) && cb.units.length > 0 ? cb.units.length : 12,
              filePath: strVal(cb.r2Key || cb.fileName || ''),
              isCenterBook: true,
              bookCategory: 'coursebook',
              createdAt: '',
              assignedGroups: uniqueAssigned,
            };
          })
        : [];

      const materialItems = (libraryMaterials || [])
        .filter((m: any) => !actorCenterId || !m.center_id || strVal(m.center_id) === actorCenterId)
        .map((m: any) => ({
        id: strVal(m.material_id),
        source: 'library_material',
        kind: firstNonEmpty(m.kind, 'book'),
        title: strVal(m.title),
        level: firstNonEmpty(m.level_label, 'Kutubxona'),
        authorName: firstNonEmpty(m.author_name, 'Ustoz'),
        ownerUserId: strVal(m.author_user_id),
        totalUnits: numVal(m.pages_count, 1) || 1,
        filePath: strVal(m.file_url),
        coverUrl: strVal(m.cover_url),
        isCenterBook: strVal(m.source_type) === 'center',
        bookCategory: 'library',
        createdAt: strVal(m.created_at),
        assignedGroups: [],
      }));

      const allLibraryItems = [...librarySectionBooks, ...materialItems];
      return res.json({
        ok: true,
        usePlatformCatalog,
        catalogBooks: catalogItems,
        uploadedBooks: uploadedCoursebooks,
        libraryMaterials: allLibraryItems,
        items: [...catalogItems, ...uploadedCoursebooks, ...allLibraryItems],
      });
    } catch (err: any) {
      console.error('[GET /api/reception/library]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Markaz kutubxonasini yuklashda xatolik." });
    }
  });

  app.patch('/api/reception/library/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const bookId = strVal(req.params.id);
      if (!bookId) return res.status(400).json({ ok: false, error: 'Kitob ID kerak.' });

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch: Record<string, any> = {};
      if (body.title !== undefined) {
        const t = strVal(body.title);
        if (t.length < 2) return res.status(400).json({ ok: false, error: 'Kitob nomini kiriting.' });
        patch.title = t;
      }
      if (body.level !== undefined) patch.level = strVal(body.level);
      if (body.totalUnits !== undefined) {
        patch.total_units = Math.max(1, Math.min(60, Number(body.totalUnits) || 12));
      }
      if (body.bookCategory !== undefined) {
        const cat = strVal(body.bookCategory).toLowerCase() === 'library' ? 'library' : 'coursebook';
        patch.book_category = cat;
      }

      let upd = await sbRest('PATCH', `library_books?id=eq.${encodeURIComponent(bookId)}`, patch, 'return=minimal');
      if (!upd.ok && patch.book_category !== undefined && isMissingColumnErr(upd.errorText)) {
        const { book_category: _ign, ...rest } = patch;
        upd = await sbRest('PATCH', `library_books?id=eq.${encodeURIComponent(bookId)}`, rest, 'return=minimal');
      }
      if (!upd.ok) {
        const { httpStatus, message } = formatSupabaseError(upd, "Kitob ma'lumotlarini yangilab bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      broadcastWsEvent('library:updated', { action: 'updated', bookId, ts: new Date().toISOString() });
      broadcastReceptionChange('library');
      return res.json({ ok: true, message: 'Kitob yangilandi.' });
    } catch (err: any) {
      console.error('[PATCH /api/reception/library/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Kitobni yangilashda xatolik.' });
    }
  });

  app.delete('/api/reception/library/:id', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const bookId = strVal(req.params.id);
      const source = strVal(req.query.source || '');
      if (!bookId) return res.status(400).json({ ok: false, error: 'Kitob ID kerak.' });

      const actorRole = strVal(actor.dbRole || actor.role).toLowerCase();
      const isElevatedAdmin = ['admin', 'director', 'super_admin', 'owner'].includes(actorRole);

      if (source === 'library_material') {
        const matRows = await sbOptionalGet(
          `library_materials?material_id=eq.${encodeURIComponent(bookId)}&select=material_id,author_user_id&limit=1`
        );
        const mat = matRows[0];
        if (!mat) return res.status(404).json({ ok: false, error: 'Material topilmadi.' });
        const ownerId = strVal(mat.author_user_id);
        if (!isElevatedAdmin && (!ownerId || ownerId !== strVal(actor.uuid))) {
          return res.status(403).json({
            ok: false,
            error: "Faqat ushbu material egasi yoki direktor/admin o'chira oladi.",
          });
        }
        const delMat = await sbRest(
          'DELETE',
          `library_materials?material_id=eq.${encodeURIComponent(bookId)}`,
          undefined,
          'return=minimal'
        );
        if (!delMat.ok) {
          const { httpStatus, message } = formatSupabaseError(delMat, "Materialni o'chirib bo'lmadi");
          return res.status(httpStatus).json({ ok: false, error: message });
        }
        broadcastWsEvent('library:updated', { action: 'deleted', bookId, ts: new Date().toISOString() });
        broadcastReceptionChange('library');
        return res.json({ ok: true, message: "Material kutubxonadan o'chirildi." });
      }

      const bkRows = await sbOptionalGet(
        `library_books?id=eq.${encodeURIComponent(bookId)}&select=id,teacher_id&limit=1`
      );
      if (bkRows[0]) {
        const ownerId = strVal(bkRows[0].teacher_id);
        if (!isElevatedAdmin && ownerId && ownerId !== strVal(actor.uuid)) {
          return res.status(403).json({
            ok: false,
            error: "Faqat ushbu kitob egasi yoki direktor/admin o'chira oladi.",
          });
        }
      }

      const del = await sbRest(
        'DELETE',
        `library_books?id=eq.${encodeURIComponent(bookId)}`,
        undefined,
        'return=minimal'
      );
      if (!del.ok) {
        const { httpStatus, message } = formatSupabaseError(del, "Kitobni o'chirib bo'lmadi");
        return res.status(httpStatus).json({ ok: false, error: message });
      }

      broadcastWsEvent('library:updated', { action: 'deleted', bookId, ts: new Date().toISOString() });
      broadcastReceptionChange('library');
      return res.json({ ok: true, message: "Kitob kutubxonadan o'chirildi." });
    } catch (err: any) {
      console.error('[DELETE /api/reception/library/:id]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Kitobni o'chirishda xatolik." });
    }
  });

  app.post('/api/reception/library/assign', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const bookId = strVal(body.bookId);
      const bookTitle = strVal(body.bookTitle);
      const groupId = strVal(body.groupId);
      const startingUnit = Math.max(1, Math.min(60, Number(body.startingUnit || 1) || 1));
      const totalUnits = Math.max(1, Math.min(60, Number(body.totalUnits || 12) || 12));

      if (!groupId || (!bookId && !bookTitle)) {
        return res.status(400).json({ ok: false, error: 'Kitob va guruh tanlanishi shart.' });
      }

      const grpRows = await sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(groupId)}&select=*&limit=1`);
      const grp = grpRows[0];
      if (!grp) return res.status(404).json({ ok: false, error: 'Guruh topilmadi.' });

      const catalogMatch = (CATALOG_BOOKS || []).find(
        (cb: any) => strVal(cb.id) === bookId || strVal(cb.title).toLowerCase() === bookTitle.toLowerCase()
      );
      const resolvedTitle = firstNonEmpty(bookTitle, catalogMatch?.title, 'Darslik');
      const resolvedUnits =
        Array.isArray(catalogMatch?.units) && catalogMatch.units.length > 0
          ? catalogMatch.units.length
          : totalUnits;
      const teacherId = firstNonEmpty(grp.main_teacher_id, actor.uuid);

      // Update groups.current_unit_code + group_unit_progress
      await sbRest(
        'PATCH',
        `groups?group_id=eq.${encodeURIComponent(groupId)}`,
        { current_unit_code: `Unit ${startingUnit}` },
        'return=minimal'
      ).catch(() => {});

      const existingProg = await sbOptionalGet(
        `group_unit_progress?group_id=eq.${encodeURIComponent(groupId)}&select=id&limit=1`
      );
      const progPayload = {
        teacher_id: teacherId,
        group_id: groupId,
        book_id: bookId || resolvedTitle,
        book_title: resolvedTitle,
        current_unit: startingUnit,
        total_units: resolvedUnits,
        updated_at: new Date().toISOString(),
      };
      if (existingProg.length > 0) {
        await sbRest(
          'PATCH',
          `group_unit_progress?id=eq.${encodeURIComponent(strVal(existingProg[0].id))}`,
          progPayload,
          'return=minimal'
        );
      } else {
        await sbRest(
          'POST',
          'group_unit_progress',
          { id: crypto.randomUUID(), ...progPayload, completed_units: [], extra_units: [] },
          'return=minimal'
        );
      }

      broadcastWsEvent('library:updated', { action: 'assigned', groupId, bookTitle: resolvedTitle, ts: new Date().toISOString() });
      broadcastReceptionChange('library');
      return res.json({
        ok: true,
        message: `"${resolvedTitle}" kitobi ${strVal(grp.group_code)} guruhiga biriktirildi (Unit ${startingUnit}).`,
      });
    } catch (err: any) {
      console.error('[POST /api/reception/library/assign]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Kitobni guruhga biriktirishda xatolik." });
    }
  });

  // ============================================================================
  // GET /api/reception/schedule?date=YYYY-MM-DD (Bugungi darslar & Xonalar bandligi)
  // ============================================================================
  app.get('/api/reception/schedule', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const requestedDate = strVal(req.query.date);
      const snapshot = await loadReceptionScheduleSnapshot(requestedDate || undefined);
      return res.json({ ok: true, ...snapshot });
    } catch (err: any) {
      console.error('[GET /api/reception/schedule]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Bugungi darslar jadvalini yuklashda xatolik." });
    }
  });

  // ============================================================================
  // POST /api/reception/students/:id/link-parent-bot
  // Reception manually links a parent phone / Telegram chat ID to a student so
  // payment reminders, attendance alerts, and bot chat work automatically.
  // ============================================================================
  app.post('/api/reception/students/:id/link-parent-bot', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const studentId = strVal(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const parentName = firstNonEmpty(body.parentName, 'Ota-ona').slice(0, 80);
      const rawPhone = strVal(body.parentPhone || body.phone);
      const phone = normalizeStrictUzPhone(rawPhone) || normalizeUzPhone(rawPhone);
      const tgUsername = strVal(body.parentTelegram || body.telegramUsername).replace(/^@/, '');
      const tgChatId = strVal(body.telegramChatId || body.chatId).replace(/[^\d-]/g, '');

      if (!phone) {
        return res.status(400).json({ ok: false, error: "Ota-onaning telefon raqamini kiriting." });
      }
      const existing = await sbOptionalGet(
        `student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}&limit=1`
      );
      const patch: Record<string, any> = {
        father_name: firstNonEmpty(existing[0]?.father_name, parentName),
        father_phone: firstNonEmpty(existing[0]?.father_phone, phone),
        parent_telegram: tgUsername || strVal(existing[0]?.parent_telegram),
        parent_telegram_chat_id: tgChatId || strVal(existing[0]?.parent_telegram_chat_id),
        updated_at: new Date().toISOString(),
      };
      if (existing[0]) {
        const extras = Array.isArray(existing[0].extra_phones) ? [...existing[0].extra_phones] : [];
        const d9 = digitsOnly(phone).slice(-9);
        if (d9 && !extras.some((p: any) => digitsOnly(typeof p === 'string' ? p : strVal(p?.phone)).slice(-9) === d9)) {
          extras.push({ phone, label: parentName, addedAt: new Date().toISOString() });
        }
        patch.extra_phones = extras;
        await sbRest('PATCH', `student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}`, patch, 'return=minimal');
      } else {
        await sbRest('POST', 'student_parent_contacts', {
          student_id: studentId,
          ...patch,
          extra_phones: [{ phone, label: parentName, addedAt: new Date().toISOString() }],
        }, 'return=minimal');
      }

      if (tgChatId) {
        await sbRest('POST', 'telegram_bot_sessions?on_conflict=chat_id', {
          chat_id: tgChatId,
          linked_phone: phone,
          parent_name: parentName,
          linked_student_ids: [studentId],
          active_student_id: studentId,
          state: 'idle',
          updated_at: new Date().toISOString(),
        }, 'resolution=merge-duplicates,return=minimal').catch(() => {});
      }

      broadcastDataChanged('students', { action: 'parent_bot_linked', studentId });
      return res.json({
        ok: true,
        message: tgChatId
          ? "Ota-ona Telegram botga ulandi — endi eslatma va xabarlar avtomatik boradi."
          : "Ota-ona raqami saqlandi. Ota-ona botga shu raqamni yuborishi bilan o'quvchiga avtomatik ulanadi.",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Ulashda xatolik." });
    }
  });

  // ============================================================================
  // GET / PATCH /api/reception/parent-change-requests (Telegram Bot Schedule/Group Requests)
  // ============================================================================
  app.get('/api/reception/parent-change-requests', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const [reqs, users, groups] = await Promise.all([
        sbOptionalGet('parent_change_requests?order=created_at.desc&limit=100'),
        sbOptionalGet('users?select=user_id,full_name,display_code'),
        sbOptionalGet('groups?select=group_id,group_code'),
      ]);
      const uMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const gMap = new Map(groups.map((g) => [strVal(g.group_id), g]));
      return res.json({
        ok: true,
        items: reqs.map((r) => {
          const stu = uMap.get(strVal(r.student_id));
          const grp = gMap.get(strVal(r.group_id));
          return {
            id: strVal(r.id),
            studentId: strVal(r.student_id),
            studentName: cleanName(stu?.full_name || r.parent_name, "O'quvchi"),
            studentCode: strVal(stu?.display_code || ''),
            groupCode: strVal(grp?.group_code || '—'),
            parentName: strVal(r.parent_name),
            parentPhone: strVal(r.parent_phone),
            parentTelegramChatId: strVal(r.parent_telegram_chat_id),
            requestType: strVal(r.request_type || 'schedule_change'),
            messageText: strVal(r.message_text),
            status: strVal(r.status || 'open'),
            replyText: strVal(r.reply_text || ''),
            createdAt: strVal(r.created_at),
          };
        }),
      });
    } catch (err: any) {
      console.error('[GET /api/reception/parent-change-requests]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Ota-onalar so'rovlarini yuklab bo'lmadi." });
    }
  });

  app.patch('/api/reception/parent-change-requests/:id', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const id = strVal(req.params.id);
      const status = firstNonEmpty(req.body?.status, 'resolved');
      const replyText = strVal(req.body?.replyText).trim();
      const rows = await sbOptionalGet(`parent_change_requests?id=eq.${encodeURIComponent(id)}&limit=1`);
      const existing = rows[0];
      if (!existing) return res.status(404).json({ ok: false, error: "So'rov topilmadi." });
      const upd = await sbRest(
        'PATCH',
        `parent_change_requests?id=eq.${encodeURIComponent(id)}`,
        {
          status,
          reply_text: replyText,
          handled_by: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
          updated_at: new Date().toISOString(),
        },
        'return=minimal'
      );
      if (!upd.ok) {
        return res.status(500).json({ ok: false, error: "So'rov holatini yangilab bo'lmadi." });
      }
      if (replyText && strVal(existing.parent_telegram_chat_id)) {
        const tgChannels = await sbOptionalGet('lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=access_token&limit=1');
        const tok = strVal(tgChannels[0]?.access_token);
        if (tok) {
          void sendTelegramBotMessage({
            botToken: tok,
            chatId: strVal(existing.parent_telegram_chat_id),
            text: `📩 Reception javobi:\n${replyText}`,
          });
        }
      }
      broadcastDataChanged('tickets', { action: 'parent_change_request_updated', id });
      return res.json({ ok: true, message: "So'rov holati yangilandi." });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Yangilashda xatolik." });
    }
  });

  // ============================================================================
  // DIRECTOR MONTHLY REPORTS & REVENUE (GET /api/reception/reports/monthly)
  // ============================================================================
  app.get('/api/reception/reports/monthly', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const actorRole = strVal(actor.dbRole || actor.role).toLowerCase();
      if (!['director', 'admin', 'super_admin', 'owner'].includes(actorRole)) {
        return res.status(403).json({ ok: false, error: "Oylik moliyaviy hisobotlar faqat Direktor va Admin uchun ochiq." });
      }
      const defaultMonth = getTashkentTimeMeta().tashkentDateIso.slice(0, 7);
      const rawMonth = strVal(req.query.month || defaultMonth);
      const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : defaultMonth;
      const monthsWindow = Math.max(3, Math.min(12, Number(req.query.months || 6) || 6));

      const [payments, enrollments, groups, users, leads, trials, payoutTransfers] = await Promise.all([
        sbOptionalGet('student_tuition_payments?select=payment_id,student_id,group_id,teacher_id,billing_month,paid_amount_som,payment_method,payment_status,paid_at,created_at&order=paid_at.desc&limit=5000'),
        sbOptionalGet('group_enrollments?select=enrollment_id,student_id,group_id,payment_status,debt_amount_som,paid_until_date,is_red_list,enrolled_at,left_at'),
        sbOptionalGet('groups?select=group_id,group_code,level,main_teacher_id,monthly_price_som,is_active'),
        sbOptionalGet('users?select=user_id,full_name,display_code,role,is_active,base_salary_share_pct'),
        sbOptionalGet('leads?select=id,stage,source,created_at&limit=5000'),
        sbOptionalGet('trial_lessons?select=id,status,attended_trial,trial_date,created_at&limit=2000'),
        sbOptionalGet('teacher_payout_transfers?select=teacher_id,amount_uzs,budget_month,created_at&limit=2000'),
      ]);

      const validPayments = payments.filter((p) => {
        const st = strVal(p.payment_status).toLowerCase();
        return st !== 'refunded' && st !== 'pending' && st !== 'rejected';
      });
      const monthOfPayment = (p: any) =>
        firstNonEmpty(strVal(p.billing_month).slice(0, 7), firstNonEmpty(p.paid_at, p.created_at).slice(0, 7));

      // Build N-month trend series ending at `month`
      const [y0, m0] = month.split('-').map(Number);
      const trend: any[] = [];
      for (let i = monthsWindow - 1; i >= 0; i--) {
        const dt = new Date(Date.UTC(y0, m0 - 1 - i, 1));
        const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
        const mPays = validPayments.filter((p) => monthOfPayment(p) === ym);
        const rev = mPays.reduce((s, p) => s + Math.max(0, numVal(p.paid_amount_som, 0)), 0);
        const mLeads = leads.filter((l) => strVal(l.created_at).slice(0, 7) === ym).length;
        const mTrials = trials.filter((t) => firstNonEmpty(t.trial_date, t.created_at).slice(0, 7) === ym).length;
        const mPayouts = payoutTransfers
          .filter((tr) => firstNonEmpty(strVal(tr.budget_month).slice(0, 7), strVal(tr.created_at).slice(0, 7)) === ym)
          .reduce((s, tr) => s + Math.max(0, numVal(tr.amount_uzs, 0)), 0);
        trend.push({
          month: ym,
          collectedUzs: rev,
          paymentsCount: mPays.length,
          teacherPayoutsUzs: mPayouts,
          netCashUzs: rev - mPayouts,
          newLeadsCount: mLeads,
          trialsCount: mTrials,
        });
      }

      const curPayments = validPayments.filter((p) => monthOfPayment(p) === month);
      const byMethodMap = new Map<string, { method: string; amountUzs: number; count: number }>();
      const byGroupMap = new Map<string, { groupId: string; groupCode: string; expectedUzs: number; collectedUzs: number; debtUzs: number; studentsCount: number; paidCount: number; unpaidCount: number }>();
      const groupById = new Map(groups.map((g) => [strVal(g.group_id), g]));
      const activeUserIds = new Set(users.filter((u) => u.is_active !== false).map((u) => strVal(u.user_id)));

      for (const p of curPayments) {
        const meth = firstNonEmpty(p.payment_method, 'cash').toLowerCase();
        const prev = byMethodMap.get(meth) || { method: meth, amountUzs: 0, count: 0 };
        prev.amountUzs += Math.max(0, numVal(p.paid_amount_som, 0));
        prev.count += 1;
        byMethodMap.set(meth, prev);
      }

      const paidBySG = new Map<string, number>();
      for (const p of curPayments) {
        const key = `${strVal(p.student_id)}:${strVal(p.group_id)}`;
        paidBySG.set(key, (paidBySG.get(key) || 0) + Math.max(0, numVal(p.paid_amount_som, 0)));
      }

      const todayIso = getTashkentTimeMeta().tashkentDateIso;
      let expectedTotalUzs = 0;
      let totalDebtUzs = 0;
      let paidCount = 0;
      let unpaidCount = 0;
      let redListCount = 0;

      for (const enr of enrollments) {
        const sid = strVal(enr.student_id);
        if (!activeUserIds.has(sid)) continue;
        const gid = strVal(enr.group_id);
        const grp = groupById.get(gid);
        const monthlyPrice = Math.max(0, numVal(grp?.monthly_price_som, 0));
        const paidInM = paidBySG.get(`${sid}:${gid}`) || 0;
        const debtRaw = Math.max(0, numVal(enr.debt_amount_som, 0));
        const paidUntil = strVal(enr.paid_until_date).slice(0, 10);
        const isUnpaid = debtRaw > 0 || strVal(enr.payment_status) === 'overdue_locked' || (/^\d{4}-\d{2}-\d{2}$/.test(paidUntil) && paidUntil < todayIso && paidInM <= 0) || (paidInM <= 0 && strVal(enr.payment_status) !== 'paid' && strVal(enr.payment_status) !== 'trial_grace_3d');
        const effDebt = debtRaw > 0 ? debtRaw : isUnpaid && monthlyPrice > paidInM ? monthlyPrice - paidInM : 0;

        expectedTotalUzs += monthlyPrice;
        totalDebtUzs += effDebt;
        if (isUnpaid) unpaidCount += 1;
        else paidCount += 1;
        if (boolVal(enr.is_red_list, false)) redListCount += 1;

        const gRow = byGroupMap.get(gid) || {
          groupId: gid,
          groupCode: strVal(grp?.group_code || 'Guruhsiz'),
          expectedUzs: 0,
          collectedUzs: 0,
          debtUzs: 0,
          studentsCount: 0,
          paidCount: 0,
          unpaidCount: 0,
        };
        gRow.expectedUzs += monthlyPrice;
        gRow.collectedUzs += paidInM;
        gRow.debtUzs += effDebt;
        gRow.studentsCount += 1;
        if (isUnpaid) gRow.unpaidCount += 1;
        else gRow.paidCount += 1;
        byGroupMap.set(gid, gRow);
      }

      const collectedTotalUzs = curPayments.reduce((s, p) => s + Math.max(0, numVal(p.paid_amount_som, 0)), 0);
      const teacherPayoutsMonthUzs = payoutTransfers
        .filter((tr) => firstNonEmpty(strVal(tr.budget_month).slice(0, 7), strVal(tr.created_at).slice(0, 7)) === month)
        .reduce((s, tr) => s + Math.max(0, numVal(tr.amount_uzs, 0)), 0);

      const monthLeads = leads.filter((l) => strVal(l.created_at).slice(0, 7) === month);
      const monthTrials = trials.filter((t) => firstNonEmpty(t.trial_date, t.created_at).slice(0, 7) === month);
      const convertedLeads = monthLeads.filter((l) => strVal(l.stage) === 'enrolled').length;
      const enrolledTrials = monthTrials.filter((t) => strVal(t.status) === 'enrolled').length;

      return res.json({
        ok: true,
        month,
        summary: {
          collectedTotalUzs,
          expectedTotalUzs,
          totalDebtUzs,
          teacherPayoutsMonthUzs,
          netCashUzs: collectedTotalUzs - teacherPayoutsMonthUzs,
          collectionRatePct: expectedTotalUzs > 0 ? Math.min(100, Math.round((collectedTotalUzs / expectedTotalUzs) * 100)) : 0,
          activeStudentsCount: users.filter((u) => strVal(u.role) === 'student' && u.is_active !== false).length,
          activeGroupsCount: groups.filter((g) => g.is_active !== false).length,
          paidCount,
          unpaidCount,
          redListCount,
          newLeadsCount: monthLeads.length,
          convertedLeadsCount: convertedLeads,
          trialsCount: monthTrials.length,
          enrolledTrialsCount: enrolledTrials,
        },
        trend,
        byMethod: Array.from(byMethodMap.values()).sort((a, b) => b.amountUzs - a.amountUzs),
        byGroup: Array.from(byGroupMap.values()).sort((a, b) => b.collectedUzs - a.collectedUzs),
      });
    } catch (err: any) {
      console.error('[GET /api/reception/reports/monthly]:', err?.message || err);
      return res.status(500).json({ ok: false, error: "Oylik hisobotni yuklab bo'lmadi." });
    }
  });

  // ============================================================================
  // SEND PAYMENT REMINDERS TO UNPAID PARENTS VIA TELEGRAM BOT
  // ============================================================================
  app.post('/api/reception/finance/remind-unpaid', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const targetStudentIds = Array.isArray(body.studentIds)
        ? body.studentIds.map((x: any) => strVal(x)).filter(Boolean)
        : strVal(body.studentId)
          ? [strVal(body.studentId)]
          : [];
      const customNote = strVal(body.message).trim();
      const month = firstNonEmpty(body.month, getTashkentTimeMeta().tashkentDateIso.slice(0, 7));

      const [tgChannels, contacts, users, enrollments, groups, paySettings] = await Promise.all([
        sbOptionalGet('lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=id,access_token,branch_name&order=updated_at.desc&limit=1'),
        sbOptionalGet('student_parent_contacts?select=student_id,father_name,father_phone,mother_name,mother_phone,parent_telegram_chat_id'),
        sbOptionalGet('users?select=user_id,full_name,is_active'),
        sbOptionalGet('group_enrollments?select=student_id,group_id,debt_amount_som,payment_status,paid_until_date'),
        sbOptionalGet('groups?select=group_id,group_code,monthly_price_som'),
        sbOptionalGet('center_payment_settings?id=eq.default&limit=1'),
      ]);

      const botToken = strVal(tgChannels[0]?.access_token);
      if (!botToken) {
        return res.status(400).json({
          ok: false,
          error: "Telegram bot ulanmagan. Avval Kanallar bo'limida bot tokenini saqlang.",
        });
      }

      const contactByStu = new Map(contacts.map((c) => [strVal(c.student_id), c]));
      const userById = new Map(users.map((u) => [strVal(u.user_id), u]));
      const groupById = new Map(groups.map((g) => [strVal(g.group_id), g]));
      const card = paySettings[0] || {};
      const todayIso = getTashkentTimeMeta().tashkentDateIso;

      const candidateEnrs = targetStudentIds.length > 0
        ? enrollments.filter((e) => targetStudentIds.includes(strVal(e.student_id)))
        : enrollments.filter((e) => {
            const debt = numVal(e.debt_amount_som, 0);
            const pu = strVal(e.paid_until_date).slice(0, 10);
            return debt > 0 || strVal(e.payment_status) === 'overdue_locked' || (/^\d{4}-\d{2}-\d{2}$/.test(pu) && pu < todayIso);
          });

      if (candidateEnrs.length === 0) {
        return res.json({
          ok: true,
          sentCount: 0,
          skippedNoBotCount: 0,
          message: "Hozircha qarzdor yoki to'lov muddati o'tgan o'quvchi topilmadi.",
        });
      }

      const botSessionsAll = await sbOptionalGet('telegram_bot_sessions?select=chat_id,linked_student_ids,active_student_id');
      const fallbackChatByStu = new Map<string, string>();
      for (const bs of botSessionsAll) {
        const cid = strVal(bs.chat_id);
        if (!cid) continue;
        if (bs.active_student_id && !fallbackChatByStu.has(strVal(bs.active_student_id))) {
          fallbackChatByStu.set(strVal(bs.active_student_id), cid);
        }
        for (const sid of Array.isArray(bs.linked_student_ids) ? bs.linked_student_ids : []) {
          if (sid && !fallbackChatByStu.has(strVal(sid))) fallbackChatByStu.set(strVal(sid), cid);
        }
      }

      let sentCount = 0;
      let skippedNoBotCount = 0;
      const seenStu = new Set<string>();
      for (const enr of candidateEnrs) {
        const sid = strVal(enr.student_id);
        if (!sid || seenStu.has(sid)) continue;
        seenStu.add(sid);
        const c = contactByStu.get(sid);
        const chatId = firstNonEmpty(c?.parent_telegram_chat_id, fallbackChatByStu.get(sid));
        if (!chatId) {
          skippedNoBotCount += 1;
          continue;
        }
        const stu = userById.get(sid);
        const grp = groupById.get(strVal(enr.group_id));
        const stuName = cleanName(stu?.full_name, "O'quvchi");
        const dueAmt = Math.max(numVal(enr.debt_amount_som, 0), numVal(grp?.monthly_price_som, 0));
        const msgText =
          customNote ||
          [
            `Assalomu alaykum! ${stuName} (${strVal(grp?.group_code || 'Guruh')}) bo'yicha ${month} oyi to'lovi eslatmasi.`,
            dueAmt > 0 ? `💰 Summa: ${dueAmt.toLocaleString('uz-UZ')} so'm` : '',
            strVal(card.card_number) ? `💳 Karta: ${strVal(card.card_number)}${strVal(card.card_holder) ? ` (${strVal(card.card_holder)})` : ''}` : '',
            `Savolingiz bo'lsa shu xabarga javob yozishingiz mumkin — Reception darhol ko'radi.`,
          ]
            .filter(Boolean)
            .join('\n');

        const sendRes = await sendTelegramBotMessage({ botToken, chatId, text: msgText });
        if (sendRes.ok) {
          sentCount += 1;
          await sbRest(
            'POST',
            'parent_telegram_messages',
            {
              id: crypto.randomUUID(),
              chat_id: chatId,
              student_id: sid,
              group_id: nullIfEmpty(enr.group_id),
              channel_id: nullIfEmpty(tgChannels[0]?.id),
              branch_name: strVal(tgChannels[0]?.branch_name || ''),
              parent_name: firstNonEmpty(c?.father_name, c?.mother_name, 'Ota-ona'),
              parent_phone: firstNonEmpty(c?.father_phone, c?.mother_phone),
              direction: 'outbound',
              message_type: 'payment_reminder',
              message_text: msgText,
              sent_by_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
              is_read: true,
            },
            'return=minimal'
          ).catch(() => {});
        }
      }

      broadcastDataChanged('tickets', { action: 'payment_reminders_sent', sentCount });
      return res.json({
        ok: true,
        sentCount,
        skippedNoBotCount,
        message:
          sentCount > 0
            ? `${sentCount} ta ota-onaga Telegram eslatma yuborildi${skippedNoBotCount > 0 ? ` (${skippedNoBotCount} ta botga ulanmagan)` : ''}.`
            : `Botga ulangan ota-ona topilmadi (${skippedNoBotCount} ta ulanmagan).`,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Eslatma yuborishda xatolik.' });
    }
  });

  // ============================================================================
  // AUTO-DISTRIBUTE COINS TO TOP PERFORMING STUDENTS (REAL PG METRICS)
  // ============================================================================
  app.post('/api/reception/coins/auto-distribute', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const defaultMonth = getTashkentTimeMeta().tashkentDateIso.slice(0, 7);
      const month = /^\d{4}-\d{2}$/.test(strVal(body.month)) ? strVal(body.month) : defaultMonth;
      const totalCoinsToDistribute = Math.max(10, Math.min(50000, Math.round(Number(body.poolCoins || 200))));
      const topN = Math.max(1, Math.min(30, Math.round(Number(body.topN || 5))));
      const dryRun = Boolean(body.dryRun);

      const [users, enrollments, records, schedules] = await Promise.all([
        sbOptionalGet('users?select=user_id,full_name,display_code,role,is_active,total_coins'),
        sbOptionalGet('group_enrollments?select=student_id,group_id,rolling_rating_pct,is_red_list'),
        sbOptionalGet('lesson_student_records?select=student_id,schedule_id,attendance,activity_grade_1_5,marked_at&limit=5000'),
        sbOptionalGet('group_lesson_schedule?select=schedule_id,lesson_date&limit=2000'),
      ]);

      const schDate = new Map(schedules.map((s) => [strVal(s.schedule_id), strVal(s.lesson_date)]));
      const activeStudents = users.filter((u) => strVal(u.role) === 'student' && u.is_active !== false);
      const enrByStu = new Map<string, any>();
      for (const e of enrollments) {
        if (!enrByStu.has(strVal(e.student_id))) enrByStu.set(strVal(e.student_id), e);
      }

      const ranked = activeStudents
        .map((stu) => {
          const sid = strVal(stu.user_id);
          const enr = enrByStu.get(sid);
          if (!enr || boolVal(enr.is_red_list, false)) return null;
          const mRecs = records.filter((r) => {
            if (strVal(r.student_id) !== sid) return false;
            const d = firstNonEmpty(schDate.get(strVal(r.schedule_id)), strVal(r.marked_at)).slice(0, 7);
            return d === month;
          });
          const present = mRecs.filter((r) => ['present', 'late'].includes(strVal(r.attendance).toLowerCase())).length;
          const attPct = mRecs.length > 0 ? Math.round((present / mRecs.length) * 100) : 0;
          const grades = mRecs.map((r) => Number(r.activity_grade_1_5)).filter((n) => Number.isFinite(n) && n > 0);
          const avgGrade = grades.length > 0 ? grades.reduce((a, b) => a + b, 0) / grades.length : 0;
          const rating = numVal(enr.rolling_rating_pct, 0);
          // Only include students who actually have recorded activity/rating
          if (mRecs.length === 0 && rating <= 0) return null;
          const score = Math.round(attPct * 0.45 + Math.min(100, avgGrade * 20) * 0.35 + rating * 0.2);
          return {
            studentId: sid,
            groupId: strVal(enr.group_id),
            fullName: cleanName(stu.full_name, "O'quvchi"),
            displayCode: strVal(stu.display_code),
            attPct,
            avgGrade: Number(avgGrade.toFixed(1)),
            ratingPct: rating,
            score,
            lessonsCount: mRecs.length,
          };
        })
        .filter(Boolean)
        .sort((a: any, b: any) => b.score - a.score)
        .slice(0, topN) as any[];

      if (ranked.length === 0) {
        return res.json({ ok: true, dryRun, items: [], message: `${month} oyi uchun faol dars natijalari topilmadi.` });
      }

      const perStudent = Math.floor(totalCoinsToDistribute / ranked.length);
      let rem = totalCoinsToDistribute - perStudent * ranked.length;
      const allocations = ranked.map((r, idx) => ({
        ...r,
        rank: idx + 1,
        coinsToAward: perStudent + (rem > 0 ? (rem--, 1) : 0),
      }));

      if (!dryRun) {
        for (const item of allocations) {
          if (item.coinsToAward <= 0) continue;
          await sbRest(
            'POST',
            'student_coin_ledger',
            {
              id: crypto.randomUUID(),
              student_id: item.studentId,
              teacher_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
              group_id: nullIfEmpty(item.groupId),
              budget_month: month,
              delta_coins: item.coinsToAward,
              reason: `${month} Top-${item.rank} faol o'quvchi (avto mukofot)`,
            },
            'return=minimal'
          );
          await sbRest(
            'POST',
            'coins_ledger',
            {
              ledger_id: crypto.randomUUID(),
              student_id: item.studentId,
              group_id: nullIfEmpty(item.groupId),
              awarded_by_teacher_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
              delta_coins: item.coinsToAward,
              reason_text: `${month} Top-${item.rank} faol o'quvchi (avto mukofot)`,
            },
            'return=minimal'
          ).catch(() => {});
          const stuRows = await sbOptionalGet(`users?user_id=eq.${encodeURIComponent(item.studentId)}&select=total_coins&limit=1`);
          const nextCoins = Math.max(0, Number(stuRows[0]?.total_coins || 0) + item.coinsToAward);
          await sbRest('PATCH', `users?user_id=eq.${encodeURIComponent(item.studentId)}`, { total_coins: nextCoins }, 'return=minimal').catch(() => {});
        }
        broadcastReceptionChange('coins');
      }

      return res.json({
        ok: true,
        dryRun,
        month,
        items: allocations,
        message: dryRun
          ? `${allocations.length} ta eng faol o'quvchi aniqlandi.`
          : `${allocations.length} ta eng faol o'quvchiga jami ${totalCoinsToDistribute} tanga avto tarqatildi!`,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Avto tanga tarqatishda xatolik.' });
    }
  });

  // ============================================================================
  // PARENT TELEGRAM TWO-WAY INBOX (MULTI-TURN THREADS FOR RECEPTION)
  // ============================================================================
  app.get('/api/reception/parent-telegram/threads', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const [msgs, users, groups] = await Promise.all([
        sbOptionalGet('parent_telegram_messages?order=created_at.desc&limit=500'),
        sbOptionalGet('users?select=user_id,full_name,display_code'),
        sbOptionalGet('groups?select=group_id,group_code'),
      ]);
      const uMap = new Map(users.map((u) => [strVal(u.user_id), u]));
      const gMap = new Map(groups.map((g) => [strVal(g.group_id), g]));
      const threads = new Map<string, any>();
      for (const m of msgs) {
        const cid = strVal(m.chat_id);
        if (!cid) continue;
        const isUnreadIn = strVal(m.direction) === 'inbound' && !boolVal(m.is_read, false);
        if (!threads.has(cid)) {
          const stu = uMap.get(strVal(m.student_id));
          const grp = gMap.get(strVal(m.group_id));
          threads.set(cid, {
            chatId: cid,
            channelId: strVal(m.channel_id),
            studentId: strVal(m.student_id),
            studentName: cleanName(stu?.full_name || m.parent_name, "O'quvchi"),
            studentCode: strVal(stu?.display_code || ''),
            groupCode: strVal(grp?.group_code || '—'),
            parentName: strVal(m.parent_name || 'Ota-ona'),
            parentPhone: strVal(m.parent_phone || ''),
            lastMessage: strVal(m.message_text),
            lastDirection: strVal(m.direction),
            lastType: strVal(m.message_type || 'general'),
            lastAt: m.created_at,
            unreadCount: isUnreadIn ? 1 : 0,
            totalCount: 1,
          });
        } else {
          const th = threads.get(cid);
          th.totalCount += 1;
          if (isUnreadIn) th.unreadCount += 1;
        }
      }
      return res.json({ ok: true, threads: Array.from(threads.values()) });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Telegram xabarlarini yuklab bo‘lmadi.' });
    }
  });

  app.get('/api/reception/parent-telegram/threads/:chatId/messages', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const chatId = strVal(req.params.chatId);
      const msgs = await sbOptionalGet(
        `parent_telegram_messages?chat_id=eq.${encodeURIComponent(chatId)}&order=created_at.asc&limit=300`
      );
      await sbRest(
        'PATCH',
        `parent_telegram_messages?chat_id=eq.${encodeURIComponent(chatId)}&direction=eq.inbound&is_read=eq.false`,
        { is_read: true },
        'return=minimal'
      ).catch(() => {});
      return res.json({ ok: true, items: msgs });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Yozishmalarni yuklab bo‘lmadi.' });
    }
  });

  app.post('/api/reception/parent-telegram/threads/:chatId/reply', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const chatId = strVal(req.params.chatId);
      const text = strVal(req.body?.text).trim();
      if (!text) return res.status(400).json({ ok: false, error: 'Javob matnini kiriting.' });

      const lastMsgs = await sbOptionalGet(
        `parent_telegram_messages?chat_id=eq.${encodeURIComponent(chatId)}&order=created_at.desc&limit=1`
      );
      const last = lastMsgs[0] || {};
      const preferredChannelId = strVal(last.channel_id);
      const chRows = preferredChannelId
        ? await sbOptionalGet(`lead_channels?id=eq.${encodeURIComponent(preferredChannelId)}&select=id,access_token,branch_name&limit=1`)
        : [];
      const fallbackRows =
        chRows.length === 0
          ? await sbOptionalGet('lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=id,access_token,branch_name&order=updated_at.desc&limit=1')
          : [];
      const ch = chRows[0] || fallbackRows[0];
      const botToken = strVal(ch?.access_token);
      if (!botToken) {
        return res.status(400).json({ ok: false, error: 'Telegram bot ulanmagan.' });
      }

      const sendRes = await sendTelegramBotMessage({
        botToken,
        chatId,
        text: `📩 Reception:\n${text}`,
      });
      if (!sendRes.ok) {
        return res.status(400).json({ ok: false, error: sendRes.error || 'Telegram xabar yuborilmadi.' });
      }

      const row = {
        id: crypto.randomUUID(),
        chat_id: chatId,
        student_id: nullIfEmpty(last.student_id),
        group_id: nullIfEmpty(last.group_id),
        channel_id: nullIfEmpty(ch?.id),
        branch_name: strVal(ch?.branch_name || last.branch_name || ''),
        parent_name: strVal(last.parent_name || 'Ota-ona'),
        parent_phone: strVal(last.parent_phone || ''),
        direction: 'outbound',
        message_type: 'reception_reply',
        message_text: text,
        sent_by_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
        is_read: true,
        created_at: new Date().toISOString(),
      };
      await sbRest('POST', 'parent_telegram_messages', row, 'return=minimal');
      broadcastDataChanged('tickets', { action: 'parent_tg_reply', chatId });
      return res.json({ ok: true, message: row });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Javob yuborishda xatolik.' });
    }
  });

  // ============================================================================
  // FULL LIFETIME STUDENT ATTENDANCE HISTORY (NO 2000-ROW CENTER CAP)
  // ============================================================================
  app.get('/api/reception/students/:id/attendance-history', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const studentId = strVal(req.params.id);
      if (!studentId) return res.status(400).json({ ok: false, error: "O'quvchi ID kerak." });

      const [users, enrs, groups, recs, schedules, payments] = await Promise.all([
        sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=user_id,full_name,display_code,phone,created_at,archived_at,is_active&limit=1`),
        sbOptionalGet(`group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&select=*`),
        sbOptionalGet('groups?select=group_id,group_code,level,main_teacher_id,lesson_start_time,lesson_end_time'),
        sbOptionalGet(`lesson_student_records?student_id=eq.${encodeURIComponent(studentId)}&select=record_id,schedule_id,group_id,attendance,late_minutes,activity_grade_1_5,vocab_dictation_score_10,attendance_reason,marked_at&order=marked_at.desc&limit=5000`),
        sbOptionalGet('group_lesson_schedule?select=schedule_id,group_id,lesson_date&limit=5000'),
        sbOptionalGet(`student_tuition_payments?student_id=eq.${encodeURIComponent(studentId)}&select=payment_id,group_id,billing_month,paid_amount_som,payment_method,payment_status,paid_at,coverage_end_date,receipt_note&order=paid_at.desc&limit=500`),
      ]);
      const stu = users[0];
      if (!stu) return res.status(404).json({ ok: false, error: "O'quvchi topilmadi." });
      const groupById = new Map(groups.map((g) => [strVal(g.group_id), g]));
      const schById = new Map(schedules.map((s) => [strVal(s.schedule_id), s]));

      const events = recs
        .map((r) => {
          const sch = schById.get(strVal(r.schedule_id));
          const grp = groupById.get(strVal(r.group_id || sch?.group_id));
          const dateIso = firstNonEmpty(sch?.lesson_date, strVal(r.marked_at).slice(0, 10)).slice(0, 10);
          return {
            id: strVal(r.record_id),
            date: dateIso,
            month: dateIso.slice(0, 7),
            year: dateIso.slice(0, 4),
            groupCode: strVal(grp?.group_code || '—'),
            attendance: strVal(r.attendance).toLowerCase(),
            lateMinutes: numVal(r.late_minutes, 0),
            grade: r.activity_grade_1_5 !== null && r.activity_grade_1_5 !== undefined ? Number(r.activity_grade_1_5) : null,
            vocabScore: r.vocab_dictation_score_10 !== null && r.vocab_dictation_score_10 !== undefined ? Number(r.vocab_dictation_score_10) : null,
            reason: strVal(r.attendance_reason || ''),
            markedAt: r.marked_at,
          };
        })
        .sort((a, b) => b.date.localeCompare(a.date));

      const summarize = (list: any[]) => {
        const present = list.filter((e) => e.attendance === 'present').length;
        const late = list.filter((e) => e.attendance === 'late').length;
        const excused = list.filter((e) => e.attendance === 'excused' || e.attendance === 'absent_excused').length;
        const unexcused = list.filter((e) => e.attendance === 'absent' || e.attendance === 'absent_unexcused' || e.attendance === 'unexcused').length;
        const total = present + late + excused + unexcused;
        return { total, present, late, excused, unexcused, attendancePct: total > 0 ? Math.round(((present + late) / total) * 100) : null };
      };

      const byMonth = new Map<string, any[]>();
      const byYear = new Map<string, any[]>();
      for (const ev of events) {
        if (ev.month) {
          const arr = byMonth.get(ev.month) || [];
          arr.push(ev);
          byMonth.set(ev.month, arr);
        }
        if (ev.year) {
          const arr = byYear.get(ev.year) || [];
          arr.push(ev);
          byYear.set(ev.year, arr);
        }
      }

      const enrolledAt = enrs
        .map((e) => strVal(e.enrolled_at || e.joined_at))
        .filter(Boolean)
        .sort()[0] || strVal(stu.created_at);
      const leftAt = enrs.map((e) => strVal(e.left_at)).filter(Boolean).sort().reverse()[0] || strVal(stu.archived_at || '');

      return res.json({
        ok: true,
        student: {
          id: strVal(stu.user_id),
          fullName: cleanName(stu.full_name, "O'quvchi"),
          displayCode: strVal(stu.display_code),
          enrolledAt,
          leftAt: leftAt || null,
          isActive: stu.is_active !== false,
        },
        lifetime: summarize(events),
        monthlySummaries: Array.from(byMonth.entries()).sort((a, b) => b[0].localeCompare(a[0])).map(([m, list]) => ({ month: m, ...summarize(list) })),
        yearlySummaries: Array.from(byYear.entries()).sort((a, b) => b[0].localeCompare(a[0])).map(([y, list]) => ({ year: y, ...summarize(list) })),
        events,
        payments: payments.map((p) => ({
          id: strVal(p.payment_id),
          groupCode: strVal(groupById.get(strVal(p.group_id))?.group_code || '—'),
          billingMonth: strVal(p.billing_month).slice(0, 7),
          amountUzs: numVal(p.paid_amount_som, 0),
          method: strVal(p.payment_method),
          status: strVal(p.payment_status),
          coverageEndDate: strVal(p.coverage_end_date),
          note: strVal(p.receipt_note),
          paidAt: p.paid_at,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Davomat tarixini yuklab bo'lmadi." });
    }
  });

  // ============================================================================
  // TEACHER REAL TRIAL LESSONS ATTENDANCE (GET /api/teacher/trials, PATCH /:id/attendance)
  // ============================================================================
  app.get('/api/teacher/trials', async (req: Request, res: Response) => {
    try {
      const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || '').trim());
      if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      const tid = strVal(actor.uuid);
      const role = strVal(actor.dbRole || actor.role).toLowerCase();
      const [trials, groups] = await Promise.all([
        sbOptionalGet('trial_lessons?select=*&order=trial_date.desc,created_at.desc&limit=200'),
        sbOptionalGet('groups?select=group_id,group_code,main_teacher_id,support_teacher_id,third_teacher_id'),
      ]);
      const gMap = new Map(groups.map((g) => [strVal(g.group_id), g]));
      const filtered = isReceptionOrAdminRole(role)
        ? trials
        : trials.filter((t) => {
            if (strVal(t.teacher_id) === tid) return true;
            const grp = gMap.get(strVal(t.group_id));
            return grp && (strVal(grp.main_teacher_id) === tid || strVal(grp.support_teacher_id) === tid || strVal(grp.third_teacher_id) === tid);
          });
      return res.json({
        ok: true,
        items: filtered.map((t) => ({
          id: strVal(t.id),
          studentName: strVal(t.student_name),
          studentPhone: strVal(t.student_phone),
          parentName: strVal(t.parent_name),
          parentPhone: strVal(t.parent_phone),
          groupId: strVal(t.group_id),
          groupCode: strVal(gMap.get(strVal(t.group_id))?.group_code || ''),
          trialDate: strVal(t.trial_date),
          trialTime: strVal(t.trial_time),
          attendedTrial: t.attended_trial === null || t.attended_trial === undefined ? null : Boolean(t.attended_trial),
          status: strVal(t.status || 'scheduled'),
          absenceReason: strVal(t.absence_reason || ''),
          nextDecision: strVal(t.next_decision || ''),
          nextTrialDate: strVal(t.next_trial_date || ''),
          teacherFeedback: strVal(t.teacher_feedback || ''),
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Sinov darslarini yuklab bo‘lmadi.' });
    }
  });

  app.patch('/api/teacher/trials/:id/attendance', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await deps.verifyBearerWithGo(String(req.headers.authorization || '').trim());
      if (!actor) return res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi.' });
      const role = strVal(actor.dbRole || actor.role).toLowerCase();
      const tid = strVal(actor.uuid || actor.user_id);
      const isPrivileged = isReceptionOrAdminRole(role);
      const isTeacher = ['main_teacher', 'support_teacher', 'teacher', 'head_teacher'].includes(role);
      if (!isPrivileged && !isTeacher) {
        return res.status(403).json({ ok: false, error: "Sinov davomatini faqat ustoz yoki qabulxona belgilay oladi." });
      }
      const trialId = strVal(req.params.id);
      if (!isPrivileged) {
        const trialRows = await sbOptionalGet(`trial_lessons?id=eq.${encodeURIComponent(trialId)}&select=id,teacher_id,group_id&limit=1`);
        const trial = trialRows[0];
        if (!trial) return res.status(404).json({ ok: false, error: 'Sinov darsi topilmadi.' });
        let ownsTrial = strVal(trial.teacher_id) === tid;
        if (!ownsTrial && trial.group_id) {
          const grpRows = await sbOptionalGet(`groups?group_id=eq.${encodeURIComponent(strVal(trial.group_id))}&select=main_teacher_id,support_teacher_id,third_teacher_id&limit=1`);
          const grp = grpRows[0];
          ownsTrial = Boolean(
            grp &&
              (strVal(grp.main_teacher_id) === tid ||
                strVal(grp.support_teacher_id) === tid ||
                strVal(grp.third_teacher_id) === tid)
          );
        }
        if (!ownsTrial) {
          return res.status(403).json({ ok: false, error: "Faqat o'z guruhingizdagi sinov davomatini belgilashingiz mumkin." });
        }
      }
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const attended = Boolean(body.attended);
      const patch: Record<string, any> = {
        attended_trial: attended,
        status: attended ? 'attended' : 'absent',
        updated_at: new Date().toISOString(),
      };
      if (body.teacherFeedback !== undefined) patch.teacher_feedback = strVal(body.teacherFeedback);
      if (body.absenceReason !== undefined) patch.absence_reason = strVal(body.absenceReason);
      const upd = await sbRest('PATCH', `trial_lessons?id=eq.${encodeURIComponent(trialId)}`, patch, 'return=minimal');
      if (!upd.ok) {
        return res.status(500).json({ ok: false, error: "Sinov davomatini saqlab bo'lmadi." });
      }
      broadcastReceptionChange('trials');
      return res.json({ ok: true, message: attended ? 'Sinov darsi: Keldi deb belgilandi.' : 'Sinov darsi: Kelmadi deb belgilandi.' });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xatolik.' });
    }
  });

  // ============================================================================
  // NOTIFY PARENT VIA TELEGRAM BOT ABOUT ATTENDANCE (ABSENT / EXCUSED / LATE)
  // ============================================================================
  app.post('/api/reception/attendance/notify-parent', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const studentId = strVal(body.studentId);
      const groupId = strVal(body.groupId);
      const groupCode = firstNonEmpty(body.groupCode, 'Guruh');
      const lessonDate = firstNonEmpty(body.lessonDate, getTashkentTimeMeta().tashkentDateIso);
      const status = strVal(body.status).toLowerCase();
      const reason = strVal(body.reason).trim();

      if (!studentId) return res.status(400).json({ ok: false, error: "O'quvchi ID kerak." });

      const [tgChannels, contacts, users] = await Promise.all([
        sbOptionalGet('lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=id,access_token,branch_name&order=updated_at.desc&limit=1'),
        sbOptionalGet(`student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}&select=father_name,father_phone,mother_name,mother_phone,parent_telegram_chat_id&limit=1`),
        sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=full_name&limit=1`),
      ]);
      const botToken = strVal(tgChannels[0]?.access_token);
      if (!botToken) {
        return res.status(400).json({
          ok: false,
          error: "Telegram bot ulanmagan. Avval Kanallar bo'limida bot tokenini saqlang.",
        });
      }
      const contact = contacts[0];
      const chatId = strVal(contact?.parent_telegram_chat_id);
      if (!chatId) {
        return res.status(400).json({
          ok: false,
          error: "Bu o'quvchining ota-onasi Telegram botga hali ulanmagan.",
        });
      }
      const stuName = cleanName(users[0]?.full_name, "O'quvchi");
      const statusLabel =
        status === 'late'
          ? 'darsga kechikib keldi'
          : status === 'excused'
            ? 'darsda sababli qatnashmadi'
            : 'darsga kelmadi';
      const text = [
        `Assalomu alaykum!`,
        `Farzandingiz ${stuName} (${groupCode}) ${lessonDate} kuni ${statusLabel}.`,
        reason ? `Izoh: ${reason}` : '',
        `Iltimos, sababini shu xabarga javob sifatida yozib yuboring — Reception darhol ko'radi.`,
      ]
        .filter(Boolean)
        .join('\n');

      const sendRes = await sendTelegramBotMessage({ botToken, chatId, text });
      if (!sendRes.ok) {
        return res.status(400).json({ ok: false, error: sendRes.error || 'Telegram xabar yuborilmadi.' });
      }
      await sbRest(
        'POST',
        'parent_telegram_messages',
        {
          id: crypto.randomUUID(),
          chat_id: chatId,
          student_id: studentId,
          group_id: nullIfEmpty(groupId),
          channel_id: nullIfEmpty(tgChannels[0]?.id),
          branch_name: strVal(tgChannels[0]?.branch_name || ''),
          parent_name: firstNonEmpty(contact?.father_name, contact?.mother_name, 'Ota-ona'),
          parent_phone: firstNonEmpty(contact?.father_phone, contact?.mother_phone),
          direction: 'outbound',
          message_type: 'attendance_alert',
          message_text: text,
          sent_by_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
          is_read: true,
        },
        'return=minimal'
      ).catch(() => {});
      broadcastDataChanged('tickets', { action: 'attendance_tg_sent', studentId });
      return res.json({ ok: true, message: "Ota-onaga Telegram bot orqali bildirishnoma yuborildi." });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xabar yuborishda xatolik.' });
    }
  });

  // ============================================================================
  // RECEPTION NOTIFICATIONS CENTER (GET / read / read-all / delete)
  // ============================================================================
  app.get('/api/reception/notifications', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const uid = strVal(actor.uuid || actor.user_id);
      if (!uid) return res.json({ ok: true, items: [], unreadCount: 0 });
      const rows = await sbOptionalGet(
        `notifications?user_id=eq.${encodeURIComponent(uid)}&select=*&order=created_at.desc&limit=80`
      );
      const items = (Array.isArray(rows) ? rows : []).map((n: any) => ({
        id: strVal(n.id),
        type: strVal(n.type || 'general'),
        title: strVal(n.title || 'Bildirishnoma'),
        body: strVal(n.body || ''),
        actionUrl: strVal(n.action_url || '/reception/dashboard'),
        isRead: Boolean(n.is_read),
        groupId: strVal(n.group_id || ''),
        createdAt: n.created_at || null,
      }));
      const unreadCount = items.filter((i) => !i.isRead).length;
      return res.json({ ok: true, items, unreadCount });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Bildirishnomalarni yuklashda xatolik.' });
    }
  });

  app.post('/api/reception/notifications/read-all', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const uid = strVal(actor.uuid || actor.user_id);
      if (uid) {
        await sbRest(
          'PATCH',
          `notifications?user_id=eq.${encodeURIComponent(uid)}&is_read=eq.false`,
          { is_read: true },
          'return=minimal'
        ).catch(() => {});
      }
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xatolik.' });
    }
  });

  app.post('/api/reception/notifications/:id/read', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const uid = strVal(actor.uuid || actor.user_id);
      const nid = strVal(req.params.id);
      if (uid && nid) {
        await sbRest(
          'PATCH',
          `notifications?id=eq.${encodeURIComponent(nid)}&user_id=eq.${encodeURIComponent(uid)}`,
          { is_read: true },
          'return=minimal'
        ).catch(() => {});
      }
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xatolik.' });
    }
  });

  app.delete('/api/reception/notifications/:id', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const uid = strVal(actor.uuid || actor.user_id);
      const nid = strVal(req.params.id);
      if (uid && nid) {
        await sbRest(
          'DELETE',
          `notifications?id=eq.${encodeURIComponent(nid)}&user_id=eq.${encodeURIComponent(uid)}`,
          undefined,
          'return=minimal'
        ).catch(() => {});
      }
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xatolik.' });
    }
  });

  // ============================================================================
  // DIRECT PARENT PICKER (CHOOSE ANY STUDENT'S PARENT & MESSAGE VIA TELEGRAM BOT)
  // ============================================================================
  app.get('/api/reception/parent-telegram/directory', async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;

      const [users, contacts, enrollments, groups, botSessions, tgChannels] = await Promise.all([
        sbOptionalGet('users?role=eq.student&select=user_id,display_code,full_name,phone,is_active&order=full_name.asc'),
        sbOptionalGet('student_parent_contacts?select=student_id,father_name,father_phone,mother_name,mother_phone,parent_telegram_chat_id'),
        sbOptionalGet('group_enrollments?select=student_id,group_id,debt_amount_som,payment_status'),
        sbOptionalGet('groups?select=group_id,group_code'),
        sbOptionalGet('telegram_bot_sessions?select=chat_id,parent_name,linked_phone,linked_student_ids,active_student_id'),
        sbOptionalGet('lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=id&limit=1'),
      ]);

      const contactByStu = new Map(contacts.map((c: any) => [strVal(c.student_id), c]));
      const groupById = new Map(groups.map((g: any) => [strVal(g.group_id), g]));
      const enrByStu = new Map<string, any>();
      for (const e of enrollments) {
        if (!enrByStu.has(strVal(e.student_id))) enrByStu.set(strVal(e.student_id), e);
      }
      const chatFromSessionByStu = new Map<string, string>();
      for (const bs of botSessions) {
        const cid = strVal(bs.chat_id);
        if (!cid) continue;
        const ids = Array.isArray(bs.linked_student_ids) ? bs.linked_student_ids : [];
        for (const sid of ids) {
          if (sid && !chatFromSessionByStu.has(strVal(sid))) chatFromSessionByStu.set(strVal(sid), cid);
        }
        if (bs.active_student_id && !chatFromSessionByStu.has(strVal(bs.active_student_id))) {
          chatFromSessionByStu.set(strVal(bs.active_student_id), cid);
        }
      }

      const items = users
        .filter((u: any) => u.is_active !== false)
        .map((u: any) => {
          const sid = strVal(u.user_id);
          const c: any = contactByStu.get(sid) || {};
          const enr: any = enrByStu.get(sid) || {};
          const grp: any = groupById.get(strVal(enr.group_id)) || {};
          const chatId = firstNonEmpty(c.parent_telegram_chat_id, chatFromSessionByStu.get(sid));
          return {
            studentId: sid,
            studentName: cleanName(u.full_name, "O'quvchi"),
            displayCode: strVal(u.display_code),
            groupId: strVal(enr.group_id || ''),
            groupCode: strVal(grp.group_code || ''),
            parentName: firstNonEmpty(c.father_name, c.mother_name, 'Ota-ona'),
            parentPhone: firstNonEmpty(c.father_phone, c.mother_phone, strVal(u.phone).startsWith('no-phone:') ? '' : strVal(u.phone)),
            chatId,
            isLinked: Boolean(chatId),
            debtAmountSom: Math.max(0, numVal(enr.debt_amount_som, 0)),
          };
        });

      const availableBotSessions = botSessions
        .filter((bs: any) => strVal(bs.chat_id))
        .map((bs: any) => ({
          chatId: strVal(bs.chat_id),
          parentName: firstNonEmpty(bs.parent_name, 'Telegram foydalanuvchi'),
          phone: strVal(bs.linked_phone || ''),
        }));

      return res.json({
        ok: true,
        botConfigured: tgChannels.length > 0,
        items,
        availableBotSessions,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Ota-onalar ro'yxatini yuklashda xatolik." });
    }
  });

  app.post('/api/reception/parent-telegram/link-session', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const studentId = strVal(req.body?.studentId);
      const chatId = strVal(req.body?.chatId);
      if (!studentId || !chatId) {
        return res.status(400).json({ ok: false, error: "O'quvchi va Telegram chat ID tanlanishi kerak." });
      }
      const existing = await sbOptionalGet(`student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}&limit=1`);
      if (existing.length > 0) {
        await sbRest(
          'PATCH',
          `student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}`,
          { parent_telegram_chat_id: chatId, updated_at: new Date().toISOString() },
          'return=minimal'
        );
      } else {
        await sbRest(
          'POST',
          'student_parent_contacts',
          { student_id: studentId, parent_telegram_chat_id: chatId, updated_at: new Date().toISOString() },
          'return=minimal'
        );
      }
      return res.json({ ok: true, message: "Ota-ona Telegram botga bog'landi." });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Bog'lashda xatolik." });
    }
  });

  app.post('/api/reception/parent-telegram/send-to-student', jsonParser, async (req: Request, res: Response) => {
    try {
      const actor = await requireReceptionActor(req, res, deps.verifyBearerWithGo);
      if (!actor) return;
      const studentId = strVal(req.body?.studentId);
      const text = strVal(req.body?.text || req.body?.message).trim();
      const messageType = firstNonEmpty(req.body?.messageType, 'direct_message');
      if (!studentId || !text) {
        return res.status(400).json({ ok: false, error: "O'quvchi va xabar matnini kiriting." });
      }

      const [tgChannels, contacts, users, enrs, botSessions] = await Promise.all([
        sbOptionalGet('lead_channels?channel_type=eq.telegram_bot&is_active=eq.true&select=id,access_token,branch_name&order=updated_at.desc&limit=1'),
        sbOptionalGet(`student_parent_contacts?student_id=eq.${encodeURIComponent(studentId)}&limit=1`),
        sbOptionalGet(`users?user_id=eq.${encodeURIComponent(studentId)}&select=full_name&limit=1`),
        sbOptionalGet(`group_enrollments?student_id=eq.${encodeURIComponent(studentId)}&select=group_id&limit=1`),
        sbOptionalGet('telegram_bot_sessions?select=chat_id,linked_student_ids,active_student_id'),
      ]);
      const botToken = strVal(tgChannels[0]?.access_token);
      if (!botToken) {
        return res.status(400).json({
          ok: false,
          error: "Telegram bot ulanmagan. Avval Kanallar bo'limida bot tokenini saqlang.",
        });
      }
      const contact: any = contacts[0] || {};
      let chatId = strVal(contact.parent_telegram_chat_id);
      if (!chatId) {
        const hitSession = botSessions.find(
          (bs: any) =>
            strVal(bs.active_student_id) === studentId ||
            (Array.isArray(bs.linked_student_ids) && bs.linked_student_ids.map(String).includes(studentId))
        );
        if (hitSession) chatId = strVal(hitSession.chat_id);
      }
      if (!chatId) {
        return res.status(400).json({
          ok: false,
          notLinked: true,
          error: `${cleanName(users[0]?.full_name, "O'quvchi")}ning ota-onasi hali Telegram botga ulanmagan (@blue_parents_bot da /start bosishi kerak yoki ro'yxatdan chatni bog'lang).`,
        });
      }

      const sendRes = await sendTelegramBotMessage({ botToken, chatId, text });
      if (!sendRes.ok) {
        return res.status(400).json({ ok: false, error: sendRes.error || 'Telegram xabar yuborilmadi.' });
      }

      const msgId = crypto.randomUUID();
      await sbRest(
        'POST',
        'parent_telegram_messages',
        {
          id: msgId,
          chat_id: chatId,
          student_id: studentId,
          group_id: nullIfEmpty(enrs[0]?.group_id),
          channel_id: nullIfEmpty(tgChannels[0]?.id),
          branch_name: strVal(tgChannels[0]?.branch_name || ''),
          parent_name: firstNonEmpty(contact.father_name, contact.mother_name, 'Ota-ona'),
          parent_phone: firstNonEmpty(contact.father_phone, contact.mother_phone),
          direction: 'outbound',
          message_type: messageType,
          message_text: text,
          sent_by_user_id: isUUID(strVal(actor.uuid)) ? strVal(actor.uuid) : null,
          is_read: true,
        },
        'return=minimal'
      ).catch(() => {});

      broadcastDataChanged('tickets', { action: 'parent_direct_sent', studentId, chatId });
      return res.json({
        ok: true,
        chatId,
        messageId: msgId,
        message: "Ota-onaga Telegram bot orqali xabar yuborildi!",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Xabar yuborishda xatolik.' });
    }
  });
}
