/**
 * Pure schedule & nearest-lesson selection helpers for HomeScreen and PlatformContext.
 * All time calculations use authoritative Asia/Tashkent (UTC+5) offsets derived from UTC
 * so behavior is 100% identical on local dev machines, mobile browsers, and UTC cloud servers.
 */

export interface HomeGroupLike {
  id: string;
  uuid?: string;
  name?: string;
  code?: string;
  sched?: string;
  daysList?: string[];
  daysUz?: string;
  time?: string;
  startTime?: string;
  durationMin?: number;
  sortMin?: number;
  isLive?: boolean;
  isPinned?: boolean;
  startDate?: string;
}

export interface ActiveLiveSessionLike {
  status?: string | null;
  groupId?: string | null;
  groupName?: string | null;
}

export type HomeScheduleTab = 'today' | 'odd' | 'even' | 'daily';

export type LessonFocusReason =
  | 'live'
  | 'in_progress'
  | 'upcoming_today'
  | 'upcoming_next'
  | 'fallback';

const UZ_WEEKDAYS_BY_JS_DAY = [
  'Yakshanba',
  'Dushanba',
  'Seshanba',
  'Chorshanba',
  'Payshanba',
  'Juma',
  'Shanba',
];

const WEEKDAY_TOKENS_BY_JS_DAY: Record<number, string[]> = {
  0: ['ya', 'yak', 'sun', 'вс', 'воскр'],
  1: ['du', 'dush', 'mon', 'пн', 'понед'],
  2: ['se', 'sesh', 'tue', 'вт', 'вторн'],
  3: ['ch', 'cho', 'chor', 'wed', 'ср', 'сред'],
  4: ['pa', 'pay', 'thu', 'чт', 'четв'],
  5: ['ju', 'jum', 'fri', 'пт', 'пятн'],
  6: ['sh', 'sha', 'shan', 'sat', 'сб', 'субб'],
};

