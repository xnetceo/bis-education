export interface StudentHistoryEntry {
  date: string;
  unit: string;
  score: number;
}

export interface WrongAnswerEntry {
  question: string;
  studentAnswer: string;
  correctAnswer: string;
}

export interface AttendanceHistoryEntry {
  att: string;
  reason: string;
  time: string;
  date: string;
  updatedAt: string;
}

export interface StudentRecord {
  id: string;
  teacherId?: string;
  name: string;
  parentName: string;
  fatherName?: string;
  fatherPhone?: string;
  motherName?: string;
  motherPhone?: string;
  primaryParentRelation?: 'father' | 'mother' | 'guardian' | string;
  parentTelegram?: string;
  group: string;
  phone: string;
  parentPhone?: string;
  parentTg?: string;
  avatar: string;
  status: string;
  finance: 'paid' | 'pending' | 'black' | 'shield' | 'unpaid' | string;
  paymentStatus?: 'paid' | 'unpaid' | string;
  remainingPaidLessons?: number;
  monthlyLessonsQuota?: number;
  debt?: number;
  debtAmount?: number;
  price: number;
  lastPaid: string;
  nextPaid: string;
  lastPaymentDate?: string;
  nextPaymentDate?: string;
  dueDate?: string;
  rating: number;
  weak?: string;
  hwDone?: boolean;
  att?: string;
  attReason?: string;
  attTime?: string;
  attUpdatedAt?: string;
  attMarkedCount?: number;
  attendanceChangeCount?: number;
  lastOverrideConfirmed?: boolean;
  attendanceHistory?: AttendanceHistoryEntry[];
  act?: number;
  coins?: number;
  scores?: any;
  wrongAnswers?: WrongAnswerEntry[];
  appeal?: boolean;
  isNew?: boolean;
  isPotentialFail?: boolean;
  isWatchlist?: boolean;
  isXavfFlagged?: boolean;
  isNazoratFlagged?: boolean;
  watchlistReason?: string;
  history?: StudentHistoryEntry[];
  receptionNotifiedAt?: string;
}

export interface GroupRecord {
  id: string;
  teacherId?: string;
  sortMin?: number;
  name: string;
  level: string;
  room: string;
  sched?: string;
  daysList?: string[];
  daysUz: string;
  time: string;
  price: number;
  paidCount: number;
  unpaidCount: number;
  rating: number;
  attPct?: number;
  hwPct?: number;
  isLive?: boolean;
  isPinned?: boolean;
  unit?: string;
  unitCode?: string;
  unitTitle?: string;
  unitTopic?: string;
  mergedUnitCodes?: string[];
  unmarkedCount?: number;
  unmarkedNames?: string[];
  attendanceReminder?: string;
  chartPts?: number[];
  skills?: number[];
}

export interface DbUserRecord {
  id: string;
  uuid?: string;
  password: string;
  name: string;
  phone: string;
  role: 'staff';
  email: string;
  avatar: string;
  branch?: string;
  telegram?: string;
  bio?: string;
  sharePct?: number;
  cardNumber?: string;
  notificationsEnabled?: boolean;
  notifyBeforeMinutes?: number;
  createdAt: string;
}

export interface ReceptionGateAlert {
  id: string;
  studentId: string;
  studentName: string;
  parentName: string;
  studentPhone: string;
  parentPhone: string;
  parentTg: string;
  avatar: string;
  studentAvatar: string;
  groupId: string;
  groupName: string;
  lessonTime: string;
  daysUz: string;
  room: string;
  debtAmount: number;
  sentAt: string;
  status: 'active' | 'stopped';
}

export interface SupportDispatchTicket {
  id: string;
  studentId: string;
  studentName: string;
  studentAvatar: string;
  groupId: string;
  groupTime: string;
  parentName: string;
  parentPhone: string;
  parentTg: string;
  triggerType: 'xavf' | 'nazorat' | 'auto_weak_score' | 'manual_support';
  reason: string;
  weakTopic: string;
  unitCode: string;
  latestScore: number;
  wrongAnswers: WrongAnswerEntry[];
  assignedByTeacherId: string;
  assignedByTeacherName: string;
  assignedSlot?: string;
  status: 'pending' | 'in_progress' | 'resolved';
  createdAt: string;
}

export const STRICT_TEACHER_ID = '202601';
export const PRIMARY_TEACHER_UUID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
export const SECONDARY_TEACHER_UUID = 'b1ffcd88-8d1c-4ef8-bb6d-6bb9bd380b22';

export function resolveCanonicalTeacherId(
  rawId?: string | { id?: string; uuid?: string; teacherId?: string; teacherUuid?: string; display_code?: string } | null
): string {
  const extracted =
    typeof rawId === 'object' && rawId !== null
      ? rawId.id || rawId.teacherId || rawId.display_code || rawId.uuid || rawId.teacherUuid || ''
      : String(rawId || '');
  const clean = String(extracted || '').trim();
  if (!clean) return STRICT_TEACHER_ID;
  const lower = clean.toLowerCase();
  if (lower === PRIMARY_TEACHER_UUID || lower === STRICT_TEACHER_ID || lower === 't1') {
    return STRICT_TEACHER_ID;
  }
  if (lower === SECONDARY_TEACHER_UUID || lower === '202602' || lower === 't2') {
    return SECONDARY_TEACHER_UUID;
  }
  return clean;
}

export function verifyUserCredentials(
  users: DbUserRecord[],
  identifier: string,
  password: string
): Omit<DbUserRecord, 'password'> | null {
  const cleanId = (identifier || '').trim();
  if (!cleanId || !password) return null;
  const lowerId = cleanId.toLowerCase();
  const matched = users.find((u) => {
    const idMatch =
      u.id.toLowerCase() === lowerId ||
      (u.uuid && u.uuid.toLowerCase() === lowerId) ||
      (lowerId === PRIMARY_TEACHER_UUID && u.id === STRICT_TEACHER_ID) ||
      (lowerId === STRICT_TEACHER_ID && u.id.toLowerCase() === PRIMARY_TEACHER_UUID) ||
      (lowerId === '202602' && u.id.toLowerCase() === SECONDARY_TEACHER_UUID);
    return idMatch && u.password === password;
  });
  if (!matched) return null;
  const { password: _pwd, ...safeUser } = matched;
  return {
    ...safeUser,
    uuid: safeUser.uuid || (safeUser.id === STRICT_TEACHER_ID ? PRIMARY_TEACHER_UUID : safeUser.id),
  };
}

export function getTodayIsoDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatIsoToDisplayDate(isoDate?: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
}

