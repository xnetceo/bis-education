/**
 * DB-backed Teacher Notification Scheduler & Event Dispatcher (Asia/Tashkent, UTC+5).
 * Runs every 60 seconds against Supabase:
 * 1) Lesson reminder (5/10/15 min before scheduled start time) — includes group, book title, and today's Unit title!
 * 2) Unmarked attendance alert (25+ min into lesson or right after lesson ends)
 * 3) Helper `emitTeacherNotification` for real events: book_indexed, homework_submitted, student_enrolled, lesson_reminder.
 *
 * Manual "Darsni boshlash" NEVER calls this to spam notifications.
 */
import crypto from 'node:crypto';
import {
  firstNonEmpty,
  getTashkentTimeMeta,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
  stringSliceVal,
  mapScheduleInputToDB,
  isUUID,
} from './supabaseFallbackHelpers.ts';
import { broadcastWsEvent } from './wsHub.ts';

const sentDedupKeys = new Set<string>();
let schedulerTimer: NodeJS.Timeout | null = null;
let lastCleanupDate = '';

export type TeacherNotificationType =
  | 'lesson_reminder'
  | 'homework_submitted'
  | 'book_indexed'
  | 'student_enrolled'
  | 'attendance_alert'
  | 'general';

export type NotificationCategory =
  | 'lesson'
  | 'attendance'
  | 'homework'
  | 'finance'
  | 'reception'
  | 'general';

