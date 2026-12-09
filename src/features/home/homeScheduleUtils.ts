/**
 * Pure schedule & nearest-lesson selection helpers for HomeScreen and PlatformContext.
 */

export interface HomeGroupLike {
  id: string;
  name?: string;
  sched?: string;
  daysList?: string[];
  daysUz?: string;
  time?: string;
  sortMin?: number;
  isLive?: boolean;
  isPinned?: boolean;
  startDate?: string;
}

export type HomeScheduleTab = 'today' | 'odd' | 'even' | 'daily';

const UZ_WEEKDAYS_BY_JS_DAY = [
  'Yakshanba',
  'Dushanba',
  'Seshanba',
  'Chorshanba',
  'Payshanba',
  'Juma',
  'Shanba',
];

function normalizeDayPrefix(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .slice(0, 2);
}

export function getTashkentNowParts(now: Date = new Date()): {
  weekdayUz: string;
  nowMinutes: number;
  dateIso: string;
} {
  const shifted = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  const weekdayUz = UZ_WEEKDAYS_BY_JS_DAY[shifted.getUTCDay()] || 'Dushanba';
  const nowMinutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  const dateIso = shifted.toISOString().slice(0, 10);
  return { weekdayUz, nowMinutes, dateIso };
}

export function getTashkentTodayIso(now: Date = new Date()): string {
  return getTashkentNowParts(now).dateIso;
}