export function parseDueDateIso(student: Partial<StudentRecord>): string | null {
  const raw = (student.nextPaymentDate || student.dueDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const nextPaid = (student.nextPaid || '').trim();
  const match = nextPaid.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return null;
}

export function computeNextPaymentDateIso(fromDate = new Date()): string {
  const next = new Date(fromDate.getTime());
  next.setMonth(next.getMonth() + 1);
  return getTodayIsoDate(next);
}

function addMonthsWithClampedDay(year: number, monthIndex0: number, day: number, addMonths: number): string {
  const targetTotalMonths = year * 12 + monthIndex0 + addMonths;
  const targetYear = Math.floor(targetTotalMonths / 12);
  const targetMonth0 = ((targetTotalMonths % 12) + 12) % 12;
  const maxDay = new Date(targetYear, targetMonth0 + 1, 0).getDate();
  const safeDay = Math.min(day, maxDay);
  return `${targetYear}-${String(targetMonth0 + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

/**
 * Advances a student's monthly payment date while keeping their original billing day-of-month
 * (never shifting the cycle day to today's late payment date).
 */
export function computeAnchoredNextPaymentDateIso(
  existingDueIso?: string | null,
  todayIso = getTodayIsoDate()
): string {
  const cleanDue = (existingDueIso || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDue)) {
    const [ty, tm, td] = todayIso.split('-').map(Number);
    if (ty && tm && td) {
      return addMonthsWithClampedDay(ty, tm - 1, td, 1);
    }
    return computeNextPaymentDateIso();
  }

  const [y, m, d] = cleanDue.split('-').map(Number);
  let monthsToAdd = 1;
  let candidate = addMonthsWithClampedDay(y, m - 1, d, monthsToAdd);
  while (candidate < todayIso && monthsToAdd < 36) {
    monthsToAdd += 1;
    candidate = addMonthsWithClampedDay(y, m - 1, d, monthsToAdd);
  }
  return candidate;
}

export interface StudentPaymentLessonsMeta {
  todayIso: string;
  todayDisplay: string;
  dueIso: string | null;
  dueDisplay: string;
  overdueDays: number;
  daysUntilDue: number;
  lessonsPerWeek: number;
  totalCycleLessons: number;
  remainingLessons: number;
  isExpired: boolean;
  tone: 'green' | 'amber' | 'red';
  label: string;
  compactLabel: string;
  overdueLabel: string;
}

const UZ_WEEKDAY_TO_JS_DAY: Record<string, number> = {
  yakshanba: 0,
  dushanba: 1,
  seshanba: 2,
  chorshanba: 3,
  payshanba: 4,
  juma: 5,
  shanba: 6,
};

function resolveGroupScheduleWeekdays(group?: Partial<GroupRecord> | null): number[] {
  if (Array.isArray(group?.daysList) && group.daysList.length > 0) {
    const parsed = group.daysList
      .map((name) => UZ_WEEKDAY_TO_JS_DAY[(name || '').trim().toLowerCase()])
      .filter((d): d is number => typeof d === 'number');
    if (parsed.length > 0) return Array.from(new Set(parsed));
  }
  const sched = (group?.sched || '').toLowerCase();
  if (sched === 'even') return [2, 4, 6];
  if (sched === 'daily') return [1, 2, 3, 4, 5];
  return [1, 3, 5];
}

function isoToUtcEpochDays(iso: string): number | null {
  const m = (iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
}

/**
 * Computes remaining lessons before monthly payment expires, payment expiration date,
 * today's date, and overdue days using restrained 3-tone semantics (green/amber/red).
 */
export function computeStudentPaymentLessonsMeta(
  student: Partial<StudentRecord>,
  group?: Partial<GroupRecord> | null,
  now = new Date()
): StudentPaymentLessonsMeta {
  const todayIso = getTodayIsoDate(now);
  const todayDisplay = formatIsoToDisplayDate(todayIso);
  const dueIso = parseDueDateIso(student);
  const dueDisplay = dueIso
    ? formatIsoToDisplayDate(dueIso)
    : (student.nextPaid && !/qarzdor/i.test(student.nextPaid) ? student.nextPaid : '—');

  const weekdays = resolveGroupScheduleWeekdays(group);
  const lessonsPerWeek = weekdays.length;
  const totalCycleLessons = lessonsPerWeek * 4;

  const todayDays = isoToUtcEpochDays(todayIso) ?? 0;
  const dueDays = dueIso ? isoToUtcEpochDays(dueIso) : null;

  let overdueDays = 0;
  let daysUntilDue = 0;
  if (dueDays !== null) {
    const diff = todayDays - dueDays;
    if (diff > 0) overdueDays = diff;
    else if (diff < 0) daysUntilDue = Math.abs(diff);
  }

  const hasDbRemaining = typeof student.remainingPaidLessons === 'number';
  const dbRemaining = hasDbRemaining ? Math.max(0, Number(student.remainingPaidLessons)) : null;

  const isExpired =
    isStudentDebtor(student, todayIso) ||
    overdueDays > 0 ||
    (dbRemaining !== null && dbRemaining <= 0);

  let remainingLessons = 0;
  if (dbRemaining !== null) {
    remainingLessons = isExpired ? 0 : dbRemaining;
  } else if (!isExpired && dueDays !== null && dueDays >= todayDays) {
    const weekdaySet = new Set(weekdays);
    let count = 0;
    const span = Math.min(dueDays - todayDays, 45);
    for (let offset = 0; offset <= span; offset++) {
      const utcMs = (todayDays + offset) * 86400000;
      const dow = new Date(utcMs).getUTCDay();
      if (weekdaySet.has(dow)) {
        count += 1;
      }
    }
    remainingLessons = Math.min(totalCycleLessons, count);
  } else if (!isExpired && dueDays === null) {
    remainingLessons = totalCycleLessons;
  }

  let tone: 'green' | 'amber' | 'red' = 'green';
  let label = `${remainingLessons} dars qoldi`;
  let compactLabel = `${remainingLessons} dars`;

  if (isExpired || remainingLessons <= 0) {
    tone = 'red';
    label = overdueDays > 0 ? `Tugagan (+${overdueDays} kun)` : 'Qarzdor';
    compactLabel = 'Qarzdor';
  } else if (remainingLessons <= 3) {
    tone = 'amber';
    label = `${remainingLessons} dars qoldi`;
    compactLabel = `${remainingLessons} dars`;
  }

  let overdueLabel = 'Muddati tugagan';
  if (overdueDays > 0) {
    overdueLabel = `${overdueDays} kun o'tib ketgan`;
  } else if (dueDays !== null && dueDays === todayDays) {
    overdueLabel = 'Bugun tugaydi';
  } else if (!isExpired && daysUntilDue > 0) {
    overdueLabel = `${daysUntilDue} kun qoldi`;
  }

  return {
    todayIso,
    todayDisplay,
    dueIso,
    dueDisplay,
    overdueDays,
    daysUntilDue,
    lessonsPerWeek,
    totalCycleLessons: Number(student.monthlyLessonsQuota) || totalCycleLessons,
    remainingLessons,
    isExpired,
    tone,
    label,
    compactLabel,
    overdueLabel,
  };
}