export function classifyNotificationCategory(
  categoryTag: string,
  titleOrBody = ''
): NotificationCategory {
  const combined = `${String(categoryTag || '')} ${String(titleOrBody || '')}`.toLowerCase();
  if (/davomat|attendance|belgilanmagan/.test(combined)) return 'attendance';
  if (/uyga vazifa|homework|topshiriq|submission/.test(combined)) return 'homework';
  if (/to'lov|to‘lov|qarzdor|moliya|finance|payment|oylik/.test(combined)) return 'finance';
  if (/reception|qabulxona|sinov|yangi o'quvchi|yangi o‘quvchi|enrolled/.test(combined)) return 'reception';
  if (/dars|lesson|eslatma|jonli|kutubxona|unit/.test(combined)) return 'lesson';
  return 'general';
}

export function getNotifTagColor(category: NotificationCategory | string): string {
  switch (String(category || '').toLowerCase()) {
    case 'lesson':
      return '#16A34A';
    case 'attendance':
      return '#D97706';
    case 'homework':
      return '#4F46E5';
    case 'finance':
      return '#DC2626';
    case 'reception':
      return '#0EA5E9';
    default:
      return '#6366F1';
  }
}

export interface ScheduledGroupInput {
  groupId: string;
  groupCode: string;
  teacherId: string;
  room?: string;
  scheduleType?: string;
  customDaysList?: string[];
  lessonStartTime: string;
  lessonDurationMin?: number;
  bookTitle?: string;
  unitTitle?: string;
}

export interface TeacherNotifyPref {
  teacherId: string;
  notificationsEnabled?: boolean;
  notifyBeforeMinutes?: number;
}

export interface UpcomingLessonAlert {
  dedupKey: string;
  teacherId: string;
  groupId: string;
  groupCode: string;
  categoryTag: string;
  titleText: string;
  bodyText: string;
  minsUntilStart: number;
}

function normalizeWeekdayPrefix(day: string): string {
  return String(day || '')
    .trim()
    .toLowerCase()
    .slice(0, 2);
}

export function computeUpcomingLessonAlerts(params: {
  nowMinutes: number;
  todayIso: string;
  weekdayShortUz: string;
  groups: ScheduledGroupInput[];
  teacherPrefs: Map<string, TeacherNotifyPref>;
}): UpcomingLessonAlert[] {
  const alerts: UpcomingLessonAlert[] = [];
  const targetDayPrefix = normalizeWeekdayPrefix(params.weekdayShortUz);
  for (const grp of params.groups) {
    if (!grp.groupId || !grp.teacherId) continue;
    const pref = params.teacherPrefs.get(grp.teacherId);
    if (pref && pref.notificationsEnabled === false) continue;

    const sched = mapScheduleInputToDB(strVal(grp.scheduleType), grp.customDaysList || []);
    const normalizedDays = (sched.daysList || []).map(normalizeWeekdayPrefix);
    if (normalizedDays.length > 0 && targetDayPrefix && !normalizedDays.includes(targetDayPrefix)) {
      continue;
    }

    const startMin = parseStartTimeMinutes(grp.lessonStartTime);
    if (startMin === null) continue;

    const leadMin = Math.max(5, Math.min(30, Number(pref?.notifyBeforeMinutes) || 10));
    const minsUntilStart = startMin - params.nowMinutes;
    if (minsUntilStart < 1 || minsUntilStart > leadMin) continue;

    const startHHMM = strVal(grp.lessonStartTime).slice(0, 5);
    const room = firstNonEmpty(grp.room, '1-xona');
    const copy = buildLessonReminderCopy({
      groupCode: grp.groupCode,
      startHHMM,
      room,
      leadMin: minsUntilStart,
      bookTitle: grp.bookTitle,
      unitTitle: grp.unitTitle,
    });

    alerts.push({
      dedupKey: `reminder:${params.todayIso}:${grp.groupId}:${leadMin}`,
      teacherId: grp.teacherId,
      groupId: grp.groupId,
      groupCode: grp.groupCode,
      categoryTag: 'Dars eslatmasi',
      titleText: copy.title,
      bodyText: copy.body,
      minsUntilStart,
    });
  }
  return alerts;
}

export interface EmitTeacherNotificationInput {
  teacherId: string;
  groupId?: string;
  groupCode?: string;
  type: TeacherNotificationType;
  categoryTag?: string;
  title: string;
  body: string;
  actionUrl?: string;
  scheduledFor?: string;
}

const DEFAULT_CATEGORY_BY_TYPE: Record<TeacherNotificationType, string> = {
  lesson_reminder: 'Dars eslatmasi',
  homework_submitted: 'Uyga vazifa',
  book_indexed: 'Kutubxona',
  student_enrolled: "Yangi o'quvchi",
  attendance_alert: 'Davomat',
  general: 'Bildirishnoma',
};

/**
 * Persists a real notification to `teacher_notifications` (and `notifications` if migrated)
 * and broadcasts a live WebSocket event to the teacher.
 */
export async function emitTeacherNotification(
  input: EmitTeacherNotificationInput
): Promise<{ id: string; persisted: boolean }> {
  const teacherId = strVal(input.teacherId);
  const title = strVal(input.title).slice(0, 240);
  const body = strVal(input.body).slice(0, 1200);
  if (!teacherId || !title) {
    return { id: '', persisted: false };
  }

  const notifId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const categoryTag = firstNonEmpty(input.categoryTag, DEFAULT_CATEGORY_BY_TYPE[input.type], 'Bildirishnoma');
  const groupUuidOrNull = isUUID(input.groupId) ? strVal(input.groupId) : null;
  const actionUrl = strVal(input.actionUrl);

  const legacyPayload: Record<string, any> = {
    notification_id: notifId,
    teacher_id: teacherId,
    title_text: title,
    body_text: body,
    category_tag: categoryTag,
    is_read: false,
    created_at: nowIso,
  };
  if (groupUuidOrNull) legacyPayload.group_id = groupUuidOrNull;

  const unifiedPayload: Record<string, any> = {
    id: notifId,
    user_id: teacherId,
    group_id: firstNonEmpty(input.groupCode, input.groupId) || null,
    type: input.type,
    title,
    body,
    action_url: actionUrl,
    is_read: false,
    scheduled_for: input.scheduledFor || null,
    created_at: nowIso,
  };

  const [legacyRes, unifiedRes] = await Promise.all([
    sbRest('POST', 'teacher_notifications', legacyPayload, 'return=minimal').catch(() => ({
      ok: false,
      status: 500,
      data: null,
      errorText: 'failed',
    })),
    sbRest('POST', 'notifications', unifiedPayload, 'return=minimal').catch(() => ({
      ok: false,
      status: 500,
      data: null,
      errorText: 'failed',
    })),
  ]);

  const persisted = Boolean(legacyRes.ok || unifiedRes.ok);

  broadcastWsEvent(
    'notification:new',
    {
      id: notifId,
      type: input.type,
      title,
      body,
      category: categoryTag,
      groupId: firstNonEmpty(input.groupCode, input.groupId),
      actionUrl,
      isRead: false,
      createdAt: nowIso,
    },
    teacherId
  );

  return { id: notifId, persisted };
}

function getTashkentMinutesAndDay(): {
  dateIso: string;
  nowMin: number;
  weekdayCode: string;
} {
  const now = new Date();
  const tashkent = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  const dateIso = tashkent.toISOString().slice(0, 10);
  const nowMin = tashkent.getUTCHours() * 60 + tashkent.getUTCMinutes();
  const dayNames = ['Yak', 'Du', 'Se', 'Cho', 'Pa', 'Ju', 'Sha'];
  const weekdayCode = dayNames[tashkent.getUTCDay()] || 'Du';
  return { dateIso, nowMin, weekdayCode };
}

function parseStartTimeMinutes(raw: string): number | null {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  return h * 60 + min;
}

function groupRunsToday(groupRow: Record<string, any>, weekdayCode: string): boolean {
  const customDays = stringSliceVal(groupRow.custom_days_list);
  const sched = mapScheduleInputToDB(strVal(groupRow.schedule_type), customDays);
  const days = (sched.daysList || []).map(normalizeWeekdayPrefix);
  if (days.length === 0) return true;
  return days.includes(normalizeWeekdayPrefix(weekdayCode));
}

function formatLeadTimeLabel(minsLeft: number): string {
  if (minsLeft <= 1) return '1 daqiqadan so‘ng';
  return `${minsLeft} daqiqadan so‘ng`;
}

export function buildLessonReminderCopy(params: {
  groupCode: string;
  startHHMM: string;
  room: string;
  leadMin: number;
  bookTitle?: string;
  unitTitle?: string;
}): { title: string; body: string } {
  const title = `${params.groupCode} darsi ${formatLeadTimeLabel(params.leadMin)} boshlanadi`;
  const parts = [
    `${params.groupCode} guruhida soat ${params.startHHMM} da dars boshlanadi (${params.room}).`,
  ];
  if (params.bookTitle) {
    parts.push(`Darslik: ${params.bookTitle}.`);
  }
  if (params.unitTitle) {
    parts.push(`Bugungi mavzu: ${params.unitTitle}.`);
  }
  parts.push('Dars materiallari va jurnalni tayyorlab qo‘ying.');
  return { title, body: parts.join(' ') };
}

async function notificationAlreadyExistsToday(
  teacherId: string,
  groupId: string,
  titleFragment: string,
  dateIso: string
): Promise<boolean> {
  const rows = await sbOptionalGet(
    `teacher_notifications?teacher_id=eq.${encodeURIComponent(teacherId)}&group_id=eq.${encodeURIComponent(groupId)}&created_at=gte.${encodeURIComponent(`${dateIso}T00:00:00+05:00`)}&select=title_text&limit=20`
  );
  return rows.some((r) => strVal(r.title_text).includes(titleFragment));
}

export async function runNotificationSchedulerTick(): Promise<void> {
  const { dateIso, nowMin, weekdayCode } = getTashkentMinutesAndDay();

  // Reset in-memory dedup keys at midnight Tashkent time
  if (lastCleanupDate !== dateIso) {
    sentDedupKeys.clear();
    lastCleanupDate = dateIso;
  }

  const [groups, users, todayScheds, unitProgressRows, libraryBooks] = await Promise.all([
    sbOptionalGet('groups?is_active=eq.true&select=*&limit=200'),
    sbOptionalGet('users?role=in.(main_teacher,support_teacher,teacher,admin,director)&select=user_id,full_name,lesson_reminder_minutes&limit=200'),
    sbOptionalGet(`group_lesson_schedule?lesson_date=eq.${encodeURIComponent(dateIso)}&select=schedule_id,group_id&limit=200`),
    sbOptionalGet('group_unit_progress?select=group_id,book_id,book_title,current_unit,updated_at&limit=300'),
    sbOptionalGet('library_books?select=id,group_id,title,analysis_json&limit=200'),
  ]);

  if (groups.length === 0) return;

  const teacherPrefMap = new Map<string, number>();
  for (const u of users) {
    const uid = strVal(u.user_id);
    const pref = Math.max(5, Math.min(30, numVal(u.lesson_reminder_minutes, 10) || 10));
    if (uid) teacherPrefMap.set(uid, pref);
  }

  const schedByGroup = new Map<string, string>();
  for (const sc of todayScheds) {
    const gid = strVal(sc.group_id);
    const sid = strVal(sc.schedule_id);
    if (gid && sid) schedByGroup.set(gid, sid);
  }

  const progressByGroup = new Map<string, Record<string, any>>();
  for (const p of unitProgressRows) {
    const key = strVal(p.group_id);
    if (key) progressByGroup.set(key, p);
  }

  const bookById = new Map<string, Record<string, any>>();
  const bookByGroup = new Map<string, Record<string, any>>();
  for (const b of libraryBooks) {
    const bid = strVal(b.id);
    const bgid = strVal(b.group_id);
    if (bid) bookById.set(bid, b);
    if (bgid && !bookByGroup.has(bgid)) bookByGroup.set(bgid, b);
  }

  for (const grp of groups) {
    const groupUUID = strVal(grp.group_id);
    const groupCode = firstNonEmpty(grp.group_code, 'Guruh');
    const teacherId = strVal(grp.main_teacher_id);
    if (!groupUUID || !teacherId) continue;
    if (!groupRunsToday(grp, weekdayCode)) continue;

    const startMin = parseStartTimeMinutes(strVal(grp.lesson_start_time));
    if (startMin === null) continue;
    const durationMin = Math.max(30, numVal(grp.lesson_duration_min, 90) || 90);
    const leadMin = teacherPrefMap.get(teacherId) || 10;
    const minsUntilStart = startMin - nowMin;

    // 1) Pre-lesson reminder (STRICTLY within [leadMin - 1, leadMin] minutes before start)
    if (minsUntilStart >= Math.max(1, leadMin - 1) && minsUntilStart <= leadMin) {
      const dedupKey = `reminder:${dateIso}:${groupUUID}:${leadMin}`;
      if (!sentDedupKeys.has(dedupKey)) {
        const already = await notificationAlreadyExistsToday(teacherId, groupUUID, 'daqiqadan so‘ng boshlanadi', dateIso);
        if (!already) {
          const room = firstNonEmpty(grp.room_number, '1-xona');
          const startHHMM = strVal(grp.lesson_start_time).slice(0, 5);
          const progress = progressByGroup.get(groupCode) || progressByGroup.get(groupUUID) || null;
          const book =
            (progress?.book_id ? bookById.get(strVal(progress.book_id)) : null) ||
            bookByGroup.get(groupCode) ||
            bookByGroup.get(groupUUID) ||
            null;
          const bookTitle = firstNonEmpty(progress?.book_title, book?.title);
          const unitNum = numVal(progress?.current_unit, 0);
          const frozenTitles = Array.isArray(book?.analysis_json?.unitTitles)
            ? book!.analysis_json.unitTitles
            : [];
          const unitTitle = firstNonEmpty(
            unitNum > 0 && frozenTitles[unitNum - 1] ? String(frozenTitles[unitNum - 1]) : '',
            grp.current_unit_title,
            grp.current_unit_code,
            unitNum > 0 ? `Unit ${unitNum}` : ''
          );

          const copy = buildLessonReminderCopy({
            groupCode,
            startHHMM,
            room,
            leadMin: Math.max(1, minsUntilStart),
            bookTitle,
            unitTitle,
          });

          await emitTeacherNotification({
            teacherId,
            groupId: groupUUID,
            groupCode,
            type: 'lesson_reminder',
            categoryTag: 'Dars eslatmasi',
            title: copy.title,
            body: copy.body,
            actionUrl: '/app/my-lessons',
            scheduledFor: `${dateIso}T${startHHMM}:00+05:00`,
          });
        }
        sentDedupKeys.add(dedupKey);
      }
    }

    // 2) Unmarked attendance alert (after 30 min of lesson started, up to 20 min after lesson ends)
    const minsSinceStart = nowMin - startMin;
    if (minsSinceStart >= 30 && minsSinceStart <= durationMin + 20) {
      const attDedupKey = `unmarked:${dateIso}:${groupUUID}`;
      if (!sentDedupKeys.has(attDedupKey)) {
        const enrolls = await sbOptionalGet(
          `group_enrollments?group_id=eq.${encodeURIComponent(groupUUID)}&status_tag=neq.black_list&select=student_id&limit=100`
        );
        if (enrolls.length > 0) {
          const schedId = schedByGroup.get(groupUUID);
          let markedCount = 0;
          if (schedId) {
            const recs = await sbOptionalGet(
              `lesson_student_records?schedule_id=eq.${encodeURIComponent(schedId)}&select=student_id&limit=100`
            );
            markedCount = recs.length;
          }
          const unmarkedCount = Math.max(0, enrolls.length - markedCount);
          if (unmarkedCount > 0) {
            const already = await notificationAlreadyExistsToday(teacherId, groupUUID, 'davomat belgilanmagan', dateIso);
            if (!already) {
              await emitTeacherNotification({
                teacherId,
                groupId: groupUUID,
                groupCode,
                type: 'attendance_alert',
                categoryTag: 'Davomat',
                title: `${groupCode}: ${unmarkedCount} nafar o‘quvchida davomat belgilanmagan`,
                body: `Bugungi dars (${getTashkentTimeMeta().tashkentDateIso}) bo‘yicha ${groupCode} guruhida ${unmarkedCount} ta o‘quvchining davomati hali kiritilmagan.`,
                actionUrl: '/app/journal',
              });
            }
          }
        }
        sentDedupKeys.add(attDedupKey);
      }
    }
  }
}

export function startNotificationScheduler(): () => void {
  if (schedulerTimer) {
    return stopNotificationScheduler;
  }
  const startupTimeout = setTimeout(() => {
    runNotificationSchedulerTick().catch((err) => {
      console.warn('[NotificationScheduler] tick warning:', err?.message || err);
    });
  }, 15_000);
  startupTimeout.unref?.();

  schedulerTimer = setInterval(() => {
    runNotificationSchedulerTick().catch((err) => {
      console.warn('[NotificationScheduler] tick warning:', err?.message || err);
    });
  }, 60_000);
  schedulerTimer.unref?.();

  return () => {
    clearTimeout(startupTimeout);
    stopNotificationScheduler();
  };
}

export function stopNotificationScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