export function hasGroupStartedOnDate(group: HomeGroupLike, dateIso: string): boolean {
  const start = String(group?.startDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return true;
  return dateIso >= start;
}

export function parseGroupStartMinutes(group: HomeGroupLike): number | null {
  if (typeof group?.sortMin === 'number' && Number.isFinite(group.sortMin) && group.sortMin > 0) {
    return group.sortMin;
  }
  const m = String(group?.time || '').trim().match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  return h * 60 + min;
}

export function groupRunsOnWeekday(group: HomeGroupLike, weekdayUz: string): boolean {
  const targetPrefix = normalizeDayPrefix(weekdayUz);
  if (!targetPrefix) return false;
  const list = Array.isArray(group?.daysList) ? group.daysList : [];
  if (list.length > 0) {
    return list.some((d) => normalizeDayPrefix(d) === targetPrefix);
  }
  const sched = String(group?.sched || '').toLowerCase();
  if (sched === 'daily') return targetPrefix !== 'ya';
  if (sched === 'odd') return ['du', 'ch', 'ju'].includes(targetPrefix);
  if (sched === 'even') return ['se', 'pa', 'sh'].includes(targetPrefix);
  return false;
}

export function getGroupDurationMinutes(group: HomeGroupLike): number {
  const sched = String(group?.sched || '').toLowerCase();
  const daysUz = String(group?.daysUz || '').toLowerCase();
  if (sched === 'daily' || daysUz.includes('har kun')) return 60;
  return 90;
}

/**
 * Picks the single most relevant lesson group when the teacher opens the app:
 * 1. Any currently LIVE lesson group.
 * 2. Among today's scheduled groups:
 *    - a currently in-progress lesson window, OR
 *    - the nearest upcoming lesson today, OR
 *    - the most recently finished lesson today.
 * 3. Otherwise, the earliest group by start time across the week.
 */
export function pickNearestLessonGroup<T extends HomeGroupLike>(
  groups: T[],
  now: Date = new Date()
): T | null {
  if (!Array.isArray(groups) || groups.length === 0) return null;

  const liveGroup = groups.find((g) => Boolean(g?.isLive));
  if (liveGroup) return liveGroup;

  const { weekdayUz, nowMinutes, dateIso } = getTashkentNowParts(now);
  const todays = groups.filter(
    (g) => hasGroupStartedOnDate(g, dateIso) && groupRunsOnWeekday(g, weekdayUz)
  );

  const scoreGroup = (g: T): number => {
    const start = parseGroupStartMinutes(g);
    if (start === null) return 99_999;
    const dur = getGroupDurationMinutes(g);
    // Currently within scheduled class window => top priority
    if (nowMinutes >= start - 10 && nowMinutes <= start + dur) {
      return Math.abs(nowMinutes - start);
    }
    // Upcoming later today => prioritize closest future start
    if (start > nowMinutes) {
      return 1_000 + (start - nowMinutes);
    }
    // Already ended earlier today => lower priority, closest to now first
    return 10_000 + (nowMinutes - start);
  };

  if (todays.length > 0) {
    return [...todays].sort((a, b) => scoreGroup(a) - scoreGroup(b))[0] || todays[0];
  }

  return (
    [...groups].sort((a, b) => {
      const sa = parseGroupStartMinutes(a) ?? 9_999;
      const sb = parseGroupStartMinutes(b) ?? 9_999;
      return sa - sb;
    })[0] || groups[0]
  );
}

/**
 * Resolves the best initial schedule tab without "Barchasi":
 * Defaults to 'today' whenever at least one lesson runs today or is live;
 * otherwise falls back to the nearest group's schedule ('odd' | 'even' | 'daily').
 */
export function resolveInitialScheduleTab(
  groups: HomeGroupLike[],
  now: Date = new Date()
): HomeScheduleTab {
  if (!Array.isArray(groups) || groups.length === 0) return 'today';
  const { weekdayUz, dateIso } = getTashkentNowParts(now);
  const hasTodayOrLive = groups.some(
    (g) => Boolean(g?.isLive) || (hasGroupStartedOnDate(g, dateIso) && groupRunsOnWeekday(g, weekdayUz))
  );
  if (hasTodayOrLive) return 'today';

  const nearest = pickNearestLessonGroup(groups, now);
  const sched = String(nearest?.sched || '').toLowerCase();
  if (sched === 'odd' || sched === 'even' || sched === 'daily') {
    return sched;
  }
  return 'today';
}

/**
 * Strictly sorts groups in chronological start-time order (09:00 -> 10:30 -> 14:00 -> 18:30),
 * with alphabetical fallback for groups sharing the exact same start time.
 */
export function sortGroupsByStartTime<T extends HomeGroupLike>(groups: T[]): T[] {
  if (!Array.isArray(groups)) return [];
  return [...groups].sort((a, b) => {
    const sa = parseGroupStartMinutes(a) ?? 99_999;
    const sb = parseGroupStartMinutes(b) ?? 99_999;
    if (sa !== sb) return sa - sb;
    return String(a?.name || a?.id || '').localeCompare(String(b?.name || b?.id || ''));
  });
}

function resolveGroupScheduleBucket(group: HomeGroupLike): 'odd' | 'even' | 'daily' | 'other' {
  const sched = String(group?.sched || '').trim().toLowerCase();
  if (sched === 'odd' || sched === 'toq') return 'odd';
  if (sched === 'even' || sched === 'juft') return 'even';
  if (sched === 'daily' || sched.includes('har kun')) return 'daily';

  const days = Array.isArray(group?.daysList) ? group.daysList.map(normalizeDayPrefix) : [];
  if (days.length >= 5) return 'daily';
  if (days.length > 0) {
    const hasOdd = days.some((d) => ['du', 'ch', 'ju'].includes(d));
    const hasEven = days.some((d) => ['se', 'pa', 'sh'].includes(d));
    if (hasOdd && !hasEven) return 'odd';
    if (hasEven && !hasOdd) return 'even';
    if (hasOdd && hasEven) return 'daily';
  }

  const daysUz = String(group?.daysUz || '').toLowerCase();
  if (daysUz.includes('har kun')) return 'daily';
  if (daysUz.includes('du') && daysUz.includes('ch')) return 'odd';
  if (daysUz.includes('se') && daysUz.includes('pa')) return 'even';
  return 'other';
}

/**
 * Filters groups by selected Home schedule tab and returns them strictly sorted by start time.
 */
export function filterGroupsByScheduleTab<T extends HomeGroupLike>(
  groups: T[],
  tab: HomeScheduleTab,
  now: Date = new Date()
): T[] {
  const sorted = sortGroupsByStartTime(groups);
  const { weekdayUz, dateIso } = getTashkentNowParts(now);

  return sorted.filter((g) => {
    if (tab === 'today') {
      return Boolean(g?.isLive) || (hasGroupStartedOnDate(g, dateIso) && groupRunsOnWeekday(g, weekdayUz));
    }
    const bucket = resolveGroupScheduleBucket(g);
    if (tab === 'odd') return bucket === 'odd';
    if (tab === 'even') return bucket === 'even';
    if (tab === 'daily') return bucket === 'daily';
    return true;
  });
}