export function formatStudentParentLabel(student?: Partial<StudentRecord> | null): string {
  if (!student) return 'Kiritilmagan';
  const rel = String(student.primaryParentRelation || '').toLowerCase();
  const father = String(student.fatherName || '').trim();
  const mother = String(student.motherName || '').trim();
  if (rel === 'mother' && mother) {
    return `${mother} (Onasi)`;
  }
  if (rel === 'father' && father) {
    return `${father} (Otasi)`;
  }
  if (rel === 'guardian' && (father || mother)) {
    return `${father || mother} (Vasiy)`;
  }
  const rawParent = String(student.parentName || '').trim();
  if (rawParent) return rawParent;
  if (father) return `${father} (Otasi)`;
  if (mother) return `${mother} (Onasi)`;
  return 'Kiritilmagan';
}

export function getStudentParentContacts(student?: Partial<StudentRecord> | null): {
  fatherName: string;
  fatherPhone: string;
  motherName: string;
  motherPhone: string;
  primaryParentRelation: string;
  parentTg: string;
} {
  if (!student) {
    return {
      fatherName: 'Kiritilmagan',
      fatherPhone: '',
      motherName: 'Kiritilmagan',
      motherPhone: '',
      primaryParentRelation: 'father',
      parentTg: '',
    };
  }

  const rawParentName = (student.parentName || '').trim();
  const isMotherPrimary =
    String(student.primaryParentRelation || '').toLowerCase() === 'mother' ||
    /\(onasi\)/i.test(rawParentName);
  const cleanParentName = rawParentName.replace(/\s*\((otasi|onasi|vasiy)\)\s*/gi, '').trim();

  const fatherName =
    (student.fatherName || '').trim() || (!isMotherPrimary && cleanParentName ? cleanParentName : 'Kiritilmagan');
  const motherName =
    (student.motherName || '').trim() || (isMotherPrimary && cleanParentName ? cleanParentName : 'Kiritilmagan');

  const fatherPhone =
    (student.fatherPhone || '').trim() || (!isMotherPrimary ? (student.parentPhone || '').trim() : '');
  const motherPhone =
    (student.motherPhone || '').trim() || (isMotherPrimary ? (student.parentPhone || '').trim() : '');

  return {
    fatherName,
    fatherPhone,
    motherName,
    motherPhone,
    primaryParentRelation: isMotherPrimary ? 'mother' : 'father',
    parentTg: (student.parentTelegram || student.parentTg || '').trim(),
  };
}

export function isStudentDebtor(
  student: Partial<StudentRecord>,
  todayIso = getTodayIsoDate()
): boolean {
  // Trial students ("Sinov darsidagilar") are NEVER debtors
  if (
    student.status === 'new_trial' ||
    student.status === 'trial_period' ||
    Boolean(student.isNew)
  ) {
    return false;
  }
  if (
    student.finance === 'black' ||
    student.finance === 'pending' ||
    student.finance === 'unpaid' ||
    student.paymentStatus === 'unpaid'
  ) {
    return true;
  }
  if (typeof student.debt === 'number' && student.debt > 0) {
    return true;
  }
  const dueIso = parseDueDateIso(student);
  if (dueIso && dueIso < todayIso) {
    return true;
  }
  return false;
}

export function getStudentsByGroup(students: StudentRecord[], groupId: string): StudentRecord[] {
  if (!groupId || groupId === 'all') return students;
  return students.filter((s) => s.group === groupId);
}

export function getDebtorStudents(
  students: StudentRecord[],
  todayIso = getTodayIsoDate()
): StudentRecord[] {
  return students.filter((s) => isStudentDebtor(s, todayIso));
}

export function getPaidStudents(
  students: StudentRecord[],
  todayIso = getTodayIsoDate()
): StudentRecord[] {
  return students.filter((s) => !isStudentDebtor(s, todayIso));
}

export function getHighPerformingStudents(students: StudentRecord[], minRating = 70): StudentRecord[] {
  return [...students]
    .filter((s) => Number(s.rating) >= minRating)
    .sort((a, b) => b.rating - a.rating);
}

export function isStudentNotPassed(s: StudentRecord): boolean {
  return Number(s.rating) < 70 || s.hwDone === false;
}

export function getAttentionNeededStudents(
  students: StudentRecord[],
  todayIso = getTodayIsoDate()
): StudentRecord[] {
  return [...students]
    .filter(
      (s) =>
        Number(s.rating) < 70 ||
        s.hwDone === false ||
        s.att === 'absent' ||
        s.att === 'late' ||
        isStudentDebtor(s, todayIso)
    )
    .sort((a, b) => a.rating - b.rating);
}

export function recomputeGroupsFromStudents(
  groups: GroupRecord[],
  students: StudentRecord[],
  todayIso = getTodayIsoDate()
): GroupRecord[] {
  return groups.map((g) => {
    const memberList = students.filter((s) => s.group === g.id);
    if (memberList.length === 0) {
      return {
        ...g,
        room: g.room || '1-xona',
        paidCount: 0,
        unpaidCount: 0,
        rating: 0,
        attPct: 0,
        hwPct: 0,
        chartPts: [0, 0, 0, 0],
        skills: [0, 0, 0, 0, 0],
      };
    }
    const paidCount = memberList.filter((s) => !isStudentDebtor(s, todayIso)).length;
    const unpaidCount = memberList.length - paidCount;
    const avgRating = Math.round(
      memberList.reduce((acc, s) => acc + (Number(s.rating) || 0), 0) / memberList.length
    );
    const presentCount = memberList.filter(
      (s) => s.att === 'present' || s.att === 'late'
    ).length;
    const attPct = Math.round((presentCount / memberList.length) * 100);
    const hwDoneCount = memberList.filter((s) => Boolean(s.hwDone)).length;
    const hwPct = Math.round((hwDoneCount / memberList.length) * 100);

    return {
      ...g,
      room: g.room || '1-xona',
      paidCount,
      unpaidCount,
      rating: avgRating,
      attPct,
      hwPct,
    };
  });
}

export function formatTelegramUrl(tgHandle?: string): string {
  if (!tgHandle || !tgHandle.trim()) return '';
  const cleaned = tgHandle.trim();
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    return cleaned;
  }
  const username = cleaned.replace(/^@/, '').replace(/\s+/g, '');
  if (!username) return '';
  return `https://t.me/${username}`;
}

export function formatTelegramHandle(tgHandle?: string): string {
  if (!tgHandle || !tgHandle.trim()) return '';
  const cleaned = tgHandle.trim();
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    const parts = cleaned.split('/').filter(Boolean);
    const last = parts[parts.length - 1] || '';
    return last.startsWith('@') ? last : `@${last}`;
  }
  return cleaned.startsWith('@') ? cleaned : `@${cleaned}`;
}