function normalizeDayString(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[‘’`´']/g, "'");
}

function resolveJsWeekdayFromToken(raw: unknown): number | null {
  const clean = normalizeDayString(raw);
  if (!clean) return null;
  for (const [dayIdxStr, tokens] of Object.entries(WEEKDAY_TOKENS_BY_JS_DAY)) {
    if (tokens.some((tok) => clean === tok || clean.startsWith(tok))) {
      return Number(dayIdxStr);
    }
  }
  return null;
}

export function getTashkentNowParts(now: Date = new Date()): {
  weekdayUz: string;
  weekdayNum: number;
  nowMinutes: number;
  dateIso: string;
} {
  const safeMs = Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
  const shifted = new Date(safeMs + 5 * 60 * 60 * 1000);
  const weekdayNum = shifted.getUTCDay();
  const weekdayUz = UZ_WEEKDAYS_BY_JS_DAY[weekdayNum] || 'Dushanba';
  const nowMinutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  const dateIso = shifted.toISOString().slice(0, 10);
  return { weekdayUz, weekdayNum, nowMinutes, dateIso };
}

export function getTashkentTodayIso(now: Date = new Date()): string {
  return getTashkentNowParts(now).dateIso;
}

export function matchesLiveSessionGroup(
  group: HomeGroupLike | null | undefined,
  activeLiveSession?: ActiveLiveSessionLike | string | null
): boolean {
  if (!group) return false;
  if (Boolean(group.isLive)) return true;
  if (!activeLiveSession) return false;

  if (typeof activeLiveSession === 'string') {
    const target = activeLiveSession.trim().toLowerCase();
    if (!target) return false;
    return [group.id, group.uuid, group.name, group.code].some(
      (candidate) => String(candidate || '').trim().toLowerCase() === target
    );
  }

  if (activeLiveSession.status && activeLiveSession.status !== 'live') {
    return false;
  }

  const liveId = String(activeLiveSession.groupId || '').trim().toLowerCase();
  const liveName = String(activeLiveSession.groupName || '').trim().toLowerCase();
  const groupKeys = [group.id, group.uuid, group.name, group.code]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  if (liveId && groupKeys.includes(liveId)) return true;
  if (liveName && groupKeys.includes(liveName)) return true;
  return false;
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
  const timeSource = String(group?.startTime || group?.time || '').trim();
  const m = timeSource.match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

export function getGroupDurationMinutes(group: HomeGroupLike): number {
  const explicitDur = Number(group?.durationMin);
  if (Number.isFinite(explicitDur) && explicitDur >= 20 && explicitDur <= 300) {
    return Math.round(explicitDur);
  }

  const rangeMatch = String(group?.time || '')
    .trim()
    .match(/(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/);
  if (rangeMatch) {
    const startMin = Number(rangeMatch[1]) * 60 + Number(rangeMatch[2]);
    const endMin = Number(rangeMatch[3]) * 60 + Number(rangeMatch[4]);
    const diff = endMin - startMin;
    if (Number.isFinite(diff) && diff >= 20 && diff <= 300) {
      return diff;
    }
  }

  const sched = String(group?.sched || '').toLowerCase();
  const daysUz = String(group?.daysUz || '').toLowerCase();
  if (sched === 'daily' || daysUz.includes('har kun')) return 60;
  return 90;
}

export function groupRunsOnWeekday(group: HomeGroupLike, weekdayUz: string): boolean {
  const targetDayNum = resolveJsWeekdayFromToken(weekdayUz);
  if (targetDayNum === null) return false;

  const list = Array.isArray(group?.daysList) ? group.daysList : [];
  if (list.length > 0) {
    return list.some((d) => resolveJsWeekdayFromToken(d) === targetDayNum);
  }

  const sched = normalizeDayString(group?.sched);
  if (sched === 'daily' || sched.includes('har kun')) return targetDayNum >= 1 && targetDayNum <= 6;
  if (sched === 'odd' || sched === 'toq') return targetDayNum === 1 || targetDayNum === 3 || targetDayNum === 5;
  if (sched === 'even' || sched === 'juft') return targetDayNum === 2 || targetDayNum === 4 || targetDayNum === 6;

  const daysUz = normalizeDayString(group?.daysUz);
  if (daysUz) {
    if (daysUz.includes('har kun') || daysUz.includes('daily')) {
      return targetDayNum >= 1 && targetDayNum <= 6;
    }
    const parts = daysUz.split(/[,\-–—·/]+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) {
      return parts.some((p) => resolveJsWeekdayFromToken(p) === targetDayNum);
    }
  }

  return false;
}

export function resolveGroupScheduleBucket(
  group: HomeGroupLike
): 'odd' | 'even' | 'daily' | 'other' {
  const sched = normalizeDayString(group?.sched);
  if (sched === 'odd' || sched === 'toq') return 'odd';
  if (sched === 'even' || sched === 'juft') return 'even';
  if (sched === 'daily' || sched.includes('har kun')) return 'daily';

  const dayNums = Array.isArray(group?.daysList)
    ? group.daysList
        .map(resolveJsWeekdayFromToken)
        .filter((d): d is number => d !== null)
    : [];
  if (dayNums.length >= 5) return 'daily';
  if (dayNums.length > 0) {
    const hasOdd = dayNums.some((d) => d === 1 || d === 3 || d === 5);
    const hasEven = dayNums.some((d) => d === 2 || d === 4 || d === 6);
    if (hasOdd && !hasEven) return 'odd';
    if (hasEven && !hasOdd) return 'even';
    if (hasOdd && hasEven) return 'daily';
  }

  const daysUz = normalizeDayString(group?.daysUz);
  if (daysUz.includes('har kun') || daysUz.includes('daily')) return 'daily';
  if (daysUz.includes('du') && daysUz.includes('ch')) return 'odd';
  if (daysUz.includes('se') && daysUz.includes('pa')) return 'even';
  return 'other';
}

export interface NearestLessonResult<T extends HomeGroupLike = HomeGroupLike> {
  group: T | null;
  reason: LessonFocusReason;
  minutesUntilStart: number | null;
  recommendedTab: HomeScheduleTab;
}

/**
 * Picks the single most relevant lesson group when the teacher opens the app:
 * 1. Any currently LIVE lesson group (via `group.isLive` or `activeLiveSession`).
 * 2. Among today's scheduled groups:
 *    - a currently in-progress lesson window [start - 15min, start + duration), OR
 *    - the nearest upcoming lesson later today.
 * 3. Chronologically nearest upcoming lesson across the next 7 days (days 1..7),
 *    respecting each group's schedule days and startDate.
 * 4. Fallback: most recently finished lesson today, or earliest group by start time.
 */
export function resolveNearestLessonFocus<T extends HomeGroupLike>(
  groups: T[],
  now: Date = new Date(),
  activeLiveSession?: ActiveLiveSessionLike | string | null
): NearestLessonResult<T> {
  if (!Array.isArray(groups) || groups.length === 0) {
    return {
      group: null,
      reason: 'fallback',
      minutesUntilStart: null,
      recommendedTab: 'today',
    };
  }

  const { weekdayUz, nowMinutes, dateIso } = getTashkentNowParts(now);

  // 1) Currently LIVE lesson ALWAYS wins
  const liveGroup = groups.find((g) => matchesLiveSessionGroup(g, activeLiveSession));
  if (liveGroup) {
    return {
      group: liveGroup,
      reason: 'live',
      minutesUntilStart: 0,
      recommendedTab: 'today',
    };
  }

  const todays = groups.filter(
    (g) => hasGroupStartedOnDate(g, dateIso) && groupRunsOnWeekday(g, weekdayUz)
  );

  // 2) Currently IN-PROGRESS lesson window today [start - 15m, start + duration)
  const inProgressCandidates: Array<{ group: T; distance: number; startDelta: number }> = [];
  const upcomingTodayCandidates: Array<{ group: T; minutesUntil: number }> = [];
  const finishedTodayCandidates: Array<{ group: T; minutesSinceEnd: number }> = [];

  for (const g of todays) {
    const start = parseGroupStartMinutes(g);
    if (start === null) continue;
    const dur = getGroupDurationMinutes(g);
    const end = start + dur;

    if (nowMinutes >= start - 15 && nowMinutes < end) {
      inProgressCandidates.push({
        group: g,
        distance: Math.abs(nowMinutes - start),
        startDelta: start - nowMinutes,
      });
    } else if (start > nowMinutes) {
      upcomingTodayCandidates.push({
        group: g,
        minutesUntil: start - nowMinutes,
      });
    } else {
      finishedTodayCandidates.push({
        group: g,
        minutesSinceEnd: nowMinutes - end,
      });
    }
  }

  if (inProgressCandidates.length > 0) {
    inProgressCandidates.sort((a, b) => a.distance - b.distance);
    const best = inProgressCandidates[0];
    return {
      group: best.group,
      reason: 'in_progress',
      minutesUntilStart: Math.max(0, best.startDelta),
      recommendedTab: 'today',
    };
  }

  // 3) Nearest UPCOMING lesson later today
  if (upcomingTodayCandidates.length > 0) {
    upcomingTodayCandidates.sort((a, b) => a.minutesUntil - b.minutesUntil);
    const best = upcomingTodayCandidates[0];
    return {
      group: best.group,
      reason: 'upcoming_today',
      minutesUntilStart: best.minutesUntil,
      recommendedTab: 'today',
    };
  }

  // 4) Chronologically nearest UPCOMING lesson in the next 7 days (days 1..7)
  let bestFuture: { group: T; minutesUntil: number } | null = null;
  for (let dayOffset = 1; dayOffset <= 7; dayOffset++) {
    const futureDate = new Date(now.getTime() + dayOffset * 24 * 60 * 60 * 1000);
    const { weekdayUz: futWeekday, dateIso: futDateIso } = getTashkentNowParts(futureDate);
    for (const g of groups) {
      if (!hasGroupStartedOnDate(g, futDateIso)) continue;
      if (!groupRunsOnWeekday(g, futWeekday)) continue;
      const start = parseGroupStartMinutes(g);
      if (start === null) continue;
      const minutesUntil = dayOffset * 1440 + start - nowMinutes;
      if (!bestFuture || minutesUntil < bestFuture.minutesUntil) {
        bestFuture = { group: g, minutesUntil };
      }
    }
    if (bestFuture) break;
  }

  if (bestFuture) {
    const g = bestFuture.group;
    const isAlsoInTodayTab =
      hasGroupStartedOnDate(g, dateIso) && groupRunsOnWeekday(g, weekdayUz);
    const bucket = resolveGroupScheduleBucket(g);
    const recommendedTab: HomeScheduleTab = isAlsoInTodayTab
      ? 'today'
      : bucket === 'odd' || bucket === 'even' || bucket === 'daily'
        ? bucket
        : 'today';
    return {
      group: g,
      reason: 'upcoming_next',
      minutesUntilStart: bestFuture.minutesUntil,
      recommendedTab,
    };
  }

  // 5) Fallback: most recently finished lesson today, or earliest group by start time
  if (finishedTodayCandidates.length > 0) {
    finishedTodayCandidates.sort((a, b) => a.minutesSinceEnd - b.minutesSinceEnd);
    return {
      group: finishedTodayCandidates[0].group,
      reason: 'fallback',
      minutesUntilStart: null,
      recommendedTab: 'today',
    };
  }

  const earliest = sortGroupsByStartTime(groups)[0] || groups[0];
  const bucket = resolveGroupScheduleBucket(earliest);
  return {
    group: earliest,
    reason: 'fallback',
    minutesUntilStart: null,
    recommendedTab:
      bucket === 'odd' || bucket === 'even' || bucket === 'daily' ? bucket : 'today',
  };
}

export function pickNearestLessonGroup<T extends HomeGroupLike>(
  groups: T[],
  now: Date = new Date(),
  activeLiveSession?: ActiveLiveSessionLike | string | null
): T | null {
  return resolveNearestLessonFocus(groups, now, activeLiveSession).group;
}

/**
 * Resolves the best initial schedule tab without "Barchasi":
 * Always guarantees the picked live/nearest lesson is visible inside the returned tab.
 */
export function resolveInitialScheduleTab(
  groups: HomeGroupLike[],
  now: Date = new Date(),
  activeLiveSession?: ActiveLiveSessionLike | string | null
): HomeScheduleTab {
  return resolveNearestLessonFocus(groups, now, activeLiveSession).recommendedTab;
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

/**
 * Filters groups by selected Home schedule tab and returns them strictly sorted by start time.
 */
export function filterGroupsByScheduleTab<T extends HomeGroupLike>(
  groups: T[],
  tab: HomeScheduleTab,
  now: Date = new Date(),
  activeLiveSession?: ActiveLiveSessionLike | string | null
): T[] {
  const sorted = sortGroupsByStartTime(groups);
  const { weekdayUz, dateIso } = getTashkentNowParts(now);

  return sorted.filter((g) => {
    if (tab === 'today') {
      return (
        matchesLiveSessionGroup(g, activeLiveSession) ||
        (hasGroupStartedOnDate(g, dateIso) && groupRunsOnWeekday(g, weekdayUz))
      );
    }
    const bucket = resolveGroupScheduleBucket(g);
    if (tab === 'odd') return bucket === 'odd';
    if (tab === 'even') return bucket === 'even';
    if (tab === 'daily') return bucket === 'daily';
    return true;
  });
}
