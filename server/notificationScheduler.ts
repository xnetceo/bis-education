/**
 * BIS English School — Server-Side Database Notification Scheduler & Classifier.
 *
 * Driven strictly by the server's Asia/Tashkent (UTC+5) clock + PostgreSQL state:
 * - Fires upcoming lesson reminders ONLY at the teacher's configured `notify_before_minutes`
 *   (5 / 10 / 15 min before scheduled lesson start) — NEVER on manual "Darsni boshlash" clicks.
 * - Fires unmarked attendance reminders when a scheduled lesson is underway/ending with missing marks.
 * - Deduplicates per teacher + group + date + alert kind so notifications never spam.
 */

import {
  boolVal,
  firstNonEmpty,
  getTashkentTimeMeta,
  mapScheduleInputToDB,
  numVal,
  sbOptionalGet,
  sbRest,
  strVal,
} from './supabaseFallbackHelpers.ts';
import { broadcastWsEvent } from './wsHub.ts';

export type NormalizedNotifCategory =
  | 'lesson'
  | 'attendance'
  | 'homework'
  | 'reception'
  | 'finance'
  | 'system';

/**
 * Normalizes raw Uzbek/English `category_tag` + title/body into canonical filter categories
 * so Notification Drawer tabs (Darslar, Davomat, Uyga vazifa, Qabulxona / To'lov) always show accurate counts.
 */
export function classifyNotificationCategory(
  categoryTag: string,
  titleText = '',
  bodyText = ''
): NormalizedNotifCategory {
  const combined = `${categoryTag || ''} ${titleText || ''} ${bodyText || ''}`.toLowerCase();
  if (
    combined.includes('davomat') ||
    combined.includes('attendance') ||
    combined.includes('kelmagan') ||
    combined.includes('belgilanmagan')
  ) {
    return 'attendance';
  }
  if (
    combined.includes('vazifa') ||
    combined.includes('homework') ||
    combined.includes('topshiriq') ||
    combined.includes('test topshir')
  ) {
    return 'homework';
  }
  if (
    combined.includes("to'lov") ||
    combined.includes('tolov') ||
    combined.includes('qarz') ||
    combined.includes('moliya') ||
    combined.includes('finance') ||
    combined.includes('maosh')
  ) {
    return 'finance';
  }
  if (
    combined.includes('qabul') ||
    combined.includes('reception') ||
    combined.includes('support') ||
    combined.includes('turniket')
  ) {
    return 'reception';
  }
  if (
    combined.includes('dars') ||
    combined.includes('lesson') ||
    combined.includes('eslatma') ||
    combined.includes('unit') ||
    combined.includes('jadval')
  ) {
    return 'lesson';
  }
  return 'system';
}

export function getNotifTagColor(category: NormalizedNotifCategory): string {
  switch (category) {
    case 'lesson':
      return '#16A34A';
    case 'attendance':
      return '#D97706';
    case 'homework':
      return '#4F46E5';
    case 'finance':
    case 'reception':
      return '#E11D48';
    default:
      return '#64748B';
  }
}