export function buildReceptionGateAlert(
  student: StudentRecord,
  group?: GroupRecord,
  timeStr = '14:00'
): ReceptionGateAlert {
  return {
    id: `gate-${student.id}-${Date.now()}`,
    studentId: student.id,
    studentName: student.name,
    parentName: student.parentName || 'Kiritilmagan',
    studentPhone: student.phone || 'Kiritilmagan',
    parentPhone: student.parentPhone || 'Kiritilmagan',
    parentTg: student.parentTg || '',
    avatar: student.avatar,
    studentAvatar: student.avatar,
    groupId: group?.id || student.group,
    groupName: group?.name || student.group,
    lessonTime: group?.time || '14:00 – 15:30',
    daysUz: group?.daysUz || 'Dushanba – Chorshanba – Juma',
    room: '1-xona',
    debtAmount: student.price || 500000,
    sentAt: timeStr,
    status: 'active',
  };
}

export function matchesStatusFilter(
  s: StudentRecord,
  statusKey: string,
  todayIso = getTodayIsoDate()
): boolean {
  if (statusKey === 'total') return true;
  if (statusKey === 'active') return !isStudentDebtor(s, todayIso);
  if (statusKey === 'new_trial') return s.status === 'new_trial' || Boolean(s.isNew);
  if (statusKey === 'green_list') return Number(s.rating) >= 80;
  if (statusKey === 'potential_fail') {
    return (Number(s.rating) >= 60 && Number(s.rating) < 80) || Boolean(s.isPotentialFail);
  }
  if (statusKey === 'absent') return s.att === 'absent' || s.att === 'late';
  if (statusKey === 'red_list') return Number(s.rating) < 60;
  if (statusKey === 'black_list') return isStudentDebtor(s, todayIso);
  return s.status === statusKey;
}

export function computeHomeKpiCounts(students: StudentRecord[]): Record<string, number> {
  return {
    total: students.length,
    new_trial: students.filter((s) => matchesStatusFilter(s, 'new_trial')).length,
    green_list: students.filter((s) => matchesStatusFilter(s, 'green_list')).length,
    potential_fail: students.filter((s) => matchesStatusFilter(s, 'potential_fail')).length,
    absent: students.filter((s) => matchesStatusFilter(s, 'absent')).length,
    red_list: students.filter((s) => matchesStatusFilter(s, 'red_list')).length,
    black_list: students.filter((s) => matchesStatusFilter(s, 'black_list')).length,
  };
}

const WEEKDAYS_UZ_ORDERED = [
  'Yakshanba',
  'Dushanba',
  'Seshanba',
  'Chorshanba',
  'Payshanba',
  'Juma',
  'Shanba',
];

const SCHED_FALLBACK_DAYS: Record<string, string[]> = {
  odd: ['Dushanba', 'Chorshanba', 'Juma'],
  even: ['Seshanba', 'Payshanba', 'Shanba'],
  daily: ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'],
};

export function parseGroupTimeRangeMinutes(timeStr?: string): {
  startMin: number;
  endMin: number;
  startLabel: string;
} | null {
  if (!timeStr) return null;
  const matches = [...timeStr.matchAll(/(\d{1,2}):(\d{2})/g)];
  if (matches.length < 1) return null;
  const startH = Number(matches[0][1]);
  const startM = Number(matches[0][2]);
  const startMin = startH * 60 + startM;
  let endMin = startMin + 90;
  if (matches.length >= 2) {
    endMin = Number(matches[1][1]) * 60 + Number(matches[1][2]);
  }
  const startLabel = `${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}`;
  return { startMin, endMin, startLabel };
}

/**
 * Checks whether a candidate group schedule (daysList + timeRangeStr) overlaps
 * any existing active group of the same teacher.
 */
export function findGroupTimeConflict(
  existingGroups: Partial<GroupRecord>[],
  candidateDays: string[],
  candidateTimeStr: string
): { group: Partial<GroupRecord>; day: string } | null {
  const candRange = parseGroupTimeRangeMinutes(candidateTimeStr);
  if (!candRange || !Array.isArray(candidateDays) || candidateDays.length === 0) return null;
  const candDaySet = new Set(candidateDays.map((d) => String(d || '').trim().toLowerCase()));

  for (const g of existingGroups || []) {
    const gDays =
      Array.isArray(g.daysList) && g.daysList.length > 0
        ? g.daysList
        : SCHED_FALLBACK_DAYS[g.sched || 'odd'] || [];
    const sharedDay = gDays.find((d) => candDaySet.has(String(d || '').trim().toLowerCase()));
    if (!sharedDay) continue;
    const gRange = parseGroupTimeRangeMinutes(g.time);
    if (!gRange) continue;
    if (candRange.startMin < gRange.endMin && gRange.startMin < candRange.endMin) {
      return { group: g, day: sharedDay };
    }
  }
  return null;
}

export interface LessonEligibilityResult {
  allowed: boolean;
  isScheduledDay?: boolean;
  isWithinScheduledWindow?: boolean;
  reasonCode?: 'wrong_day' | 'too_early' | 'already_ended' | 'invalid_schedule' | 'early_manual' | 'manual_allowed';
  message: string;
  shortHint: string;
  autoStartLabel?: string;
}

/**
 * Manual lesson start/end is ALWAYS permitted for the teacher (before, during, or after scheduled time),
 * while scheduled lessons are ALSO auto-started and auto-ended by the Go backend scheduler.
 */
export function evaluateLessonStartEligibility(
  group?: Partial<GroupRecord> | null,
  now = new Date()
): LessonEligibilityResult {
  if (!group) {
    return {
      allowed: false,
      isScheduledDay: false,
      isWithinScheduledWindow: false,
      reasonCode: 'invalid_schedule',
      message: 'Guruh topilmadi',
      shortHint: 'Guruh tanlanmagan',
    };
  }

  const range = parseGroupTimeRangeMinutes(group.time);
  const todayUz = WEEKDAYS_UZ_ORDERED[now.getDay()];
  const daysList =
    Array.isArray(group.daysList) && group.daysList.length > 0
      ? group.daysList
      : SCHED_FALLBACK_DAYS[group.sched || ''] || [];
  const isScheduledDay = daysList.length === 0 || daysList.includes(todayUz);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const isWithinScheduledWindow = Boolean(
    isScheduledDay && range && nowMin >= range.startMin && nowMin <= range.endMin
  );
  const autoStartLabel = range
    ? isScheduledDay
      ? `Avto-boshlash: ${range.startLabel}`
      : `Keyingi jadval: ${group.daysUz || daysList.join(', ')} (${range.startLabel})`
    : 'Avto-jadval belgilanmagan';

  if (group.isLive) {
    return {
      allowed: true,
      isScheduledDay,
      isWithinScheduledWindow,
      message: `${group.name || group.id}: Darsni yakunlash mumkin`,
      shortHint: 'Jonli dars faol',
      autoStartLabel,
    };
  }

  if (!isScheduledDay) {
    return {
      allowed: true,
      isScheduledDay: false,
      isWithinScheduledWindow: false,
      reasonCode: 'manual_allowed',
      message: `${group.name || group.id}: Jadvaldan tashqari qo'shimcha darsni boshlash mumkin`,
      shortHint: 'Darsni boshlash',
      autoStartLabel,
    };
  }

  if (range && nowMin < range.startMin) {
    return {
      allowed: true,
      isScheduledDay: true,
      isWithinScheduledWindow: false,
      reasonCode: 'early_manual',
      message: `${group.name || group.id} darsini oldinroq boshlash mumkin (${range.startLabel} da avtomatik ham boshlanadi)`,
      shortHint: `${range.startLabel} da avto-boshlanadi`,
      autoStartLabel,
    };
  }

  if (range && nowMin > range.endMin) {
    return {
      allowed: true,
      isScheduledDay: true,
      isWithinScheduledWindow: false,
      reasonCode: 'manual_allowed',
      message: `${group.name || group.id} darsini qo'lda qayta boshlash mumkin`,
      shortHint: 'Darsni boshlash',
      autoStartLabel,
    };
  }

  return {
    allowed: true,
    isScheduledDay,
    isWithinScheduledWindow: true,
    message: `${group.name || group.id} darsini boshlash mumkin`,
    shortHint: 'Dars vaqti faol',
    autoStartLabel,
  };
}

export interface TashkentClockInfo {
  dateIso: string;
  weekdayNum: number;
  weekdayUz: string;
  hours: number;
  minutes: number;
  totalMinutes: number;
  timeStr: string;
}

const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * Returns deterministic Asia/Tashkent (UTC+5, no DST) calendar and clock components
 * regardless of the host machine or browser timezone.
 */
export function getTashkentClockInfo(now: Date = new Date()): TashkentClockInfo {
  const shifted = new Date(now.getTime() + TASHKENT_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const weekdayNum = shifted.getUTCDay();
  const hours = shifted.getUTCHours();
  const minutes = shifted.getUTCMinutes();
  return {
    dateIso: `${year}-${month}-${day}`,
    weekdayNum,
    weekdayUz: WEEKDAYS_UZ_ORDERED[weekdayNum] || 'Dushanba',
    hours,
    minutes,
    totalMinutes: hours * 60 + minutes,
    timeStr: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
  };
}

function matchesScheduledWeekday(daysList: string[], todayUz: string): boolean {
  const target = String(todayUz || '').trim().toLowerCase();
  if (!target) return false;
  const targetPrefix = target.slice(0, 3);
  return daysList.some((raw) => {
    const val = String(raw || '').trim().toLowerCase();
    if (!val) return false;
    return val === target || val.startsWith(targetPrefix) || target.startsWith(val);
  });
}

export function getLessonAutoStartSlotKey(
  groupId: string,
  dateIso: string,
  startLabel: string
): string {
  return `${String(groupId || '').trim()}::${dateIso}::${startLabel}`;
}

export function getCurrentGroupSlotKey(
  group?: Partial<GroupRecord> | null,
  now: Date = new Date()
): string | null {
  if (!group?.id) return null;
  const range = parseGroupTimeRangeMinutes(group.time);
  if (!range) return null;
  const clock = getTashkentClockInfo(now);
  return getLessonAutoStartSlotKey(group.id, clock.dateIso, range.startLabel);
}

export interface AutoStartDueGroup {
  group: Partial<GroupRecord>;
  slotKey: string;
  dateIso: string;
  startLabel: string;
  endMin: number;
}

/**
 * Finds non-live groups whose scheduled Asia/Tashkent class window [startMin, endMin)
 * is currently active, excluding slots that were already auto-started or manually ended today.
 */
export function findGroupsDueForAutoStart(
  groups: Partial<GroupRecord>[],
  now: Date = new Date(),
  alreadyAutoStartedKeys: ReadonlySet<string> = new Set(),
  manuallyEndedKeys: ReadonlySet<string> = new Set()
): AutoStartDueGroup[] {
  if (!Array.isArray(groups) || groups.length === 0) return [];
  const clock = getTashkentClockInfo(now);
  const due: AutoStartDueGroup[] = [];

  for (const group of groups) {
    if (!group || !group.id || group.isLive) continue;
    const range = parseGroupTimeRangeMinutes(group.time);
    if (!range) continue;

    const daysList =
      Array.isArray(group.daysList) && group.daysList.length > 0
        ? group.daysList
        : SCHED_FALLBACK_DAYS[group.sched || ''] || [];
    if (daysList.length > 0 && !matchesScheduledWeekday(daysList, clock.weekdayUz)) {
      continue;
    }

    if (clock.totalMinutes < range.startMin || clock.totalMinutes >= range.endMin) {
      continue;
    }

    const slotKey = getLessonAutoStartSlotKey(group.id, clock.dateIso, range.startLabel);
    if (alreadyAutoStartedKeys.has(slotKey) || manuallyEndedKeys.has(slotKey)) {
      continue;
    }

    due.push({
      group,
      slotKey,
      dateIso: clock.dateIso,
      startLabel: range.startLabel,
      endMin: range.endMin,
    });
  }

  return due;
}

export interface UnmarkedAttendanceReminder {
  totalStudents: number;
  markedCount: number;
  unmarkedCount: number;
  unmarkedNames: string[];
  reminderText: string;
}

export function getUnmarkedAttendanceReminder(
  students: StudentRecord[],
  groupId?: string
): UnmarkedAttendanceReminder {
  const scoped =
    !groupId || groupId === 'all'
      ? students
      : students.filter((s) => s.group === groupId);
  const totalStudents = scoped.length;
  if (totalStudents === 0) {
    return {
      totalStudents: 0,
      markedCount: 0,
      unmarkedCount: 0,
      unmarkedNames: [],
      reminderText: '',
    };
  }

  const unmarkedNames: string[] = [];
  let markedCount = 0;
  for (const s of scoped) {
    const hasMarked =
      Number(s.attMarkedCount || 0) > 0 ||
      Boolean(s.attUpdatedAt) ||
      Boolean(s.attTime) ||
      (typeof s.att === 'string' &&
        s.att.trim() !== '' &&
        s.att.trim().toLowerCase() !== 'unmarked');
    if (hasMarked) {
      markedCount += 1;
    } else {
      unmarkedNames.push(s.name || "O'quvchi");
    }
  }

  const unmarkedCount = unmarkedNames.length;
  let reminderText = '';
  if (unmarkedCount > 0) {
    const preview = unmarkedNames.slice(0, 3).join(', ');
    const more = unmarkedCount > 3 ? ` va yana ${unmarkedCount - 3} nafar` : '';
    reminderText = `Eslatma: ${unmarkedCount} ta o'quvchining davomati belgilanmagan (${preview}${more}). Esdan chiqib qolmasin!`;
  }

  return {
    totalStudents,
    markedCount,
    unmarkedCount,
    unmarkedNames,
    reminderText,
  };
}

export function evaluateAttendanceEligibility(
  group?: Partial<GroupRecord> | null
): { allowed: boolean; message: string } {
  if (!group) {
    return { allowed: false, message: 'Guruh topilmadi' };
  }
  if (!group.isLive) {
    return {
      allowed: false,
      message: `Yo'qlama belgilash uchun avval ${group.name || group.id} darsini boshlang (yoki avtomatik boshlanishini kuting)`,
    };
  }
  return { allowed: true, message: "Yo'qlama ochiq" };
}

export function buildSupportDispatchTicket(params: {
  student: StudentRecord;
  group?: GroupRecord;
  teacher?: { id?: string; name?: string };
  triggerType: SupportDispatchTicket['triggerType'];
  reason?: string;
  unitCode?: string;
  latestScore?: number;
  assignedSlot?: string;
}): SupportDispatchTicket {
  const { student, group, teacher, triggerType, reason, unitCode, latestScore, assignedSlot } = params;
  const scoreVal = typeof latestScore === 'number' ? latestScore : Number(student.rating) || 0;
  const fallbackWrongs: WrongAnswerEntry[] =
    Array.isArray(student.wrongAnswers) && student.wrongAnswers.length > 0
      ? student.wrongAnswers
      : [
          {
            question: `${unitCode || 'Unit 12.3'} mashqi`,
            studentAnswer: scoreVal < 80 ? 'Xato javob / topshirilmadi' : "Qo'shimcha mashq kerak",
            correctAnswer: student.weak || "Mavzuni qayta mustahkamlash",
          },
        ];

  const defaultReasonMap: Record<SupportDispatchTicket['triggerType'], string> = {
    xavf: "O'qituvchi tomonidan «Xavf» guruhiga belgilandi",
    nazorat: "O'qituvchi tomonidan «Nazorat» ostiga olindi",
    auto_weak_score: "Natija 60% dan past yoki xatolar tahlili avtomatik yuborildi",
    manual_support: "Yordamchi ustoz bilan qo'shimcha dars belgilandi",
  };

  return {
    id: `SUP-${student.id}-${triggerType}-${Date.now()}`,
    studentId: student.id,
    studentName: student.name,
    studentAvatar: student.avatar,
    groupId: group?.id || student.group,
    groupTime: group?.time || '14:00 – 15:30',
    parentName: student.parentName || 'Kiritilmagan',
    parentPhone: student.parentPhone || student.phone || '',
    parentTg: student.parentTg || '',
    triggerType,
    reason: reason || defaultReasonMap[triggerType],
    weakTopic: student.weak || "Qo'shimcha mashg'ulot",
    unitCode: unitCode || 'Unit 12.3',
    latestScore: scoreVal,
    wrongAnswers: fallbackWrongs,
    assignedByTeacherId: teacher?.id || STRICT_TEACHER_ID,
    assignedByTeacherName: teacher?.name || "O'qituvchi",
    ...(assignedSlot ? { assignedSlot } : {}),
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
}

export function syncAutoWeakTickets(
  students: StudentRecord[],
  groups: GroupRecord[],
  teacher: { id?: string; name?: string },
  existingQueue: SupportDispatchTicket[] = []
): SupportDispatchTicket[] {
  const nextQueue = [...existingQueue];
  for (const s of students) {
    const needsAutoSupport =
      Number(s.rating) < 60 ||
      Boolean(s.appeal) ||
      Boolean(s.isPotentialFail) ||
      Boolean(s.isWatchlist);
    if (!needsAutoSupport) continue;

    const triggerType: SupportDispatchTicket['triggerType'] = s.isPotentialFail
      ? 'xavf'
      : s.isWatchlist
      ? 'nazorat'
      : 'auto_weak_score';

    const alreadyQueued = nextQueue.some(
      (t) =>
        t.studentId === s.id &&
        t.status !== 'resolved' &&
        (t.triggerType === triggerType || t.triggerType === 'auto_weak_score')
    );
    if (alreadyQueued) continue;

    const grp = groups.find((g) => g.id === s.group);
    nextQueue.unshift(
      buildSupportDispatchTicket({
        student: s,
        group: grp,
        teacher,
        triggerType,
      })
    );
  }
  return nextQueue;
}

export function parseSharePctValue(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100) / 100;
}

/**
 * Resolves teacher salary share strictly from Reception/Admin-configured values
 * (per-group `teacherSharePct` override first, then teacher `sharePct` / `base_salary_share_pct`).
 * Never hardcodes a 50% fallback when Reception has not assigned a share.
 */
export function resolveTeacherSharePct(
  teacher?: { sharePct?: number | null; baseSalarySharePct?: number | null; salarySharePct?: number | null } | null,
  group?: { teacherSharePct?: number | null; teacher_share_pct?: number | null } | null
): number | null {
  const grpPct = parseSharePctValue(group?.teacherSharePct ?? group?.teacher_share_pct);
  if (grpPct !== null && grpPct > 0) return grpPct;
  const teacherPct = parseSharePctValue(
    teacher?.sharePct ?? teacher?.baseSalarySharePct ?? teacher?.salarySharePct
  );
  return teacherPct;
}

export function resolveTeacherShareRate(
  teacher?: { sharePct?: number | null; baseSalarySharePct?: number | null; salarySharePct?: number | null } | null,
  group?: { teacherSharePct?: number | null; teacher_share_pct?: number | null } | null
): number {
  const pct = resolveTeacherSharePct(teacher, group);
  return pct !== null ? pct / 100 : 0;
}

export function buildAiPlatformContextPrompt(
  groups: GroupRecord[],
  students: StudentRecord[],
  teacher: { name: string; sharePct?: number | null; id?: string; branch?: string }
): string {
  const syncedGroups = recomputeGroupsFromStudents(groups, students);
  const debtors = getDebtorStudents(students);
  const paidList = getPaidStudents(students);
  const topStudents = getHighPerformingStudents(students, 70);
  const attentionList = getAttentionNeededStudents(students);

  let totalPaidSum = 0;
  let totalUnpaidSum = 0;
  students.forEach((s) => {
    if (s.finance === 'paid' || s.finance === 'shield') {
      totalPaidSum += s.price;
    } else {
      totalUnpaidSum += s.price;
    }
  });
  const effectiveSharePct = resolveTeacherSharePct(teacher);
  const shareLabel = effectiveSharePct !== null ? `${effectiveSharePct}%` : 'Qabulxona belgilaydi';
  const teacherShare = Math.round(totalPaidSum * resolveTeacherShareRate(teacher));

  const groupsSummary = syncedGroups
    .map((g) => {
      const grpStudents = getStudentsByGroup(students, g.id);
      const names = grpStudents.map((s) => `${s.name} (${s.rating}%)`).join(', ');
      return `- ${g.id} (${g.level}): vaqti ${g.time}, kunlari ${g.daysUz}, xona 1-xona, o'quvchilar (${grpStudents.length} ta): ${names}, o'rtacha o'zlashtirish ${g.rating}%, davomat ${g.attPct}%, vazifa ${g.hwPct}%`;
    })
    .join('\n');

  const allStudentsDetailed = students
    .map(
      (s, i) =>
        `${i + 1}. ${s.name} (ID: ${s.id}, Guruh: ${s.group}) | Ota-onasi: ${s.parentName || 'Kiritilmagan'} | O'quvchi tel: ${s.phone} | Ota-ona tel: ${s.parentPhone || "yo'q"} | Ota-ona TG: ${s.parentTg || "yo'q"} | Natija: ${s.rating}% | Davomat: ${s.att} | Uy vazifasi: ${s.hwDone ? 'Bajargan' : 'Bajarmagan'} | To'lov: ${s.finance === 'paid' ? `To'lagan (${s.price.toLocaleString()} so'm, ${s.lastPaid})` : `Qarzdor (${s.price.toLocaleString()} so'm)`} | Diagnostika/Eslatma: ${s.weak || '-'}`
    )
    .join('\n');

  const attentionSummary = attentionList
    .map(
      (s, i) =>
        `${i + 1}. ${s.name} (${s.group}, natija ${s.rating}%, ota-onasi: ${s.parentName}, tel: ${s.parentPhone || s.phone}, TG: ${s.parentTg || "yo'q"}) — Sabab: ${s.weak || "Qo'shimcha e'tibor kerak"}, vazifa: ${s.hwDone ? 'bajargan' : 'bajarmagan'}, davomat: ${s.att}, to'lov: ${s.finance === 'paid' ? "to'lagan" : 'qarzdor'}`
    )
    .join('\n');

  return `Siz BIS English School o'qituvchi platformasining rasmiy AI yordamchisisiz. Barcha ma'lumotlar to'g'ridan-to'g'ri ma'lumotlar bazasidan olingan — hech qachon bazada yo'q o'quvchi yoki raqamni to'qib chiqarmang.

USTOZ MA'LUMOTLARI:
- Ism-sharif: ${teacher.name} (ID: ${teacher.id || STRICT_TEACHER_ID}, Filial: ${teacher.branch || 'Chilonzor Bosh Filiali'}, Ulush: ${shareLabel})

BAZADAGI REAL KO'RSATKICHLAR:
- Jami guruhlar soni: ${syncedGroups.length} ta (barchasi 1-xonada)
- Jami bazadagi real o'quvchilar: ${students.length} nafar
- To'lov qilgan o'quvchilar: ${paidList.length} nafar (Jami tushum: ${totalPaidSum.toLocaleString()} so'm, Ustozning ${shareLabel} oylik ulushi: ${teacherShare.toLocaleString()} so'm)
- Qarzdor o'quvchilar: ${debtors.length} nafar (Jami qarzdorlik: ${totalUnpaidSum.toLocaleString()} so'm)
- Yuqori natijalilar (70%+): ${topStudents.length} nafar
- Alohida e'tibor talab qiladigan o'quvchilar: ${attentionList.length} nafar

1. 6 TA GURUH RO'YXATI:
${groupsSummary}

2. BAZADAGI BARCHA 12 NAFAR O'QUVCHI VA OTA-ONALARI:
${allStudentsDetailed}

3. USTOZ ALOHIDA E'TIBOR BERISHI KERAK BO'LGAN O'QUVCHILAR:
${attentionSummary}

Qoida: Ustozning har qanday savoliga (ham bazadagi o'quvchilar, ota-onalar, kimga e'tibor berish kerakligi, moliya haqida, ham dars o'tish metodikasi va erkin savollar bo'yicha) samimiy, aniq va o'zbek tilida javob bering.`;
}

export function answerFromPlatformData(
  prompt: string,
  groups: GroupRecord[],
  students: StudentRecord[],
  teacher: { name: string; sharePct: number; id?: string }
): string {
  const q = (prompt || '').toLowerCase();
  const syncedGroups = recomputeGroupsFromStudents(groups, students);
  const debtors = getDebtorStudents(students);
  const paidList = getPaidStudents(students);
  const topList = getHighPerformingStudents(students, 70);
  const attentionList = getAttentionNeededStudents(students);

  // 1. Check if asking about a specific student or parent by name or ID
  const matchedStudent = students.find(
    (s) =>
      q.includes(s.name.toLowerCase()) ||
      s.name
        .toLowerCase()
        .split(' ')
        .some((part) => part.length > 3 && q.includes(part)) ||
      (s.parentName &&
        s.parentName
          .toLowerCase()
          .split(' ')
          .some((part) => part.length > 3 && q.includes(part.replace(/[()]/g, '')))) ||
      q.includes(s.id.toLowerCase())
  );

  const isListQuestion =
    q.includes('barcha') ||
    q.includes('hammasi') ||
    q.includes('kimlar') ||
    q.includes('qaysi') ||
    q.includes('kimga') ||
    q.includes("e'tibor") ||
    q.includes('etibor');

  if (matchedStudent && !isListQuestion) {
    const grp = syncedGroups.find((g) => g.id === matchedStudent.group);
    const finLabel =
      matchedStudent.finance === 'paid'
        ? `To'langan (${matchedStudent.price.toLocaleString()} so'm • ${matchedStudent.lastPaid})`
        : `Qarzdor (${matchedStudent.price.toLocaleString()} so'm • ${matchedStudent.nextPaid})`;
    const attMap: Record<string, string> = {
      present: 'Keldi',
      late: 'Kechikdi',
      absent: 'Kelmadi',
      excused: 'Sababli',
    };
    return `${matchedStudent.name} (${matchedStudent.group}) bo'yicha joriy natija:\n• Guruh va vaqt: ${matchedStudent.group} (${grp?.level || ''}, ${grp?.time || ''}, 1-xona)\n• Ota-onasi: ${matchedStudent.parentName || 'Kiritilmagan'}\n• O'quvchi telefoni: ${matchedStudent.phone}\n• Ota-ona telefoni: ${matchedStudent.parentPhone || 'Kiritilmagan'}\n• Ota-ona Telegrami: ${matchedStudent.parentTg || 'Kiritilmagan'}\n• O'zlashtirish ko'rsatkichi: ${matchedStudent.rating}%\n• Uy vazifasi: ${matchedStudent.hwDone ? 'Bajarilgan' : 'Topshirmagan'}\n• Bugungi davomat: ${attMap[matchedStudent.att || 'present'] || matchedStudent.att}\n• To'lov holati: ${finLabel}\n• Diagnostika / E'tibor nuqtasi: ${matchedStudent.weak || "Mavzuni yaxshi o'zlashtirgan"}`;
  }

  // 2. Check if asking about a specific group
  const matchedGroup = syncedGroups.find((g) => q.includes(g.id.toLowerCase()));
  if (matchedGroup) {
    const grpStudents = getStudentsByGroup(students, matchedGroup.id);
    const rows = grpStudents
      .map(
        (s, i) =>
          `${i + 1}. ${s.name} — Natija: ${s.rating}% | Ota-onasi: ${s.parentName} (${s.parentPhone || s.phone}, TG: ${s.parentTg || "yo'q"}) | To'lov: ${s.finance === 'paid' ? "To'lagan" : 'Qarzdor'} | Holati: ${s.weak}`
      )
      .join('\n');
    return `${matchedGroup.name} (${matchedGroup.level}) guruhi ma'lumotlari:\n• Dars vaqti: ${matchedGroup.time} (${matchedGroup.daysUz} • 1-xona)\n• O'rtacha natija: ${matchedGroup.rating}% | Davomat: ${matchedGroup.attPct}% | Vazifa: ${matchedGroup.hwPct}%\n• Guruh o'quvchilari (${grpStudents.length} nafar):\n${rows}`;
  }

  // 3. Check if asking who needs attention ("kimga e'tibor berishim kerak", "qoloq", "past", "yordam", "zaif", "muammo")
  if (
    q.includes("e'tibor") ||
    q.includes('etibor') ||
    q.includes('kimga') ||
    q.includes('qoloq') ||
    q.includes('red list') ||
    q.includes('zaif') ||
    q.includes('past') ||
    q.includes('qiynal') ||
    q.includes('vazifa bajarma') ||
    q.includes('yordam')
  ) {
    const lines = attentionList
      .map(
        (s, i) =>
          `${i + 1}. ${s.name} (${s.group}) — Natija: ${s.rating}%\n   • Sabab: ${s.weak}\n   • Holati: Uy vazifasi ${s.hwDone ? 'bajarilgan' : 'bajarilmagan'}, Davomat: ${s.att === 'absent' ? 'kelmagan' : s.att === 'late' ? 'kechikkan' : 'kelgan'}, To'lov: ${s.finance === 'paid' ? "to'langan" : 'qarzdor'}\n   • Ota-onasi: ${s.parentName} (${s.parentPhone || s.phone}, ${s.parentTg || "TG yo'q"})`
      )
      .join('\n\n');
    return `Joriy tahlilga ko'ra quyidagi ${attentionList.length} nafar o'quvchiga birinchi navbatda e'tibor qaratishingiz tavsiya etiladi:\n\n${lines}`;
  }

  // 4. Check if asking about parents ("ota-ona", "ota onasi", "telegram")
  if (q.includes('ota') || q.includes('ona') || q.includes('telegram') || q.includes('kontakt') || q.includes('raqam')) {
    const lines = students
      .map(
        (s, i) =>
          `${i + 1}. ${s.name} (${s.group}) — Ota-onasi: ${s.parentName} | Tel: ${s.parentPhone || '—'} | TG: ${s.parentTg || '—'}`
      )
      .join('\n');
    return `Barcha ${students.length} nafar o'quvchining ota-onalari va aloqa ma'lumotlari:\n${lines}`;
  }

  // 5. Debtors
  if (q.includes('qarzdor') || q.includes("to'lov bermagan") || q.includes('pul bermagan') || q.includes('qarz')) {
    const totalDebt = debtors.reduce((acc, s) => acc + s.price, 0);
    const lines = debtors
      .map(
        (s, i) =>
          `${i + 1}. ${s.name} (${s.group}) — ${s.price.toLocaleString()} so'm | Ota-onasi: ${s.parentName} (${s.parentPhone || s.phone}, ${s.parentTg || "TG yo'q"})`
      )
      .join('\n');
    return `Oylik to'lov bermagan qarzdorlar ${debtors.length} nafar (Jami: ${totalDebt.toLocaleString()} so'm):\n${lines}`;
  }

  // 6. Paid / Finance / Salary
  if (q.includes("to'lagan") || q.includes('pul bergan') || q.includes('ulush') || q.includes('oylik') || q.includes('moliya') || q.includes('maosh')) {
    const totalPaid = paidList.reduce((acc, s) => acc + s.price, 0);
    const totalDebt = debtors.reduce((acc, s) => acc + s.price, 0);
    const effectivePct = resolveTeacherSharePct(teacher);
    const shareRate = resolveTeacherShareRate(teacher);
    const pctLabel = effectivePct !== null ? `${effectivePct}%` : 'Qabulxona belgilaydi';
    const share = Math.round(totalPaid * shareRate);
    const expectedShare = Math.round(totalDebt * shareRate);
    const paidNames = paidList.map((s) => `${s.name} (${s.group}, ${s.price.toLocaleString()} so'm)`).join(', ');
    return `Moliyaviy hisobot (${teacher.name}):\n• Jami o'quvchilar: ${students.length} nafar (${syncedGroups.length} ta guruh)\n• To'lov qilganlar: ${paidList.length} nafar — Jami tushum: ${totalPaid.toLocaleString()} so'm\n• Sizning ${pctLabel} oylik ulushingiz: ${share.toLocaleString()} so'm\n• Qarzdorlar: ${debtors.length} nafar (${totalDebt.toLocaleString()} so'm, kutilayotgan ulush: +${expectedShare.toLocaleString()} so'm)\n• To'lagan o'quvchilar: ${paidNames}`;
  }

  // 7. Top students (70%+)
  if (q.includes('70') || q.includes('faol') || q.includes('yaxshi') || q.includes("a'lo") || q.includes('natija') || q.includes('foiz')) {
    const lines = topList
      .map(
        (s, i) =>
          `${i + 1}. ${s.name} (${s.group}) — ${s.rating}% | Ota-onasi: ${s.parentName} (${s.parentTg || "TG yo'q"})`
      )
      .join('\n');
    return `Natijasi 70% va undan yuqori bo'lgan faol o'quvchilar (${topList.length} nafar):\n${lines}`;
  }

  // 8. Groups & all students overview
  if (q.includes('guruh') || q.includes('dars') || q.includes('jadval') || q.includes("o'quvchi") || q.includes('oquvchi') || q.includes('nechta')) {
    const lines = syncedGroups
      .map((g, i) => {
        const grpStudents = getStudentsByGroup(students, g.id);
        return `${i + 1}. ${g.id} (${g.level}) — ${g.time} • 1-xona • ${grpStudents.length} nafar: ${grpStudents.map((s) => `${s.name} (${s.rating}%)`).join(', ')}`;
      })
      .join('\n');
    return `Sizga biriktirilgan ${syncedGroups.length} ta guruh va ${students.length} nafar o'quvchi:\n${lines}`;
  }

  // 9. General / conversational response
  const totalPaid = paidList.reduce((acc, s) => acc + s.price, 0);
  const effectivePct = resolveTeacherSharePct(teacher);
  const pctLabel = effectivePct !== null ? `${effectivePct}%` : 'Qabulxona belgilaydi';
  const share = Math.round(totalPaid * resolveTeacherShareRate(teacher));
  return `Assalomu alaykum, ${teacher.name}! Joriy holatingiz:\n• ${syncedGroups.length} ta guruh va ${students.length} nafar o'quvchi.\n• To'lov qilganlar: ${paidList.length} nafar (Sizning ${pctLabel} ulushingiz: ${share.toLocaleString()} so'm).\n• E'tibor talab qiladigan o'quvchilar: ${attentionList.length} nafar.\n\nIstalgan o'quvchi, ota-onalar bilan aloqa yoki dars jarayoni haqida so'rashingiz mumkin.`;
}