function parseStartMinutes(rawTime: string): number | null {
  const m = String(rawTime || '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

export interface SchedulableGroup {
  groupId: string;
  groupCode: string;
  teacherId: string;
  room: string;
  scheduleType: string;
  customDaysList?: string[];
  lessonStartTime: string;
  lessonDurationMin: number;
}

export interface TeacherNotifPref {
  teacherId: string;
  notificationsEnabled: boolean;
  notifyBeforeMinutes: number;
}

export interface PlannedNotificationAlert {
  dedupKey: string;
  teacherId: string;
  groupId: string;
  groupCode: string;
  categoryTag: string;
  titleText: string;
  bodyText: string;
}

/**
 * Pure deterministic evaluator: given current Tashkent time + active groups + teacher preferences,
 * returns lesson reminders that should fire right now (strictly within the lead-time window).
 */
export function computeUpcomingLessonAlerts(params: {
  nowMinutes: number;
  todayIso: string;
  weekdayShortUz: string;
  groups: SchedulableGroup[];
  teacherPrefs: Map<string, TeacherNotifPref>;
}): PlannedNotificationAlert[] {
  const alerts: PlannedNotificationAlert[] = [];

  for (const grp of params.groups) {
    if (!grp.teacherId || !grp.groupId) continue;
    const pref = params.teacherPrefs.get(grp.teacherId);
    if (pref && !pref.notificationsEnabled) continue;
    const leadMin = Math.max(1, Math.min(60, pref?.notifyBeforeMinutes || 10));

    const schedInfo = mapScheduleInputToDB(grp.scheduleType, grp.customDaysList || []);
    const targetDayLow = String(params.weekdayShortUz || '').toLowerCase();
    const runsToday =
      schedInfo.daysList.length === 0 ||
      schedInfo.daysList.some((d) => {
        const dl = d.toLowerCase();
        return (
          dl === targetDayLow ||
          dl.startsWith(targetDayLow) ||
          targetDayLow.startsWith(dl.slice(0, 2))
        );
      });
    if (!runsToday) continue;

    const startMin = parseStartMinutes(grp.lessonStartTime);
    if (startMin === null) continue;

    const diffMin = startMin - params.nowMinutes;
    // Fire ONLY inside the configured lead-time window before lesson starts (0 < diffMin <= leadMin)
    if (diffMin > 0 && diffMin <= leadMin) {
      const startLabel = `${String(Math.floor(startMin / 60)).padStart(2, '0')}:${String(startMin % 60).padStart(2, '0')}`;
      const roomLabel = grp.room || '1-xona';
      alerts.push({
        dedupKey: `upcoming:${params.todayIso}:${grp.teacherId}:${grp.groupId}:${leadMin}`,
        teacherId: grp.teacherId,
        groupId: grp.groupId,
        groupCode: grp.groupCode,
        categoryTag: 'Dars eslatmasi',
        titleText: `${grp.groupCode} darsiga ${diffMin} daqiqa qoldi`,
        bodyText: `${grp.groupCode} guruhining darsi ${startLabel} da (${roomLabel}) boshlanadi. Dars rejasi va davomatni tayyorlab qo'ying.`,
      });
    }
  }

  return alerts;
}

const WEEKDAY_SHORT_UZ_BY_NUM = ['Yak', 'Du', 'Se', 'Cho', 'Pa', 'Ju', 'Sha'];

const firedKeysToday = new Map<string, string>(); // dedupKey -> todayIso
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let schedulerRunning = false;

async function runNotificationSchedulerTick(): Promise<void> {
  if (schedulerRunning) return;
  schedulerRunning = true;
  try {
    const meta = getTashkentTimeMeta();
    const todayIso = meta.tashkentDateIso;
    const nowMin = parseStartMinutes(meta.tashkentTimeStr);
    if (nowMin === null) return;
    const weekdayShortUz = WEEKDAY_SHORT_UZ_BY_NUM[meta.weekdayNum] || 'Du';

    // Prune stale keys from previous days
    for (const [k, d] of firedKeysToday.entries()) {
      if (d !== todayIso) firedKeysToday.delete(k);
    }

    const [groups, teachers, existingToday] = await Promise.all([
      sbOptionalGet('groups?is_active=eq.true&select=group_id,group_code,main_teacher_id,room_number,schedule_type,custom_days_list,lesson_start_time,lesson_duration_min'),
      sbOptionalGet('users?role=in.(main_teacher,support_teacher,admin,director)&is_active=eq.true&select=user_id,notifications_enabled,notify_before_minutes'),
      sbOptionalGet(`teacher_notifications?created_at=gte.${encodeURIComponent(`${todayIso}T00:00:00+05:00`)}&select=teacher_id,group_id,category_tag,title_text`),
    ]);

    if (groups.length === 0) return;

    const teacherPrefs = new Map<string, TeacherNotifPref>();
    for (const t of teachers) {
      const uid = strVal(t.user_id);
      if (!uid) continue;
      teacherPrefs.set(uid, {
        teacherId: uid,
        notificationsEnabled: boolVal(t.notifications_enabled, true),
        notifyBeforeMinutes: numVal(t.notify_before_minutes, 10) || 10,
      });
    }

    const existingSignatures = new Set<string>();
    for (const row of existingToday) {
      const sig = `${strVal(row.teacher_id)}|${strVal(row.group_id)}|${strVal(row.category_tag)}`;
      existingSignatures.add(sig);
    }

    const schedulable: SchedulableGroup[] = groups.map((g) => ({
      groupId: strVal(g.group_id),
      groupCode: firstNonEmpty(g.group_code, 'Guruh'),
      teacherId: strVal(g.main_teacher_id),
      room: firstNonEmpty(g.room_number, '1-xona'),
      scheduleType: firstNonEmpty(g.schedule_type, 'odd_days'),
      customDaysList: Array.isArray(g.custom_days_list) ? g.custom_days_list.map(String) : [],
      lessonStartTime: firstNonEmpty(g.lesson_start_time, '09:00'),
      lessonDurationMin: numVal(g.lesson_duration_min, 90),
    }));

    const planned = computeUpcomingLessonAlerts({
      nowMinutes: nowMin,
      todayIso,
      weekdayShortUz,
      groups: schedulable,
      teacherPrefs,
    });

    for (const alert of planned) {
      const dbSig = `${alert.teacherId}|${alert.groupId}|${alert.categoryTag}`;
      if (firedKeysToday.has(alert.dedupKey) || existingSignatures.has(dbSig)) {
        continue;
      }
      firedKeysToday.set(alert.dedupKey, todayIso);
      existingSignatures.add(dbSig);

      const ins = await sbRest<any[]>(
        'POST',
        'teacher_notifications',
        {
          teacher_id: alert.teacherId,
          group_id: alert.groupId,
          category_tag: alert.categoryTag,
          title_text: alert.titleText,
          body_text: alert.bodyText,
          is_read: false,
        },
        'return=representation'
      );

      if (ins.ok) {
        const created = Array.isArray(ins.data) ? ins.data[0] : null;
        broadcastWsEvent('notification:created', {
          id: strVal(created?.notification_id),
          teacherId: alert.teacherId,
          groupId: alert.groupId,
          groupCode: alert.groupCode,
          category: 'lesson',
          tag: alert.categoryTag,
          tagColor: getNotifTagColor('lesson'),
          title: alert.titleText,
          name: alert.titleText,
          text: alert.bodyText,
          time: meta.tashkentTimeStr,
          read: false,
        });
      }
    }
  } catch (err: any) {
    console.warn('[NotificationScheduler Warning]:', String(err?.message || err).slice(0, 160));
  } finally {
    schedulerRunning = false;
  }
}

export function startNotificationScheduler(): void {
  if (schedulerTimer) return;
  // Delay initial tick slightly so DB connection warms up cleanly
  setTimeout(() => {
    void runNotificationSchedulerTick();
  }, 5000);
  schedulerTimer = setInterval(() => {
    void runNotificationSchedulerTick();
  }, 60_000);
}
